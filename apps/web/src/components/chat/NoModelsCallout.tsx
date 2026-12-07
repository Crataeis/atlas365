import { MessageBar, MessageBarBody, MessageBarTitle } from '@fluentui/react-components';
import { AppLink } from '../common/AppLink';
import { usePermission } from '../layout/CurrentUserContext';

/** Shown when no AI model is usable: chat cannot work until an administrator configures one. */
export function NoModelsCallout() {
  const canManage = usePermission('ai-providers:manage');
  return (
    <MessageBar intent="warning" layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>No AI model is available</MessageBarTitle>
        {canManage ? (
          <>
            Configure an AI provider, approve its data processing and add a chat model in{' '}
            <AppLink to="/settings/ai-providers" inline>
              Settings › AI providers
            </AppLink>
            .
          </>
        ) : (
          'An administrator must configure an AI provider, approve its data processing and add a chat model before the assistant can answer questions.'
        )}
      </MessageBarBody>
    </MessageBar>
  );
}
