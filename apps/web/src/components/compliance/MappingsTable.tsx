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
import { CheckmarkRegular, DeleteRegular, DismissRegular } from '@fluentui/react-icons';
import type { ControlMapping } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { useDeleteMapping, useReviewMapping } from '../../hooks/useCompliance';
import { formatDate } from '../../lib/format';
import { AppLink } from '../common/AppLink';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { useNotify } from '../common/notify';
import { MetaBadge } from '../knowledge/knowledgeMeta';
import { MAPPING_STATUS_META, MappingOriginBadge, RELATIONSHIP_LABELS } from './complianceMeta';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  muted: { color: tokens.colorNeutralForeground3, display: 'block' },
  text: { fontSize: tokens.fontSizeBase200, wordBreak: 'break-word', display: 'block' },
  status: { display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' },
});

type Ref = ControlMapping['from'];

export function controlDetailPath(controlId: string): string {
  return `/compliance/controls?control=${encodeURIComponent(controlId)}`;
}

function ControlCell({ control }: { control: Ref }) {
  return (
    <TableCellLayout description={`${control.frameworkName} ${control.version}`}>
      <AppLink to={controlDetailPath(control.id)}>
        {control.controlId} {control.title}
      </AppLink>
    </TableCellLayout>
  );
}

/** Control mappings with their origin, review status and (for managers) review actions. */
export function MappingsTable({
  mappings,
  canManage,
  label = 'Control mappings',
}: {
  mappings: readonly ControlMapping[];
  canManage: boolean;
  label?: string;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const review = useReviewMapping();
  const remove = useDeleteMapping();
  const [deleting, setDeleting] = useState<ControlMapping | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const runReview = (m: ControlMapping, status: 'approved' | 'rejected') => {
    setReviewingId(m.id);
    review.mutate(
      { id: m.id, status },
      {
        onSuccess: () =>
          notify('success', status === 'approved' ? 'Mapping approved' : 'Mapping rejected'),
        onError: (error) => notify('error', 'Review failed', errorMessage(error)),
        onSettled: () => setReviewingId(null),
      },
    );
  };

  return (
    <>
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHeaderCell>From</TableHeaderCell>
            <TableHeaderCell>Relationship</TableHeaderCell>
            <TableHeaderCell>To</TableHeaderCell>
            <TableHeaderCell>Origin</TableHeaderCell>
            <TableHeaderCell>Review</TableHeaderCell>
            <TableHeaderCell>Rationale / reference</TableHeaderCell>
            {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {mappings.map((m) => (
            <TableRow key={m.id}>
              <TableCell>
                <ControlCell control={m.from} />
              </TableCell>
              <TableCell>{RELATIONSHIP_LABELS[m.relationship] ?? m.relationship}</TableCell>
              <TableCell>
                <ControlCell control={m.to} />
              </TableCell>
              <TableCell>
                <MappingOriginBadge origin={m.origin} />
              </TableCell>
              <TableCell>
                <div className={styles.status}>
                  <MetaBadge meta={MAPPING_STATUS_META[m.status]} />
                  {m.reviewedBy && (
                    <Caption1 className={styles.muted}>
                      {m.reviewedBy}
                      {m.reviewedAt ? `, ${formatDate(m.reviewedAt)}` : ''}
                    </Caption1>
                  )}
                </div>
              </TableCell>
              <TableCell>
                {m.rationale && <span className={styles.text}>{m.rationale}</span>}
                {m.sourceReference && (
                  <Caption1 className={styles.muted}>Reference: {m.sourceReference}</Caption1>
                )}
                {m.createdBy && (
                  <Caption1 className={styles.muted}>Added by {m.createdBy}</Caption1>
                )}
              </TableCell>
              {canManage && (
                <TableCell>
                  <div className={styles.actions}>
                    {m.status !== 'approved' && (
                      <Tooltip content="Approve" relationship="label">
                        <Button
                          size="small"
                          icon={<CheckmarkRegular />}
                          disabled={reviewingId === m.id}
                          onClick={() => runReview(m, 'approved')}
                        />
                      </Tooltip>
                    )}
                    {m.status !== 'rejected' && (
                      <Tooltip content="Reject" relationship="label">
                        <Button
                          size="small"
                          icon={<DismissRegular />}
                          disabled={reviewingId === m.id}
                          onClick={() => runReview(m, 'rejected')}
                        />
                      </Tooltip>
                    )}
                    <Tooltip content="Delete" relationship="label">
                      <Button
                        size="small"
                        icon={<DeleteRegular />}
                        onClick={() => {
                          remove.reset();
                          setDeleting(m);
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
      <ConfirmDialog
        open={deleting !== null}
        title="Delete mapping?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify('success', 'Mapping deleted');
              setDeleting(null);
            },
          })
        }
      >
        The mapping from {deleting?.from.controlId} to {deleting?.to.controlId} will be deleted.
      </ConfirmDialog>
    </>
  );
}
