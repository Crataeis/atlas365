import { useState } from 'react';
import {
  Badge,
  Button,
  Caption1,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  makeStyles,
  tokens,
  mergeClasses,
} from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import type { KnowledgeSearchHit } from '@atlas365/shared-types';
import { useKnowledgeSearch } from '../../hooks/useKnowledge';
import { AppLink } from '../common/AppLink';
import { ErrorMessageBar } from '../common/ErrorMessageBar';
import { SOURCE_CATEGORY_LABELS } from './knowledgeMeta';

const useStyles = makeStyles({
  form: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    marginBottom: tokens.spacingVerticalM,
    '& > :first-child': { flex: '1 1 320px' },
  },
  submit: { marginTop: '26px' },
  results: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  hit: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingHorizontalM,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  hitHeader: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  title: { fontWeight: tokens.fontWeightSemibold },
  meta: { color: tokens.colorNeutralForeground3 },
  score: { fontFamily: tokens.fontFamilyMonospace, marginLeft: 'auto' },
  text: {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground2,
    display: '-webkit-box',
    WebkitLineClamp: 5,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  bar: { marginBottom: tokens.spacingVerticalM },
});

function pages(hit: KnowledgeSearchHit): string | null {
  if (hit.pageFrom === null) return null;
  return hit.pageTo !== null && hit.pageTo !== hit.pageFrom
    ? `pages ${hit.pageFrom}–${hit.pageTo}`
    : `page ${hit.pageFrom}`;
}

/** Runs a search against the knowledge index to check what the assistant would retrieve. */
export function TestSearchPanel() {
  const styles = useStyles();
  const search = useKnowledgeSearch();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const q = query.trim();
    if (q.length < 2) {
      setError('Enter at least 2 characters.');
      return;
    }
    setError(null);
    search.mutate({ query: q, limit: 10 });
  };

  const result = search.data;
  return (
    <div>
      <form
        className={styles.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field
          label="Search query"
          validationMessage={error ?? undefined}
          validationState={error ? 'error' : undefined}
        >
          <Input
            value={query}
            maxLength={1000}
            contentBefore={<SearchRegular />}
            placeholder="e.g. How long are audit logs retained?"
            onChange={(_, d) => setQuery(d.value)}
          />
        </Field>
        <Button
          type="submit"
          appearance="primary"
          className={styles.submit}
          disabled={search.isPending}
          icon={search.isPending ? <Spinner size="tiny" /> : undefined}
        >
          Search
        </Button>
      </form>
      {search.isError && <ErrorMessageBar error={search.error} className={styles.bar} />}
      {result && (
        <>
          {result.notice ? (
            <MessageBar intent="warning" className={styles.bar} layout="multiline">
              <MessageBarBody>{result.notice}</MessageBarBody>
            </MessageBar>
          ) : (
            <Caption1 block className={mergeClasses(styles.meta, styles.bar)}>
              {result.semanticSearch
                ? 'Semantic and full-text search were used.'
                : 'Only full-text search was used.'}
            </Caption1>
          )}
          {result.hits.length === 0 ? (
            <Text>No matching content found.</Text>
          ) : (
            <ol className={styles.results} aria-label="Search results">
              {result.hits.map((hit) => (
                <li key={hit.chunkId} className={styles.hit}>
                  <div className={styles.hitHeader}>
                    <span className={styles.title}>
                      <AppLink to={`/knowledge/documents/${encodeURIComponent(hit.documentId)}`}>
                        {hit.documentTitle}
                      </AppLink>
                    </span>
                    {hit.controlId && (
                      <Badge appearance="filled" color="brand">
                        Control {hit.controlId}
                      </Badge>
                    )}
                    {hit.matchedBy.map((m) => (
                      <Badge
                        key={m}
                        appearance="tint"
                        color={m === 'semantic' ? 'informative' : 'subtle'}
                      >
                        {m === 'semantic' ? 'Semantic' : 'Full-text'}
                      </Badge>
                    ))}
                    <Caption1 className={styles.score} title="Relevance score">
                      Score {hit.score.toFixed(3)}
                    </Caption1>
                  </div>
                  <Caption1 className={styles.meta}>
                    {[
                      hit.sourceName,
                      SOURCE_CATEGORY_LABELS[hit.category],
                      hit.headingPath,
                      pages(hit),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Caption1>
                  <Text className={styles.text}>{hit.text}</Text>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
