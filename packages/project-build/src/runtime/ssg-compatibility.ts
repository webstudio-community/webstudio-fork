import {
  getFormActions,
  getTransitiveResourceIds,
  isFormSubmission,
  type DataSources,
  type Props,
  type Resource,
  type Resources,
} from "@webstudio-is/sdk";

export type SsgIssue = {
  severity: "error" | "warning";
  message: string;
};

export type SsgCompatibilityContext = {
  instance: { component: string; id: string };
  props: Props;
  dataSources: DataSources;
  resources: Resources;
};

const credentialName =
  /auth|cookie|credential|password|secret|token|api[-_]?key|access[-_]?key|^x?[-_]?key$/i;

const hasCredentials = (resource: Resource) =>
  [...resource.headers, ...(resource.searchParams ?? [])].some(({ name }) =>
    credentialName.test(name)
  );

const getActionProp = ({ instance, props }: SsgCompatibilityContext) =>
  Array.from(props.values()).findLast(
    (prop) => prop.instanceId === instance.id && prop.name === "action"
  );

// The browser sends the requests itself, dependencies included.
const getRequestIssues = (
  resourceIds: string[],
  { instance, dataSources, resources }: SsgCompatibilityContext
): SsgIssue[] => {
  const reachableIds = new Set(
    resourceIds.flatMap((resourceId) => [
      resourceId,
      ...getTransitiveResourceIds({ resourceId, resources, dataSources }),
    ])
  );
  const requests = Array.from(reachableIds).flatMap(
    (id) => resources.get(id) ?? []
  );
  const unsupported = requests.find(
    ({ control }) => control === "email" || control === "system"
  );
  if (unsupported !== undefined) {
    return [
      {
        severity: "error",
        message:
          unsupported.control === "email"
            ? `${instance.component} is not compatible with SSG mode. Static sites cannot send the email "${unsupported.name}". Remove this action or switch to SSR mode.`
            : `${instance.component} is not compatible with SSG mode. The resource "${unsupported.name}" needs a server when the form is submitted. Remove it or switch to SSR mode.`,
      },
    ];
  }
  const exposed = requests.filter(hasCredentials);
  if (exposed.length > 0) {
    return [
      {
        severity: "warning",
        message: `${instance.component} exposes credentials in SSG mode. Visitors can read the headers and parameters of ${exposed.map(({ name }) => `"${name}"`).join(", ")}. Remove the credentials or switch to SSR mode.`,
      },
    ];
  }
  return [];
};

const checks: Record<string, (context: SsgCompatibilityContext) => SsgIssue[]> =
  {
    WebhookForm: (context) => {
      const action = getActionProp(context);
      if (action?.type === "resource" && context.resources.has(action.value)) {
        return getRequestIssues([action.value], context);
      }
      // A saved URL becomes a resource when the site is generated.
      if (action?.type === "string" && action.value !== "") {
        return [];
      }
      return [
        {
          severity: "error",
          message:
            "WebhookForm is not compatible with SSG mode. Without an action it sends an email, which static sites cannot do. Configure a resource action or switch to SSR mode.",
        },
      ];
    },
    ResourceForm: (context) => {
      const action = getActionProp(context);
      if (action?.type !== "json" || !isFormSubmission(action.value)) {
        return [];
      }
      const resourceIds = getFormActions(action.value).flatMap((id) => {
        const dataSource = context.dataSources.get(id);
        return dataSource?.type === "resource" ? dataSource.resourceId : [];
      });
      return getRequestIssues(resourceIds, context);
    },
  };

// Unlisted components are compatible.
export const getSsgIssues = (context: SsgCompatibilityContext): SsgIssue[] =>
  checks[context.instance.component]?.(context) ?? [];
