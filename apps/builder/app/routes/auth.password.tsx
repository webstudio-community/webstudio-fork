import type { ActionFunctionArgs } from "@remix-run/server-runtime";
import { authenticator } from "~/services/auth.server";
import { isAccountsEnabled } from "~/services/accounts-config.server";
import { clearReturnToCookie, returnToPath } from "~/services/cookie.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import {
  redirect,
  setNoStoreToRedirect,
  setReloadToRedirect,
} from "~/services/no-store-redirect";
import { dashboardPath, isDashboard, loginPath } from "~/shared/router-utils";
import { AUTH_PROVIDERS } from "~/shared/session";

export default function Password() {
  return null;
}

export const loader = () => redirect("/login");

export const action = async ({ request }: ActionFunctionArgs) => {
  if (isDashboard(request) === false || isAccountsEnabled === false) {
    throw new Response("Not Found", { status: 404 });
  }

  preventCrossOriginCookie(request);

  const returnTo = (await returnToPath(request)) ?? dashboardPath();

  try {
    return await authenticator.authenticate("password", request, {
      successRedirect: returnTo,
      throwOnError: true,
    });
  } catch (error) {
    if (error instanceof Response) {
      return setReloadToRedirect(
        setNoStoreToRedirect(await clearReturnToCookie(request, error))
      );
    }
    return redirect(
      loginPath({
        error: AUTH_PROVIDERS.LOGIN_PASSWORD,
        message: error instanceof Error ? error.message : "unknown error",
        returnTo,
      })
    );
  }
};
