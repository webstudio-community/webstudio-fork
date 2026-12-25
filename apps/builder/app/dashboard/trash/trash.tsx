import { useRevalidator } from "@remix-run/react";
import { Flex, Text, theme } from "@webstudio-is/design-system";
import { AssetTrash } from "~/shared/trash/asset-trash";
import { ProjectTrash } from "~/shared/trash/project-trash";
import { Header, Main } from "../shared/layout";

export const Trash = () => {
  const revalidator = useRevalidator();
  return (
    <Main>
      <Header variant="main">
        <Text variant="brandSectionTitle" as="h2">
          Trash
        </Text>
      </Header>
      <Flex
        direction="column"
        gap="3"
        css={{ paddingInline: theme.spacing[13], maxWidth: 960 }}
      >
        <Text variant="titles" as="h3">
          Projects
        </Text>
        <ProjectTrash
          scope="account"
          onRestore={() => revalidator.revalidate()}
        />
        <Text
          variant="titles"
          as="h3"
          css={{ paddingBlockStart: theme.spacing[9] }}
        >
          Assets
        </Text>
        <AssetTrash scope={{ type: "account" }} />
      </Flex>
    </Main>
  );
};
