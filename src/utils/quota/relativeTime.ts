/**
 * Relative time beside absolute time.
 *
 * A quota card used to say `08-13 14:30` and leave the arithmetic to the
 * reader. The absolute instant is what you need to plan around; the relative
 * one ("2d 7h") is what you need to *react* to. Showing both costs one
 * short span and removes the mental subtraction, so every date on a card now
 * carries its own countdown.
 *
 * Pure and clock-free — `nowMs` is always passed in, so every case is directly
 * testable and the caller decides how often it ticks (see `useNow`).
 */

import { DAY_MS, HOUR_MS, MINUTE_MS } from '@/utils/time/durations';

export interface RelativeTimeParts {
  /** Signed magnitude: positive is future, negative is past. */
  value: number;
  unit: 'day' | 'hour' | 'minute';
}

/**
 * Coarsest unit that still describes the gap, with a signed magnitude.
 *
 * Signed on purpose: the earlier timeline-local version clamped with
 * `Math.max(0, …)`, so a credit that expired last week read "in 1 minute" —
 * technically monotonic, actively misleading.
 *
 * Truncated, not rounded up, for two reasons. It is the ordinary countdown
 * convention ("2 hours left" holds from 2:59 down to 2:00), and rounding up
 * crosses the unit thresholds: `DAY_MS - 1` picks the hour unit and then
 * ceils to "24 hours", `HOUR_MS - 1` to "60 minutes". For a deadline it also
 * errs in the safe direction — never claiming more time than remains.
 *
 * Sub-minute gaps floor to a magnitude of 1 so nothing renders "in 0 minutes".
 */
export function relativeTimeParts(targetMs: number, nowMs: number): RelativeTimeParts {
  const delta = targetMs - nowMs;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);

  if (abs >= DAY_MS) return { value: sign * Math.floor(abs / DAY_MS), unit: 'day' };
  if (abs >= HOUR_MS) return { value: sign * Math.floor(abs / HOUR_MS), unit: 'hour' };
  return { value: sign * Math.max(1, Math.floor(abs / MINUTE_MS)), unit: 'minute' };
}

/**
 * Formatters are cached per locale: this runs once per quota row per minute,
 * and constructing an Intl formatter is the expensive part.
 */
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeFormatter(locale?: string): Intl.RelativeTimeFormat {
  const key = locale ?? '';
  const cached = relativeFormatters.get(key);
  if (cached) return cached;

  let formatter: Intl.RelativeTimeFormat;
  try {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
  } catch {
    // An unexpected `resolvedLanguage` throws RangeError rather than falling
    // back on its own. A countdown in the wrong language beats no card at all.
    formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' });
  }
  relativeFormatters.set(key, formatter);
  return formatter;
}

export interface CountdownParts {
  days?: number;
  hours?: number;
  minutes?: number;
}

/**
 * Time left until a future instant, in the two largest units that apply.
 *
 * A single unit was off by almost a whole unit: "in 2 days" covered everything
 * from 2d 0h to 2d 23h 59m. Two units keep the error under one unit of the
 * smaller kind: `2d 7h` from a day out, then `3h 27m` and `27m`, so the last
 * day is exact to the minute. A row that shows the countdown also shows the
 * clock time, which pins the exact minute at any distance.
 *
 * Truncated like `relativeTimeParts`, so it never claims more time than
 * remains. A zero second unit is dropped (`2d`, not `2d 0h`), and a gap under
 * a minute reads as one minute. Null for a past instant, which keeps the
 * worded `… ago` phrase instead.
 */
