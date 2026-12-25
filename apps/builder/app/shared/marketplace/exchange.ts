import { z } from "zod";
import { marketplaceProduct } from "@webstudio-is/project-build";
import {
  pageTransferPageInput,
  type PageTransferData,
} from "@webstudio-is/project-build/transfer";
import { parseBuilderUrl } from "@webstudio-is/protocol";
import type { MarketplaceOverviewItem } from "./types";

/** Format shared by instances. Change the version when it breaks. */
export const marketplaceExchangeVersion = 1;

export const marketplaceCatalogPath = "/rest/marketplace";

export const getMarketplaceTemplatePath = (projectId: string) =>
  `${marketplaceCatalogPath}/${encodeURIComponent(projectId)}`;

// The url becomes a link, which must not run a script.
const webUrl = z
  .string()
  .regex(/^https?:\/\//i)
  .optional()
  .catch(undefined);

const catalogItem = marketplaceProduct
  .pick({ category: true, name: true, author: true, description: true })
  .extend({
    projectId: z.string().min(1),
    website: webUrl,
    issues: webUrl,
    thumbnailAssetName: z.string().optional(),
  });

const envelope = z.object({
  version: z.literal(marketplaceExchangeVersion),
});

const catalog = envelope.extend({ items: z.array(z.unknown()) });

const template = envelope.extend({ pages: z.array(pageTransferPageInput) });

export type MarketplaceCatalog = z.input<typeof catalog>;

export type MarketplaceTemplate = {
  version: typeof marketplaceExchangeVersion;
  pages: PageTransferData[];
};

/** Accepts an address typed by hand, project subdomains included. */
export const parseSourceOrigin = (address: string) => {
  const trimmed = address.trim();
  const href = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  if (URL.canParse(href) === false) {
    return;
  }
  const { protocol, origin } = new URL(href);
  if (protocol !== "https:" && protocol !== "http:") {
    return;
  }
  return parseBuilderUrl(origin).sourceOrigin;
};

export const getRemoteThumbnailUrl = (origin: string, assetName: string) =>
  `${origin}/cgi/image/${encodeURIComponent(assetName)}?width=640&quality=80&format=auto`;

const request = async (url: string): Promise<unknown> => {
  let response;
  try {
    response = await globalThis.fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new Error("Not reachable, or it does not share a marketplace.");
  }
  if (response.status === 404) {
    throw new Error("Nothing is shared with other instances here.");
  }
  if (response.ok === false) {
    throw new Error("This marketplace is unavailable. Try again later.");
  }
  return await response.json().catch(() => undefined);
};

const incompatibleVersionMessage =
  "This instance runs an incompatible version of Webstudio.";

export const loadRemoteItems = async (
  origin: string
): Promise<MarketplaceOverviewItem[]> => {
  const result = catalog.safeParse(
    await request(`${origin}${marketplaceCatalogPath}`)
  );
  if (result.success === false) {
    throw new Error(incompatibleVersionMessage);
  }
  return result.data.items.flatMap((item) => {
    const parsed = catalogItem.safeParse(item);
    return parsed.success ? [{ ...parsed.data, sourceOrigin: origin }] : [];
  });
};

export const loadRemoteTemplate = async (
  origin: string,
  projectId: string
): Promise<PageTransferData[]> => {
  const result = template.safeParse(
    await request(`${origin}${getMarketplaceTemplatePath(projectId)}`)
  );
  if (result.success === false) {
    throw new Error(incompatibleVersionMessage);
  }
  return result.data.pages;
};
