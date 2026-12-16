BEGIN;

-- Enforce new writes and prevent deletion of referenced clusters. Leave
-- historical orphan rows untouched and avoid scanning live tables on rollout.
-- AddForeignKey
ALTER TABLE "TargetState" ADD CONSTRAINT "TargetState_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "TargetConfig" ADD CONSTRAINT "TargetConfig_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "TargetSecret" ADD CONSTRAINT "TargetSecret_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "App" ADD CONSTRAINT "App_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "ClusterNamespace" ADD CONSTRAINT "ClusterNamespace_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "NamespacePattern" ADD CONSTRAINT "NamespacePattern_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

-- AddForeignKey
ALTER TABLE "NamespaceSecret" ADD CONSTRAINT "NamespaceSecret_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;

COMMIT;
