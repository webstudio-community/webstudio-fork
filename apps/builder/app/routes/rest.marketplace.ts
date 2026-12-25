import type { LoaderFunctionArgs } from "@remix-run/server-runtime";
import { loadPublicCatalog } from "~/shared/marketplace/public-route.server";

export const loader = (args: LoaderFunctionArgs) => loadPublicCatalog(args);
