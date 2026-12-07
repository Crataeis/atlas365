import type { ReactElement, ReactNode } from 'react';
import { FluentProvider, webLightTheme } from '@fluentui/react-components';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderOptions } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { CurrentUser } from '@atlas365/shared-types';
import { CurrentUserContext } from '../components/layout/CurrentUserContext';

/** Test-only render helper wrapping components in the providers the app uses. */
export function renderWithProviders(
  ui: ReactElement,
  {
    route = '/',
    user = null,
    ...options
  }: { route?: string; user?: CurrentUser | null } & Omit<RenderOptions, 'wrapper'> = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <FluentProvider theme={webLightTheme}>
        <QueryClientProvider client={queryClient}>
          <CurrentUserContext.Provider value={user}>
            <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
          </CurrentUserContext.Provider>
        </QueryClientProvider>
      </FluentProvider>
    );
  }
  return { queryClient, ...render(ui, { wrapper: Wrapper, ...options }) };
}
