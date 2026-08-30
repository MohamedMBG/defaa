import { CABINET_DEFAULT_TIME_ZONE } from "@dossier-calm/contracts";

import { uiLocale } from "./i18n";

/**
 * The calendar week, computed in the CABINET's timezone.
 *
 * Every function here takes the zone explicitly (defaulting to
 * `CABINET_DEFAULT_TIME_ZONE`, the same constant the deadline urgency helpers
 * use) and takes `now`/`reference` as arguments rather than reading the clock.
 * "Which day does this sitting fall on" is a calendar question, and the answer
 * must not depend on where the browser, the server, or the test runner happens
 * to be (AGENTS.md §2, §5).
 *
 * Timestamps are stored and transported in UTC; this module is the presentation
 * boundary that converts them, and nothing else in the web app does date maths
 * of its own.
 */

const DAY_MS = 86_400_000;

/**
 * Catalogue keys for the Arabic day names, indexed by `Date#getUTCDay()`
 * (0 = Sunday), so the label always follows the date rather than the column.
 */
const DAY_LABEL_KEYS = [
  "calendar.day.sun",
  "calendar.day.mon",
  "calendar.day.tue",
  "calendar.day.wed",
  "calendar.day.thu",
  "calendar.day.fri",
  "calendar.day.sat",
] as const;

/**
 * Intl formatters are immutable and expensive to build, and one week can ask
 * for the zoned fields of a hundred events. The cache is keyed by timezone and
 * holds nothing but formatters, so it is memoisation rather than shared state.
 */
const fieldFormatters = new Map<string, Intl.DateTimeFormat>();

interface ZonedFields {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * The wall-clock fields an instant shows in `timeZone`.
 *
 * `en-CA` is used only because it formats numerically and predictably; the
 * output is an internal computation and never reaches a screen, so this is not
 * a user-facing locale (AGENTS.md §4).
 */
function fieldsOf(instant: Date, timeZone: string): ZonedFields {
  let formatter = fieldFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    fieldFormatters.set(timeZone, formatter);
  }

  const parts = formatter.formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    // Some ICU builds render midnight as hour 24 under h23.
    hour: value("hour") % 24,
    minute: value("minute"),
    second: value("second"),
  };
}

/** How far `timeZone` sits from UTC at a given instant, including any DST shift. */
function offsetMs(instant: Date, timeZone: string): number {
  const fields = fieldsOf(instant, timeZone);
  const asIfUtc = Date.UTC(
    fields.year,
    fields.month - 1,
    fields.day,
    fields.hour,
    fields.minute,
    fields.second,
  );
  // The formatter drops milliseconds, so compare against the floored instant.
  return asIfUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The instant at which a given calendar date begins in `timeZone`.
 *
 * Resolved in two passes because the offset itself depends on the instant:
 * Morocco leaves UTC+1 for the month of Ramadan, so the naive guess can land on
 * the wrong side of a transition. The second pass re-reads the offset at the
 * corrected instant.
 */
function startOfDayInstant(year: number, month: number, day: number, timeZone: string): Date {
  const naive = Date.UTC(year, month - 1, day);
  const firstGuess = naive - offsetMs(new Date(naive), timeZone);
  return new Date(naive - offsetMs(new Date(firstGuess), timeZone));
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * The calendar day an instant falls on in `timeZone`, as `YYYY-MM-DD`. This is
 * the bucket key that places an event in a week cell: two instants share a cell
 * when — and only when — they share this key.
 */
export function zonedDayKey(instant: Date, timeZone: string = CABINET_DEFAULT_TIME_ZONE): string {
  const fields = fieldsOf(instant, timeZone);
  return `${fields.year}-${pad(fields.month)}-${pad(fields.day)}`;
}

/** One column of the week grid. */
export interface CalendarDay {
  /** `YYYY-MM-DD` in the cabinet timezone — the key events are matched against. */
  key: string;
  /** The instant this day begins. */
  start: Date;
  /** The instant the NEXT day begins — an exclusive upper bound, like the API's `to`. */
  end: Date;
  /** Catalogue key of the Arabic day name. */
  labelKey: string;
  isToday: boolean;
}

/**
 * The seven days of the week containing `reference`, Monday first.
 *
 * Monday is the start because that is the week a Moroccan firm works and the
 * courts sit; the weekend closes it. Column order in the DOM is chronological —
 * the RTL document places the first column on the right, so the week reads
 * right to left without any mirroring logic here (AGENTS.md §4).
 */
export function buildWeek(
  reference: Date,
  now: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): CalendarDay[] {
  const fields = fieldsOf(reference, timeZone);
  // A pure calendar date carries no offset, so day arithmetic on it is exact.
  const referenceDate = Date.UTC(fields.year, fields.month - 1, fields.day);
  const daysFromMonday = (new Date(referenceDate).getUTCDay() + 6) % 7;
  const todayKey = zonedDayKey(now, timeZone);

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(referenceDate + (index - daysFromMonday) * DAY_MS);
    const next = new Date(referenceDate + (index - daysFromMonday + 1) * DAY_MS);
    const key = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

    return {
      key,
      start: startOfDayInstant(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
        timeZone,
      ),
      end: startOfDayInstant(
        next.getUTCFullYear(),
        next.getUTCMonth() + 1,
        next.getUTCDate(),
        timeZone,
      ),
      labelKey: DAY_LABEL_KEYS[date.getUTCDay()]!,
      isToday: key === todayKey,
    };
  });
}

