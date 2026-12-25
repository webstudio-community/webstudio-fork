import { z } from "zod";
import * as projectApi from "@webstudio-is/project/index.server";
import {
  createProductionBuild,
  loadDevBuildByProjectId,
  unpublishBuild,
} from "@webstudio-is/project-build/server";
import { parseDeployment } from "@webstudio-is/project-build/persistence";
import {
  createId,
  getPublishTarget,
  publishedDeploymentDestination,
  templates as templateSchema,
  type Deployment,
  type PublishedDeployment,
  type PublishTarget,
} from "@webstudio-is/sdk";
import {
  authorizeProject,
  AuthorizationError,
  getProjectPlanFeatures,
  type AppContext,
} from "@webstudio-is/trpc-interface/index.server";
import type { Database } from "@webstudio-is/postgrest/index.server";
import {
  getDefaultRenderMode,
  type PrePublishAuditError,
  type RenderMode,
} from "@webstudio-is/project-build/runtime";
import { db } from "./db";
import { validateDomain } from "./db/validate";

type LoadedProject = Awaited<ReturnType<typeof projectApi.loadById>>;
type ProjectDomain = LoadedProject["domainsVirtual"][number];
type DomainStatusCheckAttemptUpdate =
  Database["public"]["Tables"]["Domain"]["Update"] & {
    lastStatusCheckAttemptAt: string | null;
  };
export const getVisiblePublishFindings = (
  findings: PrePublishAuditError["findings"],
  allowPublishLogs: boolean | undefined
) =>
  allowPublishLogs === true
    ? findings
    : findings.map(({ message, location, ...finding }) => ({
        ...finding,
        message: message.slice(0, 160),
        location: {},
      }));

const publishResponseDiagnosticHeaders = [
  "content-type",
  "x-vercel-id",
  "x-request-id",
  "cf-ray",
] as const;

const getPublishResponseEnvelopeShape = (value: unknown) => {
  if (typeof value !== "object" || value === null) {
    return "other";
  }
  if ("result" in value) {
    return "result";
  }
  if ("error" in value) {
    return "error";
  }
  return "other";
};

/** Capture only safe metadata from the remote publish response. */
export const getDeploymentPublishErrorDiagnostics = (error: unknown) => {
  if (typeof error !== "object" || error === null || !("meta" in error)) {
    return;
  }
  const meta = error.meta;
  if (typeof meta !== "object" || meta === null) {
    return;
  }

  const response = "response" in meta ? meta.response : undefined;
  const responseJSON = "responseJSON" in meta ? meta.responseJSON : undefined;
  if (!(response instanceof Response) && responseJSON === undefined) {
    return;
  }
  const headers: Record<string, string> = {};
  if (response instanceof Response) {
    for (const name of publishResponseDiagnosticHeaders) {
      const value = response.headers.get(name);
      if (value !== null) {
        headers[name] = value.slice(0, 128);
      }
    }
  }

  return {
    ...(response instanceof Response ? { status: response.status } : {}),
    headers,
    responseJson: {
      present: responseJSON !== undefined,
      ...(Array.isArray(responseJSON)
        ? { batchSize: responseJSON.length }
        : {}),
      envelopes: Array.isArray(responseJSON)
        ? responseJSON.slice(0, 20).map(getPublishResponseEnvelopeShape)
        : responseJSON === undefined
          ? []
          : [getPublishResponseEnvelopeShape(responseJSON)],
    },
  };
};

const assertMutation = (result: { success: boolean; error?: string }) => {
  if (result.success === false) {
    throw new Error(result.error ?? "Domain operation failed");
  }
};

const serializeProjectDomain = (domain: ProjectDomain) => ({
  id: domain.domainId,
  domain: domain.domain,
  status: domain.status,
  verified: domain.verified,
  txtRecord: domain.domainTxtRecord ?? undefined,
  expectedTxtRecord: domain.expectedTxtRecord,
  cname: domain.cname,
  error: domain.error ?? undefined,
  createdAt: domain.createdAt,
  updatedAt: domain.updatedAt,
});

const getProjectDomainOrThrow = (
  project: LoadedProject,
  predicate: (domain: ProjectDomain) => boolean
) => {
  const domain = project.domainsVirtual.find(predicate);
  if (domain === undefined) {
    throw new Error("Domain not found");
  }
  return domain;
};

