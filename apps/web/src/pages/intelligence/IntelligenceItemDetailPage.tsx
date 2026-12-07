import { useState } from 'react';
import { useParams } from 'react-router';
import {
  Badge,
  Button,
  Link,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowLeftRegular, OpenRegular, SparkleRegular } from '@fluentui/react-icons';
import type { Citation, IntelligenceItemDetail } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { MarkdownContent } from '../../components/chat/MarkdownContent';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { FactList } from '../../components/common/FactList';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { CitationContext } from '../../components/citations/CitationContext';
import { SourcePanel } from '../../components/citations/SourcePanel';
import { isSafeHttpUrl } from '../../components/citations/citationMeta';
import { ImpactAssessmentCard } from '../../components/intelligence/ImpactAssessmentCard';
import { VersionBadge, domainNameMap } from '../../components/intelligence/IntelligenceItemsTable';
import { VersionHistory } from '../../components/intelligence/VersionHistory';
import {
  CATEGORY_LABELS,
  ItemBadges,
  NotProvided,
  SeverityBadge,
} from '../../components/intelligence/intelligenceMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import { useGenerateAssessment, useIntelligenceItem } from '../../hooks/useIntelligence';
import { useKnowledgeDomains } from '../../hooks/useKnowledge';
import { EMPTY, formatDateTime } from '../../lib/format';

const useStyles = makeStyles({
  back: { marginBottom: tokens.spacingVerticalS },
  summary: { marginBottom: tokens.spacingVerticalM },
  badges: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    flexWrap: 'wrap',
    alignItems: 'center',
    marginBottom: tokens.spacingVerticalM,
  },
  assessments: { display: 'flex', flexDirection: 'column', gap: tokens.spacingVerticalM },
  progress: { marginBottom: tokens.spacingVerticalM },
  mono: { fontFamily: tokens.fontFamilyMonospace, fontSize: tokens.fontSizeBase200 },
});

function sourceDate(value: string | null) {
  return value ? formatDateTime(value) : <NotProvided />;
}

function ItemDetails({ item }: { item: IntelligenceItemDetail }) {
  const styles = useStyles();
  const domains = useKnowledgeDomains();
  const names = domainNameMap(domains.data);
  return (
    <>
      <Section label="Item">
        <div className={styles.badges}>
          <Badge appearance="outline" color="informative">
            {CATEGORY_LABELS[item.category]}
          </Badge>
          {item.severity && <SeverityBadge severity={item.severity} />}
          <ItemBadges item={item} />
          <VersionBadge version={item.version} />
          {item.removedAt && (
            <Badge appearance="outline" color="danger">
              Removed from source on {formatDateTime(item.removedAt)}
            </Badge>
          )}
        </div>
        {item.summary && (
          // Source text (Markdown from Microsoft Learn); rendered without raw HTML, http(s) links only.
          <div className={styles.summary}>
            <MarkdownContent content={item.summary} />
          </div>
        )}
        <FactList
          label="Item properties"
          facts={[
            { label: 'Source', value: item.sourceName },
            { label: 'Identifier', value: <span className={styles.mono}>{item.externalId}</span> },
            { label: 'Status', value: item.status ?? EMPTY },
            {
              label: 'Release phase',
              value: item.releasePhases.length ? item.releasePhases.join(', ') : EMPTY,
            },
            { label: 'Products', value: item.products.length ? item.products.join(', ') : EMPTY },
            {
              label: 'Matched domains',
              value: item.domains.length
                ? item.domains.map((d) => names[d] ?? d).join(', ')
                : EMPTY,
            },
            { label: 'Planned', value: item.plannedDate ?? <NotProvided /> },
            {
              label: 'Original source',
              value:
                item.url && isSafeHttpUrl(item.url) ? (
                  <Link href={item.url} target="_blank" rel="noopener noreferrer">
                    Open at {item.sourceName} <OpenRegular aria-hidden />
                  </Link>
                ) : (
                  <NotProvided />
                ),
            },
          ]}
        />
      </Section>
      <Section label="Dates">
        <SectionHeader title="Dates" />
        <FactList
          label="Dates"
          facts={[
            { label: 'Published (source)', value: sourceDate(item.publishedAt) },
            { label: 'Last modified (source)', value: sourceDate(item.modifiedAt) },
            { label: 'First seen (Atlas365)', value: formatDateTime(item.firstSeenAt) },
            { label: 'Last seen (Atlas365)', value: formatDateTime(item.lastSeenAt) },
          ]}
        />
      </Section>
      <Section label="Version history">
        <SectionHeader title="Version history" />
        <VersionHistory versions={item.versions} />
      </Section>
    </>
  );
}

function Assessments({ item }: { item: IntelligenceItemDetail }) {
  const styles = useStyles();
  const canGenerate = usePermission('assistant:use');
  const generate = useGenerateAssessment();
  const assessments = [...item.assessments].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <Section label="Impact assessments">
      <SectionHeader
        title="Impact assessments"
        actions={
          canGenerate ? (
            <Button
              appearance="primary"
              icon={generate.isPending ? <Spinner size="tiny" /> : <SparkleRegular />}
              disabled={generate.isPending}
              onClick={() => generate.mutate(item.id)}
            >
              Generate impact assessment
            </Button>
          ) : undefined
        }
      />
      {generate.isPending && (
        <MessageBar intent="info" layout="multiline" className={styles.progress}>
          <MessageBarBody>
            <MessageBarTitle>Generating impact assessment…</MessageBarTitle>
            The assistant is researching this item and its impact on your environment. This can take
            one to two minutes; keep this page open.
          </MessageBarBody>
        </MessageBar>
      )}
      {generate.isError && (
        <ErrorMessageBar
          error={generate.error}
          title="The impact assessment could not be generated"
          className={styles.progress}
          onDismiss={() => generate.reset()}
        />
      )}
      {assessments.length === 0 ? (
        <Text>No impact assessment has been generated for this item.</Text>
      ) : (
        <div className={styles.assessments}>
          {assessments.map((a) => (
            <ImpactAssessmentCard key={a.id} assessment={a} />
          ))}
        </div>
      )}
    </Section>
  );
}

export function IntelligenceItemDetailPage() {
  const styles = useStyles();
  const { id = '' } = useParams();
  const item = useIntelligenceItem(id);
  const [openCitation, setOpenCitation] = useState<Citation | null>(null);

  return (
    <CitationContext.Provider value={{ openCitation: setOpenCitation }}>
      <Page>
        <div className={styles.back}>
          <AppLink to="/intelligence">
            <ArrowLeftRegular /> Intelligence Center
          </AppLink>
        </div>
        {item.isPending && <LoadingState />}
        {item.isError && <ErrorMessageBar error={item.error} onRetry={() => void item.refetch()} />}
        {item.data && (
          <>
            <PageHeader title={item.data.title} description={item.data.sourceName} />
            <ItemDetails item={item.data} />
            <Assessments item={item.data} />
          </>
        )}
      </Page>
      <SourcePanel citation={openCitation} onClose={() => setOpenCitation(null)} />
    </CitationContext.Provider>
  );
}
