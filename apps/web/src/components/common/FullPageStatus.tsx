import type { ReactNode } from 'react';
import { makeStyles, Spinner, tokens } from '@fluentui/react-components';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '100%',
    padding: tokens.spacingHorizontalXXL,
    boxSizing: 'border-box',
  },
  inner: { maxWidth: '560px', width: '100%' },
});

export function FullPageStatus({
  spinner,
  label,
  children,
}: {
  spinner?: boolean;
  label?: string;
  children?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <div className={styles.root}>
      <div className={styles.inner}>
        {spinner && <Spinner label={label} labelPosition="below" />}
        {children}
      </div>
    </div>
  );
}
