/**
 * Relative-time formatting for quota cards.
 */

import { describe, expect, test } from 'bun:test';
import {
  buildResetDisplay,
  countdownParts,
  formatInstantCompact,
  formatInstantShort,
  formatQuotaResetTime,
  formatRelativeInstant,
  relativeTimeParts,
} from '@/utils/quota';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

const NOW = new Date(2026, 7, 2, 12, 0, 0).getTime();

describe('relativeTimeParts', () => {
  test('picks the coarsest unit that still describes the gap', () => {
    expect(relativeTimeParts(NOW + DAY_MS, NOW)).toEqual({ value: 1, unit: 'day' });
    expect(relativeTimeParts(NOW + HOUR_MS, NOW)).toEqual({ value: 1, unit: 'hour' });
    expect(relativeTimeParts(NOW + 30_000, NOW)).toEqual({ value: 1, unit: 'minute' });
  });

  test('never renders a magnitude that should have been the next unit up', () => {
    // Rounding up here would produce "24 hours" and "60 minutes".
    expect(relativeTimeParts(NOW + DAY_MS - 1, NOW)).toEqual({ value: 23, unit: 'hour' });
    expect(relativeTimeParts(NOW + HOUR_MS - 1, NOW)).toEqual({ value: 59, unit: 'minute' });
  });

  test('truncates, so a deadline never appears further off than it is', () => {
    expect(relativeTimeParts(NOW + 11 * DAY_MS + 1, NOW)).toEqual({ value: 11, unit: 'day' });
    expect(relativeTimeParts(NOW + 11 * DAY_MS + 23 * HOUR_MS, NOW)).toEqual({
      value: 11,
      unit: 'day',
    });
    expect(relativeTimeParts(NOW + 90 * MINUTE_MS, NOW)).toEqual({ value: 1, unit: 'hour' });
  });

  test('past instants are negative rather than clamped to zero', () => {
    // The timeline-local predecessor clamped with Math.max(0, …), so an expired
    // credit read "in 1 minute".
    expect(relativeTimeParts(NOW - 3 * DAY_MS, NOW)).toEqual({ value: -3, unit: 'day' });
    expect(relativeTimeParts(NOW - 2 * HOUR_MS, NOW)).toEqual({ value: -2, unit: 'hour' });
  });

  test('sub-minute magnitudes floor to 1 in both directions', () => {
    expect(relativeTimeParts(NOW + 1, NOW)).toEqual({ value: 1, unit: 'minute' });
    expect(relativeTimeParts(NOW, NOW)).toEqual({ value: 1, unit: 'minute' });
    expect(relativeTimeParts(NOW - 1, NOW)).toEqual({ value: -1, unit: 'minute' });
  });
});

describe('countdownParts', () => {
  test('uses the two largest units that apply', () => {
    expect(countdownParts(NOW + 2 * DAY_MS + 7 * HOUR_MS + 32 * MINUTE_MS, NOW)).toEqual({
      days: 2,
      hours: 7,
    });
    expect(countdownParts(NOW + 3 * HOUR_MS + 27 * MINUTE_MS, NOW)).toEqual({
      hours: 3,
      minutes: 27,
    });
    expect(countdownParts(NOW + 27 * MINUTE_MS, NOW)).toEqual({ minutes: 27 });
  });

  test('truncates, so it never claims more time than remains', () => {
    expect(countdownParts(NOW + DAY_MS - 1, NOW)).toEqual({ hours: 23, minutes: 59 });
    expect(countdownParts(NOW + HOUR_MS - 1, NOW)).toEqual({ minutes: 59 });
    expect(countdownParts(NOW + 2 * DAY_MS + 23 * HOUR_MS + 59 * MINUTE_MS, NOW)).toEqual({
      days: 2,
      hours: 23,
    });
  });

  test('drops a zero second unit', () => {
    expect(countdownParts(NOW + 2 * DAY_MS + 30 * MINUTE_MS, NOW)).toEqual({ days: 2 });
    expect(countdownParts(NOW + 3 * HOUR_MS + 30_000, NOW)).toEqual({ hours: 3 });
  });

  test('reads a sub-minute gap as one minute', () => {
    expect(countdownParts(NOW, NOW)).toEqual({ minutes: 1 });
    expect(countdownParts(NOW + 30_000, NOW)).toEqual({ minutes: 1 });
  });

  test('returns null for a past instant', () => {
    expect(countdownParts(NOW - 1, NOW)).toBeNull();
  });
});

describe('formatRelativeInstant', () => {
  test('renders a future instant as a compact countdown', () => {
    expect(formatRelativeInstant(NOW + 2 * DAY_MS + 7 * HOUR_MS + 32 * MINUTE_MS, NOW, 'en')).toBe(
      '2d 7h'
    );
    expect(formatRelativeInstant(NOW + 3 * HOUR_MS + 27 * MINUTE_MS, NOW, 'en')).toBe('3h 27m');
    expect(formatRelativeInstant(NOW + 27 * MINUTE_MS, NOW, 'en')).toBe('27m');
    expect(formatRelativeInstant(NOW + 2 * DAY_MS, NOW, 'en')).toBe('2d');
  });

  test('renders in the requested locale', () => {
    expect(formatRelativeInstant(NOW + 2 * DAY_MS + 7 * HOUR_MS, NOW, 'zh-CN')).toContain('天');
    expect(formatRelativeInstant(NOW + 2 * DAY_MS + 7 * HOUR_MS, NOW, 'zh-TW')).toContain('天');
    expect(formatRelativeInstant(NOW + 2 * DAY_MS, NOW, 'ru')).toBeTruthy();
  });

  test('keeps the worded phrase for a past instant', () => {
    expect(formatRelativeInstant(NOW - 3 * DAY_MS, NOW, 'en')).toBe('3 days ago');
    expect(formatRelativeInstant(NOW - 2 * HOUR_MS, NOW, 'en')).toBe('2 hours ago');
  });

  test('falls back instead of throwing on an unusable locale tag', () => {
    expect(() => formatRelativeInstant(NOW + DAY_MS, NOW, 'not-a-locale!!')).not.toThrow();
    expect(formatRelativeInstant(NOW + DAY_MS, NOW, 'not-a-locale!!')).toBeTruthy();
    expect(() => formatRelativeInstant(NOW - DAY_MS, NOW, 'not-a-locale!!')).not.toThrow();
  });
});

