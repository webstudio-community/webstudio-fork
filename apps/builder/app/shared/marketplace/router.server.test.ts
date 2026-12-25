import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  empty,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import {
  authorizeProject,
  createCallerFactory,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import * as projectBuild from "@webstudio-is/project-build/server";
import { createDefaultPages } from "@webstudio-is/project-build";

const env = vi.hoisted(() => ({
  MARKETPLACE_SHARING: "public",
  MARKETPLACE_USER_SOURCES: "on",
}));
vi.mock("~/env/env.server", () => ({ default: env }));
vi.mock("~/services/instance-admin.server", () => ({
  isInstanceAdmin: async ({ authorization }: AppContext) =>
    authorization.type === "user" && authorization.userId === "admin",
}));

const { marketplaceRouter } = await import("./router.server");

const server = createTestServer();

const createCaller = (userId?: string) =>
  createCallerFactory(marketplaceRouter)({
    ...testContext,
    authorization:
      userId === undefined ? { type: "anonymous" } : { type: "user", userId },
  } as unknown as AppContext);

describe("access", () => {
  test("hides the instance marketplace from anonymous visitors", async () => {
    const caller = createCaller();
    const denied = { success: false, error: "Log in to see the marketplace" };
    await expect(caller.getItems()).resolves.toEqual(denied);
    await expect(caller.getSources()).resolves.toEqual(denied);
    await expect(caller.getTemplate({ projectId: "a" })).resolves.toEqual(
      denied
    );
  });

  test("keeps the review for the admin", async () => {
    const caller = createCaller("user");
    await expect(caller.getPublicListings()).resolves.toMatchObject({
      success: false,
    });
    await expect(
      caller.reviewPublicListing({ projectId: "a", isApproved: true })
    ).resolves.toMatchObject({ success: false });
  });
});

describe("sources", () => {
  beforeEach(() => {
    env.MARKETPLACE_USER_SOURCES = "on";
  });

  test("merges the list of everyone with the list of the user", async () => {
    server.use(
      db.get("MarketplaceSource", ({ request }) =>
        new URL(request.url).searchParams.get("userId") === "is.null"
          ? json([{ id: "1", origin: "https://a.example.com" }])
          : json([
              { id: "2", origin: "https://a.example.com" },
              { id: "3", origin: "https://b.example.com" },
            ])
      )
    );
    await expect(createCaller("user").getSources()).resolves.toEqual({
      success: true,
      data: {
        canAdd: true,
        sources: [
          { id: "1", origin: "https://a.example.com", isShared: true },
          { id: "3", origin: "https://b.example.com", isShared: false },
        ],
      },
    });
  });

  test("adds a normalized address to the list of the user", async () => {
    let inserted: unknown;
    server.use(
      db.get("MarketplaceSource", () => json([])),
      db.post("MarketplaceSource", async ({ request }) => {
        inserted = await request.json();
        return empty({ status: 201 });
      })
    );
    await expect(
      createCaller("user").addSource({
        address: "other.example.com/dashboard",
        isShared: false,
      })
    ).resolves.toMatchObject({ success: true });
    expect(inserted).toEqual({
      userId: "user",
      origin: "https://other.example.com",
    });
  });

  test("lets only the admin change the list of everyone", async () => {
    await expect(
      createCaller("user").addSource({ address: "a.com", isShared: true })
    ).resolves.toMatchObject({ success: false });
    await expect(
      createCaller("user").removeSource({ id: "1", isShared: true })
    ).resolves.toMatchObject({ success: false });
  });

  test("lets the admin forbid personal lists", async () => {
    env.MARKETPLACE_USER_SOURCES = "off";
    await expect(
      createCaller("user").addSource({ address: "a.com", isShared: false })
    ).resolves.toMatchObject({ success: false });
  });
});

describe("listing", () => {
  const product = {
    category: "pageTemplates",
    name: "Landing",
    thumbnailAssetId: "",
    author: "Someone",
    email: "someone@example.com",
    description: "A landing page template",
  };

  const mockProject = (marketplaceProduct: unknown = product) => {
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(true);
    vi.spyOn(projectBuild, "loadDevBuildByProjectId").mockResolvedValue({
      marketplaceProduct,
      pages: createDefaultPages({ rootInstanceId: "body" }),
      instances: [],
      props: [],
      dataSources: [],
      resources: [],
      breakpoints: [],
      styles: [],
      styleSources: [],
      styleSourceSelections: [],
    } as never);
    const state: { listing?: string; project: string } = {
      project: "UNLISTED",
    };
    server.use(
      db.get("MarketplacePublicListing", () =>
        json(state.listing === undefined ? [] : [{ status: state.listing }])
      ),
      db.post("MarketplacePublicListing", async ({ request }) => {
        state.listing = ((await request.json()) as { status: string }).status;
        return empty({ status: 201 });
      }),
      db.delete("MarketplacePublicListing", () => {
        state.listing = undefined;
        return empty({ status: 204 });
      }),
      db.get("Project", () =>
        json({ marketplaceApprovalStatus: state.project })
      ),
      db.patch("Project", async ({ request }) => {
        state.project = (
          (await request.json()) as { marketplaceApprovalStatus: string }
        ).marketplaceApprovalStatus;
        return empty({ status: 204 });
      })
    );
    return state;
  };

  test("lists for the instance at once, and asks the admin for everyone", async () => {
    const state = mockProject();
    const caller = createCaller("user");
    await expect(
      caller.setListing({ projectId: "a", visibility: "instance" })
    ).resolves.toMatchObject({ data: { visibility: "instance" } });
    expect(state).toEqual({ project: "APPROVED", listing: undefined });

    await expect(
      caller.setListing({ projectId: "a", visibility: "public" })
    ).resolves.toMatchObject({
      data: { visibility: "public", publicStatus: "PENDING" },
    });

    await caller.setListing({ projectId: "a", visibility: "unlisted" });
    expect(state).toEqual({ project: "UNLISTED", listing: undefined });
  });

  test("does not ask the admin to approve their own project", async () => {
    const state = mockProject();
    await createCaller("admin").setListing({
      projectId: "a",
      visibility: "public",
    });
    expect(state.listing).toBe("APPROVED");
  });

  test("refuses a project without product details", async () => {
    const state = mockProject(null);
    await expect(
      createCaller("user").setListing({
        projectId: "a",
        visibility: "instance",
      })
    ).resolves.toMatchObject({ success: false });
    expect(state.project).toBe("UNLISTED");
  });

  test("refuses a project the user cannot edit", async () => {
    mockProject();
    vi.spyOn(authorizeProject, "hasProjectPermit").mockResolvedValue(false);
    await expect(
      createCaller("user").setListing({
        projectId: "a",
        visibility: "unlisted",
      })
    ).resolves.toMatchObject({ success: false });
  });
});
