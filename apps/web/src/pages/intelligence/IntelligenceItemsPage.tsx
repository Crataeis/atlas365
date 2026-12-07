import { useState } from 'react';
import {
  Button,
  Dropdown,
  Field,
  Input,
  Option,
  Switch,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import type { IntelligenceCategory, IntelligenceFlag } from '@atlas365/shared-types';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import {
  IntelligenceItemsTable,
  domainNameMap,
} from '../../components/intelligence/IntelligenceItemsTable';
import { useIntelligenceItems, useIntelligenceSources } from '../../hooks/useIntelligence';
import { useKnowledgeDomains } from '../../hooks/useKnowledge';
import { isIsoDate } from '../../lib/documents';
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
  filter: { minWidth: '200px' },
  switch: { paddingBottom: '2px' },
});

interface ListConfig {
  title: string;
  description: string;
  category?: IntelligenceCategory;
  flag?: IntelligenceFlag;
  showSeverity?: boolean;
}

/** Filtered list of monitored intelligence items (one category or flag). */
export function IntelligenceItemsPage({
  title,
  description,
  category,
  flag,
  showSeverity,
}: ListConfig) {
  const styles = useStyles();
  const { values, offset, setFilters, setOffset } = useUrlFilters([
    'search',
    'sourceId',
    'domain',
    'changedSince',
    'includeRemoved',
  ] as const);
  const [searchInput, setSearchInput] = useState(values.search);
  const sources = useIntelligenceSources();
  const domains = useKnowledgeDomains();
  const domainNames = domainNameMap(domains.data);
  const changedSince = isIsoDate(values.changedSince) ? values.changedSince : '';
  const items = useIntelligenceItems({
    limit: PAGE_SIZE,
    offset,
    category,
    flag,
    search: values.search || undefined,
    sourceId: values.sourceId || undefined,
    domain: values.domain || undefined,
    changedSince: changedSince ? `${changedSince}T00:00:00.000Z` : undefined,
    includeRemoved: values.includeRemoved === 'true',
  });
  // Only sources that can contain items of this list.
  const sourceOptions = (sources.data ?? []).filter((s) => !category || s.category === category);
  const sourceName = sources.data?.find((s) => s.id === values.sourceId)?.name;
  const filtered = Object.values(values).some(Boolean);

  return (
    <Page>
      <PageHeader title={title} description={description} />
      <Section label={title}>
        <form
          className={styles.filters}
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ search: searchInput.trim() });
          }}
        >
          <Field label="Search">
            <Input
              value={searchInput}
              placeholder="Title, ID or text"
              maxLength={200}
              contentBefore={<SearchRegular />}
              onChange={(_, d) => setSearchInput(d.value)}
            />
          </Field>
          <Button type="submit">Apply</Button>
          <Field label="Source" className={styles.filter}>
            <Dropdown
              value={values.sourceId ? (sourceName ?? 'Unknown source') : 'All sources'}
              selectedOptions={[values.sourceId]}
              onOptionSelect={(_, d) => setFilters({ sourceId: d.optionValue ?? '' })}
            >
              <Option value="">All sources</Option>
              {sourceOptions.map((s) => (
                <Option key={s.id} value={s.id}>
                  {s.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Domain" className={styles.filter}>
            <Dropdown
              value={values.domain ? (domainNames[values.domain] ?? values.domain) : 'All domains'}
              selectedOptions={[values.domain]}
              onOptionSelect={(_, d) => setFilters({ domain: d.optionValue ?? '' })}
            >
              <Option value="">All domains</Option>
              {(domains.data ?? []).map((d) => (
                <Option key={d.key} value={d.key}>
                  {d.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Changed since">
            <Input
              type="date"
              value={values.changedSince}
              onChange={(_, d) => setFilters({ changedSince: d.value })}
            />
          </Field>
          <Switch
            className={styles.switch}
            checked={values.includeRemoved === 'true'}
            label="Include removed items"
            onChange={(_, d) => setFilters({ includeRemoved: d.checked ? 'true' : '' })}
          />
          {filtered && (
            <Button
              appearance="subtle"
              onClick={() => {
                setSearchInput('');
                setFilters({
                  search: '',
                  sourceId: '',
                  domain: '',
                  changedSince: '',
                  includeRemoved: '',
                });
              }}
            >
              Clear filters
            </Button>
          )}
        </form>
        {items.isPending && <LoadingState />}
        {items.isError && (
          <ErrorMessageBar error={items.error} onRetry={() => void items.refetch()} />
        )}
        {items.data && items.data.items.length === 0 && (
          <Text>
            No items found.
            {!filtered &&
              ' Items appear after an administrator has enabled and synchronised the intelligence sources.'}
          </Text>
        )}
        {items.data && items.data.items.length > 0 && (
          <>
            <IntelligenceItemsTable
              items={items.data.items}
              label={title}
              showSeverity={showSeverity}
              domainNames={domainNames}
            />
            <Pager
              offset={offset}
              pageSize={PAGE_SIZE}
              total={items.data.total}
              onChange={setOffset}
            />
          </>
        )}
      </Section>
    </Page>
  );
}

export function MicrosoftUpdatesPage() {
  return (
    <IntelligenceItemsPage
      title="Microsoft updates"
      description="Changes announced by Microsoft, such as Microsoft 365 roadmap items and service updates. Dates are shown as published by the source."
      category="update"
    />
  );
}

export function SecurityAdvisoriesPage() {
  return (
    <IntelligenceItemsPage
      title="Security advisories"
      description="Security updates and advisories published by the Microsoft Security Response Center and other monitored sources."
      category="security-advisory"
      showSeverity
    />
  );
}

export function DeprecationsPage() {
  return (
    <IntelligenceItemsPage
      title="Deprecations"
      description="Items that announce a deprecation or retirement. Check planned dates and assess the impact on your environment."
      flag="deprecation"
    />
  );
}

export function FrameworkUpdatesPage() {
  return (
    <IntelligenceItemsPage
      title="Framework updates"
      description="Changes published for compliance frameworks and benchmarks. Import new framework versions in the Compliance Center."
      category="framework-update"
    />
  );
}
