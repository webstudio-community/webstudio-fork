import { createNodeProtectedResourceFetch } from "@webstudio-is/sdk/protected-resource-fetch-node";
export { createManagedFormEmailSender, validateManagedFormEmail } from "../form-email.server";
export const createManagedFormResourceFetch = ({ request, context, projectDomain }: { request: Request; context: unknown; projectDomain?: string }) => {
  void context;
  return createNodeProtectedResourceFetch({
    projectId: "d845c167-ea07-4875-b08d-83e97c09dcce",
    matchSubdomains: false,
    deniedHostnames: [
      new URL(request.url).hostname,
      projectDomain,
      ...["cli-basic-test-d0osr"],
    ].filter((hostname): hostname is string => hostname !== undefined),
  });
};
