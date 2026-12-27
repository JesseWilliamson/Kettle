import { expect, test, vi } from "vitest";
import { Conflict, Invalid, LimitReached, Unavailable } from "./errors";

test("an error is known for what it is, whichever copy of the module made it", async () => {
  vi.resetModules();
  const other = await import("./errors");
  expect(other.Invalid).not.toBe(Invalid);
  for (const e of [new Invalid("no"), new other.Invalid("no")]) {
    expect(e).toBeInstanceOf(Error);
    expect(e instanceof Invalid).toBe(true);
    for (const kind of [Conflict, LimitReached, Unavailable]) expect(e instanceof kind).toBe(false);
  }
  expect(new other.LimitReached("no", "budget") instanceof LimitReached).toBe(true);
  for (const e of [new Error("no"), new TypeError("no"), "no", undefined, null, {}]) expect(e instanceof Invalid).toBe(false);
});