export const getDefaultPublishDomains = (
  project: LoadedProject,
  target: PublishTarget
) => {
  if (target === "staging") {
    return [project.domain];
  }
  return [
    project.domain,
    ...project.domainsVirtual
      .filter((domain) => domain.status === "ACTIVE" && domain.verified)
      .map((domain) => domain.domain),
  ];
};

export const getPublishTargetForDomains = (
  project: LoadedProject,
  domains: string[]
): PublishTarget =>
  domains.some((domain) => domain !== project.domain)
    ? "production"
    : "staging";

export const getVerifiedPublishDomains = (
  project: LoadedProject,
  domains: string[]
) => {
  const currentProjectDomains = project.domainsVirtual;
  const verifiedDomains: string[] = [];

  if (domains.includes(project.domain)) {
    verifiedDomains.push(project.domain);
  }

  verifiedDomains.push(
    ...domains.filter((domain) =>
      currentProjectDomains.some(
        (projectDomain) =>
          projectDomain.domain === domain &&
          projectDomain.status === "ACTIVE" &&
          projectDomain.verified
      )
    )
  );

  return verifiedDomains;
};

export const listProjectPublishes = async (
  projectId: string,
  context: AppContext
) => {
  const result = await context.postgrest.client
    .from("Build")
    .select("id, version, createdAt, deployment")
    .eq("projectId", projectId)
    .not("deployment", "is", null)
    .order("createdAt", { ascending: false });

  if (result.error) {
    throw result.error;
  }

  return {
    publishes: result.data.flatMap((build) => {
      const deployment = parseDeployment(build.deployment);
      if (deployment === undefined || deployment.destination === "static") {
        return [];
      }
      return [
        {
          id: build.id,
          jobId: build.id,
          version: build.version,
          target: getPublishTarget(deployment),
          domains: deployment.domains,
          ...getRecordedPublishMode(build.deployment, deployment),
          createdAt: build.createdAt,
        },
      ];
    }),
  };
};

export const getProjectPublishJob = async (
  input: { projectId: string; jobId: string; logHandle?: string },
  context: AppContext
) => {
  const result = await context.postgrest.client
    .from("Build")
    .select("id, version, createdAt, updatedAt, deployment, publishStatus")
    .eq("projectId", input.projectId)
    .eq("id", input.jobId)
    .maybeSingle();

  if (result.error) {
    throw result.error;
  }
  const publishJob = result.data;
  if (publishJob === null) {
    return undefined;
  }

  const deployment = parseDeployment(publishJob.deployment);
  const hostedDeployment =
    deployment === undefined || deployment.destination === "static"
      ? undefined
      : deployment;
  const target =
    hostedDeployment === undefined
      ? undefined
      : getPublishTarget(hostedDeployment);
  const hostedDomain =
    hostedDeployment?.assetsDomain ?? hostedDeployment?.projectDomain;
  const stagingDomain =
    target === "staging" &&
    hostedDomain !== undefined &&
    hostedDeployment?.domains.includes(hostedDomain)
      ? hostedDomain
      : undefined;
  let status: "removed" | "success" | "failed" | "pending" =
    deployment === undefined
      ? "removed"
      : publishJob.publishStatus === "PUBLISHED"
        ? "success"
        : publishJob.publishStatus === "FAILED"
          ? "failed"
          : "pending";
  let completedAt =
    status === "success" || status === "failed"
      ? publishJob.updatedAt
      : undefined;
  let code: string | undefined;
  if (input.logHandle !== undefined && status !== "removed") {
    try {
      const result =
        await context.deployment.deploymentTrpc.getPublishLog.query({
          buildId: publishJob.id,
          logHandle: input.logHandle,
          includeLog: false,
        });
      if (result.availability === "pending") {
        status = "pending";
        completedAt = undefined;
      }
      if (result.availability === "available") {
        status = result.outcome === "succeeded" ? "success" : "failed";
        completedAt = result.completedAt;
        code = result.outcome === "failed" ? result.code : undefined;
      }
    } catch {
      // The durable Build status remains available when GitHub status is not.
    }
  }
  return {
    id: publishJob.id,
    version: publishJob.version,
    status,
    ...(code === undefined ? {} : { code }),
    target,
    domains: hostedDeployment?.domains ?? [],
    ...(stagingDomain === undefined
      ? {}
      : {
          stagingUrl: `https://${
            stagingDomain.includes(".")
              ? stagingDomain
              : `${stagingDomain}.${context.deployment.env.PUBLISHER_HOST}`
          }`,
        }),
    createdAt: publishJob.createdAt,
    completedAt,
  };
};

