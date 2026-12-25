import { Flex, Text, theme } from "@webstudio-is/design-system";
import { AssetTrash } from "~/shared/asset-trash/asset-trash";
import { Header, Main } from "../shared/layout";

export const Trash = () => (
  <Main>
    <Header variant="main">
      <Text variant="brandSectionTitle" as="h2">
        Deleted assets
      </Text>
    </Header>
    <Flex
      direction="column"
      css={{ paddingInline: theme.spacing[13], maxWidth: 960 }}
    >
      <AssetTrash scope={{ type: "account" }} />
    </Flex>
  </Main>
);
