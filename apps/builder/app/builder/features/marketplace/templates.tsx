import { findClosestInsertable } from "~/shared/instance-utils/insert";
import { detectFragmentTokenConflicts } from "@webstudio-is/project-build/runtime";
import type { PageTransferData } from "@webstudio-is/project-build/transfer";
import {
  canCommitWebstudioData,
  executeRuntimeMutation,
  getWebstudioData,
} from "~/shared/instance-utils/data";
import { useMemo, useState } from "react";
import {
  PanelContent,
  Button,
  Flex,
  List,
  ListItem,
  ScrollArea,
  Separator,
  Link,
  Text,
  Tooltip,
} from "@webstudio-is/design-system";
import { ChevronLeftIcon, ExternalLinkIcon } from "@webstudio-is/icons";
import {
  elementComponent,
  type Instance,
  ROOT_FOLDER_ID,
  type Page,
  type WebstudioFragment,
} from "@webstudio-is/sdk";
import { mapGroupBy } from "~/shared/shim";
import { CollapsibleSection } from "~/builder/shared/collapsible-section";
import { builderApi } from "~/shared/builder-api";
import { transferFragmentAssets } from "~/shared/copy-paste/asset-transfer-utils";
import { remapPageTransferAssets } from "~/shared/copy-paste/plugin-page";
import { getRemoteThumbnailUrl } from "~/shared/marketplace/exchange";
import { builderUrl } from "~/shared/router-utils";
import { $project } from "~/shared/sync/data-stores";
import { Card } from "./card";
import type { MarketplaceOverviewItem } from "~/shared/marketplace/types";
import { selectPage } from "~/shared/nano-states";
import { resolveTokenConflicts } from "~/shared/resolve-token-conflicts";
import {
  insertFragmentWithConflictResolution,
  resolveFragmentRootStyleConflictsSession,
} from "~/shared/copy-paste/fragment-utils";

const isBody = (instance: Instance) =>
  instance.component === "Body" ||
  (instance.component === elementComponent && instance.tag === "body");

/** Assets of another instance have to be copied before they are used. */
const importRemoteAssets = async (
  page: PageTransferData,
  fragments: WebstudioFragment[],
  sourceOrigin: string | undefined
): Promise<
  Pick<PageTransferData, "page" | "rootFragment" | "bodyFragment">
> => {
  const projectId = $project.get()?.id;
  if (sourceOrigin === undefined || projectId === undefined) {
    return page;
  }
  const result = await transferFragmentAssets({
    sourceOrigin,
    projectId,
    fragments,
    importAssets: builderApi.importAssets,
  });
  if (result.success === false) {
    throw new Error(result.error);
  }
  if ($project.get()?.id !== projectId) {
    throw new Error("Project changed while inserting the template.");
  }
  const item = remapPageTransferAssets(page, result.fragments, result.assetIds);
  return item.type === "page" ? item : page;
};

/** A section does not need the images that only illustrate its page. */
const removePageImages = ({
  page,
  bodyFragment,
}: PageTransferData): WebstudioFragment => {
  const pageImages = new Set([
    page.meta.socialImageAssetId,
    page.marketplace?.thumbnailAssetId,
  ]);
  const usedBy = JSON.stringify({ ...bodyFragment, assets: [] });
  return {
    ...bodyFragment,
    assets: bodyFragment.assets.filter(
      ({ id }) => pageImages.has(id) === false || usedBy.includes(id)
    ),
  };
};

/**
 * Insert page as a template.
 * - Currently only supports inserting everything from the body
 * - Could be extended to support children of some other instance e.g. Marketplace Item
 */
const insertSection = async (
  pageWithImages: PageTransferData,
  sourceOrigin: string | undefined
) => {
  const page = {
    ...pageWithImages,
    bodyFragment: removePageImages(pageWithImages),
  };
  const { bodyFragment } = await importRemoteAssets(
    page,
    [page.bodyFragment],
    sourceOrigin
  );
  const fragment = { ...bodyFragment };
  const body = fragment.instances.find(isBody);
  // remove body and use its children as root insrances
  if (body) {
    fragment.instances = fragment.instances.filter(
      (instance) => !isBody(instance)
    );
    fragment.children = body.children;
  }
  const insertable = findClosestInsertable(fragment);
  if (insertable) {
    // numeric position means the instance already
    // insertd after or even into ancestor
    if (insertable.position === "end") {
      insertable.position = "after";
    }
    await insertFragmentWithConflictResolution(fragment, insertable);
  }
};

