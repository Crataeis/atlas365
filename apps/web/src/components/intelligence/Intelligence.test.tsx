import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { impactAssessment, intelligenceItem, intelligenceItemDetail } from '../../test/fixtures';
import { CitationContext } from '../citations/CitationContext';
import { ImpactAssessmentCard } from './ImpactAssessmentCard';
import { IntelligenceItemsTable } from './IntelligenceItemsTable';
import { VersionHistory, formatChangeValue } from './VersionHistory';

describe('IntelligenceItemsTable', () => {
  it('renders release phases, flags, source dates and the version', () => {
    renderWithProviders(
      <IntelligenceItemsTable
        label="Microsoft updates"
        items={[
          intelligenceItem(),
          intelligenceItem({
            id: 'a2b3c4d5-e6f7-4a8b-9c0d-000000000002',
            title: 'Critical vulnerability',
            category: 'security-advisory',
            flags: ['critical', 'general-availability', 'licensing'],
            releasePhases: [],
            severity: 'Critical',
            publishedAt: '2026-11-10T00:00:00.000Z',
            modifiedAt: null,
            plannedDate: null,
            version: 1,
          }),
        ]}
        showSeverity
        domainNames={{ 'exchange-online': 'Exchange Online' }}
      />,
    );
    const first = screen.getByText(/retirement of Basic authentication/).closest('tr')!;
    expect(within(first).getByText('General Availability')).toBeInTheDocument();
    expect(within(first).getByText('Deprecation')).toBeInTheDocument();
    expect(within(first).getByText('Preview')).toBeInTheDocument();
    expect(within(first).getByText('Exchange Online')).toBeInTheDocument();
    expect(within(first).getByText('March CY2027')).toBeInTheDocument();
    expect(within(first).getByText('Not provided by source')).toBeInTheDocument();
    expect(within(first).getByText('v2 · changed')).toBeInTheDocument();
    expect(
      within(first).getByRole('link', { name: /retirement of Basic authentication/ }),
    ).toHaveAttribute('href', `/intelligence/items/${intelligenceItem().id}`);

    const second = screen.getByText('Critical vulnerability').closest('tr')!;
    expect(within(second).getAllByText('Critical')).toHaveLength(2); // severity + flag
    expect(within(second).getByText('GA')).toBeInTheDocument();
    expect(within(second).getByText('Licensing')).toBeInTheDocument();
    expect(within(second).getByText('Not provided by source')).toBeInTheDocument();
    expect(within(second).getByText('v1')).toBeInTheDocument();
  });
});

describe('VersionHistory', () => {
  it('shows every changed field from → to, newest version first', () => {
    renderWithProviders(<VersionHistory versions={intelligenceItemDetail().versions} />);
    const timeline = screen.getByRole('list', { name: 'Version history' });
    const entries = within(timeline)
      .getAllByRole('listitem')
      .filter((li) => li.parentElement === timeline);
    expect(entries[0]).toHaveTextContent('Version 2');
    expect(entries[1]).toHaveTextContent('Version 1');
    expect(entries[1]).toHaveTextContent('First recorded by Atlas365.');

    const changes = screen.getByRole('list', { name: 'Changes in version 2' });
    const [planned, phases] = within(changes).getAllByRole('listitem');
    expect(planned).toHaveTextContent('Planned date');
    expect(planned).toHaveTextContent('From: January CY2027');
    expect(planned).toHaveTextContent('To: March CY2027');
    expect(phases).toHaveTextContent('Release phases');
    expect(phases).toHaveTextContent('From: Preview');
    expect(phases).toHaveTextContent('To: General Availability');
  });

  it('formats values of any type', () => {
    expect(formatChangeValue(null)).toBe('(empty)');
    expect(formatChangeValue([])).toBe('(empty)');
    expect(formatChangeValue(['a', 'b'])).toBe('a, b');
    expect(formatChangeValue({ a: 1 })).toBe('{"a":1}');
    expect(formatChangeValue(3)).toBe('3');
  });
});

describe('ImpactAssessmentCard', () => {
  it('labels the assessment as AI-generated and renders citations', async () => {
    const openCitation = vi.fn();
    const assessment = impactAssessment();
    renderWithProviders(
      <CitationContext.Provider value={{ openCitation }}>
        <ImpactAssessmentCard assessment={assessment} />
      </CitationContext.Provider>,
    );
    const card = screen.getByRole('article', { name: 'AI-generated impact assessment' });
    expect(within(card).getByText('AI-generated impact assessment')).toBeInTheDocument();
    expect(within(card).getByText(/must move to OAuth/)).toBeInTheDocument();
    expect(within(card).getByText('Intelligence feed')).toBeInTheDocument();
    await userEvent.click(
      within(card).getByRole('button', { name: 'Source 1: Roadmap item 412345' }),
    );
    expect(openCitation).toHaveBeenCalledWith(assessment.citations[0]);
  });

  it('shows the error of a failed assessment, still labelled as AI-generated', () => {
    renderWithProviders(
      <ImpactAssessmentCard
        assessment={impactAssessment({
          status: 'failed',
          content: '',
          citations: [],
          error: 'No AI model is available.',
        })}
      />,
    );
    expect(screen.getByText('AI-generated impact assessment')).toBeInTheDocument();
    expect(screen.getByText('The impact assessment failed')).toBeInTheDocument();
    expect(screen.getByText('No AI model is available.')).toBeInTheDocument();
  });
});
