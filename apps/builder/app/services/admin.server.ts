import type { AppContext } from "@webstudio-is/trpc-interface/index.server";
import {
  assignablePlans,
  ensureSelfHostPlans,
  parseProductMeta,
  setUserPlan,
  updatePlanFeatures,
} from "@webstudio-is/plans/index.server";
import {
  defaultPlanFeatures,
  planFeatures,
  type PlanFeatures,
} from "@webstudio-is/plans";
import { createOrLoginWithEmail } from "~/shared/db/user.server";
import {
  findUserByEmail,
  normalizeEmail,
  sendPasswordLink,
  setAccountDisabled,
} from "./accounts.server";
import { isAdminEmail } from "./accounts-config.server";

const plans = Object.values(assignablePlans);

const getPlan = (planId: string) => {
  const plan = plans.find(({ id }) => id === planId);
  if (plan === undefined) {
    throw new Error("Unknown plan");
  }
  return plan;
};

export type AdminUser = {
  id: string;
  email: string;
  provider: string;
  createdAt: string;
  planId: string;
  planName: string;
  projectCount: number;
  status: "admin" | "active" | "invited" | "disabled";
};

export type AdminPlan = { id: string; name: string; features: PlanFeatures };

export const loadAdminData = async (
  context: AppContext
): Promise<{ users: AdminUser[]; plans: AdminPlan[] }> => {
  await ensureSelfHostPlans(context);
  const { client } = context.postgrest;
  const [users, accounts, purchases, products, projects] = await Promise.all([
    client
      .from("User")
      .select("id, email, provider, createdAt")
      .order("createdAt", { ascending: false }),
    client.from("UserAccount").select("userId, passwordHash, disabledAt"),
    client.from("UserProduct").select("userId, productId"),
    client.from("Product").select("id, name, meta"),
    client.from("Project").select("userId").eq("isDeleted", false),
  ]);
  const error =
    users.error ??
    accounts.error ??
    purchases.error ??
    products.error ??
    projects.error;
  if (error) {
    console.error(error);
    throw new Error("Failed to load the users");
  }

  const accountByUserId = new Map(
    accounts.data?.map((account) => [account.userId, account])
  );
  const productById = new Map(
    products.data?.map((product) => [product.id, product])
  );
  const productIdByUserId = new Map(
    purchases.data?.map(({ userId, productId }) => [userId, productId])
  );
  const projectCounts = new Map<string, number>();
  for (const { userId } of projects.data ?? []) {
    if (userId !== null) {
      projectCounts.set(userId, (projectCounts.get(userId) ?? 0) + 1);
    }
  }

  const getStatus = (user: {
    id: string;
    email: string | null;
    provider: string | null;
  }): AdminUser["status"] => {
    const account = accountByUserId.get(user.id);
    if (isAdminEmail(user.email)) {
      return "admin";
    }
    if (account?.disabledAt != null) {
      return "disabled";
    }
    return user.provider === "email" && account?.passwordHash == null
      ? "invited"
      : "active";
  };

  return {
    users: (users.data ?? []).map((user) => {
      const planId = productIdByUserId.get(user.id) ?? assignablePlans.free.id;
      const planName = productById.get(planId)?.name ?? planId;
      return {
        id: user.id,
        email: user.email ?? "",
        provider: user.provider ?? "",
        createdAt: user.createdAt,
        planId,
        planName: planId.startsWith("dev-product-")
          ? `${planName} (legacy, unlimited)`
          : planName,
        projectCount: projectCounts.get(user.id) ?? 0,
        status: getStatus(user),
      };
    }),
    plans: plans.map(({ id, name }) => ({
      id,
      name,
      features: {
        ...defaultPlanFeatures,
        ...parseProductMeta(productById.get(id)?.meta ?? {}),
      },
    })),
  };
};

export type AdminResult = { message: string; link?: string };

const getManagedUser = async (userId: string, context: AppContext) => {
  const user = await context.postgrest.client
    .from("User")
    .select("id, email")
    .eq("id", userId)
    .single();
  if (user.error) {
    console.error(user.error);
    throw new Error("User not found");
  }
  if (isAdminEmail(user.data.email)) {
    throw new Error("The administrator is managed with ADMIN_EMAIL.");
  }
  return user.data;
};

const describeLink = (email: string, link: string | undefined): AdminResult =>
  link === undefined
    ? { message: `Email sent to ${email}.` }
    : {
        message: `The email could not be sent. Give this link to ${email}:`,
        link,
      };

export const inviteUser = async (
  input: { email: string; planId: string; origin: string },
  context: AppContext
): Promise<AdminResult> => {
  const email = normalizeEmail(input.email);
  const plan = getPlan(input.planId);
  if ((await findUserByEmail(email, context)) !== undefined) {
    throw new Error(`${email} already has an account.`);
  }
  await ensureSelfHostPlans(context);
  const user = await createOrLoginWithEmail(context, email);
  await setUserPlan(user.id, plan.id, context);
  const link = await sendPasswordLink(
    { email, type: "invite", origin: input.origin },
    context
  );
  return describeLink(email, link);
};

export const resendLink = async (
  input: { userId: string; origin: string },
  context: AppContext
): Promise<AdminResult> => {
  const { email } = await getManagedUser(input.userId, context);
  if (email === null) {
    throw new Error("This user has no email address.");
  }
  const link = await sendPasswordLink(
    { email, type: "invite", origin: input.origin },
    context
  );
  return describeLink(email, link);
};

export const changeUserPlan = async (
  input: { userId: string; planId: string },
  context: AppContext
): Promise<AdminResult> => {
  const plan = getPlan(input.planId);
  const user = await getManagedUser(input.userId, context);
  await ensureSelfHostPlans(context);
  await setUserPlan(user.id, plan.id, context);
  return { message: `${user.email} is on the ${plan.name} plan.` };
};

export const changeUserAccess = async (
  input: { userId: string; isDisabled: boolean },
  context: AppContext
): Promise<AdminResult> => {
  const user = await getManagedUser(input.userId, context);
  await setAccountDisabled(user, input.isDisabled, context);
  return {
    message: `${user.email} is ${input.isDisabled ? "disabled" : "enabled"}.`,
  };
};

export const savePlan = async (
  planId: string,
  formData: FormData,
  context: AppContext
): Promise<AdminResult> => {
  const plan = getPlan(planId);
  const features = planFeatures.safeParse(
    Object.fromEntries(
      Object.entries(defaultPlanFeatures).map(([key, value]) => [
        key,
        typeof value === "boolean"
          ? formData.has(key)
          : Number(formData.get(key) || Number.NaN),
      ])
    )
  );
  if (features.success === false) {
    throw new Error("Every limit must be a positive number or zero.");
  }
  await updatePlanFeatures(plan, features.data, context);
  return { message: `The ${plan.name} plan is saved.` };
};
