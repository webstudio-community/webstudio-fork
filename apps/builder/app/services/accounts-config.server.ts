import {
  assignablePlans,
  setFreeProduct,
} from "@webstudio-is/plans/index.server";
import env from "~/env/env.server";

// The secret login account owns instances configured before ADMIN_EMAIL.
export const adminEmail =
  env.ADMIN_EMAIL ??
  (env.DEV_LOGIN === "true"
    ? env.DEV_LOGIN_EMAIL?.trim().toLowerCase() || undefined
    : undefined);

/** Password accounts, plans and /admin need an owner. */
export const isAccountsEnabled = adminEmail !== undefined;

if (isAccountsEnabled) {
  setFreeProduct(assignablePlans.free.id);
}

export const isAdminEmail = (email: string | null | undefined) =>
  adminEmail !== undefined && email?.toLowerCase() === adminEmail;

export const isSignupOpen = env.SIGNUP_MODE === "open";

if (
  env.DEPLOYMENT_ENVIRONMENT === "production" &&
  isAccountsEnabled === false
) {
  console.warn(
    "ADMIN_EMAIL is not set: nobody can invite users, and new users are refused unless SIGNUP_MODE=open."
  );
}

const mailFrom = env.SMTP_FROM ?? adminEmail;

export const smtpConfig =
  env.SMTP_HOST !== undefined && mailFrom !== undefined
    ? {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER,
        password: env.SMTP_PASSWORD,
        from: mailFrom,
      }
    : undefined;
