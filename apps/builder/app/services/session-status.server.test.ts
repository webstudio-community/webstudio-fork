import { expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";

vi.mock("~/env/env.server", () => ({ default: {} }));

import { isSessionActive } from "./session-status.server";

const server = createTestServer();
const changedAt = Date.parse("2026-01-01T00:00:00.000Z");
const sessionsValidAfter = new Date(changedAt).toISOString();

const check = (
  row: undefined | { disabledAt: string | null; sessionsValidAfter: string },
  createdAt: number
) => {
  server.use(db.get("UserAccount", () => json(row === undefined ? [] : [row])));
  return isSessionActive(
    { userId: "user-1", createdAt },
    testContext.postgrest.client
  );
};

test("keeps sessions of users without account settings", async () => {
  expect(await check(undefined, 0)).toBe(true);
});

test("rejects sessions opened before a password change", async () => {
  const row = { disabledAt: null, sessionsValidAfter };
  expect(await check(row, changedAt - 1)).toBe(false);
  expect(await check(row, changedAt)).toBe(true);
});

test("rejects every session of a disabled account", async () => {
  const row = { disabledAt: sessionsValidAfter, sessionsValidAfter };
  expect(await check(row, changedAt + 1)).toBe(false);
});

test("fails closed when the account cannot be read", async () => {
  server.use(
    db.get("UserAccount", () => json({ message: "down" }, { status: 500 }))
  );
  await expect(
    isSessionActive(
      { userId: "user-1", createdAt: 0 },
      testContext.postgrest.client
    )
  ).rejects.toThrow("Failed to verify the session");
});
