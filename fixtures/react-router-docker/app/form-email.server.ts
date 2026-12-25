import {
  createCloudflareManagedFormEmailSender,
  validateCloudflareManagedFormEmail,
} from "@webstudio-is/sdk/form/server";

const message = "Email delivery is not configured for this site";

const service = {
  sendEmail: async (projectId: string, payload: unknown): Promise<unknown> => {
    const url = process.env.FORM_EMAIL_URL;
    const token = process.env.FORM_EMAIL_TOKEN;
    if (!url || !token) {
      return {
        ok: false,
        status: 503,
        statusText: message,
        data: { error: { code: "EMAIL_NOT_CONFIGURED", message } },
      };
    }
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
        "x-webstudio-project-id": projectId,
      },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    return await response.json();
  },
};

export const createManagedFormEmailSender = ({
  formData,
  projectId,
}: {
  context: unknown;
  formData: FormData;
  projectId: string;
}) => createCloudflareManagedFormEmailSender(service, formData, projectId);

export const validateManagedFormEmail = validateCloudflareManagedFormEmail;
