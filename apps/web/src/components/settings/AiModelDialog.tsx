import { useState } from 'react';
import {
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Option,
  Radio,
  RadioGroup,
  Switch,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  EMBEDDING_DIMENSIONS,
  type AiModel,
  type AiModelPurpose,
  type AiProvider,
  type CreateAiModelInput,
  type UpdateAiModelInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveAiModel } from '../../hooks/useAdmin';
import { useNotify } from '../common/notify';
import { FormDialog } from './FormDialog';
import { fieldMessage, numberToInput, parseOptionalNumber } from './formUtils';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  switches: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalXS },
});

export const MODEL_PURPOSE_LABELS: Record<AiModelPurpose, string> = {
  chat: 'Chat',
  embedding: 'Embedding',
};

const FIELDS = [
  'providerId',
  'purpose',
  'displayName',
  'deploymentName',
  'maxOutputTokens',
  'inputCostPerMillionTokens',
  'outputCostPerMillionTokens',
] as const;

interface FormState {
  providerId: string;
  purpose: AiModelPurpose;
  displayName: string;
  deploymentName: string;
  supportsStructuredOutput: boolean;
  maxOutputTokens: string;
  inputCost: string;
  outputCost: string;
  isDefault: boolean;
  enabled: boolean;
}

interface Props {
  model: AiModel | null;
  providers: readonly AiProvider[];
  onClose: () => void;
}

