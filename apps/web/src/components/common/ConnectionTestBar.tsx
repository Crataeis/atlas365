import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import type { ConnectionTestResult } from '@atlas365/shared-types';
import { formatDuration } from '../../lib/format';

/** Displays the result of a provider/model/MCP server connection test. */
export function ConnectionTestBar({
  subject,
  result,
  onDismiss,
}: {
  subject: string;
  result: ConnectionTestResult;
  onDismiss: () => void;
}) {
  return (
    <MessageBar intent={result.ok ? 'success' : 'error'} layout="multiline">
      <MessageBarBody>
        <MessageBarTitle>
          {result.ok ? 'Connection succeeded' : 'Connection failed'}: {subject}
        </MessageBarTitle>
        {result.message} ({formatDuration(result.durationMs)})
      </MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button
            aria-label="Dismiss"
            appearance="transparent"
            icon={<DismissRegular />}
            onClick={onDismiss}
          />
        }
      />
    </MessageBar>
  );
}
