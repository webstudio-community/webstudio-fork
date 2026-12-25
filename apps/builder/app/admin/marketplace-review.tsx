import { useCallback, useEffect, useState } from "react";
import { Button, Flex, Text } from "@webstudio-is/design-system";
import type { MarketplaceApprovalStatus } from "@webstudio-is/project";
import { SourcesForm } from "~/shared/marketplace/sources-form";
import type { MarketplaceSource } from "~/shared/marketplace/types";
import { getErrorMessage, unwrap } from "~/shared/marketplace/use-marketplace";
import { nativeClient } from "~/shared/trpc/trpc-client";

type PublicListing = {
  projectId: string;
  title: string;
  ownerEmail?: string;
  status: MarketplaceApprovalStatus;
};

const statusLabels: Record<MarketplaceApprovalStatus, string> = {
  UNLISTED: "Not listed",
  PENDING: "Waiting for approval",
  APPROVED: "Open to everyone",
  REJECTED: "Refused",
};

export const MarketplaceReview = () => {
  const [listings, setListings] = useState<PublicListing[]>([]);
  const [isPublic, setIsPublic] = useState<boolean>();
  const [sources, setSources] = useState<MarketplaceSource[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const [review, followed] = await Promise.all([
      nativeClient.marketplace.getPublicListings.query().then(unwrap),
      nativeClient.marketplace.getSources.query().then(unwrap),
    ]);
    setListings(review.listings);
    setIsPublic(review.sharing === "public");
    setSources(followed.sources.filter(({ isShared }) => isShared));
  }, []);

  const run = useCallback(async (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(undefined);
    try {
      await task();
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(load);
  }, [run, load]);

  const review = (projectId: string, isApproved: boolean) =>
    run(async () => {
      unwrap(
        await nativeClient.marketplace.reviewPublicListing.mutate({
          projectId,
          isApproved,
        })
      );
      await load();
    });

  return (
    <Flex direction="column" gap="3">
      {error !== undefined && (
        <Text color="destructive" role="alert">
          {error}
        </Text>
      )}
      <Text variant="labels" as="h3">
        Projects to open to other instances
      </Text>
      {isPublic === false && (
        <Text color="subtle">
          Nothing is shared with other instances. Set MARKETPLACE_SHARING=public
          to allow it.
        </Text>
      )}
      {isPublic && listings.length === 0 && (
        <Text color="subtle">No request yet.</Text>
      )}
      {isPublic &&
        listings.map(({ projectId, title, ownerEmail, status }) => (
          <Flex key={projectId} align="center" gap="2">
            <Flex direction="column" grow css={{ minWidth: 0 }}>
              <Text truncate>{title}</Text>
              <Text truncate color="subtle">
                {[ownerEmail, statusLabels[status]].filter(Boolean).join(" · ")}
              </Text>
            </Flex>
            {status !== "APPROVED" && (
              <Button
                color="ghost"
                disabled={isBusy}
                onClick={() => void review(projectId, true)}
              >
                Approve
              </Button>
            )}
            {status !== "REJECTED" && (
              <Button
                color="ghost"
                disabled={isBusy}
                onClick={() => void review(projectId, false)}
              >
                {status === "APPROVED" ? "Withdraw" : "Refuse"}
              </Button>
            )}
          </Flex>
        ))}
      <Text variant="labels" as="h3">
        Instances followed by everyone
      </Text>
      <SourcesForm sources={sources} canAdd isShared onChange={load} />
    </Flex>
  );
};
