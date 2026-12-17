-- Retire only the old inventory. Shared Secret metadata and the current
-- per-account RegistryCredential table must survive this upgrade.
DO $$
BEGIN
    LOCK TABLE "ClusterNamespace", "NamespaceSecret" IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (
        SELECT 1 FROM "NamespaceSecret"
        WHERE "kind" = 'registry' OR "username" IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Legacy namespace registry metadata still exists. Back up and reconcile these records before upgrading.';
    END IF;

    -- A blocked registration with no apps never requested a live sync.
    -- Retire its old retry backlog so the first heartbeat cannot create a
    -- namespace or replace its credentials. Changes advance the version and
    -- deployments always sync, independently of this retry cursor.
    UPDATE "ClusterNamespace" n
    SET "registry_error" = NULL,
        "registry_synced_version" = CASE WHEN EXISTS (
            SELECT 1 FROM "App" a
            WHERE a."environment_id" = n."environment_id" AND a."namespace" = n."name"
        ) THEN n."registry_synced_version" ELSE n."registry_version" END
    WHERE n."registry_migration_pending";

    ALTER TABLE "ClusterNamespace" DROP COLUMN "registry_migration_pending";
    ALTER TABLE "NamespaceSecret" DROP COLUMN "username";
END;
$$;
