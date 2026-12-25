import { expect, test } from "vitest";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import { findOrphanSites } from "./orphan-sites.server";

const server = createTestServer();

const old = "2026-10-01T00:00:00.000Z";

test("finds only old sites that no project or custom domain claims", async () => {
  server.use(
    db.get("Project", () => json([{ domain: "live" }])),
    db.get("Domain", () => json([{ domain: "custom.com" }]))
  );
  const orphans = await findOrphanSites(
    [
      { domain: "live", hostnames: ["live.example.com"], updatedAt: old },
      { domain: "renamed", hostnames: ["custom.com"], updatedAt: old },
      { domain: "orphan", hostnames: [], updatedAt: old },
      {
        domain: "recent",
        hostnames: [],
        updatedAt: "2026-12-20T00:00:00.000Z",
      },
    ],
    "2026-12-01T00:00:00.000Z",
    testContext.postgrest.client
  );
  expect(orphans.map(({ domain }) => domain)).toEqual(["orphan"]);
});

test("reports a database error instead of treating sites as orphans", async () => {
  server.use(
    db.get("Project", () => json({ message: "down" }, { status: 500 })),
    db.get("Domain", () => json([]))
  );
  await expect(
    findOrphanSites(
      [{ domain: "live", hostnames: [], updatedAt: old }],
      "2026-12-01T00:00:00.000Z",
      testContext.postgrest.client
    )
  ).rejects.toMatchObject({ message: "down" });
});
