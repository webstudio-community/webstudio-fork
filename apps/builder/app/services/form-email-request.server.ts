import {
  readableStreamToAsyncIterable,
  readBoundedBytes,
} from "@webstudio-is/content-engine/byte-stream";
import { createPostgrestContext } from "~/shared/context.server";
import { isFormEmailTokenValid } from "./form-email-access.server";

// Sites stop at 7 MiB of encoded attachments.
const maxRequestBytes = 8 * 1024 * 1024;

const isActiveProject = async (projectId: string) => {
  const project = await createPostgrestContext()
    .client.from("Project")
    .select("id")
    .eq("id", projectId)
    .eq("isDeleted", false)
    .maybeSingle();
  if (project.error) {
    console.error(project.error);
    throw new Response("Failed to load the project", { status: 500 });
  }
  return project.data !== null;
};

export const readFormEmailRequest = async (request: Request) => {
  if (request.method !== "POST") {
    throw new Response("Method not allowed", { status: 405 });
  }
  const projectId = request.headers.get("x-webstudio-project-id") ?? "";
  const token = (request.headers.get("authorization") ?? "").replace(
    /^Bearer /,
    ""
  );
  if (
    isFormEmailTokenValid(projectId, token) === false ||
    (await isActiveProject(projectId)) === false
  ) {
    throw new Response("Unauthorized", { status: 401 });
  }
  const tooLarge = new Response("Request is too large", { status: 413 });
  if (Number(request.headers.get("content-length")) > maxRequestBytes) {
    throw tooLarge;
  }
  if (request.body === null) {
    throw new Response("Invalid JSON", { status: 400 });
  }
  const body = await readBoundedBytes(
    readableStreamToAsyncIterable(request.body),
    maxRequestBytes,
    new Error("Request is too large")
  ).catch(() => {
    throw tooLarge;
  });
  try {
    const payload: unknown = JSON.parse(new TextDecoder().decode(body));
    return { projectId, payload };
  } catch {
    throw new Response("Invalid JSON", { status: 400 });
  }
};
