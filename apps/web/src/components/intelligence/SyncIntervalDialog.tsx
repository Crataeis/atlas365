import { useState } from 'react';
import { Field, Input } from '@fluentui/react-components';
import type { IntelligenceSource } from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useUpdateIntelligenceSource } from '../../hooks/useIntelligence';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage, parseOptionalNumber } from '../settings/formUtils';

const MAX_HOURS = 24 * 30;

export function SyncIntervalDialog({
  source,
  onClose,
}: {
  source: IntelligenceSource;
  onClose: () => void;
}) {
  const notify = useNotify();
  const update = useUpdateIntelligenceSource();
  const [value, setValue] = useState(String(source.syncIntervalHours));
  const [clientError, setClientError] = useState<string | undefined>();
  const { fieldErrors, otherMessages } = splitFieldErrors(update.error, [
    'syncIntervalHours',
  ] as const);

  const submit = () => {
    const hours = parseOptionalNumber(value, { integer: true });
    if (hours === null || hours === undefined || hours < 1 || hours > MAX_HOURS) {
      setClientError(`Enter a whole number of hours between 1 and ${MAX_HOURS}.`);
      return;
    }
    setClientError(undefined);
    update.mutate(
      { id: source.id, input: { syncIntervalHours: hours } },
      {
        onSuccess: (saved) => {
          notify('success', 'Sync interval updated', saved.name);
          onClose();
        },
      },
    );
  };

  return (
    <FormDialog
      open
      title={`Sync interval: ${source.name}`}
      pending={update.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label="Sync every (hours)"
        required
        hint={`1 – ${MAX_HOURS} hours. Scheduled syncs run in the background worker.`}
        {...fieldMessage({ syncIntervalHours: clientError }, fieldErrors, 'syncIntervalHours')}
      >
        <Input inputMode="numeric" value={value} onChange={(_, d) => setValue(d.value)} />
      </Field>
    </FormDialog>
  );
}
