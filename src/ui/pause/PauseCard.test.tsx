// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../data/db';

// Spec 661: the Pause card's open stage. The checked inbox map ships empty, so a seeded one stands in for it here.
const mock = vi.hoisted(() => ({
  clearNightPause: vi.fn().mockResolvedValue(undefined),
  openPausedApp: vi.fn().mockResolvedValue(undefined),
  go: vi.fn(),
  links: { 'com.instagram.android': { uri: 'instagram://direct-inbox' } },
}));
vi.mock('../../platform/nightPause', () => ({ clearNightPause: mock.clearNightPause, openPausedApp: mock.openPausedApp, pauseInboxLinks: () => mock.links }));
vi.mock('../shell/router', () => ({ go: mock.go }));
import { PauseCard } from './PauseCard';

beforeEach(async () => {
  vi.clearAllMocks();
  // The card's "more below" cue watches sizes; jsdom has no ResizeObserver.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  await db.settings.clear();
  await db.ledger.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const openStage = (app: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Open ${app} anyway` }));
  return screen.getByRole('group', { name: /^Why\?/ });
};

describe('spec 661: "Reply to someone" opens the inbox', () => {
  it('with Reply on a mapped app the button reads "Open messages for 10 min" and the link goes with the same quiet time', async () => {
    const close = vi.fn();
    render(<PauseCard packageName="com.instagram.android" close={close} />);
    const why = openStage('Instagram');
    expect(screen.getByRole('button', { name: 'Open for 10 min' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reply to someone' }));
    expect(why.querySelector('[aria-pressed="true"]')?.textContent).toBe('Reply to someone');
    fireEvent.click(screen.getByRole('button', { name: 'Open messages for 10 min' }));
    await waitFor(() => expect(mock.openPausedApp).toHaveBeenCalledWith('com.instagram.android', 600000, { uri: 'instagram://direct-inbox' }), { timeout: 5000 });
    expect(close).toHaveBeenCalled();
  });

  it('unticking Reply puts the label back, and no link is sent', async () => {
    render(<PauseCard packageName="com.instagram.android" close={vi.fn()} />);
    openStage('Instagram');
    fireEvent.click(screen.getByRole('button', { name: 'Reply to someone' }));
    expect(screen.getByRole('button', { name: 'Open messages for 10 min' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reply to someone' }));
    expect(screen.queryByRole('button', { name: 'Open messages for 10 min' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open for 10 min' }));
    await waitFor(() => expect(mock.openPausedApp).toHaveBeenCalledWith('com.instagram.android', 600000, null), { timeout: 5000 });
  });

  it('another reason on a mapped app opens it as today', async () => {
    render(<PauseCard packageName="com.instagram.android" close={vi.fn()} />);
    openStage('Instagram');
    fireEvent.click(screen.getByRole('button', { name: 'Quick check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open for 10 min' }));
    await waitFor(() => expect(mock.openPausedApp).toHaveBeenCalledWith('com.instagram.android', 600000, null), { timeout: 5000 });
  });

  it('Reply on an app with no link keeps "Open for 10 min" and sends no link', async () => {
    render(<PauseCard packageName="com.google.android.youtube" close={vi.fn()} />);
    openStage('YouTube');
    fireEvent.click(screen.getByRole('button', { name: 'Reply to someone' }));
    expect(screen.queryByRole('button', { name: /^Open messages/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open for 10 min' }));
    await waitFor(() => expect(mock.openPausedApp).toHaveBeenCalledWith('com.google.android.youtube', 600000, null), { timeout: 5000 });
  });
});
