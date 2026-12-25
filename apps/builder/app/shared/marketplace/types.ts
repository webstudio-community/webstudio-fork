import type { MarketplaceProduct } from "@webstudio-is/project-build";
import type { Asset } from "@webstudio-is/sdk";

export type MarketplaceOverviewItem = Omit<
  MarketplaceProduct,
  "email" | "thumbnailAssetId"
> & {
  projectId: string;
  /** Set when the item comes from another instance. */
  sourceOrigin?: string;
  email?: string;
  thumbnailAssetId?: string;
  authorizationToken?: string | undefined;
  thumbnailAssetName?: Asset["name"];
};

export type MarketplaceSharing = "off" | "instance" | "public";

export type MarketplaceVisibility = "unlisted" | "instance" | "public";

export type MarketplaceSource = {
  id: string;
  origin: string;
  /** Followed by everyone on this instance. */
  isShared: boolean;
};

// Two instances can hold the same project id after a database copy.
export const getItemKey = (
  item: Pick<MarketplaceOverviewItem, "projectId" | "sourceOrigin">
) => `${item.sourceOrigin ?? ""}:${item.projectId}`;
