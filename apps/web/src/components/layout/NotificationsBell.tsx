import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Button,
  Caption1,
  CounterBadge,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Spinner,
  Text,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { AlertRegular } from '@fluentui/react-icons';
import type { Notification } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { useMarkNotificationsRead, useNotifications } from '../../hooks/useIntelligence';
import { formatRelative } from '../../lib/format';
import { NOTIFICATION_KIND_META, itemPath } from '../intelligence/intelligenceMeta';

export const NOTIFICATION_LIMIT = 20;

const useStyles = makeStyles({
  // Icon-sized: a Button with children (the counter) otherwise gets the 96px text-button minimum.
  trigger: {
    position: 'relative',
    color: tokens.colorNeutralForegroundOnBrand,
    minWidth: '32px',
    width: '32px',
    paddingInline: 0,
  },
  counter: { position: 'absolute', top: '2px', right: '0px', pointerEvents: 'none' },
  surface: {
    width: 'min(380px, calc(100vw - 32px))',
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacingHorizontalS,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  title: { fontWeight: tokens.fontWeightSemibold },
  list: { listStyle: 'none', margin: 0, padding: 0, maxHeight: '60vh', overflowY: 'auto' },
  item: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    width: '100%',
    textAlign: 'start',
    border: 'none',
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    background: 'none',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    cursor: 'pointer',
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
    ':focus-visible': { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: '-2px' },
  },
  unread: { backgroundColor: tokens.colorBrandBackground2 },
  icon: { fontSize: '20px', color: tokens.colorBrandForeground1, flexShrink: 0, marginTop: '2px' },
  text: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
  itemTitle: { fontSize: tokens.fontSizeBase300 },
  bold: { fontWeight: tokens.fontWeightSemibold },
  body: {
    color: tokens.colorNeutralForeground2,
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  meta: { color: tokens.colorNeutralForeground3 },
  empty: { padding: tokens.spacingHorizontalM, color: tokens.colorNeutralForeground3 },
});

/** Top bar bell with the user's intelligence notifications (polled every minute). */
export function NotificationsBell() {
  const styles = useStyles();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const notifications = useNotifications(NOTIFICATION_LIMIT, true);
  const markRead = useMarkNotificationsRead();
  const unread = notifications.data?.unread ?? 0;
  const label = unread > 0 ? `Notifications (${unread} unread)` : 'Notifications';

  const openNotification = (n: Notification) => {
    if (!n.read) markRead.mutate({ ids: [n.id] });
    if (n.itemId) {
      setOpen(false);
      void navigate(itemPath(n.itemId));
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(_, d) => setOpen(d.open)}
      positioning="below-end"
      withArrow
      trapFocus
    >
      <PopoverTrigger disableButtonEnhancement>
        <Tooltip content={label} relationship="label">
          <Button appearance="transparent" className={styles.trigger} icon={<AlertRegular />}>
            {unread > 0 && (
              <CounterBadge
                className={styles.counter}
                count={unread}
                overflowCount={99}
                size="small"
                color="danger"
                aria-hidden
              />
            )}
          </Button>
        </Tooltip>
      </PopoverTrigger>
      <PopoverSurface className={styles.surface} aria-label="Notifications">
        <div className={styles.header}>
          <Text className={styles.title}>Notifications</Text>
          <Button
            size="small"
            appearance="subtle"
            disabled={unread === 0 || markRead.isPending}
            onClick={() => markRead.mutate({ all: true })}
          >
            Mark all as read
          </Button>
        </div>
        {notifications.isPending && <Spinner size="tiny" className={styles.empty} />}
        {notifications.isError && (
          <Text className={styles.empty}>{errorMessage(notifications.error)}</Text>
        )}
        {notifications.data?.items.length === 0 && (
          <Text className={styles.empty}>No notifications.</Text>
        )}
        {notifications.data && notifications.data.items.length > 0 && (
          <ul className={styles.list} aria-label="Notification list">
            {notifications.data.items.map((n) => {
              const meta = NOTIFICATION_KIND_META[n.kind];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    className={mergeClasses(styles.item, !n.read && styles.unread)}
                    onClick={() => openNotification(n)}
                    aria-label={`${n.read ? '' : 'Unread: '}${meta.label}: ${n.title}`}
                  >
                    <span className={styles.icon} aria-hidden>
                      {meta.icon}
                    </span>
                    <span className={styles.text}>
                      <span className={mergeClasses(styles.itemTitle, !n.read && styles.bold)}>
                        {n.title}
                      </span>
                      {n.body && <Caption1 className={styles.body}>{n.body}</Caption1>}
                      <Caption1 className={styles.meta}>
                        {meta.label} · {formatRelative(n.createdAt)}
                        {n.itemId ? ' · Open item' : ''}
                      </Caption1>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverSurface>
    </Popover>
  );
}
