import { afterEach, expect, test, vi } from "vitest";
import {
  loadRemoteItems,
  loadRemoteTemplate,
  parseSourceOrigin,
} from "./exchange";

const origin = "https://other.example.com";

const item = {
  projectId: "project",
  category: "sectionTemplates",
  name: "Heroes",
  author: "Someone",
  description: "Some hero sections",
};

const respondWith = (body: unknown, status = 200) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json(body, { status })
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

test.each([
  ["other.example.com", origin],
  [" https://other.example.com/dashboard?a=b ", origin],
  ["https://p-9b22d4a5-2b4c-4c8f-8f0e-0a7c5a3f9d11.other.example.com/", origin],
  ["http://localhost:3000", "http://localhost:3000"],
  ["javascript://alert(1)", undefined],
  ["not an address", undefined],
])("reads the address %s", (address, expected) => {
  expect(parseSourceOrigin(address)).toBe(expected);
});

test("reads a catalog without credentials and marks its origin", async () => {
  const fetch = respondWith({ version: 1, items: [item, { name: "broken" }] });
  await expect(loadRemoteItems(origin)).resolves.toEqual([
    { ...item, sourceOrigin: origin },
  ]);
  expect(fetch).toHaveBeenCalledWith(
    `${origin}/rest/marketplace`,
    expect.objectContaining({ credentials: "omit" })
  );
});

test("drops links that run a script", async () => {
  respondWith({
    version: 1,
    items: [{ ...item, website: "javascript:alert(1)", issues: "" }],
  });
  const [loaded] = await loadRemoteItems(origin);
  expect(loaded.website).toBeUndefined();
  expect(loaded.issues).toBeUndefined();
});

test("explains why an instance cannot be read", async () => {
  respondWith({ version: 2, items: [] });
  await expect(loadRemoteItems(origin)).rejects.toThrow("incompatible version");
  respondWith({}, 404);
  await expect(loadRemoteItems(origin)).rejects.toThrow("Nothing is shared");
  respondWith({ version: 1, pages: [{ type: "page" }] });
  await expect(loadRemoteTemplate(origin, "project")).rejects.toThrow(
    "incompatible version"
  );
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await expect(loadRemoteItems(origin)).rejects.toThrow("Not reachable");
});
