import type { Project } from "@webstudio-is/project";

// Mirrors the publisher service and the `deployment` schema in @webstudio-is/sdk.

export type RenderMode = "ssg" | "ssr";
export type PublishHost = "local" | "cloudflare" | "coolify" | "ssh";

export type PublisherCapabilities = {
  cloudflare: boolean;
  coolify: boolean;
  ssh: boolean;
  // Empty from publishers that predate it: callers fall back to `cloudflare`.
  targets: string[];
};

export const publishHosts = ["local", "cloudflare", "coolify", "ssh"] as const;

export const publishHostLabels: Record<PublishHost, string> = {
  local: "This Webstudio instance",
  cloudflare: "Cloudflare Pages",
  coolify: "Coolify (remote)",
  ssh: "Remote server (SSH)",
};

export const publishHostDescriptions: Record<PublishHost, string> = {
  local: "Served by this self-hosted instance",
  cloudflare: "Deploy to the Cloudflare edge",
  coolify: "Deploy as a Coolify application",
  ssh: "Copy static files to a remote server over SSH",
};

export const parseRenderMode = (
  value: string | null | undefined
): RenderMode | undefined =>
  value === "ssg" || value === "ssr" ? value : undefined;

export const parsePublishHost = (
  value: string | null | undefined
): PublishHost | undefined => publishHosts.find((host) => host === value);

/** Mode of the live site; the staging domain only counts without one. */
export const getRecordedPublishMode = (
  project: Pick<Project, "latestBuildVirtual" | "domainsVirtual"> | undefined
): { renderMode?: RenderMode; host?: PublishHost } => {
  const builds = [
    ...(project?.domainsVirtual ?? [])
      .filter((domain) => domain.status === "ACTIVE" && domain.verified)
      .map((domain) => domain.latestBuildVirtual),
    project?.latestBuildVirtual,
  ];
  const build = builds.find(
    (build) =>
      build?.publishStatus === "PUBLISHED" &&
      parseRenderMode(build.renderMode) !== undefined
  );
  return {
    renderMode: parseRenderMode(build?.renderMode),
    host: parsePublishHost(build?.host),
  };
};

// Falls back to the pre-`targets` contract: local always, cloudflare for SSG.
export const isPublishTargetAvailable = (
  capabilities: PublisherCapabilities | undefined,
  renderMode: RenderMode,
  host: PublishHost
) => {
  if (capabilities?.targets != null && capabilities.targets.length > 0) {
    return capabilities.targets.includes(`${renderMode}:${host}`);
  }
  if (host === "local") {
    return true;
  }
  if (host === "cloudflare") {
    return renderMode === "ssg" && capabilities?.cloudflare === true;
  }
  return false;
};

export const publishHostUnavailableReason = (
  capabilities: PublisherCapabilities | undefined,
  renderMode: RenderMode,
  host: PublishHost
): string | undefined => {
  if (isPublishTargetAvailable(capabilities, renderMode, host)) {
    return undefined;
  }
  if (host === "coolify" || host === "ssh") {
    return "Coming soon";
  }
  if (host === "cloudflare") {
    return renderMode === "ssr"
      ? "Cloudflare Pages only hosts static (SSG) sites"
      : "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID on the publisher to enable";
  }
  return "Not available on this publisher";
};
