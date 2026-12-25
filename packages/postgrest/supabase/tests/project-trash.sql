BEGIN;
SET LOCAL search_path = pgtap, public;
SELECT no_plan();

INSERT INTO "User" ("id", "email", "username")
VALUES ('trash-user', 'trash-user@example.com', 'trash-user');

INSERT INTO "Workspace" ("id", "name", "userId", "isDeleted")
VALUES
  ('00000000-0000-0000-0000-0000000000d1', 'Live', 'trash-user', false),
  ('00000000-0000-0000-0000-0000000000d2', 'Deleted', 'trash-user', true);

INSERT INTO "Project" ("id", "title", "domain", "userId", "workspaceId")
VALUES
  ('trash-project', 'Trash', 'trash-project-domain', 'trash-user', '00000000-0000-0000-0000-0000000000d1'),
  ('trash-other', 'Other', 'trash-other-domain', 'trash-user', '00000000-0000-0000-0000-0000000000d2');

INSERT INTO "File" ("name", "format", "size", "status", "uploaderProjectId")
VALUES
  ('trash_own.png', 'png', 10, 'UPLOADED', 'trash-project'),
  ('trash_shared.png', 'png', 20, 'UPLOADED', 'trash-project'),
  ('trash_in_other_trash.png', 'png', 30, 'UPLOADED', 'trash-project'),
  ('trash_removed.png', 'png', 40, 'UPLOADED', 'trash-project');

INSERT INTO "AssetFolder" ("id", "projectId", "name", "parentId")
VALUES
  ('folder', 'trash-project', 'Folder', NULL),
  ('subfolder', 'trash-project', 'Subfolder', 'folder');

INSERT INTO "Asset" ("id", "projectId", "name", "folderId")
VALUES
  ('own', 'trash-project', 'trash_own.png', 'subfolder'),
  ('shared', 'trash-project', 'trash_shared.png', NULL),
  ('shared', 'trash-other', 'trash_shared.png', NULL),
  ('other-trash', 'trash-project', 'trash_in_other_trash.png', NULL),
  ('other-trash', 'trash-other', 'trash_in_other_trash.png', NULL),
  ('removed', 'trash-project', 'trash_removed.png', NULL);
UPDATE "Project" SET "previewImageAssetId" = 'own' WHERE "id" = 'trash-project';
DELETE FROM "Asset" WHERE "projectId" = 'trash-other' AND "id" = 'other-trash';
DELETE FROM "Asset" WHERE "projectId" = 'trash-project' AND "id" = 'removed';

INSERT INTO "Build" ("id", "projectId", "pages", "deployment")
VALUES
  ('trash-dev', 'trash-project', '{}', NULL),
  ('trash-live', 'trash-project', '{}', '{"destination":"saas","domains":["trash-project-domain","trash-shared.com"],"projectDomain":"trash-project-domain"}'),
  ('trash-legacy', 'trash-project', '{}', '{"domains":["trash-project-domain"]}'),
  ('trash-static', 'trash-project', '{}', '{"destination":"static","name":"a.zip","assetsDomain":"a","templates":[]}');

INSERT INTO "AuthorizationToken" ("token", "projectId")
VALUES ('trash-token', 'trash-project');

INSERT INTO "Domain" ("id", "domain")
VALUES ('trash-own-domain', 'trash-own.com'), ('trash-shared-domain', 'trash-shared.com');
INSERT INTO "ProjectDomain" ("projectId", "domainId", "cname", "txtRecord")
VALUES
  ('trash-project', 'trash-own-domain', 'c1', 'trash-txt-c1'),
  ('trash-project', 'trash-shared-domain', 'c2', 'trash-txt-c2'),
  ('trash-other', 'trash-shared-domain', 'c3', 'trash-txt-c3');

SELECT is(
  delete_project_forever('trash-project'),
  NULL,
  'refuses to erase a live project'
);
SELECT is(
  restore_deleted_project('trash-project', 'fallback'),
  false,
  'has nothing to restore for a live project'
);

