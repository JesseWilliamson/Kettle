// What was used of passes, on its way to the server.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createPasses } from "./passes";
import { createUsed } from "./used";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("it goes along with the next pass, and alone only when none follows", async () => {
  const send = vi.fn(async (..._: unknown[]) => {});
  const used = createUsed(send);
  used.add("a", 3);
  used.add("b", 0);
  expect(await used.along(async (list) => list)).toEqual([{ id: "a", amount: 3 }, { id: "b", amount: 0 }]);
  await vi.advanceTimersByTimeAsync(200_000);
  expect(send).not.toHaveBeenCalled();
  used.add("c", 5);
  await vi.advanceTimersByTimeAsync(61_000);
  expect(send.mock.calls).toEqual([[[{ id: "c", amount: 5 }]]]);
  used.leave();
  used.add("d", 1);
  used.leave();
  expect(send.mock.calls.at(-1), "nothing left is nothing sent").toEqual([[{ id: "d", amount: 1 }], true]);
  expect(send).toHaveBeenCalledTimes(2);
});

test("a request that fails loses nothing", async () => {
  const send = vi.fn().mockRejectedValueOnce(Error("offline")).mockResolvedValue(undefined);
  const used = createUsed(send);
  used.add("a", 3);
  await expect(used.along(async () => Promise.reject(Error("offline")))).rejects.toThrow();
  used.add("b", 4);
  await vi.advanceTimersByTimeAsync(121_000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0]).toEqual([{ id: "a", amount: 3 }, { id: "b", amount: 4 }]);
});

test("a pass that nobody takes is given back: replaced when old, or as the page closes", async () => {
  let made = 0;
  const unused = vi.fn();
  const passes = createPasses(async () => ++made, unused);
  passes.prepare();
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(await passes.take()).toBe(2);
  expect(unused.mock.calls).toEqual([[1]]);
  passes.drop();
  passes.prepare();
  await vi.advanceTimersByTimeAsync(1);
  passes.drop();
  expect(unused.mock.calls, "at once").toEqual([[1], [3]]);
});
