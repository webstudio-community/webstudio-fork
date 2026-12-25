import { expect, test } from "vitest";
import { createDefaultPages } from "@webstudio-is/project-build";
import {
  encodeDataVariableId,
  ROOT_INSTANCE_ID,
  type DataSource,
  type Page,
  type Resource,
  type WebstudioData,
} from "@webstudio-is/sdk";
import { createTemplatePages, findCredentials } from "./template";

const toMap = <Item extends { id: string }>(items: Item[]) =>
  new Map(items.map((item) => [item.id, item]));

const createVariable = (
  id: string,
  name: string,
  value = "value"
): DataSource => ({
  id,
  name,
  type: "variable",
  scopeInstanceId: ROOT_INSTANCE_ID,
  value: { type: "string", value },
});

const createResource = (id: string, rest: Partial<Resource>): Resource => ({
  id,
  name: id,
  method: "get",
  url: `"https://example.com"`,
  headers: [],
  ...rest,
});

const createData = ({
  text = "",
  dataSources = [],
  resources = [],
}: {
  text?: string;
  dataSources?: DataSource[];
  resources?: Resource[];
} = {}): WebstudioData => {
  const pages = createDefaultPages({ rootInstanceId: "homeBody" });
  const offered: Page = {
    id: "offered",
    name: "Offered",
    title: `"Offered"`,
    path: "/offered",
    history: ["/old-address"],
    rootInstanceId: "offeredBody",
    meta: { auth: { method: "basic", login: "me", password: "hidden" } },
    marketplace: { include: true },
  };
  pages.pages.set(offered.id, offered);
  pages.folders.get(pages.rootFolderId)?.children.push(offered.id);
  return {
    pages,
    instances: toMap([
      {
        type: "instance",
        id: "homeBody",
        component: "Body",
        children: [{ type: "text", value: "private home" }],
      },
      {
        type: "instance",
        id: "offeredBody",
        component: "Body",
        children: [{ type: "expression", value: text }],
      },
    ]),
    dataSources: toMap(dataSources),
    resources: toMap(resources),
    assets: new Map(),
    props: new Map(),
    breakpoints: new Map(),
    styles: new Map(),
    styleSources: new Map(),
    styleSourceSelections: new Map(),
  };
};

test("contains only the included pages, without their password and history", () => {
  const pages = createTemplatePages(createData());
  expect(pages.map(({ page }) => page.id)).toEqual(["offered"]);
  const serialized = JSON.stringify(pages);
  expect(serialized).not.toContain("private home");
  expect(serialized).not.toContain("hidden");
  expect(serialized).not.toContain("old-address");
});

test("keeps the global variables used by a page, through resources too", () => {
  const [page] = createTemplatePages(
    createData({
      text: encodeDataVariableId("posts"),
      dataSources: [
        {
          type: "resource",
          id: "posts",
          name: "All posts",
          scopeInstanceId: ROOT_INSTANCE_ID,
          resourceId: "postsResource",
        },
        {
          type: "resource",
          id: "unused",
          name: "Customers list",
          scopeInstanceId: ROOT_INSTANCE_ID,
          resourceId: "customersResource",
        },
        createVariable("host", "Blog host"),
        createVariable("note", "Internal note"),
      ],
      resources: [
        createResource("postsResource", { url: encodeDataVariableId("host") }),
        createResource("customersResource", {}),
      ],
    })
  );
  expect(page.rootFragment.dataSources.map(({ id }) => id).sort()).toEqual([
    "host",
    "posts",
  ]);
  expect(page.rootFragment.resources.map(({ id }) => id)).toEqual([
    "postsResource",
  ]);
});

test.each<[string, Partial<Resource>]>([
  ["header", { headers: [{ name: "Authorization", value: `"x"` }] }],
  ["parameter", { searchParams: [{ name: "api_key", value: `"x"` }] }],
  ["address", { url: `"https://example.com/data?token=x"` }],
])("finds credentials in a %s", (_name, resource) => {
  const pages = createTemplatePages(
    createData({
      dataSources: [
        {
          type: "resource",
          id: "data",
          name: "Data",
          scopeInstanceId: "offeredBody",
          resourceId: "Private data",
        },
      ],
      resources: [createResource("Private data", resource)],
    })
  );
  expect(findCredentials(pages)).toEqual(["Private data"]);
});

test("finds credentials in a used variable and accepts ordinary names", () => {
  const dataSources = [
    createVariable("key", "API key"),
    createVariable("author", "Author"),
  ];
  expect(
    findCredentials(
      createTemplatePages(
        createData({
          text: `${encodeDataVariableId("key")} + ${encodeDataVariableId("author")}`,
          dataSources,
        })
      )
    )
  ).toEqual(["API key"]);
  expect(
    findCredentials(
      createTemplatePages(
        createData({ text: encodeDataVariableId("author"), dataSources })
      )
    )
  ).toEqual([]);
});
