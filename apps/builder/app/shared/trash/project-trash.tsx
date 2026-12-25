import { useCallback } from "react";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { TrashList, unwrap, type TrashItem } from "./trash-list";

export const ProjectTrash = ({
  scope,
  onRestore,
}: {
  scope: "account" | "instance";
  onRestore?: () => void;
}) => {
  const load = useCallback(async () => {
    const { projects, total } = unwrap(
      await nativeClient.projectTrash.list.query({ type: scope })
    );
    const items = projects.map(
      (project): TrashItem => ({
        key: project.id,
        label: project.title,
        details:
          scope === "instance" && project.ownerEmail !== undefined
            ? [project.ownerEmail]
            : [],
        deletedAt: project.deletedAt,
      })
    );
    return { items, total };
  }, [scope]);

  return (
    <TrashList
      description="Deleted projects are erased after 30 days, with their backups and assets. A restored project is offline until you publish it again."
      load={load}
      onRestore={async ({ key }) => {
        unwrap(
          await nativeClient.projectTrash.restore.mutate({
            scope: { type: scope },
            projectId: key,
          })
        );
        onRestore?.();
      }}
      onDelete={async ({ key }) => {
        unwrap(
          await nativeClient.projectTrash.deleteForever.mutate({
            scope: { type: scope },
            projectId: key,
          })
        );
      }}
      onEmpty={async () =>
        unwrap(await nativeClient.projectTrash.empty.mutate({ type: scope }))
      }
    />
  );
};
