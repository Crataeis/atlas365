import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { Composer, type ComposerProps } from './Composer';

function renderComposer(overrides: Partial<ComposerProps> = {}) {
  const props: ComposerProps = {
    profiles: [],
    models: [],
    profileKey: null,
    modelId: null,
    onProfileChange: vi.fn(),
    onModelChange: vi.fn(),
    streaming: false,
    sendDisabledReason: null,
    onSend: vi.fn(async () => ({ started: true, error: null })),
    onStop: vi.fn(),
    uploadAttachment: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<Composer {...props} />);
  return props;
}

describe('Composer', () => {
  it('sends on Enter and inserts a newline on Shift+Enter', async () => {
    const props = renderComposer();
    const textbox = screen.getByRole('textbox');
    await userEvent.type(textbox, 'First line{Shift>}{Enter}{/Shift}second line');
    expect(props.onSend).not.toHaveBeenCalled();
    expect(textbox).toHaveValue('First line\nsecond line');
    await userEvent.type(textbox, '{Enter}');
    expect(props.onSend).toHaveBeenCalledWith('First line\nsecond line', []);
    expect(textbox).toHaveValue('');
  });

  it('restores the draft when the server rejects the message', async () => {
    const props = renderComposer({
      onSend: vi.fn(async () => ({ started: false, error: 'No AI model is available.' })),
    });
    const textbox = screen.getByRole('textbox');
    await userEvent.type(textbox, 'Question{Enter}');
    expect(props.onSend).toHaveBeenCalled();
    expect(textbox).toHaveValue('Question');
  });

  it('shows Stop while streaming', async () => {
    const props = renderComposer({ streaming: true });
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(props.onStop).toHaveBeenCalled();
  });

  it('disables sending with an explanation', () => {
    renderComposer({ sendDisabledReason: 'No AI model is available.' });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByText('No AI model is available.')).toBeInTheDocument();
  });

  it('rejects unsupported attachments client-side without uploading', async () => {
    const props = renderComposer();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(
      input,
      new File(['MZ'], 'tool.exe', { type: 'application/octet-stream' }),
      { applyAccept: false },
    );
    expect(props.uploadAttachment).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('“tool.exe” is not a supported file type');
  });

  it('uploads supported attachments immediately and sends their ids', async () => {
    const attachment = {
      id: '5a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
      fileName: 'policy.json',
      mediaType: 'application/json',
      sizeBytes: 12,
      sha256: 'abc',
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const props = renderComposer({ uploadAttachment: vi.fn(async () => attachment) });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await userEvent.upload(
      input,
      new File(['{"a":1}'], 'policy.json', { type: 'application/json' }),
    );
    expect(props.uploadAttachment).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('policy.json')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox'), 'Review this{Enter}');
    expect(props.onSend).toHaveBeenCalledWith('Review this', [attachment]);
  });
});
