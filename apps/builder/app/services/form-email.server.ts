import { z } from "zod";
import { parseEmailSender } from "@webstudio-is/sdk";
import {
  createCloudflareManagedFormEmailSender,
  createCloudflareManagedFormEmailSenderWithUrl,
} from "@webstudio-is/sdk/form/server";
import env from "~/env/env.server";
import { smtpConfig } from "./accounts-config.server";
import { createRateLimit } from "./rate-limit.server";
import { sendMail } from "./smtp.server";

const singleLine = z.string().regex(/^[^\r\n]*$/);

const mailbox = z.object({
  address: z.email(),
  name: singleLine.optional(),
});

const formEmailPayload = z.object({
  to: z.array(mailbox).min(1).max(5),
  subject: singleLine.min(1).max(998),
  text: z.string(),
  headers: z.object({ "X-Message-ID": singleLine.optional() }).optional(),
  replyTo: mailbox.optional(),
  fromName: singleLine.optional(),
  attachments: z
    .array(
      z.object({
        filename: singleLine,
        contentType: singleLine,
        contentBase64: z.base64(),
      })
    )
    .max(32)
    .optional(),
});

const hourlyLimit = createRateLimit({ limit: 100, windowMs: 60 * 60 * 1000 });

const failure = (status: number, code: string, message: string) => ({
  ok: false as const,
  status,
  statusText: message,
  data: { error: { code, message } },
});

export const sendFormEmail = async (projectId: string, input: unknown) => {
  if (smtpConfig === undefined) {
    return failure(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Email delivery is not configured on this Webstudio instance"
    );
  }
  const payload = formEmailPayload.safeParse(input);
  if (payload.success === false) {
    return failure(400, "EMAIL_INVALID", "Email settings are invalid");
  }
  if (hourlyLimit.consume(projectId) === false) {
    return failure(
      429,
      "EMAIL_RATE_LIMITED",
      "This site sent too many emails. Try again later."
    );
  }
  const { to, subject, text, headers, replyTo, fromName, attachments } =
    payload.data;
  const sender = parseEmailSender(smtpConfig.from);
  try {
    const { messageId } = await sendMail({
      ...(sender !== undefined &&
        fromName !== undefined && {
          from: { name: fromName, address: sender.address },
        }),
      to: to.map(({ address, name = "" }) => ({ address, name })),
      replyTo: replyTo && {
        address: replyTo.address,
        name: replyTo.name ?? "",
      },
      subject,
      text,
      headers: headers?.["X-Message-ID"]
        ? { "X-Message-ID": headers["X-Message-ID"] }
        : undefined,
      attachments: attachments?.map(
        ({ filename, contentType, contentBase64 }) => ({
          filename,
          contentType,
          content: Buffer.from(contentBase64, "base64"),
        })
      ),
    });
    return {
      ok: true as const,
      status: 200,
      statusText: "OK",
      data: { id: messageId },
    };
  } catch (error) {
    console.error("Form email failed", error);
    return failure(502, "EMAIL_SERVICE_ERROR", "The email could not be sent");
  }
};

/** Preview and simulated submissions use the same mail server as the sites. */
export const createFormEmailSender = (formData: FormData, projectId: string) =>
  smtpConfig === undefined
    ? createCloudflareManagedFormEmailSenderWithUrl(
        env.EMAIL_SERVICE_URL,
        env.TRPC_SERVER_API_TOKEN,
        formData,
        projectId
      )
    : createCloudflareManagedFormEmailSender(
        { sendEmail: sendFormEmail },
        formData,
        projectId
      );
