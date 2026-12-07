import { Tag, TagGroup, makeStyles, tokens } from '@fluentui/react-components';
import { AttachRegular } from '@fluentui/react-icons';
import type { Attachment } from '@atlas365/shared-types';
import { formatBytes } from '../../lib/format';

const useStyles = makeStyles({ root: { flexWrap: 'wrap', gap: tokens.spacingHorizontalXS } });

/** Read-only list of attachments sent with a message. */
export function AttachmentList({ attachments }: { attachments: readonly Attachment[] }) {
  const styles = useStyles();
  if (attachments.length === 0) return null;
  return (
    <TagGroup className={styles.root} aria-label="Attachments" size="small">
      {attachments.map((a) => (
        <Tag
          key={a.id}
          value={a.id}
          icon={<AttachRegular />}
          secondaryText={formatBytes(a.sizeBytes)}
          appearance="outline"
        >
          {a.fileName}
        </Tag>
      ))}
    </TagGroup>
  );
}
