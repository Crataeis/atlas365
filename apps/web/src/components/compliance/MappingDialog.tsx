import { useState } from 'react';
import {
  Caption1,
  Dropdown,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Option,
  Radio,
  RadioGroup,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { ControlMapping, CreateControlMappingInput } from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useCreateMapping } from '../../hooks/useCompliance';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage } from '../settings/formUtils';
import { ControlPicker, type ControlRef } from './ControlPicker';
import { MAPPING_ORIGIN_LABELS, RELATIONSHIP_LABELS } from './complianceMeta';

const useStyles = makeStyles({
  muted: { color: tokens.colorNeutralForeground3 },
});

const FIELDS = [
  'fromControlId',
  'toControlId',
  'relationship',
  'origin',
  'rationale',
  'sourceReference',
] as const;

type Relationship = ControlMapping['relationship'];
type ManualOrigin = CreateControlMappingInput['origin'];

interface FormState {
  from: ControlRef | null;
  to: ControlRef | null;
  relationship: Relationship;
  origin: ManualOrigin;
  rationale: string;
  sourceReference: string;
}

/** Creates an official (publisher) or organisation mapping between two controls. */
export function MappingDialog({
  initialFrom,
  onClose,
}: {
  initialFrom?: ControlRef | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const create = useCreateMapping();
  const [form, setForm] = useState<FormState>(() => ({
    from: initialFrom ?? null,
    to: null,
    relationship: 'equivalent',
    origin: 'organisation',
    rationale: '',
    sourceReference: '',
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(create.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (!form.from) errors.fromControlId = 'Select the source control.';
    if (!form.to) errors.toControlId = 'Select the target control.';
    else if (form.from && form.from.id === form.to.id)
      errors.toControlId = 'A control cannot map to itself.';
    if (form.origin === 'official' && !form.sourceReference.trim())
      errors.sourceReference =
        'Official mappings require a reference to the publisher’s mapping document.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0 || !form.from || !form.to) return;
    const input: CreateControlMappingInput = {
      fromControlId: form.from.id,
      toControlId: form.to.id,
      relationship: form.relationship,
      origin: form.origin,
      rationale: form.rationale.trim() || null,
      sourceReference: form.sourceReference.trim() || null,
    };
    create.mutate(input, {
      onSuccess: () => {
        notify('success', 'Mapping added', `${form.from?.controlId} → ${form.to?.controlId}`);
        onClose();
      },
    });
  };

  return (
    <FormDialog
      open
      title="Add control mapping"
      submitLabel="Add mapping"
      pending={create.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="From control" required {...fm('fromControlId')}>
        <ControlPicker value={form.from} excludeId={form.to?.id} onChange={(c) => set('from', c)} />
      </Field>
      <Field label="Relationship" required {...fm('relationship')}>
        <Dropdown
          value={RELATIONSHIP_LABELS[form.relationship]}
          selectedOptions={[form.relationship]}
          onOptionSelect={(_, d) =>
            d.optionValue && set('relationship', d.optionValue as Relationship)
          }
        >
          {(Object.keys(RELATIONSHIP_LABELS) as Relationship[]).map((r) => (
            <Option key={r} value={r}>
              {RELATIONSHIP_LABELS[r]}
            </Option>
          ))}
        </Dropdown>
      </Field>
      <Field label="To control" required {...fm('toControlId')}>
        <ControlPicker value={form.to} excludeId={form.from?.id} onChange={(c) => set('to', c)} />
      </Field>
      <Field label="Origin" required {...fm('origin')}>
        <RadioGroup value={form.origin} onChange={(_, d) => set('origin', d.value as ManualOrigin)}>
          <Radio
            value="official"
            label={`${MAPPING_ORIGIN_LABELS.official}: published by the framework publisher`}
          />
          <Radio
            value="organisation"
            label={`${MAPPING_ORIGIN_LABELS.organisation}: your organisation's own interpretation`}
          />
        </RadioGroup>
      </Field>
      {form.origin === 'official' && (
        <MessageBar intent="info" layout="multiline">
          <MessageBarBody>
            Only record a mapping as official when the publisher has published it, and reference
            that publication below.
          </MessageBarBody>
        </MessageBar>
      )}
      <Field
        label="Source reference"
        required={form.origin === 'official'}
        hint="The publisher's mapping document, e.g. a URL or document title and table."
        {...fm('sourceReference')}
      >
        <Input
          value={form.sourceReference}
          maxLength={1000}
          onChange={(_, d) => set('sourceReference', d.value)}
        />
      </Field>
      <Field label="Rationale" hint="Optional explanation of the mapping." {...fm('rationale')}>
        <Textarea
          value={form.rationale}
          maxLength={2000}
          resize="vertical"
          onChange={(_, d) => set('rationale', d.value)}
        />
      </Field>
      <Caption1 className={styles.muted}>
        AI-suggested mappings cannot be added here. They are always labelled as AI suggestions, need
        review and are never treated as official.
      </Caption1>
    </FormDialog>
  );
}
