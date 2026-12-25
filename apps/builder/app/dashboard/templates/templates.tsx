import {
  Box,
  Grid,
  LinkButton,
  Text,
  theme,
} from "@webstudio-is/design-system";
import { Card } from "~/builder/features/marketplace/card";
import { getItemImage } from "~/builder/features/marketplace/overview";
import { SourcesForm } from "~/shared/marketplace/sources-form";
import {
  getItemKey,
  type MarketplaceOverviewItem,
} from "~/shared/marketplace/types";
import { useMarketplace } from "~/shared/marketplace/use-marketplace";
import { cloneProjectUrl } from "~/shared/router-utils";
import { Header, Main } from "../shared/layout";

const TemplateCard = ({ item }: { item: MarketplaceOverviewItem }) => (
  <Card
    title={item.name}
    image={getItemImage(item)}
    suffix={
      item.authorizationToken !== undefined && (
        <LinkButton
          href={cloneProjectUrl({
            origin: location.origin,
            sourceAuthToken: item.authorizationToken,
          })}
        >
          Copy project
        </LinkButton>
      )
    }
  />
);

export const Templates = () => {
  const { groups, sources, canAdd, reload } = useMarketplace();
  return (
    <Main>
      <Header variant="main">
        <Text variant="brandSectionTitle" as="h2">
          Marketplace
        </Text>
      </Header>
      <Grid
        gap="6"
        css={{
          paddingInline: theme.spacing[13],
          paddingBottom: theme.spacing[13],
        }}
      >
        <Text color="subtle">
          Open a project and its Marketplace panel to insert these templates.
        </Text>
        {groups.map(({ origin, items, error }) => (
          <Grid key={origin ?? ""} gap="3">
            <Text variant="titles" as="h3">
              {origin === undefined ? "This instance" : new URL(origin).host}
            </Text>
            {error !== undefined && <Text color="subtle">{error}</Text>}
            {error === undefined && items === undefined && (
              <Text color="subtle">Loading…</Text>
            )}
            {items?.length === 0 && (
              <Text color="subtle">
                {origin === undefined
                  ? "Nothing yet. List a project from its settings, under Marketplace."
                  : "Nothing yet."}
              </Text>
            )}
            <Grid
              gap="3"
              css={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${theme.spacing[33]}, 1fr))`,
              }}
            >
              {items?.map((item) => (
                <TemplateCard key={getItemKey(item)} item={item} />
              ))}
            </Grid>
          </Grid>
        ))}
        {(canAdd || sources.length > 0) && (
          <Box css={{ maxWidth: 480 }}>
            <Text variant="titles" as="h3">
              Followed instances
            </Text>
            <SourcesForm
              sources={sources}
              canAdd={canAdd}
              isShared={false}
              onChange={reload}
            />
          </Box>
        )}
      </Grid>
    </Main>
  );
};
