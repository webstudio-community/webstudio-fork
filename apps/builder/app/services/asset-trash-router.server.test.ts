import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  createCallerFactory,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";

vi.mock("./accounts-config.server", () => ({
  isAdminEmail: (email?: string | null) => email === "admin@example.com",
}));

const { assetTrashRouter } = await import("./asset-trash-router.server");

const server = createTestServer();

const createCaller = (userId: string) =>
  createCallerFactory(assetTrashRouter)({
    ...testContext,
    authorization: { type: "user", userId },
    getOwnerPlanFeatures: async () => ({}),
  } as unknown as AppContext);

describe("assetTrashRouter", () => {
  beforeEach(() => {
    server.use(
      db.get("User", ({ request }) => {
        const id = new URL(request.url).searchParams.get("id");
        return json({
          email: id === "eq.admin" ? "admin@example.com" : "user@example.com",
        });
      }),
      db.get("Project", () => json(null)),
      db.get("WorkspaceProjectAuthorization", () => json([]))
    );
  });

  test("shows the instance trash to the admin only", async () => {
    server.use(db.get("DeletedAsset", () => json([])));
    await expect(
      createCaller("admin").list({ type: "instance" })
    ).resolves.toMatchObject({ success: true });
    await expect(
      createCaller("user").list({ type: "instance" })
    ).resolves.toMatchObject({ success: false });
    await expect(createCaller("user").empty()).resolves.toMatchObject({
      success: false,
    });
  });

  test("limits the account trash to the projects of the user", async () => {
    let ownerFilter: string | null = null;
    server.use(
      db.get("DeletedAsset", ({ request }) => {
        ownerFilter = new URL(request.url).searchParams.get("project.userId");
        return json([]);
      })
    );
    await createCaller("user").list({ type: "account" });
    expect(ownerFilter).toBe("eq.user");
  });

  test.each(["project", "account", "instance"] as const)(
    "refuses assets of another account with the %s scope",
    async (type) => {
      const input = {
        scope: type === "project" ? { type, projectId: "other" } : { type },
        projectId: "other",
        assetId: "asset",
      };
      const caller = createCaller("user");
      await expect(caller.restore(input)).resolves.toMatchObject({
        success: false,
        error: "You don't have access to this asset",
      });
      await expect(caller.deleteForever(input)).resolves.toMatchObject({
        success: false,
        error: "You don't have access to this asset",
      });
    }
  );
});
