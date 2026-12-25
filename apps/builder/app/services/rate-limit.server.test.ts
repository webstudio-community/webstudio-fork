import { expect, test } from "vitest";
import { createRateLimit } from "./rate-limit.server";

test("limits each key until its window ends", () => {
  const limit = createRateLimit({ limit: 2, windowMs: 100 });
  expect(limit.consume("a", 0)).toBe(true);
  expect(limit.consume("a", 1)).toBe(true);
  expect(limit.consume("a", 2)).toBe(false);
  expect(limit.consume("b", 2)).toBe(true);
  expect(limit.consume("a", 100)).toBe(true);
});

test("forgets attempts on reset", () => {
  const limit = createRateLimit({ limit: 1, windowMs: 100 });
  expect(limit.consume("a", 0)).toBe(true);
  limit.reset("a");
  expect(limit.consume("a", 1)).toBe(true);
});
