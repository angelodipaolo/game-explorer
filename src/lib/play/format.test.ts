import { describe, expect, it } from "vitest";
import { runDates, runElapsed, runFor, runSince, runSinceShort } from "./format";

const local = (y: number, m: number, d = 1) => new Date(y, m - 1, d);

/**
 * A run as the formatter sees it. The defaults are the common case — a dated,
 * day-precision, closed run — so each test states only what it is about.
 */
const run = (over: Partial<Parameters<typeof runDates>[0]> = {}) => ({
  startedAt: local(2026, 8, 12),
  startedPrecision: "day",
  endedAt: local(2026, 9, 14),
  endedPrecision: "day",
  undated: false,
  ...over,
});

describe("runDates", () => {
  it("renders a day-precision range exactly as it always has", () => {
    expect(runDates(run())).toBe("12 Aug 2026 — 14 Sep 2026");
  });

  it("collapses a month-precision run that started and ended in one month", () => {
    // Not cosmetic. "Aug 2026 — Aug 2026" reads as a range whose two ends
    // happen to coincide; "Aug 2026" reads as the claim that was made, and a
    // run inside one month is the most common past run there is.
    const s = run({ startedAt: local(2026, 8), startedPrecision: "month", endedAt: local(2026, 8), endedPrecision: "month" });
    expect(runDates(s)).toBe("Aug 2026");
  });

  it("states one year once across months, and both across years", () => {
    expect(runDates(run({ startedAt: local(2026, 8), startedPrecision: "month", endedAt: local(2026, 10), endedPrecision: "month" }))).toBe("Aug — Oct 2026");
    expect(runDates(run({ startedAt: local(2025, 11), startedPrecision: "month", endedAt: local(2026, 2), endedPrecision: "month" }))).toBe("Nov 2025 — Feb 2026");
    // Dec → Jan is the boundary that a "same year" shortcut gets wrong.
    expect(runDates(run({ startedAt: local(2025, 12), startedPrecision: "month", endedAt: local(2026, 1), endedPrecision: "month" }))).toBe("Dec 2025 — Jan 2026");
  });

  it("renders each end at its own precision when they disagree", () => {
    // The mixed case is not exotic: the Finished button stamps a full
    // timestamp onto whatever start the run was backdated with, so this is
    // what the app produces by default.
    expect(runDates(run({ endedAt: local(2026, 10), endedPrecision: "month" }))).toBe("12 Aug 2026 — Oct 2026");
    expect(runDates(run({ startedAt: local(2026, 8), startedPrecision: "month", endedAt: local(2026, 10, 3) }))).toBe("Aug 2026 — 3 Oct 2026");
    // …and a mixed pair inside one month is still a range, because the two
    // ends are two different claims.
    expect(runDates(run({ startedAt: local(2026, 8), startedPrecision: "month", endedAt: local(2026, 8, 30) }))).toBe("Aug 2026 — 30 Aug 2026");
  });

  it("ends an open run with 'now', at whatever precision it started", () => {
    expect(runDates(run({ endedAt: null }))).toBe("12 Aug 2026 — now");
    expect(runDates(run({ startedAt: local(2026, 8), startedPrecision: "month", endedAt: null }))).toBe("Aug 2026 — now");
  });

  it("never shows an undated run's placeholder timestamps", () => {
    // They are the afternoon the row was typed in, not when it was played.
    expect(runDates(run({ undated: true }))).toBe("Date unknown");
    expect(runDates(run({ undated: true, startedPrecision: "month" }))).toBe("Date unknown");
  });

  it("falls back to a day for a precision the app does not know", () => {
    expect(runDates(run({ startedPrecision: "fortnight" }))).toBe("12 Aug 2026 — 14 Sep 2026");
  });
});

describe("runSince", () => {
  it("reads only the start, at its own precision", () => {
    expect(runSince({ startedAt: local(2026, 8, 12), startedPrecision: "day" })).toBe("12 Aug 2026");
    expect(runSince({ startedAt: local(2026, 8), startedPrecision: "month" })).toBe("Aug 2026");
  });
});

describe("runSinceShort", () => {
  it("drops this year and keeps any other", () => {
    const thisYear = new Date().getFullYear();
    expect(runSinceShort({ startedAt: new Date(thisYear, 7, 12), startedPrecision: "day" })).toBe("12 Aug");
    expect(runSinceShort({ startedAt: new Date(thisYear, 7, 1), startedPrecision: "month" })).toBe("Aug");
    expect(runSinceShort({ startedAt: new Date(thisYear - 1, 7, 12), startedPrecision: "day" })).toBe(`12 Aug ${thisYear - 1}`);
    expect(runSinceShort({ startedAt: new Date(thisYear - 1, 7, 1), startedPrecision: "month" })).toBe(`Aug ${thisYear - 1}`);
  });
});

