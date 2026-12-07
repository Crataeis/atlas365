import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import {
  Button,
  DrawerBody,
  OverlayDrawer,
  Subtitle2,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { PanelLeftExpandRegular } from '@fluentui/react-icons';
import type { Citation } from '@atlas365/shared-types';
import { ApiError } from '../api/errors';
import { CitationContext } from '../components/citations/CitationContext';
import { SourcePanel } from '../components/citations/SourcePanel';
import { Composer } from '../components/chat/Composer';
import { ConversationSidebar } from '../components/chat/ConversationSidebar';
import { MessageList } from '../components/chat/MessageList';
import { NoModelsCallout } from '../components/chat/NoModelsCallout';
import { streamStatusText } from '../components/chat/StreamingAssistantMessage';
import { ErrorMessageBar } from '../components/common/ErrorMessageBar';
import { LoadingState } from '../components/common/LoadingState';
import { useAssistantSession } from '../hooks/useAssistantSession';
import { NARROW_QUERY, useMediaQuery } from '../lib/useMediaQuery';

const useStyles = makeStyles({
  root: { display: 'flex', height: '100%', minHeight: 0 },
  sidebar: {
    width: '280px',
    flexShrink: 0,
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  main: { flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    minHeight: '44px',
    boxSizing: 'border-box',
  },
  title: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  bars: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL} 0`,
    maxWidth: '920px',
    width: '100%',
    marginInline: 'auto',
    boxSizing: 'border-box',
  },
  srOnly: {
    position: 'absolute',
    width: '1px',
    height: '1px',
    overflow: 'hidden',
    clip: 'rect(0 0 0 0)',
    whiteSpace: 'nowrap',
  },
  center: { padding: tokens.spacingHorizontalL },
});

export function AssistantPage() {
  const styles = useStyles();
  const { conversationId } = useParams();
  const narrow = useMediaQuery(NARROW_QUERY);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openCitation, setOpenCitation] = useState<Citation | null>(null);
  const session = useAssistantSession(conversationId);
  const { chat, conversation } = session;
  const citationContext = { openCitation: useCallback((c: Citation) => setOpenCitation(c), []) };

  const notFound = conversation.error instanceof ApiError && conversation.error.status === 404;
  const streamHere = !!conversationId && chat.state.conversationId === conversationId;
  const streamingHere = chat.isActive && streamHere;
  const sendDisabledReason = session.noModels
    ? 'No AI model is available.'
    : chat.isActive && !streamingHere
      ? 'Another answer is still being generated.'
      : notFound
        ? 'This conversation does not exist.'
        : null;
  const title = conversationId ? (conversation.data?.title ?? 'Conversation') : 'New conversation';
  const showStreamError = streamHere && chat.state.error !== null;

  const sidebar = (
    <ConversationSidebar activeId={conversationId} onNavigate={() => setSidebarOpen(false)} />
  );

  return (
    <CitationContext.Provider value={citationContext}>
      <div className={styles.root}>
        {narrow ? (
          <OverlayDrawer
            open={sidebarOpen}
            onOpenChange={(_, d) => setSidebarOpen(d.open)}
            aria-label="Conversations"
          >
            <DrawerBody style={{ padding: 0 }}>{sidebar}</DrawerBody>
          </OverlayDrawer>
        ) : (
          <aside className={styles.sidebar}>{sidebar}</aside>
        )}
        <section className={styles.main} aria-label="Conversation">
          <div className={styles.header}>
            {narrow && (
              <Button
                appearance="subtle"
                icon={<PanelLeftExpandRegular />}
                aria-label="Show conversations"
                onClick={() => setSidebarOpen(true)}
              />
            )}
            <Subtitle2 as="h1" className={styles.title}>
              {title}
            </Subtitle2>
          </div>
          <div role="status" aria-live="polite" className={styles.srOnly}>
            {streamHere ? streamStatusText(chat.state) : ''}
          </div>

          <div className={styles.bars}>
            {session.noModels && <NoModelsCallout />}
            {!!session.models.error && (
              <ErrorMessageBar error={session.models.error} title="Models could not be loaded" />
            )}
            {!!session.profiles.error && (
              <ErrorMessageBar
                error={session.profiles.error}
                title="Assistant modes could not be loaded"
              />
            )}
            {conversation.isError && (
              <ErrorMessageBar
                error={conversation.error}
                title={notFound ? 'Conversation not found' : 'The conversation could not be loaded'}
                onRetry={notFound ? undefined : () => void conversation.refetch()}
              />
            )}
            {!!session.actionError && (
              <ErrorMessageBar error={session.actionError} onDismiss={session.dismissActionError} />
            )}
            {showStreamError && chat.state.error && (
              <ErrorMessageBar
                error={
                  new ApiError(chat.state.error.status ?? 0, chat.state.error.code ?? 'Error', [
                    chat.state.error.message,
                  ])
                }
                title="The answer could not be generated"
                onDismiss={chat.dismissError}
              />
            )}
          </div>

          {conversationId && conversation.isPending ? (
            <div className={styles.center}>
              <LoadingState label="Loading conversation…" />
            </div>
          ) : (
            <MessageList
              items={session.items}
              stream={chat.state}
              liveActivities={chat.liveActivities}
              canRegenerate={!chat.isActive && !session.noModels}
              onRegenerate={session.regenerate}
              scrollKey={session.scrollKey}
            />
          )}

          <Composer
            key={session.composerKey}
            profiles={session.profiles.data ?? []}
            models={session.models.data ?? []}
            profileKey={session.profileKey}
            modelId={session.modelId}
            onProfileChange={session.changeProfile}
            onModelChange={session.changeModel}
            selectorsDisabled={session.selectorsBusy || chat.isActive || notFound}
            streaming={streamingHere}
            sendDisabledReason={sendDisabledReason}
            onSend={session.send}
            onStop={chat.stop}
            uploadAttachment={session.uploadAttachment}
          />
        </section>
        <SourcePanel citation={openCitation} onClose={() => setOpenCitation(null)} />
      </div>
    </CitationContext.Provider>
  );
}
