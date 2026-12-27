/**
 * Universal recurring-launch / content-drop mechanism (ledger D29 — K-Direction's "recurring
 * artist launches" generalized into a reusable Builder section any customer can use for their own
 * concept: a product restock, a new episode, a seasonal menu, a monthly artist drop, etc.).
 *
 * Pure date math only — no DB, no scheduler process, no cron. A drop's status is derived fresh
 * from `now` every render, the same approach `countdown`'s section already uses for its own
 * target date, so a page that's merely reloaded/revisited always shows the true current state
 * without any background job keeping it in sync.
 */

export type DropRecurrence = "none" | "weekly" | "monthly" | "yearly";

export interface ScheduledDropItem {
  id?: string;
  title: string;
  description?: string;
  image?: string;
  /** ISO 8601 datetime of the FIRST (or only) occurrence. */
  revealAt: string;
  recurrence?: DropRecurrence;
  link?: string;
}

export type DropStatus = "upcoming" | "live" | "past";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Monthly/yearly deliberately do NOT use a fixed millisecond period (see addCalendarMonths below)
// — a monthly drop on Jan 31st lands on the real last day of each later month, not drifting.

function addCalendarMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // If the day overflowed (e.g. Jan 31 + 1 month -> Mar 3), clamp to the real last day of the target month.
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d;
}

/**
 * The most recent occurrence at-or-before `now`, and the next occurrence strictly after it. For
 * `recurrence: "none"`, both are the single fixed `revealAt` date (there is no "next").
 */
export function occurrenceWindow(item: Pick<ScheduledDropItem, "revealAt" | "recurrence">, now: Date): { current: Date; next: Date | null } {
  const base = new Date(item.revealAt);
  if (!Number.isFinite(base.getTime())) throw new RangeError("revealAt must be a valid ISO datetime.");
  const recurrence = item.recurrence ?? "none";
  if (recurrence === "none") return { current: base, next: null };

  if (recurrence === "weekly") {
    if (now.getTime() < base.getTime()) return { current: base, next: new Date(base.getTime() + WEEK_MS) };
    const elapsed = now.getTime() - base.getTime();
    const cycles = Math.floor(elapsed / WEEK_MS);
    const current = new Date(base.getTime() + cycles * WEEK_MS);
    return { current, next: new Date(current.getTime() + WEEK_MS) };
  }

  // monthly / yearly — calendar-accurate stepping, not a fixed millisecond period.
  const step = recurrence === "monthly" ? 1 : 12;
  if (now.getTime() < base.getTime()) return { current: base, next: addCalendarMonths(base, step) };
  let current = base, next = addCalendarMonths(base, step), n = 1;
  // Bounded loop: at most ~1200 steps covers 100 years monthly / 1200 years yearly — always terminates.
  while (next.getTime() <= now.getTime() && n < 1200) {
    current = next;
    next = addCalendarMonths(base, step * (n + 1));
    n++;
  }
  return { current, next };
}

/**
 * `liveWindowMs` controls how long a FRESHLY-reached occurrence is badged "live" before settling
 * into its steady state — "past" for a one-off drop (recurrence: "none", stays revealed forever
 * once its date arrives) or back to "upcoming" (counting toward the next occurrence) for a
 * recurring one. Default 48h — long enough to read as "the new thing", short enough not to claim
 * a weekly drop is still "live" six days later.
 */
export function dropStatus(item: Pick<ScheduledDropItem, "revealAt" | "recurrence">, now: Date, liveWindowMs = 48 * 60 * 60 * 1000): DropStatus {
  const { current } = occurrenceWindow(item, now);
  if (now.getTime() < current.getTime()) return "upcoming";
  const sinceReveal = now.getTime() - current.getTime();
  if (sinceReveal <= liveWindowMs) return "live";
  return (item.recurrence ?? "none") === "none" ? "past" : "upcoming";
}

/** The date a visitor should be shown as "this drop's date" right now: the first/next occurrence
 * while waiting for it, the occurrence that just happened while live/past. */
export function displayDate(item: Pick<ScheduledDropItem, "revealAt" | "recurrence">, now: Date): Date {
  const { current, next } = occurrenceWindow(item, now);
  if (now.getTime() < current.getTime()) return current; // haven't reached the first occurrence yet
  if (dropStatus(item, now) === "upcoming" && next) return next; // recurring, between cycles
  return current;
}

/** Sorts items for display: live first, then soonest-upcoming, then past — the order a real
 * "launches" section should read in, not insertion order. */
export function sortDropsForDisplay<T extends ScheduledDropItem>(items: readonly T[], now: Date): T[] {
  const rank: Record<DropStatus, number> = { live: 0, upcoming: 1, past: 2 };
  return [...items].sort((a, b) => {
    const ra = rank[dropStatus(a, now)], rb = rank[dropStatus(b, now)];
    if (ra !== rb) return ra - rb;
    return displayDate(a, now).getTime() - displayDate(b, now).getTime();
  });
}
