import { z } from "zod";

// Docker Compose passes unset variables as empty strings.
const emptyAsUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalEmail = z.preprocess(
  emptyAsUndefined,
  z.string().trim().toLowerCase().optional()
);

const optionalString = z.preprocess(emptyAsUndefined, z.string().optional());

const environment = z.object({
  // Authentication
  DEV_LOGIN: z.string().optional(),
  DEV_LOGIN_EMAIL: z.string().optional(),
  USER_PLAN: z.string().optional(),
  // Owner of the instance: every feature and access to /admin
  ADMIN_EMAIL: optionalEmail,
  ADMIN_PASSWORD: optionalString,
  // closed: only the admin and invited users can log in
  SIGNUP_MODE: z.preprocess(
    emptyAsUndefined,
    z.enum(["closed", "open"]).default("closed")
  ),
  SMTP_HOST: optionalString,
  SMTP_PORT: z.preprocess(
    emptyAsUndefined,
    z.coerce.number().int().positive().default(587)
  ),
  SMTP_USER: optionalString,
  SMTP_PASSWORD: optionalString,
  // Defaults to ADMIN_EMAIL
  SMTP_FROM: optionalString,
  GH_CLIENT_ID: z.string().optional(),
  GH_CLIENT_SECRET: z.string().optional(),
  GITHUB_ISSUE_REPORT_APP_ID: z.string().optional(),
  GITHUB_ISSUE_REPORT_PRIVATE_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // Secret session key, context encode
  AUTH_SECRET: z.string().optional(),

  // Local plain-HTTP testing only: __Host- cookies need Secure, which browsers
  // refuse over http://.
  ALLOW_INSECURE_COOKIES: z.string().optional(),

  // DEPLOYMENT_ENVIRONMENT development | preview | production
  DEPLOYMENT_ENVIRONMENT: z
    .enum(["development", "preview", "production"])
    .optional(),
  DEPLOYMENT_URL: z.string().url().optional(),

  // Trpc on SaaS
  TRPC_SERVER_URL: z.string().url().optional(),
  TRPC_SERVER_API_TOKEN: z.string().optional(),
  EMAIL_SERVICE_URL: z.string().url().optional(),

  PORT: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : undefined)),

  // Assets
  MAX_UPLOAD_SIZE: z.string().optional(),

  // Remote assets
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACL: z.string().optional(),

  // Origin for /cdn-cgi/image/ cloudflare endpoint (without ending slash)
  RESIZE_ORIGIN: z.string().url().optional(),

  // Entri API credentials
  ENTRI_APPLICATION_ID: z.string().default("webstudio"),
  ENTRI_SECRET: z.string().optional(),

  // 0 = unlimited
  BACKUP_RETENTION: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 5))
    .pipe(z.number().int().nonnegative()),

  // Applies to the whole trash: assets, projects and orphan published sites.
  // dry-run: only log what would be erased
  ASSET_TRASH_CLEANUP: z.preprocess(
    emptyAsUndefined,
    z.enum(["on", "dry-run", "off"]).default("on")
  ),

  // The widest audience a project can be listed for
  MARKETPLACE_SHARING: z.preprocess(
    emptyAsUndefined,
    z.enum(["off", "instance", "public"]).default("instance")
  ),
  // off: only the admin chooses which instances are followed
  MARKETPLACE_USER_SOURCES: z.preprocess(
    emptyAsUndefined,
    z.enum(["on", "off"]).default("on")
  ),

  PUBLISHER_HOST: z.string().default("wstd.work"),

  STAGING_USERNAME: z.string().default("admin"),
  STAGING_PASSWORD: z.string().default("webstudio"),

  FEATURE_FLAGS: z.string().default(""),

  // Plan definitions for local dev/staging (JSON array of {name, features})
  PLANS: z
    .string()
    .default("[]")
    .refine((val) => {
      try {
        JSON.parse(val);
        return true;
      } catch {
        return false;
      }
    }, "PLANS must be valid JSON"),

  POSTGREST_URL: z.string().url().default("http://localhost:3000"),
  POSTGREST_API_KEY: z.string().default(""),

  // Payment worker configuration
  PAYMENT_WORKER_URL: z.string().optional(),
  PAYMENT_WORKER_TOKEN: z.string().optional(),

  // Used for project oauth login flow
  AUTH_WS_CLIENT_ID: z.string().default("12345"),
  AUTH_WS_CLIENT_SECRET: z.string().default("12345678"),

  // Vercel system variables
  VERCEL: z.string().optional(),
  VERCEL_ENV: z.enum(["development", "preview", "production"]).optional(),
  VERCEL_URL: z.string().optional(),

  SELF_HOSTED_PUBLISHER_URL: z.string().url().optional(),
});

