-- A table rather than columns: "latestBuildVirtual"("DashboardProject") casts a
-- ROW() to "Project", which breaks when "Project" gains a column.
CREATE TABLE "DeletedProject" (
    "projectId" TEXT NOT NULL,
    -- Subdomain freed by the deletion, unknown for older deletions
    "domain" TEXT,
    "deletedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedProject_pkey" PRIMARY KEY ("projectId")
);

ALTER TABLE "DeletedProject" ADD CONSTRAINT "DeletedProject_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The real deletion date is unknown: give these projects a full retention period.
INSERT INTO "DeletedProject" ("projectId")
SELECT "id" FROM "Project" WHERE "isDeleted";

CREATE FUNCTION track_deleted_project() RETURNS trigger AS $$
BEGIN
  IF NEW."isDeleted" THEN
    INSERT INTO "DeletedProject" ("projectId", "domain")
    VALUES (NEW."id", OLD."domain")
    ON CONFLICT ("projectId") DO NOTHING;
  ELSE
    DELETE FROM "DeletedProject" WHERE "projectId" = NEW."id";
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Project_track_deleted"
AFTER UPDATE OF "isDeleted" ON "Project"
FOR EACH ROW
WHEN (OLD."isDeleted" IS DISTINCT FROM NEW."isDeleted")
EXECUTE FUNCTION track_deleted_project();

CREATE FUNCTION restore_deleted_project(
  project_id text,
  fallback_domain text
) RETURNS boolean AS $$
DECLARE
  previous_domain text;
BEGIN
  SELECT d."domain" INTO previous_domain
  FROM "DeletedProject" d
  JOIN "Project" p ON p."id" = d."projectId"
  WHERE d."projectId" = project_id AND p."isDeleted"
  FOR UPDATE OF p;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF previous_domain IS NULL
    OR EXISTS (SELECT 1 FROM "Project" WHERE "domain" = previous_domain)
  THEN
    previous_domain := fallback_domain;
  END IF;

  -- The deletion took the sites offline. The builds stay as backups.
  UPDATE "Build"
  SET "deployment" = jsonb_set(
    "deployment"::jsonb - 'projectDomain', '{domains}', '[]'
  )::text
  WHERE
    "projectId" = project_id
    AND "deployment" IS NOT NULL
    AND coalesce("deployment"::jsonb ->> 'destination', 'saas') = 'saas';

  UPDATE "Project" p
  SET
    "isDeleted" = false,
    "domain" = previous_domain,
    -- Without a workspace, the project shows up in the owner's default one.
    "workspaceId" = (
      SELECT w."id" FROM "Workspace" w
      WHERE w."id" = p."workspaceId" AND w."isDeleted" = false
    )
  WHERE p."id" = project_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql;

-- Returns the files the project used, or NULL when it is not in the trash. The
-- caller erases the ones nothing else uses with claim_deleted_files.
CREATE FUNCTION delete_project_forever(project_id text) RETURNS text[] AS $$
DECLARE
  file_names text[];
  domain_ids text[];
BEGIN
  PERFORM 1
  FROM "Project" p
  JOIN "DeletedProject" d ON d."projectId" = p."id"
  WHERE p."id" = project_id AND p."isDeleted"
  FOR UPDATE OF p;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT array_agg(f."name") INTO file_names
  FROM (
    SELECT "name" FROM "Asset" WHERE "projectId" = project_id
    UNION
    SELECT "name" FROM "DeletedAsset" WHERE "projectId" = project_id
    UNION
    SELECT "name" FROM "File" WHERE "uploaderProjectId" = project_id
  ) f;

  SELECT array_agg("domainId") INTO domain_ids
  FROM "ProjectDomain" WHERE "projectId" = project_id;
  DELETE FROM "ProjectDomain" WHERE "projectId" = project_id;
  DELETE FROM "Domain" d
  WHERE
    d."id" = ANY (domain_ids)
    AND NOT EXISTS (SELECT 1 FROM "ProjectDomain" WHERE "domainId" = d."id");

  UPDATE "Project" SET "previewImageAssetId" = NULL WHERE "id" = project_id;
  DELETE FROM "Asset" WHERE "projectId" = project_id;
  DELETE FROM "AuthorizationToken" WHERE "projectId" = project_id;
  DELETE FROM "Build" WHERE "projectId" = project_id;
  DELETE FROM "Project" WHERE "id" = project_id;

  UPDATE "File" f
  SET "isDeleted" = true
  WHERE
    f."name" = ANY (file_names)
    AND f."isDeleted" = false
    AND NOT EXISTS (SELECT 1 FROM "Asset" a WHERE a."name" = f."name");

  RETURN coalesce(file_names, '{}');
END;
$$ LANGUAGE plpgsql;

-- A running PostgREST does not see new tables until its schema cache reloads.
NOTIFY pgrst, 'reload schema';
