import { useState } from 'react';
import {
  Button,
  Caption1,
  Dropdown,
  Field,
  Input,
  Option,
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
  ArrowClockwiseRegular,
  ArrowUploadRegular,
  DeleteRegular,
  SearchRegular,
} from '@fluentui/react-icons';
import type { DocumentStatus, KnowledgeDocument } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import { TestSearchPanel } from '../../components/knowledge/TestSearchPanel';
import {
  UploadDocumentDialog,
  uploadTargets,
} from '../../components/knowledge/UploadDocumentDialog';
import {
  ClassificationBadge,
  DOCUMENT_STATUS_META,
  MetaBadge,
} from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import {
  useDeleteDocument,
  useKnowledgeDocuments,
  useKnowledgeSources,
  useReindexDocument,
} from '../../hooks/useKnowledge';
import { formatDateTime, formatNumber } from '../../lib/format';
import { useUrlFilters } from '../../lib/searchParams';

const PAGE_SIZE = 25;
const STATUSES: DocumentStatus[] = ['pending', 'processing', 'indexed', 'failed'];

const useStyles = makeStyles({
  filters: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    marginBottom: tokens.spacingVerticalM,
  },
  filter: { minWidth: '200px' },
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  error: { color: tokens.colorPaletteRedForeground1, display: 'block' },
});

