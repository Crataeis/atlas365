import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  Badge,
  Button,
  Caption1,
  Link,
  Table,
  TableBody,
  TableCell,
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
  ArrowDownloadRegular,
  ArrowLeftRegular,
  DeleteRegular,
} from '@fluentui/react-icons';
import type { DocumentChunk, DocumentDetail, DocumentVersion } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { AppLink } from '../../components/common/AppLink';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { FactList } from '../../components/common/FactList';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import {
  ClassificationBadge,
  DOCUMENT_STATUS_META,
  MetaBadge,
} from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import {
  useDeleteDocument,
  useDocumentChunks,
  useDownloadOriginal,
  useKnowledgeDocument,
  useReindexDocument,
} from '../../hooks/useKnowledge';
import { saveBlob, shortHash } from '../../lib/documents';
import { formatBytes, formatDate, formatDateTime, formatNumber, EMPTY } from '../../lib/format';
import { isSafeHttpUrl } from '../../components/citations/citationMeta';

const CHUNK_PAGE_SIZE = 20;
const PREVIEW_LENGTH = 600;

const useStyles = makeStyles({
  back: { marginBottom: tokens.spacingVerticalS },
  mono: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200 },
  muted: { color: tokens.colorNeutralForeground3 },
  dates: { margin: 0, padding: 0, listStyle: 'none', fontSize: tokens.fontSizeBase200 },
  error: {
    color: tokens.colorPaletteRedForeground1,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: tokens.fontSizeBase200,
  },
  chunks: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  chunk: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingHorizontalM,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  chunkHeader: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  ordinal: { fontWeight: tokens.fontWeightSemibold },
  chunkText: {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: tokens.fontSizeBase200,
    margin: 0,
    fontFamily: tokens.fontFamilyBase,
    color: tokens.colorNeutralForeground2,
  },
  versionActions: { display: 'flex', gap: tokens.spacingHorizontalXS },
});

function VersionDates({ version }: { version: DocumentVersion }) {
  const styles = useStyles();
  const rows: [string, string | null][] = [
    ['Published', version.publishedAt ? formatDate(version.publishedAt) : null],
    ['Effective', version.effectiveAt ? formatDate(version.effectiveAt) : null],
    ['Modified', version.modifiedAt ? formatDate(version.modifiedAt) : null],
    ['Retrieved', formatDateTime(version.retrievedAt)],
    ['Indexed', version.indexedAt ? formatDateTime(version.indexedAt) : null],
    ['Superseded', version.supersededAt ? formatDateTime(version.supersededAt) : null],
  ];
  return (
    <ul className={styles.dates}>
      {rows
        .filter(([, value]) => value !== null)
        .map(([label, value]) => (
          <li key={label}>
            <span className={styles.muted}>{label}:</span> {value}
          </li>
        ))}
    </ul>
  );
}

