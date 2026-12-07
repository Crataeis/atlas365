import { useState } from 'react';
import { Button, Text, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import type { ConnectionTestResult, McpServer } from '@atlas365/shared-types';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ConnectionTestBar } from '../../components/common/ConnectionTestBar';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { McpServerCard } from '../../components/settings/McpServerCard';
import { McpServerDialog } from '../../components/settings/McpServerDialog';
import { useDeleteMcpServer, useMcpServers, useTestMcpServer } from '../../hooks/useAdmin';

const useStyles = makeStyles({ bar: { marginBottom: tokens.spacingVerticalM } });

export function McpServersPage() {
  const styles = useStyles();
  const notify = useNotify();
  const servers = useMcpServers();
  const test = useTestMcpServer();
  const remove = useDeleteMcpServer();
  const [editing, setEditing] = useState<{ item: McpServer | null } | null>(null);
  const [deleting, setDeleting] = useState<McpServer | null>(null);
  const [testResult, setTestResult] = useState<{
    subject: string;
    result: ConnectionTestResult;
  } | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  const runTest = (server: McpServer) => {
    setTestingId(server.id);
    test.mutate(server.id, {
      onSuccess: (response) => setTestResult({ subject: server.name, result: response.result }),
      onError: (error) => notify('error', `Test of ${server.name} failed`, error.message),
      onSettled: () => setTestingId(null),
    });
  };

  return (
    <Page>
      <PageHeader
        title="MCP servers"
        description="Model Context Protocol servers the assistant uses to research answers. Test a server to discover its tools, then allow the tools the assistant may call."
        actions={
          <Button
            appearance="primary"
            icon={<AddRegular />}
            onClick={() => setEditing({ item: null })}
          >
            Add MCP server
          </Button>
        }
      />
      {testResult && (
        <div className={styles.bar}>
          <ConnectionTestBar
            subject={testResult.subject}
            result={testResult.result}
            onDismiss={() => setTestResult(null)}
          />
        </div>
      )}
      {servers.isPending && <LoadingState />}
      {servers.isError && (
        <ErrorMessageBar error={servers.error} onRetry={() => void servers.refetch()} />
      )}
      {servers.data?.length === 0 && (
        <Section>
          <Text>No MCP servers are configured.</Text>
        </Section>
      )}
      {servers.data?.map((server) => (
        <McpServerCard
          key={server.id}
          server={server}
          testing={testingId === server.id}
          onTest={() => runTest(server)}
          onEdit={() => setEditing({ item: server })}
          onDelete={() => {
            remove.reset();
            setDeleting(server);
          }}
        />
      ))}

      {editing && <McpServerDialog server={editing.item} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete MCP server?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify('success', 'MCP server deleted', deleting.name);
              setDeleting(null);
            },
          })
        }
      >
        “{deleting?.name}”, its stored secret and its discovered tools will be deleted. The
        assistant will no longer use this server.
      </ConfirmDialog>
    </Page>
  );
}
