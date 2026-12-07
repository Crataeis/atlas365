import {
  Badge,
  Caption1,
  Text,
  makeStyles,
  tokens,
  mergeClasses,
} from '@fluentui/react-components';
import type { Citation } from '@atlas365/shared-types';
import {
  FLAG_META,
  SOURCE_KIND_COLORS,
  SOURCE_KIND_LABELS,
  partitionCitations,
} from './citationMeta';
import { useCitationPanel } from './CitationContext';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS },
  heading: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase200 },
  subheading: { color: tokens.colorNeutralForeground3, marginTop: tokens.spacingVerticalS },
  list: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  item: {
    display: 'flex',
    alignItems: 'baseline',
    gap: tokens.spacingHorizontalS,
    width: '100%',
    textAlign: 'start',
    border: 'none',
    background: 'none',
    padding: `${tokens.spacingVerticalXXS} ${tokens.spacingHorizontalXS}`,
    borderRadius: tokens.borderRadiusMedium,
    cursor: 'pointer',
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
    fontSize: tokens.fontSizeBase200,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}` },
  },
  number: {
    color: tokens.colorBrandForeground1,
    fontWeight: tokens.fontWeightSemibold,
    minWidth: '2.2em',
  },
  title: { flexGrow: 1, minWidth: 0 },
  meta: { color: tokens.colorNeutralForeground3 },
  kind: { flexShrink: 0 },
  control: { fontWeight: tokens.fontWeightSemibold },
  uncited: { opacity: 0.85 },
});

function SourceItem({ citation }: { citation: Citation }) {
  const styles = useStyles();
  const { openCitation } = useCitationPanel();
  return (
    <li>
      <button type="button" className={styles.item} onClick={() => openCitation(citation)}>
        <span className={styles.number}>[{citation.index}]</span>
        <Badge
          className={styles.kind}
          size="small"
          appearance="tint"
          color={SOURCE_KIND_COLORS[citation.sourceKind]}
        >
          {SOURCE_KIND_LABELS[citation.sourceKind]}
        </Badge>
        <span className={styles.title}>
          {citation.controlId && <span className={styles.control}>{citation.controlId} </span>}
          {citation.title}{' '}
          <span className={styles.meta}>
            · {citation.publisher || SOURCE_KIND_LABELS[citation.sourceKind]}
            {citation.frameworkVersion ? ` · version ${citation.frameworkVersion}` : ''}
            {citation.section ? ` · ${citation.section}` : ''}
          </span>{' '}
          {citation.flags.map((flag) => (
            <Badge key={flag} size="small" appearance="tint" color={FLAG_META[flag].color}>
              {FLAG_META[flag].label}
            </Badge>
          ))}
        </span>
      </button>
    </li>
  );
}

/** Numbered sources of an answer: cited ones first, then the ones retrieved but not cited. */
export function SourcesList({ citations }: { citations: readonly Citation[] }) {
  const styles = useStyles();
  if (citations.length === 0) return null;
  const { cited, uncited } = partitionCitations(citations);
  return (
    <div className={styles.root}>
      <Text as="h3" className={styles.heading}>
        Sources
      </Text>
      {cited.length > 0 ? (
        <ul className={styles.list} aria-label="Cited sources">
          {cited.map((c) => (
            <SourceItem key={c.index} citation={c} />
          ))}
        </ul>
      ) : (
        <Caption1 className={styles.meta}>No retrieved source was cited in this answer.</Caption1>
      )}
      {uncited.length > 0 && (
        <>
          <Caption1 as="h4" className={styles.subheading}>
            Retrieved but not cited
          </Caption1>
          <ul
            className={mergeClasses(styles.list, styles.uncited)}
            aria-label="Retrieved but not cited"
          >
            {uncited.map((c) => (
              <SourceItem key={c.index} citation={c} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