export const getProjectPublishLog = async (
  input: {
    projectId: string;
    buildId: string;
    logHandle: string;
    cursor?: number;
  },
  context: AppContext
) => {
  const allowed = await authorizeProject.hasProjectPermit(
    { projectId: input.projectId, permit: "view" },
    context
  );
  if (allowed === false) {
    throw new AuthorizationError("You don't have access to this project");
  }
  const build = await context.postgrest.client
    .from("Build")
    .select("id")
    .eq("projectId", input.projectId)
    .eq("id", input.buildId)
    .maybeSingle();
  if (build.error) {
    throw build.error;
  }
  if (build.data === null) {
    return { availability: "unavailable" as const };
  }
  const { allowPublishLogs } = await getProjectPlanFeatures(
    input.projectId,
    context
  );
  if (allowPublishLogs !== true) {
    return { availability: "unavailable" as const };
  }
  return await context.deployment.deploymentTrpc.getPublishLog.query({
    buildId: input.buildId,
    logHandle: input.logHandle,
    cursor: input.cursor,
    includeLog: true,
  });
};

type PublishHost = NonNullable<PublishedDeployment["host"]>;
type PublishMode = { renderMode: RenderMode; host: PublishHost };
type PublishModeSource = "explicit" | "previous" | "default";

export class AmbiguousPublishModeError extends Error {
  constructor(field: keyof PublishMode, values: string[]) {
    super(
      `The custom domains of this project were last published with different ${field} values (${values.join(
        ", "
      )}). Pass ${field} explicitly.`
    );
    this.name = "AmbiguousPublishModeError";
  }
}

// Records without any mode were published by the publisher default.
const getRecordedPublishMode = (
  serialized: string | null,
  deployment: PublishedDeployment
): PublishMode => {
  const legacyBuildMode =
    serialized === null ? undefined : JSON.parse(serialized).buildMode;
  return {
    renderMode:
      deployment.renderMode ?? (legacyBuildMode === "ssr" ? "ssr" : "ssg"),
    host:
      deployment.host ??
      (legacyBuildMode === "cloudflare" ? "cloudflare" : "local"),
  };
};

const loadPreviousPublishModes = async (
  project: LoadedProject,
  domains: string[],
  context: AppContext
): Promise<PublishMode[]> => {
  const result = await context.postgrest.client
    .from("Build")
    .select("deployment")
    .eq("projectId", project.id)
    .eq("publishStatus", "PUBLISHED")
    .not("deployment", "is", null)
    .order("createdAt", { ascending: false });
  if (result.error) {
    throw result.error;
  }
  const modeByDomain = new Map<string, PublishMode>();
  for (const build of result.data) {
    const deployment = parseDeployment(build.deployment);
    if (deployment === undefined || deployment.destination === "static") {
      continue;
    }
    const mode = getRecordedPublishMode(build.deployment, deployment);
    for (const domain of deployment.domains) {
      if (modeByDomain.has(domain) === false) {
        modeByDomain.set(domain, mode);
      }
    }
  }

  // The live site decides; the staging domain only counts without one.
  const requested = domains.filter((domain) => domain !== project.domain);
  const live =
    requested.length > 0
      ? requested
      : getDefaultPublishDomains(project, "production").filter(
          (domain) => domain !== project.domain
        );
  const liveModes = live.flatMap((domain) => modeByDomain.get(domain) ?? []);
  if (liveModes.length > 0) {
    return liveModes;
  }
  const stagingMode = modeByDomain.get(project.domain);
  return stagingMode === undefined ? [] : [stagingMode];
};

const getSharedValue = <Field extends keyof PublishMode>(
  modes: PublishMode[],
  field: Field
): PublishMode[Field] | undefined => {
  const values = Array.from(new Set(modes.map((mode) => mode[field])));
  if (values.length > 1) {
    throw new AmbiguousPublishModeError(field, values);
  }
  return values[0];
};

