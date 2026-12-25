import { useStore } from "@nanostores/react";
import {
  Grid,
  InputField,
  Label,
  theme,
  Text,
  TextArea,
  Button,
  css,
  Flex,
  CheckboxAndLabel,
  Checkbox,
  InputErrorsTooltip,
  PanelBanner,
  Select,
  Box,
  cssVar,
} from "@webstudio-is/design-system";
import { getImageAttributes, wsImageLoader } from "@webstudio-is/image";
import { useEffect, useState } from "react";
import {
  type MarketplaceProduct,
  marketplaceCategories,
} from "@webstudio-is/project-build";
import { marketplaceProductUpdateInput } from "@webstudio-is/project-build/runtime";
import { ImageControl } from "./image-control";
import {
  $assets,
  $marketplaceProduct,
  $project,
} from "~/shared/sync/data-stores";
import { useIds } from "~/shared/form-utils";
import type { MarketplaceApprovalStatus } from "@webstudio-is/project";
import type {
  MarketplaceSharing,
  MarketplaceVisibility,
} from "~/shared/marketplace/types";
import { getErrorMessage, unwrap } from "~/shared/marketplace/use-marketplace";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { rightPanelWidth, sectionSpacing } from "./utils";
import { executeRuntimeMutation } from "../instance-utils/data";

const thumbnailStyle = css({
  borderRadius: theme.borderRadius[4],
  outlineWidth: 1,
  outlineStyle: "solid",
  outlineColor: cssVar("--border-default"),
  width: theme.spacing[28],
  aspectRatio: "1.91",
  background: cssVar("--background-secondary"),
});

const thumbnailImageStyle = css({
  display: "block",
  width: "100%",
  height: "100%",
  variants: {
    hasAsset: {
      true: {
        objectFit: "cover",
      },
    },
  },
});

const defaultMarketplaceProduct: Partial<MarketplaceProduct> = {
  category: "sectionTemplates",
};

const validate = (data: Partial<MarketplaceProduct>) => {
  const parsedResult = marketplaceProductUpdateInput.safeParse(data);
  if (parsedResult.success === false) {
    return parsedResult.error.flatten().fieldErrors;
  }
};

type Listing = {
  sharing: MarketplaceSharing;
  visibility: MarketplaceVisibility;
  publicStatus?: MarketplaceApprovalStatus;
};

const visibilityLabels: Record<MarketplaceVisibility, string> = {
  unlisted: "Not listed",
  instance: "This instance",
  public: "Everyone",
};

const visibilityDescriptions: Record<MarketplaceVisibility, string> = {
  unlisted: "The project does not appear in any marketplace.",
  instance: "Only people who use this instance can insert its templates.",
  public:
    "Other Webstudio instances can insert its templates too, once the admin has approved it.",
};

const getListingStatus = ({ visibility, publicStatus }: Listing) => {
  if (visibility === "unlisted") {
    return "Not listed";
  }
  if (publicStatus === "APPROVED") {
    return "Listed for everyone";
  }
  if (publicStatus === "PENDING") {
    return "Listed on this instance, waiting for the admin to open it to everyone";
  }
  if (publicStatus === "REJECTED") {
    return "Listed on this instance, the admin refused to open it to everyone";
  }
  return "Listed on this instance";
};

const useListing = (projectId: string | undefined) => {
  const [listing, setListing] = useState<Listing>();
  const [error, setError] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    if (projectId !== undefined) {
      nativeClient.marketplace.getListing
        .query({ projectId })
        .then(unwrap)
        .then((listing) => {
          if (isCurrent) {
            setListing(listing);
          }
        })
        .catch((error) => {
          if (isCurrent) {
            setError(getErrorMessage(error));
          }
        });
    }
    return () => {
      isCurrent = false;
    };
  }, [projectId]);

  const save = async (visibility: MarketplaceVisibility) => {
    if (projectId === undefined) {
      return;
    }
    setIsBusy(true);
    setError(undefined);
    try {
      const listing = unwrap(
        await nativeClient.marketplace.setListing.mutate({
          projectId,
          visibility,
        })
      );
      setListing(listing);
      const project = $project.get();
      if (project?.id === projectId) {
        $project.set({
          ...project,
          marketplaceApprovalStatus:
            listing.visibility === "unlisted" ? "UNLISTED" : "APPROVED",
        });
      }
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
    }
  };

  return { listing, error, isBusy, save };
};

