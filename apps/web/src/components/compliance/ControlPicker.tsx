import { useState } from 'react';
import { Combobox, Option, Spinner } from '@fluentui/react-components';
import type { ComplianceControl } from '@atlas365/shared-types';
import { useControls } from '../../hooks/useCompliance';
import { useDebouncedValue } from '../../lib/useDebouncedValue';

/** The parts of a control needed to show and submit a selection. */
export type ControlRef = Pick<
  ComplianceControl,
  'id' | 'controlId' | 'title' | 'frameworkName' | 'version'
>;

export function controlLabel(c: ControlRef): string {
  return `${c.controlId} ${c.title} (${c.frameworkName} ${c.version})`;
}

const RESULT_LIMIT = 20;

interface Props {
  value: ControlRef | null;
  onChange: (control: ControlRef | null) => void;
  placeholder?: string;
  /** Control that cannot be selected (e.g. the other side of a mapping). */
  excludeId?: string;
}

/** Searchable control selector backed by the controls endpoint. */
export function ControlPicker({ value, onChange, placeholder, excludeId }: Props) {
  const [text, setText] = useState(value ? controlLabel(value) : '');
  const [open, setOpen] = useState(false);
  const search = useDebouncedValue(text.trim(), 300);
  // While the input shows the selected control's label, list controls without a search filter.
  const effectiveSearch = value && search === controlLabel(value).trim() ? '' : search;
  const controls = useControls(
    { limit: RESULT_LIMIT, offset: 0, search: effectiveSearch || undefined },
    open,
  );
  const items = (controls.data?.items ?? []).filter((c) => c.id !== excludeId);

  return (
    <Combobox
      freeform
      value={text}
      placeholder={placeholder ?? 'Search by control ID or title'}
      selectedOptions={value ? [value.id] : []}
      open={open}
      onOpenChange={(_, d) => setOpen(d.open)}
      onChange={(e) => {
        setText(e.target.value);
        setOpen(true);
        if (value) onChange(null);
      }}
      onOptionSelect={(_, d) => {
        const selected = items.find((c) => c.id === d.optionValue);
        if (!selected) return;
        onChange(selected);
        setText(controlLabel(selected));
      }}
    >
      {controls.isFetching && items.length === 0 ? (
        <Option disabled value="__loading" text="Searching">
          <Spinner size="tiny" label="Searching…" />
        </Option>
      ) : items.length === 0 ? (
        <Option disabled value="__none" text="No controls found">
          No controls found
        </Option>
      ) : (
        items.map((c) => (
          <Option key={c.id} value={c.id} text={controlLabel(c)}>
            {controlLabel(c)}
          </Option>
        ))
      )}
    </Combobox>
  );
}