const rawEnv = {
  DEV_LOGIN: process.env.DEV_LOGIN,
  DEV_LOGIN_EMAIL: process.env.DEV_LOGIN_EMAIL,
  USER_PLAN: process.env.USER_PLAN,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  SIGNUP_MODE: process.env.SIGNUP_MODE,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASSWORD: process.env.SMTP_PASSWORD,
  SMTP_FROM: process.env.SMTP_FROM,
  GH_CLIENT_ID: process.env.GH_CLIENT_ID,
  GH_CLIENT_SECRET: process.env.GH_CLIENT_SECRET,
  GITHUB_ISSUE_REPORT_APP_ID: process.env.GITHUB_ISSUE_REPORT_APP_ID,
  GITHUB_ISSUE_REPORT_PRIVATE_KEY: process.env.GITHUB_ISSUE_REPORT_PRIVATE_KEY,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  AUTH_SECRET: process.env.AUTH_SECRET,
  ALLOW_INSECURE_COOKIES: process.env.ALLOW_INSECURE_COOKIES,
  DEPLOYMENT_ENVIRONMENT: process.env.DEPLOYMENT_ENVIRONMENT,
  DEPLOYMENT_URL: process.env.DEPLOYMENT_URL,
  TRPC_SERVER_URL: process.env.TRPC_SERVER_URL,
  TRPC_SERVER_API_TOKEN: process.env.TRPC_SERVER_API_TOKEN,
  EMAIL_SERVICE_URL: process.env.EMAIL_SERVICE_URL,
  PORT: process.env.PORT,
  MAX_UPLOAD_SIZE: process.env.MAX_UPLOAD_SIZE,
  S3_ENDPOINT: process.env.S3_ENDPOINT,
  S3_REGION: process.env.S3_REGION,
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  S3_BUCKET: process.env.S3_BUCKET,
  S3_ACL: process.env.S3_ACL,
  RESIZE_ORIGIN: process.env.RESIZE_ORIGIN,
  ENTRI_APPLICATION_ID: process.env.ENTRI_APPLICATION_ID,
  ENTRI_SECRET: process.env.ENTRI_SECRET,
  BACKUP_RETENTION: process.env.BACKUP_RETENTION,
  ASSET_TRASH_CLEANUP: process.env.ASSET_TRASH_CLEANUP,
  MARKETPLACE_SHARING: process.env.MARKETPLACE_SHARING,
  MARKETPLACE_USER_SOURCES: process.env.MARKETPLACE_USER_SOURCES,
  PUBLISHER_HOST: process.env.PUBLISHER_HOST,
  STAGING_USERNAME: process.env.STAGING_USERNAME,
  STAGING_PASSWORD: process.env.STAGING_PASSWORD,
  FEATURE_FLAGS: process.env.FEATURE_FLAGS,
  PLANS: process.env.PLANS,
  POSTGREST_URL: process.env.POSTGREST_URL,
  POSTGREST_API_KEY: process.env.POSTGREST_API_KEY,
  PAYMENT_WORKER_URL: process.env.PAYMENT_WORKER_URL,
  PAYMENT_WORKER_TOKEN: process.env.PAYMENT_WORKER_TOKEN,
  AUTH_WS_CLIENT_ID: process.env.AUTH_WS_CLIENT_ID,
  AUTH_WS_CLIENT_SECRET: process.env.AUTH_WS_CLIENT_SECRET,
  VERCEL: process.env.VERCEL,
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERCEL_URL: process.env.VERCEL_URL,
  SELF_HOSTED_PUBLISHER_URL: process.env.SELF_HOSTED_PUBLISHER_URL,
};

const parseResult = environment.safeParse(rawEnv);

if (!parseResult.success) {
  console.error("Invalid environment variables:", parseResult.error.format());
  throw new Error(
    `Environment validation failed: ${parseResult.error.message}`
  );
}

const env = {
  ...parseResult.data,
  SECURE_COOKIE: parseResult.data.ALLOW_INSECURE_COOKIES !== "true",
  // PUBLISHER_HOST always has a value; this tells whether it was set.
  PUBLISHER_HOST_CONFIGURED:
    rawEnv.PUBLISHER_HOST !== undefined && rawEnv.PUBLISHER_HOST.length > 0,
  // A self-hosted SSR publish builds a Docker image: minutes, not seconds.
  SELF_HOSTED_PUBLISHER_CONFIGURED:
    rawEnv.SELF_HOSTED_PUBLISHER_URL !== undefined,
};

// Reject default OAuth secrets in production.
if (
  env.DEPLOYMENT_ENVIRONMENT === "production" &&
  (env.AUTH_WS_CLIENT_ID === "12345" ||
    env.AUTH_WS_CLIENT_SECRET === "12345678")
) {
  throw new Error(
    "AUTH_WS_CLIENT_ID and AUTH_WS_CLIENT_SECRET must be set in production"
  );
}

if (env.SECURE_COOKIE === false) {
  if (env.DEPLOYMENT_ENVIRONMENT === "production") {
    throw new Error("ALLOW_INSECURE_COOKIES must not be set in production");
  }
  console.warn(
    "ALLOW_INSECURE_COOKIES is enabled: session cookies are not marked Secure. " +
      "This is only meant for local testing over plain HTTP — never use it on a real deployment."
  );
}

export const secureCookieName = (name: string) =>
  env.SECURE_COOKIE ? `__Host-${name}` : name;

export type ServerEnv = typeof env;

// https://vercel.com/docs/concepts/projects/environment-variables#system-environment-variables
if (process.env.VERCEL !== undefined) {
  if (env.DEPLOYMENT_ENVIRONMENT === undefined) {
    env.DEPLOYMENT_ENVIRONMENT = process.env.VERCEL_ENV as
      | "development"
      | "preview"
      | "production"
      | undefined;
  }
  if (env.DEPLOYMENT_URL === undefined) {
    env.DEPLOYMENT_URL = process.env.VERCEL_URL;
  }
}

export default env;
