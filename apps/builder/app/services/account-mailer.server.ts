import { sendMail } from "./smtp.server";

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

export const sendAccountMail = async ({
  type,
  to,
  link,
}: {
  type: AccountMail;
  to: string;
  link: string;
}) => {
  const { subject, intro, action, expiry } = contents[type];
  await sendMail({
    to,
    subject,
    text: `${intro}\n\n${action}: ${link}\n\n${expiry}\n`,
    html: `<p>${intro}</p><p><a href="${link}">${action}</a></p><p>${expiry}</p>`,
  });
};
