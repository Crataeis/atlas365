import { useState } from 'react';
import {
  Caption1,
  Checkbox,
  Dropdown,
  Field,
  Input,
  Option,
  Switch,
  Text,
  Textarea,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type {
  CreateMcpServerInput,
  McpAuthType,
  McpServer,
  McpServerRole,
  McpTransport,
  UpdateMcpServerInput,
} from '@atlas365/shared-types';
import { splitFieldErrors } from '../../api/errors';
import { useSaveMcpServer } from '../../hooks/useAdmin';
import { useNotify } from '../common/notify';
import { FormDialog } from './FormDialog';
import { fieldMessage, isHttpUrl, parseOptionalNumber } from './formUtils';

const useStyles = makeStyles({
  row: {
    display: 'flex',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
    '& > *': { flex: '1 1 200px' },
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingHorizontalM,
  },
  groupTitle: { fontWeight: tokens.fontWeightSemibold },
  muted: { color: tokens.colorNeutralForeground3 },
});

export const TRANSPORT_LABELS: Record<McpTransport, string> = {
  'streamable-http': 'Streamable HTTP',
  sse: 'Server-Sent Events (legacy)',
};
export const MCP_AUTH_LABELS: Record<McpAuthType, string> = {
  none: 'None',
  bearer: 'Bearer token',
  header: 'Custom header',
};
export const ROLE_LABELS: Record<McpServerRole, string> = {
  'microsoft-learn': 'Microsoft Learn (primary documentation source)',
  generic: 'Generic',
};

const FIELDS = [
  'name',
  'description',
  'endpoint',
  'transport',
  'authType',
  'authHeaderName',
  'secret',
  'role',
  'timeoutMs',
  'maxResponseBytes',
] as const;

interface FormState {
  name: string;
  description: string;
  endpoint: string;
  transport: McpTransport;
  authType: McpAuthType;
  authHeaderName: string;
  secret: string;
  clearSecret: boolean;
  role: McpServerRole;
  enabled: boolean;
  timeoutMs: string;
  maxResponseKb: string;
}

export function McpServerDialog({
  server,
  onClose,
}: {
  server: McpServer | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const notify = useNotify();
  const save = useSaveMcpServer();
  const [form, setForm] = useState<FormState>(() => ({
    name: server?.name ?? '',
    description: server?.description ?? '',
    endpoint: server?.endpoint ?? '',
    transport: server?.transport ?? 'streamable-http',
    authType: server?.authType ?? 'none',
    authHeaderName: server?.authHeaderName ?? '',
    secret: '',
    clearSecret: false,
    role: server?.role ?? 'generic',
    enabled: server?.enabled ?? false,
    timeoutMs: String(server?.timeoutMs ?? 20_000),
    maxResponseKb: String(Math.round((server?.maxResponseBytes ?? 2 * 1024 * 1024) / 1024)),
  }));
  const [clientErrors, setClientErrors] = useState<Partial<Record<string, string>>>({});
  const { fieldErrors, otherMessages } = splitFieldErrors(save.error, FIELDS);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const fm = (field: string) => fieldMessage(clientErrors, fieldErrors, field);

  const submit = () => {
    const errors: Partial<Record<string, string>> = {};
    const timeoutMs = parseOptionalNumber(form.timeoutMs, { integer: true });
    const maxKb = parseOptionalNumber(form.maxResponseKb, { integer: true });
    if (!form.name.trim()) errors.name = 'Enter a name.';
    if (!isHttpUrl(form.endpoint.trim())) errors.endpoint = 'Enter a valid http(s) URL.';
    if (form.authType === 'header' && !/^[A-Za-z0-9-]{1,64}$/.test(form.authHeaderName.trim())) {
      errors.authHeaderName = 'Enter a valid header name, e.g. X-Api-Key.';
    }
    if (form.authType !== 'none' && !server?.secretConfigured && !form.secret)
      errors.secret = 'Enter the secret.';
    if (!timeoutMs || timeoutMs < 1000 || timeoutMs > 120_000)
      errors.timeoutMs = 'Enter a value between 1000 and 120000 ms.';
    if (!maxKb || maxKb < 16 || maxKb > 10 * 1024)
      errors.maxResponseBytes = 'Enter a value between 16 and 10240 KB.';
    setClientErrors(errors);
    if (Object.keys(errors).length > 0 || !timeoutMs || !maxKb) return;

    const base = {
      name: form.name.trim(),
      description: form.description.trim(),
      endpoint: form.endpoint.trim(),
      transport: form.transport,
      authType: form.authType,
      enabled: form.enabled,
      timeoutMs,
      maxResponseBytes: maxKb * 1024,
    };
    const onSuccess = (saved: McpServer) => {
      notify('success', server ? 'MCP server updated' : 'MCP server added', saved.name);
      onClose();
    };
    if (server) {
      const input: UpdateMcpServerInput = {
        ...base,
        authHeaderName: form.authType === 'header' ? form.authHeaderName.trim() : null,
      };
      if (form.secret) input.secret = form.secret;
      else if (form.clearSecret || (form.authType === 'none' && server.secretConfigured))
        input.secret = null;
      save.mutate({ id: server.id, input }, { onSuccess });
    } else {
      const input: CreateMcpServerInput = {
        ...base,
        role: form.role,
        ...(form.authType === 'header' ? { authHeaderName: form.authHeaderName.trim() } : {}),
        ...(form.authType !== 'none' && form.secret ? { secret: form.secret } : {}),
      };
      save.mutate({ id: null, input }, { onSuccess });
    }
  };

  return (
    <FormDialog
      open
      title={server ? `Edit MCP server: ${server.name}` : 'Add MCP server'}
      submitLabel={server ? 'Save' : 'Add server'}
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
          label="Role"
          hint={server ? 'The role cannot be changed.' : undefined}
          {...fm('role')}
        >
          <Dropdown
            value={ROLE_LABELS[form.role]}
            selectedOptions={[form.role]}
            disabled={!!server}
            onOptionSelect={(_, d) => d.optionValue && set('role', d.optionValue as McpServerRole)}
          >
            {(Object.keys(ROLE_LABELS) as McpServerRole[]).map((r) => (
              <Option key={r} value={r}>
                {ROLE_LABELS[r]}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>
      <Field label="Description" {...fm('description')}>
        <Textarea
          value={form.description}
          maxLength={500}
          resize="vertical"
          onChange={(_, d) => set('description', d.value)}
        />
      </Field>
      <div className={styles.row}>
        <Field
          label="Endpoint"
          required
          hint="e.g. https://learn.microsoft.com/api/mcp"
          {...fm('endpoint')}
        >
          <Input type="url" value={form.endpoint} onChange={(_, d) => set('endpoint', d.value)} />
        </Field>
        <Field label="Transport" {...fm('transport')}>
          <Dropdown
            value={TRANSPORT_LABELS[form.transport]}
            selectedOptions={[form.transport]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('transport', d.optionValue as McpTransport)
            }
          >
            {(Object.keys(TRANSPORT_LABELS) as McpTransport[]).map((t) => (
              <Option key={t} value={t}>
                {TRANSPORT_LABELS[t]}
              </Option>
            ))}
          </Dropdown>
        </Field>
      </div>

      <div className={styles.group}>
        <Text className={styles.groupTitle}>Authentication</Text>
        <Field label="Authentication type" {...fm('authType')}>
          <Dropdown
            value={MCP_AUTH_LABELS[form.authType]}
            selectedOptions={[form.authType]}
            onOptionSelect={(_, d) =>
              d.optionValue && set('authType', d.optionValue as McpAuthType)
            }
          >
            {(Object.keys(MCP_AUTH_LABELS) as McpAuthType[]).map((t) => (
              <Option key={t} value={t}>
                {MCP_AUTH_LABELS[t]}
              </Option>
            ))}
          </Dropdown>
        </Field>
        {form.authType === 'header' && (
          <Field label="Header name" required {...fm('authHeaderName')}>
            <Input
              value={form.authHeaderName}
              placeholder="X-Api-Key"
              onChange={(_, d) => set('authHeaderName', d.value)}
            />
          </Field>
        )}
        {server && (
          <Caption1 className={styles.muted}>
            Current secret:{' '}
            <strong>{server.secretConfigured ? 'Configured' : 'Not configured'}</strong>. Secrets
            are write-only and are never shown.
          </Caption1>
        )}
        {form.authType !== 'none' && (
          <Field
            label={
              server?.secretConfigured
                ? 'New secret'
                : form.authType === 'bearer'
                  ? 'Bearer token'
                  : 'Header value'
            }
            required={!server?.secretConfigured}
            hint={server?.secretConfigured ? 'Leave empty to keep the current secret.' : undefined}
            {...fm('secret')}
          >
            <Input
              type="password"
              autoComplete="new-password"
              value={form.secret}
              maxLength={4000}
              onChange={(_, d) => set('secret', d.value)}
            />
          </Field>
        )}
        {server?.secretConfigured && form.authType !== 'none' && (
          <Checkbox
            checked={form.clearSecret}
            disabled={!!form.secret}
            onChange={(_, d) => set('clearSecret', !!d.checked)}
            label="Remove the stored secret"
          />
        )}
      </div>

      <div className={styles.row}>
        <Field label="Timeout (ms)" required {...fm('timeoutMs')}>
          <Input
            inputMode="numeric"
            value={form.timeoutMs}
            onChange={(_, d) => set('timeoutMs', d.value)}
          />
        </Field>
        <Field label="Maximum response size (KB)" required {...fm('maxResponseBytes')}>
          <Input
            inputMode="numeric"
            value={form.maxResponseKb}
            onChange={(_, d) => set('maxResponseKb', d.value)}
          />
        </Field>
      </div>
      <Switch
        checked={form.enabled}
        onChange={(_, d) => set('enabled', d.checked)}
        label="Enabled"
      />
      <Caption1 className={styles.muted}>
        Only tools you allow after a successful connection test are used by the assistant.
      </Caption1>
    </FormDialog>
  );
}
