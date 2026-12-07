import { useState } from 'react';
import {
  Dropdown,
  Field,
  Input,
  Option,
  Switch,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  AssistantProfile,
  ComplianceAnalysisMode,
  CreateAssistantProfileInput,
  Language,
  UpdateAssistantProfileInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveProfile } from '../../hooks/useAdmin';
import { useAssistantModels } from '../../hooks/useConversations';
import { useNotify } from '../common/notify';
import { FormDialog } from './FormDialog';
import { fieldMessage, numberToInput, parseOptionalNumber } from './formUtils';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 180px' },
  },
});

export const COMPLIANCE_LABELS: Record<ComplianceAnalysisMode, string> = {
  auto: 'Automatic (when relevant)',
  always: 'Always',
  never: 'Never',
};
export const LANGUAGE_LABELS: Record<Language, string> = {
  auto: 'Same as the question',
  en: 'English',
  nl: 'Dutch',
};

const FIELDS = [
  'key',
  'name',
  'description',
  'instructions',
  'complianceAnalysis',
  'language',
  'maxEvidenceItems',
  'fetchFullArticles',
  'temperature',
  'defaultModelId',
  'sortOrder',
] as const;

interface FormState {
  key: string;
  name: string;
  description: string;
  instructions: string;
  complianceAnalysis: ComplianceAnalysisMode;
  language: Language;
  maxEvidenceItems: string;
  fetchFullArticles: string;
  temperature: string;
  defaultModelId: string | null;
  enabled: boolean;
  sortOrder: string;
}

const NO_MODEL = '__none__';

