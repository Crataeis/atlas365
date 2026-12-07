import { useState, type ReactNode } from 'react';
import {
  Button,
  DrawerBody,
  DrawerHeader,
  DrawerHeaderTitle,
  OverlayDrawer,
  Subtitle2,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AddRegular, DismissRegular } from '@fluentui/react-icons';
import type { ComplianceControl } from '@atlas365/shared-types';
import { useControl, useControlMappings } from '../../hooks/useCompliance';
import { formatDate } from '../../lib/format';
import { ErrorMessageBar } from '../common/ErrorMessageBar';
import { LoadingState } from '../common/LoadingState';
import { MetaBadge } from '../knowledge/knowledgeMeta';
import { MappingDialog } from './MappingDialog';
import { MappingsTable } from './MappingsTable';
import { REQUIREMENT_LEVEL_META } from './complianceMeta';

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
  badges: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  fields: {
    display: 'grid',
    gridTemplateColumns: 'minmax(140px, max-content) 1fr',
    columnGap: tokens.spacingHorizontalL,
    rowGap: tokens.spacingVerticalS,
    margin: 0,
  },
  term: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  value: {
    margin: 0,
    fontSize: tokens.fontSizeBase200,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  muted: { color: tokens.colorNeutralForeground3, fontStyle: 'italic' },
  mappingsHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
    flexWrap: 'wrap',
  },
  tableWrap: { overflowX: 'auto' },
});

function Row({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <>
      <dt className={styles.term}>{label}</dt>
      <dd className={styles.value}>{children}</dd>
    </>
  );
}

function ControlDetails({ control }: { control: ComplianceControl }) {
  const styles = useStyles();
  const none = <span className={styles.muted}>Not stated</span>;
  const text = (value: string | null) => (value ? value : none);
  return (
    <>
      <Text className={styles.title}>
        {control.controlId} {control.title}
      </Text>
      <div className={styles.badges}>
        <MetaBadge meta={REQUIREMENT_LEVEL_META[control.requirementLevel]} />
        <Text size={200}>
          {control.frameworkName} {control.version}
        </Text>
      </div>
      <dl className={styles.fields}>
        {control.parentControlId && <Row label="Parent control">{control.parentControlId}</Row>}
        <Row label="Description">{text(control.description)}</Row>
        <Row label="Requirement">{text(control.requirement)}</Row>
        <Row label="Recommendation">{text(control.recommendation)}</Row>
        <Row label="Implementation guidance">{text(control.implementationGuidance)}</Row>
        <Row label="Applicability">{text(control.applicability)}</Row>
        <Row label="Related products">
          {control.relatedProducts.length > 0 ? control.relatedProducts.join(', ') : none}
        </Row>
        <Row label="Source location">{text(control.sourceLocation)}</Row>
        <Row label="Last verified">
          {control.lastVerifiedAt ? formatDate(control.lastVerifiedAt) : 'Never'}
        </Row>
      </dl>
    </>
  );
}

/** Drawer with all fields of a control and its mappings to other frameworks. */
export function ControlDetailDrawer({
  controlId,
  canManage,
  onClose,
}: {
  controlId: string | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const styles = useStyles();
  const control = useControl(controlId);
  const mappings = useControlMappings(
    { controlId: controlId ?? undefined, limit: 100, offset: 0 },
    !!controlId,
  );
  const [adding, setAdding] = useState(false);

  return (
    <OverlayDrawer
      position="end"
      size="large"
      open={controlId !== null}
      onOpenChange={(_, d) => !d.open && onClose()}
      aria-label="Control details"
    >
      <DrawerHeader>
        <DrawerHeaderTitle
          action={
            <Button
              appearance="subtle"
              aria-label="Close control details"
              icon={<DismissRegular />}
              onClick={onClose}
            />
          }
        >
          Control
        </DrawerHeaderTitle>
      </DrawerHeader>
      <DrawerBody>
        <div className={styles.body}>
          {control.isPending && <LoadingState />}
          {control.isError && (
            <ErrorMessageBar error={control.error} onRetry={() => void control.refetch()} />
          )}
          {control.data && <ControlDetails control={control.data} />}
          {control.data && (
            <section aria-label="Mappings">
              <div className={styles.mappingsHeader}>
                <Subtitle2 as="h3">Mappings</Subtitle2>
                {canManage && (
                  <Button size="small" icon={<AddRegular />} onClick={() => setAdding(true)}>
                    Add mapping
                  </Button>
                )}
              </div>
              {mappings.isPending && <LoadingState />}
              {mappings.isError && (
                <ErrorMessageBar error={mappings.error} onRetry={() => void mappings.refetch()} />
              )}
              {mappings.data?.items.length === 0 && (
                <Text size={200}>This control is not mapped to other controls.</Text>
              )}
              {mappings.data && mappings.data.items.length > 0 && (
                <div className={styles.tableWrap}>
                  <MappingsTable
                    mappings={mappings.data.items}
                    canManage={canManage}
                    label="Mappings of this control"
                  />
                </div>
              )}
            </section>
          )}
        </div>
      </DrawerBody>
      {adding && control.data && (
        <MappingDialog initialFrom={control.data} onClose={() => setAdding(false)} />
      )}
    </OverlayDrawer>
  );
}
