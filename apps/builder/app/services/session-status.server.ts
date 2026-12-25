import {
  createClient,
  type Client,
} from "@webstudio-is/postgrest/index.server";
import env from "~/env/env.server";
import type { SessionData } from "./auth.server.utils";

/**
 * Session cookies are self-contained and last 30 days, so disabled accounts and
 * password changes have to be checked on each request.
 */
export const isSessionActive = async (
  session: SessionData,
  client: Client = createClient(env.POSTGREST_URL, env.POSTGREST_API_KEY)
) => {
  const account = await client
    .from("UserAccount")
    .select("disabledAt, sessionsValidAfter")
    .eq("userId", session.userId)
    .maybeSingle();
  if (account.error) {
    console.error(account.error);
    throw new Error("Failed to verify the session");
  }
  if (account.data === null) {
    return true;
  }
  const { disabledAt, sessionsValidAfter } = account.data;
  return (
    disabledAt === null &&
    (sessionsValidAfter === null ||
      session.createdAt >= Date.parse(sessionsValidAfter))
  );
};
