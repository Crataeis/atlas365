import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Caption1,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Text,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import {
  ChatAddRegular,
  DeleteRegular,
  MoreHorizontalRegular,
  RenameRegular,
} from '@fluentui/react-icons';
import type { Conversation } from '@atlas365/shared-types';
import {
  useConversationList,
  useDeleteConversation,
  useUpdateConversation,
} from '../../hooks/useConversations';
import { formatRelative } from '../../lib/format';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ErrorMessageBar } from '../common/ErrorMessageBar';
import { LoadingState } from '../common/LoadingState';
import { useNotify } from '../common/notify';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
  header: {
    padding: tokens.spacingHorizontalM,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
  },
  list: {
    listStyle: 'none',
    margin: 0,
    padding: `0 ${tokens.spacingHorizontalS} ${tokens.spacingVerticalM}`,
    overflowY: 'auto',
    flexGrow: 1,
  },
  heading: {
    paddingInline: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForeground3,
    fontWeight: tokens.fontWeightSemibold,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    borderRadius: tokens.borderRadiusMedium,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  active: {
    backgroundColor: tokens.colorNeutralBackground1Selected,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Selected },
  },
  select: {
    flexGrow: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '2px',
    border: 'none',
    background: 'none',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalS}`,
    cursor: 'pointer',
    textAlign: 'start',
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
    borderRadius: tokens.borderRadiusMedium,
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}` },
  },
  title: {
    width: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: tokens.fontSizeBase300,
  },
  time: { color: tokens.colorNeutralForeground3 },
  rename: { flexGrow: 1, margin: tokens.spacingHorizontalXS },
  empty: { padding: tokens.spacingHorizontalM, color: tokens.colorNeutralForeground3 },
});

interface Props {
  activeId: string | undefined;
  onNavigate?: () => void;
}

/** Recent conversations: select, inline rename, delete and start a new conversation. */
export function ConversationSidebar({ activeId, onNavigate }: Props) {
  const styles = useStyles();
  const navigate = useNavigate();
  const notify = useNotify();
  const list = useConversationList(50, 0);
  const update = useUpdateConversation();
  const remove = useDeleteConversation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [toDelete, setToDelete] = useState<Conversation | null>(null);

  const go = (path: string) => {
    void navigate(path);
    onNavigate?.();
  };

  const startRename = (c: Conversation) => {
    setEditingId(c.id);
    setEditTitle(c.title);
  };

  const commitRename = (c: Conversation) => {
    const title = editTitle.trim();
    setEditingId(null);
    if (!title || title === c.title) return;
    update.mutate(
      { id: c.id, input: { title } },
      { onError: (error) => notify('error', 'Rename failed', error.message) },
    );
  };

  const onRenameKey = (event: KeyboardEvent<HTMLInputElement>, c: Conversation) => {
    if (event.key === 'Enter') commitRename(c);
    if (event.key === 'Escape') setEditingId(null);
  };

  const confirmDelete = () => {
    if (!toDelete) return;
    const id = toDelete.id;
    remove.mutate(id, {
      onSuccess: () => {
        setToDelete(null);
        notify('success', 'Conversation deleted');
        if (id === activeId) go('/assistant');
      },
    });
  };

  return (
    <nav className={styles.root} aria-label="Conversations">
      <div className={styles.header}>
        <Button appearance="primary" icon={<ChatAddRegular />} onClick={() => go('/assistant')}>
          New conversation
        </Button>
      </div>
      <Caption1 as="h2" className={styles.heading}>
        Recent
      </Caption1>
      {list.isPending && (
        <div className={styles.empty}>
          <LoadingState />
        </div>
      )}
      {list.isError && <ErrorMessageBar error={list.error} onRetry={() => void list.refetch()} />}
      {list.data && list.data.items.length === 0 && (
        <Text className={styles.empty}>No conversations yet.</Text>
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className={styles.list}>
          {list.data.items.map((c) => (
            <li key={c.id} className={mergeClasses(styles.row, c.id === activeId && styles.active)}>
              {editingId === c.id ? (
                <Input
                  className={styles.rename}
                  size="small"
                  autoFocus
                  aria-label="Conversation title"
                  value={editTitle}
                  maxLength={200}
                  onChange={(_, d) => setEditTitle(d.value)}
                  onKeyDown={(e) => onRenameKey(e, c)}
                  onBlur={() => commitRename(c)}
                />
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.select}
                    aria-current={c.id === activeId ? 'page' : undefined}
                    onClick={() => go(`/assistant/${c.id}`)}
                  >
                    <span className={styles.title}>{c.title}</span>
                    <Caption1 className={styles.time}>{formatRelative(c.updatedAt)}</Caption1>
                  </button>
                  <Menu>
                    <MenuTrigger disableButtonEnhancement>
                      <Button
                        appearance="subtle"
                        size="small"
                        icon={<MoreHorizontalRegular />}
                        aria-label={`Actions for ${c.title}`}
                      />
                    </MenuTrigger>
                    <MenuPopover>
                      <MenuList>
                        <MenuItem icon={<RenameRegular />} onClick={() => startRename(c)}>
                          Rename
                        </MenuItem>
                        <MenuItem icon={<DeleteRegular />} onClick={() => setToDelete(c)}>
                          Delete
                        </MenuItem>
                      </MenuList>
                    </MenuPopover>
                  </Menu>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete conversation?"
        pending={remove.isPending}
        error={remove.error}
        onConfirm={confirmDelete}
        onCancel={() => {
          setToDelete(null);
          remove.reset();
        }}
      >
        “{toDelete?.title}” and all its messages, sources and research activity will be permanently
        deleted.
      </ConfirmDialog>
    </nav>
  );
}
