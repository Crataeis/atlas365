import type { ReactNode } from 'react';
import {
  Badge,
  Button,
  Caption1,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Subtitle2,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DeleteRegular, EditRegular, PlugConnectedRegular } from '@fluentui/react-icons';
import type { McpConnectionStatus, McpServer, McpToolCapability } from '@atlas365/shared-types';
import { useSetMcpToolAllowed } from '../../hooks/useAdmin';
import { formatDateTime } from '../../lib/format';
import { useNotify } from '../common/notify';
import { MCP_AUTH_LABELS, ROLE_LABELS, TRANSPORT_LABELS } from './McpServerDialog';

const useStyles = makeStyles({
  root: {
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusLarge,
    boxShadow: tokens.shadow4,
    padding: tokens.spacingHorizontalL,
    marginBottom: tokens.spacingVerticalL,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
  },
  titleBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXS,
    flexGrow: 1,
    minWidth: '200px',
  },
  titleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    flexWrap: 'wrap',
  },
  actions: { display: 'flex', gap: tokens.spacingHorizontalS, flexWrap: 'wrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  term: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL}`,
    margin: 0,
  },
  fact: { display: 'flex', flexDirection: 'column', margin: 0 },
  factValue: { margin: 0, wordBreak: 'break-word', fontSize: tokens.fontSizeBase200 },
  error: {
    color: tokens.colorPaletteRedForeground1,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  tableWrap: { overflowX: 'auto' },
});

const STATUS_META: Record<
  McpConnectionStatus,
  { label: string; color: 'success' | 'danger' | 'subtle' }
> = {
  connected: { label: 'Connected', color: 'success' },
  error: { label: 'Error', color: 'danger' },
  unknown: { label: 'Not tested', color: 'subtle' },
};

const CAPABILITY_LABELS: Record<McpToolCapability, string> = {
  search: 'Search',
  fetch: 'Fetch',
  'code-search': 'Code search',
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <div className={styles.fact}>
      <dt className={styles.term}>{label}</dt>
      <dd className={styles.factValue}>{children}</dd>
    </div>
  );
}

interface Props {
  server: McpServer;
  testing: boolean;
  onTest: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One MCP server with its connection details and discovered tools allowlist. */
export function McpServerCard({ server, testing, onTest, onEdit, onDelete }: Props) {
  const styles = useStyles();
  const notify = useNotify();
  const setAllowed = useSetMcpToolAllowed();
  const status = STATUS_META[server.status];

  const toggleTool = (toolId: string, allowed: boolean) =>
    setAllowed.mutate(
      { serverId: server.id, toolId, allowed },
      { onError: (error) => notify('error', 'The tool could not be updated', error.message) },
    );

  return (
    <section className={styles.root} aria-label={`MCP server ${server.name}`}>
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <div className={styles.titleRow}>
            <Subtitle2 as="h2">{server.name}</Subtitle2>
            <Badge appearance="tint" color={status.color}>
              {status.label}
            </Badge>
            <Badge appearance="outline" color={server.enabled ? 'success' : 'subtle'}>
              {server.enabled ? 'Enabled' : 'Disabled'}
            </Badge>
            {server.role === 'microsoft-learn' && (
              <Badge appearance="outline" color="brand">
                Microsoft Learn
              </Badge>
            )}
          </div>
          {server.description && <Text size={200}>{server.description}</Text>}
        </div>
        <div className={styles.actions}>
          <Button icon={<PlugConnectedRegular />} disabled={testing} onClick={onTest}>
            {testing ? 'Testing…' : 'Test connection'}
          </Button>
          <Button icon={<EditRegular />} onClick={onEdit}>
            Edit
          </Button>
          <Button icon={<DeleteRegular />} onClick={onDelete} aria-label={`Delete ${server.name}`}>
            Delete
          </Button>
        </div>
      </div>

      <dl className={styles.facts}>
        <Fact label="Endpoint">{server.endpoint}</Fact>
        <Fact label="Transport">{TRANSPORT_LABELS[server.transport]}</Fact>
        <Fact label="Authentication">
          {MCP_AUTH_LABELS[server.authType]}
          {server.authType === 'header' && server.authHeaderName
            ? ` (${server.authHeaderName})`
            : ''}
          {server.authType !== 'none' &&
            ` · secret ${server.secretConfigured ? 'configured' : 'not configured'}`}
        </Fact>
        <Fact label="Role">{ROLE_LABELS[server.role]}</Fact>
        <Fact label="Server">
          {server.serverName
            ? `${server.serverName}${server.serverVersion ? ` ${server.serverVersion}` : ''}`
            : '—'}
        </Fact>
        <Fact label="Last successful connection">{formatDateTime(server.lastConnectedAt)}</Fact>
        <Fact label="Last checked">{formatDateTime(server.lastCheckedAt)}</Fact>
        <Fact label="Limits">
          {server.timeoutMs.toLocaleString()} ms ·{' '}
          {Math.round(server.maxResponseBytes / 1024).toLocaleString()} KB
        </Fact>
      </dl>
      {server.lastError && (
        <div>
          <Caption1 className={styles.muted}>Last error</Caption1>
          <Text as="p" size={200} className={styles.error} style={{ margin: 0 }}>
            {server.lastError}
          </Text>
        </div>
      )}

      <div>
        <Text weight="semibold">Discovered tools ({server.tools.length})</Text>
        {server.tools.length === 0 ? (
          <Caption1 block className={styles.muted}>
            No tools discovered yet. Run “Test connection” to discover the tools of this server.
          </Caption1>
        ) : (
          <div className={styles.tableWrap}>
            <Table size="small" aria-label={`Tools of ${server.name}`}>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Tool</TableHeaderCell>
                  <TableHeaderCell>Capability</TableHeaderCell>
                  <TableHeaderCell>Read-only</TableHeaderCell>
                  <TableHeaderCell>Last seen</TableHeaderCell>
                  <TableHeaderCell>Allowed</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {server.tools.map((tool) => (
                  <TableRow key={tool.id}>
                    <TableCell>
                      <TableCellLayout description={tool.description ?? undefined}>
                        {tool.title ? `${tool.title} (${tool.name})` : tool.name}
                      </TableCellLayout>
                    </TableCell>
                    <TableCell>
                      {tool.capability ? (
                        <Badge appearance="tint" color="informative">
                          {CAPABILITY_LABELS[tool.capability]}
                        </Badge>
                      ) : (
                        <span className={styles.muted}>Not recognised</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {tool.readOnlyHint === null
                        ? 'Not declared'
                        : tool.readOnlyHint
                          ? 'Yes'
                          : 'No'}
                    </TableCell>
                    <TableCell>{formatDateTime(tool.lastSeenAt)}</TableCell>
                    <TableCell>
                      <Switch
                        checked={tool.allowed}
                        aria-label={`Allow ${tool.name}`}
                        disabled={setAllowed.isPending && setAllowed.variables?.toolId === tool.id}
                        onChange={(_, d) => toggleTool(tool.id, d.checked)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </section>
  );
}
