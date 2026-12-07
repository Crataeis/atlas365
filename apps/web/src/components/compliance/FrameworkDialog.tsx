import { useState } from 'react';
import {
  Dropdown,
  Field,
  Input,
  Option,
  Radio,
  RadioGroup,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  ComplianceFramework,
  CreateFrameworkInput,
  FrameworkFamily,
  LicenceType,
  UpdateFrameworkInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveFramework } from '../../hooks/useCompliance';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage, isHttpUrl } from '../settings/formUtils';
import { FAMILY_LABELS, LICENCE_META } from './complianceMeta';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
});

const FIELDS = [
  'key',
  'name',
  'publisher',
  'description',
  'family',
  'officialSourceUrl',
  'licenceType',
  'licenceNotes',
] as const;
const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;

interface FormState {
  key: string;
  name: string;
  publisher: string;
  description: string;
  family: FrameworkFamily;
  officialSourceUrl: string;
  licenceType: LicenceType;
  licenceNotes: string;
}

export function FrameworkDialog({
  framework,
  onClose,
}: {
  framework: ComplianceFramework | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveFramework();
  const [form, setForm] = useState<FormState>(() => ({
    key: framework?.key ?? '',
    name: framework?.name ?? '',
    publisher: framework?.publisher ?? '',
    description: framework?.description ?? '',
    family: framework?.family ?? 'other',
    officialSourceUrl: framework?.officialSourceUrl ?? '',
    licenceType: framework?.licenceType ?? 'public',
    licenceNotes: framework?.licenceNotes ?? '',
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (!framework && !KEY_PATTERN.test(form.key))
      errors.key =
        'Use 2 – 63 lower-case letters, digits and hyphens, starting with a letter or digit.';
    if (!form.name.trim()) errors.name = 'Enter a name.';
    if (!form.publisher.trim()) errors.publisher = 'Enter the publisher.';
    if (form.officialSourceUrl.trim() && !isHttpUrl(form.officialSourceUrl.trim()))
      errors.officialSourceUrl = 'Enter a valid http(s) URL or leave empty.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const common: UpdateFrameworkInput = {
      name: form.name.trim(),
      publisher: form.publisher.trim(),
      description: form.description.trim(),
      family: form.family,
      officialSourceUrl: form.officialSourceUrl.trim() || null,
      licenceType: form.licenceType,
      licenceNotes: form.licenceNotes.trim() || null,
    };
    const args = framework
      ? { id: framework.id, input: common }
      : { id: null, input: { ...common, key: form.key } as CreateFrameworkInput };
    save.mutate(args, {
      onSuccess: (saved) => {
        notify('success', framework ? 'Framework updated' : 'Framework added', saved.name);
        onClose();
      },
    });
  };

  return (
    <FormDialog
      open
      title={framework ? `Edit framework: ${framework.name}` : 'Add framework'}
      submitLabel={framework ? 'Save' : 'Add framework'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className={styles.row}>
        <Field
          label="Key"
          required
          hint={framework ? 'The key cannot be changed.' : 'For example nist-sp-800-53.'}
          {...fm('key')}
        >
          <Input
            value={form.key}
            disabled={!!framework}
            maxLength={63}
            onChange={(_, d) => set('key', d.value.toLowerCase())}
          />
        </Field>
        <Field label="Family" required hint="Used to route compliance checks." {...fm('family')}>
          <Dropdown
            value={FAMILY_LABELS[form.family]}
            selectedOptions={[form.family]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('family', d.optionValue as FrameworkFamily)
            }
          >
            {(Object.keys(FAMILY_LABELS) as FrameworkFamily[]).map((f) => (
              <Option key={f} value={f}>
                {FAMILY_LABELS[f]}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <div className={styles.row}>
        <Field label="Name" required {...fm('name')}>
          <Input value={form.name} maxLength={200} onChange={(_, d) => set('name', d.value)} />
        </Field>
        <Field label="Publisher" required {...fm('publisher')}>
          <Input
            value={form.publisher}
            maxLength={200}
            placeholder="e.g. NIST"
            onChange={(_, d) => set('publisher', d.value)}
          />
        </Field>
      </div>
      <Field label="Description" {...fm('description')}>
        <Textarea
          value={form.description}
          maxLength={2000}
          resize="vertical"
          onChange={(_, d) => set('description', d.value)}
        />
      </Field>
      <Field
        label="Official source URL"
        hint="Publisher's page for this framework (optional)."
        {...fm('officialSourceUrl')}
      >
        <Input
          type="url"
          value={form.officialSourceUrl}
          maxLength={1000}
          onChange={(_, d) => set('officialSourceUrl', d.value)}
        />
      </Field>
      <Field
        label="Licence"
        required
        hint={LICENCE_META[form.licenceType].help}
        {...fm('licenceType')}
      >
        <RadioGroup
          layout="horizontal"
          value={form.licenceType}
          onChange={(_, d) => set('licenceType', d.value as LicenceType)}
        >
          {(Object.keys(LICENCE_META) as LicenceType[]).map((l) => (
            <Radio key={l} value={l} label={LICENCE_META[l].label} />
          ))}
        </RadioGroup>
      </Field>
      <Field
        label="Licence notes"
        hint="Licence terms, agreement reference or attribution (optional)."
        {...fm('licenceNotes')}
      >
        <Textarea
          value={form.licenceNotes}
          maxLength={2000}
          resize="vertical"
          onChange={(_, d) => set('licenceNotes', d.value)}
        />
      </Field>
    </FormDialog>
  );
}
