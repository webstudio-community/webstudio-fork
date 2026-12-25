import { createTransport } from "nodemailer";
import { smtpConfig } from "./accounts-config.server";

export type AccountMail = "invite" | "signup" | "reset";

const contents: Record<
  AccountMail,
  { subject: string; intro: string; action: string; expiry: string }
> = {
  invite: {
    subject: "You are invited to Webstudio",
    intro: "An account has been created for you on Webstudio.",
    action: "Create your password",
    expiry: "This link expires in 7 days.",
  },
  signup: {
    subject: "Confirm your Webstudio account",
    intro: "Confirm your email address to create your Webstudio account.",
    action: "Create your password",
    expiry:
      "This link expires in 1 hour. If you did not ask for it, ignore it.",
  },
  reset: {
    subject: "Choose a new Webstudio password",
    intro: "A new password was requested for your Webstudio account.",
    action: "Choose a new password",
    expiry:
      "This link expires in 1 hour. If you did not ask for it, ignore it.",
  },
};

const createTransporter = (config: NonNullable<typeof smtpConfig>) =>
  createTransport({
    host: config.host,
    port: config.port,
    // Other ports upgrade the connection with STARTTLS.
    secure: config.port === 465,
    auth:
      config.user === undefined
        ? undefined
        : { user: config.user, pass: config.password ?? "" },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

let transporter: ReturnType<typeof createTransporter> | undefined;

export const sendAccountMail = async ({
  type,
  to,
  link,
}: {
  type: AccountMail;
  to: string;
  link: string;
}) => {
  if (smtpConfig === undefined) {
    throw new Error("SMTP is not configured");
  }
  transporter ??= createTransporter(smtpConfig);
  const { subject, intro, action, expiry } = contents[type];
  await transporter.sendMail({
    from: smtpConfig.from,
    to,
    subject,
    text: `${intro}\n\n${action}: ${link}\n\n${expiry}\n`,
    html: `<p>${intro}</p><p><a href="${link}">${action}</a></p><p>${expiry}</p>`,
  });
};
