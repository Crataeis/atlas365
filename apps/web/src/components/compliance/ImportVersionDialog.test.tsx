import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { IDS, complianceFramework, frameworkVersion, mockFetch } from '../../test/fixtures';
import { ImportVersionDialog } from './ImportVersionDialog';

afterEach(() => vi.unstubAllGlobals());

const cis = complianceFramework({
  id: IDS.restrictedFramework,
  key: 'cis-m365',
  name: 'CIS Microsoft 365 Foundations Benchmark',
  publisher: 'CIS',
  family: 'cis',
  licenceType: 'restricted',
  versions: [],
});

describe('ImportVersionDialog', () => {
  it('requires the licence confirmation for restricted frameworks', async () => {
    let body: FormData | null = null;
    const fetchMock = mockFetch({
      [`POST /api/compliance/frameworks/${IDS.restrictedFramework}/versions`]: (init) => {
        body = init?.body as FormData;
        return {
          version: frameworkVersion({ frameworkName: cis.name, version: '4.0.0' }),
          controlCount: 2,
          skipped: [{ controlId: '9.9', reason: 'Missing title' }],
        };
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<ImportVersionDialog framework={cis} onClose={() => undefined} />);

    expect(
      screen.getByText(/must come from documents your organisation has licensed/),
    ).toBeInTheDocument();
    // Restricted content is never downloaded by Atlas365.
    expect(screen.queryByRole('radio', { name: /Download from an official URL/ })).toBeNull();

    await user.type(screen.getByRole('textbox', { name: /Version/ }), '4.0.0');
    await user.upload(
      screen.getByLabelText(/^File/),
      new File(['control_id,title\n1.1,MFA'], 'cis.csv', { type: 'text/csv' }),
    );
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(
      screen.getByText(
        'Confirm that your organisation is licensed to use this content before importing it.',
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('checkbox', { name: 'My organisation is licensed to use this content' }),
    );
    await user.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('2 controls imported')).toBeInTheDocument();
    const form = body as unknown as FormData;
    expect(form.get('licenceConfirmed')).toBe('true');
    expect(form.get('version')).toBe('4.0.0');
    expect(form.get('format')).toBe('controls-csv');
    expect((form.get('file') as File).name).toBe('cis.csv');
    expect(screen.getByRole('table', { name: 'Skipped controls' })).toHaveTextContent(
      'Missing title',
    );
  });

  it('does not ask for a licence confirmation for public frameworks and can import from a URL', async () => {
    let body: unknown;
    mockFetch({
      [`POST /api/compliance/frameworks/${IDS.framework}/versions`]: (init) => {
        body = JSON.parse(String(init?.body));
        return { version: frameworkVersion(), controlCount: 1189, skipped: [] };
      },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <ImportVersionDialog framework={complianceFramework()} onClose={() => undefined} />,
    );
    expect(screen.queryByRole('checkbox', { name: /licensed/ })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: /Version/ }), 'Rev. 5');
    await user.click(screen.getByRole('radio', { name: /Download from an official URL/ }));
    await user.type(
      screen.getByRole('textbox', { name: /Source URL/ }),
      'https://example.org/nist/catalog.json',
    );
    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/^1.?189 controls imported$/)).toBeInTheDocument();
    expect(body).toMatchObject({
      version: 'Rev. 5',
      format: 'oscal-catalog',
      sourceUrl: 'https://example.org/nist/catalog.json',
      licenceConfirmed: false,
    });
  });
});
