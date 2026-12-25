import { expect, test } from "vitest";
import { hashPassword, verifyPassword } from "./password.server";

test("accepts only the password that was hashed", async () => {
  const hash = await hashPassword("correct horse battery");
  expect(hash).not.toContain("correct horse battery");
  expect(await verifyPassword("correct horse battery", hash)).toBe(true);
  expect(await verifyPassword("correct horse", hash)).toBe(false);
});

test("salts every hash", async () => {
  expect(await hashPassword("same password")).not.toBe(
    await hashPassword("same password")
  );
});

test("rejects accounts without a password and unknown formats", async () => {
  expect(await verifyPassword("", undefined)).toBe(false);
  expect(await verifyPassword("anything", null)).toBe(false);
  expect(await verifyPassword("anything", "plain")).toBe(false);
});
