import { describe, expect, it } from "vitest";
import { dropStatus, displayDate, occurrenceWindow, sortDropsForDisplay, type ScheduledDropItem } from "@/lib/create/scheduled-drops";

const ISO = (s: string) => new Date(s);

describe("scheduled-drops — one-off (recurrence: none)", () => {
  it("is upcoming before revealAt, live just after, past well after", () => {
    const item: ScheduledDropItem = { title: "New single", revealAt: "2027-03-10T00:00:00Z", recurrence: "none" };
    expect(dropStatus(item, ISO("2027-03-09T00:00:00Z"))).toBe("upcoming");
    expect(dropStatus(item, ISO("2027-03-10T00:00:01Z"))).toBe("live");
    expect(dropStatus(item, ISO("2027-03-11T12:00:00Z"))).toBe("live"); // within 48h window
    expect(dropStatus(item, ISO("2027-03-13T00:00:01Z"))).toBe("past"); // past the live window, stays revealed forever
  });

  it("never reverts to upcoming once revealed", () => {
    const item: ScheduledDropItem = { title: "Album", revealAt: "2020-01-01T00:00:00Z", recurrence: "none" };
    expect(dropStatus(item, ISO("2030-01-01T00:00:00Z"))).toBe("past");
  });
});

describe("scheduled-drops — weekly recurrence", () => {
  const item: ScheduledDropItem = { title: "Friday drop", revealAt: "2027-01-01T00:00:00Z", recurrence: "weekly" };

  it("computes the correct current/next occurrence window", () => {
    const w1 = occurrenceWindow(item, ISO("2027-01-08T00:00:00Z"));
    expect(w1.current.toISOString()).toBe("2027-01-08T00:00:00.000Z");
    expect(w1.next!.toISOString()).toBe("2027-01-15T00:00:00.000Z");

    const w2 = occurrenceWindow(item, ISO("2027-01-10T00:00:00Z")); // mid-cycle
    expect(w2.current.toISOString()).toBe("2027-01-08T00:00:00.000Z");
    expect(w2.next!.toISOString()).toBe("2027-01-15T00:00:00.000Z");
  });

  it("cycles live -> upcoming (for the next one), never settling at 'past'", () => {
    expect(dropStatus(item, ISO("2027-01-08T01:00:00Z"))).toBe("live");
    expect(dropStatus(item, ISO("2027-01-12T00:00:00Z"))).toBe("upcoming"); // waiting for next Friday
    expect(dropStatus(item, ISO("2027-01-15T00:00:01Z"))).toBe("live"); // next cycle
  });

  it("displayDate shows the next occurrence while waiting between cycles", () => {
    const d = displayDate(item, ISO("2027-01-12T00:00:00Z"));
    expect(d.toISOString()).toBe("2027-01-15T00:00:00.000Z");
  });

  it("before the very first occurrence, displayDate shows that first date", () => {
    const d = displayDate(item, ISO("2026-12-25T00:00:00Z"));
    expect(d.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("scheduled-drops — monthly recurrence is calendar-accurate, not a fixed period", () => {
  const item: ScheduledDropItem = { title: "Monthly drop", revealAt: "2027-01-31T00:00:00Z", recurrence: "monthly" };

  it("clamps an overflowing day to the real last day of later months", () => {
    // Jan 31 + 1 month has no Feb 31 -> real last day of Feb (2027 is not a leap year -> Feb 28)
    const w = occurrenceWindow(item, ISO("2027-02-15T00:00:00Z"));
    expect(w.current.toISOString()).toBe("2027-01-31T00:00:00.000Z");
    expect(w.next!.toISOString()).toBe("2027-02-28T00:00:00.000Z");
  });

  it("keeps finding the correct current cycle many months later", () => {
    const w = occurrenceWindow(item, ISO("2027-06-20T00:00:00Z"));
    // Mar 31, Apr 30, May 31 — current should be May 31, next June 30
    expect(w.current.toISOString()).toBe("2027-05-31T00:00:00.000Z");
    expect(w.next!.toISOString()).toBe("2027-06-30T00:00:00.000Z");
  });
});

describe("scheduled-drops — yearly recurrence", () => {
  it("steps by real calendar years", () => {
    const item: ScheduledDropItem = { title: "Annual drop", revealAt: "2025-06-01T00:00:00Z", recurrence: "yearly" };
    const w = occurrenceWindow(item, ISO("2027-07-01T00:00:00Z"));
    expect(w.current.toISOString()).toBe("2027-06-01T00:00:00.000Z");
    expect(w.next!.toISOString()).toBe("2028-06-01T00:00:00.000Z");
  });
});

describe("scheduled-drops — sortDropsForDisplay", () => {
  it("orders live first, then soonest-upcoming, then past", () => {
    const now = ISO("2027-03-10T06:00:00Z");
    const items: ScheduledDropItem[] = [
      { id: "future-far", title: "Far future", revealAt: "2027-06-01T00:00:00Z", recurrence: "none" },
      { id: "past-one", title: "Old release", revealAt: "2026-01-01T00:00:00Z", recurrence: "none" },
      { id: "just-live", title: "Just dropped", revealAt: "2027-03-10T00:00:00Z", recurrence: "none" },
      { id: "future-near", title: "Near future", revealAt: "2027-03-20T00:00:00Z", recurrence: "none" },
    ];
    const sorted = sortDropsForDisplay(items, now).map((i) => i.id);
    expect(sorted).toEqual(["just-live", "future-near", "future-far", "past-one"]);
  });
});
