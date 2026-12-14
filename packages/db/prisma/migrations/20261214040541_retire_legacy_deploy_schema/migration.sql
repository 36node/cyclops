BEGIN;

-- Serialize the empty-table check with any legacy token issuance.
LOCK TABLE "AppToken" IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "AppToken") THEN
        RAISE EXCEPTION 'Cannot retire AppToken while legacy application tokens still exist. Revoke them before applying this migration.';
    END IF;
END;
$$;

ALTER TABLE "App" DROP COLUMN "blocked_deploy",
                  DROP COLUMN "repository";

ALTER TABLE "ClusterNamespace" DROP COLUMN "kind";
DROP TABLE "AppToken";
DROP TYPE "NamespaceKind";

COMMIT;
