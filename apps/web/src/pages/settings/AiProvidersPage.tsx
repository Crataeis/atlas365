import { useState } from 'react';
import {
  Badge,
  Button,
  Caption1,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AddRegular,
  DeleteRegular,
  EditRegular,
  PlugConnectedRegular,
} from '@fluentui/react-icons';
import type { AiModel, AiProvider, ConnectionTestResult } from '@atlas365/shared-types';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ConnectionTestBar } from '../../components/common/ConnectionTestBar';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { AiModelDialog, MODEL_PURPOSE_LABELS } from '../../components/settings/AiModelDialog';
import { AiProviderDialog, PROVIDER_TYPE_LABELS } from '../../components/settings/AiProviderDialog';
import {
  useAiModelsAdmin,
  useAiProviders,
  useDeleteAiModel,
  useDeleteAiProvider,
  useTestAiModel,
  useTestAiProvider,
} from '../../hooks/useAdmin';
import { formatCurrency } from '../../lib/format';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  badges: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'wrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  bar: { marginBottom: tokens.spacingVerticalM },
  endpoint: { wordBreak: 'break-all' },
});

type Editing<T> = { item: T | null } | null;
type TestState = { subject: string; result: ConnectionTestResult } | null;

function keyStatus(p: AiProvider): { label: string; color: 'success' | 'danger' | 'subtle' } {
  if (p.authType === 'none') return { label: 'No authentication', color: 'subtle' };
  if (p.authType === 'entra-id') return { label: 'Entra ID', color: 'subtle' };
  if (!p.apiKeyConfigured) return { label: 'Key not configured', color: 'danger' };
  return {
    label:
      p.secretSource === 'environment'
        ? `Key from env ${p.apiKeyEnvVar ?? ''}`.trim()
        : 'Key configured',
    color: 'success',
  };
}

