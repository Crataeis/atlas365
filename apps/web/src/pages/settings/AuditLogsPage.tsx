import { useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import type { AuditLog } from '@atlas365/shared-types';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { useAuditLogs } from '../../hooks/useAdmin';
import { formatDateTime } from '../../lib/format';

const PAGE_SIZE = 50;

const useStyles = makeStyles({
  filters: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    marginBottom: tokens.spacingVerticalM,
  },
  pager: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
    marginTop: tokens.spacingVerticalM,
  },
  mono: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    wordBreak: 'break-all',
  },
  json: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    backgroundColor: tokens.colorNeutralBackground3,
    padding: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    maxHeight: '50vh',
    overflowY: 'auto',
    margin: 0,
  },
});

const OUTCOME_COLOR: Record<AuditLog['outcome'], 'success' | 'danger' | 'warning'> = {
  success: 'success',
  failure: 'danger',
  denied: 'warning',
};

export function AuditLogsPage() {
  const styles = useStyles();
  const [offset, setOffset] = useState(0);
  const [actionInput, setActionInput] = useState('');
  const [action, setAction] = useState('');
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const logs = useAuditLogs(PAGE_SIZE, offset, action);
  const total = logs.data?.total ?? 0;

  return (
    <Page>
      <PageHeader
        title="Audit logs"
        description="Administrative and security-relevant actions performed in Atlas365."
      />
      <Section>
        <form
          className={styles.filters}
          onSubmit={(e) => {
            e.preventDefault();
            setOffset(0);
            setAction(actionInput.trim());
          }}
        >
          <Field label="Action">
            <Input
              value={actionInput}
              placeholder="e.g. ai-provider.update"
              contentBefore={<SearchRegular />}
              maxLength={100}
              onChange={(_, d) => setActionInput(d.value)}
            />
          </Field>
          <Button type="submit">Apply filter</Button>
          {action && (
            <Button
              appearance="subtle"
              onClick={() => {
                setActionInput('');
                setAction('');
                setOffset(0);
              }}
            >
              Clear
            </Button>
          )}
        </form>
        {logs.isPending && <LoadingState />}
        {logs.isError && <ErrorMessageBar error={logs.error} onRetry={() => void logs.refetch()} />}
        {logs.data && logs.data.items.length === 0 && <Text>No audit log entries found.</Text>}
        {logs.data && logs.data.items.length > 0 && (
          <>
            <Table aria-label="Audit log entries" size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Time</TableHeaderCell>
                  <TableHeaderCell>Actor</TableHeaderCell>
                  <TableHeaderCell>Action</TableHeaderCell>
                  <TableHeaderCell>Target</TableHeaderCell>
                  <TableHeaderCell>Outcome</TableHeaderCell>
                  <TableHeaderCell>Details</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.data.items.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell>{formatDateTime(log.createdAt)}</TableCell>
                    <TableCell>{log.actorName ?? 'System'}</TableCell>
                    <TableCell className={styles.mono}>{log.action}</TableCell>
                    <TableCell className={styles.mono}>
                      {log.targetType
                        ? `${log.targetType}${log.targetId ? `:${log.targetId}` : ''}`
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <Badge appearance="tint" color={OUTCOME_COLOR[log.outcome]}>
                        {log.outcome}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Button size="small" appearance="subtle" onClick={() => setSelected(log)}>
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className={styles.pager}>
              <Button
                size="small"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </Button>
              <Text size={200}>
                {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
              </Text>
              <Button
                size="small"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next
              </Button>
            </div>
          </>
        )}
      </Section>
      <Dialog open={selected !== null} onOpenChange={(_, d) => !d.open && setSelected(null)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>{selected?.action}</DialogTitle>
            <DialogContent>
              {selected && (
                <>
                  <Text block size={200}>
                    {formatDateTime(selected.createdAt)} · {selected.actorName ?? 'System'} ·{' '}
                    {selected.outcome}
                  </Text>
                  {selected.correlationId && (
                    <Text block size={200} className={styles.mono}>
                      Correlation ID: {selected.correlationId}
                    </Text>
                  )}
                  <pre className={styles.json} tabIndex={0}>
                    {JSON.stringify(selected.details, null, 2)}
                  </pre>
                </>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" onClick={() => setSelected(null)}>
                Close
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </Page>
  );
}
