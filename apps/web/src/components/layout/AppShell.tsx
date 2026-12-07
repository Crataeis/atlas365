import { useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Toaster, makeStyles, tokens } from '@fluentui/react-components';
import { useCurrentUser } from '../../hooks/useSystem';
import { NARROW_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import { ErrorMessageBar } from '../common/ErrorMessageBar';
import { FullPageStatus } from '../common/FullPageStatus';
import { TOASTER_ID } from '../common/notify';
import { AppNavigation } from './AppNavigation';
import { TopBar } from './TopBar';
import { CurrentUserContext } from './CurrentUserContext';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', height: '100%' },
  body: { display: 'flex', flexGrow: 1, minHeight: 0 },
  main: {
    flexGrow: 1,
    minWidth: 0,
    overflowY: 'auto',
    backgroundColor: tokens.colorNeutralBackground2,
    display: 'flex',
    flexDirection: 'column',
  },
  skip: {
    position: 'absolute',
    left: '-10000px',
    ':focus': { left: tokens.spacingHorizontalM, top: tokens.spacingVerticalS, zIndex: 1000 },
  },
});

export function AppShell() {
  const styles = useStyles();
  const me = useCurrentUser();
  const narrow = useMediaQuery(NARROW_QUERY);
  const location = useLocation();
  // The navigation drawer is opened "at" a path, so it closes automatically after navigating.
  const [navOpenAt, setNavOpenAt] = useState<string | null>(null);
  const navOpen = navOpenAt === location.pathname;
  const setNavOpen = (open: boolean) => setNavOpenAt(open ? location.pathname : null);

  if (me.isPending) return <FullPageStatus spinner label="Loading your profile…" />;
  if (me.isError) {
    return (
      <FullPageStatus>
        <ErrorMessageBar
          error={me.error}
          title="Your profile could not be loaded"
          onRetry={() => void me.refetch()}
        />
      </FullPageStatus>
    );
  }

  return (
    <CurrentUserContext.Provider value={me.data}>
      <div className={styles.root}>
        <a href="#main-content" className={styles.skip}>
          Skip to main content
        </a>
        <TopBar user={me.data} showMenuButton={narrow} onMenuClick={() => setNavOpen(true)} />
        <div className={styles.body}>
          <AppNavigation
            permissions={me.data.permissions}
            type={narrow ? 'overlay' : 'inline'}
            open={narrow ? navOpen : true}
            onOpenChange={setNavOpen}
          />
          <main id="main-content" className={styles.main} tabIndex={-1}>
            <Outlet />
          </main>
        </div>
        <Toaster toasterId={TOASTER_ID} position="top-end" />
      </div>
    </CurrentUserContext.Provider>
  );
}
