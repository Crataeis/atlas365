import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { promisify } from 'node:util';
import { Agent, fetch as undiciFetch, type Dispatcher } from 'undici';

/**
 * Outbound request protection (SSRF).
 *
 * All server-initiated HTTP requests to administrator-configurable endpoints (MCP servers,
 * AI providers) must go through {@link createGuardedFetch}. It enforces:
 *  - http(s) only, no embedded credentials, no non-standard schemes;
 *  - every resolved IP address is checked at *connect time* (prevents DNS rebinding);
 *  - private, loopback, link-local, CGNAT, multicast and reserved ranges are blocked unless the
 *    hostname is explicitly allow-listed;
 *  - plain http is only permitted for allow-listed hosts;
 *  - redirects are not followed automatically; each hop is re-validated (max 3);
 *  - request timeout and maximum response size.
 */

// Separate lists: Node's BlockList matches IPv4 addresses against IPv4-mapped IPv6 rules, so a
// single list containing ::ffff:0:0/96 would block every IPv4 address.
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
// IPv4
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedV4.addSubnet(net, prefix, 'ipv4');
}
// IPv6
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  blockedV6.addSubnet(net, prefix, 'ipv6');
}

export class OutboundRequestBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutboundRequestBlockedError';
  }
}

export class ResponseTooLargeError extends Error {
  constructor(public readonly limitBytes: number) {
    super(`Response exceeded the maximum allowed size of ${limitBytes} bytes`);
    this.name = 'ResponseTooLargeError';
  }
}

/** Returns true when the address is in a private, loopback, link-local or reserved range. */
export function isNonPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true; // not an IP: treat as unsafe
  if (family === 6) {
    const lower = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped?.[1]) return blockedV4.check(mapped[1], 'ipv4');
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(lower)) return true; // mapped, hex form
    return blockedV6.check(lower, 'ipv6');
  }
  return blockedV4.check(address, 'ipv4');
}

export interface OutboundPolicy {
  /** Hostnames (lower-case) allowed to resolve to private addresses and to use plain http. */
  privateHostAllowlist: readonly string[];
}

export interface ValidatedUrl {
  url: URL;
  hostAllowlisted: boolean;
}

/** Static URL validation (scheme, credentials, literal IPs). DNS is checked at connect time. */
export function validateOutboundUrl(input: string | URL, policy: OutboundPolicy): ValidatedUrl {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new OutboundRequestBlockedError('Invalid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new OutboundRequestBlockedError(`Scheme ${url.protocol} is not permitted`);
  }
  if (url.username || url.password) {
    throw new OutboundRequestBlockedError('Credentials in URLs are not permitted');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const hostAllowlisted = policy.privateHostAllowlist.includes(host);
  if (url.protocol === 'http:' && !hostAllowlisted) {
    throw new OutboundRequestBlockedError(
      `Plain http is only permitted for allow-listed hosts (${host} is not allow-listed)`,
    );
  }
  if (isIP(host) && isNonPublicAddress(host) && !hostAllowlisted) {
    throw new OutboundRequestBlockedError(`Address ${host} is in a non-public range`);
  }
  if ((host === 'localhost' || host.endsWith('.localhost')) && !hostAllowlisted) {
    throw new OutboundRequestBlockedError('localhost is not permitted');
  }
  return { url, hostAllowlisted };
}

const lookupAll = promisify(dnsLookup) as unknown as (
  host: string,
  opts: { all: true },
) => Promise<LookupAddress[]>;

/** Resolves a hostname and verifies every address is public (used for connection tests). */
export async function resolvePublicAddresses(
  hostname: string,
  policy: OutboundPolicy,
): Promise<string[]> {
  const host = hostname.toLowerCase();
  if (isIP(host)) {
    if (isNonPublicAddress(host) && !policy.privateHostAllowlist.includes(host)) {
      throw new OutboundRequestBlockedError(`Address ${host} is in a non-public range`);
    }
    return [host];
  }
  const addresses = await lookupAll(host, { all: true });
  if (!policy.privateHostAllowlist.includes(host)) {
    for (const a of addresses) {
      if (isNonPublicAddress(a.address)) {
        throw new OutboundRequestBlockedError(
          `${host} resolves to non-public address ${a.address}`,
        );
      }
    }
  }
  return addresses.map((a) => a.address);
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

function createGuardedLookup(policy: OutboundPolicy) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number },
    callback: LookupCallback,
  ) => {
    const host = hostname.toLowerCase();
    dnsLookup(host, { all: true, family: options?.family ?? 0 }, (err, addresses) => {
      if (err) return callback(err, []);
      const list = addresses as LookupAddress[];
      if (!policy.privateHostAllowlist.includes(host)) {
        const bad = list.find((a) => isNonPublicAddress(a.address));
        if (bad) {
          return callback(
            new OutboundRequestBlockedError(
              `${host} resolves to non-public address ${bad.address}`,
            ) as NodeJS.ErrnoException,
            [],
          );
        }
      }
      if (options?.all) return callback(null, list);
      const first = list[0];
      if (!first)
        return callback(new Error(`No addresses for ${host}`) as NodeJS.ErrnoException, []);
      return callback(null, first.address, first.family);
    });
  };
}

