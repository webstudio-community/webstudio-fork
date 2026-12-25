import { json, type ActionFunctionArgs } from "@remix-run/server-runtime";
import { readFormEmailRequest } from "~/services/form-email-request.server";
import { sendFormEmail } from "~/services/form-email.server";
import { privateNoStoreResponseHeaders } from "~/services/cache-control.server";

/** Called by the server of a published site, never by a browser. */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { projectId, payload } = await readFormEmailRequest(request);
  const result = await sendFormEmail(projectId, payload);
  return json(result, {
    status: result.status,
    headers: privateNoStoreResponseHeaders,
  });
};
