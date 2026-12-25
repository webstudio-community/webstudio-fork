import { expect, test } from "vitest";
import { getSiteDnsRecord } from "./site-dns-record";

const getRecord = (
  host: Parameters<typeof getSiteDnsRecord>[0]["host"],
  isApex: boolean
) =>
  getSiteDnsRecord({
    host,
    isApex,
    projectDomain: "my-site",
    instanceCname: "abc.customers.example.com",
  });

test("points to the instance for a local site", () => {
  expect(getRecord("local", false)).toEqual({
    type: "CNAME",
    value: "abc.customers.example.com",
  });
  expect(getRecord("local", true).type).toBe("A");
});

test.each([true, false])(
  "points to the actual host of a remote site (apex: %s)",
  (isApex) => {
    expect(getRecord("cloudflare", isApex)).toEqual({
      type: "CNAME",
      value: "my-site.pages.dev",
    });
    expect(getRecord("coolify", isApex)).toEqual({
      type: "A",
      value: "your Coolify server IP",
    });
    expect(getRecord("ssh", isApex)).toEqual({
      type: "A",
      value: "your remote server IP",
    });
  }
);
