-- AlterTable
ALTER TABLE "App" ADD COLUMN     "deletion_error" TEXT,
ADD COLUMN     "deletion_finished_at" TIMESTAMPTZ,
ADD COLUMN     "deletion_request_id" TEXT,
ADD COLUMN     "deletion_started_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "ClusterNamespace" ADD COLUMN     "owner" TEXT,
ADD COLUMN     "registry_error" TEXT,
ADD COLUMN     "registry_synced_version" INTEGER NOT NULL DEFAULT -1,
ADD COLUMN     "registry_version" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "RegistryCredential" (
    "id" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "RegistryCredential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RegistryCredential_owner_host_key" ON "RegistryCredential"("owner", "host");

-- Existing namespaces require explicit confirmation before replacing any live
-- namespace credentials. New registrations use the new defaults immediately.
ALTER TABLE "ClusterNamespace" ADD COLUMN "registry_migration_pending" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ClusterNamespace" SET "registry_migration_pending" = true;

-- Preserve inherited access before retiring pattern evaluation.
UPDATE "ClusterNamespace" n SET "accounts" = p."accounts"
FROM "NamespacePattern" p
WHERE n."environment_id" = p."environment_id" AND n."pattern" = p."prefix";

-- Creation audit strings are evidence, not a guaranteed owner. Only plain
-- account names can be safely backfilled; token decorations need manual review.
UPDATE "ClusterNamespace" SET "owner" = "created_by"
WHERE "created_by" ~ '^[a-zA-Z0-9_.@-]+$';

-- Freeze prefix-scoped tokens at their existing registered namespaces. An empty
-- expansion must NOT become an unrestricted token (empty scopes mean all).
UPDATE "UserToken" t SET "namespaces" = COALESCE((
  SELECT array_agg(DISTINCT expanded.value ORDER BY expanded.value)
  FROM unnest(t."namespaces") scope(value)
  CROSS JOIN LATERAL (
    SELECT scope.value WHERE right(scope.value, 1) <> '*'
    UNION ALL
    SELECT n."environment_id" || '/' || n."name"
    FROM "ClusterNamespace" n
    WHERE right(scope.value, 1) = '*'
      AND n."environment_id" = split_part(scope.value, '/', 1)
      AND starts_with(n."name", rtrim(split_part(scope.value, '/', 2), '*'))
      AND length(n."name") > length(rtrim(split_part(scope.value, '/', 2), '*'))
  ) expanded
), ARRAY['__retired__/__none__']::text[])
WHERE EXISTS (SELECT 1 FROM unnest(t."namespaces") scope WHERE right(scope, 1) = '*');

-- Keep old pattern/template records for the migration inventory. No new runtime
-- authorization or write operation uses them after this release.
UPDATE "ClusterNamespace" SET "pattern" = NULL;
