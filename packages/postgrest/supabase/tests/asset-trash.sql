BEGIN;
SET LOCAL search_path = pgtap, public;
SELECT no_plan();

INSERT INTO "User" ("id", "email", "username")
VALUES ('trash-user', 'trash-user@example.com', 'trash-user');

INSERT INTO "Project" ("id", "title", "domain", "userId")
VALUES
  ('trash-project', 'Trash', 'trash-project-domain', 'trash-user'),
  ('trash-clone', 'Clone', 'trash-clone-domain', 'trash-user');

INSERT INTO "File" ("name", "format", "size", "status", "uploaderProjectId", "contentHash")
VALUES
  ('trash_photo.png', 'png', 10, 'UPLOADED', 'trash-project', 'trash-hash'),
  ('trash_shared.png', 'png', 20, 'UPLOADED', 'trash-project', NULL),
  ('trash_uploading.png', 'png', 0, 'UPLOADING', 'trash-project', NULL),
  ('trash_revision.md', 'md', 5, 'UPLOADED', 'trash-project', NULL);

INSERT INTO "Asset" ("id", "projectId", "name", "filename", "folderId")
VALUES
  ('photo', 'trash-project', 'trash_photo.png', 'Photo', NULL),
  ('shared', 'trash-project', 'trash_shared.png', 'Shared', NULL),
  ('shared', 'trash-clone', 'trash_shared.png', 'Shared', NULL),
  ('uploading', 'trash-project', 'trash_uploading.png', 'Uploading', NULL);

DELETE FROM "Asset" WHERE "projectId" = 'trash-project';
UPDATE "File" SET "isDeleted" = true
WHERE "name" IN ('trash_photo.png', 'trash_revision.md');

SELECT results_eq(
  $$ SELECT "id", "filename" FROM "DeletedAsset" WHERE "projectId" = 'trash-project' ORDER BY "id" $$,
  $$ VALUES ('photo', 'Photo'), ('shared', 'Shared') $$,
  'moves deleted assets to the trash, except failed uploads'
);

SELECT isnt(
  (SELECT "deletedAt" FROM "File" WHERE "name" = 'trash_photo.png'),
  NULL,
  'dates the deletion of a file'
);

SELECT ok(
  restore_deleted_asset('trash-project', 'photo'),
  'restores an asset'
);
SELECT is(
  (SELECT "filename" FROM "Asset" WHERE "projectId" = 'trash-project' AND "id" = 'photo'),
  'Photo',
  'restores the asset id and its display name'
);
SELECT is(
  (SELECT "deletedAt" FROM "File" WHERE "name" = 'trash_photo.png'),
  NULL,
  'clears the deletion date of a restored file'
);
SELECT is(
  restore_deleted_asset('trash-project', 'photo'),
  false,
  'does not restore an asset twice'
);

DELETE FROM "Asset" WHERE "projectId" = 'trash-project' AND "id" = 'photo';
UPDATE "File" SET "isDeleted" = true WHERE "name" = 'trash_photo.png';

SELECT is_empty(
  $$ SELECT * FROM claim_deleted_files(now() - interval '30 days') WHERE name LIKE 'trash_%' $$,
  'keeps recently deleted files'
);

UPDATE "File" SET "deletedAt" = now() - interval '31 days'
WHERE "name" IN ('trash_photo.png', 'trash_revision.md');

SELECT is_empty(
  $$ SELECT * FROM claim_deleted_files(now() - interval '30 days') WHERE name = 'trash_photo.png' $$,
  'keeps an old file while a recent trash entry uses it'
);

UPDATE "DeletedAsset" SET "deletedAt" = now() - interval '31 days'
WHERE "projectId" = 'trash-project';
UPDATE "File" SET "status" = 'UPLOADED' WHERE "name" = 'trash_revision.md';

SELECT results_eq(
  $$ SELECT name FROM claim_deleted_files(now() - interval '30 days', NULL, true) WHERE name LIKE 'trash_%' ORDER BY name $$,
  $$ VALUES ('trash_photo.png'), ('trash_revision.md') $$,
  'lists expired files, including old revisions'
);
SELECT is(
  (SELECT "status"::text FROM "File" WHERE "name" = 'trash_photo.png'),
  'UPLOADED',
  'a dry run changes nothing'
);

SELECT is_empty(
  $$ SELECT * FROM claim_deleted_files('infinity', ARRAY['trash_photo.png', 'trash_shared.png']) $$,
  'an explicit deletion keeps files used by an asset or a trash entry'
);

DELETE FROM "DeletedAsset" WHERE "projectId" = 'trash-project';
SELECT results_eq(
  $$ SELECT name FROM claim_deleted_files('infinity', ARRAY['trash_photo.png', 'trash_shared.png']) $$,
  $$ VALUES ('trash_photo.png') $$,
  'claims only the unreferenced file'
);
SELECT results_eq(
  $$ SELECT "status"::text, "contentHash" FROM "File" WHERE "name" = 'trash_photo.png' $$,
  $$ VALUES ('UPLOADING', NULL::varchar) $$,
  'a claimed file cannot be reused'
);
SELECT results_eq(
  $$ SELECT name FROM claim_deleted_files('infinity', ARRAY['trash_photo.png']) $$,
  $$ VALUES ('trash_photo.png') $$,
  'claims a file again after an interrupted cleanup'
);

SELECT * FROM finish();
ROLLBACK;