function VersionsTable({ doc }: { doc: DocumentDetail }) {
  const styles = useStyles();
  const notify = useNotify();
  const download = useDownloadOriginal();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const versions = [...doc.versions].sort((a, b) => b.versionNumber - a.versionNumber);

  const runDownload = (version: DocumentVersion) => {
    setDownloadingId(version.id);
    download.mutate(
      { documentId: doc.id, versionId: version.id },
      {
        onSuccess: ({ blob, fileName }) =>
          saveBlob(blob, fileName ?? `${doc.title} (v${version.versionNumber})`),
        onError: (error) => notify('error', 'Download failed', errorMessage(error)),
        onSettled: () => setDownloadingId(null),
      },
    );
  };

  return (
    <Table aria-label="Document versions" size="small">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Version</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell>Content</TableHeaderCell>
          <TableHeaderCell>Index</TableHeaderCell>
          <TableHeaderCell>Dates</TableHeaderCell>
          <TableHeaderCell>Original</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {versions.map((v) => (
          <TableRow key={v.id}>
            <TableCell>v{v.versionNumber}</TableCell>
            <TableCell>
              <MetaBadge meta={DOCUMENT_STATUS_META[v.status]} />
              {v.error && <div className={styles.error}>{v.error}</div>}
            </TableCell>
            <TableCell>
              <div className={styles.mono} title={v.contentHash}>
                {shortHash(v.contentHash)}
              </div>
              <Caption1 className={styles.muted}>
                {formatBytes(v.sizeBytes)}
                {v.pageCount !== null ? ` · ${formatNumber(v.pageCount)} pages` : ''} ·{' '}
                {v.mediaType}
              </Caption1>
            </TableCell>
            <TableCell>
              <div>
                {formatNumber(v.chunkCount)} chunks · {formatNumber(v.embeddedChunkCount)} embedded
              </div>
              <Caption1 className={styles.muted}>
                {v.embeddingModel ? `Model ${v.embeddingModel}` : 'No embeddings'} ·{' '}
                {formatNumber(v.attempts)} {v.attempts === 1 ? 'attempt' : 'attempts'}
              </Caption1>
            </TableCell>
            <TableCell>
              <VersionDates version={v} />
            </TableCell>
            <TableCell>
              <Tooltip content={`Download version ${v.versionNumber}`} relationship="label">
                <Button
                  size="small"
                  icon={<ArrowDownloadRegular />}
                  disabled={downloadingId === v.id}
                  onClick={() => runDownload(v)}
                />
              </Tooltip>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function chunkPages(chunk: DocumentChunk): string | null {
  if (chunk.pageFrom === null) return null;
  return chunk.pageTo !== null && chunk.pageTo !== chunk.pageFrom
    ? `Pages ${chunk.pageFrom}–${chunk.pageTo}`
    : `Page ${chunk.pageFrom}`;
}

function ChunksSection({ documentId, hasVersion }: { documentId: string; hasVersion: boolean }) {
  const styles = useStyles();
  const [offset, setOffset] = useState(0);
  const chunks = useDocumentChunks(documentId, CHUNK_PAGE_SIZE, offset, hasVersion);
  return (
    <Section label="Chunks">
      <SectionHeader title="Chunks of the current version" />
      {!hasVersion && <Text>This document has no indexed version yet.</Text>}
      {hasVersion && chunks.isPending && <LoadingState />}
      {chunks.isError && (
        <ErrorMessageBar error={chunks.error} onRetry={() => void chunks.refetch()} />
      )}
      {chunks.data && chunks.data.items.length === 0 && (
        <Text>No chunks yet. They appear once the document has been processed.</Text>
      )}
      {chunks.data && chunks.data.items.length > 0 && (
        <>
          <ol className={styles.chunks} aria-label="Chunks">
            {chunks.data.items.map((chunk) => (
              <li key={chunk.id} className={styles.chunk}>
                <div className={styles.chunkHeader}>
                  <span className={styles.ordinal}>#{chunk.ordinal}</span>
                  {chunk.controlId && (
                    <Badge appearance="filled" color="brand">
                      Control {chunk.controlId}
                    </Badge>
                  )}
                  <Badge appearance="tint" color={chunk.embedded ? 'success' : 'subtle'}>
                    {chunk.embedded ? 'Embedded' : 'Not embedded'}
                  </Badge>
                  <Caption1 className={styles.muted}>
                    {[chunk.headingPath, chunkPages(chunk)].filter(Boolean).join(' · ') || EMPTY}
                  </Caption1>
                </div>
                <pre className={styles.chunkText}>
                  {chunk.text.length > PREVIEW_LENGTH
                    ? `${chunk.text.slice(0, PREVIEW_LENGTH)}…`
                    : chunk.text}
                </pre>
              </li>
            ))}
          </ol>
          <Pager
            offset={offset}
            pageSize={CHUNK_PAGE_SIZE}
            total={chunks.data.total}
            onChange={setOffset}
          />
        </>
      )}
    </Section>
  );
}

export function DocumentDetailPage() {
  const styles = useStyles();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const notify = useNotify();
  const canManage = usePermission('knowledge:manage');
  const detail = useKnowledgeDocument(id);
  const reindex = useReindexDocument();
  const remove = useDeleteDocument();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const doc = detail.data;

  return (
    <Page>
      <div className={styles.back}>
        <AppLink to="/knowledge/documents">
          <ArrowLeftRegular /> Documents
        </AppLink>
      </div>
      {detail.isPending && <LoadingState />}
      {detail.isError && (
        <ErrorMessageBar error={detail.error} onRetry={() => void detail.refetch()} />
      )}
      {doc && (
        <>
          <PageHeader
            title={doc.title}
            description={`${doc.sourceName} · ${doc.versionCount} ${doc.versionCount === 1 ? 'version' : 'versions'}`}
            actions={
              canManage ? (
                <>
                  <Button
                    icon={<ArrowClockwiseRegular />}
                    disabled={reindex.isPending}
                    onClick={() =>
                      reindex.mutate(doc.id, {
                        onSuccess: () => notify('success', 'Re-indexing started', doc.title),
                        onError: (error) =>
                          notify('error', 'Re-indexing failed', errorMessage(error)),
                      })
                    }
                  >
                    Re-index
                  </Button>
                  <Button
                    icon={<DeleteRegular />}
                    onClick={() => {
                      remove.reset();
                      setConfirmDelete(true);
                    }}
                  >
                    Delete
                  </Button>
                </>
              ) : undefined
            }
          />
          <Section label="Document">
            <FactList
              label="Document properties"
              facts={[
                { label: 'Status', value: <MetaBadge meta={DOCUMENT_STATUS_META[doc.status]} /> },
                {
                  label: 'Classification',
                  value: <ClassificationBadge value={doc.classification} />,
                },
                {
                  label: 'Source',
                  value: (
                    <AppLink
                      to={`/knowledge/documents?sourceId=${encodeURIComponent(doc.sourceId)}`}
                    >
                      {doc.sourceName}
                    </AppLink>
                  ),
                },
                {
                  label: 'Original location',
                  value: isSafeHttpUrl(doc.originalUri) ? (
                    <Link href={doc.originalUri} target="_blank" rel="noopener noreferrer">
                      {doc.originalUri}
                    </Link>
                  ) : (
                    <span className={styles.mono}>{doc.originalUri || EMPTY}</span>
                  ),
                },
                {
                  label: 'Current version',
                  value: doc.currentVersion ? `v${doc.currentVersion.versionNumber}` : EMPTY,
                },
                ...(doc.frameworkVersionId
                  ? [
                      {
                        label: 'Framework content',
                        value: (
                          <AppLink
                            to={`/compliance/controls?frameworkVersionId=${encodeURIComponent(doc.frameworkVersionId)}`}
                          >
                            View controls
                          </AppLink>
                        ),
                      },
                    ]
                  : []),
                { label: 'Created', value: formatDateTime(doc.createdAt) },
                { label: 'Updated', value: formatDateTime(doc.updatedAt) },
              ]}
            />
          </Section>
          <Section label="Versions">
            <SectionHeader title="Versions" />
            <VersionsTable doc={doc} />
          </Section>
          <ChunksSection documentId={doc.id} hasVersion={doc.currentVersion !== null} />
          <ConfirmDialog
            open={confirmDelete}
            title="Delete document?"
            pending={remove.isPending}
            error={remove.error}
            onCancel={() => setConfirmDelete(false)}
            onConfirm={() =>
              remove.mutate(doc.id, {
                onSuccess: () => {
                  notify('success', 'Document deleted', doc.title);
                  void navigate('/knowledge/documents', { replace: true });
                },
              })
            }
          >
            “{doc.title}”, all of its versions and its search index entries will be permanently
            deleted.
          </ConfirmDialog>
        </>
      )}
    </Page>
  );
}
