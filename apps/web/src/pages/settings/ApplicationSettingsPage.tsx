import { useState } from 'react';
import {
  Button,
  Caption1,
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Option,
  Spinner,
  Switch,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  EMBEDDING_DIMENSIONS,
  type AiModel,
  type ApplicationSettings,
  type UpdateApplicationSettingsInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { AppLink } from '../../components/common/AppLink';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import {
  fieldMessage,
  numberToInput,
  parseOptionalNumber,
} from '../../components/settings/formUtils';
import {
  useAiModelsAdmin,
  useApplicationSettings,
  useUpdateApplicationSettings,
} from '../../hooks/useAdmin';
import { useAssistantProfiles } from '../../hooks/useConversations';

const useStyles = makeStyles({
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
    maxWidth: '720px',
  },
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  muted: { color: tokens.colorNeutralForeground3 },
  actions: { display: 'flex', gap: tokens.spacingHorizontalS },
});

const FIELDS = [
  'conversationRetentionDays',
  'researchRunRetentionDays',
  'auditLogRetentionDays',
  'redactSecretsBeforeAi',
  'defaultProfileKey',
  'embeddingModelId',
] as const;

const NO_EMBEDDING_MODEL = 'None — full-text search only';

function embeddingModelLabel(m: AiModel): string {
  return `${m.displayName} (${m.providerName})${m.available ? '' : ' — unavailable'}`;
}

interface FormState {
  conversationRetentionDays: string;
  researchRunRetentionDays: string;
  auditLogRetentionDays: string;
  redactSecretsBeforeAi: boolean;
  defaultProfileKey: string;
  /** Empty string means no embedding model (full-text search only). */
  embeddingModelId: string;
}

function toForm(s: ApplicationSettings): FormState {
  return {
    conversationRetentionDays: numberToInput(s.conversationRetentionDays),
    researchRunRetentionDays: numberToInput(s.researchRunRetentionDays),
    auditLogRetentionDays: numberToInput(s.auditLogRetentionDays),
    redactSecretsBeforeAi: s.redactSecretsBeforeAi,
    defaultProfileKey: s.defaultProfileKey,
    embeddingModelId: s.embeddingModelId ?? '',
  };
}

