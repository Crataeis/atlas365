import type { MouseEvent, ReactElement } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  NavDrawer,
  NavDrawerBody,
  NavItem,
  NavSectionHeader,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AppsListDetailRegular,
  AlertUrgentRegular,
  ArrowSwapRegular,
  ArrowSyncRegular,
  BotSparkleRegular,
  BranchRegular,
  ChatAddRegular,
  DataTrendingRegular,
  DismissCircleRegular,
  DocumentBulletListClockRegular,
  DocumentMultipleRegular,
  DocumentSearchRegular,
  HistoryRegular,
  HomeRegular,
  LibraryRegular,
  PlugConnectedRegular,
  RssRegular,
  SettingsRegular,
  ShieldCheckmarkRegular,
  TagMultipleRegular,
  TaskListLtrRegular,
} from '@fluentui/react-icons';
import { buildNavigation, selectedNavValue, type NavIconKey } from './navigationModel';

const ICONS: Record<NavIconKey, ReactElement> = {
  overview: <HomeRegular />,
  'new-conversation': <ChatAddRegular />,
  history: <HistoryRegular />,
  documents: <DocumentMultipleRegular />,
  'knowledge-sources': <LibraryRegular />,
  'knowledge-domains': <TagMultipleRegular />,
  ingestion: <ArrowSyncRegular />,
  frameworks: <ShieldCheckmarkRegular />,
  controls: <TaskListLtrRegular />,
  'framework-versions': <BranchRegular />,
  mappings: <ArrowSwapRegular />,
  'intelligence-overview': <DataTrendingRegular />,
  'intelligence-updates': <DocumentBulletListClockRegular />,
  'intelligence-advisories': <AlertUrgentRegular />,
  'intelligence-deprecations': <DismissCircleRegular />,
  'intelligence-framework-updates': <ShieldCheckmarkRegular />,
  'intelligence-sources': <RssRegular />,
  'ai-providers': <BotSparkleRegular />,
  'mcp-servers': <PlugConnectedRegular />,
  profiles: <AppsListDetailRegular />,
  settings: <SettingsRegular />,
  audit: <DocumentSearchRegular />,
};

const useStyles = makeStyles({
  // flexShrink 0: wide pages (tables) must not squeeze the navigation.
  drawer: { height: '100%', flexShrink: 0, borderRight: `1px solid ${tokens.colorNeutralStroke2}` },
});

interface Props {
  permissions: readonly string[];
  /** `inline` on wide screens, `overlay` (drawer) on narrow screens. */
  type: 'inline' | 'overlay';
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AppNavigation({ permissions, type, open, onOpenChange }: Props) {
  const styles = useStyles();
  const navigate = useNavigate();
  const location = useLocation();
  const groups = buildNavigation(permissions);

  const go = (path: string) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    void navigate(path);
    if (type === 'overlay') onOpenChange(false);
  };

  return (
    <NavDrawer
      aria-label="Main navigation"
      className={styles.drawer}
      type={type}
      open={open}
      onOpenChange={(_, data) => onOpenChange(data.open)}
      selectedValue={selectedNavValue(location.pathname)}
      tabbable
    >
      <NavDrawerBody>
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.label ?? undefined}>
            {group.label && <NavSectionHeader>{group.label}</NavSectionHeader>}
            {group.items.map((item) => (
              <NavItem
                key={item.value}
                value={item.value}
                href={item.path}
                icon={ICONS[item.icon]}
                onClick={go(item.path)}
              >
                {item.label}
              </NavItem>
            ))}
          </div>
        ))}
      </NavDrawerBody>
    </NavDrawer>
  );
}
