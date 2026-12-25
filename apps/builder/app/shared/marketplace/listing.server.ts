import { marketplaceProduct } from "@webstudio-is/project-build";
import { createWebstudioDataFromBuild } from "@webstudio-is/project-build/runtime";
import { loadDevBuildByProjectId } from "@webstudio-is/project-build/server";
import {
  AuthorizationError,
  authorizeProject,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import env from "~/env/env.server";
import { isInstanceAdmin } from "~/services/instance-admin.server";
import { createTemplatePages, findCredentials } from "./template";
import type { MarketplaceVisibility } from "./types";

export const marketplaceSharing = env.MARKETPLACE_SHARING;

const assertPermit = async (
  projectId: string,
  permit: "view" | "edit",
  context: AppContext
) => {
  const isAllowed = await authorizeProject.hasProjectPermit(
    { projectId, permit },
    context
  );
  if (isAllowed === false) {
    throw new AuthorizationError("You don't have access to this project");
  }
};

const loadPublicListing = async (projectId: string, context: AppContext) => {
  const listing = await context.postgrest.client
    .from("MarketplacePublicListing")
    .select("status")
    .eq("projectId", projectId)
    .maybeSingle();
  if (listing.error) {
    throw listing.error;
  }
  return listing.data;
};

export const getListing = async (projectId: string, context: AppContext) => {
  await assertPermit(projectId, "view", context);
  const project = await context.postgrest.client
    .from("Project")
    .select("marketplaceApprovalStatus")
    .eq("id", projectId)
    .single();
  if (project.error) {
    throw project.error;
  }
  const publicListing = await loadPublicListing(projectId, context);
  const isListed = project.data.marketplaceApprovalStatus === "APPROVED";
  const visibility: MarketplaceVisibility = isListed
    ? publicListing === null
      ? "instance"
      : "public"
    : "unlisted";
  return {
    sharing: marketplaceSharing,
    visibility,
    publicStatus: isListed ? publicListing?.status : undefined,
  };
};

const assertPublishable = async (
  {
    projectId,
    visibility,
  }: { projectId: string; visibility: "instance" | "public" },
  context: AppContext
) => {
  if (marketplaceSharing === "off") {
    throw new Error("The marketplace is disabled on this instance.");
  }
  if (visibility === "public" && marketplaceSharing !== "public") {
    throw new Error(
      "This instance does not share its marketplace with other instances."
    );
  }
  const build = await loadDevBuildByProjectId(context, projectId);
  if (
    marketplaceProduct.safeParse(build.marketplaceProduct).success === false
  ) {
    throw new Error("Complete the marketplace product before listing it.");
  }
  if (visibility === "public") {
    const credentials = findCredentials(
      createTemplatePages(createWebstudioDataFromBuild({ build }))
    );
    if (credentials.length > 0) {
      throw new Error(
        `Other instances could read the credentials of ${credentials.map((name) => `"${name}"`).join(", ")}. Remove them first.`
      );
    }
  }
};

export const setListing = async (
  {
    projectId,
    visibility,
  }: { projectId: string; visibility: MarketplaceVisibility },
  context: AppContext
) => {
  await assertPermit(projectId, "edit", context);
  if (visibility !== "unlisted") {
    await assertPublishable({ projectId, visibility }, context);
  }
  const { client } = context.postgrest;

  if (visibility === "public") {
    const current = await loadPublicListing(projectId, context);
    if (current?.status !== "APPROVED") {
      const listing = await client.from("MarketplacePublicListing").upsert({
        projectId,
        status: (await isInstanceAdmin(context)) ? "APPROVED" : "PENDING",
        createdAt: new Date().toISOString(),
      });
      if (listing.error) {
        throw listing.error;
      }
    }
  } else {
    const listing = await client
      .from("MarketplacePublicListing")
      .delete()
      .eq("projectId", projectId);
    if (listing.error) {
      throw listing.error;
    }
  }

  const project = await client
    .from("Project")
    .update({
      marketplaceApprovalStatus:
        visibility === "unlisted" ? "UNLISTED" : "APPROVED",
    })
    .eq("id", projectId);
  if (project.error) {
    throw project.error;
  }
  return await getListing(projectId, context);
};

export const loadPublicProjectIds = async (context: AppContext) => {
  const listings = await context.postgrest.client
    .from("MarketplacePublicListing")
    .select("projectId")
    .eq("status", "APPROVED");
  if (listings.error) {
    throw listings.error;
  }
  return new Set(listings.data.map(({ projectId }) => projectId));
};

export const loadPublicListings = async (context: AppContext) => {
  const listings = await context.postgrest.client
    .from("MarketplacePublicListing")
    .select(
      `
        projectId, status, createdAt,
        project:Project!inner(title, user:User!Project_userId_fkey(email))
      `
    )
    .eq("project.isDeleted", false)
    .eq("project.marketplaceApprovalStatus", "APPROVED")
    .order("createdAt", { ascending: false });
  if (listings.error) {
    throw listings.error;
  }
  return listings.data.map(({ projectId, status, project }) => ({
    projectId,
    status,
    title: project.title,
    ownerEmail: project.user?.email ?? undefined,
  }));
};

export const reviewPublicListing = async (
  { projectId, isApproved }: { projectId: string; isApproved: boolean },
  context: AppContext
) => {
  const listing = await context.postgrest.client
    .from("MarketplacePublicListing")
    .update({ status: isApproved ? "APPROVED" : "REJECTED" })
    .eq("projectId", projectId);
  if (listing.error) {
    throw listing.error;
  }
};
