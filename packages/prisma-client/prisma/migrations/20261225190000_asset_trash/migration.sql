ALTER TABLE "File" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);

-- The real deletion date is unknown: give these files a full retention period.
UPDATE "File" SET "deletedAt" = CURRENT_TIMESTAMP WHERE "isDeleted";

-- Triggers cover every writer of "isDeleted" and "Asset" without changing them.
CREATE FUNCTION set_file_deleted_at() RETURNS trigger AS $$
BEGIN
  IF NEW."isDeleted" = false THEN
    NEW."deletedAt" := NULL;
  ELSIF NEW."deletedAt" IS NULL THEN
    NEW."deletedAt" := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "File_set_deleted_at"
BEFORE INSERT OR UPDATE OF "isDeleted" ON "File"
FOR EACH ROW EXECUTE FUNCTION set_file_deleted_at();

CREATE TABLE "DeletedAsset" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filename" TEXT,
    "description" TEXT,
    "folderId" TEXT,
    "deletedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedAsset_pkey" PRIMARY KEY ("id", "projectId")
);

CREATE INDEX "DeletedAsset_projectId_idx" ON "DeletedAsset"("projectId");
CREATE INDEX "DeletedAsset_name_idx" ON "DeletedAsset"("name");

ALTER TABLE "DeletedAsset" ADD CONSTRAINT "DeletedAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeletedAsset" ADD CONSTRAINT "DeletedAsset_name_fkey" FOREIGN KEY ("name") REFERENCES "File"("name") ON DELETE CASCADE ON UPDATE CASCADE;

-- Asset ids and display names of files deleted before this migration are lost.
INSERT INTO "DeletedAsset" ("id", "projectId", "name", "description")
SELECT gen_random_uuid()::text, "uploaderProjectId", "name", "description"
FROM "File"
WHERE "isDeleted" AND "status" = 'UPLOADED' AND "uploaderProjectId" IS NOT NULL;

CREATE FUNCTION move_asset_to_trash() RETURNS trigger AS $$
BEGIN
  INSERT INTO "DeletedAsset" (
    "id", "projectId", "name", "filename", "description", "folderId"
  )
  SELECT
    OLD."id", OLD."projectId", OLD."name",
    OLD."filename", OLD."description", OLD."folderId"
  WHERE
    -- Skip the cleanup of failed uploads.
    EXISTS (
      SELECT 1 FROM "File"
      WHERE "name" = OLD."name" AND "status" = 'UPLOADED'
    )
    AND EXISTS (SELECT 1 FROM "Project" WHERE "id" = OLD."projectId")
  ON CONFLICT ("id", "projectId") DO UPDATE SET
    "name" = EXCLUDED."name",
    "filename" = EXCLUDED."filename",
    "description" = EXCLUDED."description",
    "folderId" = EXCLUDED."folderId",
    "deletedAt" = EXCLUDED."deletedAt";
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Asset_move_to_trash"
AFTER DELETE ON "Asset"
FOR EACH ROW EXECUTE FUNCTION move_asset_to_trash();

CREATE FUNCTION remove_asset_from_trash() RETURNS trigger AS $$
BEGIN
  DELETE FROM "DeletedAsset"
  WHERE "id" = NEW."id" AND "projectId" = NEW."projectId";
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Asset_remove_from_trash"
AFTER INSERT ON "Asset"
FOR EACH ROW EXECUTE FUNCTION remove_asset_from_trash();

CREATE FUNCTION restore_deleted_asset(
  project_id text,
  asset_id text
) RETURNS boolean AS $$
DECLARE
  entry "DeletedAsset"%ROWTYPE;
BEGIN
  DELETE FROM "DeletedAsset"
  WHERE "id" = asset_id AND "projectId" = project_id
  RETURNING * INTO entry;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE "File"
  SET "isDeleted" = false
  WHERE "name" = entry."name" AND "status" = 'UPLOADED';
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO "Asset" (
    "id", "projectId", "name", "filename", "description", "folderId"
  )
  VALUES (
    entry."id", entry."projectId", entry."name",
    entry."filename", entry."description",
    -- The folder may have been deleted since.
    (
      SELECT "id" FROM "AssetFolder"
      WHERE "id" = entry."folderId" AND "projectId" = entry."projectId"
    )
  );
  RETURN true;
END;
$$ LANGUAGE plpgsql;

-- Returns the deleted files whose object can be erased. Claimed files leave the
-- UPLOADED status so that no upload, undo or restore can reuse them meanwhile;
-- they stay deleted, so an interrupted cleanup claims them again.
CREATE FUNCTION claim_deleted_files(
  deleted_before timestamptz DEFAULT 'infinity',
  file_names text[] DEFAULT NULL,
  dry_run boolean DEFAULT false
) RETURNS TABLE (name text, size int) AS $$
#variable_conflict use_column
DECLARE
  candidates text[];
BEGIN
  SELECT array_agg(f."name") INTO candidates
  FROM (
    SELECT "name" FROM "File"
    WHERE
      "isDeleted"
      AND "deletedAt" < deleted_before
      AND (file_names IS NULL OR "name" = ANY (file_names))
    -- Waits for concurrent inserts of assets using these files.
    FOR UPDATE
  ) f;

  SELECT array_agg(f."name") INTO candidates
  FROM "File" f
  WHERE
    f."name" = ANY (candidates)
    AND NOT EXISTS (SELECT 1 FROM "Asset" a WHERE a."name" = f."name")
    AND NOT EXISTS (
      SELECT 1 FROM "DeletedAsset" d
      WHERE
        d."name" = f."name"
        AND (file_names IS NOT NULL OR d."deletedAt" >= deleted_before)
    );

  IF dry_run = false THEN
    UPDATE "File" f
    SET "status" = 'UPLOADING', "contentHash" = NULL
    WHERE f."name" = ANY (candidates);
  END IF;

  RETURN QUERY
  SELECT f."name", f."size" FROM "File" f WHERE f."name" = ANY (candidates);
END;
$$ LANGUAGE plpgsql;

-- A running PostgREST does not see new tables until its schema cache reloads.
NOTIFY pgrst, 'reload schema';
