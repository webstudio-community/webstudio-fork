import { z } from "zod";
import type { Client } from "@webstudio-is/postgrest/index.server";
import env from "~/env/env.server";

const publishedSites = z.array(
  z.object({
    domain: z.string(),
    hostnames: z.array(z.string()),
    updatedAt: z.string(),
  })
);

export type PublishedSite = z.infer<typeof publishedSites>[number];

const chunkSize = 50;

/**
 * Sites that no project claims, neither by subdomain nor by custom domain, and
 * that were not published since the given date.
 */
export const findOrphanSites = async (
  sites: PublishedSite[],
  updatedBefore: string,
  client: Client
) => {
  const orphans: PublishedSite[] = [];
  const candidates = sites.filter(
    ({ updatedAt }) => Date.parse(updatedAt) < Date.parse(updatedBefore)
  );
  for (let index = 0; index < candidates.length; index += chunkSize) {
    const chunk = candidates.slice(index, index + chunkSize);
    const [projects, domains] = await Promise.all([
      client
        .from("Project")
        .select("domain")
        .in(
          "domain",
          chunk.map(({ domain }) => domain)
        ),
      client
        .from("Domain")
        .select("domain")
        .in(
          "domain",
          chunk.flatMap(({ hostnames }) => hostnames)
        ),
    ]);
    if (projects.error) {
      throw projects.error;
    }
    if (domains.error) {
      throw domains.error;
    }
    const claimed = new Set(
      [...projects.data, ...domains.data].map(({ domain }) => domain)
    );
    orphans.push(
      ...chunk.filter(
        ({ domain, hostnames }) =>
          claimed.has(domain) === false &&
          hostnames.every((hostname) => claimed.has(hostname) === false)
      )
    );
  }
  return orphans;
};

const callPublisher = async (path: string, method: "GET" | "DELETE") => {
  return await fetch(`${env.SELF_HOSTED_PUBLISHER_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.TRPC_SERVER_API_TOKEN}` },
  });
};

export const cleanupOrphanSites = async ({
  client,
  updatedBefore,
  dryRun,
}: {
  client: Client;
  updatedBefore: string;
  dryRun: boolean;
}): Promise<string[]> => {
  if (!env.SELF_HOSTED_PUBLISHER_URL || !env.TRPC_SERVER_API_TOKEN) {
    return [];
  }
  const response = await callPublisher("/sites", "GET");
  // Older publishers have no such endpoint.
  if (response.status === 404) {
    return [];
  }
  if (response.ok === false) {
    throw new Error(`The publisher returned ${response.status}`);
  }
  const orphans = await findOrphanSites(
    publishedSites.parse(await response.json()),
    updatedBefore,
    client
  );
  const removed: string[] = [];
  for (const { domain } of orphans) {
    if (dryRun === false) {
      const result = await callPublisher(
        `/sites/${encodeURIComponent(domain)}`,
        "DELETE"
      );
      if (result.ok === false) {
        console.error(`Cannot remove the site ${domain}: ${result.status}`);
        continue;
      }
    }
    removed.push(domain);
  }
  return removed;
};
