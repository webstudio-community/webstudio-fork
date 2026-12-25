import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import { isAdminEmail } from "./accounts-config.server";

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
