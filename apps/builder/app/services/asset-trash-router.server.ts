import { z } from "zod";
import {
  AuthorizationError,
  authorizeProject,
  createErrorResponse,
  procedure,
  router,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import {
  assertAssetCapacity,
  deleteAssetForever,
  loadAssetsByProjectWithClient,
  loadDeletedAssets,
  restoreDeletedAsset,
  type DeletedAssetScope,
} from "@webstudio-is/asset-uploader/server";
import { mapBounded } from "@webstudio-is/content-engine/compiler";
import { createAssetClient } from "~/shared/asset-client";
import { isAdminEmail } from "./accounts-config.server";

const scopeInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("project"), projectId: z.string() }),
  z.object({ type: z.literal("account") }),
  z.object({ type: z.literal("instance") }),
]);

const assetInput = z.object({
  scope: scopeInput,
  projectId: z.string(),
  assetId: z.string(),
});

export const isInstanceAdmin = async (ctx: AppContext) => {
  if (ctx.authorization.type !== "user") {
    return false;
  }
  const user = await ctx.postgrest.client
    .from("User")
    .select("email")
    .eq("id", ctx.authorization.userId)
    .maybeSingle();
  if (user.error) {
    throw user.error;
  }
  return isAdminEmail(user.data?.email);
};

const authorizeScope = async (
  scope: z.infer<typeof scopeInput>,
  permit: "edit" | "build",
  ctx: AppContext
): Promise<DeletedAssetScope> => {
  if (scope.type === "instance" && (await isInstanceAdmin(ctx))) {
    return scope;
  }
  if (scope.type === "account" && ctx.authorization.type === "user") {
    return { type: "account", userId: ctx.authorization.userId };
  }
  if (
    scope.type === "project" &&
    (await authorizeProject.hasProjectPermit(
      { projectId: scope.projectId, permit },
      ctx
    ))
  ) {
    return scope;
  }
  throw new AuthorizationError("You don't have access to this trash");
};

const authorizeAsset = async (
  { scope, projectId }: z.infer<typeof assetInput>,
  permit: "edit" | "build",
  ctx: AppContext
) => {
  const isAllowed =
    scope.type === "instance"
      ? await isInstanceAdmin(ctx)
      : await authorizeProject.hasProjectPermit({ projectId, permit }, ctx);
  if (isAllowed === false) {
    throw new AuthorizationError("You don't have access to this asset");
  }
};

export const assetTrashRouter = router({
  list: procedure.input(scopeInput).query(async ({ input, ctx }) => {
    try {
      const scope = await authorizeScope(input, "edit", ctx);
      const data = await loadDeletedAssets(scope, ctx.postgrest.client);
      return { success: true as const, data };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),

  restore: procedure.input(assetInput).mutation(async ({ input, ctx }) => {
    try {
      await authorizeAsset(input, "edit", ctx);
      const { projectId, assetId } = input;
      const { client } = ctx.postgrest;
      await assertAssetCapacity(projectId, ctx);
      await restoreDeletedAsset({ projectId, assetId }, client);
      const [asset] = await loadAssetsByProjectWithClient(projectId, client, [
        assetId,
      ]);
      return { success: true as const, data: asset };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),

  deleteForever: procedure
    .input(assetInput)
    .mutation(async ({ input, ctx }) => {
      try {
        await authorizeAsset(input, "build", ctx);
        await deleteAssetForever(
          input,
          ctx.postgrest.client,
          createAssetClient()
        );
        return { success: true as const, data: undefined };
      } catch (error) {
        return createErrorResponse(error);
      }
    }),

  empty: procedure.input(scopeInput).mutation(async ({ input, ctx }) => {
    try {
      const scope = await authorizeScope(input, "build", ctx);
      const { client } = ctx.postgrest;
      const store = createAssetClient();
      // One page per call keeps the request short; the client repeats it.
      const { assets, total } = await loadDeletedAssets(scope, client);
      await mapBounded(assets, 8, ({ projectId, id }) =>
        deleteAssetForever({ projectId, assetId: id }, client, store)
      );
      return { success: true as const, data: total - assets.length };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),
});
