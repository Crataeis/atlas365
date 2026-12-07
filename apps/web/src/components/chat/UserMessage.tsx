import { makeStyles, tokens, mergeClasses } from '@fluentui/react-components';
import type { Attachment } from '@atlas365/shared-types';
import { AttachmentList } from './AttachmentList';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: tokens.spacingVerticalXS,
  },
  bubble: {
    maxWidth: 'min(80%, 720px)',
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorNeutralForeground1,
    border: `1px solid ${tokens.colorBrandStroke2}`,
    borderRadius: `${tokens.borderRadiusXLarge} ${tokens.borderRadiusXLarge} ${tokens.borderRadiusSmall} ${tokens.borderRadiusXLarge}`,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase400,
  },
  pending: { opacity: 0.75 },
});

export function UserMessage({
  content,
  attachments,
  pending,
}: {
  content: string;
  attachments: readonly Attachment[];
  pending?: boolean;
}) {
  const styles = useStyles();
  return (
    <article className={styles.root} aria-label="Your message">
      <div className={mergeClasses(styles.bubble, pending && styles.pending)}>{content}</div>
      <AttachmentList attachments={attachments} />
    </article>
  );
}
