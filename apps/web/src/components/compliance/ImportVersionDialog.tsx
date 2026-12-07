import { useState } from 'react';
import {
  Button,
  Caption1,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Option,
  Radio,
  RadioGroup,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  ComplianceFramework,
  ImportFormat,
  ImportFrameworkVersionResult,
  LifecycleStatus,
  RequirementLevel,
} from '@atlas365/shared-types';
import type { ImportVersionContent, ImportVersionFields } from '../../api/compliance';
import { splitFieldErrors } from '../../api/errors';
import { useImportFrameworkVersion } from '../../hooks/useCompliance';
import { fileExtension, isIsoDate } from '../../lib/documents';
import { formatNumber } from '../../lib/format';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage } from '../settings/formUtils';
import {
  CONTROL_COLUMNS,
  IMPORT_FORMAT_META,
  LIFECYCLE_META,
  REQUIREMENT_LEVEL_META,
} from './complianceMeta';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  file: { fontFamily: tokens.fontFamilyBase, fontSize: tokens.fontSizeBase300 },
  columns: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    wordBreak: 'break-word',
  },
  muted: { color: tokens.colorNeutralForeground3 },
  surface: { maxWidth: 'min(720px, calc(100vw - 32px))', width: '100%' },
  skipped: { maxHeight: '45vh', overflowY: 'auto' },
});

const FIELDS = [
  'file',
  'version',
  'format',
  'publicationDate',
  'effectiveDate',
  'lifecycleStatus',
  'officialSourceUrl',
  'sourceUrl',
  'licenceConfirmed',
  'defaultRequirementLevel',
] as const;

type ContentMode = 'upload' | 'url';

