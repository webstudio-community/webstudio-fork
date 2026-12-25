import { useCallback } from "react";
import prettyBytes from "pretty-bytes";
import { Flex } from "@webstudio-is/design-system";
import { getMimeTypeByFilename, type Asset } from "@webstudio-is/sdk";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { TrashList, unwrap, type TrashItem } from "./trash-list";

const thumbnailSize = 32;

type Scope = Parameters<typeof nativeClient.assetTrash.list.query>[0];

type AssetItem = TrashItem & { projectId: string; assetId: string };

const Thumbnail = ({ name }: { name: string }) => (
  <Flex
    align="center"
    justify="center"
    shrink={false}
    css={{ width: thumbnailSize, height: thumbnailSize }}
  >
    {getMimeTypeByFilename(name).startsWith("image/") && (
      <img
        src={`/cgi/image/${encodeURIComponent(name)}?width=64&quality=70&format=auto`}
        alt=""
        loading="lazy"
        style={{ maxWidth: "100%", maxHeight: "100%" }}
      />
    )}
  </Flex>
);

export const AssetTrash = ({
  scope,
  canDelete,
  refreshKey,
  onRestore,
}: {
  scope: Scope;
  canDelete?: boolean;
  refreshKey?: number;
  onRestore?: (asset: Asset) => void;
}) => {
  const scopeKey = JSON.stringify(scope);

  const load = useCallback(async () => {
    const scope: Scope = JSON.parse(scopeKey);
    const { assets, total } = unwrap(
      await nativeClient.assetTrash.list.query(scope)
    );
    const items = assets.map(
      (asset): AssetItem => ({
        key: `${asset.projectId}:${asset.id}`,
        projectId: asset.projectId,
        assetId: asset.id,
        label: asset.filename ?? asset.name,
        title: asset.name,
        details: [
          ...(scope.type === "project" ? [] : [asset.projectTitle]),
          ...(asset.ownerEmail === undefined ? [] : [asset.ownerEmail]),
          prettyBytes(asset.size),
        ],
        deletedAt: asset.deletedAt,
        icon: <Thumbnail name={asset.name} />,
      })
    );
    return { items, total };
  }, [scopeKey]);

  return (
    <TrashList
      description="Deleted assets are erased after 30 days."
      canDelete={canDelete}
      refreshKey={refreshKey}
      load={load}
      onRestore={async ({ projectId, assetId }) => {
        const asset = unwrap(
          await nativeClient.assetTrash.restore.mutate({
            scope,
            projectId,
            assetId,
          })
        );
        if (asset !== undefined) {
          onRestore?.(asset);
        }
      }}
      onDelete={async ({ projectId, assetId }) => {
        unwrap(
          await nativeClient.assetTrash.deleteForever.mutate({
            scope,
            projectId,
            assetId,
          })
        );
      }}
      onEmpty={async () =>
        unwrap(await nativeClient.assetTrash.empty.mutate(scope))
      }
    />
  );
};
