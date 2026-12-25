import type { Client } from "@webstudio-is/postgrest/index.server";
import { mapBounded } from "@webstudio-is/content-engine/compiler";
import type { AssetObjectRemover } from "./client";
import { assertPostgrestSuccess } from "./patch-utils";

export const trashRetentionDays = 30;

/** Whatever was deleted before this date is erased by the cleanup. */
export const getTrashExpiry = (now = new Date()) =>
  new Date(
    now.getTime() - trashRetentionDays * 24 * 60 * 60 * 1000
  ).toISOString();

const maxListedDeletedAssets = 500;
const maxConcurrentFileDeletions = 4;

export type DeletedAsset = {
  id: string;
  projectId: string;
  projectTitle: string;
  ownerEmail?: string;
  /** Storage name */
  name: string;
  filename?: string;
  size: number;
  deletedAt: string;
};

export type DeletedAssetScope =
  | { type: "project"; projectId: string }
  | { type: "account"; userId: string }
  | { type: "instance" };

export const loadDeletedAssets = async (
  scope: DeletedAssetScope,
  client: Client
): Promise<{ assets: DeletedAsset[]; total: number }> => {
  let query = client
    .from("DeletedAsset")
    .select(
      `
        id, projectId, name, filename, deletedAt,
        file:File!inner(size),
        project:Project!inner(title, isDeleted, userId, user:User!Project_userId_fkey(email))
      `,
      { count: "exact" }
    )
    .eq("file.status", "UPLOADED")
    .eq("project.isDeleted", false);
  if (scope.type === "project") {
    query = query.eq("projectId", scope.projectId);
  }
  if (scope.type === "account") {
    query = query.eq("project.userId", scope.userId);
  }
  const result = await query
    .order("deletedAt", { ascending: false })
    .order("id")
    .limit(maxListedDeletedAssets);
  assertPostgrestSuccess(result);
  return {
    assets: (result.data ?? []).map((row) => ({
      id: row.id,
      projectId: row.projectId,
      projectTitle: row.project.title,
      ownerEmail:
        scope.type === "instance"
          ? (row.project.user?.email ?? undefined)
          : undefined,
      name: row.name,
      filename: row.filename ?? undefined,
      size: row.file.size,
      deletedAt: row.deletedAt,
    })),
    total: result.count ?? 0,
  };
};

export const restoreDeletedAsset = async (
  { projectId, assetId }: { projectId: string; assetId: string },
  client: Client
) => {
  const result = await client.rpc("restore_deleted_asset", {
    project_id: projectId,
    asset_id: assetId,
  });
  assertPostgrestSuccess(result);
  if (result.data !== true) {
    throw new Error("This asset is no longer in the trash");
  }
};

/** The row goes last: a failed deletion is retried by the next cleanup. */
const deleteClaimedFiles = async (
  names: string[],
  client: Client,
  store: AssetObjectRemover
) => {
  const results = await mapBounded(
    names,
    maxConcurrentFileDeletions,
    async (name) => {
      try {
        await store.deleteFile(name);
        const deletedFile = await client.from("File").delete().eq("name", name);
        assertPostgrestSuccess(deletedFile);
        return true;
      } catch (error) {
        console.error(`Cannot delete the file ${name}`, error);
        return false;
      }
    }
  );
  return results.filter(Boolean).length;
};

/** Keeps the files that an asset or a trash entry still uses. */
export const deleteUnusedFiles = async (
  names: string[],
  client: Client,
  store: AssetObjectRemover
) => {
  const claimed = await client.rpc("claim_deleted_files", {
    file_names: names,
  });
  assertPostgrestSuccess(claimed);
  await deleteClaimedFiles(
    (claimed.data ?? []).map(({ name }) => name),
    client,
    store
  );
};

export const deleteAssetForever = async (
  { projectId, assetId }: { projectId: string; assetId: string },
  client: Client,
  store: AssetObjectRemover
) => {
  const entry = await client
    .from("DeletedAsset")
    .delete()
    .eq("projectId", projectId)
    .eq("id", assetId)
    .select("name")
    .maybeSingle();
  assertPostgrestSuccess(entry);
  if (entry.data === null) {
    return;
  }
  await deleteUnusedFiles([entry.data.name], client, store);
};

export const cleanupDeletedAssets = async ({
  client,
  store,
  dryRun = false,
  now = new Date(),
}: {
  client: Client;
  store: AssetObjectRemover;
  dryRun?: boolean;
  now?: Date;
}) => {
  const deletedBefore = getTrashExpiry(now);
  const claimed = await client.rpc("claim_deleted_files", {
    deleted_before: deletedBefore,
    dry_run: dryRun,
  });
  assertPostgrestSuccess(claimed);
  const files = claimed.data ?? [];
  if (dryRun) {
    return { files, deletedCount: 0 };
  }
  // Entries whose file is still used by another project expire too.
  const expired = await client
    .from("DeletedAsset")
    .delete()
    .lt("deletedAt", deletedBefore);
  assertPostgrestSuccess(expired);
  const deletedCount = await deleteClaimedFiles(
    files.map(({ name }) => name),
    client,
    store
  );
  return { files, deletedCount };
};
