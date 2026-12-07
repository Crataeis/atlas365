import { useState } from 'react';
import {
  Button,
  Dropdown,
  Field,
  MessageBar,
  MessageBarBody,
  Option,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import type { ControlMapping, MappingOrigin } from '@atlas365/shared-types';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import { MappingDialog } from '../../components/compliance/MappingDialog';
import { MappingsTable } from '../../components/compliance/MappingsTable';
import {
  MAPPING_ORIGIN_LABELS,
  MAPPING_STATUS_META,
} from '../../components/compliance/complianceMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useControlMappings } from '../../hooks/useCompliance';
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
  bar: { marginBottom: tokens.spacingVerticalM },
});

export function ControlMappingsPage() {
  const styles = useStyles();
  const canManage = usePermission('compliance:manage');
  const { values, offset, setFilters, setOffset } = useUrlFilters(['origin', 'status'] as const);
  const [adding, setAdding] = useState(false);
  const mappings = useControlMappings({
    limit: PAGE_SIZE,
    offset,
    origin: (values.origin || undefined) as MappingOrigin | undefined,
    status: (values.status || undefined) as ControlMapping['status'] | undefined,
  });

  return (
    <Page>
      <PageHeader
        title="Control mappings"
        description="Relations between controls of different frameworks. Only mappings published by the framework publisher are official."
        actions={
          canManage ? (
            <Button appearance="primary" icon={<AddRegular />} onClick={() => setAdding(true)}>
              Add mapping
            </Button>
          ) : undefined
        }
      />
      <MessageBar intent="info" layout="multiline" className={styles.bar}>
        <MessageBarBody>
          “{MAPPING_ORIGIN_LABELS['suggested-ai']}” mappings were proposed by AI. They are not
          official, may be wrong and must be reviewed before they are relied on.
        </MessageBarBody>
      </MessageBar>
      <Section label="Control mappings">
        <div className={styles.filters}>
          <Field label="Origin" className={styles.filter}>
            <Dropdown
              value={
                values.origin
                  ? (MAPPING_ORIGIN_LABELS[values.origin as MappingOrigin] ?? values.origin)
                  : 'All origins'
              }
              selectedOptions={[values.origin]}
              onOptionSelect={(_, d) => setFilters({ origin: d.optionValue ?? '' })}
            >
              <Option value="">All origins</Option>
              {(Object.keys(MAPPING_ORIGIN_LABELS) as MappingOrigin[]).map((o) => (
                <Option key={o} value={o}>
                  {MAPPING_ORIGIN_LABELS[o]}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Review status" className={styles.filter}>
            <Dropdown
              value={
                values.status
                  ? (MAPPING_STATUS_META[values.status as ControlMapping['status']]?.label ??
                    values.status)
                  : 'All statuses'
              }
              selectedOptions={[values.status]}
              onOptionSelect={(_, d) => setFilters({ status: d.optionValue ?? '' })}
            >
              <Option value="">All statuses</Option>
              {(Object.keys(MAPPING_STATUS_META) as ControlMapping['status'][]).map((s) => (
                <Option key={s} value={s}>
                  {MAPPING_STATUS_META[s].label}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </div>
        {mappings.isPending && <LoadingState />}
        {mappings.isError && (
          <ErrorMessageBar error={mappings.error} onRetry={() => void mappings.refetch()} />
        )}
        {mappings.data && mappings.data.items.length === 0 && <Text>No mappings found.</Text>}
        {mappings.data && mappings.data.items.length > 0 && (
          <>
            <MappingsTable mappings={mappings.data.items} canManage={canManage} />
            <Pager
              offset={offset}
              pageSize={PAGE_SIZE}
              total={mappings.data.total}
              onChange={setOffset}
            />
          </>
        )}
      </Section>
      {adding && <MappingDialog onClose={() => setAdding(false)} />}
    </Page>
  );
}
