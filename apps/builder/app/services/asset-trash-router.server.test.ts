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
    await expect(
      createCaller("user").empty({ type: "instance" })
    ).resolves.toMatchObject({ success: false });
    await expect(
      createCaller("user").empty({ type: "project", projectId: "other" })
    ).resolves.toMatchObject({ success: false });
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

  test("empties only the trash of the user with the account scope", async () => {
    const deleted: Array<string | null> = [];
    server.use(
      db.get("DeletedAsset", ({ request }) => {
        const owner = new URL(request.url).searchParams.get("project.userId");
        return json(
          owner === "eq.user"
            ? [
                {
                  id: "asset",
                  projectId: "mine",
                  name: "a.png",
                  filename: null,
                  deletedAt: "2026-12-01T00:00:00.000Z",
                  file: { size: 1 },
                  project: { title: "Mine", isDeleted: false, userId: "user" },
                },
              ]
            : []
        );
      }),
      db.delete("DeletedAsset", ({ request }) => {
        deleted.push(new URL(request.url).searchParams.get("projectId"));
        return json({ name: "a.png" });
      }),
      db.post("rpc/claim_deleted_files", () => json([]))
    );
    await expect(
      createCaller("user").empty({ type: "account" })
    ).resolves.toMatchObject({ success: true });
    expect(deleted).toEqual(["eq.mine"]);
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