export function countdownParts(targetMs: number, nowMs: number): CountdownParts | null {
  const delta = targetMs - nowMs;
  if (delta < 0) return null;

  const days = Math.floor(delta / DAY_MS);
  const hours = Math.floor((delta % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((delta % HOUR_MS) / MINUTE_MS);

  if (days > 0) return hours > 0 ? { days, hours } : { days };
  if (hours > 0) return minutes > 0 ? { hours, minutes } : { hours };
  return { minutes: Math.max(1, minutes) };
}

interface NarrowDurationFormatter {
  format(duration: CountdownParts): string;
}

type DurationFormatCtor = new (
  locale: string | undefined,
  options: { style: 'narrow' }
) => NarrowDurationFormatter;

/**
 * Hand-built `2d 7h` for engines without `Intl.DurationFormat` (Chrome < 129,
 * Firefox < 136). English unit letters, which beats no countdown at all.
 */
const fallbackDurationFormatter: NarrowDurationFormatter = {
  format: ({ days, hours, minutes }) =>
    [
      days === undefined ? null : `${days}d`,
      hours === undefined ? null : `${hours}h`,
      minutes === undefined ? null : `${minutes}m`,
    ]
      .filter((part): part is string => part !== null)
      .join(' '),
};

const durationFormatters = new Map<string, NarrowDurationFormatter>();

function getDurationFormatter(locale?: string): NarrowDurationFormatter {
  const key = locale ?? '';
  const cached = durationFormatters.get(key);
  if (cached) return cached;

  // Typed by hand: the project's lib target predates Intl.DurationFormat.
  const Ctor = (Intl as unknown as { DurationFormat?: DurationFormatCtor }).DurationFormat;
  let formatter = fallbackDurationFormatter;
  if (Ctor) {
    try {
      formatter = new Ctor(locale, { style: 'narrow' });
    } catch {
      formatter = new Ctor(undefined, { style: 'narrow' });
    }
  }
  durationFormatters.set(key, formatter);
  return formatter;
}

/**
 * Countdown for a future instant (`2d 7h` / `2天7小时`), worded phrase for a
 * past one (`3 hours ago`). The countdown drops "in": with no "ago" after it,
 * a bare duration already reads as time remaining.
 */
export function formatRelativeInstant(targetMs: number, nowMs: number, locale?: string): string {
  const countdown = countdownParts(targetMs, nowMs);
  if (countdown) return getDurationFormatter(locale).format(countdown);
  const { value, unit } = relativeTimeParts(targetMs, nowMs);
  return getRelativeFormatter(locale).format(value, unit);
}

/**
 * Absolute instant in the shape every quota row already uses (`MM-DD HH:mm`,
 * browser-local, 24-hour). Kept in one place so the reset labels baked at fetch
 * time and the ones formatted at render time can never drift apart.
 */
export function formatInstantShort(ms: number): string {
  if (!Number.isFinite(ms)) return '-';
  return new Date(ms).toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function localeDayIndex(ms: number): number {
  const date = new Date(ms);
  // Local midnight as a UTC day count, so a DST shift can't move the boundary.
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function formatLocalized(
  ms: number,
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions
): string {
  try {
    return new Date(ms).toLocaleString(locale, options);
  } catch {
    return new Date(ms).toLocaleString(undefined, options);
  }
}

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
};

/**
 * The absolute instant, written as short as it can be without becoming
 * ambiguous relative to `nowMs`:
 *
 * - today: `16:10`
 * - one to six calendar days ahead: `Sun 20:00`
 * - anything else (further out, or an earlier day): `11/22 20:00`
 *
 * A weekly window always resets less than seven days out, so the weekday
 * covers it. The same weekday a week out would read like today, so day seven
 * and beyond get the date. Past days also get the date, since "Sun" would
 * suggest the coming Sunday.
 */
export function formatInstantCompact(ms: number, nowMs: number, locale?: string): string {
  if (!Number.isFinite(ms)) return '-';
  const dayOffset = localeDayIndex(ms) - localeDayIndex(nowMs);

  if (dayOffset === 0) return formatLocalized(ms, locale, TIME_OPTIONS);
  if (dayOffset > 0 && dayOffset < 7) {
    return formatLocalized(ms, locale, { weekday: 'short', ...TIME_OPTIONS });
  }
  const date = formatLocalized(ms, locale, { month: '2-digit', day: '2-digit' });
  return `${date} ${formatLocalized(ms, locale, TIME_OPTIONS)}`;
}

export interface ResetDisplay {
  absolute: string;
  /** Null when no usable instant was available — render the absolute half alone. */
  relative: string | null;
}

/**
 * Pair an already-formatted absolute label with a freshly computed relative one.
 *
 * The absolute label wins when present because providers bake it at fetch time
 * and some of them cannot be reproduced at render (`formatCodexResetLabel`
 * resolves `reset_after_seconds` against the fetch-time clock). The instant is
 * only used for the relative half, and its absence degrades to exactly the
 * pre-existing rendering — which is what a store entry cached by an older
 * build, with no `resetAtMs` field, will hit.
 *
 * A baked label that is exactly `formatInstantShort(atMs)` carries nothing the
 * instant doesn't, so it is rewritten in the compact, now-relative form
 * (`Sun 20:00`). That form has to be computed at render, since "today" moves.
 * A label that differs, such as xAI's worded `Reset at …` or one resolved
 * against a different clock, is kept as given.
 *
 * Returns null when there is nothing worth rendering at all.
 */
export function buildResetDisplay(
  absoluteLabel: string | undefined | null,
  atMs: number | undefined | null,
  nowMs: number,
  locale?: string
): ResetDisplay | null {
  const trimmed = typeof absoluteLabel === 'string' ? absoluteLabel.trim() : '';
  const baked = trimmed && trimmed !== '-' ? trimmed : null;
  const usableMs = typeof atMs === 'number' && Number.isFinite(atMs) ? atMs : null;

  if (usableMs === null) return baked === null ? null : { absolute: baked, relative: null };

  return {
    absolute:
      baked !== null && baked !== formatInstantShort(usableMs)
        ? baked
        : formatInstantCompact(usableMs, nowMs, locale),
    relative: formatRelativeInstant(usableMs, nowMs, locale),
  };
}
