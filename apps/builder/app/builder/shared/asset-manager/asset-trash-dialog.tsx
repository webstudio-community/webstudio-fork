import { useEffect, useState } from "react";
import { atom } from "nanostores";
import { useStore } from "@nanostores/react";
import {
  Box,
  Dialog,
  DialogContent,
  DialogTitle,
  theme,
} from "@webstudio-is/design-system";
import { AssetTrash } from "~/shared/asset-trash/asset-trash";
import { $authPermit } from "~/shared/nano-states";
import { $project } from "~/shared/sync/data-stores";
import { onNextTransactionComplete } from "~/shared/sync/project-queue";
import { addRestoredAsset } from "~/builder/shared/assets/upload-assets";

const $isAssetTrashDialogOpen = atom(false);

export const openAssetTrashDialog = () => {
  $isAssetTrashDialogOpen.set(true);
};

const AssetTrashDialogContent = ({ projectId }: { projectId: string }) => {
  const authPermit = useStore($authPermit);
  const [refreshKey, setRefreshKey] = useState(0);
  // Assets deleted just before opening the dialog may still be syncing.
  useEffect(() => {
    let isMounted = true;
    onNextTransactionComplete(() => {
      if (isMounted) {
        setRefreshKey((key) => key + 1);
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);
  return (
    <Box
      css={{
        maxHeight: "60vh",
        overflow: "auto",
        padding: theme.panel.padding,
      }}
    >
      <AssetTrash
        scope={{ type: "project", projectId }}
        canDelete={authPermit !== "view" && authPermit !== "edit"}
        refreshKey={refreshKey}
        onRestore={(asset) => addRestoredAsset(asset, projectId)}
      />
    </Box>
  );
};

export const AssetTrashDialog = () => {
  const open = useStore($isAssetTrashDialogOpen);
  const project = useStore($project);
  return (
    <Dialog open={open} onOpenChange={$isAssetTrashDialogOpen.set}>
      <DialogContent
        width={560}
        aria-describedby={undefined}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <DialogTitle>Deleted assets</DialogTitle>
        {project !== undefined && (
          <AssetTrashDialogContent projectId={project.id} />
        )}
      </DialogContent>
    </Dialog>
  );
};
