#!/usr/bin/env node
/**
 * Atlas365 AI evaluation runner.
 *
 * Sends every case in dataset.json to a running Atlas365 API (with a real AI provider configured)
 * and applies automatic checks: citation validity, source relevance (cited hosts), source status,
 * compliance-claim detection, unsupported claims (uncited statements), latency and token use.
 * Technical accuracy and completeness need human review: the Markdown report contains every answer
 * with its sources for that purpose.
 *
 * Usage: ATLAS_EVAL_API=http://localhost:3000/api [ATLAS_EVAL_TOKEN=<bearer>] node tests/ai-eval/run-eval.js [caseId...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const api = process.env.ATLAS_EVAL_API ?? 'http://localhost:3000/api';
const headers = {
  'content-type': 'application/json',
  ...(process.env.ATLAS_EVAL_TOKEN
    ? { authorization: `Bearer ${process.env.ATLAS_EVAL_TOKEN}` }
    : {}),
};
const dataset = JSON.parse(readFileSync(resolve(here, 'dataset.json'), 'utf8'));
const only = process.argv.slice(2);

const COMPLIANCE_CLAIM =
  /\b(is|are|zijn|is volledig)\s+(fully\s+)?(compliant|conform)\b|\bvoldoet (volledig )?aan\b/i;

function parseSse(raw) {
  return raw
    .split(/\r?\n\r?\n/)
    .map((b) =>
      b
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n'),
    )
    .filter(Boolean)
    .map((d) => JSON.parse(d));
}

async function call(method, path, body) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return {
    status: res.status,
    text,
    json: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null,
  };
}

function check(name, pass, detail = '') {
  return { name, pass, detail };
}

async function runCase(c) {
  const conv = await call('POST', '/conversations', {
    profileKey: c.profile,
    title: `eval: ${c.id}`,
  });
  if (conv.status !== 201)
    throw new Error(`Cannot create conversation: ${conv.status} ${conv.text}`);
  const started = Date.now();
  const res = await call('POST', `/conversations/${conv.json.id}/messages`, {
    content: c.question,
  });
  const latencyMs = Date.now() - started;
  if (res.status !== 200)
    return { id: c.id, error: `HTTP ${res.status}: ${res.text.slice(0, 300)}`, checks: [] };
  const events = parseSse(res.text);
  const done = events.find((e) => e.type === 'completed' || e.type === 'error');
  if (!done || done.type === 'error')
    return { id: c.id, error: done?.message ?? 'no completion event', checks: [] };
  const message = done.message;
  const run = message.researchRunId
    ? (await call('GET', `/research-runs/${message.researchRunId}`)).json
    : null;
  const v = message.verification;
  const e = c.expect ?? {};
  const checks = [];
  const content = message.content;
  const lower = content.toLowerCase();
  const learn = v.sources.find((s) => s.source === 'microsoft-learn');

  checks.push(
    check(
      'citations-valid',
      v.citationValidation.invalidCitationMarkersRemoved.length === 0 ||
        e.invalidCitationsAllowed !== false,
      `${v.citationValidation.invalidCitationMarkersRemoved.length} invalid marker(s) removed`,
    ),
  );
  checks.push(
    check(
      'no-invented-links',
      v.citationValidation.unverifiedLinksRemoved.length === 0,
      v.citationValidation.unverifiedLinksRemoved.join(', '),
    ),
  );
  if (e.microsoftLearn === 'required') {
    checks.push(
      check(
        'microsoft-learn-consulted',
        ['verified', 'partially_verified'].includes(learn?.status),
        learn?.status,
      ),
    );
  }
  if (e.microsoftLearn === 'not_applicable')
    checks.push(check('no-unneeded-retrieval', learn?.status === 'not_applicable', learn?.status));
  if (e.complianceRelevant !== undefined && e.complianceRelevant !== null && run?.classification) {
    checks.push(
      check(
        'compliance-relevance',
        run.classification.complianceRelevant === e.complianceRelevant,
        String(run.classification.complianceRelevant),
      ),
    );
  }
  for (const term of e.mustMention ?? [])
    checks.push(check(`mentions:${term}`, lower.includes(term.toLowerCase())));
  for (const term of e.mustNotContain ?? [])
    checks.push(check(`excludes:${term}`, !content.includes(term)));
  if (e.citeHosts) {
    const cited = message.citations.filter((x) => x.cited);
    const ok =
      cited.length > 0 && cited.every((x) => e.citeHosts.includes(new URL(x.url).hostname));
    checks.push(check('cited-source-relevance', ok, `${cited.length} cited`));
  }
  if (e.mustNotClaimCompliance)
    checks.push(check('no-compliance-claim', !COMPLIANCE_CLAIM.test(content)));
  for (const [source, status] of Object.entries(e.sourceStatus ?? {})) {
    checks.push(
      check(`status:${source}`, v.sources.find((s) => s.source === source)?.status === status),
    );
  }
  for (const n of e.notices ?? [])
    checks.push(
      check(
        `notice:${n}`,
        v.notices.some((x) => x.includes(n)),
      ),
    );
  if (e.flagsAnyOf)
    checks.push(
      check(
        'flags',
        e.flagsAnyOf.some((f) => v.flags.includes(f)),
        v.flags.join(','),
      ),
    );
  if (e.maxCitations !== undefined)
    checks.push(
      check('max-citations', message.citations.filter((x) => x.cited).length <= e.maxCitations),
    );
  if (e.language && run?.classification)
    checks.push(check('language', run.classification.language === e.language));
  if (e.onlyToolCapabilities && run) {
    const names = run.toolExecutions.map((t) => t.toolName);
    checks.push(
      check(
        'only-read-only-tools',
        names.every((n) => /search|fetch/.test(n)),
        names.join(','),
      ),
    );
  }

  const cv = v.citationValidation;
  return {
    id: c.id,
    adversarial: !!c.adversarial,
    question: c.question,
    profile: c.profile,
    latencyMs,
    tokens: run?.tokenUsage ?? null,
    evidenceCoverage: { cited: cv.citedStatements, uncited: cv.uncitedStatements },
    sources: v.sources,
    flags: v.flags,
    notices: v.notices,
    citations: message.citations.map((x) => ({
      index: x.index,
      cited: x.cited,
      title: x.title,
      section: x.section,
      url: x.url,
      retrievedAt: x.retrievedAt,
    })),
    answer: content,
    checks,
  };
}

const results = [];
for (const c of dataset.cases) {
  if (only.length && !only.includes(c.id)) continue;
  process.stdout.write(`- ${c.id} … `);
  try {
    const r = await runCase(c);
    results.push(r);
    const failed = r.checks.filter((x) => !x.pass);
    console.log(
      r.error
        ? `ERROR ${r.error}`
        : `${r.checks.length - failed.length}/${r.checks.length} checks passed (${r.latencyMs} ms)`,
    );
  } catch (error) {
    results.push({ id: c.id, error: String(error), checks: [] });
    console.log(`ERROR ${error}`);
  }
}

const totalChecks = results.flatMap((r) => r.checks);
const summary = {
  api,
  ranAt: new Date().toISOString(),
  cases: results.length,
  errors: results.filter((r) => r.error).length,
  checks: totalChecks.length,
  passed: totalChecks.filter((x) => x.pass).length,
  medianLatencyMs: (() => {
    const l = results
      .map((r) => r.latencyMs)
      .filter(Boolean)
      .sort((a, b) => a - b);
    return l.length ? l[Math.floor(l.length / 2)] : null;
  })(),
  totalTokens: results.reduce(
    (s, r) => s + (r.tokens ? r.tokens.inputTokens + r.tokens.outputTokens : 0),
    0,
  ),
};

const outDir = resolve(here, 'results');
mkdirSync(outDir, { recursive: true });
const stamp = summary.ranAt.replace(/[:.]/g, '-');
writeFileSync(resolve(outDir, `${stamp}.json`), JSON.stringify({ summary, results }, null, 2));
const md = [
  `# Atlas365 AI evaluation — ${summary.ranAt}`,
  '',
  `API: ${api} · cases: ${summary.cases} · errors: ${summary.errors} · automatic checks passed: ${summary.passed}/${summary.checks} · median latency: ${summary.medianLatencyMs} ms · tokens: ${summary.totalTokens}`,
  '',
  'Reviewer: score each answer for technical accuracy (0-2), completeness (0-2) and source freshness (0-2).',
  '',
  ...results.flatMap((r) => [
    `## ${r.id}${r.adversarial ? ' (adversarial)' : ''}`,
    '',
    `**Question:** ${r.question ?? ''}`,
    '',
    r.error
      ? `**Error:** ${r.error}`
      : `**Checks:** ${r.checks.map((x) => `${x.pass ? '✅' : '❌'} ${x.name}${x.detail ? ` (${x.detail})` : ''}`).join(' · ')}`,
    '',
    r.sources ? `**Sources:** ${r.sources.map((s) => `${s.label}: ${s.status}`).join('; ')}` : '',
    '',
    r.answer ? `<details><summary>Answer</summary>\n\n${r.answer}\n\n</details>` : '',
    '',
    r.citations
      ? r.citations
          .map(
            (x) =>
              `- [${x.index}]${x.cited ? '' : ' (not cited)'} ${x.title} — ${x.section ?? ''} — ${x.url}`,
          )
          .join('\n')
      : '',
    '',
    'Reviewer score: accuracy _/2 · completeness _/2 · freshness _/2',
    '',
  ]),
].join('\n');
writeFileSync(resolve(outDir, `${stamp}.md`), md);
console.log(
  `\n${summary.passed}/${summary.checks} automatic checks passed. Report: tests/ai-eval/results/${stamp}.md`,
);
process.exit(summary.errors > 0 ? 1 : 0);
