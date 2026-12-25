import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  createTestServer,
  db,
  json,
  testContext,
} from "@webstudio-is/postgrest/testing";

const env = vi.hoisted(() => ({
  TRPC_SERVER_API_TOKEN: "service-token" as string | undefined,
  DEPLOYMENT_URL: "https://builder.example.com" as string | undefined,
}));
const config = vi.hoisted(() => ({
  smtpConfig: { from: "Webstudio <noreply@example.com>" } as
    | undefined
    | { from: string },
}));
const sendMail = vi.hoisted(() => vi.fn());

vi.mock("~/env/env.server", () => ({ default: env }));
vi.mock("./accounts-config.server", () => config);
vi.mock("./smtp.server", () => ({ sendMail }));
vi.mock("~/shared/context.server", () => ({
  createPostgrestContext: () => testContext.postgrest,
}));

import { action } from "~/routes/rest.form-email";
import { getFormEmailAccess } from "./form-email-access.server";

const server = createTestServer();

const email = {
  to: [{ address: "owner@example.com" }],
  subject: "New form submission",
  text: "name: Ada",
};

const submit = async (
  projectId: string,
  {
    body = JSON.stringify(email),
    token = getFormEmailAccess(projectId)?.token ?? "",
  }: { body?: string; token?: string } = {}
): Promise<Response> => {
  try {
    return await action({
      request: new Request("https://builder.example.com/rest/form-email", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "x-webstudio-project-id": projectId,
        },
        body,
      }),
      params: {},
      context: {},
    });
  } catch (error) {
    if (error instanceof Response) {
      return error;
    }
    throw error;
  }
};

beforeEach(() => {
  env.TRPC_SERVER_API_TOKEN = "service-token";
  env.DEPLOYMENT_URL = "https://builder.example.com";
  config.smtpConfig = { from: "Webstudio <noreply@example.com>" };
  sendMail.mockReset().mockResolvedValue({ messageId: "<sent@example.com>" });
  server.use(db.get("Project", () => json([{ id: "project" }])));
});

describe("access", () => {
  test("gives each project its own token, never the service token", () => {
    const access = getFormEmailAccess("project");
    expect(access?.url).toBe("https://builder.example.com/rest/form-email");
    expect(access?.token).not.toContain("service-token");
    expect(access?.token).not.toBe(getFormEmailAccess("other")?.token);
  });

  test("is unavailable without a public URL or a service token", () => {
    env.DEPLOYMENT_URL = undefined;
    expect(getFormEmailAccess("project")).toBeUndefined();
    env.DEPLOYMENT_URL = "https://builder.example.com";
    env.TRPC_SERVER_API_TOKEN = undefined;
    expect(getFormEmailAccess("project")).toBeUndefined();
  });

  test("refuses the token of another project", async () => {
    const token = getFormEmailAccess("other")?.token;
    expect((await submit("project", { token })).status).toBe(401);
    expect((await submit("project", { token: "" })).status).toBe(401);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test("refuses every token when the instance has no service token", async () => {
    const token = getFormEmailAccess("project")?.token;
    env.TRPC_SERVER_API_TOKEN = "";
    expect((await submit("project", { token })).status).toBe(401);
  });

  test("refuses deleted projects", async () => {
    server.use(db.get("Project", () => json([])));
    expect((await submit("project")).status).toBe(401);
  });
});

describe("delivery", () => {
  test("sends from the instance address with the reply address of the site", async () => {
    const response = await submit("project", {
      body: JSON.stringify({
        ...email,
        fromName: "Ada's site",
        replyTo: { address: "hello@site.example" },
        headers: { "X-Message-ID": "id", Bcc: "victim@example.com" },
        attachments: [
          {
            filename: "note.txt",
            contentType: "text/plain",
            contentBase64: Buffer.from("hello").toString("base64"),
          },
        ],
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      status: 200,
      statusText: "OK",
      data: { id: "<sent@example.com>" },
    });
    expect(sendMail).toHaveBeenCalledExactlyOnceWith({
      from: { name: "Ada's site", address: "noreply@example.com" },
      to: [{ address: "owner@example.com", name: "" }],
      replyTo: { address: "hello@site.example", name: "" },
      subject: "New form submission",
      text: "name: Ada",
      headers: { "X-Message-ID": "id" },
      attachments: [
        {
          filename: "note.txt",
          contentType: "text/plain",
          content: Buffer.from("hello"),
        },
      ],
    });
  });

  test.each([
    { ...email, to: [] },
    { ...email, to: Array(6).fill({ address: "owner@example.com" }) },
    { ...email, subject: "Hi\r\nBcc: victim@example.com" },
  ])("refuses invalid emails", async (body) => {
    const response = await submit("project", { body: JSON.stringify(body) });
    expect(response.status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
  });

  test("refuses malformed and oversized requests", async () => {
    expect((await submit("project", { body: "{" })).status).toBe(400);
    const body = "a".repeat(8 * 1024 * 1024 + 1);
    expect((await submit("project", { body })).status).toBe(413);
  });

  test("explains missing SMTP settings", async () => {
    config.smtpConfig = undefined;
    const response = await submit("project");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      data: { error: { code: "EMAIL_NOT_CONFIGURED" } },
    });
  });

  test("hides mail server errors from visitors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    sendMail.mockRejectedValue(new Error("535 smtp.internal bad password"));
    const response = await submit("project");
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("smtp.internal");
  });

  test("allows 100 emails per hour for each project", async () => {
    for (let index = 0; index < 100; index += 1) {
      expect((await submit("busy")).status).toBe(200);
    }
    expect((await submit("busy")).status).toBe(429);
    expect((await submit("quiet")).status).toBe(200);
  });
});