export function AiProvidersPage() {
  const styles = useStyles();
  const notify = useNotify();
  const providers = useAiProviders();
  const models = useAiModelsAdmin();
  const deleteProvider = useDeleteAiProvider();
  const deleteModel = useDeleteAiModel();
  const testProvider = useTestAiProvider();
  const testModel = useTestAiModel();
  const [editingProvider, setEditingProvider] = useState<Editing<AiProvider>>(null);
  const [editingModel, setEditingModel] = useState<Editing<AiModel>>(null);
  const [deletingProvider, setDeletingProvider] = useState<AiProvider | null>(null);
  const [deletingModel, setDeletingModel] = useState<AiModel | null>(null);
  const [testResult, setTestResult] = useState<TestState>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  const runProviderTest = (p: AiProvider) => {
    setTestingId(p.id);
    testProvider.mutate(
      { id: p.id },
      {
        onSuccess: (result) => setTestResult({ subject: p.name, result }),
        onError: (error) => notify('error', `Test of ${p.name} failed`, error.message),
        onSettled: () => setTestingId(null),
      },
    );
  };

  const runModelTest = (m: AiModel) => {
    setTestingId(m.id);
    testModel.mutate(m.id, {
      onSuccess: (result) =>
        setTestResult({ subject: `${m.displayName} (${m.providerName})`, result }),
      onError: (error) => notify('error', `Test of ${m.displayName} failed`, error.message),
      onSettled: () => setTestingId(null),
    });
  };

  return (
    <Page>
      <PageHeader
        title="AI providers"
        description="Endpoints, chat models and embedding models used by the AI research assistant and knowledge search. A provider can only be used after an administrator has approved its data processing."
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

      <Section label="Providers">
        <SectionHeader
          title="Providers"
          actions={
            <Button
              appearance="primary"
              icon={<AddRegular />}
              onClick={() => setEditingProvider({ item: null })}
            >
              Add provider
            </Button>
          }
        />
        {providers.isPending && <LoadingState />}
        {providers.isError && (
          <ErrorMessageBar error={providers.error} onRetry={() => void providers.refetch()} />
        )}
        {providers.data?.length === 0 && (
          <Text>No AI providers are configured. Add one to enable the assistant.</Text>
        )}
        {providers.data && providers.data.length > 0 && (
          <Table aria-label="AI providers">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Name</TableHeaderCell>
                <TableHeaderCell>Endpoint</TableHeaderCell>
                <TableHeaderCell>Authentication</TableHeaderCell>
                <TableHeaderCell>Data processing</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {providers.data.map((p) => {
                const key = keyStatus(p);
                return (
                  <TableRow key={p.id}>
                    <TableCell>
                      <TableCellLayout description={PROVIDER_TYPE_LABELS[p.type]}>
                        {p.name}
                      </TableCellLayout>
                    </TableCell>
                    <TableCell className={styles.endpoint}>{p.endpoint}</TableCell>
                    <TableCell>
                      <Badge appearance="tint" color={key.color}>
                        {key.label}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className={styles.badges}>
                        <Badge
                          appearance="tint"
                          color={p.dataProcessingApproved ? 'success' : 'danger'}
                        >
                          {p.dataProcessingApproved ? 'Approved' : 'Not approved'}
                        </Badge>
                        <Badge
                          appearance="outline"
                          color={p.allowAttachmentContent ? 'informative' : 'subtle'}
                        >
                          {p.allowAttachmentContent ? 'Attachments allowed' : 'No attachments'}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge appearance="outline" color={p.enabled ? 'success' : 'subtle'}>
                        {p.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className={styles.actions}>
                        <Tooltip content="Test connection" relationship="label">
                          <Button
                            size="small"
                            icon={<PlugConnectedRegular />}
                            disabled={testingId === p.id}
                            onClick={() => runProviderTest(p)}
                          />
                        </Tooltip>
                        <Tooltip content="Edit" relationship="label">
                          <Button
                            size="small"
                            icon={<EditRegular />}
                            onClick={() => setEditingProvider({ item: p })}
                          />
                        </Tooltip>
                        <Tooltip content="Delete" relationship="label">
                          <Button
                            size="small"
                            icon={<DeleteRegular />}
                            onClick={() => {
                              deleteProvider.reset();
                              setDeletingProvider(p);
                            }}
                          />
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section label="Models">
        <SectionHeader
          title="Models"
          actions={
            <Button
              appearance="primary"
              icon={<AddRegular />}
              disabled={!providers.data?.length}
              onClick={() => setEditingModel({ item: null })}
            >
              Add model
            </Button>
          }
        />
        <Caption1 className={styles.muted} block>
          A model is available when the model and its provider are enabled and the provider's data
          processing is approved. Chat models answer questions; embedding models power semantic
          knowledge search.
        </Caption1>
        {models.isPending && <LoadingState />}
        {models.isError && (
          <ErrorMessageBar error={models.error} onRetry={() => void models.refetch()} />
        )}
        {models.data?.length === 0 && <Text>No models are configured.</Text>}
        {models.data && models.data.length > 0 && (
          <Table aria-label="Models">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Model</TableHeaderCell>
                <TableHeaderCell>Purpose</TableHeaderCell>
                <TableHeaderCell>Provider</TableHeaderCell>
                <TableHeaderCell>Cost / 1M tokens (in / out)</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.data.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    <TableCellLayout description={m.deploymentName}>
                      {m.displayName}
                    </TableCellLayout>
                  </TableCell>
                  <TableCell>
                    <Badge
                      appearance="outline"
                      color={m.purpose === 'embedding' ? 'informative' : 'brand'}
                    >
                      {MODEL_PURPOSE_LABELS[m.purpose]}
                    </Badge>
                  </TableCell>
                  <TableCell>{m.providerName}</TableCell>
                  <TableCell>
                    {formatCurrency(m.inputCostPerMillionTokens)} /{' '}
                    {formatCurrency(m.outputCostPerMillionTokens)}
                  </TableCell>
                  <TableCell>
                    <div className={styles.badges}>
                      {m.isDefault && (
                        <Badge appearance="filled" color="brand">
                          Default
                        </Badge>
                      )}
                      <Badge appearance="tint" color={m.available ? 'success' : 'warning'}>
                        {m.available ? 'Available' : 'Unavailable'}
                      </Badge>
                      {!m.enabled && (
                        <Badge appearance="outline" color="subtle">
                          Disabled
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className={styles.actions}>
                      <Tooltip content="Test model" relationship="label">
                        <Button
                          size="small"
                          icon={<PlugConnectedRegular />}
                          disabled={testingId === m.id}
                          onClick={() => runModelTest(m)}
                        />
                      </Tooltip>
                      <Tooltip content="Edit" relationship="label">
                        <Button
                          size="small"
                          icon={<EditRegular />}
                          onClick={() => setEditingModel({ item: m })}
                        />
                      </Tooltip>
                      <Tooltip content="Delete" relationship="label">
                        <Button
                          size="small"
                          icon={<DeleteRegular />}
                          onClick={() => {
                            deleteModel.reset();
                            setDeletingModel(m);
                          }}
                        />
                      </Tooltip>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      {editingProvider && (
        <AiProviderDialog
          provider={editingProvider.item}
          onClose={() => setEditingProvider(null)}
        />
      )}
      {editingModel && (
        <AiModelDialog
          model={editingModel.item}
          providers={providers.data ?? []}
          onClose={() => setEditingModel(null)}
        />
      )}
      <ConfirmDialog
        open={deletingProvider !== null}
        title="Delete AI provider?"
        pending={deleteProvider.isPending}
        error={deleteProvider.error}
        onCancel={() => setDeletingProvider(null)}
        onConfirm={() =>
          deletingProvider &&
          deleteProvider.mutate(deletingProvider.id, {
            onSuccess: () => {
              notify('success', 'AI provider deleted', deletingProvider.name);
              setDeletingProvider(null);
            },
          })
        }
      >
        “{deletingProvider?.name}” and its stored API key will be deleted. Models of this provider
        can no longer be used.
      </ConfirmDialog>
      <ConfirmDialog
        open={deletingModel !== null}
        title="Delete model?"
        pending={deleteModel.isPending}
        error={deleteModel.error}
        onCancel={() => setDeletingModel(null)}
        onConfirm={() =>
          deletingModel &&
          deleteModel.mutate(deletingModel.id, {
            onSuccess: () => {
              notify('success', 'Model deleted', deletingModel.displayName);
              setDeletingModel(null);
            },
          })
        }
      >
        “{deletingModel?.displayName}” will be deleted and can no longer be selected for
        conversations.
      </ConfirmDialog>
    </Page>
  );
}
