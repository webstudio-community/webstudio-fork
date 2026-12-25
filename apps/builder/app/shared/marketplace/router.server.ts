import { z } from "zod";
import {
  AuthorizationError,
  createErrorResponse,
  procedure,
  router,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import { isInstanceAdmin } from "~/services/instance-admin.server";
import { getItems, getTemplatePages } from "./db.server";
import {
  getListing,
  loadPublicListings,
  marketplaceSharing,
  reviewPublicListing,
  setListing,
} from "./listing.server";
import { addSource, loadSources, removeSource } from "./sources.server";

const projectInput = z.object({ projectId: z.string() });

// Void tasks return null: serialization drops undefined.
const run = async <Data>(task: () => Promise<Data>) => {
  try {
    return { success: true as const, data: await task() };
  } catch (error) {
    return createErrorResponse(error);
  }
};

// Templates listed for this instance are not for anonymous visitors.
const assertMember = ({ authorization }: AppContext) => {
  if (authorization.type !== "user" && authorization.type !== "token") {
    throw new AuthorizationError("Log in to see the marketplace");
  }
};

const assertAdmin = async (context: AppContext) => {
  if ((await isInstanceAdmin(context)) === false) {
    throw new AuthorizationError("Only the admin can review the marketplace");
  }
};

export const marketplaceRouter = router({
  getItems: procedure.query(({ ctx }) =>
    run(async () => {
      assertMember(ctx);
      return marketplaceSharing === "off" ? [] : await getItems(ctx);
    })
  ),

  getTemplate: procedure.input(projectInput).query(({ input, ctx }) =>
    run(async () => {
      assertMember(ctx);
      if (marketplaceSharing === "off") {
        throw new Error("The marketplace is disabled on this instance.");
      }
      return await getTemplatePages(input, ctx);
    })
  ),

  getListing: procedure
    .input(projectInput)
    .query(({ input, ctx }) => run(() => getListing(input.projectId, ctx))),

  setListing: procedure
    .input(
      projectInput.extend({
        visibility: z.enum(["unlisted", "instance", "public"]),
      })
    )
    .mutation(({ input, ctx }) => run(() => setListing(input, ctx))),

  getSources: procedure.query(({ ctx }) =>
    run(async () => {
      assertMember(ctx);
      return await loadSources(ctx);
    })
  ),

  addSource: procedure
    .input(z.object({ address: z.string().max(300), isShared: z.boolean() }))
    .mutation(({ input, ctx }) =>
      run(async () => {
        await addSource(input, ctx);
        return null;
      })
    ),

  removeSource: procedure
    .input(z.object({ id: z.string(), isShared: z.boolean() }))
    .mutation(({ input, ctx }) =>
      run(async () => {
        await removeSource(input, ctx);
        return null;
      })
    ),

  getPublicListings: procedure.query(({ ctx }) =>
    run(async () => {
      await assertAdmin(ctx);
      return {
        sharing: marketplaceSharing,
        listings: await loadPublicListings(ctx),
      };
    })
  ),

  reviewPublicListing: procedure
    .input(projectInput.extend({ isApproved: z.boolean() }))
    .mutation(({ input, ctx }) =>
      run(async () => {
        await assertAdmin(ctx);
        await reviewPublicListing(input, ctx);
        return null;
      })
    ),
});
