import type { LoaderFunctionArgs } from "@remix-run/server-runtime";
import { loadPublicTemplate } from "~/shared/marketplace/public-route.server";

export const loader = (args: LoaderFunctionArgs) => loadPublicTemplate(args);
