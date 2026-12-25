import { createTransport, type SendMailOptions } from "nodemailer";
import { smtpConfig } from "./accounts-config.server";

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

export const sendMail = async (mail: SendMailOptions) => {
  if (smtpConfig === undefined) {
    throw new Error("SMTP is not configured");
  }
  transporter ??= createTransporter(smtpConfig);
  return await transporter.sendMail({ from: smtpConfig.from, ...mail });
};
