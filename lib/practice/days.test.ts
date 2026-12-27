import { describe, expect, it } from "vitest";
import { byDay, calendar, dayIn, levelOf } from "./days";
import { judged } from "./place";

const at = (iso: string) => Date.parse(iso);
const sydney = "Australia/Sydney";

describe("days", () => {
  it("are the person's own, wherever they are", () => {
    const evening = at("2026-12-26T13:30Z");
    expect(dayIn(sydney)(evening)).toBe("2026-12-27");
    expect(dayIn("Europe/Berlin")(evening)).toBe("2026-12-26");
    expect(dayIn("America/Los_Angeles")(at("2026-12-26T02:00Z"))).toBe("2026-12-25");
  });
  it("aren't lost or doubled when the clocks change", () => {
    // Sydney's day of 23 hours is 4 October 2026, that of 25 is 5 April.
    for (const now of ["2026-10-05T01:00Z", "2026-04-06T01:00Z"]) {
      const { weeks } = calendar([], { now: at(now), zone: sydney });
      const dates = weeks.flat().map((d) => d.date);
      expect(new Set(dates).size).toBe(dates.length);
      expect(dates.at(-1)).toBe(now.slice(0, 10));
      expect(dates.length).toBe(52 * 7 + weeks.at(-1)!.length);
    }
  });
  it("make 53 weeks that begin where the person's week does and end today", () => {
    const now = at("2026-12-27T01:00Z"); // a Sunday in Sydney
    const monday = calendar([], { now, zone: sydney, first: 1 });
    expect(monday.weeks).toHaveLength(53);
    expect(monday.weeks.at(-1)!.map((d) => d.date)).toEqual(["21", "22", "23", "24", "25", "26", "27"].map((d) => "2026-12-" + d));
    const sunday = calendar([], { now, zone: sydney, first: 7 });
    expect(sunday.weeks.at(-1)).toEqual([{ date: "2026-12-27", count: 0 }]);
    expect(sunday.weeks[0][0].date).toBe("2025-12-28");
  });
  it("count the answers of each, and leave out what is older", () => {
    const now = at("2026-12-27T01:00Z");
    const { total, active, most, months } = calendar([at("2026-12-26T14:00Z"), at("2026-12-26T12:00Z"), at("2026-12-26T12:30Z"), at("2024-01-01T00:00Z")], { now, zone: sydney });
    expect({ total, active, most }).toEqual({ total: 3, active: 2, most: { date: "2026-12-26", count: 2 } });
    expect(months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
  });
  it("get darker with a short, a middle and a long session", () => {
    expect([0, 1, 4, 5, 9, 10, 19, 20, 200].map(levelOf)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("say when to come back", () => {
    const now = at("2026-12-27T01:00Z");
    expect(byDay([at("2026-12-20T00:00Z"), at("2026-12-28T01:00Z"), at("2026-12-28T12:00Z"), at("2026-12-28T14:00Z")], { now, zone: sydney })).toEqual([
      { date: "2026-12-27", count: 1, away: 0 },
      { date: "2026-12-28", count: 2, away: 1 },
      { date: "2026-12-29", count: 1, away: 2 },
    ]);
  });
});

describe("where one can write at length", () => {
  it("goes by what the device can do", () => {
    expect(judged({ pointer: true, hover: true, width: 1280 })).toBe("keys");
    // A tablet with a trackpad keyboard, and one without.
    expect(judged({ pointer: true, hover: true, width: 1024 })).toBe("keys");
    expect(judged({ pointer: false, hover: false, width: 1024 })).toBe("touch");
    expect(judged({ pointer: false, hover: false, width: 390 })).toBe("touch");
    // A pen is a fine pointer that can't hover on most, and no keyboard.
    expect(judged({ pointer: true, hover: false, width: 820 })).toBe("touch");
    expect(judged({ pointer: true, hover: true, width: 420 })).toBe("touch");
  });
});