function SettingsForm({ settings }: { settings: ApplicationSettings }) {
  const styles = useStyles();
  const notify = useNotify();
  const update = useUpdateApplicationSettings();
  const profiles = useAssistantProfiles();
  const models = useAiModelsAdmin();
  const embeddingModels = (models.data ?? []).filter((m) => m.purpose === 'embedding');
  const [form, setForm] = useState<FormState>(() => toForm(settings));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(update.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    const conv = parseOptionalNumber(form.conversationRetentionDays, { integer: true });
    const runs = parseOptionalNumber(form.researchRunRetentionDays, { integer: true });
    const audit = parseOptionalNumber(form.auditLogRetentionDays, { integer: true });
    const days = (v: number | null | undefined, min: number) =>
      v === undefined || (v !== null && (v < min || v > 3650));
    if (days(conv, 1))
      errors.conversationRetentionDays =
        'Enter 1 – 3650 days, or leave empty to keep conversations.';
    if (days(runs, 1))
      errors.researchRunRetentionDays = 'Enter 1 – 3650 days, or leave empty to keep telemetry.';
    if (days(audit, 30))
      errors.auditLogRetentionDays = 'Enter 30 – 3650 days, or leave empty to keep audit logs.';
    if (!form.defaultProfileKey) errors.defaultProfileKey = 'Select the default assistant mode.';
    setClientErrors(errors);
    if (
      Object.keys(errors).length > 0 ||
      conv === undefined ||
      runs === undefined ||
      audit === undefined
    )
      return;

    const input: UpdateApplicationSettingsInput = {
      conversationRetentionDays: conv,
      researchRunRetentionDays: runs,
      auditLogRetentionDays: audit,
      redactSecretsBeforeAi: form.redactSecretsBeforeAi,
      defaultProfileKey: form.defaultProfileKey,
      embeddingModelId: form.embeddingModelId || null,
    };
    update.mutate(input, { onSuccess: () => notify('success', 'Application settings saved') });
  };

  const selectedProfile = profiles.data?.find((p) => p.key === form.defaultProfileKey);
  const selectedEmbeddingModel = embeddingModels.find((m) => m.id === form.embeddingModelId);
  const embeddingChanged = form.embeddingModelId !== (settings.embeddingModelId ?? '');

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {otherMessages.length > 0 && (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>{otherMessages.join(' ')}</MessageBarBody>
        </MessageBar>
      )}
      <Section label="Data retention">
        <SectionHeader title="Data retention" />
        <Caption1 block className={styles.muted} style={{ marginBottom: tokens.spacingVerticalM }}>
          Data older than the retention period is deleted by the background worker. Leave a field
          empty to keep the data indefinitely.
        </Caption1>
        <div className={styles.row}>
          <Field
            label="Conversations (days)"
            hint="Since last activity"
            {...fm('conversationRetentionDays')}
          >
            <Input
              inputMode="numeric"
              value={form.conversationRetentionDays}
              placeholder="Keep"
              onChange={(_, d) => set('conversationRetentionDays', d.value)}
            />
          </Field>
          <Field
            label="Research runs and tool telemetry (days)"
            {...fm('researchRunRetentionDays')}
          >
            <Input
              inputMode="numeric"
              value={form.researchRunRetentionDays}
              placeholder="Keep"
              onChange={(_, d) => set('researchRunRetentionDays', d.value)}
            />
          </Field>
          <Field label="Audit logs (days)" hint="Minimum 30" {...fm('auditLogRetentionDays')}>
            <Input
              inputMode="numeric"
              value={form.auditLogRetentionDays}
              placeholder="Keep"
              onChange={(_, d) => set('auditLogRetentionDays', d.value)}
            />
          </Field>
        </div>
      </Section>
      <Section label="AI data protection">
        <SectionHeader title="AI data protection" />
        <Field {...fm('redactSecretsBeforeAi')}>
          <Switch
            checked={form.redactSecretsBeforeAi}
            onChange={(_, d) => set('redactSecretsBeforeAi', d.checked)}
            label="Redact detected secrets before content is sent to an AI provider"
          />
        </Field>
        <Caption1 block className={styles.muted}>
          Keys, tokens, passwords and connection strings detected in questions and attachments are
          replaced before they leave Atlas365. Disabling this is not recommended.
        </Caption1>
      </Section>
      <Section label="Assistant">
        <SectionHeader title="Assistant" />
        <Field label="Default assistant mode" required {...fm('defaultProfileKey')}>
          <Dropdown
            value={selectedProfile?.name ?? form.defaultProfileKey}
            selectedOptions={[form.defaultProfileKey]}
            onOptionSelect={(_, d) => d.optionValue && set('defaultProfileKey', d.optionValue)}
          >
            {(profiles.data ?? []).map((p) => (
              <Option key={p.key} value={p.key}>
                {p.name}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </Section>
      <Section label="Knowledge search">
        <SectionHeader title="Knowledge search" />
        <Field
          label="Embedding model for semantic search"
          hint={`Embedding models must output ${EMBEDDING_DIMENSIONS} dimensions. Without an embedding model, knowledge is found with full-text search only.`}
          {...fm('embeddingModelId')}
        >
          <Dropdown
            value={
              form.embeddingModelId
                ? selectedEmbeddingModel
                  ? embeddingModelLabel(selectedEmbeddingModel)
                  : models.isPending
                    ? 'Loading…'
                    : 'Unknown model'
                : NO_EMBEDDING_MODEL
            }
            selectedOptions={[form.embeddingModelId]}
            onOptionSelect={(_, d) => set('embeddingModelId', d.optionValue ?? '')}
          >
            <Option value="">{NO_EMBEDDING_MODEL}</Option>
            {embeddingModels.map((m) => (
              <Option key={m.id} value={m.id} text={embeddingModelLabel(m)}>
                {embeddingModelLabel(m)}
              </Option>
            ))}
          </Dropdown>
        </Field>
        {models.isError && (
          <ErrorMessageBar
            error={models.error}
            title="AI models could not be loaded"
            onRetry={() => void models.refetch()}
          />
        )}
        {models.data && embeddingModels.length === 0 && (
          <Caption1 block className={styles.muted}>
            No embedding models are configured. Add a model with purpose “Embedding” under AI
            providers.
          </Caption1>
        )}
        <MessageBar
          intent={embeddingChanged ? 'warning' : 'info'}
          layout="multiline"
          style={{ marginTop: tokens.spacingVerticalS }}
        >
          <MessageBarBody>
            Changing the embedding model requires re-indexing all knowledge documents, because
            content embedded with a different model cannot be compared with new questions.
          </MessageBarBody>
        </MessageBar>
      </Section>
      <Section label="Synchronisation">
        <SectionHeader title="Synchronisation" />
        <Caption1 block className={styles.muted}>
          Intelligence sources (Microsoft 365 roadmap, security advisories and other feeds) are
          enabled, scheduled and synchronised under{' '}
          <AppLink to="/intelligence/sources" inline>
            Intelligence Center › Sources
          </AppLink>
          .
        </Caption1>
      </Section>
      <div className={styles.actions}>
        <Button
          appearance="primary"
          type="submit"
          disabled={update.isPending}
          icon={update.isPending ? <Spinner size="tiny" /> : undefined}
        >
          Save
        </Button>
        <Button
          disabled={update.isPending}
          onClick={() => {
            setForm(toForm(settings));
            setClientErrors({});
            update.reset();
          }}
        >
          Discard changes
        </Button>
      </div>
    </form>
  );
}

export function ApplicationSettingsPage() {
  const settings = useApplicationSettings();
  return (
    <Page>
      <PageHeader
        title="Application settings"
        description="Retention, data protection and assistant defaults for the whole organisation."
      />
      {settings.isPending && <LoadingState />}
      {settings.isError && (
        <ErrorMessageBar error={settings.error} onRetry={() => void settings.refetch()} />
      )}
      {settings.data && <SettingsForm settings={settings.data} />}
    </Page>
  );
}
