import type { ReactNode } from 'react';
import { MessageBar, MessageBarBody, MessageBarTitle } from '@fluentui/react-components';
import type { Permission } from '@atlas365/shared-types';
import { Page } from '../common/Page';
import { usePermission } from './CurrentUserContext';

export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const allowed = usePermission(permission);
  if (allowed) return <>{children}</>;
  return (
    <Page>
      <MessageBar intent="warning" layout="multiline">
        <MessageBarBody>
          <MessageBarTitle>Access denied</MessageBarTitle>
          You need the “{permission}” permission to open this page. Contact your Atlas365
          administrator.
        </MessageBarBody>
      </MessageBar>
    </Page>
  );
}
