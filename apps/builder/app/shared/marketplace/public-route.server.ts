import { json, type LoaderFunctionArgs } from "@remix-run/server-runtime";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import { createContext } from "~/shared/context.server";
import { isDashboard } from "~/shared/router-utils";
import { getItems, getTemplatePages } from "./db.server";
import {
  marketplaceExchangeVersion,
  type MarketplaceCatalog,
  type MarketplaceTemplate,
} from "./exchange";
import { loadPublicProjectIds, marketplaceSharing } from "./listing.server";
import { findCredentials } from "./template";

// Browsers of other instances read this without an account.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "public, max-age=60",
};

const errorHeaders = { ...headers, "Cache-Control": "no-store" };

const respond = async <Data>(
  request: Request,
  load: (context: AppContext) => Promise<Data | undefined>
) => {
  if (marketplaceSharing !== "public" || isDashboard(request) === false) {
    return json({ error: "Not found" }, { status: 404, headers: errorHeaders });
  }
  try {
    const data = await load(await createContext(request));
    if (data !== undefined) {
      return json(data, { headers });
    }
    return json({ error: "Not found" }, { status: 404, headers: errorHeaders });
  } catch (error) {
    console.error(error);
    return json(
      { error: "Marketplace unavailable" },
      { status: 500, headers: errorHeaders }
    );
  }
};

export const loadPublicCatalog = ({ request }: LoaderFunctionArgs) =>
  respond(request, async (context): Promise<MarketplaceCatalog> => {
    const [items, publicIds] = await Promise.all([
      getItems(context),
      loadPublicProjectIds(context),
    ]);
    return {
      version: marketplaceExchangeVersion,
      items: items
        .filter(({ projectId }) => publicIds.has(projectId))
        .map((item) => ({
          projectId: item.projectId,
          category: item.category,
          name: item.name,
          author: item.author,
          website: item.website,
          issues: item.issues,
          description: item.description,
          thumbnailAssetName: item.thumbnailAssetName,
        })),
    };
  });

export const loadPublicTemplate = ({ request, params }: LoaderFunctionArgs) =>
  respond(
    request,
    async (context): Promise<MarketplaceTemplate | undefined> => {
      const projectId = params.projectId;
      const publicIds = await loadPublicProjectIds(context);
      if (projectId === undefined || publicIds.has(projectId) === false) {
        return;
      }
      const pages = await getTemplatePages({ projectId }, context);
      // The project may have changed since its approval.
      const credentials = findCredentials(pages);
      if (credentials.length > 0) {
        console.warn(
          `Marketplace project ${projectId} is not shared because it contains credentials: ${credentials.join(", ")}`
        );
        return;
      }
      return { version: marketplaceExchangeVersion, pages };
    }
  );
