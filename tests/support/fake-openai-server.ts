/**
 * Controlled OpenAI-compatible Chat Completions test double. Supports structured output requests
 * (non-streaming JSON) and streaming answers (SSE), and records every request for assertions.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  model: string;
  stream: boolean;
  responseFormat: string | null;
  messages: { role: string; content: string }[];
  headers: Record<string, string | string[] | undefined>;
}

export interface FakeOpenAiOptions {
  /** Returns the classification object for structured-output requests. */
  classify?: (req: RecordedRequest) => unknown;
  /** Returns the streamed answer text. */
  answer?: (req: RecordedRequest) => string;
  /** Simulated HTTP status for every request (e.g. 401). */
  failWithStatus?: number;
  /** Delay between streamed chunks (ms). */
  chunkDelayMs?: number;
}

export interface FakeOpenAiServer {
  baseUrl: string;
  requests: RecordedRequest[];
  embeddingRequests: { input: string[]; dimensions?: number; model: string }[];
  options: FakeOpenAiOptions;
  close(): Promise<void>;
}

export const DEFAULT_CLASSIFICATION = {
  intent: 'security',
  microsoft_related: true,
  compliance_relevant: true,
  needs_code_samples: false,
  domains: ['entra-id'],
  search_queries: ['emergency access accounts Microsoft Entra ID'],
  language: 'en',
};

/**
 * Deterministic test embedding: hashed bag of words (unit length). Texts that share words get a
 * high cosine similarity, which makes semantic search behaviour testable without a real model.
 */
export function fakeEmbedding(text: string, dimensions = 1536): number[] {
  const v = new Array<number>(dimensions).fill(0);
  for (const word of text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2)) {
    let h = 2166136261;
    for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
    v[Math.abs(h) % dimensions]! += 1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export async function startFakeOpenAiServer(
  options: FakeOpenAiOptions = {},
): Promise<FakeOpenAiServer> {
  const requests: RecordedRequest[] = [];
  const embeddingRequests: FakeOpenAiServer['embeddingRequests'] = [];
  const http: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    if (req.url?.endsWith('/embeddings')) {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        input: string[];
        dimensions?: number;
        model: string;
      };
      embeddingRequests.push(body);
      if (options.failWithStatus) {
        res.writeHead(options.failWithStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Simulated failure' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          model: body.model,
          data: body.input.map((text, index) => ({
            object: 'embedding',
            index,
            embedding: fakeEmbedding(text, body.dimensions ?? 1536),
          })),
          usage: {
            prompt_tokens: body.input.join(' ').length,
            total_tokens: body.input.join(' ').length,
          },
        }),
      );
      return;
    }
    if (!req.url?.endsWith('/chat/completions')) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      model: string;
      stream?: boolean;
      response_format?: { type: string };
      messages: { role: string; content: string }[];
    };
    const recorded: RecordedRequest = {
      model: body.model,
      stream: !!body.stream,
      responseFormat: body.response_format?.type ?? null,
      messages: body.messages,
      headers: req.headers,
    };
    requests.push(recorded);
    if (options.failWithStatus) {
      res.writeHead(options.failWithStatus, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Simulated failure', type: 'test' } }));
      return;
    }
    if (recorded.responseFormat) {
      const value = options.classify ? options.classify(recorded) : DEFAULT_CLASSIFICATION;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: body.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: JSON.stringify(value) },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
        }),
      );
      return;
    }
    const text = options.answer ? options.answer(recorded) : 'Answer. [1]';
    if (!recorded.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: body.model,
          choices: [
            { index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
        }),
      );
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const base = {
      id: 'chatcmpl-test',
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model: body.model,
    };
    const pieces = text.match(/.{1,12}/gs) ?? [];
    for (const piece of pieces) {
      if (res.destroyed) return;
      res.write(
        `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`,
      );
      if (options.chunkDelayMs) await new Promise((r) => setTimeout(r, options.chunkDelayMs));
    }
    res.write(
      `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({ ...base, choices: [], usage: { prompt_tokens: 900, completion_tokens: 120, total_tokens: 1020 } })}\n\n`,
    );
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const port = (http.address() as AddressInfo).port;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    embeddingRequests,
    options,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}
