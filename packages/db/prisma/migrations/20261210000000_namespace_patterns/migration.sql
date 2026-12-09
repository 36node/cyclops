-- AlterTable
ALTER TABLE "Environment" ADD COLUMN     "agent_features" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ClusterNamespace" ADD COLUMN     "pattern" TEXT;

-- CreateTable
CREATE TABLE "NamespacePattern" (
    "environment_id" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "accounts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NamespacePattern_pkey" PRIMARY KEY ("environment_id","prefix")
);

-- CreateIndex
CREATE INDEX "ClusterNamespace_environment_id_pattern_idx" ON "ClusterNamespace"("environment_id", "pattern");

