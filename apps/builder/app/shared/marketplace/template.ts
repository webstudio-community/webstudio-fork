import {
  encodeDataVariableId,
  getAllPages,
  type DataSource,
  type Page,
  type Resource,
  type WebstudioData,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import {
  createPageCopyData,
  encodeDataVariableName,
} from "@webstudio-is/project-build/runtime";
import {
  createPageTransferItem,
  type PageTransferData,
} from "@webstudio-is/project-build/transfer";

const toShareablePage = (page: Page): Page => {
  const { auth: _auth, ...meta } = page.meta;
  const { history: _history, ...rest } = page;
  return { ...rest, meta };
};

/** Global variables belong to the whole site: keep those the page uses. */
const removeUnusedGlobals = ({
  page,
  rootFragment,
  bodyFragment,
}: PageTransferData): WebstudioFragment => {
  const { dataSources, resources } = rootFragment;
  let usedBy = JSON.stringify([
    page,
    bodyFragment,
    { ...rootFragment, dataSources: [], resources: [] },
  ]);
  const used = new Set<DataSource>();
  let previousSize = -1;
  // A variable can be used by the resource of another variable.
  while (used.size !== previousSize) {
    previousSize = used.size;
    for (const dataSource of dataSources) {
      if (
        used.has(dataSource) === false &&
        (usedBy.includes(encodeDataVariableId(dataSource.id)) ||
          usedBy.includes(encodeDataVariableName(dataSource.name)))
      ) {
        used.add(dataSource);
        usedBy += JSON.stringify([
          dataSource,
          dataSource.type === "resource"
            ? resources.find(({ id }) => id === dataSource.resourceId)
            : undefined,
        ]);
      }
    }
  }
  const unusedResourceIds = new Set(
    dataSources.flatMap((dataSource) =>
      dataSource.type === "resource" && used.has(dataSource) === false
        ? [dataSource.resourceId]
        : []
    )
  );
  return {
    ...rootFragment,
    dataSources: dataSources.filter((dataSource) => used.has(dataSource)),
    resources: resources.filter(
      ({ id }) => unusedResourceIds.has(id) === false
    ),
  };
};

/** Contains only what the pages offered in the marketplace need. */
export const createTemplatePages = (data: WebstudioData): PageTransferData[] =>
  getAllPages(data.pages)
    .filter((page) => page.marketplace?.include)
    .map((page) => {
      const item = createPageTransferItem(
        createPageCopyData({ data, page: toShareablePage(page) }),
        data.assets
      );
      return { ...item, rootFragment: removeUnusedGlobals(item) };
    });

const credentialName =
  /authorization|(^|[-_ ])auth($|[-_ ])|cookie|credential|password|secret|token|api[-_ ]?key|access[-_ ]?key|^x?[-_]?key$/i;

const hasCredentials = ({ headers, searchParams = [], url }: Resource) =>
  [
    ...[...headers, ...searchParams].map(({ name }) => name),
    ...Array.from(url.matchAll(/[?&]([^=&"'`]+)=/g), ([, name]) => name),
  ].some((name) => credentialName.test(name));

/** Names of the resources and variables that look like they hold a secret. */
export const findCredentials = (pages: PageTransferData[]) => {
  const names = new Set<string>();
  for (const { rootFragment, bodyFragment } of pages) {
    for (const { resources, dataSources } of [rootFragment, bodyFragment]) {
      for (const resource of resources) {
        if (hasCredentials(resource)) {
          names.add(resource.name);
        }
      }
      for (const dataSource of dataSources) {
        if (
          dataSource.type === "variable" &&
          dataSource.value.type === "string" &&
          dataSource.value.value !== "" &&
          credentialName.test(dataSource.name)
        ) {
          names.add(dataSource.name);
        }
      }
    }
  }
  return Array.from(names);
};
