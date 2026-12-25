import {
  cleanupDeletedAssets,
  getTrashExpiry,
} from "@webstudio-is/asset-uploader/server";
import env from "~/env/env.server";
import { createAssetClient } from "~/shared/asset-client";
import { createPostgrestContext } from "~/shared/context.server";
import { cleanupOrphanSites } from "./orphan-sites.server";
import {
  deleteProjectForever,
  loadDeletedProjects,
} from "./project-trash.server";

const firstRunDelay = 5 * 60 * 1000;
const interval = 24 * 60 * 60 * 1000;

const isDryRun = () => env.ASSET_TRASH_CLEANUP === "dry-run";

const report = (kind: string, names: string[]) => {
  console.info(
    `[trash] ${isDryRun() ? "dry run: would erase" : "erased"} ${names.length} ${kind}`,
    names
  );
};

const cleanupProjects = async () => {
  const { client } = createPostgrestContext();
  const { projects } = await loadDeletedProjects(
    { deletedBefore: getTrashExpiry() },
    client
  );
  const erased: string[] = [];
  for (const { id } of projects) {
    try {
      if (isDryRun() === false) {
        await deleteProjectForever(id, client, createAssetClient());
      }
      erased.push(id);
    } catch (error) {
      console.error(`[trash] cannot erase the project ${id}`, error);
    }
  }
  report("projects", erased);
};

const cleanupAssets = async () => {
  const dryRun = isDryRun();
  const { files, deletedCount } = await cleanupDeletedAssets({
    client: createPostgrestContext().client,
    store: createAssetClient(),
    dryRun,
  });
  if (dryRun) {
    report(
      "files",
      files.map(({ name }) => name)
    );
    return;
  }
  console.info(`[trash] erased ${deletedCount} of ${files.length} files`);
};

const cleanupSites = async () => {
  const sites = await cleanupOrphanSites({
    client: createPostgrestContext().client,
    updatedBefore: getTrashExpiry(),
    dryRun: isDryRun(),
  });
  report("orphan sites", sites);
};

const cleanup = async () => {
  for (const task of [cleanupProjects, cleanupAssets, cleanupSites]) {
    try {
      await task();
    } catch (error) {
      console.error("[trash] cleanup failed", error);
    }
  }
};

export const scheduleTrashCleanup = () => {
  if (
    process.env.NODE_ENV !== "production" ||
    env.ASSET_TRASH_CLEANUP === "off"
  ) {
    return;
  }
  setTimeout(() => {
    void cleanup();
    setInterval(cleanup, interval).unref();
  }, firstRunDelay).unref();
};
