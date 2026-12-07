import { useState } from 'react';
import {
  Caption1,
  Dropdown,
  Field,
  Input,
  Option,
  Radio,
  RadioGroup,
  Switch,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  APP_ROLES,
  type AppRole,
  type CreateKnowledgeSourceInput,
  type DataClassification,
  type KnowledgeSource,
  type KnowledgeSourceType,
  type UpdateKnowledgeSourceInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useKnowledgeDomains, useSaveKnowledgeSource } from '../../hooks/useKnowledge';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage, isHttpUrl, numberToInput, parseOptionalNumber } from '../settings/formUtils';
import { CLASSIFICATIONS, CLASSIFICATION_META, SOURCE_TYPE_LABELS } from './knowledgeMeta';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  muted: { color: tokens.colorNeutralForeground3 },
  radioHelp: { display: 'block', color: tokens.colorNeutralForeground3, marginLeft: '32px' },
});

const FIELDS = [
  'name',
  'description',
  'type',
  'category',
  'classification',
  'domains',
  'websiteUrls',
  'allowedRoles',
  'licenceNotes',
  'enabled',
  'syncIntervalHours',
] as const;

type EditableCategory = 'internal-knowledge' | 'organisation-policy';

const CATEGORY_OPTIONS: Record<EditableCategory, { label: string; help: string }> = {
  'internal-knowledge': {
    label: 'Internal knowledge',
    help: 'Runbooks, designs and other internal documentation.',
  },
  'organisation-policy': {
    label: 'Organisation policy',
    help: 'Policies and standards of your organisation that answers should respect.',
  },
};

interface FormState {
  name: string;
  description: string;
  type: KnowledgeSourceType;
  category: EditableCategory;
  classification: DataClassification;
  domains: string[];
  websiteUrls: string;
  allowedRoles: AppRole[];
  licenceNotes: string;
  enabled: boolean;
  syncIntervalHours: string;
}

function parseUrls(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
}

