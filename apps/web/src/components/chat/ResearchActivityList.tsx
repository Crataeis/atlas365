import { Caption1, Spinner, makeStyles, tokens } from '@fluentui/react-components';
import { CheckmarkCircleFilled, DismissCircleFilled, InfoRegular } from '@fluentui/react-icons';
import type { ActivityStatus, ResearchActivity } from '@atlas365/shared-types';
import { formatDuration } from '../../lib/format';

const useStyles = makeStyles({
  list: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  item: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-start',
    fontSize: tokens.fontSizeBase200,
  },
  icon: {
    display: 'inline-flex',
    width: '16px',
    height: '20px',
    alignItems: 'center',
    flexShrink: 0,
    fontSize: '16px',
  },
  completed: { color: tokens.colorPaletteGreenForeground1 },
  failed: { color: tokens.colorPaletteRedForeground1 },
  skipped: { color: tokens.colorNeutralForeground3 },
  text: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  label: { overflowWrap: 'anywhere' },
  detail: { color: tokens.colorNeutralForeground3, overflowWrap: 'anywhere' },
});

const STATUS_TEXT: Record<ActivityStatus, string> = {
  running: 'In progress',
  completed: 'Completed',
  failed: 'Failed',
  skipped: 'Skipped',
};

function duration(activity: ResearchActivity): string | null {
  if (!activity.finishedAt) return null;
  const ms = new Date(activity.finishedAt).getTime() - new Date(activity.startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? formatDuration(ms) : null;
}

function StatusIcon({ status }: { status: ActivityStatus }) {
  const styles = useStyles();
  switch (status) {
    case 'running':
      return <Spinner size="extra-tiny" aria-label={STATUS_TEXT.running} />;
    case 'completed':
      return (
        <CheckmarkCircleFilled className={styles.completed} aria-label={STATUS_TEXT.completed} />
      );
    case 'failed':
      return <DismissCircleFilled className={styles.failed} aria-label={STATUS_TEXT.failed} />;
    case 'skipped':
      return <InfoRegular className={styles.skipped} aria-label={STATUS_TEXT.skipped} />;
  }
}

/** Research steps exactly as reported by the server. */
export function ResearchActivityList({ activities }: { activities: readonly ResearchActivity[] }) {
  const styles = useStyles();
  return (
    <ul className={styles.list} aria-label="Research activity">
      {activities.map((activity) => {
        const took = duration(activity);
        const source = [activity.toolName, activity.serverName].filter(Boolean).join(' · ');
        return (
          <li key={activity.id} className={styles.item} data-status={activity.status}>
            <span className={styles.icon}>
              <StatusIcon status={activity.status} />
            </span>
            <span className={styles.text}>
              <span className={styles.label}>{activity.label}</span>
              {(activity.detail || source || took) && (
                <Caption1 className={styles.detail}>
                  {[activity.detail, source, took].filter(Boolean).join(' — ')}
                </Caption1>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
