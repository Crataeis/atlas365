import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { IDS, mockFetch, notification } from '../../test/fixtures';
import { NotificationsBell } from './NotificationsBell';

afterEach(() => vi.unstubAllGlobals());

describe('NotificationsBell', () => {
  it('shows the unread count and marks all notifications as read', async () => {
    const reads: unknown[] = [];
    let unread = 2;
    const fetchMock = mockFetch({
      'GET /api/notifications?limit=20': () => ({
        items: [
          notification({ read: unread === 0 }),
          notification({
            id: 'a4b5c6d7-e8f9-4a0b-9c2d-000000000002',
            kind: 'source-failure',
            title: 'MSRC sync failed',
            itemId: null,
            read: unread === 0,
          }),
        ],
        total: 2,
        unread,
      }),
      'POST /api/notifications/read': (init) => {
        reads.push(JSON.parse(String(init?.body)));
        unread = 0;
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<NotificationsBell />);

    const bell = await screen.findByRole('button', { name: 'Notifications (2 unread)' });
    expect(screen.getByText('2')).toBeInTheDocument();
    await user.click(bell);
    expect(await screen.findByText('MSRC sync failed')).toBeInTheDocument();
    expect(
      screen.getByText('Basic authentication for SMTP AUTH will be retired'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await vi.waitFor(() => expect(reads).toEqual([{ all: true }]));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/read', expect.anything());
  });

  it('marks a single notification as read when it is opened', async () => {
    const reads: unknown[] = [];
    mockFetch({
      'GET /api/notifications?limit=20': () => ({ items: [notification()], total: 1, unread: 1 }),
      'POST /api/notifications/read': (init) => {
        reads.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<NotificationsBell />);
    await user.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }));
    await user.click(await screen.findByRole('button', { name: /Unread: Deprecation/ }));
    await vi.waitFor(() => expect(reads).toEqual([{ ids: [IDS.notification] }]));
  });
});