describe('formatInstantCompact', () => {
  // NOW is Sunday 2026-08-02 12:00 local.
  test('shows only the time for today', () => {
    expect(formatInstantCompact(new Date(2026, 7, 2, 16, 10).getTime(), NOW, 'en')).toBe('16:10');
    expect(formatInstantCompact(new Date(2026, 7, 2, 0, 5).getTime(), NOW, 'en')).toBe('00:05');
  });

  test('shows the weekday for one to six days ahead', () => {
    expect(formatInstantCompact(new Date(2026, 7, 3, 0, 0).getTime(), NOW, 'en')).toBe('Mon 00:00');
    expect(formatInstantCompact(new Date(2026, 7, 8, 20, 0).getTime(), NOW, 'en')).toBe(
      'Sat 20:00'
    );
  });

  test('shows the date a week or more out, and for earlier days', () => {
    const weekOut = new Date(2026, 7, 9, 12, 0).getTime();
    expect(formatInstantCompact(weekOut, NOW, 'en')).toBe('08/09 12:00');
    const yesterday = new Date(2026, 7, 1, 20, 0).getTime();
    expect(formatInstantCompact(yesterday, NOW, 'en')).toBe('08/01 20:00');
  });

  test('localizes the weekday and survives an unusable locale tag', () => {
    const tomorrow = new Date(2026, 7, 3, 9, 0).getTime();
    expect(formatInstantCompact(tomorrow, NOW, 'zh-CN')).toContain('周一');
    expect(formatInstantCompact(tomorrow, NOW, 'not-a-locale!!')).toContain('09:00');
  });

  test('degrades to a dash rather than "Invalid Date"', () => {
    expect(formatInstantCompact(Number.NaN, NOW, 'en')).toBe('-');
  });
});

describe('formatInstantShort', () => {
  test('matches the shape the baked reset labels already use', () => {
    const iso = new Date(2026, 7, 13, 14, 30).toISOString();
    expect(formatInstantShort(new Date(iso).getTime())).toBe(formatQuotaResetTime(iso));
  });

  test('degrades to a dash rather than "Invalid Date"', () => {
    expect(formatInstantShort(Number.NaN)).toBe('-');
  });
});

describe('buildResetDisplay', () => {
  test('rewrites a plain baked label in the compact form', () => {
    const at = NOW + 2 * DAY_MS + 8 * HOUR_MS;
    const display = buildResetDisplay(formatInstantShort(at), at, NOW, 'en');
    expect(display).toEqual({ absolute: 'Tue 20:00', relative: '2d 8h' });
  });

  test('keeps a baked label that says more than the instant', () => {
    // xAI's worded label, or one resolved against a different clock.
    const display = buildResetDisplay('Reset at 08-13 14:30', NOW + 11 * DAY_MS, NOW, 'en');
    expect(display).toEqual({ absolute: 'Reset at 08-13 14:30', relative: '11d' });
  });

  test('keeps the baked label alone when the instant is missing', () => {
    // A store entry cached by an older build carries resetLabel but no resetAtMs.
    expect(buildResetDisplay('08-13 14:30', null, NOW, 'en')).toEqual({
      absolute: '08-13 14:30',
      relative: null,
    });
    expect(buildResetDisplay('08-13 14:30', undefined, NOW, 'en')?.relative).toBeNull();
  });

  test('derives the absolute half from the instant when no label was baked', () => {
    const display = buildResetDisplay(undefined, NOW + 2 * HOUR_MS, NOW, 'en');
    expect(display).toEqual({ absolute: '14:00', relative: '2h' });
  });

  test('returns null when there is nothing to render', () => {
    expect(buildResetDisplay(undefined, null, NOW, 'en')).toBeNull();
    expect(buildResetDisplay('', null, NOW, 'en')).toBeNull();
    expect(buildResetDisplay('   ', null, NOW, 'en')).toBeNull();
    // '-' is the providers' own placeholder for "no reset known".
    expect(buildResetDisplay('-', null, NOW, 'en')).toBeNull();
  });

  test('treats a placeholder label with a real instant as renderable', () => {
    const display = buildResetDisplay('-', NOW + DAY_MS, NOW, 'en');
    expect(display).toEqual({ absolute: 'Mon 12:00', relative: '1d' });
  });

  test('rejects a non-finite instant', () => {
    expect(buildResetDisplay(undefined, Number.NaN, NOW, 'en')).toBeNull();
    expect(
      buildResetDisplay('08-13 14:30', Number.POSITIVE_INFINITY, NOW, 'en')?.relative
    ).toBeNull();
  });
});
