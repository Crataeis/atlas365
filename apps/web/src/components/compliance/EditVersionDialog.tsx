import { useState } from 'react';
import {
  Caption1,
  Checkbox,
  Dropdown,
  Field,
  Input,
  Option,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  FrameworkVersion,
  LifecycleStatus,
  UpdateFrameworkVersionInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useUpdateFrameworkVersion } from '../../hooks/useCompliance';
import { isIsoDate } from '../../lib/documents';
import { formatDateTime } from '../../lib/format';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage, isHttpUrl } from '../settings/formUtils';
import { LIFECYCLE_META } from './complianceMeta';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  muted: { color: tokens.colorNeutralForeground3 },
});

const FIELDS = [
  'publicationDate',
  'effectiveDate',
  'lifecycleStatus',
  'officialSourceUrl',
  'markVerified',
] as const;

interface FormState {
  publicationDate: string;
  effectiveDate: string;
  lifecycleStatus: LifecycleStatus;
  officialSourceUrl: string;
  markVerified: boolean;
}

/** Date part (YYYY-MM-DD) of an API date or timestamp, for date inputs. */
function toDateInput(value: string | null): string {
  return value ? value.slice(0, 10) : '';
}

export function EditVersionDialog({
  version,
  onClose,
}: {
  version: FrameworkVersion;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const update = useUpdateFrameworkVersion();
  const [form, setForm] = useState<FormState>(() => ({
    publicationDate: toDateInput(version.publicationDate),
    effectiveDate: toDateInput(version.effectiveDate),
    lifecycleStatus: version.lifecycleStatus,
    officialSourceUrl: version.officialSourceUrl ?? '',
    markVerified: false,
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(update.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (form.publicationDate && !isIsoDate(form.publicationDate))
      errors.publicationDate = 'Enter a valid date.';
    if (form.effectiveDate && !isIsoDate(form.effectiveDate))
      errors.effectiveDate = 'Enter a valid date.';
    if (form.officialSourceUrl.trim() && !isHttpUrl(form.officialSourceUrl.trim()))
      errors.officialSourceUrl = 'Enter a valid http(s) URL or leave empty.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const input: UpdateFrameworkVersionInput = {
      publicationDate: form.publicationDate || null,
      effectiveDate: form.effectiveDate || null,
      lifecycleStatus: form.lifecycleStatus,
      officialSourceUrl: form.officialSourceUrl.trim() || null,
      ...(form.markVerified ? { markVerified: true } : {}),
    };
    update.mutate(
      { id: version.id, input },
      {
        onSuccess: (saved) => {
          notify('success', 'Framework version updated', `${saved.frameworkName} ${saved.version}`);
          onClose();
        },
      },
    );
  };

  return (
    <FormDialog
      open
      title={`Edit version: ${version.frameworkName} ${version.version}`}
      pending={update.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className={styles.row}>
        <Field label="Publication date" {...fm('publicationDate')}>
          <Input
            type="date"
            value={form.publicationDate}
            onChange={(_, d) => set('publicationDate', d.value)}
          />
        </Field>
        <Field label="Effective date" {...fm('effectiveDate')}>
          <Input
            type="date"
            value={form.effectiveDate}
            onChange={(_, d) => set('effectiveDate', d.value)}
          />
        </Field>
      </div>
      <Field label="Lifecycle status" required {...fm('lifecycleStatus')}>
        <Dropdown
          value={LIFECYCLE_META[form.lifecycleStatus].label}
          selectedOptions={[form.lifecycleStatus]}
          onOptionSelect={(_, d) =>
            d.optionValue && set('lifecycleStatus', d.optionValue as LifecycleStatus)
          }
        >
          {(Object.keys(LIFECYCLE_META) as LifecycleStatus[]).map((s) => (
            <Option key={s} value={s}>
              {LIFECYCLE_META[s].label}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field label="Official source URL" {...fm('officialSourceUrl')}>
        <Input
          type="url"
          value={form.officialSourceUrl}
          maxLength={1000}
          onChange={(_, d) => set('officialSourceUrl', d.value)}
        />
      </Field>
      <Field {...fm('markVerified')}>
        <Checkbox
          checked={form.markVerified}
          onChange={(_, d) => set('markVerified', d.checked === true)}
          label="Mark as verified today (the content was checked against the official source)"
        />
      </Field>
      <Caption1 className={styles.muted}>
        Last verified: {formatDateTime(version.lastVerifiedAt)}
      </Caption1>
    </FormDialog>
  );
}
