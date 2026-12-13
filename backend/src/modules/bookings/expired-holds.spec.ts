import { bookingBlockedUntil } from './expired-holds';

describe('bookingBlockedUntil', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

  it('lets a customer book with fewer than 5 expired holds in 24 hours', () => {
    expect(bookingBlockedUntil([1, 2, 3, 4].map(hoursAgo), now)).toBeNull();
    expect(bookingBlockedUntil([], now)).toBeNull();
  });

  it('blocks for 24 hours after the end of the fifth hold', () => {
    // Holds started 10, 8, 6, 4 and 2 hours ago; the last ended 1 h 45 min ago.
    const until = bookingBlockedUntil([10, 8, 6, 4, 2].map(hoursAgo), now);
    expect(until?.toISOString()).toBe('2026-12-10T10:15:00.000Z');
  });

  it('does not count five holds spread over more than 24 hours', () => {
    expect(bookingBlockedUntil([30, 20, 10, 5, 1].map(hoursAgo), now)).toBe(
      null,
    );
  });

  it('ends the block 24 hours after the last of the five', () => {
    // Five holds 40–30 hours ago: blocked until 6 h 15 min ago, so free now.
    expect(
      bookingBlockedUntil([40, 38, 35, 32, 30].map(hoursAgo), now),
    ).toBeNull();
    // A sixth one 20 hours ago makes the last five (38–20 hours ago) block until 24 h after it ended.
    const until = bookingBlockedUntil(
      [40, 38, 35, 32, 30, 20].map(hoursAgo),
      now,
    );
    expect(until?.toISOString()).toBe('2026-12-09T16:15:00.000Z');
  });
});
