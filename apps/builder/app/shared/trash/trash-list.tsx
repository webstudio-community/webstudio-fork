import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Box,
  Button,
  cssVar,
  Flex,
  Text,
  theme,
} from "@webstudio-is/design-system";

const retentionDays = 30;

const getRemainingDays = (deletedAt: string) =>
  Math.max(
    0,
    Math.ceil(
      retentionDays -
        (Date.now() - Date.parse(deletedAt)) / (24 * 60 * 60 * 1000)
    )
  );

/** Asks for a second click, since the deletion cannot be undone. */
const ConfirmButton = ({
  children,
  disabled,
  onConfirm,
}: {
  children: string;
  disabled: boolean;
  onConfirm: () => void;
}) => {
  const [isConfirming, setIsConfirming] = useState(false);
  return (
    <Button
      color={isConfirming ? "destructive" : "ghost"}
      disabled={disabled}
      onBlur={() => setIsConfirming(false)}
      onClick={() => {
        setIsConfirming(isConfirming === false);
        if (isConfirming) {
          onConfirm();
        }
      }}
    >
      {isConfirming ? "Confirm" : children}
    </Button>
  );
};

type Result<Data> =
  | { success: true; data: Data }
  | { success: false; error: string };

export const unwrap = <Data,>(result: Result<Data>): Data => {
  if (result.success === false) {
    throw new Error(result.error);
  }
  return result.data;
};

export type TrashItem = {
  key: string;
  label: string;
  title?: string;
  details: string[];
  deletedAt: string;
  icon?: ReactNode;
};

/** The callbacks must be stable: the list reloads when "load" changes. */
export const TrashList = <Item extends TrashItem>({
  description,
  canDelete = true,
  refreshKey,
  load,
  onRestore,
  onDelete,
  onEmpty,
}: {
  description: string;
  canDelete?: boolean;
  refreshKey?: number;
  load: () => Promise<{ items: Item[]; total: number }>;
  onRestore: (item: Item) => Promise<void>;
  onDelete: (item: Item) => Promise<void>;
  /** Erases a part of the trash and returns how many items remain. */
  onEmpty: () => Promise<number>;
}) => {
  const [items, setItems] = useState<Item[]>();
  const [total, setTotal] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    const result = await load();
    setItems(result.items);
    setTotal(result.total);
  }, [load]);

  const run = useCallback(async (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(undefined);
    try {
      await task();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unknown error");
    } finally {
      setIsBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(reload);
  }, [run, reload, refreshKey]);

  const runAndReload = (task: () => Promise<void>) =>
    void run(async () => {
      await task();
      await reload();
    });

  const empty = async () => {
    let remaining = Number.POSITIVE_INFINITY;
    while (remaining > 0) {
      const next = await onEmpty();
      // Items deleted meanwhile must not keep the loop running.
      if (next >= remaining) {
        break;
      }
      remaining = next;
    }
  };

  return (
    <Flex direction="column" gap="3">
      <Flex justify="between" align="center" gap="3">
        <Text color="subtle">{description}</Text>
        {canDelete && total > 0 && (
          <ConfirmButton
            disabled={isBusy}
            onConfirm={() => runAndReload(empty)}
          >
            Empty trash
          </ConfirmButton>
        )}
      </Flex>
      {error !== undefined && (
        <Text color="destructive" role="alert">
          {error}
        </Text>
      )}
      {items === undefined && error === undefined && <Text>Loading…</Text>}
      {items?.length === 0 && <Text>The trash is empty.</Text>}
      {items !== undefined && items.length < total && (
        <Text color="subtle">
          {`Showing the ${items.length} most recent of ${total}.`}
        </Text>
      )}
      <Box as="ul" css={{ margin: 0, padding: 0, listStyle: "none" }}>
        {items?.map((item) => (
          <Flex
            as="li"
            key={item.key}
            align="center"
            gap="2"
            css={{
              paddingBlock: theme.spacing[3],
              borderBottom: `1px solid ${cssVar("--border-default")}`,
            }}
          >
            {item.icon}
            <Flex direction="column" grow css={{ minWidth: 0 }}>
              <Text truncate title={item.title}>
                {item.label}
              </Text>
              <Text truncate color="subtle">
                {[
                  ...item.details,
                  `${getRemainingDays(item.deletedAt)} days left`,
                ].join(" · ")}
              </Text>
            </Flex>
            <Button
              color="ghost"
              disabled={isBusy}
              onClick={() => runAndReload(() => onRestore(item))}
            >
              Restore
            </Button>
            {canDelete && (
              <ConfirmButton
                disabled={isBusy}
                onConfirm={() => runAndReload(() => onDelete(item))}
              >
                Delete forever
              </ConfirmButton>
            )}
          </Flex>
        ))}
      </Box>
    </Flex>
  );
};
