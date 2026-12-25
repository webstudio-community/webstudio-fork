import { createHmac, timingSafeEqual } from "node:crypto";
import env from "~/env/env.server";

const createToken = (projectId: string, secret: string) =>
  createHmac("sha256", secret).update(`form-email:${projectId}`).digest("hex");

/** What a published site needs to send the emails of its forms. */
export const getFormEmailAccess = (projectId: string) => {
  const secret = env.TRPC_SERVER_API_TOKEN;
  if (!secret || env.DEPLOYMENT_URL === undefined) {
    return;
  }
  return {
    url: new URL("/rest/form-email", env.DEPLOYMENT_URL).href,
    token: createToken(projectId, secret),
  };
};

export const isFormEmailTokenValid = (projectId: string, token: string) => {
  const secret = env.TRPC_SERVER_API_TOKEN;
  if (!secret) {
    return false;
  }
  const expected = Buffer.from(createToken(projectId, secret));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
