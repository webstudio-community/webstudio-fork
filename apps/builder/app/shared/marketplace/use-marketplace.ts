import { useCallback, useEffect, useRef, useState } from "react";
import { parseBuilderUrl } from "@webstudio-is/protocol";
import { nativeClient } from "~/shared/trpc/trpc-client";
import { loadRemoteItems, loadRemoteTemplate } from "./exchange";
import type { MarketplaceOverviewItem, MarketplaceSource } from "./types";

export type MarketplaceGroup = {
  /** Undefined for this instance. */
  origin?: string;
  /** Undefined while loading. */
  items?: MarketplaceOverviewItem[];
  error?: string;
};

export const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Unknown error";

export const unwrap = <Data>(
  result: { success: true; data: Data } | { success: false; error: string }
) => {
  if (result.success === false) {
    throw new Error(result.error);
  }
  return result.data;
};

const loadGroup = async (origin?: string): Promise<MarketplaceGroup> => {
  try {
    const items =
      origin === undefined
        ? unwrap(await nativeClient.marketplace.getItems.query())
        : await loadRemoteItems(origin);
    return { origin, items };
  } catch (error) {
    return { origin, error: getErrorMessage(error) };
  }
};

export const loadTemplatePages = async ({
  projectId,
  sourceOrigin,
}: MarketplaceOverviewItem) =>
  sourceOrigin === undefined
    ? unwrap(await nativeClient.marketplace.getTemplate.query({ projectId }))
    : await loadRemoteTemplate(sourceOrigin, projectId);

export const useMarketplace = () => {
  const [groups, setGroups] = useState<MarketplaceGroup[]>([{}]);
  const [sources, setSources] = useState<MarketplaceSource[]>([]);
  const [canAdd, setCanAdd] = useState(false);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    // Groups appear one by one: an instance that is down delays no other.
    const show = async (origin?: string) => {
      const group = await loadGroup(origin);
      if (id === loadId.current) {
        setGroups((groups) =>
          groups.map((item) => (item.origin === origin ? group : item))
        );
      }
    };
    void show();
    const result = await nativeClient.marketplace.getSources
      .query()
      .then(unwrap)
      .catch(() => ({ sources: [], canAdd: false }));
    if (id !== loadId.current) {
      return;
    }
    const ownOrigin = parseBuilderUrl(location.origin).sourceOrigin;
    const origins = result.sources
      .map(({ origin }) => origin)
      .filter((origin) => origin !== ownOrigin);
    setSources(result.sources);
    setCanAdd(result.canAdd);
    setGroups((groups) => [
      groups[0],
      ...origins.map(
        (origin) =>
          groups.find((group) => group.origin === origin) ?? { origin }
      ),
    ]);
    for (const origin of origins) {
      void show(origin);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadId.current += 1;
    };
  }, [load]);

  return { groups, sources, canAdd, reload: load };
};
