import { useState } from 'react';
import {
  Button,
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
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import { ControlDetailDrawer } from '../../components/compliance/ControlDetailDrawer';
import { REQUIREMENT_LEVEL_META } from '../../components/compliance/complianceMeta';
import { MetaBadge } from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useControls, useFrameworks } from '../../hooks/useCompliance';
import { useUrlFilters } from '../../lib/searchParams';

const PAGE_SIZE = 50;

const useStyles = makeStyles({
  filters: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    marginBottom: tokens.spacingVerticalM,
  },
  filter: { minWidth: '220px' },
  controlId: { fontFamily: tokens.fontFamilyMonospace, whiteSpace: 'nowrap' },
  row: { cursor: 'pointer' },
});

export function ControlsPage() {
  const styles = useStyles();
  const canManage = usePermission('compliance:manage');
  const { values, offset, setFilters, setOffset } = useUrlFilters([
    'frameworkKey',
    'frameworkVersionId',
    'search',
    'control',
  ] as const);
  const [searchInput, setSearchInput] = useState(values.search);
  const frameworks = useFrameworks();
  const controls = useControls({
    limit: PAGE_SIZE,
    offset,
    frameworkKey: values.frameworkKey || undefined,
    frameworkVersionId: values.frameworkVersionId || undefined,
    search: values.search || undefined,
  });

  const allVersions = (frameworks.data ?? []).flatMap((f) => f.versions);
  const selectedFramework = frameworks.data?.find((f) => f.key === values.frameworkKey);
  const versionOptions = selectedFramework ? selectedFramework.versions : allVersions;
  const selectedVersion = allVersions.find((v) => v.id === values.frameworkVersionId);

  return (
    <Page>
      <PageHeader
        title="Controls"
        description="Controls of the imported framework versions. Select a control to see all of its fields and its mappings to other frameworks."
      />
      <Section label="Controls">
        <form
          className={styles.filters}
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ search: searchInput.trim() });
          }}
        >
          <Field label="Framework" className={styles.filter}>
            <Dropdown
              value={
                values.frameworkKey
                  ? (selectedFramework?.name ?? values.frameworkKey)
                  : 'All frameworks'
              }
              selectedOptions={[values.frameworkKey]}
              onOptionSelect={(_, d) =>
                setFilters({ frameworkKey: d.optionValue ?? '', frameworkVersionId: '' })
              }
            >
              <Option value="">All frameworks</Option>
              {(frameworks.data ?? []).map((f) => (
                <Option key={f.key} value={f.key}>
                  {f.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Version" className={styles.filter}>
            <Dropdown
              value={
                values.frameworkVersionId
                  ? selectedVersion
                    ? `${selectedVersion.frameworkName} ${selectedVersion.version}`
                    : 'Selected version'
                  : 'All versions'
              }
              selectedOptions={[values.frameworkVersionId]}
              onOptionSelect={(_, d) => setFilters({ frameworkVersionId: d.optionValue ?? '' })}
            >
              <Option value="">All versions</Option>
              {versionOptions.map((v) => (
                <Option key={v.id} value={v.id} text={`${v.frameworkName} ${v.version}`}>
                  {v.frameworkName} {v.version}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Search">
            <Input
              value={searchInput}
              placeholder="Control ID or text"
              maxLength={200}
              contentBefore={<SearchRegular />}
              onChange={(_, d) => setSearchInput(d.value)}
            />
          </Field>
          <Button type="submit">Apply</Button>
          {(values.frameworkKey || values.frameworkVersionId || values.search) && (
            <Button
              appearance="subtle"
              onClick={() => {
                setSearchInput('');
                setFilters({ frameworkKey: '', frameworkVersionId: '', search: '' });
              }}
            >
              Clear filters
            </Button>
          )}
        </form>
        {controls.isPending && <LoadingState />}
        {controls.isError && (
          <ErrorMessageBar error={controls.error} onRetry={() => void controls.refetch()} />
        )}
        {controls.data && controls.data.items.length === 0 && <Text>No controls found.</Text>}
        {controls.data && controls.data.items.length > 0 && (
          <>
            <Table aria-label="Controls">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Control ID</TableHeaderCell>
                  <TableHeaderCell>Title</TableHeaderCell>
                  <TableHeaderCell>Requirement level</TableHeaderCell>
                  <TableHeaderCell>Framework version</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {controls.data.items.map((c) => (
                  <TableRow
                    key={c.id}
                    className={styles.row}
                    onClick={() => setFilters({ control: c.id }, { keepOffset: true })}
                  >
                    <TableCell className={styles.controlId}>
                      <Button
                        appearance="transparent"
                        size="small"
                        aria-label={`Show control ${c.controlId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFilters({ control: c.id }, { keepOffset: true });
                        }}
                      >
                        {c.controlId}
                      </Button>
                    </TableCell>
                    <TableCell>
                      <TableCellLayout
                        description={c.parentControlId ? `Part of ${c.parentControlId}` : undefined}
                      >
                        {c.title}
                      </TableCellLayout>
                    </TableCell>
                    <TableCell>
                      <MetaBadge meta={REQUIREMENT_LEVEL_META[c.requirementLevel]} />
                    </TableCell>
                    <TableCell>
                      {c.frameworkName} {c.version}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pager
              offset={offset}
              pageSize={PAGE_SIZE}
              total={controls.data.total}
              onChange={setOffset}
            />
          </>
        )}
      </Section>
      <ControlDetailDrawer
        controlId={values.control || null}
        canManage={canManage}
        onClose={() => setFilters({ control: '' }, { keepOffset: true })}
      />
    </Page>
  );
}
