import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Badge, Button, Link, Text, makeStyles, tokens } from '@fluentui/react-components';
import {
  ArrowImportRegular,
  ArrowLeftRegular,
  DeleteRegular,
  EditRegular,
} from '@fluentui/react-icons';
import { AppLink } from '../../components/common/AppLink';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { FactList } from '../../components/common/FactList';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { isSafeHttpUrl } from '../../components/citations/citationMeta';
import { DeleteFrameworkDialog } from '../../components/compliance/DeleteFrameworkDialog';
import { FrameworkDialog } from '../../components/compliance/FrameworkDialog';
import { FrameworkVersionsTable } from '../../components/compliance/FrameworkVersionsTable';
import { ImportVersionDialog } from '../../components/compliance/ImportVersionDialog';
import { FAMILY_LABELS, LICENCE_META } from '../../components/compliance/complianceMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useFramework } from '../../hooks/useCompliance';
import { EMPTY, formatDateTime } from '../../lib/format';

const useStyles = makeStyles({
  back: { marginBottom: tokens.spacingVerticalS },
  description: { whiteSpace: 'pre-wrap', marginBottom: tokens.spacingVerticalM, display: 'block' },
});

export function FrameworkDetailPage() {
  const styles = useStyles();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const canManage = usePermission('compliance:manage');
  const query = useFramework(id);
  const [dialog, setDialog] = useState<'edit' | 'import' | 'delete' | null>(null);
  const framework = query.data;
  const versions = framework
    ? [...framework.versions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];

  return (
    <Page>
      <div className={styles.back}>
        <AppLink to="/compliance/frameworks">
          <ArrowLeftRegular /> Frameworks
        </AppLink>
      </div>
      {query.isPending && <LoadingState />}
      {query.isError && (
        <ErrorMessageBar error={query.error} onRetry={() => void query.refetch()} />
      )}
      {framework && (
        <>
          <PageHeader
            title={framework.name}
            description={framework.publisher}
            actions={
              canManage ? (
                <>
                  <Button
                    appearance="primary"
                    icon={<ArrowImportRegular />}
                    onClick={() => setDialog('import')}
                  >
                    Import version
                  </Button>
                  <Button icon={<EditRegular />} onClick={() => setDialog('edit')}>
                    Edit
                  </Button>
                  <Button icon={<DeleteRegular />} onClick={() => setDialog('delete')}>
                    Delete
                  </Button>
                </>
              ) : undefined
            }
          />
          <Section label="Framework">
            {framework.description && (
              <Text className={styles.description}>{framework.description}</Text>
            )}
            <FactList
              label="Framework properties"
              facts={[
                { label: 'Key', value: framework.key },
                { label: 'Family', value: FAMILY_LABELS[framework.family] },
                {
                  label: 'Licence',
                  value: (
                    <Badge appearance="outline" color={LICENCE_META[framework.licenceType].color}>
                      {LICENCE_META[framework.licenceType].label}
                    </Badge>
                  ),
                },
                { label: 'Licence notes', value: framework.licenceNotes || EMPTY },
                {
                  label: 'Official source',
                  value:
                    framework.officialSourceUrl && isSafeHttpUrl(framework.officialSourceUrl) ? (
                      <Link
                        href={framework.officialSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {framework.officialSourceUrl}
                      </Link>
                    ) : (
                      EMPTY
                    ),
                },
                { label: 'Updated', value: formatDateTime(framework.updatedAt) },
              ]}
            />
          </Section>
          <Section label="Versions">
            <SectionHeader
              title="Versions"
              actions={
                <AppLink
                  to={`/compliance/controls?frameworkKey=${encodeURIComponent(framework.key)}`}
                >
                  View all controls of this framework
                </AppLink>
              }
            />
            {versions.length === 0 ? (
              <Text>
                No version has been imported yet.
                {canManage ? ' Import a version to make its controls available.' : ''}
              </Text>
            ) : (
              <FrameworkVersionsTable versions={versions} canManage={canManage} />
            )}
          </Section>
          {dialog === 'edit' && (
            <FrameworkDialog framework={framework} onClose={() => setDialog(null)} />
          )}
          {dialog === 'import' && (
            <ImportVersionDialog framework={framework} onClose={() => setDialog(null)} />
          )}
        </>
      )}
      <DeleteFrameworkDialog
        framework={dialog === 'delete' ? (framework ?? null) : null}
        onClose={() => setDialog(null)}
        onDeleted={() => void navigate('/compliance/frameworks', { replace: true })}
      />
    </Page>
  );
}
