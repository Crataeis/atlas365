import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { Portal } from '@fluentui/react-components';
import { AppThemeProvider } from './ThemeContext';

describe('AppThemeProvider', () => {
  it('does not copy its full-height root styles onto the portal layer that sits above the app', () => {
    const { container } = render(
      <AppThemeProvider>
        <Portal>
          <span>popup</span>
        </Portal>
      </AppThemeProvider>,
    );
    const root = container.firstElementChild as HTMLElement;
    const portal = document.querySelector<HTMLElement>('[data-portal-node="true"]');
    expect(portal).not.toBeNull();
    expect(getComputedStyle(root).height).toBe('100%');
    // The portal layer is absolutely positioned above the app; it must not take the root's
    // full height (with the opaque background it would hide the whole page).
    expect(getComputedStyle(portal!).height).not.toBe('100%');
  });
});