export function AiModelDialog({ model, providers, onClose }: Props) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveAiModel();
  const [form, setForm] = useState<FormState>(() => ({
    providerId: model?.providerId ?? providers[0]?.id ?? '',
    purpose: model?.purpose ?? 'chat',
    displayName: model?.displayName ?? '',
    deploymentName: model?.deploymentName ?? '',
    supportsStructuredOutput: model?.supportsStructuredOutput ?? true,
    maxOutputTokens: numberToInput(model?.maxOutputTokens),
    inputCost: numberToInput(model?.inputCostPerMillionTokens),
    outputCost: numberToInput(model?.outputCostPerMillionTokens),
    isDefault: model?.isDefault ?? false,
    enabled: model?.enabled ?? true,
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);
  const provider = providers.find((p) => p.id === form.providerId);
  const isEmbedding = form.purpose === 'embedding';

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    const maxOutputTokens = parseOptionalNumber(form.maxOutputTokens, { integer: true });
    const inputCost = parseOptionalNumber(form.inputCost);
    const outputCost = parseOptionalNumber(form.outputCost);
    if (!model && !form.providerId) errors.providerId = 'Select a provider.';
    if (!form.displayName.trim()) errors.displayName = 'Enter a display name.';
    if (!/^[A-Za-z0-9._:/-]+$/.test(form.deploymentName.trim()))
      errors.deploymentName = 'Enter a valid deployment or model name.';
    if (
      !isEmbedding &&
      (maxOutputTokens === undefined ||
        (maxOutputTokens !== null && (maxOutputTokens < 256 || maxOutputTokens > 128_000)))
    ) {
      errors.maxOutputTokens = 'Enter a whole number between 256 and 128000, or leave empty.';
    }
    if (inputCost === undefined || (inputCost !== null && inputCost < 0))
      errors.inputCostPerMillionTokens = 'Enter a positive number or leave empty.';
    if (!isEmbedding && (outputCost === undefined || (outputCost !== null && outputCost < 0)))
      errors.outputCostPerMillionTokens = 'Enter a positive number or leave empty.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;

    // Embedding models produce no text output: output settings and the default flag do not apply.
    const common: UpdateAiModelInput = {
      displayName: form.displayName.trim(),
      deploymentName: form.deploymentName.trim(),
      supportsStructuredOutput: isEmbedding ? false : form.supportsStructuredOutput,
      maxOutputTokens: isEmbedding ? null : (maxOutputTokens ?? null),
      inputCostPerMillionTokens: inputCost ?? null,
      outputCostPerMillionTokens: isEmbedding ? null : (outputCost ?? null),
      isDefault: isEmbedding ? false : form.isDefault,
      enabled: form.enabled,
    };
    const args = model
      ? { id: model.id, input: common }
      : {
          id: null,
          input: {
            ...common,
            providerId: form.providerId,
            purpose: form.purpose,
          } as CreateAiModelInput,
        };
    save.mutate(args, {
      onSuccess: (saved) => {
        notify('success', model ? 'Model updated' : 'Model added', saved.displayName);
        onClose();
      },
    });
  };

  return (
    <FormDialog
      open
      title={model ? `Edit model: ${model.displayName}` : 'Add model'}
      submitLabel={model ? 'Save' : 'Add model'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label="Provider"
        required
        hint={model ? 'The provider of a model cannot be changed.' : undefined}
        {...fm('providerId')}
      >
        <Dropdown
          value={provider?.name ?? model?.providerName ?? ''}
          selectedOptions={form.providerId ? [form.providerId] : []}
          disabled={!!model}
          placeholder="Select a provider"
          onOptionSelect={(_, d) => d.optionValue && set('providerId', d.optionValue)}
        >
          {providers.map((p) => (
            <Option key={p.id} value={p.id}>
              {p.name}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field
        label="Purpose"
        required
        hint={model ? 'The purpose of a model cannot be changed.' : undefined}
        {...fm('purpose')}
      >
        <RadioGroup
          layout="horizontal"
          value={form.purpose}
          disabled={!!model}
          onChange={(_, d) => set('purpose', d.value as AiModelPurpose)}
        >
          <Radio value="chat" label="Chat (answers questions)" />
          <Radio value="embedding" label="Embedding (semantic knowledge search)" />
        </RadioGroup>
      </Field>
      {isEmbedding && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            Embedding models turn knowledge content into vectors for semantic search. The model must
            output {EMBEDDING_DIMENSIONS} dimensions, for example text-embedding-3-small or
            text-embedding-3-large configured for {EMBEDDING_DIMENSIONS} dimensions. Select the
            model in Application settings to use it.
          </MessageBarBody>
        </MessageBar>
      )}
      <div className={styles.row}>
        <Field label="Display name" required {...fm('displayName')}>
          <Input
            value={form.displayName}
            maxLength={100}
            onChange={(_, d) => set('displayName', d.value)}
          />
        </Field>
        <Field
          label={provider?.type === 'azure-openai' ? 'Deployment name' : 'Model name'}
          required
          {...fm('deploymentName')}
        >
          <Input
            value={form.deploymentName}
            maxLength={200}
            onChange={(_, d) => set('deploymentName', d.value)}
          />
        </Field>
      </div>
      <div className={styles.row}>
        {!isEmbedding && (
          <Field
            label="Max output tokens"
            hint="Optional (256 – 128000)"
            {...fm('maxOutputTokens')}
          >
            <Input
              inputMode="numeric"
              value={form.maxOutputTokens}
              onChange={(_, d) => set('maxOutputTokens', d.value)}
            />
          </Field>
        )}
        <Field
          label="Input cost per 1M tokens (USD)"
          hint="Optional, for cost estimates"
          {...fm('inputCostPerMillionTokens')}
        >
          <Input
            inputMode="decimal"
            value={form.inputCost}
            onChange={(_, d) => set('inputCost', d.value)}
          />
        </Field>
        {!isEmbedding && (
          <Field
            label="Output cost per 1M tokens (USD)"
            hint="Optional, for cost estimates"
            {...fm('outputCostPerMillionTokens')}
          >
            <Input
              inputMode="decimal"
              value={form.outputCost}
              onChange={(_, d) => set('outputCost', d.value)}
            />
          </Field>
        )}
      </div>
      <div className={styles.switches}>
        {!isEmbedding && (
          <>
            <Switch
              checked={form.supportsStructuredOutput}
              onChange={(_, d) => set('supportsStructuredOutput', d.checked)}
              label="Supports structured output (JSON schema)"
            />
            <Switch
              checked={form.isDefault}
              onChange={(_, d) => set('isDefault', d.checked)}
              label="Default model"
            />
          </>
        )}
        <Switch
          checked={form.enabled}
          onChange={(_, d) => set('enabled', d.checked)}
          label="Enabled"
        />
      </div>
    </FormDialog>
  );
}
