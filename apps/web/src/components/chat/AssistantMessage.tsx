import type { ReactNode } from 'react';
import {
  Avatar,
  Button,
  Caption1,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwiseRegular,
  BotSparkleRegular,
  CheckmarkRegular,
  CopyRegular,
} from '@fluentui/react-icons';
import type { Message, ResearchActivity } from '@atlas365/shared-types';
import { formatDateTime } from '../../lib/format';
import { SourcesList } from '../citations/SourcesList';
import { VerificationPanel } from '../citations/VerificationPanel';
import { MarkdownContent } from './MarkdownContent';
import { ResearchActivitySection } from './ResearchActivitySection';
import { useCopy } from './useCopy';

export const useAssistantMessageStyles = makeStyles({
  root: { display: 'flex', gap: tokens.spacingHorizontalM, alignItems: 'flex-start' },
  avatar: { flexShrink: 0, marginTop: '2px' },
  card: {
    flexGrow: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusXLarge,
    padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
    boxShadow: tokens.shadow2,
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
    flexWrap: 'wrap',
  },
  timestamp: { color: tokens.colorNeutralForeground3, marginInlineStart: 'auto' },
  empty: { color: tokens.colorNeutralForeground3, fontStyle: 'italic' },
});

export function AssistantFrame({ children, label }: { children: ReactNode; label: string }) {
  const styles = useAssistantMessageStyles();
  return (
    <article className={styles.root} aria-label={label}>
      <Avatar
        className={styles.avatar}
        icon={<BotSparkleRegular />}
        color="brand"
        size={32}
        aria-hidden
      />
      <div className={styles.card}>{children}</div>
    </article>
  );
}

interface Props {
  message: Message;
  canRegenerate: boolean;
  onRegenerate?: () => void;
  liveActivities?: readonly ResearchActivity[];
}

/** A persisted assistant answer with sources, verification and research activity. */
export function AssistantMessage({ message, canRegenerate, onRegenerate, liveActivities }: Props) {
  const styles = useAssistantMessageStyles();
  const [copied, copy] = useCopy();
  return (
    <AssistantFrame label="Assistant answer">
      {message.content ? (
        <MarkdownContent content={message.content} citations={message.citations} />
      ) : (
        message.status !== 'error' && (
          <span className={styles.empty}>No answer text was generated.</span>
        )
      )}
      {message.status === 'stopped' && (
        <MessageBar intent="warning">
          <MessageBarBody>Generation was stopped. The answer may be incomplete.</MessageBarBody>
        </MessageBar>
      )}
      {message.status === 'error' && (
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>The answer could not be completed</MessageBarTitle>
            {message.errorMessage ?? 'An error occurred while generating the answer.'}
          </MessageBarBody>
        </MessageBar>
      )}
      <SourcesList citations={message.citations} />
      {message.verification && <VerificationPanel verification={message.verification} />}
      <ResearchActivitySection
        researchRunId={message.researchRunId}
        liveActivities={liveActivities}
      />
      <div className={styles.footer}>
        {message.content && (
          <Tooltip content={copied ? 'Copied' : 'Copy answer'} relationship="label">
            <Button
              size="small"
              appearance="subtle"
              icon={copied ? <CheckmarkRegular /> : <CopyRegular />}
              onClick={() => copy(message.content)}
            />
          </Tooltip>
        )}
        {canRegenerate && onRegenerate && (
          <Tooltip content="Regenerate answer" relationship="label">
            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowClockwiseRegular />}
              onClick={onRegenerate}
            />
          </Tooltip>
        )}
        <Caption1 className={styles.timestamp}>{formatDateTime(message.createdAt)}</Caption1>
      </div>
    </AssistantFrame>
  );
}
