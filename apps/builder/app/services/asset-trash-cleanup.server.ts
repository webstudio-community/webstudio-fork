import { cleanupDeletedAssets } from "@webstudio-is/asset-uploader/server";
import env from "~/env/env.server";
import { createAssetClient } from "~/shared/asset-client";
import { createPostgrestContext } from "~/shared/context.server";

const firstRunDelay = 5 * 60 * 1000;
const interval = 24 * 60 * 60 * 1000;

const cleanup = async () => {
  const dryRun = env.ASSET_TRASH_CLEANUP === "dry-run";
  try {
    const { files, deletedCount } = await cleanupDeletedAssets({
      client: createPostgrestContext().client,
      store: createAssetClient(),
      dryRun,
    });
    const size = files.reduce((total, file) => total + file.size, 0);
    if (dryRun) {
      console.info(
        `[asset-trash] dry run: ${files.length} files (${size} bytes) would be deleted`,
        files.map(({ name }) => name)
      );
      return;
    }
    console.info(
      `[asset-trash] ${deletedCount} of ${files.length} expired files deleted`
    );
  } catch (error) {
    console.error("[asset-trash] cleanup failed", error);
  }
};

export const scheduleAssetTrashCleanup = () => {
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
