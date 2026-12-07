import { useState } from 'react';
import {
  Caption1,
  Checkbox,
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Option,
  Radio,
  RadioGroup,
  Switch,
  Text,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  AiProvider,
  AiProviderAuthType,
  AiProviderType,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveAiProvider } from '../../hooks/useAdmin';
import { formatDateTime } from '../../lib/format';
import { useNotify } from '../common/notify';
import { FormDialog } from './FormDialog';
import { ENV_VAR_PATTERN, fieldMessage, isHttpUrl } from './formUtils';

const useStyles = makeStyles({
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingHorizontalM,
  },
  groupTitle: { fontWeight: tokens.fontWeightSemibold },
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 220px' },
  },
  muted: { color: tokens.colorNeutralForeground3 },
});

const TYPE_LABELS: Record<AiProviderType, string> = {
  'azure-openai': 'Azure OpenAI',
  'openai-compatible': 'OpenAI-compatible endpoint',
};

const AUTH_LABELS: Record<AiProviderAuthType, string> = {
  'api-key': 'API key',
  'entra-id': 'Microsoft Entra ID (managed identity / workload identity)',
  none: 'No authentication',
};

export const PROVIDER_TYPE_LABELS = TYPE_LABELS;

const FIELDS = [
  'name',
  'type',
  'endpoint',
  'authType',
  'apiKey',
  'apiKeyEnvVar',
  'dataProcessingNotes',
] as const;

interface FormState {
  name: string;
  type: AiProviderType;
  endpoint: string;
  authType: AiProviderAuthType;
  keySource: 'database' | 'environment';
  apiKey: string;
  clearKey: boolean;
  apiKeyEnvVar: string;
  enabled: boolean;
  dataProcessingApproved: boolean;
  dataProcessingNotes: string;
  allowAttachmentContent: boolean;
}

function initialState(provider: AiProvider | null): FormState {
  return {
    name: provider?.name ?? '',
    type: provider?.type ?? 'azure-openai',
    endpoint: provider?.endpoint ?? '',
    authType: provider?.authType ?? 'api-key',
    keySource: provider?.apiKeyEnvVar ? 'environment' : 'database',
    apiKey: '',
    clearKey: false,
    apiKeyEnvVar: provider?.apiKeyEnvVar ?? '',
    enabled: provider?.enabled ?? true,
    dataProcessingApproved: provider?.dataProcessingApproved ?? false,
    dataProcessingNotes: provider?.dataProcessingNotes ?? '',
    allowAttachmentContent: provider?.allowAttachmentContent ?? false,
  };
}

function validate(form: FormState, provider: AiProvider | null): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  if (!form.name.trim()) errors.name = 'Enter a name.';
  if (!isHttpUrl(form.endpoint.trim())) errors.endpoint = 'Enter a valid http(s) URL.';
  if (form.authType === 'api-key') {
    if (form.keySource === 'environment' && !ENV_VAR_PATTERN.test(form.apiKeyEnvVar.trim())) {
      errors.apiKeyEnvVar =
        'Enter an upper-case environment variable name, e.g. AZURE_OPENAI_API_KEY.';
    }
    if (form.keySource === 'database' && !provider?.apiKeyConfigured && !form.apiKey) {
      errors.apiKey = 'Enter the API key.';
    }
  }
  return errors;
}

function toCreateInput(form: FormState): CreateAiProviderInput {
  const apiKeyAuth = form.authType === 'api-key';
  return {
    name: form.name.trim(),
    type: form.type,
    endpoint: form.endpoint.trim(),
    authType: form.authType,
    enabled: form.enabled,
    dataProcessingApproved: form.dataProcessingApproved,
    allowAttachmentContent: form.allowAttachmentContent,
    ...(form.dataProcessingNotes.trim()
      ? { dataProcessingNotes: form.dataProcessingNotes.trim() }
      : {}),
    ...(apiKeyAuth && form.keySource === 'database' && form.apiKey ? { apiKey: form.apiKey } : {}),
    ...(apiKeyAuth && form.keySource === 'environment'
      ? { apiKeyEnvVar: form.apiKeyEnvVar.trim() }
      : {}),
  };
}

function toUpdateInput(form: FormState, provider: AiProvider): UpdateAiProviderInput {
  const input: UpdateAiProviderInput = {
    name: form.name.trim(),
    endpoint: form.endpoint.trim(),
    authType: form.authType,
    enabled: form.enabled,
    dataProcessingApproved: form.dataProcessingApproved,
    dataProcessingNotes: form.dataProcessingNotes.trim() || null,
    allowAttachmentContent: form.allowAttachmentContent,
  };
  if (form.authType === 'api-key') {
    if (form.keySource === 'environment') {
      input.apiKeyEnvVar = form.apiKeyEnvVar.trim();
    } else {
      if (provider.apiKeyEnvVar) input.apiKeyEnvVar = null;
      if (form.apiKey) input.apiKey = form.apiKey;
    }
  }
  if (form.clearKey && !form.apiKey) input.apiKey = null;
  return input;
}

interface Props {
  /** `null` creates a new provider. */
  provider: AiProvider | null;
  onClose: () => void;
}