UPDATE "Project" SET "isDeleted" = true, "domain" = 'freed-1' WHERE "id" = 'trash-project';
SELECT results_eq(
  $$ SELECT "domain" FROM "DeletedProject" WHERE "projectId" = 'trash-project' $$,
  $$ VALUES ('trash-project-domain') $$,
  'remembers the subdomain of a deleted project'
);
SELECT is_empty(
  $$ SELECT * FROM claim_deleted_files('infinity', ARRAY['trash_own.png']) $$,
  'keeps the files of a project in the trash'
);

SELECT ok(
  restore_deleted_project('trash-project', 'fallback'),
  'restores a project'
);
SELECT results_eq(
  $$ SELECT "domain", "isDeleted", "workspaceId" FROM "Project" WHERE "id" = 'trash-project' $$,
  $$ VALUES ('trash-project-domain', false, '00000000-0000-0000-0000-0000000000d1'::uuid) $$,
  'restores the subdomain and the workspace'
);
SELECT is_empty(
  $$ SELECT * FROM "DeletedProject" WHERE "projectId" = 'trash-project' $$,
  'takes a restored project out of the trash'
);
SELECT results_eq(
  $$ SELECT "id", "deployment"::jsonb FROM "Build" WHERE "projectId" = 'trash-project' ORDER BY "id" $$,
  $$ VALUES
    ('trash-dev', NULL::jsonb),
    ('trash-legacy', '{"domains":[]}'::jsonb),
    ('trash-live', '{"destination":"saas","domains":[]}'::jsonb),
    ('trash-static', '{"destination":"static","name":"a.zip","assetsDomain":"a","templates":[]}'::jsonb) $$,
  'a restored project is offline and keeps its backups'
);

UPDATE "Project" SET "isDeleted" = true, "domain" = 'freed-2' WHERE "id" = 'trash-other';
UPDATE "Project" SET "domain" = 'trash-other-domain' WHERE "id" = 'trash-project';
SELECT ok(
  restore_deleted_project('trash-other', 'fallback'),
  'restores a project whose subdomain is taken'
);
SELECT results_eq(
  $$ SELECT "domain", "workspaceId" FROM "Project" WHERE "id" = 'trash-other' $$,
  $$ VALUES ('fallback', NULL::uuid) $$,
  'uses the fallback subdomain and leaves a deleted workspace'
);

UPDATE "Project" SET "isDeleted" = true, "domain" = 'freed-3' WHERE "id" = 'trash-project';
SELECT set_eq(
  $$ SELECT unnest(delete_project_forever('trash-project')) $$,
  ARRAY['trash_own.png', 'trash_shared.png', 'trash_in_other_trash.png', 'trash_removed.png'],
  'returns the files the project used'
);
SELECT is_empty(
  $$
    SELECT "id" FROM "Project" WHERE "id" = 'trash-project'
    UNION ALL SELECT "projectId" FROM "DeletedProject" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "id" FROM "Build" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "id" FROM "Asset" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "id" FROM "DeletedAsset" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "id" FROM "AssetFolder" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "token" FROM "AuthorizationToken" WHERE "projectId" = 'trash-project'
    UNION ALL SELECT "domainId" FROM "ProjectDomain" WHERE "projectId" = 'trash-project'
  $$,
  'erases the project and everything that depends on it'
);
SELECT results_eq(
  $$ SELECT "id" FROM "Domain" WHERE "id" LIKE 'trash-%' $$,
  $$ VALUES ('trash-shared-domain') $$,
  'keeps a domain another project uses'
);
SELECT set_eq(
  $$ SELECT name FROM claim_deleted_files('infinity', ARRAY['trash_own.png', 'trash_shared.png', 'trash_in_other_trash.png', 'trash_removed.png']) $$,
  ARRAY['trash_own.png', 'trash_removed.png'],
  'only files nothing else uses can be erased'
);
SELECT is(
  delete_project_forever('trash-project'),
  NULL,
  'does not erase a project twice'
);

SELECT * FROM finish();
ROLLBACK;
