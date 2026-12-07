import { useState } from 'react';
import {
  Badge,
  Button,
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
import { AddRegular, ArrowImportRegular, DeleteRegular, EditRegular } from '@fluentui/react-icons';
import type { ComplianceFramework } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { DeleteFrameworkDialog } from '../../components/compliance/DeleteFrameworkDialog';
import { FrameworkDialog } from '../../components/compliance/FrameworkDialog';
import { ImportVersionDialog } from '../../components/compliance/ImportVersionDialog';
import {
  FAMILY_LABELS,
  LICENCE_META,
  LIFECYCLE_META,
} from '../../components/compliance/complianceMeta';
import { MetaBadge } from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useFrameworks } from '../../hooks/useCompliance';
import { formatNumber } from '../../lib/format';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  badges: {
    display: 'flex',
    gap: tokens.spacingHorizontalXS,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  muted: { color: tokens.colorNeutralForeground3 },
});

/** The current version of a framework, or the most recently created one. */
export function latestVersion(framework: ComplianceFramework) {
  const current = framework.versions.filter((v) => v.lifecycleStatus === 'current');
  const pool = current.length > 0 ? current : framework.versions;
  return [...pool].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export function FrameworksPage() {
  const styles = useStyles();
  const canManage = usePermission('compliance:manage');
  const frameworks = useFrameworks();
  const [editing, setEditing] = useState<{ item: ComplianceFramework | null } | null>(null);
  const [importing, setImporting] = useState<ComplianceFramework | null>(null);
  const [deleting, setDeleting] = useState<ComplianceFramework | null>(null);

  return (
    <Page>
      <PageHeader
        title="Frameworks"
        description="Compliance frameworks and standards whose controls the assistant uses for compliance analysis, such as BIO2, NIST and CIS."
        actions={
          canManage ? (
            <Button
              appearance="primary"
              icon={<AddRegular />}
              onClick={() => setEditing({ item: null })}
            >
              Add framework
            </Button>
          ) : undefined
        }
      />
      <Section label="Frameworks">
        {frameworks.isPending && <LoadingState />}
        {frameworks.isError && (
          <ErrorMessageBar error={frameworks.error} onRetry={() => void frameworks.refetch()} />
        )}
        {frameworks.data?.length === 0 && <Text>No compliance frameworks are configured.</Text>}
        {frameworks.data && frameworks.data.length > 0 && (
          <Table aria-label="Frameworks">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Framework</TableHeaderCell>
                <TableHeaderCell>Family</TableHeaderCell>
                <TableHeaderCell>Licence</TableHeaderCell>
                <TableHeaderCell>Current version</TableHeaderCell>
                <TableHeaderCell>Versions</TableHeaderCell>
                {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {frameworks.data.map((f) => {
                const latest = latestVersion(f);
                return (
                  <TableRow key={f.id}>
                    <TableCell>
                      <TableCellLayout description={f.publisher}>
                        <AppLink to={`/compliance/frameworks/${encodeURIComponent(f.id)}`}>
                          {f.name}
                        </AppLink>
                      </TableCellLayout>
                    </TableCell>
                    <TableCell>{FAMILY_LABELS[f.family]}</TableCell>
                    <TableCell>
                      <Badge appearance="outline" color={LICENCE_META[f.licenceType].color}>
                        {LICENCE_META[f.licenceType].label}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {latest ? (
                        <div className={styles.badges}>
                          <span>{latest.version}</span>
                          <MetaBadge meta={LIFECYCLE_META[latest.lifecycleStatus]} size="small" />
                          <Text size={200} className={styles.muted}>
                            {formatNumber(latest.controlCount)} controls
                          </Text>
                        </div>
                      ) : (
                        <Text className={styles.muted}>No version imported</Text>
                      )}
                    </TableCell>
                    <TableCell>{formatNumber(f.versions.length)}</TableCell>
                    {canManage && (
                      <TableCell>
                        <div className={styles.actions}>
                          <Tooltip content="Import version" relationship="label">
                            <Button
                              size="small"
                              icon={<ArrowImportRegular />}
                              onClick={() => setImporting(f)}
                            />
                          </Tooltip>
                          <Tooltip content="Edit" relationship="label">
                            <Button
                              size="small"
                              icon={<EditRegular />}
                              onClick={() => setEditing({ item: f })}
                            />
                          </Tooltip>
                          <Tooltip content="Delete" relationship="label">
                            <Button
                              size="small"
                              icon={<DeleteRegular />}
                              onClick={() => setDeleting(f)}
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
        )}
      </Section>
      {editing && <FrameworkDialog framework={editing.item} onClose={() => setEditing(null)} />}
      {importing && (
        <ImportVersionDialog framework={importing} onClose={() => setImporting(null)} />
      )}
      <DeleteFrameworkDialog framework={deleting} onClose={() => setDeleting(null)} />
    </Page>
  );
}
