import { beforeEach, describe, expect, test, vi } from "vitest";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import {
  createTestServer,
  db,
  empty,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";

const config = vi.hoisted(() => ({
  isSignupOpen: false,
  adminPassword: undefined as undefined | string,
  smtpConfig: undefined as undefined | object,
  isAdminEmail: (email?: string | null) => email === "admin@example.com",
}));
const sendAccountMail = vi.hoisted(() => vi.fn());
const grantAdminPlan = vi.hoisted(() => vi.fn());

vi.mock("./accounts-config.server", () => config);
vi.mock("./account-mailer.server", () => ({ sendAccountMail }));
vi.mock("@webstudio-is/plans/index.server", () => ({ grantAdminPlan }));

import {
  authorizeLogin,
  loginWithPassword,
  requestPasswordLink,
  sendPasswordLink,
  setPasswordWithLink,
} from "./accounts.server";
import { hashPassword } from "./password.server";

const server = createTestServer();
const context = testContext as unknown as AppContext;
const origin = "https://webstudio.example.com";

const mockUser = (
  user: undefined | { id: string; email: string },
  account?: { passwordHash?: string | null; disabledAt?: string | null }
) => {
  server.use(
    db.get("User", () => json(user === undefined ? [] : [user])),
    db.get("UserAccount", () =>
      json(
        account === undefined
          ? []
          : [{ passwordHash: null, disabledAt: null, ...account }]
      )
    )
  );
};

beforeEach(() => {
  config.isSignupOpen = false;
  config.smtpConfig = undefined;
  config.adminPassword = undefined;
  sendAccountMail.mockReset();
  grantAdminPlan.mockReset();
});

describe("authorizeLogin", () => {
  test("refuses unknown users while sign-ups are closed", async () => {
    mockUser(undefined);
    await expect(authorizeLogin("new@example.com", context)).rejects.toThrow(
      "Sign-ups are closed"
    );
  });

  test("accepts unknown users while sign-ups are open", async () => {
    config.isSignupOpen = true;
    mockUser(undefined);
    expect(await authorizeLogin("New@Example.com", context)).toBe(
      "new@example.com"
    );
  });

  test("always accepts the admin", async () => {
    mockUser(undefined);
    expect(await authorizeLogin("admin@example.com", context)).toBe(
      "admin@example.com"
    );
  });

  test("finds existing users whatever the letter case", async () => {
    mockUser({ id: "user-1", email: "Ada@Example.com" });
    expect(await authorizeLogin("ada@example.com", context)).toBe(
      "Ada@Example.com"
    );
  });

  test("refuses disabled users", async () => {
    config.isSignupOpen = true;
    mockUser(
      { id: "user-1", email: "ada@example.com" },
      { disabledAt: "2026-01-01T00:00:00.000Z" }
    );
    await expect(authorizeLogin("ada@example.com", context)).rejects.toThrow(
      "disabled"
    );
  });
});

describe("loginWithPassword", () => {
  test("gives the same answer for an unknown user and a wrong password", async () => {
    const message = "Email or password is incorrect.";
    mockUser(undefined);
    await expect(
      loginWithPassword({ email: "a@example.com", password: "x" }, context)
    ).rejects.toThrow(message);
    mockUser(
      { id: "user-1", email: "b@example.com" },
      { passwordHash: await hashPassword("right password") }
    );
    await expect(
      loginWithPassword({ email: "b@example.com", password: "x" }, context)
    ).rejects.toThrow(message);
  });

  test("grants the admin plan to the admin only", async () => {
    const passwordHash = await hashPassword("right password");
    mockUser({ id: "user-1", email: "c@example.com" }, { passwordHash });
    await loginWithPassword(
      { email: "c@example.com", password: "right password" },
      context
    );
    expect(grantAdminPlan).not.toHaveBeenCalled();
    mockUser({ id: "admin", email: "admin@example.com" }, { passwordHash });
    await loginWithPassword(
      { email: "admin@example.com", password: "right password" },
      context
    );
    expect(grantAdminPlan).toHaveBeenCalledWith("admin", context);
  });

  test("stops after ten failures", async () => {
    mockUser(undefined);
    const attempt = (ip = "192.0.2.1") =>
      loginWithPassword({ email: "d@example.com", password: "x", ip }, context);
    for (let index = 0; index < 10; index += 1) {
      await expect(attempt()).rejects.toThrow("incorrect");
    }
    await expect(attempt()).rejects.toThrow("Too many attempts");
    await expect(attempt("192.0.2.2")).rejects.toThrow("incorrect");
  });
});

describe("ADMIN_PASSWORD", () => {
  test("is the only password of the admin", async () => {
    config.adminPassword = "from the environment";
    mockUser(
      { id: "admin", email: "admin@example.com" },
      { passwordHash: await hashPassword("older password") }
    );
    server.use(db.get("Workspace", () => json([{ id: "workspace" }])));
    // The single-row lookup of an existing user expects an object.
    server.use(
      db.get("User", ({ request }) => {
        const row = { id: "admin", email: "admin@example.com" };
        const isSingle = request.headers
          .get("accept")
          ?.includes("vnd.pgrst.object");
        return json(isSingle ? row : [row]);
      })
    );
    const login = (password: string) =>
      loginWithPassword({ email: "Admin@Example.com", password }, context);
    await expect(login("older password")).rejects.toThrow("incorrect");
    expect((await login("from the environment")).id).toBe("admin");
    expect(grantAdminPlan).toHaveBeenCalledWith("admin", context);
  });

  test("does not open other accounts", async () => {
    config.adminPassword = "from the environment";
    mockUser({ id: "user-1", email: "g@example.com" });
    await expect(
      loginWithPassword(
        { email: "g@example.com", password: "from the environment" },
        context
      )
    ).rejects.toThrow("incorrect");
  });

  test("cannot be reset by email", async () => {
    config.adminPassword = "from the environment";
    config.smtpConfig = {};
    await requestPasswordLink({ email: "admin@example.com", origin }, context);
    expect(sendAccountMail).not.toHaveBeenCalled();
  });
});

describe("password links", () => {
  test("stores only a hash and returns the link without SMTP", async () => {
    let row: undefined | { tokenHash: string; email: string };
    server.use(
      db.post("AccountToken", async ({ request }) => {
        row = (await request.json()) as typeof row;
        return empty({ status: 201 });
      })
    );
    const link = await sendPasswordLink(
      { email: "Ada@example.com", type: "invite", origin },
      context
    );
    const token = new URL(link ?? "").searchParams.get("token") ?? "";
    expect(link?.startsWith(`${origin}/login/password?`)).toBe(true);
    expect(token.length).toBeGreaterThan(40);
    expect(row?.email).toBe("ada@example.com");
    expect(row?.tokenHash).not.toContain(token);
  });

  test("returns the link when the email fails", async () => {
    config.smtpConfig = {};
    sendAccountMail.mockRejectedValue(new Error("connection refused"));
    server.use(db.post("AccountToken", () => empty({ status: 201 })));
    expect(
      await sendPasswordLink(
        { email: "ada@example.com", type: "invite", origin },
        context
      )
    ).toContain(origin);
  });

  test("sends nothing to unknown users while sign-ups are closed", async () => {
    config.smtpConfig = {};
    mockUser(undefined);
    await requestPasswordLink({ email: "e@example.com", origin }, context);
    expect(sendAccountMail).not.toHaveBeenCalled();
  });

  test("sends a sign-up link while sign-ups are open", async () => {
    config.smtpConfig = {};
    config.isSignupOpen = true;
    mockUser(undefined);
    server.use(db.post("AccountToken", () => empty({ status: 201 })));
    await requestPasswordLink({ email: "f@example.com", origin }, context);
    expect(sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ type: "signup", to: "f@example.com" })
    );
  });

  test("refuses a used or expired link", async () => {
    server.use(
      db.delete("AccountToken", () =>
        json(
          { code: "PGRST116", message: "", details: "0 rows", hint: "" },
          { status: 406 }
        )
      )
    );
    await expect(
      setPasswordWithLink({ token: "used", password: "long enough" }, context)
    ).rejects.toThrow("invalid or has expired");
  });
});
