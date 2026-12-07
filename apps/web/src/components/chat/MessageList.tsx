import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Body1, Subtitle1, makeStyles, tokens } from '@fluentui/react-components';
import type { ResearchActivity } from '@atlas365/shared-types';
import type { ChatStreamState } from '../../hooks/chatStreamReducer';
import type { DisplayItem } from '../../hooks/displayItems';
import { AssistantMessage } from './AssistantMessage';
import { StreamingAssistantMessage } from './StreamingAssistantMessage';
import { UserMessage } from './UserMessage';

const useStyles = makeStyles({
  scroller: { flexGrow: 1, overflowY: 'auto', minHeight: 0 },
  column: {
    maxWidth: '920px',
    marginInline: 'auto',
    padding: `${tokens.spacingVerticalL} ${tokens.spacingHorizontalL}`,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalL,
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    alignItems: 'center',
    textAlign: 'center',
    paddingBlock: '10vh',
    color: tokens.colorNeutralForeground3,
  },
});

interface Props {
  items: DisplayItem[];
  stream: ChatStreamState;
  liveActivities: Readonly<Record<string, ResearchActivity[]>>;
  canRegenerate: boolean;
  onRegenerate: (assistantMessageId: string) => void;
  /** Changes whenever the user sends a message: scrolls back to the bottom. */
  scrollKey: number;
}

const STICKY_THRESHOLD_PX = 80;

/** Scrollable message history; auto-scrolls while streaming unless the user scrolled up. */
export function MessageList({
  items,
  stream,
  liveActivities,
  canRegenerate,
  onRegenerate,
  scrollKey,
}: Props) {
  const styles = useStyles();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD_PX;
  }, []);

  useEffect(() => {
    stickRef.current = true;
  }, [scrollKey]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [items, stream.content, stream.activities, scrollKey]);

  const lastAssistantId = [...items]
    .reverse()
    .find((i) => i.kind === 'message' && i.message.role === 'assistant');

  return (
    <div
      ref={scrollerRef}
      className={styles.scroller}
      onScroll={onScroll}
      role="region"
      aria-label="Messages"
      tabIndex={0}
    >
      <div className={styles.column}>
        {items.length === 0 && (
          <div className={styles.empty}>
            <Subtitle1 as="h2">Ask a Microsoft 365 question</Subtitle1>
            <Body1>
              Answers are researched in the configured knowledge sources and every statement is
              linked to its evidence.
            </Body1>
          </div>
        )}
        {items.map((item) => {
          if (item.kind === 'pending-user') {
            return (
              <UserMessage
                key={item.key}
                content={item.content}
                attachments={item.attachments}
                pending
              />
            );
          }
          if (item.kind === 'streaming')
            return <StreamingAssistantMessage key={item.key} state={stream} />;
          const { message } = item;
          if (message.role === 'user') {
            return (
              <UserMessage
                key={item.key}
                content={message.content}
                attachments={message.attachments}
              />
            );
          }
          return (
            <AssistantMessage
              key={item.key}
              message={message}
              liveActivities={liveActivities[message.id]}
              canRegenerate={canRegenerate && lastAssistantId === item}
              onRegenerate={() => onRegenerate(message.id)}
            />
          );
        })}
      </div>
    </div>
  );
}
