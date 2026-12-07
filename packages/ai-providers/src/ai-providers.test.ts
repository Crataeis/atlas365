import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  startFakeOpenAiServer,
  type FakeOpenAiServer,
} from '../../../tests/support/fake-openai-server.js';
import { AiProviderError } from './types.js';
import { azureOpenAiBaseUrl, createChatProvider } from './factory.js';

const policy = { privateHostAllowlist: ['127.0.0.1'] };

describe('azureOpenAiBaseUrl', () => {
  it.each([
    ['https://contoso.openai.azure.com', 'https://contoso.openai.azure.com/openai/v1/'],
    ['https://contoso.openai.azure.com/', 'https://contoso.openai.azure.com/openai/v1/'],
    ['https://contoso.openai.azure.com/openai', 'https://contoso.openai.azure.com/openai/v1/'],
    ['https://contoso.openai.azure.com/openai/v1', 'https://contoso.openai.azure.com/openai/v1/'],
    [
      'https://contoso.services.ai.azure.com/openai/v1/?x=1',
      'https://contoso.services.ai.azure.com/openai/v1/',
    ],
  ])('%s → %s', (input, expected) => {
    expect(azureOpenAiBaseUrl(input)).toBe(expected);
  });
});

describe('createChatProvider', () => {
  it('validates authentication settings and endpoints', () => {
    expect(() =>
      createChatProvider({
        type: 'azure-openai',
        endpoint: 'https://x.openai.azure.com',
        authType: 'api-key',
        outboundPolicy: policy,
      }),
    ).toThrow(/API key/);
    expect(() =>
      createChatProvider({
        type: 'openai-compatible',
        endpoint: 'https://api.example.com/v1',
        authType: 'entra-id',
        outboundPolicy: policy,
      }),
    ).toThrow(/Azure OpenAI/);
    expect(() =>
      createChatProvider({
        type: 'openai-compatible',
        endpoint: 'http://10.0.0.1/v1',
        authType: 'none',
        outboundPolicy: { privateHostAllowlist: [] },
      }),
    ).toThrow();
  });
});

describe('OpenAI-compatible provider (against a test double)', () => {
  let server: FakeOpenAiServer;
  beforeAll(async () => {
    server = await startFakeOpenAiServer({
      answer: () => 'Hello from the stub model.',
      classify: () => ({ ok: true, n: 3 }),
    });
  });
  afterAll(async () => server.close());

  const provider = () =>
    createChatProvider({
      type: 'openai-compatible',
      endpoint: server.baseUrl,
      authType: 'api-key',
      apiKey: 'sk-test',
      outboundPolicy: policy,
    });

  it('streams text and reports token usage', async () => {
    let text = '';
    let usage;
    for await (const chunk of provider().streamChat({
      model: 'stub',
      messages: [{ role: 'user', content: 'hi' }],
    })) {
      if (chunk.type === 'text') text += chunk.text;
      if (chunk.type === 'usage') usage = chunk.usage;
    }
    expect(text).toBe('Hello from the stub model.');
    expect(usage).toEqual({ inputTokens: 900, outputTokens: 120 });
    expect(server.requests.at(-1)!.headers['authorization']).toBe('Bearer sk-test');
  });

  it('returns validated structured output', async () => {
    const result = await provider().completeStructured({
      model: 'stub',
      messages: [{ role: 'user', content: 'classify' }],
      schemaName: 'x',
      jsonSchema: { type: 'object' },
      strictSchema: true,
      parse: (v) => z.object({ ok: z.boolean(), n: z.number() }).parse(v),
    });
    expect(result.value).toEqual({ ok: true, n: 3 });
    await expect(
      provider().completeStructured({
        model: 'stub',
        messages: [{ role: 'user', content: 'classify' }],
        schemaName: 'x',
        jsonSchema: { type: 'object' },
        strictSchema: false,
        parse: (v) => z.object({ missing: z.string() }).parse(v),
      }),
    ).rejects.toMatchObject({ code: 'invalid_output' });
  });

  it('throws an abort error instead of ending silently when the request is aborted', async () => {
    server.options.chunkDelayMs = 30;
    const controller = new AbortController();
    const iterate = async () => {
      for await (const chunk of provider().streamChat({
        model: 'stub',
        messages: [{ role: 'user', content: 'hi' }],
        signal: controller.signal,
      })) {
        if (chunk.type === 'text') controller.abort();
      }
    };
    await expect(iterate()).rejects.toMatchObject({ code: 'aborted' });
    server.options.chunkDelayMs = 0;
  });

  it('maps authentication failures without leaking response bodies', async () => {
    server.options.failWithStatus = 401;
    try {
      const result = await provider().testConnection('stub');
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/Authentication failed/);
      await expect(
        (async () => {
          for await (const _ of provider().streamChat({
            model: 'stub',
            messages: [{ role: 'user', content: 'hi' }],
          }))
            void _;
        })(),
      ).rejects.toBeInstanceOf(AiProviderError);
    } finally {
      server.options.failWithStatus = undefined;
    }
  });
});
