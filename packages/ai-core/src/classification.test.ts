import { describe, expect, it } from 'vitest';
import type { ChatProvider } from '@atlas365/ai-providers';
import { KNOWLEDGE_DOMAIN_SEED } from '@atlas365/database';
import {
  classifyHeuristically,
  classifyQuestion,
  detectLanguage,
  matchDomains,
} from './classification.js';

const domains = KNOWLEDGE_DOMAIN_SEED;

describe('heuristic classification', () => {
  it('matches configured knowledge domains on word boundaries', () => {
    expect(matchDomains('How should PIM be configured for privileged roles?', domains)).toEqual(
      expect.arrayContaining(['pim']),
    );
    expect(matchDomains('What are the security implications of using GDAP?', domains)).toContain(
      'gdap',
    );
    expect(matchDomains('Differences between Microsoft Entra ID P1 and P2', domains)).toEqual(
      expect.arrayContaining(['entra-id', 'licensing']),
    );
    expect(matchDomains('pimple teamsters', domains)).toEqual([]);
  });

  it('classifies intent, Microsoft relevance and compliance relevance', () => {
    const security = classifyHeuristically(
      'How should administrative workstations be secured with Intune?',
      domains,
    );
    expect(security).toMatchObject({
      intent: 'security',
      microsoftRelated: true,
      complianceRelevant: true,
      method: 'heuristic',
    });
    const trouble = classifyHeuristically('Sign-in fails with AADSTS50076 in Entra', domains);
    expect(trouble).toMatchObject({ intent: 'troubleshooting', complianceRelevant: false });
    const chit = classifyHeuristically('hello there', domains);
    expect(chit).toMatchObject({ intent: 'general', microsoftRelated: false });
  });

  it('detects Dutch and English', () => {
    expect(
      detectLanguage('Hoe moet ik de noodtoegangsaccounts configureren voor onze tenant?'),
    ).toBe('nl');
    expect(detectLanguage('How should we configure emergency access accounts?')).toBe('en');
  });
});

describe('model classification', () => {
  const provider = (impl: ChatProvider['completeStructured']): ChatProvider => ({
    kind: 'test',
    streamChat: async function* () {},
    completeStructured: impl,
    testConnection: async () => ({ ok: true, message: '', durationMs: 0 }),
  });

  it('merges model output with deterministic domain matches and drops unknown domains', async () => {
    const result = await classifyQuestion({
      provider: provider(async (req) => ({
        value: req.parse({
          intent: 'architecture',
          microsoft_related: true,
          compliance_relevant: false,
          needs_code_samples: false,
          domains: ['made-up-domain', 'conditional-access'],
          search_queries: ['conditional access policy design'],
          language: 'en',
        }),
        usage: { inputTokens: 1, outputTokens: 1 },
      })),
      model: 'm',
      strictSchema: true,
      question: 'How should Conditional Access policies be designed for GDAP partners?',
      history: [],
      domains,
    });
    expect(result.classification.domains).toEqual(
      expect.arrayContaining(['conditional-access', 'gdap']),
    );
    expect(result.classification.domains).not.toContain('made-up-domain');
    // Architecture questions are always compliance-relevant (application rule).
    expect(result.classification.complianceRelevant).toBe(true);
  });

  it('forces documentation retrieval for Microsoft questions even if the model returns no queries', async () => {
    const result = await classifyQuestion({
      provider: provider(async (req) => ({
        value: req.parse({
          intent: 'factual',
          microsoft_related: false,
          compliance_relevant: false,
          needs_code_samples: false,
          domains: [],
          search_queries: [],
          language: 'en',
        }),
        usage: null,
      })),
      model: 'm',
      strictSchema: true,
      question: 'What does Intune Autopilot device preparation do?',
      history: [],
      domains,
    });
    expect(result.classification.microsoftRelated).toBe(true);
    expect(result.classification.searchQueries.length).toBeGreaterThan(0);
  });

  it('falls back to heuristics when the model fails', async () => {
    const result = await classifyQuestion({
      provider: provider(async () => {
        throw new Error('boom');
      }),
      model: 'm',
      strictSchema: true,
      question: 'Configure Exchange Online DKIM',
      history: [],
      domains,
    });
    expect(result.classification.method).toBe('heuristic');
    expect(result.fallbackReason).toBe('boom');
    expect(result.classification.domains).toContain('exchange-online');
  });
});