export function KnowledgeSourceDialog({
  source,
  onClose,
}: {
  source: KnowledgeSource | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveKnowledgeSource();
  const domains = useKnowledgeDomains();
  const [form, setForm] = useState<FormState>(() => ({
    name: source?.name ?? '',
    description: source?.description ?? '',
    type: source?.type ?? 'upload',
    category:
      source?.category === 'organisation-policy' ? 'organisation-policy' : 'internal-knowledge',
    classification: source?.classification ?? 'internal',
    domains: source?.domains ?? [],
    websiteUrls: source?.websiteUrls.join('\n') ?? '',
    allowedRoles: source?.allowedRoles ?? [],
    licenceNotes: source?.licenceNotes ?? '',
    enabled: source?.enabled ?? true,
    syncIntervalHours: numberToInput(source?.syncIntervalHours),
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);
  const isWebsite = form.type === 'website';

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    const urls = parseUrls(form.websiteUrls);
    const interval = parseOptionalNumber(form.syncIntervalHours, { integer: true });
    if (!form.name.trim()) errors.name = 'Enter a name.';
    if (isWebsite) {
      const invalid = urls.filter((u) => !isHttpUrl(u));
      if (urls.length === 0) errors.websiteUrls = 'Enter at least one approved URL.';
      else if (invalid.length > 0) errors.websiteUrls = `Not a valid URL: ${invalid.join(', ')}`;
      else if (urls.length > 200) errors.websiteUrls = 'At most 200 URLs are allowed.';
      if (interval === undefined || (interval !== null && (interval < 1 || interval > 24 * 90)))
        errors.syncIntervalHours =
          'Enter a whole number of hours between 1 and 2160, or leave empty.';
    }
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const common: UpdateKnowledgeSourceInput = {
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category,
      classification: form.classification,
      domains: form.domains,
      allowedRoles: form.allowedRoles,
      licenceNotes: form.licenceNotes.trim() || null,
      enabled: form.enabled,
      ...(isWebsite ? { websiteUrls: urls, syncIntervalHours: interval ?? null } : {}),
    };
    const args = source
      ? { id: source.id, input: common }
      : {
          id: null,
          input: {
            websiteUrls: [],
            syncIntervalHours: null,
            ...common,
            type: form.type,
          } as CreateKnowledgeSourceInput,
        };
    save.mutate(args, {
      onSuccess: (saved) => {
        notify(
          'success',
          source ? 'Knowledge source updated' : 'Knowledge source added',
          saved.name,
        );
        onClose();
      },
    });
  };

  const selectedDomainNames = form.domains
    .map((key) => domains.data?.find((d) => d.key === key)?.name ?? key)
    .join(', ');

  return (
    <FormDialog
      open
      title={source ? `Edit knowledge source: ${source.name}` : 'Add knowledge source'}
      submitLabel={source ? 'Save' : 'Add source'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label="Type"
        required
        hint={source ? 'The type of a source cannot be changed.' : undefined}
        {...fm('type')}
      >
        <RadioGroup
          layout="horizontal"
          value={form.type}
          disabled={!!source}
          onChange={(_, d) => set('type', d.value as KnowledgeSourceType)}
        >
          {(Object.keys(SOURCE_TYPE_LABELS) as KnowledgeSourceType[]).map((t) => (
            <Radio key={t} value={t} label={SOURCE_TYPE_LABELS[t]} />
          ))}
        </RadioGroup>
      </Field>
      <div className={styles.row}>
        <Field label="Name" required {...fm('name')}>
          <Input value={form.name} maxLength={120} onChange={(_, d) => set('name', d.value)} />
        </Field>
        <Field
          label="Category"
          required
          hint={CATEGORY_OPTIONS[form.category].help}
          {...fm('category')}
        >
          <Dropdown
            value={CATEGORY_OPTIONS[form.category].label}
            selectedOptions={[form.category]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('category', d.optionValue as EditableCategory)
            }
          >
            {(Object.keys(CATEGORY_OPTIONS) as EditableCategory[]).map((c) => (
              <Option key={c} value={c}>
                {CATEGORY_OPTIONS[c].label}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <Field label="Description" {...fm('description')}>
        <Textarea
          value={form.description}
          maxLength={1000}
          resize="vertical"
          onChange={(_, d) => set('description', d.value)}
        />
      </Field>
      <Field
        label="Data classification"
        required
        hint="Applies to new documents of this source unless a document sets its own classification."
        {...fm('classification')}
      >
        <RadioGroup
          value={form.classification}
          onChange={(_, d) => set('classification', d.value as DataClassification)}
        >
          {CLASSIFICATIONS.map((c) => (
            <Radio
              key={c}
              value={c}
              label={{
                children: (
                  <>
                    {CLASSIFICATION_META[c].label}
                    <Caption1 className={styles.radioHelp}>{CLASSIFICATION_META[c].help}</Caption1>
                  </>
                ),
              }}
            />
          ))}
        </RadioGroup>
      </Field>
      <Field
        label="Knowledge domains"
        hint="Microsoft 365 product areas this content is about; used to select relevant knowledge for a question."
        {...fm('domains')}
      >
        <Dropdown
          multiselect
          value={selectedDomainNames}
          placeholder={domains.isPending ? 'Loading domains…' : 'All domains'}
          selectedOptions={form.domains}
          onOptionSelect={(_, d) => set('domains', d.selectedOptions)}
        >
          {(domains.data ?? []).map((d) => (
            <Option key={d.key} value={d.key} text={d.name}>
              {d.name}
            </Option>
          ))}
        </Dropdown>
      </Field>
      {isWebsite && (
        <>
          <Field
            label="Approved URLs"
            required
            hint="One URL per line. Only these pages are fetched and robots.txt is respected. Use https; http is only accepted for internal hosts your administrator has allowed."
            {...fm('websiteUrls')}
          >
            <Textarea
              value={form.websiteUrls}
              rows={4}
              resize="vertical"
              placeholder="https://intranet.contoso.com/policies/security"
              onChange={(_, d) => set('websiteUrls', d.value)}
            />
          </Field>
          <Field
            label="Automatic sync interval (hours)"
            hint="Optional (1 – 2160). Leave empty to sync manually."
            {...fm('syncIntervalHours')}
          >
            <Input
              inputMode="numeric"
              value={form.syncIntervalHours}
              onChange={(_, d) => set('syncIntervalHours', d.value)}
            />
          </Field>
        </>
      )}
      <Field
        label="Readable by"
        hint="Roles that may read this source's content, also through the assistant. Leave empty for everyone with knowledge access. Administrators always have access."
        {...fm('allowedRoles')}
      >
        <Dropdown
          multiselect
          value={form.allowedRoles.join(', ')}
          placeholder="All roles with knowledge access"
          selectedOptions={form.allowedRoles}
          onOptionSelect={(_, d) => set('allowedRoles', d.selectedOptions as AppRole[])}
        >
          {APP_ROLES.map((role) => (
            <Option key={role} value={role}>
              {role}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field
        label="Licence notes"
        hint="Optional: copyright or licence conditions of this content."
        {...fm('licenceNotes')}
      >
        <Textarea
          value={form.licenceNotes}
          maxLength={2000}
          resize="vertical"
          onChange={(_, d) => set('licenceNotes', d.value)}
        />
      </Field>
      <Switch
        checked={form.enabled}
        onChange={(_, d) => set('enabled', d.checked)}
        label="Enabled (used by the assistant)"
      />
    </FormDialog>
  );
}
