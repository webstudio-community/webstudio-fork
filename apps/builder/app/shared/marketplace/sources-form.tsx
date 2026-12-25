import { useState, type FormEvent } from "react";
import { Button, Flex, InputField, Text } from "@webstudio-is/design-system";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { getErrorMessage, unwrap } from "./use-marketplace";
import type { MarketplaceSource } from "./types";

export const SourcesForm = ({
  sources,
  canAdd,
  isShared,
  onChange,
}: {
  sources: MarketplaceSource[];
  canAdd: boolean;
  /** Edits the list followed by everyone instead of the list of the user. */
  isShared: boolean;
  onChange: () => Promise<void>;
}) => {
  const [address, setAddress] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(undefined);
    try {
      await task();
      await onChange();
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      unwrap(
        await nativeClient.marketplace.addSource.mutate({ address, isShared })
      );
      setAddress("");
    });
  };

  return (
    <Flex direction="column" gap="2">
      {sources.map((source) => (
        <Flex key={source.id} align="center" justify="between" gap="2">
          <Text truncate title={source.origin}>
            {new URL(source.origin).host}
          </Text>
          {source.isShared === isShared ? (
            <Button
              color="ghost"
              disabled={isBusy}
              aria-label={`Stop following ${source.origin}`}
              onClick={() =>
                void run(async () => {
                  unwrap(
                    await nativeClient.marketplace.removeSource.mutate({
                      id: source.id,
                      isShared,
                    })
                  );
                })
              }
            >
              Remove
            </Button>
          ) : (
            <Text color="subtle">Followed by everyone</Text>
          )}
        </Flex>
      ))}
      {canAdd && (
        <>
          <form onSubmit={add}>
            <Flex gap="1">
              <InputField
                css={{ flexGrow: 1 }}
                aria-label="Address of a Webstudio instance"
                placeholder="webstudio.example.com"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
              <Button type="submit" disabled={isBusy || address.trim() === ""}>
                Follow
              </Button>
            </Flex>
          </form>
          <Text color="subtle">
            Templates can contain code that runs in the builder and on your
            sites. Only follow instances you trust.
          </Text>
        </>
      )}
      {error !== undefined && (
        <Text color="destructive" role="alert">
          {error}
        </Text>
      )}
    </Flex>
  );
};