const insertPage = async (
  page: PageTransferData,
  sourceOrigin: string | undefined
) => {
  const initialProjectId = $project.get()?.id;
  if (initialProjectId === undefined || canCommitWebstudioData() === false) {
    return;
  }
  const conflictResolution = await resolveTokenConflicts(
    [page.rootFragment, page.bodyFragment].flatMap((fragment) =>
      detectFragmentTokenConflicts({ fragment, targetData: getWebstudioData() })
    )
  );
  if (
    conflictResolution === "cancel" ||
    $project.get()?.id !== initialProjectId ||
    canCommitWebstudioData() === false
  ) {
    return;
  }
  const rootStyleSession = await resolveFragmentRootStyleConflictsSession(
    page.rootFragment,
    {
      allowKeepBoth: false,
      requireSelectedPage: false,
      applyResolutionToFragment: false,
    }
  );
  if (
    rootStyleSession === undefined ||
    $project.get()?.id !== initialProjectId ||
    canCommitWebstudioData() === false
  ) {
    return;
  }
  const item = await importRemoteAssets(
    page,
    [page.rootFragment, page.bodyFragment],
    sourceOrigin
  );
  const projectId = $project.get()?.id;
  if (projectId === undefined || canCommitWebstudioData() === false) {
    return;
  }
  const result = executeRuntimeMutation({
    id: "pageTransfer.insert",
    input: {
      item: { ...item, type: "page" },
      targetFolderId: ROOT_FOLDER_ID,
      projectId,
      conflictResolution,
      rootStyleConflictResolution: rootStyleSession.resolution,
    },
  });
  const newPageId = result?.result.id;
  if (newPageId) {
    selectPage(newPageId);
  }
};

const getThumbnail = (
  { page, rootFragment, bodyFragment }: PageTransferData,
  sourceOrigin: string | undefined
) => {
  const assets = new Map(
    [...rootFragment.assets, ...bodyFragment.assets].map((asset) => [
      asset.id,
      asset,
    ])
  );
  const asset =
    assets.get(page.marketplace?.thumbnailAssetId ?? "") ??
    assets.get(page.meta.socialImageAssetId ?? "");
  if (asset === undefined || sourceOrigin === undefined) {
    return asset;
  }
  return getRemoteThumbnailUrl(sourceOrigin, asset.name);
};

export const Templates = ({
  item: { name, projectId, category: productCategory, ...item },
  pages,
  onOpenChange,
}: {
  item: MarketplaceOverviewItem;
  pages: PageTransferData[];
  onOpenChange: (isOpen: boolean) => void;
}) => {
  const { authorizationToken, sourceOrigin } = item;
  const [insertingPageId, setInsertingPageId] = useState<Page["id"]>();
  const pagesByCategory = useMemo(
    // category can be empty string
    () =>
      mapGroupBy(pages, ({ page }) => page.marketplace?.category || "Pages"),
    [pages]
  );

  const insert = async (page: PageTransferData) => {
    if (insertingPageId !== undefined) {
      return;
    }
    setInsertingPageId(page.page.id);
    try {
      await (productCategory === "sectionTemplates"
        ? insertSection(page, sourceOrigin)
        : insertPage(page, sourceOrigin));
    } catch (error) {
      builderApi.toast.error(
        error instanceof Error
          ? error.message
          : "The template could not be inserted."
      );
    } finally {
      setInsertingPageId(undefined);
    }
  };

  const hasAuthToken = authorizationToken != null;

  return (
    <Flex direction="column" css={{ height: "100%" }}>
      <PanelContent
        as={Flex}
        align="center"
        shrink="false"
        justify="between"
        gap="3"
      >
        <Button
          prefix={<ChevronLeftIcon />}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {name}
        </Button>
        {sourceOrigin === undefined && (
          <Tooltip
            content={
              hasAuthToken
                ? undefined
                : 'The project does not have a shared link with "View" permission.'
            }
          >
            <Link
              underline="none"
              href={
                hasAuthToken
                  ? builderUrl({
                      projectId: projectId,
                      origin: location.origin,
                      authToken: authorizationToken,
                    })
                  : undefined
              }
              target="_blank"
              aria-label="Open project in new tab"
              aria-disabled={hasAuthToken ? undefined : "true"}
            >
              <ExternalLinkIcon />
            </Link>
          </Tooltip>
        )}
      </PanelContent>
      <Separator />
      <ScrollArea>
        {pages.length === 0 && (
          <PanelContent>
            <Text color="subtle">
              No page of this project is included in the marketplace. Choose
              them in the page settings, then publish the project.
            </Text>
          </PanelContent>
        )}
        {Array.from(pagesByCategory.keys())
          .sort()
          .map((category) => {
            return (
              <CollapsibleSection label={category} key={category} fullWidth>
                <List asChild>
                  <Flex direction="column">
                    {pagesByCategory.get(category)?.map((page, index) => {
                      return (
                        <ListItem
                          asChild
                          key={page.page.id}
                          index={index}
                          onSelect={() => void insert(page)}
                        >
                          <Card
                            title={page.page.name}
                            image={getThumbnail(page, sourceOrigin)}
                            state={
                              insertingPageId === page.page.id
                                ? "loading"
                                : undefined
                            }
                          />
                        </ListItem>
                      );
                    })}
                  </Flex>
                </List>
              </CollapsibleSection>
            );
          })}
      </ScrollArea>
    </Flex>
  );
};

undefined;