const resolvePublishMode = async (
  {
    project,
    domains,
    renderMode,
    host,
  }: {
    project: LoadedProject;
    domains: string[];
    renderMode?: RenderMode;
    host?: PublishHost;
  },
  context: AppContext
): Promise<PublishMode & { source: PublishModeSource }> => {
  if (renderMode !== undefined && host !== undefined) {
    return { renderMode, host, source: "explicit" };
  }
  const previous = await loadPreviousPublishModes(project, domains, context);
  if (previous.length > 0) {
    return {
      renderMode: renderMode ?? getSharedValue(previous, "renderMode")!,
      host: host ?? getSharedValue(previous, "host")!,
      source: "previous",
    };
  }
  if (renderMode === undefined) {
    const build = await loadDevBuildByProjectId(context, project.id);
    renderMode = getDefaultRenderMode({
      pages: build.pages,
      instances: new Map(build.instances.map((item) => [item.id, item])),
      props: new Map(build.props.map((item) => [item.id, item])),
      dataSources: new Map(build.dataSources.map((item) => [item.id, item])),
      resources: new Map(build.resources.map((item) => [item.id, item])),
    });
  }
  return { renderMode, host: host ?? "local", source: "default" };
};

const createPublishedDeployment = ({
  project,
  domains,
  target,
  renderMode,
  host,
}: {
  project: LoadedProject;
  domains: string[];
  target: PublishTarget;
  renderMode?: "ssg" | "ssr";
  host?: "local" | "cloudflare" | "coolify" | "ssh";
}): Deployment => ({
  destination: publishedDeploymentDestination,
  target,
  domains,
  assetsDomain: project.domain,
  excludeWstdDomainFromSearch: project.domainsVirtual.some(
    (domain) => domain.status === "ACTIVE" && domain.verified
  ),
  renderMode,
  host,
});

export const publishProject = async (
  {
    project,
    domains,
    target,
    coolifyWebhookUrl,
    coolifyWebhookToken,
    ...requestedMode
  }: {
    project: LoadedProject;
    domains: string[];
    target: PublishTarget;
    /** Self-hosting publish mode. Omitted fields reuse the previous publish. */
    renderMode?: "ssg" | "ssr";
    host?: "local" | "cloudflare" | "coolify" | "ssh";
    /** Forwarded, not stored. */
    coolifyWebhookUrl?: string;
    coolifyWebhookToken?: string;
  },
  context: AppContext
) => {
  const { renderMode, host, source } = await resolvePublishMode(
    { project, domains, ...requestedMode },
    context
  );
  console.info(
    `Publishing ${project.domain} as ${renderMode}:${host} (${source})`
  );
  const build = await createProductionBuild(
    {
      projectId: project.id,
      deployment: createPublishedDeployment({
        project,
        domains,
        target,
        renderMode,
        host,
      }),
    },
    context
  );
  const findings = build.auditFindings;
  const { deploymentTrpc, env } = context.deployment;

  if (env.BUILDER_ORIGIN === undefined) {
    throw new Error("Missing env.BUILDER_ORIGIN");
  }

  let result: Awaited<ReturnType<typeof deploymentTrpc.publish.mutate>>;
  try {
    result = await deploymentTrpc.publish.mutate({
      builderOrigin: env.BUILDER_ORIGIN,
      githubSha: env.GITHUB_SHA,
      buildId: build.id,
      branchName: env.GITHUB_REF_NAME,
      destination: publishedDeploymentDestination,
      renderMode,
      host,
      coolifyWebhookUrl,
      coolifyWebhookToken,
      formEmail:
        renderMode === "ssr"
          ? context.deployment.getFormEmailAccess?.(project.id)
          : undefined,
      logProjectName: `${project.title} - ${project.id}`,
    });
  } catch (error) {
    const diagnostics = getDeploymentPublishErrorDiagnostics(error);
    if (diagnostics !== undefined) {
      console.error("Deployment publish request failed", diagnostics);
    }
    throw error;
  }

  const deploymentNotImplemented =
    result.success === false && result.error === "NOT_IMPLEMENTED";
  if (result.success === false && deploymentNotImplemented === false) {
    throw new Error(String(result.error ?? "Publish failed"));
  }

  return {
    build,
    project,
    logHandle: result.success ? result.logHandle : undefined,
    findings,
    renderMode,
    host,
    modeSource: source,
    deploymentNotImplemented,
  };
};

