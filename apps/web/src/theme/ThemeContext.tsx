import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  FluentProvider,
  makeStaticStyles,
  makeStyles,
  tokens,
  webDarkTheme,
  webLightTheme,
} from '@fluentui/react-components';
import { readStorage, writeStorage } from '../lib/storage';
import { useMediaQuery } from '../lib/useMediaQuery';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'atlas365.theme';

interface ThemeContextValue {
  mode: ThemeMode;
  toggle: () => void;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  toggle: () => undefined,
  setMode: () => undefined,
});

export function useThemeMode(): ThemeContextValue {
  return useContext(ThemeContext);
}

const useStaticStyles = makeStaticStyles({
  'html, body, #root': { height: '100%', margin: 0, padding: 0 },
  body: { overflow: 'hidden' },
  // Fluent tables default to fixed, equal-width columns, which squeezes titles next to short
  // columns. Size columns by content instead; long words and URLs wrap rather than overflow.
  // `table.` raises specificity above Fluent's own single-class rule.
  'table.fui-Table': { tableLayout: 'auto' },
  // break-word (not anywhere): whole words still set the minimum column width.
  '.fui-TableCell, .fui-TableHeaderCell': { overflowWrap: 'break-word' },
  // Action buttons keep their label on one line.
  '.fui-TableCell .fui-Button': { whiteSpace: 'nowrap' },
});

/** Narrow screens: tables scroll sideways inside their card instead of widening the page. */
const useResponsiveTableStyles = makeStaticStyles(`
@media (max-width: 900px) {
  table.fui-Table { display: block; overflow-x: auto; }
  table.fui-Table .fui-TableHeaderCell:first-child,
  table.fui-Table .fui-TableCell:first-child { min-width: 200px; }
}
`);

const useStyles = makeStyles({
  root: {
    height: '100%',
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground1,
  },
});

function readStoredMode(): ThemeMode | null {
  const stored = readStorage(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : null;
}

/** Fluent theme provider with a light/dark toggle that defaults to the OS preference. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  useStaticStyles();
  useResponsiveTableStyles();
  const styles = useStyles();
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  const [explicit, setExplicit] = useState<ThemeMode | null>(readStoredMode);
  const mode: ThemeMode = explicit ?? (prefersDark ? 'dark' : 'light');

  const setMode = useCallback((next: ThemeMode) => {
    setExplicit(next);
    writeStorage(STORAGE_KEY, next);
  }, []);
  const toggle = useCallback(() => setMode(mode === 'dark' ? 'light' : 'dark'), [mode, setMode]);
  const value = useMemo(() => ({ mode, toggle, setMode }), [mode, toggle, setMode]);

  return (
    <ThemeContext.Provider value={value}>
      <FluentProvider
        theme={mode === 'dark' ? webDarkTheme : webLightTheme}
        className={styles.root}
        // The root class (full height, opaque background) must not reach Fluent's portal layer:
        // that layer sits above the app (z-index 1000000) and would cover the whole page.
        // Theme tokens still reach portals through the provider's theme class.
        applyStylesToPortals={false}
      >
        {children}
      </FluentProvider>
    </ThemeContext.Provider>
  );
}
