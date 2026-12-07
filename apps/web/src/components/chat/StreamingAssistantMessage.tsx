import { Caption1, Spinner, makeStyles, tokens } from '@fluentui/react-components';
import type { ChatStreamState } from '../../hooks/chatStreamReducer';
import { AssistantFrame } from './AssistantMessage';
import { MarkdownContent } from './MarkdownContent';
import { ResearchActivityList } from './ResearchActivityList';

const useStyles = makeStyles({
  status: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForeground3,
  },
  activity: {
    borderLeft: `2px solid ${tokens.colorBrandStroke2}`,
    paddingInlineStart: tokens.spacingHorizontalM,
  },
});

export function streamStatusText(state: ChatStreamState): string {
  switch (state.phase) {
    case 'connecting':
      return 'Sending your question…';
    case 'streaming': {
      if (state.content) return 'Writing the answer…';
      const running = [...state.activities].reverse().find((a) => a.status === 'running');
      return running ? running.label : 'Researching…';
    }
    case 'completed':
      return 'Answer complete.';
    case 'stopped':
      return 'Generation stopped.';
    case 'failed':
      return 'The answer could not be completed.';
    default:
      return '';
  }
}

/** The assistant answer while it is being researched and generated. */
export function StreamingAssistantMessage({ state }: { state: ChatStreamState }) {
  const styles = useStyles();
  const busy = state.phase === 'connecting' || state.phase === 'streaming';
  return (
    <AssistantFrame label="Assistant answer in progress">
      {state.activities.length > 0 && (
        <div className={styles.activity}>
          <ResearchActivityList activities={state.activities} />
        </div>
      )}
      {state.content && <MarkdownContent content={state.content} citations={state.citations} />}
      {busy && (
        <div className={styles.status}>
          <Spinner size="extra-tiny" />
          <Caption1>{streamStatusText(state)}</Caption1>
        </div>
      )}
    </AssistantFrame>
  );
}
