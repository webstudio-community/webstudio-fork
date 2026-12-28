import { lazy } from "react";
import {
  json,
  type ActionFunctionArgs,
  type LinksFunction,
  type LoaderFunctionArgs,
  type TypedResponse,
} from "@remix-run/server-runtime";
import { useActionData, useLoaderData } from "@remix-run/react";
import { z } from "zod";
import loginStyles from "~/auth/login.css?url";
import { requestPasswordLink } from "~/services/accounts.server";
import {
  isAccountsEnabled,
  isSignupOpen,
  smtpConfig,
} from "~/services/accounts-config.server";
import { getPublicOrigin } from "~/services/auth.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { allowedDestinations } from "~/services/destinations.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { ClientOnly } from "@webstudio-is/react-sdk/runtime";
import { createContext } from "~/shared/context.server";
import { isDashboard } from "~/shared/router-utils";
export { ErrorBoundary } from "~/shared/error/error-boundary";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: loginStyles },
];

export const meta = () => [
  { title: "Webstudio account" },
  { name: "robots", content: "noindex" },
];

const getMode = (request: Request) =>
  new URL(request.url).searchParams.get("mode") === "signup"
    ? "signup"
    : "reset";

const assertAvailable = (request: Request) => {
  if (
    isDashboard(request) === false ||
    isAccountsEnabled === false ||
    smtpConfig === undefined ||
    (getMode(request) === "signup" && isSignupOpen === false)
  ) {
    throw new Response("Not Found", { status: 404 });
  }
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  assertAvailable(request);
  preventCrossOriginCookie(request);
  allowedDestinations(request, ["document", "empty"]);
  return json({ mode: getMode(request) } as const, {
    headers: privateNoStoreResponseHeaders,
  });
};

export const action = async ({
  request,
}: ActionFunctionArgs): Promise<
  TypedResponse<{ isSent: boolean; error?: string }>
> => {
  assertAvailable(request);
  preventCrossOriginCookie(request);
  const formData = await request.formData();
  const email = z.string().trim().email().safeParse(formData.get("email"));
  if (email.success === false) {
    return json({ isSent: false, error: "Enter a valid email address." });
  }
  const context = await createContext(request);
  // Not awaited: the response time would reveal whether an email is sent.
  requestPasswordLink(
    { email: email.data, origin: getPublicOrigin() },
    context
  ).catch((error) => {
    console.error("Failed to send the account email", error);
  });
  return json({ isSent: true });
};

const PasswordLinkRequest = lazy(async () => {
  const { PasswordLinkRequest } = await import("~/auth/index.client");
  return { default: PasswordLinkRequest };
});

const PasswordLinkRequestRoute = () => {
  const { mode } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  return (
    <ClientOnly>
      <PasswordLinkRequest
        mode={mode}
        isSent={result?.isSent ?? false}
        errorMessage={result?.error}
      />
    </ClientOnly>
  );
};

export default PasswordLinkRequestRoute;