/**
 * Moves a reference instant a whole number of CALENDAR days, returning the
 * instant that day begins. Day arithmetic is done on the bare date so a DST
 * transition shortens or lengthens the day rather than shifting the result onto
 * a neighbouring one.
 */
export function shiftDays(
  reference: Date,
  days: number,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): Date {
  const fields = fieldsOf(reference, timeZone);
  const shifted = new Date(Date.UTC(fields.year, fields.month - 1, fields.day) + days * DAY_MS);
  return startOfDayInstant(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
    timeZone,
  );
}

/** Moves a reference instant a whole number of weeks, staying on the same weekday. */
export function shiftWeeks(
  reference: Date,
  weeks: number,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): Date {
  return shiftDays(reference, weeks * 7, timeZone);
}

/**
 * The `[start, end)` window of the calendar day an instant falls on — جلسات
 * اليوم as a query. `end` is EXCLUSIVE: it is the instant the next day begins.
 */
export function dayRange(
  instant: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): { start: Date; end: Date } {
  return { start: shiftDays(instant, 0, timeZone), end: shiftDays(instant, 1, timeZone) };
}

/**
 * The `[from, to)` window to ask the API for. `to` is EXCLUSIVE — it is the
 * instant the week after begins — matching `hearingListQuerySchema` and
 * `deadlineListQuerySchema`, so an event at exactly midnight is returned for
 * one week only.
 */
export function weekRange(days: CalendarDay[]): { from: Date; to: Date } {
  return { from: days[0]!.start, to: days[days.length - 1]!.end };
}

/**
 * Buckets dated records into the day cells they actually fall in. A record
 * outside the week is dropped rather than pinned to an edge cell: a hearing
 * shown on the wrong day is worse than one not shown at all.
 */
export function groupByDay<T>(
  items: readonly T[],
  instantOf: (item: T) => Date,
  days: readonly CalendarDay[],
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
): Map<string, T[]> {
  const buckets = new Map<string, T[]>(days.map((day) => [day.key, []]));
  for (const item of items) {
    const bucket = buckets.get(zonedDayKey(instantOf(item), timeZone));
    if (bucket) bucket.push(item);
  }
  return buckets;
}

/** `HH:mm` in the cabinet timezone. */
export function formatZonedTime(
  instant: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
  locale: string = uiLocale,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

/** Day and month, e.g. `19 غشت`, in the cabinet timezone. */
export function formatZonedDayMonth(
  instant: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
  locale: string = uiLocale,
): string {
  return new Intl.DateTimeFormat(locale, { timeZone, day: "numeric", month: "long" }).format(
    instant,
  );
}

/** Day, month, and year, e.g. `19 غشت 2026`, in the cabinet timezone. */
export function formatZonedDate(
  instant: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
  locale: string = uiLocale,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(instant);
}

/** The day number alone, for the week header. */
export function formatZonedDayNumber(
  instant: Date,
  timeZone: string = CABINET_DEFAULT_TIME_ZONE,
  locale: string = uiLocale,
): string {
  return new Intl.DateTimeFormat(locale, { timeZone, day: "numeric" }).format(instant);
}

export { CABINET_DEFAULT_TIME_ZONE };
