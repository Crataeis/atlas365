import { useState } from 'react';
import {
  Caption1,
  Dropdown,
  Field,
  Input,
  Option,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  DOCUMENT_EXTENSIONS,
  MAX_DOCUMENT_BYTES,
  type DataClassification,
  type KnowledgeSource,
  type UploadDocumentFields,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useUploadDocument } from '../../hooks/useKnowledge';
import { DOCUMENT_ACCEPT, isIsoDate, validateDocumentFile } from '../../lib/documents';
import { formatBytes } from '../../lib/format';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage } from '../settings/formUtils';
import { CLASSIFICATIONS, CLASSIFICATION_META } from './knowledgeMeta';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  file: { fontFamily: tokens.fontFamilyBase, fontSize: tokens.fontSizeBase300 },
  muted: { color: tokens.colorNeutralForeground3 },
});

const FIELDS = [
  'file',
  'sourceId',
  'title',
  'classification',
  'publishedAt',
  'effectiveAt',
] as const;

/** Sources documents can be uploaded to: upload-type sources not owned by a framework. */
export function uploadTargets(sources: readonly KnowledgeSource[]): KnowledgeSource[] {
  return sources.filter((s) => s.type === 'upload' && s.category !== 'compliance-framework');
}

interface FormState {
  sourceId: string;
  title: string;
  classification: DataClassification | '';
  publishedAt: string;
  effectiveAt: string;
}

interface Props {
  sources: readonly KnowledgeSource[];
  /** Pre-selected source (e.g. the source filter of the documents page). */
  defaultSourceId?: string;
  onClose: () => void;
}

export function UploadDocumentDialog({ sources, defaultSourceId, onClose }: Props) {
  const styles = useStyles();
  const notify = useNotify();
  const upload = useUploadDocument();
  const targets = uploadTargets(sources);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState<FormState>(() => ({
    sourceId: targets.some((s) => s.id === defaultSourceId) ? (defaultSourceId ?? '') : '',
    title: '',
    classification: '',
    publishedAt: '',
    effectiveAt: '',
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(upload.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);
  const source = targets.find((s) => s.id === form.sourceId);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (!file) errors.file = 'Select a file to upload.';
    else {
      const fileError = validateDocumentFile(file);
      if (fileError) errors.file = fileError;
    }
    if (!form.sourceId) errors.sourceId = 'Select the knowledge source for this document.';
    if (form.publishedAt && !isIsoDate(form.publishedAt))
      errors.publishedAt = 'Enter a valid date.';
    if (form.effectiveAt && !isIsoDate(form.effectiveAt))
      errors.effectiveAt = 'Enter a valid date.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0 || !file) return;

    const fields: UploadDocumentFields = {
      sourceId: form.sourceId,
      title: form.title.trim() || undefined,
      classification: form.classification || undefined,
      publishedAt: form.publishedAt || undefined,
      effectiveAt: form.effectiveAt || undefined,
    };
    upload.mutate(
      { file, fields },
      {
        onSuccess: (result) => {
          if (result.status === 'unchanged') {
            notify(
              'info',
              'Document unchanged',
              `“${result.document.title}” already contains exactly this content, so no new version was created.`,
            );
          } else {
            notify(
              'success',
              'Document uploaded',
              `“${result.document.title}” is being indexed in the background.`,
            );
          }
          onClose();
        },
      },
    );
  };

  return (
    <FormDialog
      open
      title="Upload document"
      submitLabel="Upload"
      pending={upload.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field
        label="File"
        required
        hint={`${DOCUMENT_EXTENSIONS.join(', ')} · maximum ${formatBytes(MAX_DOCUMENT_BYTES)}. Uploading a new file with the same title to the same source creates a new version.`}
        {...fm('file')}
      >
        {(fieldProps) => (
          <input
            {...fieldProps}
            type="file"
            accept={DOCUMENT_ACCEPT}
            className={styles.file}
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              setFile(selected);
              setClientErrors(({ file: _file, ...rest }) =>
                selected ? { ...rest, ...withError('file', validateDocumentFile(selected)) } : rest,
              );
            }}
          />
        )}
      </Field>
      <Field label="Knowledge source" required {...fm('sourceId')}>
        <Dropdown
          value={source?.name ?? ''}
          selectedOptions={form.sourceId ? [form.sourceId] : []}
          placeholder={targets.length ? 'Select a source' : 'No upload sources available'}
          onOptionSelect={(_, d) => d.optionValue && set('sourceId', d.optionValue)}
        >
          {targets.map((s) => (
            <Option key={s.id} value={s.id}>
              {s.name}
            </Option>
          ))}
        </Dropdown>
      </Field>
      {targets.length === 0 && (
        <Caption1 className={styles.muted}>
          Add a knowledge source of type “Uploaded documents” first.
        </Caption1>
      )}
      <Field
        label="Title"
        hint="Optional; defaults to the title found in the document or its file name."
        {...fm('title')}
      >
        <Input value={form.title} maxLength={300} onChange={(_, d) => set('title', d.value)} />
      </Field>
      <Field
        label="Data classification"
        hint={
          form.classification
            ? CLASSIFICATION_META[form.classification].help
            : source
              ? `Inherits “${CLASSIFICATION_META[source.classification].label}” from the source.`
              : 'Inherits the classification of the source.'
        }
        {...fm('classification')}
      >
        <Dropdown
          value={
            form.classification
              ? CLASSIFICATION_META[form.classification].label
              : 'Same as the source'
          }
          selectedOptions={[form.classification]}
          onOptionSelect={(_, d) =>
            set('classification', (d.optionValue ?? '') as FormState['classification'])
          }
        >
          <Option value="">Same as the source</Option>
          {CLASSIFICATIONS.map((c) => (
            <Option key={c} value={c}>
              {CLASSIFICATION_META[c].label}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <div className={styles.row}>
        <Field label="Published on" hint="Optional" {...fm('publishedAt')}>
          <Input
            type="date"
            value={form.publishedAt}
            onChange={(_, d) => set('publishedAt', d.value)}
          />
        </Field>
        <Field label="Effective from" hint="Optional" {...fm('effectiveAt')}>
          <Input
            type="date"
            value={form.effectiveAt}
            onChange={(_, d) => set('effectiveAt', d.value)}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

function withError(field: string, message: string | null): Partial<Record<string, string>> {
  return message ? { [field]: message } : {};
}
