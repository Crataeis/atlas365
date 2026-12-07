import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { verification } from '../../test/fixtures';
import { VerificationPanel, coverageText, noticeIntent } from './VerificationPanel';

const summary = verification({
  sources: [
    {
      source: 'microsoft-learn',
      label: 'Microsoft Learn',
      status: 'verified',
      detail: '4 articles retrieved',
    },
    {
      source: 'compliance-bio2',
      label: 'BIO2',
      status: 'partially_verified',
      detail: 'Some controls matched',
    },
    {
      source: 'compliance-nist',
      label: 'NIST',
      status: 'source_unavailable',
      detail: 'Server unreachable',
    },
    {
      source: 'compliance-cis',
      label: 'CIS',
      status: 'insufficient_evidence',
      detail: 'No matching benchmark',
    },
    {
      source: 'organisation-policies',
      label: 'Organisation policies',
      status: 'not_applicable',
      detail: 'Not configured',
    },
  ],
  citationValidation: {
    validCitationMarkers: 5,
    invalidCitationMarkersRemoved: ['[9]'],
    citedStatements: 7,
    uncitedStatements: 2,
    unverifiedLinksRemoved: [],
    unverifiedControlIdentifiers: [],
  },
  flags: ['invalid_citations_removed'],
  notices: ['1 invalid citation marker was removed.', 'Answer generated in English.'],
});

describe('VerificationPanel', () => {
  it('shows a colour-coded status badge per source and hides not-applicable sources by default', async () => {
    renderWithProviders(<VerificationPanel verification={summary} />);
    const list = screen.getByRole('list', { name: 'Source verification' });
    expect(within(list).getByText('Verified')).toBeInTheDocument();
    expect(within(list).getByText('Partially verified')).toBeInTheDocument();
    expect(within(list).getByText('Source unavailable')).toBeInTheDocument();
    expect(within(list).getByText('Insufficient evidence')).toBeInTheDocument();
    expect(within(list).getByText('Server unreachable')).toBeInTheDocument();
    expect(within(list).queryByText('Organisation policies')).toBeNull();

    await userEvent.click(
      screen.getByRole('button', { name: /Show all sources \(1 not applicable\)/ }),
    );
    expect(within(list).getByText('Organisation policies')).toBeInTheDocument();
    expect(within(list).getByText('Not applicable')).toBeInTheDocument();
  });

  it('shows evidence coverage as statements cited, never as a percentage', () => {
    renderWithProviders(<VerificationPanel verification={summary} />);
    expect(screen.getByText(/7 of 9 statements cited/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%/);
  });

  it('renders notices as message bars with a warning for removed citations', () => {
    renderWithProviders(<VerificationPanel verification={summary} />);
    expect(screen.getByText('1 invalid citation marker was removed.')).toBeInTheDocument();
    expect(screen.getByText('Answer generated in English.')).toBeInTheDocument();
    expect(screen.getByText('Invalid citations removed')).toBeInTheDocument();
  });
});

describe('verification helpers', () => {
  it('formats coverage', () => {
    expect(coverageText(1, 0)).toBe('1 of 1 statement cited');
    expect(coverageText(3, 1)).toBe('3 of 4 statements cited');
  });

  it('classifies notices', () => {
    expect(noticeIntent('The NIST source was unavailable.')).toBe('warning');
    expect(noticeIntent('2 unverified links were removed.')).toBe('warning');
    expect(noticeIntent('Unverified control identifiers: A.5.1')).toBe('warning');
    expect(noticeIntent('Documentation publication dates are not provided.')).toBe('info');
  });
});
