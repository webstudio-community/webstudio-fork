import { lazy } from "react";
import {
  json,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type TypedResponse,
} from "@remix-run/server-runtime";
import { useActionData, useLoaderData } from "@remix-run/react";
import { z } from "zod";
import {
  changeUserAccess,
  changeUserPlan,
  inviteUser,
  loadAdminData,
  resendLink,
  savePlan,
  type AdminResult,
} from "~/services/admin.server";
import {
  isAdminEmail,
  isSignupOpen,
  smtpConfig,
} from "~/services/accounts-config.server";
import { findAuthenticatedUser, getPublicOrigin } from "~/services/auth.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";
import { allowedDestinations } from "~/services/destinations.server";
import { preventCrossOriginCookie } from "~/services/no-cross-origin-cookie";
import { redirect } from "~/services/no-store-redirect";
import { ClientOnly } from "@webstudio-is/react-sdk/runtime";
import { createContext } from "~/shared/context.server";
import { adminPath, isDashboard, loginPath } from "~/shared/router-utils";
export { ErrorBoundary } from "~/shared/error/error-boundary";

export const meta = () => [{ title: "Webstudio | Users and plans" }];

const requireAdmin = async (request: Request) => {
  if (isDashboard(request) === false) {
    throw new Response("Not Found", { status: 404 });
  }
  preventCrossOriginCookie(request);
  allowedDestinations(request, ["document", "empty"]);
  const user = await findAuthenticatedUser(request);
  if (user === null) {
    throw redirect(loginPath({ returnTo: adminPath() }));
  }
  if (isAdminEmail(user.email) === false) {
    throw new Response("Not Found", { status: 404 });
  }
  return await createContext(request);
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const context = await requireAdmin(request);
  return json(
    {
      ...(await loadAdminData(context)),
      isSignupOpen,
      isMailEnabled: smtpConfig !== undefined,
    },
    { headers: privateNoStoreResponseHeaders }
  );
};

const input = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("invite"),
    email: z.string().trim().email(),
    planId: z.string(),
  }),
  z.object({ intent: z.literal("send-link"), userId: z.string() }),
  z.object({
    intent: z.literal("change-plan"),
    userId: z.string(),
    planId: z.string(),
  }),
  z.object({ intent: z.literal("disable"), userId: z.string() }),
  z.object({ intent: z.literal("enable"), userId: z.string() }),
  z.object({ intent: z.literal("save-plan"), planId: z.string() }),
]);

type ActionData = { error?: string; result?: AdminResult };

export const action = async ({
  request,
}: ActionFunctionArgs): Promise<TypedResponse<ActionData>> => {
  const context = await requireAdmin(request);
  const formData = await request.formData();
  const parsed = input.safeParse(Object.fromEntries(formData));
  if (parsed.success === false) {
    return json({ error: "The form is incomplete." });
  }
  const { data } = parsed;

  const run = async (): Promise<AdminResult> => {
    switch (data.intent) {
      case "invite":
        return await inviteUser(
          { ...data, origin: getPublicOrigin() },
          context
        );
      case "send-link":
        return await resendLink(
          { ...data, origin: getPublicOrigin() },
          context
        );
      case "change-plan":
        return await changeUserPlan(data, context);
      case "disable":
      case "enable":
        return await changeUserAccess(
          { userId: data.userId, isDisabled: data.intent === "disable" },
          context
        );
      case "save-plan":
        return await savePlan(data.planId, formData, context);
    }
  };

  try {
    return json({ result: await run() });
  } catch (error) {
    console.error(error);
    return json({
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

const Admin = lazy(async () => {
  const { Admin } = await import("~/admin/index.client");
  return { default: Admin };
});

const AdminRoute = () => {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  return (
    <ClientOnly>
      <Admin
        {...data}
        errorMessage={actionData?.error}
        result={actionData?.result}
      />
    </ClientOnly>
  );
};

export default AdminRoute;
