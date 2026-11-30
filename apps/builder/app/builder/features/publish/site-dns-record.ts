import type { PublishHost } from "./publish-target";

// Mirrors toCfProjectName in apps/publisher/server.mjs.
const toCfProjectName = (domain: string) =>
  domain
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 58);

/** The DNS record that sends visitors to the server hosting the site. */
export const getSiteDnsRecord = ({
  isApex,
  host,
  projectDomain,
  instanceCname,
}: {
  isApex: boolean;
  host: PublishHost;
  projectDomain: string;
  instanceCname: string;
}): { type: "A" | "CNAME"; value: string } => {
  if (host === "cloudflare") {
    return {
      type: "CNAME",
      value: `${toCfProjectName(projectDomain)}.pages.dev`,
    };
  }
  if (host === "coolify") {
    return { type: "A", value: "your Coolify server IP" };
  }
  if (host === "ssh") {
    return { type: "A", value: "your remote server IP" };
  }
  return isApex
    ? { type: "A", value: "your server IP" }
    : { type: "CNAME", value: instanceCname };
};