const ListingControls = ({
  projectId,
  isValid,
}: {
  projectId: string;
  isValid: boolean;
}) => {
  const { listing, error, isBusy, save } = useListing(projectId);
  const [selected, setSelected] = useState<MarketplaceVisibility>();
  const [isConfirmed, setIsConfirmed] = useState(false);
  const ids = useIds(["visibility", "isConfirmed"]);

  if (listing === undefined) {
    return (
      <Text css={sectionSpacing} color={error ? "destructive" : "subtle"}>
        {error ?? "Loading…"}
      </Text>
    );
  }

  const value = selected ?? listing.visibility;
  const options: MarketplaceVisibility[] = [
    "unlisted",
    ...(listing.sharing === "off" ? [] : (["instance"] as const)),
    ...(listing.sharing === "public" ? (["public"] as const) : []),
  ];
  const isRetry = value === "public" && listing.publicStatus === "REJECTED";
  const hasChanged = value !== listing.visibility || isRetry;
  const needsConfirmation = value === "public" && hasChanged;

  return (
    <Grid gap={2} css={sectionSpacing}>
      <Label htmlFor={ids.visibility}>Available to</Label>
      <Select
        id={ids.visibility}
        options={options}
        getLabel={(option: MarketplaceVisibility) => visibilityLabels[option]}
        getDescription={(option: MarketplaceVisibility) => (
          <Box css={{ width: rightPanelWidth }}>
            {visibilityDescriptions[option]}
          </Box>
        )}
        value={value}
        onChange={(option: MarketplaceVisibility) => {
          setSelected(option);
          setIsConfirmed(false);
        }}
      />
      {listing.sharing !== "public" && (
        <Text color="subtle">
          {listing.sharing === "off"
            ? "The admin disabled the marketplace of this instance."
            : "The admin does not share this marketplace with other instances."}
        </Text>
      )}
      {needsConfirmation && (
        <CheckboxAndLabel css={{ alignItems: "flex-start" }}>
          <Checkbox
            checked={isConfirmed}
            id={ids.isConfirmed}
            onCheckedChange={(value) => setIsConfirmed(value === true)}
          />
          <Label htmlFor={ids.isConfirmed} css={{ flexShrink: 1 }}>
            I understand that anyone will be able to read the included pages,
            with their files, their code and the addresses of their forms and
            requests.
          </Label>
        </CheckboxAndLabel>
      )}
      {error !== undefined && (
        <Text color="destructive" role="alert">
          {error}
        </Text>
      )}
      <Flex align="center" justify="between" gap={2}>
        <Text>{getListingStatus(listing)}</Text>
        <Button
          color={value === "unlisted" ? "destructive" : "primary"}
          disabled={
            hasChanged === false ||
            (needsConfirmation && isConfirmed === false) ||
            (value !== "unlisted" && isValid === false)
          }
          state={isBusy ? "pending" : undefined}
          onClick={() => {
            void save(value).then(() => {
              setSelected(undefined);
              setIsConfirmed(false);
            });
          }}
        >
          {isRetry ? "Ask again" : "Save"}
        </Button>
      </Flex>
      {listing.visibility !== "unlisted" && (
        <Text color="subtle">
          Choose the pages to offer in the settings of each page, under
          Marketplace.
        </Text>
      )}
    </Grid>
  );
};

