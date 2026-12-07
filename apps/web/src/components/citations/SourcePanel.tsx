import type { MouseEvent, ReactNode } from 'react';
import { useHref, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  DrawerBody,
  DrawerHeader,
  DrawerHeaderTitle,
  Link,
  OverlayDrawer,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { DismissRegular, OpenRegular } from '@fluentui/react-icons';
import type { Citation } from '@atlas365/shared-types';
import { formatDate, formatDateTime } from '../../lib/format';
import { AppLink } from '../common/AppLink';
import {
  EVIDENCE_KIND_LABELS,
  FLAG_META,
  SOURCE_KIND_COLORS,
  SOURCE_KIND_LABELS,
  citationTarget,
  isComplianceCitation,
} from './citationMeta';

const useStyles = makeStyles({
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    paddingBottom: tokens.spacingVerticalXL,
  },
  title: {
    fontSize: tokens.fontSizeBase400,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: tokens.lineHeightBase400,
  },
  open: { alignSelf: 'flex-start' },
  identity: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  fields: {
    display: 'grid',
    gridTemplateColumns: 'minmax(120px, max-content) 1fr',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalS,
    margin: 0,
  },
  term: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  value: { margin: 0, fontSize: tokens.fontSizeBase200, wordBreak: 'break-word' },
  flags: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'wrap' },
  excerpt: {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase300,
    backgroundColor: tokens.colorNeutralBackground3,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: tokens.spacingHorizontalM,
    maxHeight: '45vh',
    overflowY: 'auto',
    margin: 0,
    fontFamily: tokens.fontFamilyBase,
  },
  sectionLabel: { fontWeight: tokens.fontWeightSemibold },
  muted: { color: tokens.colorNeutralForeground3, fontStyle: 'italic' },
});

function Field({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <>
      <dt className={styles.term}>{label}</dt>
      <dd className={styles.value}>{children}</dd>
    </>
  );
}

/** Button opening an Atlas365 page (knowledge document, framework) with the client-side router. */
function InternalSourceButton({ path, className }: { path: string; className: string }) {
  const navigate = useNavigate();
  const href = useHref(path);
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    void navigate(path);
  };
  return (
    <Button
      as="a"
      href={href}
      onClick={onClick}
      appearance="primary"
      icon={<OpenRegular />}
      iconPosition="after"
      className={className}
    >
      Open in Atlas365
    </Button>
  );
}

/** Details of a single citation: shown in the source panel drawer. */
export function SourceDetails({ citation }: { citation: Citation }) {
  const styles = useStyles();
  const notProvided = <span className={styles.muted}>Not provided by source</span>;
  const target = citationTarget(citation.url);
  const compliance = isComplianceCitation(citation);
  return (
    <div className={styles.body}>
      <Text className={styles.title}>{citation.title}</Text>
      <div className={styles.identity} aria-label="Source identification">
        <Badge appearance="tint" color={SOURCE_KIND_COLORS[citation.sourceKind]}>
          {SOURCE_KIND_LABELS[citation.sourceKind]}
        </Badge>
        {citation.controlId && (
          <Badge appearance="filled" color="brand" size="large">
            Control {citation.controlId}
          </Badge>
        )}
        {citation.frameworkVersion && (
          <Badge appearance="outline" color="brand" size="large">
            Version {citation.frameworkVersion}
          </Badge>
        )}
        {compliance && !citation.frameworkVersion && (
          <Badge appearance="outline" color="warning">
            Framework version not provided
          </Badge>
        )}
      </div>
      {target?.type === 'external' && (
        <Button
          as="a"
          href={target.url}
          target="_blank"
          rel="noopener noreferrer"
          appearance="primary"
          icon={<OpenRegular />}
          iconPosition="after"
          className={styles.open}
        >
          Open original source
        </Button>
      )}
      {target?.type === 'internal' && (
        <InternalSourceButton path={target.path} className={styles.open} />
      )}
      {!target && <Text className={styles.muted}>The source did not provide a valid link.</Text>}
      {citation.flags.length > 0 && (
        <div className={styles.flags} aria-label="Source flags">
          {citation.flags.map((flag) => (
            <Badge key={flag} appearance="tint" color={FLAG_META[flag].color}>
              {FLAG_META[flag].label}
            </Badge>
          ))}
        </div>
      )}
      <dl className={styles.fields}>
        <Field label="Publisher">{citation.publisher}</Field>
        <Field label="Source">{SOURCE_KIND_LABELS[citation.sourceKind]}</Field>
        <Field label="Evidence kind">{EVIDENCE_KIND_LABELS[citation.evidenceKind]}</Field>
        {citation.section && <Field label="Section">{citation.section}</Field>}
        {citation.pageNumber !== null && <Field label="Page">{citation.pageNumber}</Field>}
        {citation.controlId && <Field label="Control">{citation.controlId}</Field>}
        {citation.frameworkVersion && (
          <Field label="Framework version">{citation.frameworkVersion}</Field>
        )}
        <Field label="Published">
          {citation.publishedAt ? formatDate(citation.publishedAt) : notProvided}
        </Field>
        <Field label="Last modified">
          {citation.modifiedAt ? formatDate(citation.modifiedAt) : notProvided}
        </Field>
        <Field label="Retrieved">{formatDateTime(citation.retrievedAt)}</Field>
        {(citation.toolName || citation.serverName) && (
          <Field label="Retrieved with">
            {[citation.toolName, citation.serverName].filter(Boolean).join(' on ')}
          </Field>
        )}
        <Field label="Cited in answer">
          {citation.cited ? 'Yes' : 'No (retrieved but not cited)'}
        </Field>
        {target?.type === 'external' && (
          <Field label="URL">
            <Link href={target.url} target="_blank" rel="noopener noreferrer">
              {target.url}
            </Link>
          </Field>
        )}
        {target?.type === 'internal' && (
          <Field label="Location">
            <AppLink to={target.path}>{target.path}</AppLink>
          </Field>
        )}
      </dl>
      <div>
        <Text className={styles.sectionLabel} as="h3" block>
          Excerpt
        </Text>
        <pre className={styles.excerpt} tabIndex={0} aria-label="Source excerpt">
          {citation.excerpt || 'No excerpt available.'}
        </pre>
      </div>
    </div>
  );
}

/** Right-hand drawer showing the evidence behind a citation. */
export function SourcePanel({
  citation,
  onClose,
}: {
  citation: Citation | null;
  onClose: () => void;
}) {
  return (
    <OverlayDrawer
      position="end"
      size="medium"
      open={citation !== null}
      onOpenChange={(_, data) => !data.open && onClose()}
      aria-label="Source details"
    >
      <DrawerHeader>
        <DrawerHeaderTitle
          action={
            <Button
              appearance="subtle"
              aria-label="Close source panel"
              icon={<DismissRegular />}
              onClick={onClose}
            />
          }
        >
          {citation ? `Source [${citation.index}]` : 'Source'}
        </DrawerHeaderTitle>
      </DrawerHeader>
      <DrawerBody>{citation && <SourceDetails citation={citation} />}</DrawerBody>
    </OverlayDrawer>
  );
}