export const publishStaticProject = async (
  {
    projectId,
    templates,
    project: loadedProject,
    name = `${projectId}-${createId("nano")}.zip`,
  }: {
    projectId: string;
    templates: z.infer<typeof templateSchema>[];
    project?: LoadedProject;
    name?: string;
  },
  context: AppContext
) => {
  const project =
    loadedProject ?? (await projectApi.loadById(projectId, context));
  const build = await createProductionBuild(
    {
      projectId,
      deployment: {
        destination: "static",
        name,
        assetsDomain: project.domain,
        templates,
      },
    },
    context
  );

  const findings = build.auditFindings;
  const { deploymentTrpc, env } = context.deployment;

  if (env.BUILDER_ORIGIN === undefined) {
    throw new Error("Missing env.BUILDER_ORIGIN");
  }

  const result = await deploymentTrpc.publish.mutate({
    builderOrigin: env.BUILDER_ORIGIN,
    githubSha: env.GITHUB_SHA,
    buildId: build.id,
    branchName: env.GITHUB_REF_NAME,
    destination: "static",
    logProjectName: `${project.title} - ${project.id}`,
  });

  return result.success
    ? {
        success: true as const,
        name,
        build,
        project,
        logHandle: result.logHandle,
        findings,
      }
    : result;
};

export const unpublishProjectDomains = async (
  {
    projectId,
    domains,
  }: {
    projectId: string;
    domains: string[];
  },
  context: AppContext
) => {
  const { deploymentTrpc, env } = context.deployment;

  for (const domain of domains) {
    const dbDomain = domain.replace(`.${env.PUBLISHER_HOST}`, "");
    const result = await deploymentTrpc.unpublish.mutate({ domain });
    await unpublishBuild({ projectId, domain: dbDomain }, context);
    if (result.success === false && result.error !== "NOT_IMPLEMENTED") {
      throw new Error(`Failed to unpublish ${domain}: ${result.error}`);
    }
  }
};

export const listProjectDomains = async (
  projectId: string,
  context: AppContext
) => {
  const project = await projectApi.loadById(projectId, context);
  return project.domainsVirtual.map(serializeProjectDomain);
};

export const createProjectDomain = async (
  input: { projectId: string; domain: string },
  context: AppContext
) => {
  assertMutation(await createProjectDomainResult(input, context));
  const project = await projectApi.loadById(input.projectId, context);
  const validation = validateDomain(input.domain);
  const domain =
    validation.success === true
      ? validation.domain
      : input.domain.toLowerCase();
  return serializeProjectDomain(
    getProjectDomainOrThrow(project, (item) => item.domain === domain)
  );
};

export const createProjectDomainResult = async (
  input: { projectId: string; domain: string },
  context: AppContext
) => {
  return await db.create(input, context);
};

export const updateProjectDomain = async (
  input: {
    projectId: string;
    domainId: string;
    updates: { domain?: string };
  },
  context: AppContext
) => {
  const project = await projectApi.loadById(input.projectId, context);
  getProjectDomainOrThrow(
    project,
    (domain) => domain.domainId === input.domainId
  );

  if (input.updates.domain !== undefined) {
    const validation = validateDomain(input.updates.domain);
    if (validation.success === false) {
      throw new Error(validation.error);
    }
    const result = await context.postgrest.client
      .from("Domain")
      .update({
        domain: validation.domain,
        status: "INITIALIZING",
        error: null,
        txtRecord: null,
        updatedAt: new Date().toISOString(),
        lastStatusCheckAttemptAt: null,
      } as DomainStatusCheckAttemptUpdate)
      .eq("id", input.domainId);
    if (result.error) {
      throw result.error;
    }
  }

  const updatedProject = await projectApi.loadById(input.projectId, context);
  return serializeProjectDomain(
    getProjectDomainOrThrow(
      updatedProject,
      (domain) => domain.domainId === input.domainId
    )
  );
};

export const deleteProjectDomain = async (
  input: { projectId: string; domainId: string },
  context: AppContext
) => {
  assertMutation(await deleteProjectDomainResult(input, context));
  return { status: "deleted" as const };
};

export const deleteProjectDomainResult = async (
  input: { projectId: string; domainId: string },
  context: AppContext
) => {
  return await db.remove(input, context);
};

export const verifyProjectDomain = async (
  input: { projectId: string; domainId: string },
  context: AppContext
) => {
  assertMutation(await verifyProjectDomainResult(input, context));
  const project = await projectApi.loadById(input.projectId, context);
  return serializeProjectDomain(
    getProjectDomainOrThrow(
      project,
      (domain) => domain.domainId === input.domainId
    )
  );
};

export const verifyProjectDomainResult = async (
  input: { projectId: string; domainId: string },
  context: AppContext
) => {
  return await db.verify(input, context);
};
