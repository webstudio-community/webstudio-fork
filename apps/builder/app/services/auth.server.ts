import { Authenticator } from "remix-auth";
import { FormStrategy } from "remix-auth-form";
import { GitHubStrategy, type GitHubProfile } from "remix-auth-github";
import { GoogleStrategy, type GoogleProfile } from "remix-auth-google";
import * as db from "~/shared/db";
import { sessionStorage } from "~/services/session.server";
import { AUTH_PROVIDERS } from "~/shared/session";
import { authCallbackPath, isBuilder } from "~/shared/router-utils";
import { getUserById } from "~/shared/db/user.server";
import env from "~/env/env.server";
import { builderAuthenticator } from "./builder-auth.server";
import { staticEnv } from "~/env/env.static.server";
import type { SessionData } from "./auth.server.utils";
import { createContext } from "~/shared/context.server";
import {
  authorizeLogin,
  completeLogin,
  loginWithPassword,
} from "./accounts.server";
import { adminEmail, isAccountsEnabled } from "./accounts-config.server";
import { createRateLimit } from "./rate-limit.server";
import { isSessionActive } from "./session-status.server";

const transformRefToAlias = (input: string) => {
  const rawAlias = input.endsWith(".staging") ? input.slice(0, -8) : input;

  return rawAlias
    .replace(/[^a-zA-Z0-9_-]/g, "") // Remove all characters except a-z, A-Z, 0-9, _ and -
    .toLowerCase() // Convert to lowercase
    .replace(/_/g, "-") // Replace underscores with hyphens
    .replace(/-+/g, "-"); // Replace multiple hyphens with a single hyphen
};

export const callbackOrigin =
  env.DEPLOYMENT_ENVIRONMENT === "production"
    ? env.DEPLOYMENT_URL
    : env.DEPLOYMENT_ENVIRONMENT === "preview" ||
        env.DEPLOYMENT_ENVIRONMENT === "development"
      ? `https://${transformRefToAlias(staticEnv.GITHUB_REF_NAME ?? "main")}.${env.DEPLOYMENT_ENVIRONMENT}.webstudio.is`
      : `https://wstd.dev:${env.PORT || 5173}`;

/** Links sent by email must not depend on the Host header of a request. */
export const getPublicOrigin = () => {
  const url = env.DEPLOYMENT_URL ?? callbackOrigin;
  if (url === undefined) {
    throw new Error("Set DEPLOYMENT_URL to create links.");
  }
  return new URL(url).origin;
};

const strategyCallback = async ({
  profile,
  request,
}: {
  profile: GitHubProfile | GoogleProfile;
  request: Request;
}) => {
  const context = await createContext(request);

  try {
    const profileEmail = profile.emails?.[0]?.value;
    if (
      profileEmail === undefined ||
      (profile.provider === "google" &&
        (profile as GoogleProfile)._json.email_verified === false)
    ) {
      throw new Error("Your account has no verified email address.");
    }
    const email = await authorizeLogin(profileEmail, context);
    const user = await db.user.createOrLoginWithOAuth(context, {
      ...profile,
      emails: [{ value: email }],
    });
    await completeLogin(user, context);
    return { userId: user.id, createdAt: Date.now() };
  } catch (error) {
    if (error instanceof Error) {
      console.error({
        error,
        extras: {
          loginMethod: AUTH_PROVIDERS.LOGIN_DEV,
        },
      });
    }
    throw error;
  }
};

// Create an instance of the authenticator, pass a generic with what
// strategies will return and will store in the session
export const authenticator = new Authenticator<SessionData>(sessionStorage, {
  throwOnError: true,
});

if (env.GH_CLIENT_ID && env.GH_CLIENT_SECRET) {
  const github = new GitHubStrategy(
    {
      clientID: env.GH_CLIENT_ID,
      clientSecret: env.GH_CLIENT_SECRET,
      callbackURL: `${callbackOrigin}${authCallbackPath({ provider: "github" })}`,
    },
    strategyCallback
  );
  authenticator.use(github, "github");
}

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  const google = new GoogleStrategy(
    {
      clientID: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      callbackURL: `${callbackOrigin}${authCallbackPath({ provider: "google" })}`,
    },
    strategyCallback
  );
  authenticator.use(google, "google");
}

if (isAccountsEnabled) {
  authenticator.use(
    new FormStrategy(async ({ form, request }) => {
      const user = await loginWithPassword(
        {
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
        },
        await createContext(request)
      );
      return { userId: user.id, createdAt: Date.now() };
    }),
    "password"
  );
}

const devLoginSecret = env.DEV_LOGIN_PASSWORD ?? env.AUTH_SECRET;
const devLoginLimit = createRateLimit({ limit: 10, windowMs: 60 * 1000 });

if (
  env.DEV_LOGIN === "true" &&
  env.DEPLOYMENT_ENVIRONMENT === "production" &&
  env.DEV_LOGIN_PASSWORD === undefined
) {
  console.warn(
    "DEV_LOGIN uses AUTH_SECRET as its password. Set DEV_LOGIN_PASSWORD to keep the session key private."
  );
}

/** With an owner, or in production, the secret only opens the owner account. */
const getDevLoginEmail = (requestedEmail: string) => {
  if (adminEmail !== undefined) {
    return adminEmail;
  }
  if (env.DEPLOYMENT_ENVIRONMENT === "production") {
    throw new Error("Set ADMIN_EMAIL to use the secret login.");
  }
  return requestedEmail;
};

if (env.DEV_LOGIN === "true") {
  authenticator.use(
    new FormStrategy(async ({ form, request }) => {
      const secretValue = form.get("secret");

      if (secretValue == null) {
        throw new Error("Secret is required");
      }

      const emailValue = form.get("email");
      const [secretFromField, emailFromSecret] =
        secretValue === devLoginSecret
          ? [secretValue]
          : secretValue.toString().split(":");
      const secret = secretFromField;
      const email =
        emailValue != null && emailValue.toString().trim() !== ""
          ? emailValue.toString().trim()
          : emailFromSecret?.trim() ||
            env.DEV_LOGIN_EMAIL ||
            "hello@webstudio.is";

      if (devLoginLimit.consume("dev") === false) {
        throw new Error("Too many attempts. Try again in a minute.");
      }

      if (devLoginSecret !== undefined && secret === devLoginSecret) {
        devLoginLimit.reset("dev");
        try {
          const context = await createContext(request);

          const loginEmail = getDevLoginEmail(email);
          const existingEmail = isAccountsEnabled
            ? await authorizeLogin(loginEmail, context)
            : loginEmail;
          const user = await db.user.createOrLoginWithDev(
            context,
            existingEmail
          );
          await completeLogin(user, context);
          return {
            userId: user.id,
            createdAt: Date.now(),
          };
        } catch (error) {
          if (error instanceof Error) {
            console.error({
              error,
              extras: {
                loginMethod: AUTH_PROVIDERS.LOGIN_DEV,
              },
            });
          }
          throw error;
        }
      }

      throw new Error("Secret is incorrect");
    }),
    "dev"
  );
}

export const getActiveSession = async (request: Request) => {
  const session = isBuilder(request)
    ? await builderAuthenticator.isAuthenticated(request)
    : await authenticator.isAuthenticated(request);
  return session !== null && (await isSessionActive(session)) ? session : null;
};

export const findAuthenticatedUser = async (request: Request) => {
  const user = await getActiveSession(request);

  if (user == null) {
    return null;
  }
  const context = await createContext(request);

  try {
    return await getUserById(context, user.userId);
  } catch (error) {
    return null;
  }
};
