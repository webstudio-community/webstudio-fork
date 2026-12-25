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
import { isAccountsEnabled } from "./accounts-config.server";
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

// The last entry is set by our own reverse proxy: clients can forge the others.
const getClientIp = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();

if (isAccountsEnabled) {
  authenticator.use(
    new FormStrategy(async ({ form, request }) => {
      const user = await loginWithPassword(
        {
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
          ip: getClientIp(request),
        },
        await createContext(request)
      );
      return { userId: user.id, createdAt: Date.now() };
    }),
    "password"
  );
}

// The dev login opens any account with AUTH_SECRET.
if (
  env.DEV_LOGIN === "true" &&
  isAccountsEnabled === false &&
  env.DEPLOYMENT_ENVIRONMENT !== "production"
) {
  authenticator.use(
    new FormStrategy(async ({ form, request }) => {
      const secretValue = form.get("secret");

      if (secretValue == null) {
        throw new Error("Secret is required");
      }

      const emailValue = form.get("email");
      const [secretFromField, emailFromSecret] = secretValue
        .toString()
        .split(":");
      const secret = secretFromField;
      const email =
        emailValue != null && emailValue.toString().trim() !== ""
          ? emailValue.toString().trim()
          : emailFromSecret?.trim() ||
            env.DEV_LOGIN_EMAIL ||
            "hello@webstudio.is";

      if (secret === env.AUTH_SECRET) {
        try {
          const context = await createContext(request);

          const user = await db.user.createOrLoginWithDev(context, email);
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
