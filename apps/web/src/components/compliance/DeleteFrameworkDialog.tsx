import type { ComplianceFramework } from '@atlas365/shared-types';
import { useDeleteFramework } from '../../hooks/useCompliance';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { useNotify } from '../common/notify';

/** Confirms deletion of a framework with all of its versions and controls. */
export function DeleteFrameworkDialog({
  framework,
  onClose,
  onDeleted,
}: {
  framework: ComplianceFramework | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const notify = useNotify();
  const remove = useDeleteFramework();
  return (
    <ConfirmDialog
      open={framework !== null}
      title="Delete framework?"
      pending={remove.isPending}
      error={remove.error}
      onCancel={() => {
        remove.reset();
        onClose();
      }}
      onConfirm={() =>
        framework &&
        remove.mutate(framework.id, {
          onSuccess: () => {
            notify('success', 'Framework deleted', framework.name);
            remove.reset();
            onClose();
            onDeleted?.();
          },
        })
      }
    >
      “{framework?.name}” with all {framework?.versions.length ?? 0} versions, their controls and
      the indexed framework text will be permanently deleted.
    </ConfirmDialog>
  );
}
