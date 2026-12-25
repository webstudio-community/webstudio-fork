import { createHash, randomBytes } from "node:crypto";
import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import { grantAdminPlan } from "@webstudio-is/plans/index.server";
import { createOrLoginWithEmail } from "~/shared/db/user.server";
import {
  adminPassword,
  isAdminEmail,
  isSignupOpen,
  smtpConfig,
} from "./accounts-config.server";
import { sendAccountMail, type AccountMail } from "./account-mailer.server";
import {
  hashPassword,
  isSamePassword,
  verifyPassword,
} from "./password.server";
import { createRateLimit } from "./rate-limit.server";

type Context = Pick<AppContext, "postgrest">;

const hour = 60 * 60 * 1000;

const linkLifetime: Record<AccountMail, number> = {
  invite: 7 * 24 * hour,
  signup: hour,
  reset: hour,
};

const loginLimit = createRateLimit({ limit: 10, windowMs: hour / 4 });
const mailLimit = createRateLimit({ limit: 3, windowMs: hour / 4 });
const totalMailLimit = createRateLimit({ limit: 100, windowMs: hour });

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const findUserByEmail = async (email: string, context: Context) => {
  // Older accounts keep the letter case given by the OAuth provider.
  const result = await context.postgrest.client
    .from("User")
    .select("id, email")
    .ilike("email", email.replace(/[\\%_]/g, "\\$&"));
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to find the user");
  }
  const matches = result.data.filter(
    (user) => user.email?.toLowerCase() === email.toLowerCase()
  );
  return matches.find((user) => user.email === email) ?? matches[0];
};

const getAccount = async (userId: string, context: Context) => {
  const result = await context.postgrest.client
    .from("UserAccount")
    .select("passwordHash, disabledAt")
    .eq("userId", userId)
    .maybeSingle();
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to load the account");
  }
  return result.data;
};

/**
 * Throws when the email may not log in, otherwise returns the email the user
 * row has or will be created with.
 */
export const authorizeLogin = async (email: string, context: Context) => {
  const user = await findUserByEmail(email, context);
  if (user === undefined) {
    if (isSignupOpen || isAdminEmail(email)) {
      return normalizeEmail(email);
    }
    throw new Error(
      "Sign-ups are closed. Ask the administrator for an invitation."
    );
  }
  const account = await getAccount(user.id, context);
  if (account?.disabledAt != null) {
    throw new Error("This account is disabled.");
  }
  return user.email ?? normalizeEmail(email);
};

export const completeLogin = async (
  user: { id: string; email: string | null },
  context: Context
) => {
  if (isAdminEmail(user.email)) {
    await grantAdminPlan(user.id, context);
  }
};

export const loginWithPassword = async (
  {
    email,
    password,
    ip = "",
  }: { email: string; password: string; ip?: string },
  context: AppContext
) => {
  const normalizedEmail = normalizeEmail(email);
  // Per address, so that nobody else can lock an account.
  const limitKey = `${ip} ${normalizedEmail}`;
  if (loginLimit.consume(limitKey) === false) {
    throw new Error("Too many attempts. Try again in 15 minutes.");
  }
  if (isAdminEmail(normalizedEmail) && adminPassword !== undefined) {
    if (isSamePassword(password, adminPassword) === false) {
      throw new Error("Email or password is incorrect.");
    }
    loginLimit.reset(limitKey);
    const admin = await createOrLoginWithEmail(
      context,
      await authorizeLogin(normalizedEmail, context)
    );
    await completeLogin(admin, context);
    return admin;
  }
  const user = await findUserByEmail(email.trim(), context);
  const account =
    user === undefined ? undefined : await getAccount(user.id, context);
  const isValid = await verifyPassword(password, account?.passwordHash);
  if (user === undefined || isValid === false) {
    throw new Error("Email or password is incorrect.");
  }
  if (account?.disabledAt != null) {
    throw new Error("This account is disabled.");
  }
  loginLimit.reset(limitKey);
  await completeLogin(user, context);
  return user;
};

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const createPasswordLink = async (
  { email, type, origin }: { email: string; type: AccountMail; origin: string },
  context: Context
) => {
  const token = randomBytes(32).toString("base64url");
  const result = await context.postgrest.client.from("AccountToken").insert({
    tokenHash: hashToken(token),
    email: normalizeEmail(email),
    expiresAt: new Date(Date.now() + linkLifetime[type]).toISOString(),
  });
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to create the link");
  }
  return `${origin}/login/password?token=${token}`;
};

