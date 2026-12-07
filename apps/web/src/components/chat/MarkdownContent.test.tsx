import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { citation } from '../../test/fixtures';
import { CitationContext } from '../citations/CitationContext';
import { MarkdownContent } from './MarkdownContent';

function renderMarkdown(content: string, openCitation = vi.fn()) {
  const citations = [
    citation({ index: 1, title: 'Conditional Access overview' }),
    citation({ index: 2, title: 'MFA' }),
  ];
  const result = renderWithProviders(
    <CitationContext.Provider value={{ openCitation }}>
      <MarkdownContent content={content} citations={citations} />
    </CitationContext.Provider>,
  );
  return { ...result, openCitation, citations };
}

describe('MarkdownContent citations', () => {
  it('turns [n] markers in prose into citation buttons that open the source', async () => {
    const { openCitation, citations } = renderMarkdown('Policies are if-then statements [1][2].');
    const button = screen.getByRole('button', { name: 'Source 1: Conditional Access overview' });
    expect(button).toHaveTextContent('1');
    expect(screen.getByRole('button', { name: 'Source 2: MFA' })).toBeInTheDocument();
    await userEvent.click(button);
    expect(openCitation).toHaveBeenCalledWith(citations[0]);
  });

  it('leaves markers in code blocks and inline code untouched', () => {
    const { container } = renderMarkdown(
      'Use `$array[1]` here.\n\n```powershell\n$items[1] = "x"\nWrite-Output $items[2]\n```\n',
    );
    expect(screen.queryAllByRole('button', { name: /^Source/ })).toHaveLength(0);
    const code = container.querySelector('pre code');
    expect(code?.textContent).toContain('$items[1] = "x"');
    expect(code?.textContent).toContain('$items[2]');
    expect(container.querySelector('p code')?.textContent).toBe('$array[1]');
  });

  it('renders unknown citation numbers as plain text', () => {
    const { container } = renderMarkdown('Unknown source [9] and known [1].');
    expect(screen.getAllByRole('button', { name: /^Source/ })).toHaveLength(1);
    expect(container.textContent).toContain('Unknown source [9]');
  });

  it('opens links in a new tab safely and renders code blocks with a copy button', () => {
    renderMarkdown('[Docs](https://learn.microsoft.com)\n\n```json\n{"a": 1}\n```');
    const link = screen.getByRole('link', { name: 'Docs' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeInTheDocument();
    expect(within(document.body).getByText('json')).toBeInTheDocument();
  });

  it('does not render unsafe link protocols as links', () => {
    renderMarkdown('[click](javascript:alert(1))');
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('click')).toBeInTheDocument();
  });
});