describe("runElapsed", () => {
  const started = (startedAt: Date, startedPrecision = "day") => ({ startedAt, startedPrecision });

  it("climbs one unit at a time for a day-precision run", () => {
    const at = local(2026, 1, 10);
    expect(runElapsed(started(at), local(2026, 1, 10))).toBe("today");
    expect(runElapsed(started(at), local(2026, 1, 11))).toBe("1 day");
    expect(runElapsed(started(at), local(2026, 1, 15))).toBe("5 days");
    expect(runElapsed(started(at), local(2026, 1, 17))).toBe("1 week");
    expect(runElapsed(started(at), local(2026, 1, 31))).toBe("3 weeks");
    expect(runElapsed(started(at), local(2026, 2, 10))).toBe("1 month");
    expect(runElapsed(started(at), local(2026, 5, 10))).toBe("4 months");
    expect(runElapsed(started(at), local(2027, 1, 10))).toBe("1 year");
    expect(runElapsed(started(at), local(2028, 4, 10))).toBe("2 years");
  });

  it("changes unit exactly on the boundary, never a day early", () => {
    const at = local(2026, 1, 10);
    // 6 days is still days; the 7th is the first week.
    expect(runElapsed(started(at), local(2026, 1, 16))).toBe("6 days");
    expect(runElapsed(started(at), local(2026, 1, 17))).toBe("1 week");
    // 27 days is still weeks; 28 hands over to months rather than saying "4 weeks".
    expect(runElapsed(started(at), local(2026, 2, 6))).toBe("3 weeks");
    expect(runElapsed(started(at), local(2026, 2, 7))).toBe("1 month");
    // 11 months is still months; the 12th is a year.
    expect(runElapsed(started(at), local(2026, 12, 10))).toBe("11 months");
    expect(runElapsed(started(at), local(2027, 1, 10))).toBe("1 year");
  });

  it("does not count a month that has not come round to its day", () => {
    // The month number moving is not a month elapsed. 10 Mar → 9 Apr is 30
    // days, which the naive `monthsBetween` calls 1 and the rung below calls
    // 4 weeks — "1 month" is the honest rounding of 30 days, but it must come
    // from the day count crossing 28, not from the calendar flipping over.
    expect(runElapsed(started(local(2026, 3, 10)), local(2026, 4, 9))).toBe("1 month");
    // Two months on the calendar, one month and change in fact.
    expect(runElapsed(started(local(2026, 1, 31)), local(2026, 3, 29))).toBe("1 month");
    // …and the day it does come round, it counts.
    expect(runElapsed(started(local(2026, 1, 31)), local(2026, 3, 31))).toBe("2 months");
  });

  it("measures a month-precision run in whole months, never days or weeks", () => {
    // The stored day is scaffolding (GAMEEXPLOR-0037). Counting from it would
    // make the same run read "2 weeks" or "4 weeks" depending on where in the
    // month the placeholder landed — precision this run never claimed.
    const aug = started(local(2026, 8, 1), "month");
    expect(runElapsed(aug, local(2026, 8, 30))).toBe("this month");
    expect(runElapsed(aug, local(2026, 9, 1))).toBe("1 month");
    expect(runElapsed(aug, local(2026, 9, 30))).toBe("1 month");
    expect(runElapsed(aug, local(2026, 12, 15))).toBe("4 months");
    expect(runElapsed(aug, local(2028, 2, 1))).toBe("1 year");
  });

  it("does not let a month-precision run's placeholder day change the answer", () => {
    // Same claim ("Aug 2026"), two different stored days: one answer.
    const first = started(local(2026, 8, 1), "month");
    const last = started(local(2026, 8, 31), "month");
    const now = local(2026, 10, 5);
    expect(runElapsed(first, now)).toBe(runElapsed(last, now));
    expect(runElapsed(first, now)).toBe("2 months");
  });

  it("floors a start in the future rather than counting backwards", () => {
    // Clock skew between the mini and a phone, or a date typed ahead.
    expect(runElapsed(started(local(2026, 6, 10)), local(2026, 6, 1))).toBe("today");
    expect(runElapsed(started(local(2026, 6, 10), "month"), local(2026, 4, 1))).toBe("this month");
  });

  it("falls back to a day for a precision the app does not know", () => {
    expect(runElapsed(started(local(2026, 1, 10), "fortnight"), local(2026, 1, 15))).toBe("5 days");
  });
});

describe("runFor", () => {
  it("makes a phrase a caption can render without composing one", () => {
    expect(runFor({ startedAt: local(2026, 1, 10), startedPrecision: "day" }, local(2026, 1, 31))).toBe("3 weeks in");
    expect(runFor({ startedAt: local(2026, 1, 10), startedPrecision: "day" }, local(2028, 4, 10))).toBe("2 years in");
  });

  it("says 'started …' for the two floors, never 'today in'", () => {
    expect(runFor({ startedAt: local(2026, 1, 10), startedPrecision: "day" }, local(2026, 1, 10))).toBe("started today");
    expect(runFor({ startedAt: local(2026, 8, 1), startedPrecision: "month" }, local(2026, 8, 20))).toBe("started this month");
  });
});
