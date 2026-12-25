import { useCallback, useEffect, useState } from "react";
import prettyBytes from "pretty-bytes";
import {
  Box,
  Button,
  cssVar,
  Flex,
  Text,
  theme,
} from "@webstudio-is/design-system";
import { getMimeTypeByFilename, type Asset } from "@webstudio-is/sdk";
import type { DeletedAsset } from "@webstudio-is/asset-uploader/server";
import { nativeClient } from "~/shared/trpc/trpc-client";

const retentionDays = 30;
const thumbnailSize = 32;

type Scope = Parameters<typeof nativeClient.assetTrash.list.query>[0];

const getKey = (asset: DeletedAsset) => `${asset.projectId}:${asset.id}`;

const getRemainingDays = (deletedAt: string) =>
  Math.max(
    0,
    Math.ceil(
      retentionDays -
        (Date.now() - Date.parse(deletedAt)) / (24 * 60 * 60 * 1000)
    )
  );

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

/** Asks for a second click, since the deletion cannot be undone. */
const ConfirmButton = ({
  children,
  disabled,
  onConfirm,
}: {
  children: string;
  disabled: boolean;
  onConfirm: () => void;
}) => {
  const [isConfirming, setIsConfirming] = useState(false);
  return (
    <Button
      color={isConfirming ? "destructive" : "ghost"}
      disabled={disabled}
      onBlur={() => setIsConfirming(false)}
      onClick={() => {
        setIsConfirming(isConfirming === false);
        if (isConfirming) {
          onConfirm();
        }
      }}
    >
      {isConfirming ? "Confirm" : children}
    </Button>
  );
};

export const AssetTrash = ({
  scope,
  canDelete = true,
  refreshKey,
  onRestore,
}: {
  scope: Scope;
  canDelete?: boolean;
  refreshKey?: number;
  onRestore?: (asset: Asset) => void;
}) => {
  const [assets, setAssets] = useState<DeletedAsset[]>();
  const [total, setTotal] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();
  const scopeKey = JSON.stringify(scope);

  const load = useCallback(async () => {
    const result = await nativeClient.assetTrash.list.query(
      JSON.parse(scopeKey) as Scope
    );
    if (result.success === false) {
      throw new Error(result.error);
    }
    setAssets(result.data.assets);
    setTotal(result.data.total);
  }, [scopeKey]);

  const run = useCallback(async (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(undefined);
    try {
      await task();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unknown error");
    } finally {
      setIsBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(load);
  }, [run, load, refreshKey]);

  const restore = async (asset: DeletedAsset) => {
    const result = await nativeClient.assetTrash.restore.mutate({
      scope,
      projectId: asset.projectId,
      assetId: asset.id,
    });
    if (result.success === false) {
      throw new Error(result.error);
    }
    if (result.data !== undefined) {
      onRestore?.(result.data);
    }
    await load();
  };

  const deleteForever = async (asset: DeletedAsset) => {
    const result = await nativeClient.assetTrash.deleteForever.mutate({
      scope,
      projectId: asset.projectId,
      assetId: asset.id,
    });
    if (result.success === false) {
      throw new Error(result.error);
    }
    await load();
  };

  const empty = async () => {
    let remaining = Number.POSITIVE_INFINITY;
    while (remaining > 0) {
      const result = await nativeClient.assetTrash.empty.mutate();
      if (result.success === false) {
        throw new Error(result.error);
      }
      // Assets deleted meanwhile must not keep the loop running.
      if (result.data >= remaining) {
        break;
      }
      remaining = result.data;
    }
    await load();
  };

  return (
    <Flex direction="column" gap="3">
      <Flex justify="between" align="center" gap="3">
        <Text color="subtle">
          {`Deleted assets are erased after ${retentionDays} days.`}
        </Text>
        {scope.type === "instance" && total > 0 && (
          <ConfirmButton disabled={isBusy} onConfirm={() => void run(empty)}>
            Empty trash
          </ConfirmButton>
        )}
      </Flex>
      {error !== undefined && (
        <Text color="destructive" role="alert">
          {error}
        </Text>
      )}
      {assets === undefined && error === undefined && <Text>Loading…</Text>}
      {assets?.length === 0 && <Text>The trash is empty.</Text>}
      {assets !== undefined && assets.length < total && (
        <Text color="subtle">
          {`Showing the ${assets.length} most recent of ${total} assets.`}
        </Text>
      )}
      <Box as="ul" css={{ margin: 0, padding: 0, listStyle: "none" }}>
        {assets?.map((asset) => {
          const label = asset.filename ?? asset.name;
          const details = [
            ...(scope.type === "project" ? [] : [asset.projectTitle]),
            ...(asset.ownerEmail === undefined ? [] : [asset.ownerEmail]),
            prettyBytes(asset.size),
            `${getRemainingDays(asset.deletedAt)} days left`,
          ];
          return (
            <Flex
              as="li"
              key={getKey(asset)}
              align="center"
              gap="2"
              css={{
                paddingBlock: theme.spacing[3],
                borderBottom: `1px solid ${cssVar("--border-default")}`,
              }}
            >
              <Thumbnail name={asset.name} />
              <Flex direction="column" grow css={{ minWidth: 0 }}>
                <Text truncate title={asset.name}>
                  {label}
                </Text>
                <Text truncate color="subtle">
                  {details.join(" · ")}
                </Text>
              </Flex>
              <Button
                color="ghost"
                disabled={isBusy}
                onClick={() => void run(() => restore(asset))}
              >
                Restore
              </Button>
              {canDelete && (
                <ConfirmButton
                  disabled={isBusy}
                  onConfirm={() => void run(() => deleteForever(asset))}
                >
                  Delete forever
                </ConfirmButton>
              )}
            </Flex>
          );
        })}
      </Box>
    </Flex>
  );
};
