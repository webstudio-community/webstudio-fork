import { useState, type ComponentProps, type ReactNode } from "react";
import {
  Flex,
  IconButton,
  List,
  ListItem,
  PanelTabs,
  PanelTabsContent,
  PanelTabsList,
  PanelTabsTrigger,
  PanelContent,
  ScrollArea,
  Text,
  Tooltip,
} from "@webstudio-is/design-system";
import { EllipsesIcon } from "@webstudio-is/icons";
import { usePress } from "@react-aria/interactions";
import { marketplaceCategories } from "@webstudio-is/project-build";
import { CollapsibleSection } from "~/builder/shared/collapsible-section";
import { getRemoteThumbnailUrl } from "~/shared/marketplace/exchange";
import {
  getItemKey,
  type MarketplaceOverviewItem,
} from "~/shared/marketplace/types";
import type { MarketplaceGroup } from "~/shared/marketplace/use-marketplace";
import { Card } from "./card";

export const getItemImage = ({
  thumbnailAssetName,
  sourceOrigin,
}: MarketplaceOverviewItem) => {
  if (thumbnailAssetName === undefined) {
    return;
  }
  return sourceOrigin === undefined
    ? { name: thumbnailAssetName }
    : getRemoteThumbnailUrl(sourceOrigin, thumbnailAssetName);
};

const GalleryOverviewItem = ({
  item,
  isLoading,
  isOpen,
  onOpenStateChange,
  ...props
}: {
  item: MarketplaceOverviewItem;
  isLoading: boolean;
  isOpen: boolean;
  onOpenStateChange: (isOpen: boolean) => void;
}) => {
  const { pressProps } = usePress({
    onPress() {
      onOpenStateChange(isOpen ? false : true);
    },
  });

  return (
    <Card
      {...props}
      title={item.name}
      image={getItemImage(item)}
      state={isOpen ? "selected" : isLoading ? "loading" : undefined}
      suffix={
        <Flex shrink={false} align="center">
          <IconButton
            {...pressProps}
            state={isOpen ? "open" : undefined}
            aria-label={`More actions for ${item.name}`}
          >
            <EllipsesIcon />
          </IconButton>
        </Flex>
      }
    />
  );
};

const GroupItems = ({
  items,
  activeItem,
  onSelect,
  openAbout,
  onOpenAbout,
}: {
  items: MarketplaceOverviewItem[];
  activeItem?: string;
  onSelect: (item: MarketplaceOverviewItem) => void;
  openAbout?: string;
  onOpenAbout: (itemKey?: string) => void;
}) => (
  <List asChild>
    <Flex direction="column">
      {items.map((item, index) => {
        const key = getItemKey(item);
        return (
          <ListItem
            asChild
            key={key}
            index={index}
            onSelect={() => {
              onSelect(item);
              onOpenAbout(undefined);
            }}
          >
            <GalleryOverviewItem
              item={item}
              isLoading={key === activeItem}
              isOpen={openAbout === key}
              onOpenStateChange={(isOpen) => {
                onOpenAbout(isOpen ? key : undefined);
              }}
            />
          </ListItem>
        );
      })}
    </Flex>
  </List>
);

const getGroupLabel = (origin?: string) =>
  origin === undefined ? "This instance" : new URL(origin).host;

const Message = ({ children }: { children: string }) => (
  <PanelContent>
    <Text color="subtle">{children}</Text>
  </PanelContent>
);

export const Overview = ({
  hidden,
  groups,
  children,
  ...itemProps
}: {
  hidden?: boolean;
  groups: MarketplaceGroup[];
  children?: ReactNode;
} & Omit<ComponentProps<typeof GroupItems>, "items">) => {
  const [selectedCategory, setSelectedCategory] =
    useState<MarketplaceOverviewItem["category"]>("sectionTemplates");

  return (
    <PanelTabs
      value={selectedCategory}
      onValueChange={(category) => {
        setSelectedCategory(category as MarketplaceOverviewItem["category"]);
      }}
      asChild
      hidden={hidden}
    >
      <Flex direction="column">
        <PanelTabsList>
          {Array.from(marketplaceCategories.keys()).map((category) => {
            return (
              <Tooltip
                key={category}
                variant="wrapped"
                content={marketplaceCategories.get(category)?.description}
              >
                <div>
                  <PanelTabsTrigger value={category}>
                    {marketplaceCategories.get(category)?.label}
                  </PanelTabsTrigger>
                </div>
              </Tooltip>
            );
          })}
        </PanelTabsList>
        <PanelTabsContent value={selectedCategory} tabIndex={-1}>
          <ScrollArea>
            {groups.map(({ origin, items, error }) => {
              const label = getGroupLabel(origin);
              const categoryItems = items?.filter(
                (item) => item.category === selectedCategory
              );
              return (
                <CollapsibleSection key={label} label={label} fullWidth>
                  {error !== undefined && <Message>{error}</Message>}
                  {error === undefined && categoryItems === undefined && (
                    <Message>Loading…</Message>
                  )}
                  {categoryItems?.length === 0 && (
                    <Message>Nothing in this category yet.</Message>
                  )}
                  {categoryItems !== undefined && (
                    <GroupItems {...itemProps} items={categoryItems} />
                  )}
                </CollapsibleSection>
              );
            })}
            {children}
          </ScrollArea>
        </PanelTabsContent>
      </Flex>
    </PanelTabs>
  );
};
