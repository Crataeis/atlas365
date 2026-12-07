import { Text } from '@fluentui/react-components';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { FrameworkVersionsTable } from '../../components/compliance/FrameworkVersionsTable';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useFrameworks } from '../../hooks/useCompliance';

export function FrameworkVersionsPage() {
  const canManage = usePermission('compliance:manage');
  const frameworks = useFrameworks();
  const versions = (frameworks.data ?? [])
    .flatMap((f) => f.versions)
    .sort(
      (a, b) =>
        a.frameworkName.localeCompare(b.frameworkName) || b.createdAt.localeCompare(a.createdAt),
    );

  return (
    <Page>
      <PageHeader
        title="Framework versions"
        description="All imported framework versions with their lifecycle status, dates, verification and indexing. Verify versions regularly against the official source."
      />
      <Section label="Framework versions">
        {frameworks.isPending && <LoadingState />}
        {frameworks.isError && (
          <ErrorMessageBar error={frameworks.error} onRetry={() => void frameworks.refetch()} />
        )}
        {frameworks.data && versions.length === 0 && (
          <Text>No framework versions have been imported.</Text>
        )}
        {versions.length > 0 && (
          <FrameworkVersionsTable versions={versions} showFramework canManage={canManage} />
        )}
      </Section>
    </Page>
  );
}
