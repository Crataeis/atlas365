import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Caption1,
  Card,
  CardHeader,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ChatAddRegular } from '@fluentui/react-icons';
import type { ComponentHealth, Overview } from '@atlas365/shared-types';
import { ErrorMessageBar } from '../components/common/ErrorMessageBar';
import { LoadingState } from '../components/common/LoadingState';
import { Page } from '../components/common/Page';
import { PageHeader, SectionHeader } from '../components/common/PageHeader';
import { useOverview } from '../hooks/useSystem';
import { EMPTY, formatCurrency, formatDateTime, formatDuration, formatNumber } from '../lib/format';

const useStyles = makeStyles({
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: tokens.spacingHorizontalL,
    marginBottom: tokens.spacingVerticalXXL,
  },
  card: { height: '100%' },
  detail: { color: tokens.colorNeutralForeground2 },
  checked: { color: tokens.colorNeutralForeground3 },
  statValue: {
    fontSize: tokens.fontSizeHero700,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: tokens.lineHeightHero700,
  },
  statLabel: { color: tokens.colorNeutralForeground3 },
  footer: { color: tokens.colorNeutralForeground3 },
});

const HEALTH_META: Record<
  ComponentHealth['status'],
  { label: string; color: 'success' | 'warning' | 'danger' | 'subtle' }
> = {
  ok: { label: 'Healthy', color: 'success' },
  degraded: { label: 'Degraded', color: 'warning' },
  down: { label: 'Unavailable', color: 'danger' },
  not_configured: { label: 'Not configured', color: 'subtle' },
};

function HealthCard({ component }: { component: ComponentHealth }) {
  const styles = useStyles();
  const meta = HEALTH_META[component.status];
  return (
    <Card className={styles.card}>
      <CardHeader
        header={<Text weight="semibold">{component.name}</Text>}
        action={
          <Badge appearance="tint" color={meta.color}>
            {meta.label}
          </Badge>
        }
      />
      {component.detail && (
        <Text size={200} className={styles.detail}>
          {component.detail}
        </Text>
      )}
      <Caption1 className={styles.checked}>Checked {formatDateTime(component.checkedAt)}</Caption1>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <Card className={styles.card}>
      <Caption1 className={styles.statLabel}>{label}</Caption1>
      <span className={styles.statValue}>{value}</span>
    </Card>
  );
}

function UsageStats({ stats }: { stats: NonNullable<Overview['stats']> }) {
  const styles = useStyles();
  return (
    <div className={styles.grid}>
      <Stat label="Conversations" value={formatNumber(stats.conversations)} />
      <Stat label="Messages" value={formatNumber(stats.messages)} />
      <Stat label="Research runs" value={formatNumber(stats.researchRuns)} />
      <Stat
        label="Tool executions (failed)"
        value={`${formatNumber(stats.toolExecutions)} (${formatNumber(stats.failedToolExecutions)})`}
      />
      <Stat
        label="Citation validation failures"
        value={formatNumber(stats.citationValidationFailures)}
      />
      <Stat
        label="Average response time"
        value={stats.averageResponseMs === null ? EMPTY : formatDuration(stats.averageResponseMs)}
      />
      <Stat
        label="Tokens, last 30 days (input / output)"
        value={`${formatNumber(stats.tokensLast30Days.input)} / ${formatNumber(stats.tokensLast30Days.output)}`}
      />
      <Stat
        label="Estimated cost, last 30 days"
        value={formatCurrency(stats.estimatedCostLast30Days)}
      />
    </div>
  );
}

export function OverviewPage() {
  const styles = useStyles();
  const navigate = useNavigate();
  const overview = useOverview();
  return (
    <Page>
      <PageHeader
        title="Overview"
        description="Health of the Atlas365 platform components and usage of the AI research assistant."
        actions={
          <Button
            appearance="primary"
            icon={<ChatAddRegular />}
            onClick={() => void navigate('/assistant')}
          >
            New conversation
          </Button>
        }
      />
      {overview.isPending && <LoadingState />}
      {overview.isError && (
        <ErrorMessageBar
          error={overview.error}
          title="The overview could not be loaded"
          onRetry={() => void overview.refetch()}
        />
      )}
      {overview.data && (
        <>
          <SectionHeader title="Component health" />
          {overview.data.components.length === 0 ? (
            <Text>No components reported.</Text>
          ) : (
            <div className={styles.grid}>
              {overview.data.components.map((c) => (
                <HealthCard key={c.name} component={c} />
              ))}
            </div>
          )}
          {overview.data.stats && (
            <>
              <SectionHeader title="Usage" />
              <UsageStats stats={overview.data.stats} />
            </>
          )}
          <Caption1 className={styles.footer}>
            Version {overview.data.version} · Environment {overview.data.environment}
          </Caption1>
        </>
      )}
    </Page>
  );
}
