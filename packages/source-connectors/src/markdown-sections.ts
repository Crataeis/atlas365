export interface MarkdownSection {
  heading: string | null;
  /** Heading path, e.g. "Configure role settings > Require approval". */
  path: string | null;
  content: string;
}

/**
 * Splits Markdown into sections at level 2 and 3 headings while keeping fenced code blocks
 * intact. Each section keeps its heading so citations can point at the relevant section.
 */
export function splitMarkdownSections(markdown: string): {
  title: string | null;
  sections: MarkdownSection[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let title: string | null = null;
  const sections: MarkdownSection[] = [];
  let current: { heading: string | null; h2: string | null; lines: string[] } = {
    heading: null,
    h2: null,
    lines: [],
  };
  let h2: string | null = null;
  let inFence = false;

  const flush = () => {
    const content = current.lines.join('\n').trim();
    if (content) {
      const path =
        current.heading && current.h2 && current.h2 !== current.heading
          ? `${current.h2} > ${current.heading}`
          : current.heading;
      sections.push({ heading: current.heading, path, content });
    }
  };

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence) {
      const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
      if (m) {
        const level = m[1]!.length;
        const text = m[2]!.trim();
        if (level === 1) {
          title ??= text;
          continue;
        }
        flush();
        if (level === 2) h2 = text;
        current = { heading: text, h2: level === 3 ? h2 : text, lines: [] };
        continue;
      }
    }
    current.lines.push(line);
  }
  flush();
  return { title, sections };
}

const STOPWORDS = new Set(
  'the and for with that this from what how are can does should into your you our not use using when which have has was were will would about there their them then than also more most such only other each over under after before between while where who why all any been being both but could did doing during few its may might must per same some very via een het de van en voor met hoe wat welke zijn wordt kan niet ook bij naar door als over onder'.split(
    ' ',
  ),
);

export function significantTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}\p{N}-]+/u)
        .filter((t) => t.length >= 3 && !STOPWORDS.has(t)),
    ),
  ];
}

/** Simple lexical relevance score: share of query terms present in the text, weighted by heading hits. */
export function lexicalScore(
  terms: readonly string[],
  text: string,
  heading?: string | null,
): number {
  if (terms.length === 0) return 0;
  const body = text.toLowerCase();
  const head = (heading ?? '').toLowerCase();
  let score = 0;
  for (const t of terms) {
    if (body.includes(t)) score += 1;
    if (head.includes(t)) score += 1.5;
  }
  return score / terms.length;
}
