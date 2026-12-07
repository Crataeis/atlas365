import { useRef, type ReactNode } from 'react';
import {
  Button,
  Caption1,
  Tooltip,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import { CheckmarkRegular, CopyRegular } from '@fluentui/react-icons';
import { useCodeHighlightStyles } from '../../theme/codeHighlight';
import { useThemeMode } from '../../theme/ThemeContext';
import { useCopy } from './useCopy';

const useStyles = makeStyles({
  root: {
    position: 'relative',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    marginBlock: tokens.spacingVerticalS,
    overflow: 'hidden',
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInline: tokens.spacingHorizontalS,
    minHeight: '28px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground4,
  },
  language: { color: tokens.colorNeutralForeground3, textTransform: 'lowercase' },
  pre: {
    margin: 0,
    padding: tokens.spacingHorizontalM,
    overflowX: 'auto',
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase300,
    '& code': { fontFamily: 'inherit', backgroundColor: 'transparent', padding: 0 },
  },
});

/** Fenced code block with a language label and a copy button. */
export function CodeBlock({
  language,
  children,
}: {
  language: string | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  const highlight = useCodeHighlightStyles();
  const { mode } = useThemeMode();
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, copy] = useCopy();
  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <Caption1 className={styles.language}>{language ?? 'code'}</Caption1>
        <Tooltip content={copied ? 'Copied' : 'Copy code'} relationship="label">
          <Button
            size="small"
            appearance="subtle"
            icon={copied ? <CheckmarkRegular /> : <CopyRegular />}
            onClick={() => copy(preRef.current?.textContent ?? '')}
          />
        </Tooltip>
      </div>
      <pre
        ref={preRef}
        className={mergeClasses(styles.pre, mode === 'dark' ? highlight.dark : highlight.light)}
      >
        {children}
      </pre>
    </div>
  );
}
