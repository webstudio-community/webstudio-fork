import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  empty,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  createCallerFactory,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";

const deleteFile = vi.fn();

vi.mock("./accounts-config.server", () => ({
  isAdminEmail: (email?: string | null) => email === "admin@example.com",
}));
vi.mock("~/shared/asset-client", () => ({
  createAssetClient: () => ({ deleteFile }),
}));

const { projectTrashRouter } = await import("./project-trash-router.server");

const server = createTestServer();

const createCaller = (userId: string, maxProjectsAllowedPerUser = 10) =>
  createCallerFactory(projectTrashRouter)({
    ...testContext,
    authorization: { type: "user", userId },
    getOwnerPlanFeatures: async () => ({ maxProjectsAllowedPerUser }),
  } as unknown as AppContext);

const deletedProject = {
  projectId: "project",
  deletedAt: "2026-12-01T00:00:00.000Z",
  project: {
    title: "My site",
    userId: "owner",
    user: { email: "owner@example.com" },
  },
};

const calls: string[] = [];

describe("projectTrashRouter", () => {
  beforeEach(() => {
    calls.length = 0;
    deleteFile.mockReset();
    server.use(
      db.get("User", ({ request }) => {
        const id = new URL(request.url).searchParams.get("id");
        return json({
          email: id === "eq.admin" ? "admin@example.com" : "user@example.com",
        });
      }),
      db.get("DeletedProject", ({ request }) => {
        const owner = new URL(request.url).searchParams.get("project.userId");
        return json(
          owner === null || owner === "eq.owner" ? [deletedProject] : []
        );
      }),
      db.head("Project", () => empty({ headers: { "Content-Range": "*/3" } })),
      db.post("rpc/restore_deleted_project", async ({ request }) => {
        const body = (await request.json()) as { fallback_domain: string };
        calls.push(`restore ${body.fallback_domain.replace(/-\w+$/, "")}`);
        return json(true);
      }),
      db.post("rpc/delete_project_forever", () => {
        calls.push("delete project");
        return json(["a.png", "shared.png"]);
      }),
      db.post("rpc/claim_deleted_files", () =>
        json([{ name: "a.png", size: 1 }])
      ),
      db.delete("File", () => empty({ status: 204 }))
    );
  });

  test.each([
    ["the owner", "owner", "account"],
    ["the admin", "admin", "instance"],
  ] as const)("lets %s restore and erase a project", async (_, user, type) => {
    const caller = createCaller(user);
    const input = { scope: { type }, projectId: "project" };
    await expect(caller.list({ type })).resolves.toMatchObject({
      success: true,
      data: { projects: [{ id: "project", title: "My site" }] },
    });
    await expect(caller.restore(input)).resolves.toMatchObject({
      success: true,
    });
    await expect(caller.deleteForever(input)).resolves.toMatchObject({
      success: true,
    });
    expect(calls).toEqual(["restore my-site", "delete project"]);
    expect(deleteFile.mock.calls).toEqual([["a.png"]]);
  });

  test.each(["account", "instance"] as const)(
    "refuses the projects of another account with the %s scope",
    async (type) => {
      const caller = createCaller("stranger");
      const input = { scope: { type }, projectId: "project" };
      await expect(caller.restore(input)).resolves.toMatchObject({
        success: false,
      });
      await expect(caller.deleteForever(input)).resolves.toMatchObject({
        success: false,
      });
      await caller.empty({ type });
      expect(calls).toEqual([]);
    }
  );

  test("respects the project limit of the owner's plan", async () => {
    await expect(
      createCaller("owner", 3).restore({
        scope: { type: "account" },
        projectId: "project",
      })
    ).resolves.toMatchObject({ success: false });
    expect(calls).toEqual([]);
  });
});
