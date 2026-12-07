import { useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Button,
  Caption1,
  Dropdown,
  Field,
  Option,
  Spinner,
  Tag,
  TagGroup,
  Textarea,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { AttachRegular, ErrorCircleRegular, SendRegular, StopRegular } from '@fluentui/react-icons';
import {
  MAX_MESSAGE_LENGTH,
  type AiModel,
  type AssistantProfile,
  type Attachment,
} from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS_PER_MESSAGE,
  validateAttachment,
} from '../../lib/attachments';
import type { StreamOutcome } from '../../hooks/useChatStream';

const useStyles = makeStyles({
  root: {
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}`,
  },
  inner: {
    maxWidth: '920px',
    marginInline: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
  },
  selectors: { display: 'flex', gap: tokens.spacingHorizontalM, flexWrap: 'wrap' },
  selectorField: { minWidth: '200px', flex: '1 1 200px', maxWidth: '320px' },
  dropdown: { minWidth: '0', width: '100%' },
  textarea: { width: '100%', '& textarea': { maxHeight: '40vh' } },
  actions: { display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalS },
  spacer: { flexGrow: 1 },
  hint: { color: tokens.colorNeutralForeground3 },
  over: { color: tokens.colorPaletteRedForeground1 },
  chips: { flexWrap: 'wrap', gap: tokens.spacingHorizontalXS },
  hidden: { display: 'none' },
  errors: {
    color: tokens.colorPaletteRedForeground1,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
});

interface UploadItem {
  localId: string;
  fileName: string;
  status: 'uploading' | 'ready' | 'error';
  attachment?: Attachment;
  error?: string;
}

export interface ComposerProps {
  profiles: readonly AssistantProfile[];
  models: readonly AiModel[];
  profileKey: string | null;
  modelId: string | null;
  onProfileChange: (profileKey: string) => void;
  onModelChange: (modelId: string | null) => void;
  selectorsDisabled?: boolean;
  streaming: boolean;
  /** When set, sending is disabled and this explains why. */
  sendDisabledReason: string | null;
  onSend: (content: string, attachments: Attachment[]) => Promise<StreamOutcome>;
  onStop: () => void;
  uploadAttachment: (file: File) => Promise<Attachment>;
}

const DEFAULT_MODEL_VALUE = '__default__';
let uploadCounter = 0;

export function Composer(props: ComposerProps) {
  const {
    profiles,
    models,
    profileKey,
    modelId,
    onProfileChange,
    onModelChange,
    selectorsDisabled,
    streaming,
    sendDisabledReason,
    onSend,
    onStop,
    uploadAttachment,
  } = props;
  const styles = useStyles();
  const [text, setText] = useState('');
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [rejections, setRejections] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const selectedProfile = profiles.find((p) => p.key === profileKey);
  const defaultModel = models.find((m) => m.isDefault);
  const selectedModel = models.find((m) => m.id === modelId);
  const modelLabel = selectedModel
    ? `${selectedModel.displayName} (${selectedModel.providerName})`
    : defaultModel
      ? `Default (${defaultModel.displayName})`
      : 'Default model';

  const trimmed = text.trim();
  const tooLong = text.length > MAX_MESSAGE_LENGTH;
  const uploading = uploads.some((u) => u.status === 'uploading');
  const canSend = !streaming && !sendDisabledReason && trimmed.length > 0 && !tooLong && !uploading;

  const send = async () => {
    if (!canSend) return;
    const content = trimmed;
    const sentUploads = uploads;
    const attachments = uploads.flatMap((u) =>
      u.status === 'ready' && u.attachment ? [u.attachment] : [],
    );
    setText('');
    setUploads([]);
    setRejections([]);
    const outcome = await onSend(content, attachments);
    if (!outcome.started) {
      // The server did not accept the message: give the draft back to the user.
      setText((current) => (current ? current : content));
      setUploads((current) => (current.length ? current : sentUploads));
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const onFilesChosen = (files: FileList | null) => {
    if (!files) return;
    const errors: string[] = [];
    let available = MAX_ATTACHMENTS_PER_MESSAGE - uploads.length;
    for (const file of Array.from(files)) {
      const problem = validateAttachment(file);
      if (problem) {
        errors.push(problem);
        continue;
      }
      if (available <= 0) {
        errors.push(`You can attach at most ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`);
        break;
      }
      available -= 1;
      const localId = `upload-${++uploadCounter}`;
      setUploads((prev) => [...prev, { localId, fileName: file.name, status: 'uploading' }]);
      uploadAttachment(file).then(
        (attachment) =>
          setUploads((prev) =>
            prev.map((u) => (u.localId === localId ? { ...u, status: 'ready', attachment } : u)),
          ),
        (error: unknown) =>
          setUploads((prev) =>
            prev.map((u) =>
              u.localId === localId ? { ...u, status: 'error', error: errorMessage(error) } : u,
            ),
          ),
      );
    }
    setRejections(errors);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeUpload = (localId: string) =>
    setUploads((prev) => prev.filter((u) => u.localId !== localId));

  return (
    <div className={styles.root}>
      <div className={styles.inner}>
        <div className={styles.selectors}>
          <Field label="Assistant mode" className={styles.selectorField} size="small">
            <Dropdown
              className={styles.dropdown}
              size="small"
              placeholder="Default mode"
              disabled={selectorsDisabled || profiles.length === 0}
              value={selectedProfile?.name ?? ''}
              selectedOptions={profileKey ? [profileKey] : []}
              onOptionSelect={(_, data) => data.optionValue && onProfileChange(data.optionValue)}
            >
              {profiles.map((p) => (
                <Option key={p.key} value={p.key} text={p.name}>
                  {p.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Model" className={styles.selectorField} size="small">
            <Dropdown
              className={styles.dropdown}
              size="small"
              disabled={selectorsDisabled || models.length === 0}
              value={models.length === 0 ? 'No model available' : modelLabel}
              selectedOptions={[modelId ?? DEFAULT_MODEL_VALUE]}
              onOptionSelect={(_, data) =>
                data.optionValue &&
                onModelChange(data.optionValue === DEFAULT_MODEL_VALUE ? null : data.optionValue)
              }
            >
              <Option
                value={DEFAULT_MODEL_VALUE}
                text={defaultModel ? `Default (${defaultModel.displayName})` : 'Default model'}
              >
                {defaultModel ? `Default (${defaultModel.displayName})` : 'Default model'}
              </Option>
              {models.map((m) => (
                <Option
                  key={m.id}
                  value={m.id}
                  text={`${m.displayName} (${m.providerName})`}
                  disabled={!m.available}
                >
                  {`${m.displayName} (${m.providerName})`}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </div>

        {(uploads.length > 0 || rejections.length > 0) && (
          <>
            {uploads.length > 0 && (
              <TagGroup
                className={styles.chips}
                aria-label="Attached files"
                size="small"
                onDismiss={(_, data) => removeUpload(String(data.value))}
              >
                {uploads.map((u) => (
                  <Tag
                    key={u.localId}
                    value={u.localId}
                    dismissible
                    dismissIcon={{ 'aria-label': `Remove ${u.fileName}` }}
                    appearance={u.status === 'error' ? 'outline' : 'brand'}
                    icon={
                      u.status === 'uploading' ? (
                        <Spinner size="extra-tiny" />
                      ) : u.status === 'error' ? (
                        <ErrorCircleRegular />
                      ) : (
                        <AttachRegular />
                      )
                    }
                    secondaryText={
                      u.status === 'uploading'
                        ? 'Uploading…'
                        : u.status === 'error'
                          ? 'Upload failed'
                          : undefined
                    }
                    title={u.error}
                  >
                    {u.fileName}
                  </Tag>
                ))}
              </TagGroup>
            )}
            {(rejections.length > 0 || uploads.some((u) => u.error)) && (
              <div className={styles.errors} role="alert">
                {rejections.map((r) => (
                  <Caption1 key={r}>{r}</Caption1>
                ))}
                {uploads
                  .filter((u) => u.error)
                  .map((u) => (
                    <Caption1 key={u.localId}>
                      {u.fileName}: {u.error}
                    </Caption1>
                  ))}
              </div>
            )}
          </>
        )}

        <Field
          label={{ children: 'Message', className: styles.hidden }}
          validationState={tooLong ? 'error' : 'none'}
          validationMessage={
            tooLong
              ? `The message is too long (maximum ${MAX_MESSAGE_LENGTH.toLocaleString()} characters).`
              : undefined
          }
        >
          <Textarea
            className={styles.textarea}
            resize="vertical"
            rows={3}
            placeholder="Ask about Microsoft 365, Entra ID, Intune, Defender, Purview…"
            value={text}
            onChange={(_, data) => setText(data.value)}
            onKeyDown={onKeyDown}
            aria-describedby={hintId}
          />
        </Field>

        <div className={styles.actions}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ATTACHMENT_ACCEPT}
            className={styles.hidden}
            onChange={(e) => onFilesChosen(e.target.files)}
            aria-hidden
            tabIndex={-1}
          />
          <Tooltip
            content="Attach text files (configuration exports, scripts, logs)"
            relationship="description"
          >
            <Button
              appearance="subtle"
              icon={<AttachRegular />}
              disabled={
                streaming || !!sendDisabledReason || uploads.length >= MAX_ATTACHMENTS_PER_MESSAGE
              }
              onClick={() => fileInputRef.current?.click()}
            >
              Attach
            </Button>
          </Tooltip>
          <Caption1 id={hintId} className={sendDisabledReason ? styles.over : styles.hint}>
            {sendDisabledReason ?? 'Enter to send, Shift+Enter for a new line'}
          </Caption1>
          <span className={styles.spacer} />
          {text.length > MAX_MESSAGE_LENGTH * 0.8 && (
            <Caption1 className={tooLong ? styles.over : styles.hint}>
              {text.length.toLocaleString()} / {MAX_MESSAGE_LENGTH.toLocaleString()}
            </Caption1>
          )}
          {streaming ? (
            <Button appearance="secondary" icon={<StopRegular />} onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button
              appearance="primary"
              icon={<SendRegular />}
              disabled={!canSend}
              onClick={() => void send()}
            >
              Send
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
