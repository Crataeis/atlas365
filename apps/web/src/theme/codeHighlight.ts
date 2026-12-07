import { makeStyles } from '@fluentui/react-components';

/**
 * highlight.js token colours (GitHub light / GitHub dark palettes), scoped to the code block
 * container so they follow the active Fluent theme instead of a global stylesheet.
 */
type Palette = Record<
  | 'base'
  | 'keyword'
  | 'title'
  | 'attr'
  | 'string'
  | 'comment'
  | 'number'
  | 'meta'
  | 'tag'
  | 'builtin'
  | 'deletion'
  | 'addition',
  string
>;

const light: Palette = {
  base: '#24292f',
  keyword: '#cf222e',
  title: '#8250df',
  attr: '#0550ae',
  string: '#0a3069',
  comment: '#6e7781',
  number: '#0550ae',
  meta: '#953800',
  tag: '#116329',
  builtin: '#953800',
  deletion: '#82071e',
  addition: '#116329',
};

const dark: Palette = {
  base: '#e6edf3',
  keyword: '#ff7b72',
  title: '#d2a8ff',
  attr: '#79c0ff',
  string: '#a5d6ff',
  comment: '#8b949e',
  number: '#79c0ff',
  meta: '#ffa657',
  tag: '#7ee787',
  builtin: '#ffa657',
  deletion: '#ffdcd7',
  addition: '#aff5b4',
};

function rules(p: Palette) {
  return {
    color: p.base,
    '& .hljs-doctag, & .hljs-keyword, & .hljs-meta .hljs-keyword, & .hljs-template-tag, & .hljs-template-variable, & .hljs-type, & .hljs-variable.language_':
      { color: p.keyword },
    '& .hljs-title, & .hljs-title.class_, & .hljs-title.class_.inherited__, & .hljs-title.function_':
      { color: p.title },
    '& .hljs-attr, & .hljs-attribute, & .hljs-literal, & .hljs-meta, & .hljs-number, & .hljs-operator, & .hljs-variable, & .hljs-selector-attr, & .hljs-selector-class, & .hljs-selector-id':
      { color: p.attr },
    '& .hljs-regexp, & .hljs-string, & .hljs-meta .hljs-string': { color: p.string },
    '& .hljs-built_in, & .hljs-symbol': { color: p.builtin },
    '& .hljs-comment, & .hljs-code, & .hljs-formula': { color: p.comment, fontStyle: 'italic' },
    '& .hljs-name, & .hljs-quote, & .hljs-selector-tag, & .hljs-selector-pseudo': { color: p.tag },
    '& .hljs-subst': { color: p.base },
    '& .hljs-section': { color: p.attr, fontWeight: 'bold' },
    '& .hljs-bullet': { color: p.meta },
    '& .hljs-emphasis': { fontStyle: 'italic' },
    '& .hljs-strong': { fontWeight: 'bold' },
    '& .hljs-addition': { color: p.addition },
    '& .hljs-deletion': { color: p.deletion },
    '& .hljs-number + .hljs-number': { color: p.number },
  } as const;
}

export const useCodeHighlightStyles = makeStyles({
  light: rules(light),
  dark: rules(dark),
});
