import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { activity, message } from '../../test/fixtures';
import { AssistantMessage } from './AssistantMessage';
import { ResearchActivityList } from './ResearchActivityList';

describe('AssistantMessage', () => {
  it('shows the error message of a failed answer', () => {
    renderWithProviders(
      <AssistantMessage
        message={message({ status: 'error', content: '', errorMessage: 'The provider timed out.' })}
        canRegenerate={false}
      />,
    );
    expect(screen.getByText('The provider timed out.')).toBeInTheDocument();
  });

  it('marks stopped answers and offers regeneration on the last answer', async () => {
    const onRegenerate = vi.fn();
    renderWithProviders(
      <AssistantMessage
        message={message({ status: 'stopped', content: 'Partial' })}
        canRegenerate
        onRegenerate={onRegenerate}
      />,
    );
    expect(screen.getByText(/Generation was stopped/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Regenerate answer' }));
    expect(onRegenerate).toHaveBeenCalled();
  });

  it('collapses live research activity into an expandable section', async () => {
    renderWithProviders(
      <AssistantMessage
        message={message({ researchRunId: null })}
        canRegenerate={false}
        liveActivities={[
          activity({ id: 'a', status: 'completed' }),
          activity({ id: 'b', status: 'failed', label: 'Searching BIO2' }),
        ]}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Research activity (2 steps)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(screen.getByText('Searching BIO2')).toBeInTheDocument();
  });
});

describe('ResearchActivityList', () => {
  it('renders exactly the reported activities with their status', () => {
    renderWithProviders(
      <ResearchActivityList
        activities={[
          activity({ id: '1', status: 'running', label: 'Searching Microsoft Learn: “MFA”' }),
          activity({
            id: '2',
            status: 'completed',
            label: 'Classified question',
            detail: 'how-to',
          }),
          activity({ id: '3', status: 'failed', label: 'Fetching article' }),
          activity({ id: '4', status: 'skipped', label: 'Compliance analysis' }),
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('data-status'))).toEqual([
      'running',
      'completed',
      'failed',
      'skipped',
    ]);
    expect(screen.getByText('Searching Microsoft Learn: “MFA”')).toBeInTheDocument();
    expect(screen.getByLabelText('Failed')).toBeInTheDocument();
    expect(screen.getByLabelText('Skipped')).toBeInTheDocument();
  });
});