/** Returns the link only when it could not be sent by email. */
export const sendPasswordLink = async (
  options: { email: string; type: "invite" | "reset"; origin: string },
  context: Context
) => {
  const link = await createPasswordLink(options, context);
  if (smtpConfig === undefined) {
    return link;
  }
  try {
    await sendAccountMail({ type: options.type, to: options.email, link });
  } catch (error) {
    console.error("Failed to send the account email", error);
    return link;
  }
};

/**
 * Self-service request. The caller answers the same way whatever happens here,
 * so that nobody can find out which emails have an account.
 */
export const requestPasswordLink = async (
  { email: rawEmail, origin }: { email: string; origin: string },
  context: Context
) => {
  const email = normalizeEmail(rawEmail);
  if (
    smtpConfig === undefined ||
    // The admin password is only changed in the environment.
    (isAdminEmail(email) && adminPassword !== undefined) ||
    mailLimit.consume(email) === false ||
    totalMailLimit.consume("all") === false
  ) {
    return;
  }
  const user = await findUserByEmail(email, context);
  try {
    await authorizeLogin(email, context);
  } catch {
    return;
  }
  const type = user === undefined ? "signup" : "reset";
  const link = await createPasswordLink({ email, type, origin }, context);
  await sendAccountMail({ type, to: email, link });
};

export const getPasswordLinkEmail = async (token: string, context: Context) => {
  const result = await context.postgrest.client
    .from("AccountToken")
    .select("email")
    .eq("tokenHash", hashToken(token))
    .gt("expiresAt", new Date().toISOString())
    .maybeSingle();
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to verify the link");
  }
  return result.data?.email;
};

const deletePasswordLinks = async (email: string, context: Context) => {
  const result = await context.postgrest.client
    .from("AccountToken")
    .delete()
    .eq("email", normalizeEmail(email));
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to revoke the links");
  }
};

export const setPasswordWithLink = async (
  { token, password }: { token: string; password: string },
  context: AppContext
) => {
  // Deleting and reading in one statement makes the link single-use.
  const consumed = await context.postgrest.client
    .from("AccountToken")
    .delete()
    .eq("tokenHash", hashToken(token))
    .gt("expiresAt", new Date().toISOString())
    .select("email")
    .maybeSingle();
  if (consumed.error) {
    console.error(consumed.error);
    throw new Error("Failed to verify the link");
  }
  if (consumed.data === null) {
    throw new Error("This link is invalid or has expired.");
  }
  const email = await authorizeLogin(consumed.data.email, context);
  const passwordHash = await hashPassword(password);
  const user = await createOrLoginWithEmail(context, email);
  const saved = await context.postgrest.client.from("UserAccount").upsert({
    userId: user.id,
    passwordHash,
    sessionsValidAfter: new Date().toISOString(),
  });
  if (saved.error) {
    console.error(saved.error);
    throw new Error("Failed to save the password");
  }
  await deletePasswordLinks(consumed.data.email, context);
  await completeLogin(user, context);
  return user;
};

export const setAccountDisabled = async (
  user: { id: string; email: string | null },
  isDisabled: boolean,
  context: Context
) => {
  const now = new Date().toISOString();
  const result = await context.postgrest.client.from("UserAccount").upsert({
    userId: user.id,
    disabledAt: isDisabled ? now : null,
    sessionsValidAfter: now,
  });
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to update the account");
  }
  if (isDisabled && user.email !== null) {
    await deletePasswordLinks(user.email, context);
  }
};
