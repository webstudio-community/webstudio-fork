import { beforeEach, expect, test, vi } from "vitest";
import type { LoaderFunctionArgs } from "@remix-run/server-runtime";

const mocks = vi.hoisted(() => ({
  sharing: "public",
  getItems: vi.fn(),
  getTemplatePages: vi.fn(),
  publicIds: new Set<string>(),
  findCredentials: vi.fn((): string[] => []),
}));

vi.mock("~/shared/context.server", () => ({ createContext: async () => ({}) }));
vi.mock("./db.server", () => mocks);
vi.mock("./template", () => mocks);
vi.mock("./listing.server", () => ({
  get marketplaceSharing() {
    return mocks.sharing;
  },
  loadPublicProjectIds: async () => mocks.publicIds,
}));

const { loadPublicCatalog, loadPublicTemplate } =
  await import("./public-route.server");

const createArgs = (projectId?: string) =>
  ({
    request: new Request("https://webstudio.example.com/rest/marketplace"),
    params: { projectId },
  }) as unknown as LoaderFunctionArgs;

beforeEach(() => {
  mocks.sharing = "public";
  mocks.publicIds = new Set(["open"]);
  mocks.findCredentials.mockReturnValue([]);
  mocks.getTemplatePages.mockResolvedValue([]);
  mocks.getItems.mockResolvedValue(
    ["open", "private"].map((projectId) => ({
      projectId,
      category: "pageTemplates",
      name: projectId,
      author: "Someone",
      email: "someone@example.com",
      authorizationToken: "share-link",
      description: "A page template",
    }))
  );
});

test("shares only approved projects, without email or share link", async () => {
  const response = await loadPublicCatalog(createArgs());
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  await expect(response.json()).resolves.toEqual({
    version: 1,
    items: [
      {
        projectId: "open",
        category: "pageTemplates",
        name: "open",
        author: "Someone",
        description: "A page template",
      },
    ],
  });
});

test("serves the template of an approved project only", async () => {
  expect((await loadPublicTemplate(createArgs("open"))).status).toBe(200);
  expect((await loadPublicTemplate(createArgs("private"))).status).toBe(404);
});

test("stops sharing a template that contains credentials", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.findCredentials.mockReturnValue(["Private data"]);
  expect((await loadPublicTemplate(createArgs("open"))).status).toBe(404);
});

test.each(["off", "instance"])(
  "answers nothing when sharing is %s",
  async (sharing) => {
    mocks.sharing = sharing;
    expect((await loadPublicCatalog(createArgs())).status).toBe(404);
    expect((await loadPublicTemplate(createArgs("open"))).status).toBe(404);
  }
);
