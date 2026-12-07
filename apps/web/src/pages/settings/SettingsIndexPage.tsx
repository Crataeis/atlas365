import { Navigate } from 'react-router';
import { MessageBar, MessageBarBody } from '@fluentui/react-components';
import { settingsEntries } from '../../components/layout/navigationModel';
import { usePermissions } from '../../components/layout/CurrentUserContext';
import { Page } from '../../components/common/Page';

/** `/settings` redirects to the first settings page the user may open. */
export function SettingsIndexPage() {
  const first = settingsEntries(usePermissions())[0];
  if (first) return <Navigate to={first.path} replace />;
  return (
    <Page>
      <MessageBar intent="warning">
        <MessageBarBody>You do not have permission to manage any settings.</MessageBarBody>
      </MessageBar>
    </Page>
  );
}
