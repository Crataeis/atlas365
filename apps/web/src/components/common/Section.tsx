import type { ReactNode } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  root: {
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusLarge,
    boxShadow: tokens.shadow4,
    padding: tokens.spacingHorizontalL,
    marginBottom: tokens.spacingVerticalL,
    overflowX: 'auto',
  },
});

/** White "card" surface used for page sections (Microsoft 365 admin center style). */
export function Section({ children, label }: { children: ReactNode; label?: string }) {
  const styles = useStyles();
  return (
    <section className={styles.root} aria-label={label}>
      {children}
    </section>
  );
}
