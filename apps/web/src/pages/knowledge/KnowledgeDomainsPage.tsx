import { useState } from 'react';
import {
  Badge,
  Button,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Tag,
  TagGroup,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AddRegular, EditRegular } from '@fluentui/react-icons';
import type { KnowledgeDomain } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { KnowledgeDomainDialog } from '../../components/knowledge/KnowledgeDomainDialog';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useKnowledgeDomains, useSaveKnowledgeDomain } from '../../hooks/useKnowledge';

const MAX_VISIBLE_KEYWORDS = 12;

const useStyles = makeStyles({
  tags: { flexWrap: 'wrap', rowGap: tokens.spacingVerticalXXS },
  muted: { color: tokens.colorNeutralForeground3 },
});

export function KnowledgeDomainsPage() {
  const styles = useStyles();
  const notify = useNotify();
  const canManage = usePermission('knowledge:manage');
  const domains = useKnowledgeDomains();
  const save = useSaveKnowledgeDomain();
  const [editing, setEditing] = useState<{ item: KnowledgeDomain | null } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const toggle = (domain: KnowledgeDomain, enabled: boolean) => {
    setTogglingId(domain.id);
    save.mutate(
      { id: domain.id, input: { enabled } },
      {
        onError: (error) =>
          notify('error', `${domain.name} could not be updated`, errorMessage(error)),
        onSettled: () => setTogglingId(null),
      },
    );
  };

  return (
    <Page>
      <PageHeader
        title="Knowledge domains"
        description="Microsoft 365 product areas used to classify questions and select relevant knowledge. Keywords help recognise which areas a question is about."
        actions={
          canManage ? (
            <Button
              appearance="primary"
              icon={<AddRegular />}
              onClick={() => setEditing({ item: null })}
            >
              Add domain
            </Button>
          ) : undefined
        }
      />
      <Section label="Knowledge domains">
        {domains.isPending && <LoadingState />}
        {domains.isError && (
          <ErrorMessageBar error={domains.error} onRetry={() => void domains.refetch()} />
        )}
        {domains.data?.length === 0 && <Text>No knowledge domains are configured.</Text>}
        {domains.data && domains.data.length > 0 && (
          <Table aria-label="Knowledge domains">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Domain</TableHeaderCell>
                <TableHeaderCell>Keywords</TableHeaderCell>
                <TableHeaderCell>Enabled</TableHeaderCell>
                {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {domains.data.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <TableCellLayout description={d.description || d.key}>{d.name}</TableCellLayout>
                  </TableCell>
                  <TableCell>
                    {d.keywords.length === 0 ? (
                      <Text className={styles.muted}>No keywords</Text>
                    ) : (
                      <TagGroup
                        aria-label={`Keywords of ${d.name}`}
                        className={styles.tags}
                        size="small"
                      >
                        {d.keywords.slice(0, MAX_VISIBLE_KEYWORDS).map((k) => (
                          <Tag key={k} value={k} size="small" shape="circular" appearance="outline">
                            {k}
                          </Tag>
                        ))}
                        {d.keywords.length > MAX_VISIBLE_KEYWORDS && (
                          <Tag value="__more" size="small" shape="circular" appearance="brand">
                            +{d.keywords.length - MAX_VISIBLE_KEYWORDS} more
                          </Tag>
                        )}
                      </TagGroup>
                    )}
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Switch
                        checked={d.enabled}
                        disabled={togglingId === d.id}
                        aria-label={`${d.name} enabled`}
                        onChange={(_, data) => toggle(d, data.checked)}
                      />
                    ) : (
                      <Badge appearance="outline" color={d.enabled ? 'success' : 'subtle'}>
                        {d.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    )}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <Tooltip content="Edit" relationship="label">
                        <Button
                          size="small"
                          icon={<EditRegular />}
                          onClick={() => setEditing({ item: d })}
                        />
                      </Tooltip>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      {editing && <KnowledgeDomainDialog domain={editing.item} onClose={() => setEditing(null)} />}
    </Page>
  );
}
