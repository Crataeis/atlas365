import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';
import { DismissRegular } from '@fluentui/react-icons';
import { ApiError, errorMessage } from '../../api/errors';

interface Props {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}

/** Shows an API (or any) error, including the correlation ID for support when available. */
export function ErrorMessageBar({ error, title, onRetry, onDismiss, className }: Props) {
  if (!error) return null;
  const correlationId = error instanceof ApiError ? error.correlationId : null;
  const messages = error instanceof ApiError ? error.messages : [errorMessage(error)];
  return (
    <MessageBar intent="error" layout="multiline" className={className}>
      <MessageBarBody>
        {title && <MessageBarTitle>{title}</MessageBarTitle>}
        {messages.length === 1 ? (
          messages[0]
        ) : (
          <ul style={{ margin: 0, paddingInlineStart: '1.2em' }}>
            {messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        {correlationId && (
          <div style={{ opacity: 0.8, fontSize: '0.85em' }}>Correlation ID: {correlationId}</div>
        )}
      </MessageBarBody>
      {(onRetry || onDismiss) && (
        <MessageBarActions
          containerAction={
            onDismiss ? (
              <Button
                aria-label="Dismiss"
                appearance="transparent"
                icon={<DismissRegular />}
                onClick={onDismiss}
              />
            ) : undefined
          }
        >
          {onRetry && <Button onClick={onRetry}>Retry</Button>}
        </MessageBarActions>
      )}
    </MessageBar>
  );
}
