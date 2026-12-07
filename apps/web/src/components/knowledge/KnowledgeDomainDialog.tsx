import { useState } from 'react';
import { Field, Input, Switch, Textarea, makeStyles, tokens } from '@fluentui/react-components';
import type {
  CreateKnowledgeDomainInput,
  KnowledgeDomain,
  UpdateKnowledgeDomainInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveKnowledgeDomain } from '../../hooks/useKnowledge';
import { TagInput } from '../common/TagInput';
import { useNotify } from '../common/notify';
import { FormDialog } from '../settings/FormDialog';
import { fieldMessage } from '../settings/formUtils';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
});

const FIELDS = ['key', 'name', 'description', 'keywords', 'enabled'] as const;
const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;

interface FormState {
  key: string;
  name: string;
  description: string;
  keywords: string[];
  enabled: boolean;
}

export function KnowledgeDomainDialog({
  domain,
  onClose,
}: {
  domain: KnowledgeDomain | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveKnowledgeDomain();
  const [form, setForm] = useState<FormState>(() => ({
    key: domain?.key ?? '',
    name: domain?.name ?? '',
    description: domain?.description ?? '',
    keywords: domain?.keywords ?? [],
    enabled: domain?.enabled ?? true,
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    if (!domain && !KEY_PATTERN.test(form.key))
      errors.key =
        'Use 2 – 63 lower-case letters, digits and hyphens, starting with a letter or digit.';
    if (!form.name.trim()) errors.name = 'Enter a name.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const common: UpdateKnowledgeDomainInput = {
      name: form.name.trim(),
      description: form.description.trim(),
      keywords: form.keywords,
      enabled: form.enabled,
    };
    const args = domain
      ? { id: domain.id, input: common }
      : { id: null, input: { ...common, key: form.key } as CreateKnowledgeDomainInput };
    save.mutate(args, {
      onSuccess: (saved) => {
        notify(
          'success',
          domain ? 'Knowledge domain updated' : 'Knowledge domain added',
          saved.name,
        );
        onClose();
      },
    });
  };

  return (
    <FormDialog
      open
      title={domain ? `Edit knowledge domain: ${domain.name}` : 'Add knowledge domain'}
      submitLabel={domain ? 'Save' : 'Add domain'}
      pending={save.isPending}
      errors={otherMessages}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className={styles.row}>
        <Field
          label="Key"
          required
          hint={domain ? 'The key cannot be changed.' : 'For example exchange-online.'}
          {...fm('key')}
        >
          <Input
            value={form.key}
            disabled={!!domain}
            maxLength={63}
            onChange={(_, d) => set('key', d.value.toLowerCase())}
          />
        </Field>
        <Field label="Name" required {...fm('name')}>
          <Input value={form.name} maxLength={120} onChange={(_, d) => set('name', d.value)} />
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
        label="Keywords"
        hint="Terms that indicate a question is about this product area (2 – 80 characters, up to 100). Press Enter or comma to add."
        {...fm('keywords')}
      >
        <TagInput
          label="Keywords"
          values={form.keywords}
          maxLength={80}
          maxItems={100}
          placeholder="e.g. mailbox"
          validate={(v) => (v.length < 2 ? 'Keywords need at least 2 characters.' : null)}
          onError={(message) =>
            setClientErrors(({ keywords: _k, ...rest }) =>
              message ? { ...rest, keywords: message } : rest,
            )
          }
          onChange={(keywords) => set('keywords', keywords)}
        />
      </Field>
      <Switch
        checked={form.enabled}
        onChange={(_, d) => set('enabled', d.checked)}
        label="Enabled (used to classify questions)"
      />
    </FormDialog>
  );
}
