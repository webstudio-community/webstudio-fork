import { describe, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  empty,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";
import { cleanupDeletedAssets, deleteAssetForever } from "./trash";

const server = createTestServer();
const { client } = testContext.postgrest;

describe("cleanupDeletedAssets", () => {
  test("erases the object before the row and keeps the row on failure", async () => {
    const events: string[] = [];
    let deletedBefore: unknown;
    vi.spyOn(console, "error").mockImplementation(() => {});
    server.use(
      db.post("rpc/claim_deleted_files", async ({ request }) => {
        deletedBefore = await request.json();
        return json([
          { name: "ok.png", size: 1 },
          { name: "broken.png", size: 2 },
        ]);
      }),
      db.delete("DeletedAsset", () => empty({ status: 204 })),
      db.delete("File", ({ request }) => {
        events.push(`row ${new URL(request.url).searchParams.get("name")}`);
        return empty({ status: 204 });
      })
    );

    const result = await cleanupDeletedAssets({
      client,
      now: new Date("2026-12-31T00:00:00.000Z"),
      store: {
        deleteFile: async (name) => {
          if (name === "broken.png") {
            throw new Error("Storage is down");
          }
          events.push(`object ${name}`);
        },
      },
    });

    expect(deletedBefore).toEqual({
      deleted_before: "2026-12-01T00:00:00.000Z",
      dry_run: false,
    });
    expect(events).toEqual(["object ok.png", "row eq.ok.png"]);
    expect(result.deletedCount).toBe(1);
  });

  test("a dry run deletes nothing", async () => {
    const deleteFile = vi.fn();
    server.use(
      db.post("rpc/claim_deleted_files", () =>
        json([{ name: "old.png", size: 1 }])
      )
    );
    await expect(
      cleanupDeletedAssets({ client, store: { deleteFile }, dryRun: true })
    ).resolves.toEqual({
      files: [{ name: "old.png", size: 1 }],
      deletedCount: 0,
    });
    expect(deleteFile).not.toHaveBeenCalled();
  });
});

test("deleteAssetForever keeps a file that is still used", async () => {
  const deleteFile = vi.fn();
  server.use(
    db.delete("DeletedAsset", () => json({ name: "shared.png" })),
    db.post("rpc/claim_deleted_files", () => json([]))
  );
  await deleteAssetForever(
    { projectId: "project-1", assetId: "asset-1" },
    client,
    { deleteFile }
  );
  expect(deleteFile).not.toHaveBeenCalled();
});
