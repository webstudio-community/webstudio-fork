import type { Client } from "@webstudio-is/postgrest/index.server";
import {
  deleteUnusedFiles,
  type AssetObjectRemover,
} from "@webstudio-is/asset-uploader/server";
import { generateDomain } from "@webstudio-is/project/index.server";

const maxListedDeletedProjects = 500;

export type DeletedProject = {
  id: string;
  title: string;
  ownerId?: string;
  ownerEmail?: string;
  deletedAt: string;
};

export type DeletedProjectFilter = {
  userId?: string;
  projectId?: string;
  deletedBefore?: string;
};

export const loadDeletedProjects = async (
  { userId, projectId, deletedBefore }: DeletedProjectFilter,
  client: Client
): Promise<{ projects: DeletedProject[]; total: number }> => {
  let query = client.from("DeletedProject").select(
    `
        projectId, deletedAt,
        project:Project!inner(title, userId, user:User!Project_userId_fkey(email))
      `,
    { count: "exact" }
  );
  if (userId !== undefined) {
    query = query.eq("project.userId", userId);
  }
  if (projectId !== undefined) {
    query = query.eq("projectId", projectId);
  }
  if (deletedBefore !== undefined) {
    query = query.lt("deletedAt", deletedBefore);
  }
  const result = await query
    .order("deletedAt", { ascending: false })
    .order("projectId")
    .limit(maxListedDeletedProjects);
  if (result.error) {
    throw result.error;
  }
  return {
    projects: result.data.map((row) => ({
      id: row.projectId,
      title: row.project.title,
      ownerId: row.project.userId ?? undefined,
      ownerEmail: row.project.user?.email ?? undefined,
      deletedAt: row.deletedAt,
    })),
    total: result.count ?? 0,
  };
};

export const restoreDeletedProject = async (
  { id, title }: Pick<DeletedProject, "id" | "title">,
  client: Client
) => {
  const result = await client.rpc("restore_deleted_project", {
    project_id: id,
    fallback_domain: generateDomain(title),
  });
  if (result.error) {
    throw result.error;
  }
  if (result.data !== true) {
    throw new Error("This project is no longer in the trash");
  }
};

/**
 * The files go last: if the storage fails, they stay marked as deleted and the
 * asset cleanup erases them later.
 */
export const deleteProjectForever = async (
  projectId: string,
  client: Client,
  store: AssetObjectRemover
) => {
  const result = await client.rpc("delete_project_forever", {
    project_id: projectId,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.data !== null && result.data.length > 0) {
    await deleteUnusedFiles(result.data, client, store);
  }
};