export function AiProviderDialog({ provider, onClose }: Props) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveAiProvider();
  const [form, setForm] = useState<FormState>(() => initialState(provider));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors = validate(form, provider);
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate(
      provider
        ? { id: provider.id, input: toUpdateInput(form, provider) }
        : { id: null, input: toCreateInput(form) },
      {
        onSuccess: (saved) => {
          notify('success', provider ? 'AI provider updated' : 'AI provider created', saved.name);
          onClose();
        },
      },
    );
  };

  const keyStatus = provider
    ? provider.apiKeyConfigured
      ? `Configured (${provider.secretSource === 'environment' ? `environment variable ${provider.apiKeyEnvVar ?? ''}` : 'stored encrypted in Atlas365'})`
      : 'Not configured'
    : null;

  return (
    <FormDialog
      open
      title={provider ? `Edit AI provider: ${provider.name}` : 'Add AI provider'}
      submitLabel={provider ? 'Save' : 'Add provider'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className={styles.row}>
        <Field label="Name" required {...fm('name')}>
          <Input value={form.name} maxLength={100} onChange={(_, d) => set('name', d.value)} />
        </Field>
        <Field
          label="Type"
          required
          hint={provider ? 'The provider type cannot be changed.' : undefined}
          {...fm('type')}
        >
          <Dropdown
            value={TYPE_LABELS[form.type]}
            selectedOptions={[form.type]}
            disabled={!!provider}
            onOptionSelect={(_, d) => d.optionValue && set('type', d.optionValue as AiProviderType)}
          >
            {(Object.keys(TYPE_LABELS) as AiProviderType[]).map((t) => (
              <Option key={t} value={t}>
                {TYPE_LABELS[t]}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <Field
        label="Endpoint"
        required
        hint={
          form.type === 'azure-openai'
            ? 'e.g. https://contoso.openai.azure.com'
            : 'Base URL of the OpenAI-compatible API, e.g. http://localhost:11434/v1'
        }
        {...fm('endpoint')}
      >
        <Input type="url" value={form.endpoint} onChange={(_, d) => set('endpoint', d.value)} />
      </Field>

      <div className={styles.group}>
        <Text className={styles.groupTitle}>Authentication</Text>
        <Field label="Authentication type" {...fm('authType')}>
          <Dropdown
            value={AUTH_LABELS[form.authType]}
            selectedOptions={[form.authType]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('authType', d.optionValue as AiProviderAuthType)
            }
          >
            {(Object.keys(AUTH_LABELS) as AiProviderAuthType[]).map((t) => (
              <Option key={t} value={t}>
                {AUTH_LABELS[t]}
              </Option>
            ))}
          </Dropdown>
        </Field>
        {keyStatus && (
          <Caption1 className={styles.muted}>
            Current API key: <strong>{keyStatus}</strong>. Keys are write-only and are never shown.
          </Caption1>
        )}
        {form.authType === 'api-key' && (
          <>
            <Field label="Key source">
              <RadioGroup
                layout="horizontal"
                value={form.keySource}
                onChange={(_, d) => set('keySource', d.value as FormState['keySource'])}
              >
                <Radio value="database" label="Store encrypted in Atlas365" />
                <Radio value="environment" label="Environment variable on the API server" />
              </RadioGroup>
            </Field>
            {form.keySource === 'database' ? (
              <Field
                label={provider?.apiKeyConfigured ? 'New API key' : 'API key'}
                required={!provider?.apiKeyConfigured}
                hint={
                  provider?.apiKeyConfigured ? 'Leave empty to keep the current key.' : undefined
                }
                {...fm('apiKey')}
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={form.apiKey}
                  maxLength={500}
                  onChange={(_, d) => set('apiKey', d.value)}
                />
              </Field>
            ) : (
              <Field label="Environment variable name" required {...fm('apiKeyEnvVar')}>
                <Input
                  value={form.apiKeyEnvVar}
                  placeholder="AZURE_OPENAI_API_KEY"
                  onChange={(_, d) => set('apiKeyEnvVar', d.value.toUpperCase())}
                />
              </Field>
            )}
          </>
        )}
        {provider?.apiKeyConfigured && provider.secretSource === 'database' && (
          <Checkbox
            checked={form.clearKey}
            disabled={!!form.apiKey}
            onChange={(_, d) => set('clearKey', !!d.checked)}
            label="Remove the stored API key"
          />
        )}
      </div>

      <div className={styles.group}>
        <Text className={styles.groupTitle}>Data processing</Text>
        <MessageBar intent={form.dataProcessingApproved ? 'success' : 'warning'} layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>
              {form.dataProcessingApproved ? 'Approved' : 'Approval required'}
            </MessageBarTitle>
            Questions, conversation history and retrieved documentation are sent to this provider.
            The assistant refuses to use the provider until an administrator confirms that this data
            processing is approved under your organisation's policies (for example data residency
            and the provider's data processing terms).
          </MessageBarBody>
        </MessageBar>
        <Switch
          checked={form.dataProcessingApproved}
          onChange={(_, d) => set('dataProcessingApproved', d.checked)}
          label="Data processing by this provider is approved"
        />
        {provider?.dataProcessingApprovedAt && (
          <Caption1 className={styles.muted}>
            Approved by {provider.dataProcessingApprovedBy ?? 'unknown'} on{' '}
            {formatDateTime(provider.dataProcessingApprovedAt)}
          </Caption1>
        )}
        <Field
          label="Approval notes"
          hint="Reference to the approval, DPIA or contract (optional)."
          {...fm('dataProcessingNotes')}
        >
          <Textarea
            value={form.dataProcessingNotes}
            maxLength={2000}
            resize="vertical"
            onChange={(_, d) => set('dataProcessingNotes', d.value)}
          />
        </Field>
        <Switch
          checked={form.allowAttachmentContent}
          onChange={(_, d) => set('allowAttachmentContent', d.checked)}
          label="Allow attachment content to be sent to this provider"
        />
        <Caption1 className={styles.muted}>
          When disabled, files users attach (configuration exports, scripts, logs) are not sent to
          this provider. Attachments can contain tenant configuration details; enable this only when
          that is covered by the approval.
        </Caption1>
      </div>

      <Switch
        checked={form.enabled}
        onChange={(_, d) => set('enabled', d.checked)}
        label="Enabled"
      />
    </FormDialog>
  );
}
