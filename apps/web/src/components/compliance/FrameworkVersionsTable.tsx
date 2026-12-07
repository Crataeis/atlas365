import { useState } from 'react';
import {
  Button,
  Caption1,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { CalendarCheckmarkRegular, DeleteRegular, EditRegular } from '@fluentui/react-icons';
import type { FrameworkVersion } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { useDeleteFrameworkVersion, useUpdateFrameworkVersion } from '../../hooks/useCompliance';
import { EMPTY, formatDate, formatDateTime, formatNumber } from '../../lib/format';
import { AppLink } from '../common/AppLink';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { useNotify } from '../common/notify';
import { MetaBadge } from '../knowledge/knowledgeMeta';
import { EditVersionDialog } from './EditVersionDialog';
import { IMPORT_FORMAT_META, INDEX_STATUS_META, LIFECYCLE_META } from './complianceMeta';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  muted: { color: tokens.colorNeutralForeground3 },
});

export function controlsPath(version: Pick<FrameworkVersion, 'id'>): string {
  return `/compliance/controls?frameworkVersionId=${encodeURIComponent(version.id)}`;
}

interface Props {
  versions: readonly FrameworkVersion[];
  /** Show the framework column (versions of several frameworks). */
  showFramework?: boolean;
  canManage: boolean;
}

/** Framework versions with lifecycle, dates, import and index status, and manage actions. */
export function FrameworkVersionsTable({ versions, showFramework, canManage }: Props) {
  const styles = useStyles();
  const notify = useNotify();
  const update = useUpdateFrameworkVersion();
  const remove = useDeleteFrameworkVersion();
  const [editing, setEditing] = useState<FrameworkVersion | null>(null);
  const [deleting, setDeleting] = useState<FrameworkVersion | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const verify = (v: FrameworkVersion) => {
    setVerifyingId(v.id);
    update.mutate(
      { id: v.id, input: { markVerified: true } },
      {
        onSuccess: () => notify('success', 'Marked as verified', `${v.frameworkName} ${v.version}`),
        onError: (error) => notify('error', 'Could not mark as verified', errorMessage(error)),
        onSettled: () => setVerifyingId(null),
      },
    );
  };

  return (
    <>
      <Table aria-label="Framework versions">
        <TableHeader>
          <TableRow>
            {showFramework && <TableHeaderCell>Framework</TableHeaderCell>}
            <TableHeaderCell>Version</TableHeaderCell>
            <TableHeaderCell>Lifecycle</TableHeaderCell>
            <TableHeaderCell>Published / effective</TableHeaderCell>
            <TableHeaderCell>Last verified</TableHeaderCell>
            <TableHeaderCell>Import</TableHeaderCell>
            <TableHeaderCell>Controls</TableHeaderCell>
            <TableHeaderCell>Index</TableHeaderCell>
            {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.map((v) => (
            <TableRow key={v.id}>
              {showFramework && (
                <TableCell>
                  <AppLink to={`/compliance/frameworks/${encodeURIComponent(v.frameworkId)}`}>
                    {v.frameworkName}
                  </AppLink>
                </TableCell>
              )}
              <TableCell>{v.version}</TableCell>
              <TableCell>
                <MetaBadge meta={LIFECYCLE_META[v.lifecycleStatus]} />
              </TableCell>
              <TableCell>
                <TableCellLayout
                  description={
                    v.effectiveDate ? `Effective ${formatDate(v.effectiveDate)}` : undefined
                  }
                >
                  {v.publicationDate ? formatDate(v.publicationDate) : EMPTY}
                </TableCellLayout>
              </TableCell>
              <TableCell>{v.lastVerifiedAt ? formatDate(v.lastVerifiedAt) : 'Never'}</TableCell>
              <TableCell>
                <TableCellLayout
                  description={v.importedAt ? formatDateTime(v.importedAt) : undefined}
                >
                  {v.importFormat ? IMPORT_FORMAT_META[v.importFormat].label : EMPTY}
                </TableCellLayout>
              </TableCell>
              <TableCell>
                {v.controlCount > 0 ? (
                  <AppLink to={controlsPath(v)}>{formatNumber(v.controlCount)} controls</AppLink>
                ) : (
                  <Caption1 className={styles.muted}>None</Caption1>
                )}
              </TableCell>
              <TableCell>
                <MetaBadge meta={INDEX_STATUS_META[v.indexStatus]} />
                {v.documentId && (
                  <div>
                    <AppLink to={`/knowledge/documents/${encodeURIComponent(v.documentId)}`}>
                      Document
                    </AppLink>
                  </div>
                )}
              </TableCell>
              {canManage && (
                <TableCell>
                  <div className={styles.actions}>
                    <Tooltip content="Mark as verified today" relationship="label">
                      <Button
                        size="small"
                        icon={<CalendarCheckmarkRegular />}
                        disabled={verifyingId === v.id}
                        onClick={() => verify(v)}
                      />
                    </Tooltip>
                    <Tooltip content="Edit" relationship="label">
                      <Button size="small" icon={<EditRegular />} onClick={() => setEditing(v)} />
                    </Tooltip>
                    <Tooltip content="Delete" relationship="label">
                      <Button
                        size="small"
                        icon={<DeleteRegular />}
                        onClick={() => {
                          remove.reset();
                          setDeleting(v);
                        }}
                      />
                    </Tooltip>
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <EditVersionDialog version={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete framework version?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify(
                'success',
                'Framework version deleted',
                `${deleting.frameworkName} ${deleting.version}`,
              );
              setDeleting(null);
            },
          })
        }
      >
        {deleting?.frameworkName} {deleting?.version}, its{' '}
        {formatNumber(deleting?.controlCount ?? 0)} controls and the indexed framework text will be
        permanently deleted.
      </ConfirmDialog>
    </>
  );
}
