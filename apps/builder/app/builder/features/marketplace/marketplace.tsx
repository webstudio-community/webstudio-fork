import {
  PanelContent,
  PanelTitle,
  rawTheme,
  Separator,
  FloatingPanel,
} from "@webstudio-is/design-system";
import { useRef, useState } from "react";
import type { PageTransferData } from "@webstudio-is/project-build/transfer";
import { CollapsibleSection } from "~/builder/shared/collapsible-section";
import { builderApi } from "~/shared/builder-api";
import { SourcesForm } from "~/shared/marketplace/sources-form";
import {
  getItemKey,
  type MarketplaceOverviewItem,
} from "~/shared/marketplace/types";
import {
  getErrorMessage,
  loadTemplatePages,
  useMarketplace,
} from "~/shared/marketplace/use-marketplace";
import { Overview } from "./overview";
import { Templates } from "./templates";
import { About } from "./about";

export const MarketplacePanel = (_props: { onClose: () => void }) => {
  const { groups, sources, canAdd, reload } = useMarketplace();
  const [activeItem, setActiveItem] = useState<string>();
  const [template, setTemplate] = useState<{
    item: MarketplaceOverviewItem;
    pages: PageTransferData[];
  }>();
  const [openAbout, setOpenAbout] = useState<string>();
  const requestedItem = useRef<string | undefined>(undefined);

  const openAboutItem = groups
    .flatMap(({ items = [] }) => items)
    .find((item) => getItemKey(item) === openAbout);

  const openTemplate = async (item: MarketplaceOverviewItem) => {
    const key = getItemKey(item);
    requestedItem.current = key;
    setActiveItem(key);
    try {
      const pages = await loadTemplatePages(item);
      if (requestedItem.current === key) {
        setTemplate({ item, pages });
      }
    } catch (error) {
      builderApi.toast.error(getErrorMessage(error));
    } finally {
      if (requestedItem.current === key) {
        setActiveItem(undefined);
      }
    }
  };

  return (
    <div data-floating-panel-container>
      <PanelTitle>Marketplace</PanelTitle>
      <Separator />
      <Overview
        groups={groups}
        activeItem={activeItem}
        onSelect={(item) => void openTemplate(item)}
        openAbout={openAbout}
        onOpenAbout={setOpenAbout}
        hidden={template !== undefined}
      >
        {(canAdd || sources.length > 0) && (
          <CollapsibleSection label="Followed instances" fullWidth>
            <PanelContent>
              <SourcesForm
                sources={sources}
                canAdd={canAdd}
                isShared={false}
                onChange={reload}
              />
            </PanelContent>
          </CollapsibleSection>
        )}
      </Overview>

      {template !== undefined && (
        <Templates
          item={template.item}
          pages={template.pages}
          onOpenChange={(isOpen: boolean) => {
            if (isOpen === false) {
              setTemplate(undefined);
            }
          }}
        />
      )}
      {openAboutItem !== undefined && (
        <FloatingPanel
          content={<About item={openAboutItem} />}
          placement="right-start"
          width={Number.parseFloat(rawTheme.spacing[35])}
          open={true}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              setOpenAbout(undefined);
            }
          }}
        >
          <span style={{ display: "none" }} />
        </FloatingPanel>
      )}
    </div>
  );
};