export function ProfileDialog({
  profile,
  onClose,
}: {
  profile: AssistantProfile | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveProfile();
  const models = useAssistantModels();
  const [form, setForm] = useState<FormState>(() => ({
    key: profile?.key ?? '',
    name: profile?.name ?? '',
    description: profile?.description ?? '',
    instructions: profile?.instructions ?? '',
    complianceAnalysis: profile?.complianceAnalysis ?? 'auto',
    language: profile?.language ?? 'auto',
    maxEvidenceItems: String(profile?.maxEvidenceItems ?? 8),
    fetchFullArticles: String(profile?.fetchFullArticles ?? 1),
    temperature: numberToInput(profile?.temperature),
    defaultModelId: profile?.defaultModelId ?? null,
    enabled: profile?.enabled ?? true,
    sortOrder: String(profile?.sortOrder ?? 100),
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);
  const modelOptions = models.data ?? [];
  const selectedModel = modelOptions.find((m) => m.id === form.defaultModelId);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    const maxEvidenceItems = parseOptionalNumber(form.maxEvidenceItems, { integer: true });
    const fetchFullArticles = parseOptionalNumber(form.fetchFullArticles, { integer: true });
    const temperature = parseOptionalNumber(form.temperature);
    const sortOrder = parseOptionalNumber(form.sortOrder, { integer: true });
    if (!profile && !/^[a-z0-9][a-z0-9-]{1,62}$/.test(form.key))
      errors.key = 'Lower-case letters, digits and hyphens only (2–63 characters).';
    if (!form.name.trim()) errors.name = 'Enter a name.';
    if (!form.instructions.trim()) errors.instructions = 'Enter the instructions for this mode.';
    if (maxEvidenceItems == null || maxEvidenceItems < 1 || maxEvidenceItems > 20)
      errors.maxEvidenceItems = 'Enter a whole number from 1 to 20.';
    if (fetchFullArticles == null || fetchFullArticles < 0 || fetchFullArticles > 3)
      errors.fetchFullArticles = 'Enter a whole number from 0 to 3.';
    if (temperature === undefined || (temperature !== null && (temperature < 0 || temperature > 2)))
      errors.temperature = 'Enter a value from 0 to 2, or leave empty for the model default.';
    if (sortOrder == null || sortOrder < 0 || sortOrder > 1000)
      errors.sortOrder = 'Enter a whole number from 0 to 1000.';
    setClientErrors(errors);
    if (
      Object.keys(errors).length > 0 ||
      maxEvidenceItems == null ||
      fetchFullArticles == null ||
      sortOrder == null ||
      temperature === undefined
    )
      return;

    const fields: Required<UpdateAssistantProfileInput> = {
      name: form.name.trim(),
      description: form.description.trim(),
      instructions: form.instructions.trim(),
      complianceAnalysis: form.complianceAnalysis,
      language: form.language,
      maxEvidenceItems,
      fetchFullArticles,
      temperature,
      defaultModelId: form.defaultModelId,
      enabled: form.enabled,
      sortOrder,
    };
    const onSuccess = (saved: AssistantProfile) => {
      notify(
        'success',
        profile ? 'Assistant profile updated' : 'Assistant profile created',
        saved.name,
      );
      onClose();
    };
    if (profile) save.mutate({ id: profile.id, input: fields }, { onSuccess });
    else
      save.mutate(
        { id: null, input: { key: form.key, ...fields } satisfies CreateAssistantProfileInput },
        { onSuccess },
      );
  };

  return (
    <FormDialog
      open
      title={profile ? `Edit assistant profile: ${profile.name}` : 'Add assistant profile'}
      submitLabel={profile ? 'Save' : 'Add profile'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className={styles.row}>
        <Field
          label="Key"
          required
          hint={profile ? 'The key cannot be changed.' : 'Used in the API, e.g. security-review'}
          {...fm('key')}
        >
          <Input
            value={form.key}
            disabled={!!profile}
            maxLength={63}
            onChange={(_, d) => set('key', d.value.toLowerCase())}
          />
        </Field>
        <Field label="Name" required {...fm('name')}>
          <Input value={form.name} maxLength={100} onChange={(_, d) => set('name', d.value)} />
        </Field>
      </div>
      <Field
        label="Description"
        hint="Shown to users when they choose a mode."
        {...fm('description')}
      >
        <Input
          value={form.description}
          maxLength={500}
          onChange={(_, d) => set('description', d.value)}
        />
      </Field>
      <Field
        label="Instructions"
        required
        hint="Additional system instructions for this mode (max 8000 characters)."
        {...fm('instructions')}
      >
        <Textarea
          value={form.instructions}
          maxLength={8000}
          rows={6}
          resize="vertical"
          onChange={(_, d) => set('instructions', d.value)}
        />
      </Field>
      <div className={styles.row}>
        <Field label="Compliance analysis" {...fm('complianceAnalysis')}>
          <Dropdown
            value={COMPLIANCE_LABELS[form.complianceAnalysis]}
            selectedOptions={[form.complianceAnalysis]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('complianceAnalysis', d.optionValue as ComplianceAnalysisMode)
            }
          >
            {(Object.keys(COMPLIANCE_LABELS) as ComplianceAnalysisMode[]).map((k) => (
              <Option key={k} value={k}>
                {COMPLIANCE_LABELS[k]}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field label="Answer language" {...fm('language')}>
          <Dropdown
            value={LANGUAGE_LABELS[form.language]}
            selectedOptions={[form.language]}
            onOptionSelect={(_, d) => d.optionValue && set('language', d.optionValue as Language)}
          >
            {(Object.keys(LANGUAGE_LABELS) as Language[]).map((k) => (
              <Option key={k} value={k}>
                {LANGUAGE_LABELS[k]}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field label="Default model" {...fm('defaultModelId')}>
          <Dropdown
            value={
              selectedModel
                ? selectedModel.displayName
                : form.defaultModelId
                  ? 'Unavailable model'
                  : 'Application default'
            }
            selectedOptions={[form.defaultModelId ?? NO_MODEL]}
            onOptionSelect={(_, d) =>
              d.optionValue &&
              set('defaultModelId', d.optionValue === NO_MODEL ? null : d.optionValue)
            }
          >
            <Option value={NO_MODEL}>Application default</Option>
            {modelOptions.map((m) => (
              <Option key={m.id} value={m.id} text={m.displayName}>
                {`${m.displayName} (${m.providerName})`}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <div className={styles.row}>
        <Field label="Max evidence items" hint="1 – 20" {...fm('maxEvidenceItems')}>
          <Input
            inputMode="numeric"
            value={form.maxEvidenceItems}
            onChange={(_, d) => set('maxEvidenceItems', d.value)}
          />
        </Field>
        <Field label="Full articles to fetch" hint="0 – 3" {...fm('fetchFullArticles')}>
          <Input
            inputMode="numeric"
            value={form.fetchFullArticles}
            onChange={(_, d) => set('fetchFullArticles', d.value)}
          />
        </Field>
        <Field label="Temperature" hint="0 – 2, empty = model default" {...fm('temperature')}>
          <Input
            inputMode="decimal"
            value={form.temperature}
            onChange={(_, d) => set('temperature', d.value)}
          />
        </Field>
        <Field label="Sort order" hint="Lower values appear first" {...fm('sortOrder')}>
          <Input
            inputMode="numeric"
            value={form.sortOrder}
            onChange={(_, d) => set('sortOrder', d.value)}
          />
        </Field>
      </div>
      <Switch
        checked={form.enabled}
        onChange={(_, d) => set('enabled', d.checked)}
        label="Enabled (available as a mode in the assistant)"
      />
    </FormDialog>
  );
}
