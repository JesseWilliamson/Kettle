// Review as both sides see it (cloud/PRACTICE.md).

/** The person's own day: its date, YYYY-MM-DD, and when it began, in ms. */
export type Today = { day: string; since: number };
export type Review = {
  day: string;
  /** What was due when the day was first looked at, and how much of that has been answered since the day began. */
  goal: number;
  done: number;
  /** The days on which all of it was done. */
  closed: string[];
  /** Days in a row, up to today or yesterday. Days with nothing due neither count nor end it. */
  row: number;
  /** When answers were given, in minutes since 1970. */
  answers: number[];
};
