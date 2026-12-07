import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ChatAddRegular, DeleteRegular, RenameRegular } from '@fluentui/react-icons';
import type { Conversation } from '@atlas365/shared-types';
import { AppLink } from '../components/common/AppLink';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ErrorMessageBar } from '../components/common/ErrorMessageBar';
import { LoadingState } from '../components/common/LoadingState';
import { useNotify } from '../components/common/notify';
import { Page } from '../components/common/Page';
import { PageHeader } from '../components/common/PageHeader';
import { Section } from '../components/common/Section';
import {
  useConversationList,
  useDeleteConversation,
  useUpdateConversation,
} from '../hooks/useConversations';
import { formatDateTime } from '../lib/format';

const PAGE_SIZE = 25;

const useStyles = makeStyles({
  pager: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
    marginTop: tokens.spacingVerticalM,
  },
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS },
});

export function ConversationHistoryPage() {
  const styles = useStyles();
  const navigate = useNavigate();
  const notify = useNotify();
  const [offset, setOffset] = useState(0);
  const list = useConversationList(PAGE_SIZE, offset);
  const update = useUpdateConversation();
  const remove = useDeleteConversation();
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [title, setTitle] = useState('');
  const [toDelete, setToDelete] = useState<Conversation | null>(null);
  const total = list.data?.total ?? 0;

  const saveRename = () => {
    if (!renaming) return;
    update.mutate(
      { id: renaming.id, input: { title: title.trim() } },
      {
        onSuccess: () => {
          setRenaming(null);
          notify('success', 'Conversation renamed');
        },
      },
    );
  };

  return (
    <Page>
      <PageHeader
        title="Conversation history"
        description="Your conversations with the AI research assistant, most recently updated first."
        actions={
          <Button
            appearance="primary"
            icon={<ChatAddRegular />}
            onClick={() => void navigate('/assistant')}
          >
            New conversation
          </Button>
        }
      />
      <Section>
        {list.isPending && <LoadingState />}
        {list.isError && <ErrorMessageBar error={list.error} onRetry={() => void list.refetch()} />}
        {list.data && list.data.items.length === 0 && <Text>You have no conversations yet.</Text>}
        {list.data && list.data.items.length > 0 && (
          <>
            <Table aria-label="Conversations">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Title</TableHeaderCell>
                  <TableHeaderCell>Last updated</TableHeaderCell>
                  <TableHeaderCell>Created</TableHeaderCell>
                  <TableHeaderCell>Actions</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <AppLink to={`/assistant/${c.id}`}>{c.title}</AppLink>
                    </TableCell>
                    <TableCell>{formatDateTime(c.updatedAt)}</TableCell>
                    <TableCell>{formatDateTime(c.createdAt)}</TableCell>
                    <TableCell>
                      <div className={styles.actions}>
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<RenameRegular />}
                          aria-label={`Rename ${c.title}`}
                          onClick={() => {
                            update.reset();
                            setTitle(c.title);
                            setRenaming(c);
                          }}
                        />
                        <Button
                          size="small"
                          appearance="subtle"
                          icon={<DeleteRegular />}
                          aria-label={`Delete ${c.title}`}
                          onClick={() => {
                            remove.reset();
                            setToDelete(c);
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className={styles.pager}>
              <Button
                size="small"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </Button>
              <Text size={200}>
                {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
              </Text>
              <Button
                size="small"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next
              </Button>
            </div>
          </>
        )}
      </Section>

      <Dialog open={renaming !== null} onOpenChange={(_, d) => !d.open && setRenaming(null)}>
        <DialogSurface>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRename();
            }}
          >
            <DialogBody>
              <DialogTitle>Rename conversation</DialogTitle>
              <DialogContent>
                <Field label="Title" required validationMessage={update.error?.message}>
                  <Input
                    value={title}
                    maxLength={200}
                    onChange={(_, d) => setTitle(d.value)}
                    autoFocus
                  />
                </Field>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setRenaming(null)}>Cancel</Button>
                <Button
                  appearance="primary"
                  type="submit"
                  disabled={!title.trim() || update.isPending}
                >
                  Save
                </Button>
              </DialogActions>
            </DialogBody>
          </form>
        </DialogSurface>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete conversation?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setToDelete(null)}
        onConfirm={() =>
          toDelete &&
          remove.mutate(toDelete.id, {
            onSuccess: () => {
              setToDelete(null);
              notify('success', 'Conversation deleted');
              if (offset > 0 && list.data?.items.length === 1)
                setOffset(Math.max(0, offset - PAGE_SIZE));
            },
          })
        }
      >
        “{toDelete?.title}” and all its messages, sources and research activity will be permanently
        deleted.
      </ConfirmDialog>
    </Page>
  );
}
