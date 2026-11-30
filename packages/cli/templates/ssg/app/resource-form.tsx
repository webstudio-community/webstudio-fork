import {
  createContext,
  forwardRef,
  useContext,
  type ComponentProps,
  type ElementRef,
} from "react";
import type { System } from "@webstudio-is/sdk";
import { createManagedSubmissionFormData } from "@webstudio-is/sdk/form/browser";
import {
  getManagedFormResponse,
  getManagedFormValues,
  getSystemSearch,
  loadManagedFormResources,
  shouldRetryManagedFormDestination,
  validateManagedFormBodyFormats,
  validateManagedFormBot,
  type ManagedFormResourceGraph,
} from "@webstudio-is/sdk/runtime";
import { ResourceForm as ServerResourceForm } from "@webstudio-is/sdk-components-react/components";

type FormRequests = {
  system: System;
  getGraph: (
    formId: string,
    values: { system: System; formData: unknown; browserInfo: unknown }
  ) => ManagedFormResourceGraph | undefined;
};

export const FormRequestsContext = createContext<FormRequests | undefined>(
  undefined
);

type Props = ComponentProps<typeof ServerResourceForm>;
type SubmittedValues = Parameters<NonNullable<Props["onManagedSubmit"]>>[0];

// Browser counterpart of handleManagedFormSubmission.
export const submitFromBrowser = async (
  { system, getGraph }: FormRequests,
  formId: string,
  values: SubmittedValues,
  signal: AbortSignal
) => {
  const url = new URL(window.location.href);
  const formData = createManagedSubmissionFormData({
    values,
    managedFormId: formId,
  });
  validateManagedFormBot(formData);
  const graph = getGraph(formId, {
    // The prerendered page knows neither the query nor the final hostname.
    system: {
      ...system,
      ...getSystemSearch(url.searchParams),
      origin: url.origin,
      pathname: url.pathname,
    },
    formData: getManagedFormValues(formData),
    browserInfo: {
      userAgent: navigator.userAgent,
      language: navigator.language,
      ...(document.referrer === "" ? {} : { referrer: document.referrer }),
      pageUrl: url.href,
    },
  });
  if (graph === undefined || graph.rootIds.length === 0) {
    throw new Error("Form Resource graph not found");
  }
  const results = await loadManagedFormResources(
    fetch,
    validateManagedFormBodyFormats(graph, formData),
    url,
    {
      signal,
      timeoutMs: 10_000,
      shouldRetryFailedRoot: shouldRetryManagedFormDestination,
    }
  );
  return getManagedFormResponse(graph, results);
};

// Lives in the generated site: upstream's form posts to a server endpoint the
// static output lacks.
export const ResourceForm = forwardRef<ElementRef<"form">, Props>(
  (props, ref) => {
    const requests = useContext(FormRequestsContext);
    const formId = props["data-ws-managed-form-id"];
    return (
      <ServerResourceForm
        {...props}
        ref={ref}
        onManagedSubmit={
          requests === undefined || formId === undefined
            ? undefined
            : (values, signal) =>
                submitFromBrowser(requests, formId, values, signal)
        }
      />
    );
  }
);

ResourceForm.displayName = "ResourceForm";