export function DocumentsPage() {
  const styles = useStyles();
  const notify = useNotify();
  const canManage = usePermission('knowledge:manage');
  const { values, offset, setFilters, setOffset } = useUrlFilters([
    'sourceId',
    'status',
    'search',
  ] as const);
  const [searchInput, setSearchInput] = useState(values.search);
  const sources = useKnowledgeSources();
  const documents = useKnowledgeDocuments({
    limit: PAGE_SIZE,
    offset,
    sourceId: values.sourceId || undefined,
    status: (values.status || undefined) as DocumentStatus | undefined,
    search: values.search || undefined,
  });
  const reindex = useReindexDocument();
  const remove = useDeleteDocument();
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<KnowledgeDocument | null>(null);
  const [reindexingId, setReindexingId] = useState<string | null>(null);

  const sourceName = sources.data?.find((s) => s.id === values.sourceId)?.name;
  const canUpload = canManage && uploadTargets(sources.data ?? []).length > 0;

  const runReindex = (doc: KnowledgeDocument) => {
    setReindexingId(doc.id);
    reindex.mutate(doc.id, {
      onSuccess: () => notify('success', 'Re-indexing started', doc.title),
      onError: (error) => notify('error', `Re-indexing of ${doc.title} failed`, error.message),
      onSettled: () => setReindexingId(null),
    });
  };

  return (
    <Page>
      <PageHeader
        title="Documents"
        description="Documents in the knowledge index, with their current version and indexing status. Statuses update automatically while documents are processed."
        actions={
          canManage ? (
            <Tooltip
              content={
                canUpload
                  ? 'Upload a document'
                  : 'Add a knowledge source of type “Uploaded documents” first'
              }
              relationship="description"
            >
              <Button
                appearance="primary"
                icon={<ArrowUploadRegular />}
                disabledFocusable={!canUpload}
                onClick={() => setUploading(true)}
              >
                Upload document
              </Button>
            </Tooltip>
          ) : undefined
        }
      />
      <Section label="Documents">
        <form
          className={styles.filters}
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ search: searchInput.trim() });
          }}
        >
          <Field label="Source" className={styles.filter}>
            <Dropdown
              value={values.sourceId ? (sourceName ?? 'Unknown source') : 'All sources'}
              selectedOptions={[values.sourceId]}
              onOptionSelect={(_, d) => setFilters({ sourceId: d.optionValue ?? '' })}
            >
              <Option value="">All sources</Option>
              {(sources.data ?? []).map((s) => (
                <Option key={s.id} value={s.id}>
                  {s.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Status" className={styles.filter}>
            <Dropdown
              value={
                values.status
                  ? (DOCUMENT_STATUS_META[values.status as DocumentStatus]?.label ?? values.status)
                  : 'All statuses'
              }
              selectedOptions={[values.status]}
              onOptionSelect={(_, d) => setFilters({ status: d.optionValue ?? '' })}
            >
              <Option value="">All statuses</Option>
              {STATUSES.map((s) => (
                <Option key={s} value={s}>
                  {DOCUMENT_STATUS_META[s].label}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Search">
            <Input
              value={searchInput}
              placeholder="Title"
              maxLength={200}
              contentBefore={<SearchRegular />}
              onChange={(_, d) => setSearchInput(d.value)}
            />
          </Field>
          <Button type="submit">Apply</Button>
          {(values.sourceId || values.status || values.search) && (
            <Button
              appearance="subtle"
              onClick={() => {
                setSearchInput('');
                setFilters({ sourceId: '', status: '', search: '' });
              }}
            >
              Clear filters
            </Button>
          )}
        </form>
        {documents.isPending && <LoadingState />}
        {documents.isError && (
          <ErrorMessageBar error={documents.error} onRetry={() => void documents.refetch()} />
        )}
        {documents.data && documents.data.items.length === 0 && <Text>No documents found.</Text>}
        {documents.data && documents.data.items.length > 0 && (
          <>
            <Table aria-label="Documents">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Title</TableHeaderCell>
                  <TableHeaderCell>Classification</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Version</TableHeaderCell>
                  <TableHeaderCell>Chunks (embedded)</TableHeaderCell>
                  <TableHeaderCell>Updated</TableHeaderCell>
                  {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {documents.data.items.map((doc) => {
                  const v = doc.currentVersion;
                  return (
                    <TableRow key={doc.id}>
                      <TableCell>
                        <TableCellLayout description={doc.sourceName}>
                          <AppLink to={`/knowledge/documents/${encodeURIComponent(doc.id)}`}>
                            {doc.title}
                          </AppLink>
                        </TableCellLayout>
                      </TableCell>
                      <TableCell>
                        <ClassificationBadge value={doc.classification} />
                      </TableCell>
                      <TableCell>
                        <MetaBadge meta={DOCUMENT_STATUS_META[doc.status]} />
                        {doc.status === 'failed' && v?.error && (
                          <Caption1 className={styles.error}>{v.error}</Caption1>
                        )}
                      </TableCell>
                      <TableCell>
                        {v ? `v${v.versionNumber}` : '—'}
                        {doc.versionCount > 1 && (
                          <Caption1 className={styles.muted}> of {doc.versionCount}</Caption1>
                        )}
                      </TableCell>
                      <TableCell>
                        {v
                          ? `${formatNumber(v.chunkCount)} (${formatNumber(v.embeddedChunkCount)})`
                          : '—'}
                      </TableCell>
                      <TableCell>{formatDateTime(doc.updatedAt)}</TableCell>
                      {canManage && (
                        <TableCell>
                          <div className={styles.actions}>
                            <Tooltip content="Re-index" relationship="label">
                              <Button
                                size="small"
                                icon={<ArrowClockwiseRegular />}
                                disabled={reindexingId === doc.id}
                                onClick={() => runReindex(doc)}
                              />
                            </Tooltip>
                            <Tooltip content="Delete" relationship="label">
                              <Button
                                size="small"
                                icon={<DeleteRegular />}
                                onClick={() => {
                                  remove.reset();
                                  setDeleting(doc);
                                }}
                              />
                            </Tooltip>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pager
              offset={offset}
              pageSize={PAGE_SIZE}
              total={documents.data.total}
              onChange={setOffset}
            />
          </>
        )}
      </Section>
      <Section label="Test search">
        <SectionHeader title="Test search" />
        <Caption1 block className={styles.muted} style={{ marginBottom: tokens.spacingVerticalS }}>
          Check which indexed content the assistant would retrieve for a question.
        </Caption1>
        <TestSearchPanel />
      </Section>

      {uploading && (
        <UploadDocumentDialog
          sources={sources.data ?? []}
          defaultSourceId={values.sourceId || undefined}
          onClose={() => setUploading(false)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete document?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify('success', 'Document deleted', deleting.title);
              setDeleting(null);
            },
          })
        }
      >
        “{deleting?.title}”, all of its versions and its search index entries will be permanently
        deleted.
      </ConfirmDialog>
    </Page>
  );
}
