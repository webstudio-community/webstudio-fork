import {
  AuthorizationError,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import env from "~/env/env.server";
import { isInstanceAdmin } from "~/services/instance-admin.server";
import { parseSourceOrigin } from "./exchange";
import type { MarketplaceSource } from "./types";

const maxSourcesPerList = 20;

const getUserId = ({ authorization }: AppContext) =>
  authorization.type === "user" ? authorization.userId : undefined;

const canAddOwnSources = (context: AppContext) =>
  env.MARKETPLACE_USER_SOURCES === "on" && getUserId(context) !== undefined;

const loadList = async (userId: string | null, context: AppContext) => {
  const query = context.postgrest.client
    .from("MarketplaceSource")
    .select("id, origin");
  const sources = await (
    userId === null ? query.is("userId", null) : query.eq("userId", userId)
  ).order("createdAt");
  if (sources.error) {
    throw sources.error;
  }
  return sources.data;
};

export const loadSources = async (context: AppContext) => {
  const userId = getUserId(context);
  const canAdd = canAddOwnSources(context);
  const [shared, own] = await Promise.all([
    loadList(null, context),
    canAdd && userId !== undefined ? loadList(userId, context) : [],
  ]);
  const sharedOrigins = new Set(shared.map(({ origin }) => origin));
  const sources: MarketplaceSource[] = [
    ...shared.map((source) => ({ ...source, isShared: true })),
    ...own
      .filter(({ origin }) => sharedOrigins.has(origin) === false)
      .map((source) => ({ ...source, isShared: false })),
  ];
  return { sources, canAdd };
};

/** Null stands for the list followed by everyone. */
const getListOwner = async (isShared: boolean, context: AppContext) => {
  if (isShared) {
    if (await isInstanceAdmin(context)) {
      return null;
    }
    throw new AuthorizationError("Only the admin can change this list");
  }
  const userId = getUserId(context);
  if (userId === undefined || canAddOwnSources(context) === false) {
    throw new AuthorizationError(
      "Only the admin chooses the followed instances here"
    );
  }
  return userId;
};

export const addSource = async (
  { address, isShared }: { address: string; isShared: boolean },
  context: AppContext
) => {
  const userId = await getListOwner(isShared, context);
  const origin = parseSourceOrigin(address);
  if (origin === undefined) {
    throw new Error("Enter the address of a Webstudio instance.");
  }
  const existing = await loadList(userId, context);
  if (existing.some((source) => source.origin === origin)) {
    return;
  }
  if (existing.length >= maxSourcesPerList) {
    throw new Error(`Follow at most ${maxSourcesPerList} instances.`);
  }
  const source = await context.postgrest.client
    .from("MarketplaceSource")
    .insert({ userId, origin });
  if (source.error) {
    throw source.error;
  }
};

export const removeSource = async (
  { id, isShared }: { id: string; isShared: boolean },
  context: AppContext
) => {
  const userId = await getListOwner(isShared, context);
  const query = context.postgrest.client
    .from("MarketplaceSource")
    .delete()
    .eq("id", id);
  const source = await (userId === null
    ? query.is("userId", null)
    : query.eq("userId", userId));
  if (source.error) {
    throw source.error;
  }
};
