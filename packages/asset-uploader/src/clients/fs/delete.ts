import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { isPathInside } from "./read";

export const deleteFromFs = async ({
  name,
  fileDirectory,
}: {
  name: string;
  fileDirectory: string;
}) => {
  const root = resolve(fileDirectory);
  const filepath = resolve(root, name);
  if (isPathInside(root, filepath) === false) {
    throw new Error("Asset storage path is outside the configured directory");
  }
  await rm(filepath, { force: true });
};
