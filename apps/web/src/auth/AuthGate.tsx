import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
} from '@fluentui/react-components';
import { systemApi } from '../api/system';
import { errorMessage } from '../api/errors';
import { FullPageStatus } from '../components/common/FullPageStatus';
import { canSignOut, initializeAuth, signOut } from './auth';
import { AuthContext, type AuthContextValue } from './AuthContext';

type InitState =
  | { status: 'pending' }
  | { status: 'ready' }
  | { status: 'redirecting' }
  | { status: 'error'; message: string };

/** Loads the public auth configuration, signs the user in when required and renders the app. */
export function AuthGate({ children }: { children: ReactNode }) {
  const config = useQuery({
    queryKey: ['auth-config'],
    queryFn: systemApi.authConfig,
    staleTime: Infinity,
    retry: 1,
  });
  const [init, setInit] = useState<InitState>({ status: 'pending' });

  useEffect(() => {
    if (!config.data) return;
    let cancelled = false;
    initializeAuth(config.data).then(
      (result) => !cancelled && setInit({ status: result }),
      (error: unknown) => !cancelled && setInit({ status: 'error', message: errorMessage(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [config.data]);

  const value = useMemo<AuthContextValue>(
    () => ({
      mode: config.data?.mode ?? 'development',
      canSignOut: init.status === 'ready' && canSignOut(),
      signOut: () => void signOut(),
    }),
    [config.data, init.status],
  );

  if (config.isError || init.status === 'error') {
    return (
      <FullPageStatus>
        <MessageBar intent="error" layout="multiline">
          <MessageBarBody>
            <MessageBarTitle>Atlas365 could not start</MessageBarTitle>
            {config.isError
              ? errorMessage(config.error)
              : init.status === 'error'
                ? init.message
                : null}
          </MessageBarBody>
          <MessageBarActions>
            <Button onClick={() => window.location.reload()}>Retry</Button>
          </MessageBarActions>
        </MessageBar>
      </FullPageStatus>
    );
  }
  if (init.status === 'redirecting')
    return <FullPageStatus spinner label="Redirecting to Microsoft sign-in…" />;
  if (init.status !== 'ready') return <FullPageStatus spinner label="Signing in…" />;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
