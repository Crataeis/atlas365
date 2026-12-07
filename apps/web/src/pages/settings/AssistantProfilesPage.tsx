import { useState } from 'react';
import {
  Badge,
  Button,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AddRegular, DeleteRegular, EditRegular } from '@fluentui/react-icons';
import type { AssistantProfile } from '@atlas365/shared-types';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import {
  COMPLIANCE_LABELS,
  LANGUAGE_LABELS,
  ProfileDialog,
} from '../../components/settings/ProfileDialog';
import { useDeleteProfile, useProfilesAdmin, useSaveProfile } from '../../hooks/useAdmin';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS },
  name: { display: 'flex', gap: tokens.spacingHorizontalS, alignItems: 'center' },
});

export function AssistantProfilesPage() {
  const styles = useStyles();
  const notify = useNotify();
  const profiles = useProfilesAdmin();
  const save = useSaveProfile();
  const remove = useDeleteProfile();
  const [editing, setEditing] = useState<{ item: AssistantProfile | null } | null>(null);
  const [deleting, setDeleting] = useState<AssistantProfile | null>(null);

  const toggleEnabled = (p: AssistantProfile, enabled: boolean) =>
    save.mutate(
      { id: p.id, input: { enabled } },
      { onError: (error) => notify('error', `${p.name} could not be updated`, error.message) },
    );

  return (
    <Page>
      <PageHeader
        title="Assistant profiles"
        description="Operating modes users can choose in the assistant. Built-in profiles can be edited and disabled but not deleted."
        actions={
          <Button
            appearance="primary"
            icon={<AddRegular />}
            onClick={() => setEditing({ item: null })}
          >
            Add profile
          </Button>
        }
      />
      <Section>
        {profiles.isPending && <LoadingState />}
        {profiles.isError && (
          <ErrorMessageBar error={profiles.error} onRetry={() => void profiles.refetch()} />
        )}
        {profiles.data?.length === 0 && <Text>No assistant profiles are configured.</Text>}
        {profiles.data && profiles.data.length > 0 && (
          <Table aria-label="Assistant profiles">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Profile</TableHeaderCell>
                <TableHeaderCell>Key</TableHeaderCell>
                <TableHeaderCell>Compliance analysis</TableHeaderCell>
                <TableHeaderCell>Language</TableHeaderCell>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Enabled</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...profiles.data]
                .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
                .map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <TableCellLayout description={p.description || undefined}>
                        <span className={styles.name}>
                          {p.name}
                          {p.isBuiltIn && (
                            <Badge size="small" appearance="outline" color="informative">
                              Built-in
                            </Badge>
                          )}
                        </span>
                      </TableCellLayout>
                    </TableCell>
                    <TableCell>
                      <code>{p.key}</code>
                    </TableCell>
                    <TableCell>{COMPLIANCE_LABELS[p.complianceAnalysis]}</TableCell>
                    <TableCell>{LANGUAGE_LABELS[p.language]}</TableCell>
                    <TableCell>{p.sortOrder}</TableCell>
                    <TableCell>
                      <Switch
                        checked={p.enabled}
                        aria-label={`Enable ${p.name}`}
                        disabled={save.isPending && save.variables?.id === p.id}
                        onChange={(_, d) => toggleEnabled(p, d.checked)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className={styles.actions}>
                        <Tooltip content="Edit" relationship="label">
                          <Button
                            size="small"
                            icon={<EditRegular />}
                            onClick={() => setEditing({ item: p })}
                          />
                        </Tooltip>
                        <Tooltip
                          content={p.isBuiltIn ? 'Built-in profiles cannot be deleted' : 'Delete'}
                          relationship="label"
                        >
                          <Button
                            size="small"
                            icon={<DeleteRegular />}
                            disabledFocusable={p.isBuiltIn}
                            onClick={() => {
                              remove.reset();
                              setDeleting(p);
                            }}
                          />
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        )}
      </Section>
      {editing && <ProfileDialog profile={editing.item} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete assistant profile?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify('success', 'Assistant profile deleted', deleting.name);
              setDeleting(null);
            },
          })
        }
      >
        The profile “{deleting?.name}” will be deleted and can no longer be selected as a mode.
      </ConfirmDialog>
    </Page>
  );
}
