import type { Client } from "@webstudio-is/postgrest/index.server";
import { devPlanMeta } from "./dev-plan.server";
import { clearProductCache, parseProductMeta } from "./plan-client.server";
import {
  defaultPlanFeatures,
  parsePlansEnv,
  type PlanFeatures,
} from "./plan-features";

type PostgrestContext = { client: Client };
type Context = { postgrest: PostgrestContext };

export const assignablePlans = {
  free: { id: "plan-free", name: "Free" },
  pro: { id: "plan-pro", name: "Pro" },
  team: { id: "plan-team", name: "Team" },
} as const;

const adminPlan = { id: "plan-admin", name: "Admin" };

// Same values as PLANS in apps/builder/.env, which is not part of the image.
const proFeatures: PlanFeatures = {
  ...defaultPlanFeatures,
  canDownloadAssets: true,
  canRestoreBackups: true,
  allowAdditionalPermissions: true,
  allowDynamicData: true,
  allowAuth: true,
  allowContentMode: true,
  allowStagingPublish: true,
  allowPublishLogs: true,
  maxContactEmailsPerProject: 5,
  maxDomainsAllowedPerUser: 200,
  maxDailyPublishesPerUser: 100,
  maxProjectsAllowedPerUser: 300,
  maxAssetsPerProject: 350,
};

const teamFeatures: PlanFeatures = {
  ...proFeatures,
  maxWorkspaces: 20,
  seatsIncluded: 4,
  maxSeatsPerWorkspace: 20,
};

const getInitialFeatures = (): Array<
  [plan: { id: string; name: string }, features: PlanFeatures]
> => {
  const configured = parsePlansEnv(process.env.PLANS ?? "[]");
  return [
    [
      assignablePlans.free,
      configured.get("Free")?.features ?? defaultPlanFeatures,
    ],
    [assignablePlans.pro, configured.get("Pro")?.features ?? proFeatures],
    [assignablePlans.team, configured.get("Team")?.features ?? teamFeatures],
  ];
};

const upsertProduct = async (
  plan: { id: string; name: string },
  meta: PlanFeatures,
  { postgrest }: Context
) => {
  const result = await postgrest.client
    .from("Product")
    .upsert({ ...plan, meta, features: [], images: [] });
  if (result.error) {
    console.error(result.error);
    throw new Error(`Failed to save the ${plan.name} plan`);
  }
};

let ensured: Promise<void> | undefined;

/**
 * Create the plans on first start. Later starts keep the edited values and only
 * add the features that did not exist when the plan was saved.
 */
export const ensureSelfHostPlans = (context: Context): Promise<void> => {
  const run = async () => {
    const existing = await context.postgrest.client
      .from("Product")
      .select("id, meta");
    if (existing.error) {
      console.error(existing.error);
      throw new Error("Failed to load plans");
    }
    const metaById = new Map(existing.data.map(({ id, meta }) => [id, meta]));
    for (const [plan, features] of getInitialFeatures()) {
      const saved = parseProductMeta(metaById.get(plan.id) ?? {});
      const isComplete = Object.keys(features).every((key) => key in saved);
      if (isComplete === false) {
        await upsertProduct(plan, { ...features, ...saved }, context);
      }
    }
    await upsertProduct(adminPlan, devPlanMeta, context);
    clearProductCache();
  };
  ensured ??= run().catch((error) => {
    ensured = undefined;
    throw error;
  });
  return ensured;
};

export const updatePlanFeatures = async (
  plan: { id: string; name: string },
  features: PlanFeatures,
  context: Context
) => {
  await upsertProduct(plan, features, context);
  clearProductCache();
};

// Same event id as applyDevPlan, so a new plan replaces the one it granted.
const getEventId = (userId: string) => `dev-${userId}`;

/** Users on the Free plan have no purchase. */
export const setUserPlan = async (
  userId: string,
  productId: string,
  { postgrest }: Context
) => {
  const result =
    productId === assignablePlans.free.id
      ? await postgrest.client
          .from("TransactionLog")
          .delete()
          .eq("eventId", getEventId(userId))
      : await postgrest.client.from("TransactionLog").upsert({
          eventId: getEventId(userId),
          userId,
          productId,
          eventData: {
            type: "checkout.session.completed",
            created: Math.floor(Date.now() / 1000),
            data: { object: { status: "complete" } },
          },
        });
  if (result.error) {
    console.error(result.error);
    throw new Error("Failed to change the plan");
  }
};

export const grantAdminPlan = async (userId: string, context: Context) => {
  await ensureSelfHostPlans(context);
  // A former admin loses the plan when ADMIN_EMAIL changes.
  const revoked = await context.postgrest.client
    .from("TransactionLog")
    .delete()
    .eq("productId", adminPlan.id)
    .neq("userId", userId);
  if (revoked.error) {
    console.error(revoked.error);
    throw new Error("Failed to revoke the former admin plan");
  }
  await setUserPlan(userId, adminPlan.id, context);
};