interface FormState {
  version: string;
  format: ImportFormat;
  mode: ContentMode;
  sourceUrl: string;
  publicationDate: string;
  effectiveDate: string;
  lifecycleStatus: LifecycleStatus;
  officialSourceUrl: string;
  licenceConfirmed: boolean;
  defaultRequirementLevel: RequirementLevel;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function ImportResultDialog({
  framework,
  result,
  onClose,
}: {
  framework: ComplianceFramework;
  result: ImportFrameworkVersionResult;
  onClose: () => void;
}) {
  const styles = useStyles();
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface className={styles.surface}>
        <DialogBody>
          <DialogTitle>
            Imported {framework.name} {result.version.version}
          </DialogTitle>
          <DialogContent>
            <MessageBar
              intent={result.skipped.length > 0 ? 'warning' : 'success'}
              layout="multiline"
            >
              <MessageBarBody>
                <MessageBarTitle>
                  {formatNumber(result.controlCount)} controls imported
                </MessageBarTitle>
                {result.skipped.length > 0
                  ? `${formatNumber(result.skipped.length)} rows or controls were skipped. Review them below.`
                  : 'No rows or controls were skipped.'}{' '}
                The framework text is indexed in the background.
              </MessageBarBody>
            </MessageBar>
            {result.skipped.length > 0 && (
              <div className={styles.skipped}>
                <Table aria-label="Skipped controls" size="small">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Control / row</TableHeaderCell>
                      <TableHeaderCell>Reason</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.skipped.map((s, i) => (
                      <TableRow key={`${s.controlId}-${i}`}>
                        <TableCell>{s.controlId || '—'}</TableCell>
                        <TableCell>{s.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/** Imports a new version of a framework from a file or an official URL. */
export function ImportVersionDialog({
  framework,
  onClose,
}: {
  framework: ComplianceFramework;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const importVersion = useImportFrameworkVersion();
  const restricted = framework.licenceType === 'restricted';
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportFrameworkVersionResult | null>(null);
  const [form, setForm] = useState<FormState>(() => ({
    version: '',
    format: framework.family === 'nist' ? 'oscal-catalog' : 'controls-csv',
    mode: 'upload',
    sourceUrl: '',
    publicationDate: '',
    effectiveDate: '',
    lifecycleStatus: 'current',
    officialSourceUrl: '',
    licenceConfirmed: false,
    defaultRequirementLevel: 'mandatory',
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(importVersion.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);
  const formatMeta = IMPORT_FORMAT_META[form.format];
  const mode: ContentMode = restricted ? 'upload' : form.mode;

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (!form.version.trim()) errors.version = 'Enter the version, e.g. 2.0 or Rev. 5.';
    if (mode === 'upload') {
      if (!file) errors.file = 'Select the file to import.';
      else if (!formatMeta.accept.split(',').includes(fileExtension(file.name)))
        errors.file = `“${file.name}” does not match the selected format (expected ${formatMeta.accept}).`;
      else if (file.size === 0) errors.file = `“${file.name}” is empty.`;
    } else if (!isHttpsUrl(form.sourceUrl.trim())) {
      errors.sourceUrl = 'Enter the official https URL of the content.';
    }
    if (form.publicationDate && !isIsoDate(form.publicationDate))
      errors.publicationDate = 'Enter a valid date.';
    if (form.effectiveDate && !isIsoDate(form.effectiveDate))
      errors.effectiveDate = 'Enter a valid date.';
    if (form.officialSourceUrl.trim() && !isHttpsUrl(form.officialSourceUrl.trim()))
      errors.officialSourceUrl = 'Enter a valid https URL or leave empty.';
    if (restricted && !form.licenceConfirmed)
      errors.licenceConfirmed =
        'Confirm that your organisation is licensed to use this content before importing it.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const fields: ImportVersionFields = {
      version: form.version.trim(),
      format: form.format,
      publicationDate: form.publicationDate || undefined,
      effectiveDate: form.effectiveDate || undefined,
      lifecycleStatus: form.lifecycleStatus,
      officialSourceUrl: form.officialSourceUrl.trim() || undefined,
      licenceConfirmed: restricted ? form.licenceConfirmed : false,
      defaultRequirementLevel: form.defaultRequirementLevel,
    };
    const content: ImportVersionContent =
      mode === 'upload' && file ? { file } : { sourceUrl: form.sourceUrl.trim() };
    importVersion.mutate(
      { frameworkId: framework.id, fields, content },
      {
        onSuccess: (r) => {
          notify('success', 'Framework version imported', `${framework.name} ${r.version.version}`);
          setResult(r);
        },
      },
    );
  };

  if (result) return <ImportResultDialog framework={framework} result={result} onClose={onClose} />;

  return (
    <FormDialog
      open
      title={`Import version: ${framework.name}`}
      submitLabel="Import"
      pending={importVersion.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      {restricted && (
        <MessageBar intent="warning" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Licensed content</MessageBarTitle>
            {framework.name} is restricted content. Content of frameworks such as CIS Benchmarks and
            ISO standards must come from documents your organisation has licensed; Atlas365 does not
            download it for you.
          </MessageBarBody>
        </MessageBar>
      )}
      <div className={styles.row}>
        <Field label="Version" required {...fm('version')}>
          <Input
            value={form.version}
            maxLength={60}
            placeholder="e.g. Rev. 5"
            onChange={(_, d) => set('version', d.value)}
          />
        </Field>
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
      </div>
      <Field label="Format" required hint={formatMeta.help} {...fm('format')}>
        <Dropdown
          value={formatMeta.label}
          selectedOptions={[form.format]}
          onOptionSelect={(_, d) => d.optionValue && set('format', d.optionValue as ImportFormat)}
        >
          {(Object.keys(IMPORT_FORMAT_META) as ImportFormat[]).map((f) => (
            <Option key={f} value={f}>
              {IMPORT_FORMAT_META[f].label}
            </Option>
          ))}
        </Dropdown>
      </Field>
      {(form.format === 'controls-csv' || form.format === 'controls-json') && (
        <Caption1 block className={styles.muted}>
          {form.format === 'controls-csv' ? 'Columns' : 'Properties per control'}:{' '}
          <span className={styles.columns}>{CONTROL_COLUMNS.join(', ')}</span>. Values of
          requirement_level: {Object.keys(REQUIREMENT_LEVEL_META).join(', ')}.
        </Caption1>
      )}
      {!restricted && (
        <Field label="Content" required>
          <RadioGroup
            layout="horizontal"
            value={form.mode}
            onChange={(_, d) => set('mode', d.value as ContentMode)}
          >
            <Radio value="upload" label="Upload a file" />
            <Radio value="url" label="Download from an official URL" />
          </RadioGroup>
        </Field>
      )}
      {mode === 'upload' ? (
        <Field label="File" required hint={`Accepted: ${formatMeta.accept}`} {...fm('file')}>
          {(fieldProps) => (
            <input
              {...fieldProps}
              type="file"
              accept={formatMeta.accept}
              className={styles.file}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          )}
        </Field>
      ) : (
        <Field
          label="Source URL"
          required
          hint="Official https download location of the publisher, e.g. the OSCAL catalog JSON."
          {...fm('sourceUrl')}
        >
          <Input
            type="url"
            value={form.sourceUrl}
            maxLength={1000}
            onChange={(_, d) => set('sourceUrl', d.value)}
          />
        </Field>
      )}
      <div className={styles.row}>
        <Field label="Publication date" hint="Optional" {...fm('publicationDate')}>
          <Input
            type="date"
            value={form.publicationDate}
            onChange={(_, d) => set('publicationDate', d.value)}
          />
        </Field>
        <Field label="Effective date" hint="Optional" {...fm('effectiveDate')}>
          <Input
            type="date"
            value={form.effectiveDate}
            onChange={(_, d) => set('effectiveDate', d.value)}
          />
        </Field>
      </div>
      <div className={styles.row}>
        <Field
          label="Default requirement level"
          hint="Used for controls whose level is not stated in the content."
          {...fm('defaultRequirementLevel')}
        >
          <Dropdown
            value={REQUIREMENT_LEVEL_META[form.defaultRequirementLevel].label}
            selectedOptions={[form.defaultRequirementLevel]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('defaultRequirementLevel', d.optionValue as RequirementLevel)
            }
          >
            {(Object.keys(REQUIREMENT_LEVEL_META) as RequirementLevel[]).map((l) => (
              <Option key={l} value={l}>
                {REQUIREMENT_LEVEL_META[l].label}
              </Option>
            ))}
          </Dropdown>
        </Field>
        <Field
          label="Official source URL of this version"
          hint="Optional https link shown with citations."
          {...fm('officialSourceUrl')}
        >
          <Input
            type="url"
            value={form.officialSourceUrl}
            maxLength={1000}
            onChange={(_, d) => set('officialSourceUrl', d.value)}
          />
        </Field>
      </div>
      {restricted && (
        <Field required {...fm('licenceConfirmed')}>
          <Checkbox
            checked={form.licenceConfirmed}
            onChange={(_, d) => set('licenceConfirmed', d.checked === true)}
            label="My organisation is licensed to use this content"
          />
        </Field>
      )}
    </FormDialog>
  );
}
