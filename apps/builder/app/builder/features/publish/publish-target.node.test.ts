import { expect, test } from "vitest";
import type { Project } from "@webstudio-is/project";
import { getRecordedPublishMode } from "./publish-target";

const build = (renderMode: string | null, publishStatus = "PUBLISHED") => ({
  renderMode,
  host: renderMode === null ? null : "local",
  publishStatus,
});

const createProject = (
  staging: ReturnType<typeof build> | null,
  live: ReturnType<typeof build> | null
) =>
  ({
    latestBuildVirtual: staging,
    domainsVirtual: [
      { status: "ACTIVE", verified: true, latestBuildVirtual: live },
    ],
  }) as unknown as Project;

test("prefers the mode of the live site over staging", () => {
  expect(
    getRecordedPublishMode(createProject(build("ssg"), build("ssr")))
  ).toEqual({ renderMode: "ssr", host: "local" });
});

test("falls back to staging when the live site has no successful record", () => {
  for (const live of [null, build(null), build("ssr", "FAILED")]) {
    expect(getRecordedPublishMode(createProject(build("ssg"), live))).toEqual({
      renderMode: "ssg",
      host: "local",
    });
  }
});

test("returns nothing for a site that was never published", () => {
  const unknown = { renderMode: undefined, host: undefined };
  expect(getRecordedPublishMode(createProject(null, null))).toEqual(unknown);
  expect(getRecordedPublishMode(undefined)).toEqual(unknown);
});
