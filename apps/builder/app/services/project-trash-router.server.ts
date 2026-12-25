import { z } from "zod";
import {
  AuthorizationError,
  createErrorResponse,
  getPlanFeaturesByOwnerId,
  procedure,
  router,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { createAssetClient } from "~/shared/asset-client";
import { isInstanceAdmin } from "./asset-trash-router.server";
import {
  deleteProjectForever,
  loadDeletedProjects,
  restoreDeletedProject,
} from "./project-trash.server";

const scopeInput = z.object({ type: z.enum(["account", "instance"]) });

const projectInput = z.object({ scope: scopeInput, projectId: z.string() });

/** Only the owner can delete a project, so the trash follows the same rule. */
const getOwnerFilter = async (
  scope: z.infer<typeof scopeInput>,
  ctx: AppContext
): Promise<{ userId?: string }> => {
  if (scope.type === "instance" && (await isInstanceAdmin(ctx))) {
    return {};
  }
  if (scope.type === "account" && ctx.authorization.type === "user") {
    return { userId: ctx.authorization.userId };
  }
  throw new AuthorizationError("You don't have access to this trash");
};

const loadProject = async (
  { scope, projectId }: z.infer<typeof projectInput>,
  ctx: AppContext
) => {
  const { projects } = await loadDeletedProjects(
    { ...(await getOwnerFilter(scope, ctx)), projectId },
    ctx.postgrest.client
  );
  const project = projects.at(0);
  if (project === undefined) {
    throw new Error("This project is not in your trash");
  }
  return project;
};

const assertProjectCapacity = async (ownerId: string, ctx: AppContext) => {
  const [plan, projects] = await Promise.all([
    getPlanFeaturesByOwnerId(ownerId, ctx),
    ctx.postgrest.client
      .from("Project")
      .select("id", { count: "exact", head: true })
      .eq("userId", ownerId)
      .eq("isDeleted", false),
  ]);
  if (projects.error) {
    throw projects.error;
  }
  if ((projects.count ?? 0) >= plan.maxProjectsAllowedPerUser) {
    throw new Error(
      "The project limit of this plan is reached. Upgrade or delete a project to restore this one."
    );
  }
};

export const projectTrashRouter = router({
  list: procedure.input(scopeInput).query(async ({ input, ctx }) => {
    try {
      const data = await loadDeletedProjects(
        await getOwnerFilter(input, ctx),
        ctx.postgrest.client
      );
      return { success: true as const, data };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),

  restore: procedure.input(projectInput).mutation(async ({ input, ctx }) => {
    try {
      const project = await loadProject(input, ctx);
      if (project.ownerId !== undefined) {
        await assertProjectCapacity(project.ownerId, ctx);
      }
      await restoreDeletedProject(project, ctx.postgrest.client);
      return { success: true as const, data: undefined };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),

  deleteForever: procedure
    .input(projectInput)
    .mutation(async ({ input, ctx }) => {
      try {
        const project = await loadProject(input, ctx);
        await deleteProjectForever(
          project.id,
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
      const { client } = ctx.postgrest;
      const { projects, total } = await loadDeletedProjects(
        await getOwnerFilter(input, ctx),
        client
      );
      // One project per call keeps the request short; the client repeats it.
      const project = projects.at(0);
      if (project !== undefined) {
        await deleteProjectForever(project.id, client, createAssetClient());
      }
      return { success: true as const, data: Math.max(0, total - 1) };
    } catch (error) {
      return createErrorResponse(error);
    }
  }),
});
