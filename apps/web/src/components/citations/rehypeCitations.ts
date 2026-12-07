import type { Element, ElementContent, Root, RootContent, Text } from 'hast';

export interface RehypeCitationsOptions {
  /** Citation numbers that exist for the message; other `[n]` markers stay plain text. */
  indices: ReadonlySet<number>;
}

/** Elements whose text must never be rewritten (code, links, raw blocks). */
const SKIP_TAGS = new Set(['code', 'pre', 'kbd', 'samp', 'a', 'script', 'style', 'textarea']);
const MARKER = /\[(\d{1,4})\]/g;

/** hast property set on generated citation elements (rendered as `data-citation`). */
export const CITATION_PROPERTY = 'dataCitation';

function citationElement(index: number): Element {
  return {
    type: 'element',
    tagName: 'sup',
    properties: { [CITATION_PROPERTY]: index },
    children: [{ type: 'text', value: `[${index}]` }],
  };
}

function splitText(node: Text, indices: ReadonlySet<number>): (Text | Element)[] | null {
  const value = node.value;
  MARKER.lastIndex = 0;
  let match: RegExpExecArray | null;
  let last = 0;
  const parts: (Text | Element)[] = [];
  while ((match = MARKER.exec(value)) !== null) {
    const index = Number(match[1]);
    if (!indices.has(index)) continue;
    if (match.index > last) parts.push({ type: 'text', value: value.slice(last, match.index) });
    parts.push(citationElement(index));
    last = match.index + match[0].length;
  }
  if (parts.length === 0) return null;
  if (last < value.length) parts.push({ type: 'text', value: value.slice(last) });
  return parts;
}

function transform(parent: Root | Element, indices: ReadonlySet<number>): void {
  const next: (RootContent | ElementContent)[] = [];
  let changed = false;
  for (const child of parent.children) {
    if (child.type === 'text') {
      const parts = splitText(child, indices);
      if (parts) {
        next.push(...parts);
        changed = true;
        continue;
      }
    } else if (child.type === 'element' && !SKIP_TAGS.has(child.tagName)) {
      transform(child, indices);
    }
    next.push(child);
  }
  if (changed) (parent as { children: (RootContent | ElementContent)[] }).children = next;
}

/**
 * Rehype plugin turning inline `[n]` citation markers in prose into `<sup data-citation="n">`
 * elements. Text inside code blocks, inline code and links is left untouched.
 */
export function rehypeCitations(options: RehypeCitationsOptions) {
  return (tree: Root) => {
    if (options.indices.size > 0) transform(tree, options.indices);
  };
}