export interface GuardedFetchOptions extends OutboundPolicy {
  /** Overall timeout per request (headers + body). */
  timeoutMs: number;
  /** Maximum number of response body bytes; the stream errors when exceeded. */
  maxResponseBytes: number;
  maxRedirects?: number;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function limitBody(body: ReadableStream<Uint8Array>, limit: number): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > limit) {
          controller.error(new ResponseTooLargeError(limit));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

/**
 * Creates a fetch implementation that enforces the outbound policy. It is suitable for SDKs that
 * accept a custom `fetch` (MCP SDK transports, OpenAI SDK).
 *
 * Note: `timeoutMs` bounds the time to receive response headers. Streaming bodies (SSE) are
 * bounded by `maxResponseBytes` and by the caller's abort signal.
 */
export function createGuardedFetch(options: GuardedFetchOptions): FetchLike {
  const dispatcher: Dispatcher = new Agent({
    connect: { lookup: createGuardedLookup(options) as never, timeout: options.timeoutMs },
    headersTimeout: options.timeoutMs,
    bodyTimeout: 0,
  });
  const maxRedirects = options.maxRedirects ?? 3;

  const guarded: FetchLike = async (input, init) => {
    let currentUrl: string =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const baseInit: RequestInit =
      input instanceof Request
        ? {
            method: input.method,
            headers: input.headers,
            body: input.body,
            signal: input.signal,
            ...init,
          }
        : { ...init };

    // The timeout covers connection + response headers. Streaming bodies are bounded by size
    // and by the caller's signal, so long-running SSE streams are not cut off mid-answer.
    const headerTimeout = new AbortController();
    const signal = baseInit.signal
      ? AbortSignal.any([baseInit.signal, headerTimeout.signal])
      : headerTimeout.signal;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      validateOutboundUrl(currentUrl, options);
      const timer = setTimeout(
        () => headerTimeout.abort(new Error(`Request timed out after ${options.timeoutMs} ms`)),
        options.timeoutMs,
      );
      let response: Response;
      try {
        response = (await undiciFetch(currentUrl, {
          ...(baseInit as object),
          signal,
          redirect: 'manual',
          dispatcher,
        } as never)) as unknown as Response;
      } finally {
        clearTimeout(timer);
      }

      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
        const next = new URL(response.headers.get('location')!, currentUrl).toString();
        await response.body?.cancel().catch(() => undefined);
        currentUrl = next;
        continue;
      }

      const declared = Number(response.headers.get('content-length') ?? '0');
      if (declared > options.maxResponseBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw new ResponseTooLargeError(options.maxResponseBytes);
      }
      if (!response.body) return response;
      return new Response(limitBody(response.body, options.maxResponseBytes), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }
    throw new OutboundRequestBlockedError(`Too many redirects (max ${maxRedirects})`);
  };
  return guarded;
}
