import { useId, useState } from 'react';
import {
  Button,
  Caption1,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ChevronDownRegular, ChevronRightRegular } from '@fluentui/react-icons';
import type { ResearchActivity } from '@atlas365/shared-types';
import { useResearchRun } from '../../hooks/useConversations';
import { formatDuration, formatNumber } from '../../lib/format';
import { ErrorMessageBar } from '../common/ErrorMessageBar';
import { LoadingState } from '../common/LoadingState';
import { ResearchActivityList } from './ResearchActivityList';

const useStyles = makeStyles({
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    paddingInlineStart: tokens.spacingHorizontalL,
    paddingBlock: tokens.spacingVerticalXS,
  },
  toggle: { alignSelf: 'flex-start', paddingInline: 0, minWidth: 0 },
  meta: { color: tokens.colorNeutralForeground3 },
});

interface Props {
  researchRunId: string | null;
  /** Activities captured live during streaming; avoids a refetch right after completion. */
  liveActivities?: readonly ResearchActivity[];
}

/** Collapsible "Research activity (N steps)" section; lazily loads the research run when expanded. */
export function ResearchActivitySection({ researchRunId, liveActivities }: Props) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const hasLive = !!liveActivities && liveActivities.length > 0;
  const run = useResearchRun(researchRunId, expanded);
  const activities = run.data?.activities ?? (hasLive ? liveActivities : undefined);

  if (!researchRunId && !hasLive) return null;
  const label = activities
    ? `Research activity (${activities.length} step${activities.length === 1 ? '' : 's'})`
    : 'Research activity';

  return (
    <div>
      <Button
        appearance="transparent"
        size="small"
        className={styles.toggle}
        icon={expanded ? <ChevronDownRegular /> : <ChevronRightRegular />}
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((v) => !v)}
      >
        {label}
      </Button>
      {expanded && (
        <div id={bodyId} className={styles.body}>
          {run.isLoading && !activities && <LoadingState label="Loading research activity…" />}
          {run.isError && !activities && (
            <ErrorMessageBar error={run.error} onRetry={() => void run.refetch()} />
          )}
          {activities && activities.length === 0 && (
            <Caption1 className={styles.meta}>No research steps were recorded.</Caption1>
          )}
          {activities && activities.length > 0 && <ResearchActivityList activities={activities} />}
          {run.data && (
            <Caption1 className={styles.meta}>
              Run {run.data.status} · {formatDuration(run.data.durationMs)}
              {run.data.tokenUsage &&
                ` · ${formatNumber(run.data.tokenUsage.inputTokens)} input / ${formatNumber(run.data.tokenUsage.outputTokens)} output tokens`}
            </Caption1>
          )}
          {run.data && run.data.toolExecutions.length > 0 && (
            <Table size="extra-small" aria-label="Tool executions">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Tool</TableHeaderCell>
                  <TableHeaderCell>Server</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Duration</TableHeaderCell>
                  <TableHeaderCell>Results</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {run.data.toolExecutions.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.toolName}</TableCell>
                    <TableCell>{t.serverName}</TableCell>
                    <TableCell title={t.error ?? undefined}>{t.status}</TableCell>
                    <TableCell>{formatDuration(t.durationMs)}</TableCell>
                    <TableCell>{formatNumber(t.resultCount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </div>
  );
}
