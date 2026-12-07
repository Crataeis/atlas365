import { Caption1, Text, makeStyles, tokens } from '@fluentui/react-components';
import type { IntelligenceItemDetail } from '@atlas365/shared-types';
import { formatDateTime } from '../../lib/format';
import { statLabel } from '../knowledge/knowledgeMeta';

const MAX_VALUE_LENGTH = 600;

const useStyles = makeStyles({
  timeline: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
    borderLeft: `2px solid ${tokens.colorNeutralStroke2}`,
    paddingLeft: tokens.spacingHorizontalL,
  },
  entry: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
    position: 'relative',
  },
  dot: {
    position: 'absolute',
    left: `calc(-1 * ${tokens.spacingHorizontalL} - 7px)`,
    top: '4px',
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    backgroundColor: tokens.colorBrandBackground,
  },
  heading: { fontWeight: tokens.fontWeightSemibold },
  muted: { color: tokens.colorNeutralForeground3 },
  changes: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
  },
  change: {
    display: 'grid',
    gridTemplateColumns: 'minmax(120px, 180px) 1fr',
    gap: tokens.spacingHorizontalM,
    fontSize: tokens.fontSizeBase200,
    '@media (max-width: 700px)': { gridTemplateColumns: '1fr' },
  },
  field: { fontWeight: tokens.fontWeightSemibold },
  values: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
  from: {
    color: tokens.colorPaletteRedForeground1,
    textDecorationLine: 'line-through',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  to: {
    color: tokens.colorPaletteGreenForeground1,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  srOnly: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
  },
});

/** Display text for a changed field value of unknown type. */
export function formatChangeValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '(empty)';
  let text: string;
  if (typeof value === 'string') text = value;
  else if (Array.isArray(value))
    text = value.length ? value.map((v) => formatChangeValue(v)).join(', ') : '(empty)';
  else if (typeof value === 'object') text = JSON.stringify(value);
  else text = String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

/** Timeline of the versions Atlas365 recorded for an item, newest first. */
export function VersionHistory({ versions }: { versions: IntelligenceItemDetail['versions'] }) {
  const styles = useStyles();
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  if (sorted.length === 0) return <Text>No versions have been recorded.</Text>;
  return (
    <ol className={styles.timeline} aria-label="Version history">
      {sorted.map((v) => (
        <li key={v.version} className={styles.entry}>
          <span className={styles.dot} aria-hidden />
          <Text className={styles.heading}>Version {v.version}</Text>
          <Caption1 className={styles.muted}>Retrieved {formatDateTime(v.retrievedAt)}</Caption1>
          {v.changes.length === 0 ? (
            <Caption1 className={styles.muted}>
              {v.version === 1 ? 'First recorded by Atlas365.' : 'No field changes recorded.'}
            </Caption1>
          ) : (
            <ul className={styles.changes} aria-label={`Changes in version ${v.version}`}>
              {v.changes.map((c, i) => (
                <li key={`${c.field}-${i}`} className={styles.change}>
                  <span className={styles.field}>{statLabel(c.field)}</span>
                  <span className={styles.values}>
                    <span className={styles.from}>
                      <span className={styles.srOnly}>From: </span>
                      {formatChangeValue(c.from)}
                    </span>
                    <span className={styles.to}>
                      <span aria-hidden>→ </span>
                      <span className={styles.srOnly}>To: </span>
                      {formatChangeValue(c.to)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
