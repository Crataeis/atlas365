import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MAX_DOCUMENT_BYTES } from '@atlas365/shared-types';
import { validateDocumentFile } from '../../lib/documents';
import { renderWithProviders } from '../../test/render';
import { IDS, knowledgeDocument, knowledgeSource, mockFetch } from '../../test/fixtures';
import { UploadDocumentDialog } from './UploadDocumentDialog';

afterEach(() => vi.unstubAllGlobals());

const sources = [
  knowledgeSource(),
  knowledgeSource({
    id: IDS.websiteSource,
    name: 'Intranet pages',
    type: 'website',
    websiteUrls: ['https://intranet.contoso.test/it'],
  }),
  knowledgeSource({
    id: IDS.frameworkSource,
    name: 'BIO2 content',
    category: 'compliance-framework',
  }),
];

function file(name: string, size = 10): File {
  const f = new File(['x'.repeat(Math.min(size, 10))], name);
  Object.defineProperty(f, 'size', { value: size });
  return f;
}

describe('validateDocumentFile', () => {
  it('accepts supported documents and rejects other types, empty and oversized files', () => {
    expect(validateDocumentFile({ name: 'Policy.PDF', size: 100 })).toBeNull();
    expect(validateDocumentFile({ name: 'notes.md', size: 100 })).toBeNull();
    expect(validateDocumentFile({ name: 'setup.exe', size: 100 })).toMatch(/not a supported/);
    expect(validateDocumentFile({ name: 'empty.txt', size: 0 })).toMatch(/is empty/);
    expect(validateDocumentFile({ name: 'big.pdf', size: MAX_DOCUMENT_BYTES + 1 })).toMatch(
      /maximum is 25\.0 MB/,
    );
  });
});

describe('UploadDocumentDialog', () => {
  it('offers only upload sources that are not owned by a framework', async () => {
    mockFetch({});
    renderWithProviders(<UploadDocumentDialog sources={sources} onClose={() => undefined} />);
    await userEvent.click(screen.getByRole('combobox', { name: /Knowledge source/ }));
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['IT runbooks']);
  });

  it('requires a file and a source, and validates extension and size before uploading', async () => {
    const fetchMock = mockFetch({});
    const user = userEvent.setup({ applyAccept: false });
    renderWithProviders(<UploadDocumentDialog sources={sources} onClose={() => undefined} />);

    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByText('Select a file to upload.')).toBeInTheDocument();
    expect(screen.getByText('Select the knowledge source for this document.')).toBeInTheDocument();

    const input = screen.getByLabelText(/^File/);
    await user.upload(input, file('installer.exe'));
    expect(
      await screen.findByText(/“installer.exe” is not a supported file type/),
    ).toBeInTheDocument();

    await user.upload(input, file('huge.pdf', MAX_DOCUMENT_BYTES + 1));
    expect(
      await screen.findByText(/“huge.pdf” is 25\.0 MB; the maximum is 25\.0 MB/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads the file with its fields and closes when the content is unchanged', async () => {
    let body: FormData | null = null;
    mockFetch({
      'POST /api/knowledge/documents': (init) => {
        body = init?.body as FormData;
        return { status: 'unchanged', document: knowledgeDocument() };
      },
    });
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <UploadDocumentDialog sources={sources} defaultSourceId={IDS.source} onClose={onClose} />,
    );
    await user.upload(screen.getByLabelText(/^File/), file('runbook.pdf', 2048));
    await user.type(screen.getByRole('textbox', { name: /Title/ }), 'Runbook');
    await user.click(screen.getByRole('button', { name: 'Upload' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    const form = body as unknown as FormData;
    expect(form.get('sourceId')).toBe(IDS.source);
    expect(form.get('title')).toBe('Runbook');
    expect((form.get('file') as File).name).toBe('runbook.pdf');
    expect(form.has('classification')).toBe(false);
  });
});
