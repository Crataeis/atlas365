import { useState, type KeyboardEvent } from 'react';
import { Button, Input, Tag, TagGroup, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalS },
  entry: { display: 'flex', gap: tokens.spacingHorizontalS, '& > :first-child': { flexGrow: 1 } },
  tags: { flexWrap: 'wrap', rowGap: tokens.spacingVerticalXS },
});

interface Props {
  values: readonly string[];
  onChange: (values: string[]) => void;
  /** Accessible name of the list, e.g. "Keywords". */
  label: string;
  placeholder?: string;
  maxLength?: number;
  maxItems?: number;
  /** Returns an error for an invalid entry; the entry is then not added. */
  validate?: (value: string) => string | null;
  onError?: (message: string | null) => void;
  disabled?: boolean;
}

/**
 * Editor for a list of short strings (keywords, domains). Entries are added with Enter, a comma
 * or the Add button, and removed with the dismiss button of their tag.
 */
export function TagInput({
  values,
  onChange,
  label,
  placeholder,
  maxLength,
  maxItems,
  validate,
  onError,
  disabled,
}: Props) {
  const styles = useStyles();
  const [draft, setDraft] = useState('');

  const add = () => {
    const entries = draft
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    const next = [...values];
    for (const entry of entries) {
      const error = validate?.(entry) ?? null;
      if (error) {
        onError?.(error);
        return;
      }
      if (!next.some((v) => v.toLowerCase() === entry.toLowerCase())) next.push(entry);
    }
    if (maxItems !== undefined && next.length > maxItems) {
      onError?.(`At most ${maxItems} entries are allowed.`);
      return;
    }
    onError?.(null);
    onChange(next);
    setDraft('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      add();
    } else if (event.key === 'Backspace' && draft === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.entry}>
        <Input
          value={draft}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(_, d) => setDraft(d.value)}
          onKeyDown={onKeyDown}
        />
        <Button icon={<AddRegular />} disabled={disabled || !draft.trim()} onClick={add}>
          Add
        </Button>
      </div>
      {values.length > 0 && (
        <TagGroup
          aria-label={label}
          className={styles.tags}
          onDismiss={(_, data) => onChange(values.filter((v) => v !== data.value))}
        >
          {values.map((value) => (
            <Tag
              key={value}
              value={value}
              size="small"
              shape="circular"
              dismissible={!disabled}
              dismissIcon={{ 'aria-label': `Remove ${value}` }}
            >
              {value}
            </Tag>
          ))}
        </TagGroup>
      )}
    </div>
  );
}
