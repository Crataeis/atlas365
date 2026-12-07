import {
  Avatar,
  Badge,
  Button,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { Hamburger } from '@fluentui/react-components';
import { SignOutRegular, WeatherMoonRegular, WeatherSunnyRegular } from '@fluentui/react-icons';
import type { CurrentUser } from '@atlas365/shared-types';
import { useAuth } from '../../auth/AuthContext';
import { hasPermission } from '../../lib/permissions';
import { useThemeMode } from '../../theme/ThemeContext';
import { NotificationsBell } from './NotificationsBell';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
    height: '48px',
    paddingInline: tokens.spacingHorizontalM,
    backgroundColor: tokens.colorBrandBackground,
    color: tokens.colorNeutralForegroundOnBrand,
    flexShrink: 0,
  },
  brand: {
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase400,
    color: tokens.colorNeutralForegroundOnBrand,
    whiteSpace: 'nowrap',
  },
  devBadge: { flexShrink: 0, whiteSpace: 'nowrap' },
  spacer: { flexGrow: 1 },
  onBrand: { color: tokens.colorNeutralForegroundOnBrand },
  user: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForegroundOnBrand,
    minWidth: 0,
  },
  userText: {
    display: 'flex',
    flexDirection: 'column',
    lineHeight: tokens.lineHeightBase200,
    minWidth: 0,
    '@media (max-width: 600px)': { display: 'none' },
  },
  roles: {
    fontSize: tokens.fontSizeBase100,
    opacity: 0.85,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  name: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
});

interface Props {
  user: CurrentUser | undefined;
  showMenuButton: boolean;
  onMenuClick: () => void;
}

export function TopBar({ user, showMenuButton, onMenuClick }: Props) {
  const styles = useStyles();
  const { mode, toggle } = useThemeMode();
  const auth = useAuth();
  const themeLabel = mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <header className={styles.root} role="banner">
      {showMenuButton && (
        <Hamburger className={styles.onBrand} onClick={onMenuClick} aria-label="Open navigation" />
      )}
      <Text as="span" className={styles.brand}>
        Atlas365
      </Text>
      {auth.mode === 'development' && (
        <Tooltip
          content="The API authenticates every request as its configured development user."
          relationship="description"
        >
          <Badge appearance="filled" color="warning" tabIndex={0} className={styles.devBadge}>
            {showMenuButton ? 'Dev auth' : 'Development authentication'}
          </Badge>
        </Tooltip>
      )}
      <div className={styles.spacer} />
      {user && hasPermission(user.permissions, 'intelligence:read') && <NotificationsBell />}
      <Tooltip content={themeLabel} relationship="label">
        <Button
          appearance="transparent"
          className={styles.onBrand}
          icon={mode === 'dark' ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
          onClick={toggle}
        />
      </Tooltip>
      {user && (
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button
              appearance="transparent"
              className={styles.user}
              aria-label={`Account: ${user.displayName}`}
            >
              <span className={styles.userText}>
                <span className={styles.name}>{user.displayName}</span>
                <span className={styles.roles}>
                  {user.roles.length > 0 ? user.roles.join(', ') : 'No roles'}
                </span>
              </span>
              <Avatar name={user.displayName} size={28} color="colorful" />
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem disabled>{user.email ?? user.displayName}</MenuItem>
              <MenuItem disabled>Roles: {user.roles.join(', ') || 'none'}</MenuItem>
              {auth.canSignOut && (
                <MenuItem icon={<SignOutRegular />} onClick={auth.signOut}>
                  Sign out
                </MenuItem>
              )}
            </MenuList>
          </MenuPopover>
        </Menu>
      )}
    </header>
  );
}