export const SectionMarketplace = () => {
  const project = useStore($project);
  const [data, setData] = useState<Partial<MarketplaceProduct>>(() => ({
    ...defaultMarketplaceProduct,
    ...$marketplaceProduct.get(),
  }));
  const ids = useIds([
    "name",
    "category",
    "author",
    "email",
    "website",
    "issues",
    "description",
  ]);
  const assets = useStore($assets);
  const [errors, setErrors] = useState<ReturnType<typeof validate>>();

  if (project === undefined) {
    return;
  }
  const asset = assets.get(data.thumbnailAssetId ?? "");
  const isValid = marketplaceProductUpdateInput.safeParse(data).success;

  const handleSave = <Setting extends keyof MarketplaceProduct>(
    setting: Setting
  ) => {
    return (value: MarketplaceProduct[Setting]) => {
      const nextData = {
        ...defaultMarketplaceProduct,
        ...data,
        [setting]: value,
      };
      const errors = validate(nextData);
      setErrors(errors);
      setData(nextData);

      if (errors) {
        return;
      }
      const result = marketplaceProductUpdateInput.safeParse(nextData);
      if (result.success === false) {
        return;
      }
      executeRuntimeMutation({
        id: "projectSettings.updateMarketplaceProduct",
        input: result.data,
      });
    };
  };

  return (
    <Grid gap={2}>
      <Text variant="titles" css={sectionSpacing}>
        Marketplace
      </Text>
      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.name}>Product name</Label>
        <InputErrorsTooltip errors={errors?.name}>
          <InputField
            id={ids.name}
            value={data.name ?? ""}
            autoFocus
            color={errors?.name && "error"}
            onChange={(event) => {
              handleSave("name")(event.target.value);
            }}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.category}>Category</Label>
        <Select
          options={Array.from(marketplaceCategories.keys())}
          getLabel={(category: MarketplaceProduct["category"]) =>
            marketplaceCategories.get(category)?.label
          }
          getDescription={(category: MarketplaceProduct["category"]) => (
            <Box css={{ width: rightPanelWidth }}>
              {marketplaceCategories.get(category)?.description}
            </Box>
          )}
          onChange={handleSave("category")}
          value={data.category}
          defaultValue={defaultMarketplaceProduct.category}
        />
      </Grid>

      <Grid gap={2} css={sectionSpacing}>
        <Label>Thumbnail</Label>
        <InputErrorsTooltip errors={errors?.thumbnailAssetId}>
          <Grid flow="column" gap={3}>
            <Box className={thumbnailStyle()}>
              <img
                className={thumbnailImageStyle({
                  hasAsset: asset !== undefined,
                })}
                {...getImageAttributes({
                  src: asset ? `${asset.name}` : undefined,
                  loader: wsImageLoader,
                })}
              />
            </Box>

            <Grid gap={2}>
              <Text color="subtle">
                The optimal dimensions in marketplace are 600x315 px or larger
                with a 1.91:1 aspect ratio.
              </Text>
              <ImageControl onAssetIdChange={handleSave("thumbnailAssetId")}>
                <Button color="primary" css={{ justifySelf: "start" }}>
                  Upload
                </Button>
              </ImageControl>
            </Grid>
          </Grid>
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.author}>Author</Label>
        <InputErrorsTooltip errors={errors?.author}>
          <InputField
            id={ids.author}
            value={data.author ?? ""}
            color={errors?.author && "error"}
            onChange={(event) => {
              handleSave("author")(event.target.value);
            }}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.email}>Email</Label>
        <InputErrorsTooltip errors={errors?.email}>
          <InputField
            id={ids.email}
            value={data.email ?? ""}
            color={errors?.email && "error"}
            onChange={(event) => {
              handleSave("email")(event.target.value);
            }}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.website}>Website</Label>
        <InputErrorsTooltip errors={errors?.website}>
          <InputField
            id={ids.website}
            value={data.website ?? ""}
            color={errors?.website && "error"}
            onChange={(event) => {
              handleSave("website")(event.target.value);
            }}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={1} css={sectionSpacing}>
        <Label htmlFor={ids.issues}>Issues tracker</Label>
        <InputErrorsTooltip errors={errors?.issues}>
          <InputField
            id={ids.issues}
            value={data.issues ?? ""}
            color={errors?.issues && "error"}
            onChange={(event) => {
              handleSave("issues")(event.target.value);
            }}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={2} css={sectionSpacing}>
        <Label htmlFor={ids.description}>Description</Label>
        <InputErrorsTooltip errors={errors?.description}>
          <TextArea
            id={ids.description}
            rows={5}
            autoGrow
            maxRows={10}
            value={data.description ?? ""}
            color={errors?.description && "error"}
            onChange={handleSave("description")}
          />
        </InputErrorsTooltip>
      </Grid>

      <Grid gap={2} css={sectionSpacing}>
        <PanelBanner>
          <Text color="destructive">
            {`Don't forget to publish your project after every change to make your
            changes available in the marketplace!`}
          </Text>
        </PanelBanner>
      </Grid>

      <ListingControls
        key={project.id}
        projectId={project.id}
        isValid={isValid}
      />
    </Grid>
  );
};
