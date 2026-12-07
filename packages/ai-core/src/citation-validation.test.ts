import { describe, expect, it } from 'vitest';
import {
  normalizeUrl,
  splitProseAndCode,
  stripCitationMarkers,
  validateAnswer,
} from './citation-validation.js';

const base = {
  validIndices: new Set([1, 2, 3]),
  allowedUrls: [
    'https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/security-emergency-access',
  ],
  evidenceText: 'Use NIST SP 800-53 control AC-2 for account management.',
};

describe('validateAnswer', () => {
  it('keeps valid markers and removes markers that do not reference retrieved sources', () => {
    const r = validateAnswer({
      ...base,
      answer: 'Use two accounts [1][4]. Exclude them from CA [2, 7]. Also [12].',
    });
    expect(r.content).toBe('Use two accounts [1]. Exclude them from CA [2]. Also.');
    expect([...r.citedIndices].sort()).toEqual([1, 2]);
    expect(r.invalidMarkers).toEqual(['[4]', '[7]', '[12]']);
    expect(r.validMarkerCount).toBe(2);
  });

  it('never modifies code blocks or inline code', () => {
    const answer = 'Run this [1]:\n\n```powershell\n$a = $list[9]\n```\n\nAnd `$b[8]` too [5].';
    const r = validateAnswer({ ...base, answer });
    expect(r.content).toContain('$a = $list[9]');
    expect(r.content).toContain('`$b[8]`');
    expect(r.invalidMarkers).toEqual(['[5]']);
  });

  it('removes links that were not retrieved, keeping allowed ones (locale-insensitive)', () => {
    const answer =
      'See [the docs](https://learn.microsoft.com/entra/identity/role-based-access-control/security-emergency-access) and https://evil.example/x. Also <https://made-up.microsoft.com/page>.';
    const r = validateAnswer({ ...base, answer });
    expect(r.content).toContain(
      '[the docs](https://learn.microsoft.com/entra/identity/role-based-access-control/security-emergency-access)',
    );
    expect(r.content).not.toContain('evil.example');
    expect(r.content).not.toContain('made-up.microsoft.com');
    expect(r.removedLinks).toEqual([
      'https://made-up.microsoft.com/page',
      'https://evil.example/x',
    ]);
  });

  it('flags control identifiers that are not present in retrieved evidence', () => {
    const r = validateAnswer({
      ...base,
      answer:
        'This relates to AC-2 and IA-5(1), CIS 1.1.4 and BIO 9.2.3. Exams like SC-300 are not controls.',
    });
    expect(r.unverifiedControlIds).toEqual(
      expect.arrayContaining(['IA-5(1)', 'CIS 1.1.4', 'BIO 9.2.3']),
    );
    expect(r.unverifiedControlIds).not.toContain('AC-2');
    expect(r.unverifiedControlIds.join()).not.toContain('SC-300');
  });

  it('measures statement coverage', () => {
    const answer = [
      '## Recommendation',
      '',
      '- Create at least two cloud-only emergency access accounts for break glass scenarios. [1]',
      '- Monitor sign-in activity of these accounts and alert on every use of them in the tenant.',
      '',
      'Short line.',
    ].join('\n');
    const r = validateAnswer({ ...base, answer });
    expect(r.citedStatements).toBe(1);
    expect(r.uncitedStatements).toBe(1);
  });
});

describe('helpers', () => {
  it('splits prose and code', () => {
    const segments = splitProseAndCode('a `b` c\n```js\nx\n```\nd');
    expect(segments.map((s) => s.kind)).toEqual(['prose', 'code', 'prose', 'code', 'prose']);
  });

  it('normalises URLs for comparison', () => {
    expect(normalizeUrl('https://www.Learn.microsoft.com/en-us/a/b/?view=x#y')).toBe(
      'learn.microsoft.com/a/b',
    );
    expect(normalizeUrl('nope')).toBeNull();
  });

  it('strips citation markers from history', () => {
    expect(stripCitationMarkers('Fact [1][2]. Link [text](https://x).')).toBe(
      'Fact . Link [text](https://x).',
    );
  });
});
