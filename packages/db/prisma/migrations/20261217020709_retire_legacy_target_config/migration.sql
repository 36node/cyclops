-- One atomic block so the check and the drop share the lock even when the
-- migration engine runs without a surrounding transaction.
DO $$
BEGIN
    LOCK TABLE "TargetConfig" IN ACCESS EXCLUSIVE MODE;
    IF EXISTS (SELECT 1 FROM "TargetConfig") THEN
        RAISE EXCEPTION 'Cannot retire TargetConfig while legacy overrides exist. Review and migrate or archive the overrides before retrying.';
    END IF;
    DROP TABLE "TargetConfig";
END;
$$;
