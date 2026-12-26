import { expect, test } from "vitest";
import { cost } from "./usage";

test("What is kept for an hour costs twice the input, for five minutes a quarter more", () => {
  const written = (hour: number) => ({ cache_creation_input_tokens: 90_000, cache_creation: { ephemeral_1h_input_tokens: hour } });
  expect(cost(written(0), "claude-opus-5-6")).toBeCloseTo(0.45);
  expect(cost(written(90_000), "claude-opus-5-6")).toBeCloseTo(0.72);
  expect(cost(written(40_000), "claude-opus-5-6")).toBeCloseTo(0.57);
});

test("Haiku costs five times as much for a prompt of over 100,000 tokens, others don't", () => {
  const usage = (n: number) => ({ cache_read_input_tokens: n, output_tokens: 1000 });
  expect(cost(usage(100_000), "claude-haiku-5-5")).toBeCloseTo(0.0015);
  expect(cost(usage(200_000), "claude-haiku-5-5")).toBeCloseTo(0.0125);
  expect(cost(usage(200_000), "claude-sonnet-5-6")).toBeCloseTo(0.03);
});
