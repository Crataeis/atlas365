import { describe, expect, it } from 'vitest';
import { detectEvidenceFlags, publisherForUrl, safeHttpUrl } from './evidence.js';
import { lexicalScore, significantTerms, splitMarkdownSections } from './markdown-sections.js';

describe('markdown sections', () => {
  it('splits on level 2/3 headings, keeps heading paths and code fences intact', () => {
    const md = [
      '# Title',
      'intro',
      '## Settings',
      'text',
      '### Require approval',
      '```powershell',
      '## not a heading inside code',
      '```',
      '## Next',
      'end',
    ].join('\n');
    const { title, sections } = splitMarkdownSections(md);
    expect(title).toBe('Title');
    expect(sections.map((s) => s.path)).toEqual([
      null,
      'Settings',
      'Settings > Require approval',
      'Next',
    ]);
    expect(sections[2]!.content).toContain('## not a heading inside code');
  });

  it('scores lexical relevance with heading weight', () => {
    const terms = significantTerms('How do I configure emergency access accounts?');
    expect(terms).toEqual(expect.arrayContaining(['configure', 'emergency', 'access', 'accounts']));
    expect(lexicalScore(terms, 'emergency access accounts', 'Emergency access')).toBeGreaterThan(
      lexicalScore(terms, 'printers', null),
    );
  });
});

describe('evidence helpers', () => {
  it('detects lifecycle and licensing signals', () => {
    expect(detectEvidenceFlags('Feature X (preview)', '')).toEqual(['preview']);
    expect(
      detectEvidenceFlags('Basic auth', 'Basic authentication is deprecated and will be retired.'),
    ).toEqual(['deprecated', 'retired']);
    expect(detectEvidenceFlags('PIM', 'Requires Microsoft Entra ID P2 licenses.')).toEqual([
      'licensing',
    ]);
    expect(detectEvidenceFlags('Overview', 'Plain content.')).toEqual([]);
  });

  it('accepts only absolute http(s) URLs', () => {
    expect(safeHttpUrl('https://learn.microsoft.com/x')).toBe('https://learn.microsoft.com/x');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('/relative')).toBeNull();
    expect(safeHttpUrl(42)).toBeNull();
  });

  it('derives the publisher from the URL host', () => {
    expect(publisherForUrl('https://learn.microsoft.com/a')).toBe('Microsoft');
    expect(publisherForUrl('https://www.nist.gov/x')).toBe('www.nist.gov');
  });
});
