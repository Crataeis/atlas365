import type { Attachment, Message } from '@atlas365/shared-types';
import { isStreamActive, type ChatStreamState } from './chatStreamReducer';

export type DisplayItem =
  | { kind: 'message'; key: string; message: Message }
  | { kind: 'pending-user'; key: string; content: string; attachments: Attachment[] }
  | { kind: 'streaming'; key: string };

/**
 * Combines the persisted conversation messages with the in-flight stream for display.
 * The stream overlay is shown until its persisted messages are part of the conversation.
 */
export function buildDisplayItems(
  persisted: readonly Message[],
  stream: ChatStreamState,
  conversationId: string | undefined,
): DisplayItem[] {
  const overlay =
    !!conversationId &&
    stream.conversationId === conversationId &&
    (isStreamActive(stream.phase) || stream.phase === 'completed' || stream.phase === 'stopped');
  const persistedIds = new Set(persisted.map((m) => m.id));
  const items: DisplayItem[] = persisted
    .filter((m) => !(overlay && m.id === stream.supersededMessageId))
    .map((message) => ({ kind: 'message', key: message.id, message }));
  if (!overlay) return items;

  if (stream.userMessage) {
    if (!persistedIds.has(stream.userMessage.id)) {
      items.push({ kind: 'message', key: stream.userMessage.id, message: stream.userMessage });
    }
  } else if (stream.pendingContent !== null) {
    items.push({
      kind: 'pending-user',
      key: 'pending-user',
      content: stream.pendingContent,
      attachments: stream.pendingAttachments,
    });
  }
  if (!stream.assistantMessageId || !persistedIds.has(stream.assistantMessageId)) {
    items.push({ kind: 'streaming', key: stream.assistantMessageId ?? 'streaming' });
  }
  return items;
}
