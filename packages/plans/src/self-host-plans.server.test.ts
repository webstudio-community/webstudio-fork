import { afterEach, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  empty,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import { getPlanInfo, setFreeProduct } from "./plan-client.server";
import { defaultPlanFeatures } from "./plan-features";

const server = createTestServer();

type ProductRow = { id: string; meta: Record<string, unknown> };

const captureProducts = (existing: ProductRow[]) => {
  const saved = new Map<string, ProductRow["meta"]>();
  server.use(
    db.get("Product", () => json(existing)),
    db.post("Product", async ({ request }) => {
      const row = (await request.json()) as ProductRow;
      saved.set(row.id, row.meta);
      return empty({ status: 201 });
    })
  );
  return saved;
};

const loadModule = async () => {
  vi.resetModules();
  return await import("./self-host-plans.server");
};

afterEach(() => {
  setFreeProduct(undefined);
});

test("creates the plans on first start", async () => {
  const saved = captureProducts([]);
  const { ensureSelfHostPlans } = await loadModule();
  await ensureSelfHostPlans(testContext);
  expect(saved.get("plan-free")).toEqual(defaultPlanFeatures);
  expect(saved.get("plan-pro")).toMatchObject({ allowPublishLogs: true });
  expect(saved.get("plan-team")).toMatchObject({
    allowPublishLogs: true,
    maxWorkspaces: 20,
  });
  expect(saved.get("plan-admin")).toMatchObject({ allowAuth: true });
});

test("keeps edited plans and only adds missing features", async () => {
  const { allowAuth: _allowAuth, ...partial } = defaultPlanFeatures;
  const saved = captureProducts([
    { id: "plan-free", meta: { ...defaultPlanFeatures, maxWorkspaces: 7 } },
    { id: "plan-pro", meta: { ...partial, maxWorkspaces: 8 } },
  ]);
  const { ensureSelfHostPlans } = await loadModule();
  await ensureSelfHostPlans(testContext);
  expect(saved.has("plan-free")).toBe(false);
  expect(saved.get("plan-pro")).toMatchObject({
    allowAuth: true,
    allowPublishLogs: false,
    maxWorkspaces: 8,
  });
});

test("replaces the plan granted by the dev login", async () => {
  let row: undefined | { eventId: string; productId: string };
  server.use(
    db.post("TransactionLog", async ({ request }) => {
      row = (await request.json()) as typeof row;
      return empty({ status: 201 });
    })
  );
  const { setUserPlan } = await loadModule();
  await setUserPlan("user-1", "plan-pro", testContext);
  expect(row).toMatchObject({ eventId: "dev-user-1", productId: "plan-pro" });
});

test("applies the edited Free plan to users without purchase", async () => {
  server.use(
    db.get("UserProduct", () => json([])),
    db.get("Product", () =>
      json([{ id: "plan-free", name: "Free", meta: { maxWorkspaces: 3 } }])
    )
  );
  setFreeProduct("plan-free");
  const info = await getPlanInfo(["user-1"], testContext);
  expect(info.get("user-1")).toEqual({
    planFeatures: { ...defaultPlanFeatures, maxWorkspaces: 3 },
    purchases: [],
  });
});
