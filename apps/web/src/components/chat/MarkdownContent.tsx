import { memo, useMemo } from 'react';
import Markdown, { type Components, type Options } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { makeStyles, tokens } from '@fluentui/react-components';
import type { Element } from 'hast';
import type { Citation } from '@atlas365/shared-types';
import { CITATION_PROPERTY, rehypeCitations } from '../citations/rehypeCitations';
import { CitationMarker } from '../citations/CitationMarker';
import { isSafeHttpUrl } from '../citations/citationMeta';
import { CodeBlock } from './CodeBlock';
import { HIGHLIGHT_ALIASES, HIGHLIGHT_LANGUAGES } from './highlightLanguages';

const useStyles = makeStyles({
  root: {
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase400,
    overflowWrap: 'anywhere',
    '& > :first-child': { marginTop: 0 },
    '& > :last-child': { marginBottom: 0 },
    '& p': { marginBlock: tokens.spacingVerticalS },
    '& h1, & h2, & h3, & h4': {
      marginBlock: `${tokens.spacingVerticalM} ${tokens.spacingVerticalS}`,
      lineHeight: tokens.lineHeightBase500,
    },
    '& h1': { fontSize: tokens.fontSizeBase500 },
    '& h2': { fontSize: tokens.fontSizeBase400 },
    '& h3, & h4': { fontSize: tokens.fontSizeBase300 },
    '& ul, & ol': { paddingInlineStart: '1.5em', marginBlock: tokens.spacingVerticalS },
    '& li': { marginBlock: '2px' },
    '& :not(pre) > code': {
      fontFamily: tokens.fontFamilyMonospace,
      fontSize: '0.9em',
      backgroundColor: tokens.colorNeutralBackground3,
      border: `1px solid ${tokens.colorNeutralStroke2}`,
      borderRadius: tokens.borderRadiusSmall,
      padding: '0 4px',
    },
    '& blockquote': {
      margin: `${tokens.spacingVerticalS} 0`,
      paddingInlineStart: tokens.spacingHorizontalM,
      borderLeft: `3px solid ${tokens.colorNeutralStroke1}`,
      color: tokens.colorNeutralForeground2,
    },
    '& a': { color: tokens.colorBrandForegroundLink },
    '& table': { borderCollapse: 'collapse', fontSize: tokens.fontSizeBase200 },
    '& th, & td': {
      border: `1px solid ${tokens.colorNeutralStroke2}`,
      padding: '4px 8px',
      textAlign: 'start',
      verticalAlign: 'top',
    },
    '& th': { backgroundColor: tokens.colorNeutralBackground3 },
    '& hr': { border: 'none', borderTop: `1px solid ${tokens.colorNeutralStroke2}` },
  },
  tableWrap: { overflowX: 'auto', marginBlock: tokens.spacingVerticalS },
});

function codeLanguage(pre: Element | undefined): string | null {
  const code = pre?.children.find(
    (c): c is Element => c.type === 'element' && c.tagName === 'code',
  );
  const raw: unknown = code?.properties?.className;
  const classes = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === 'string'
      ? raw.split(' ')
      : [];
  const lang = classes.find((c) => c.startsWith('language-'));
  return lang ? lang.slice('language-'.length) : null;
}

interface Props {
  content: string;
  citations?: readonly Citation[];
}

/**
 * Renders assistant Markdown (GFM + syntax highlighting). Inline `[n]` markers that match a
 * known citation become clickable citation buttons; markers in code are never touched.
 */
export const MarkdownContent = memo(function MarkdownContent({ content, citations = [] }: Props) {
  const styles = useStyles();
  const byIndex = useMemo(() => new Map(citations.map((c) => [c.index, c])), [citations]);
  const rehypePlugins = useMemo<Options['rehypePlugins']>(
    () => [
      [rehypeCitations, { indices: new Set(byIndex.keys()) }],
      [
        rehypeHighlight,
        { detect: false, languages: HIGHLIGHT_LANGUAGES, aliases: HIGHLIGHT_ALIASES },
      ],
    ],
    [byIndex],
  );

  const components = useMemo<Components>(
    () => ({
      sup: ({ node, children, ...props }) => {
        const value = node?.properties?.[CITATION_PROPERTY];
        const citation = value !== undefined ? byIndex.get(Number(value)) : undefined;
        return citation ? <CitationMarker citation={citation} /> : <sup {...props}>{children}</sup>;
      },
      pre: ({ node, children }) => <CodeBlock language={codeLanguage(node)}>{children}</CodeBlock>,
      a: ({ node: _node, href, children, ...props }) =>
        href && isSafeHttpUrl(href) ? (
          <a {...props} href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span>{children}</span>
        ),
      table: ({ node: _node, ...props }) => (
        <div className={styles.tableWrap}>
          <table {...props} />
        </div>
      ),
    }),
    [byIndex, styles.tableWrap],
  );

  return (
    <div className={styles.root}>
      <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={rehypePlugins} components={components}>
        {content}
      </Markdown>
    </div>
  );
});
