import { lazy } from "react";
import {
  json,
  type ActionFunctionArgs,
  type LinksFunction,
  type LoaderFunctionArgs,
} from "@remix-run/server-runtime";
import { useActionData, useLoaderData } from "@remix-run/react";
import loginStyles from "~/auth/login.css?url";
import {
  getPasswordLinkEmail,
  setPasswordWithLink,
} from "~/services/accounts.server";
import { isAccountsEnabled } from "~/services/accounts-config.server";
import { authenticator } from "~/services/auth.server";
import { createPrivateNoStoreHeaders } from "~/services/cache-control.server";
import { allowedDestinations } from "~/services/destinations.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { redirect, setReloadToRedirect } from "~/services/no-store-redirect";
import {
  maxPasswordLength,
  minPasswordLength,
} from "~/services/password.server";
import { sessionStorage } from "~/services/session.server";
import { ClientOnly } from "@webstudio-is/react-sdk/runtime";
import { createContext } from "~/shared/context.server";
import { dashboardPath, isDashboard } from "~/shared/router-utils";
export { ErrorBoundary } from "~/shared/error/error-boundary";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: loginStyles },
];

export const meta = () => [
  { title: "Webstudio password" },
  { name: "robots", content: "noindex" },
  // The address holds the secret token.
  { name: "referrer", content: "same-origin" },
];

const getToken = (request: Request) =>
  new URL(request.url).searchParams.get("token") ?? "";

const assertAvailable = (request: Request) => {
  if (isDashboard(request) === false || isAccountsEnabled === false) {
    throw new Response("Not Found", { status: 404 });
  }
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  assertAvailable(request);
  preventCrossOriginCookie(request);
  allowedDestinations(request, ["document", "empty"]);
  const context = await createContext(request);
  return json(
    {
      email: await getPasswordLinkEmail(getToken(request), context),
      minLength: minPasswordLength,
      maxLength: maxPasswordLength,
    },
    { headers: createPrivateNoStoreHeaders() }
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  assertAvailable(request);
  preventCrossOriginCookie(request);
  const formData = await request.formData();
  const password = String(formData.get("password") ?? "");
  if (
    password.length < minPasswordLength ||
    password.length > maxPasswordLength
  ) {
    return json({
      error: `Use between ${minPasswordLength} and ${maxPasswordLength} characters.`,
    });
  }
  if (password !== formData.get("confirmation")) {
    return json({ error: "The two passwords are different." });
  }

  try {
    const context = await createContext(request);
    const user = await setPasswordWithLink(
      { token: getToken(request), password },
      context
    );
    const session = await sessionStorage.getSession();
    session.set(authenticator.sessionKey, {
      userId: user.id,
      createdAt: Date.now(),
    });
    return setReloadToRedirect(
      redirect(dashboardPath(), {
        headers: { "Set-Cookie": await sessionStorage.commitSession(session) },
      })
    );
  } catch (error) {
    console.error(error);
    return json({
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

const PasswordSetup = lazy(async () => {
  const { PasswordSetup } = await import("~/auth/index.client");
  return { default: PasswordSetup };
});

const PasswordSetupRoute = () => {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return (
    <ClientOnly>
      <PasswordSetup {...data} errorMessage={result?.error} />
    </ClientOnly>
  );
};

export default PasswordSetupRoute;
