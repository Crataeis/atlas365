import { makeStyles, tokens } from '@fluentui/react-components';
import type { Citation } from '@atlas365/shared-types';
import { useCitationPanel } from './CitationContext';

const useStyles = makeStyles({
  button: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: '18px',
    height: '16px',
    padding: '0 4px',
    marginInline: '1px',
    border: `1px solid ${tokens.colorBrandStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorBrandForeground2,
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: '14px',
    verticalAlign: 'super',
    cursor: 'pointer',
    ':hover': { backgroundColor: tokens.colorBrandBackground2Hover },
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '1px' },
  },
});

/** Inline clickable citation marker such as [1]. */
export function CitationMarker({ citation }: { citation: Citation }) {
  const styles = useStyles();
  const { openCitation } = useCitationPanel();
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={`Source ${citation.index}: ${citation.title}`}
      title={citation.title}
      onClick={() => openCitation(citation)}
    >
      {citation.index}
    </button>
  );
}
