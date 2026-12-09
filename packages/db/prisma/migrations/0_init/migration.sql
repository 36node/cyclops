-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "ConfigAuditOperation" AS ENUM ('create', 'update', 'delete');

-- CreateEnum
CREATE TYPE "DeployType" AS ENUM ('helm', 'compose');

-- CreateEnum
CREATE TYPE "EnvironmentStatus" AS ENUM ('online', 'offline');

-- CreateEnum
CREATE TYPE "DeploymentAction" AS ENUM ('deploy', 'uninstall');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('pending', 'succeeded', 'failed', 'timeout');

-- CreateEnum
CREATE TYPE "NamespaceKind" AS ENUM ('personal', 'shared');

-- CreateTable
CREATE TABLE "ConfigAuditLog" (
    "id" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "resource_id" TEXT NOT NULL,
    "operation" "ConfigAuditOperation" NOT NULL,
    "operator_id" TEXT NOT NULL,
    "operator_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Environment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "DeployType" NOT NULL,
    "status" "EnvironmentStatus" NOT NULL DEFAULT 'offline',
    "agent_version" TEXT,
    "last_seen_at" TIMESTAMPTZ,
    "credential_hash" TEXT,
    "credential_issued_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "public_key" TEXT,
    "public_key_fingerprint" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Environment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Release" (
    "id" TEXT NOT NULL,
    "app_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "type" "DeployType" NOT NULL,
    "name" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "chart_ref" TEXT,
    "chart_version" TEXT,
    "values" JSONB,
    "compose" TEXT,
    "profiles" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Release_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deployment" (
    "id" TEXT NOT NULL,
    "app_id" TEXT NOT NULL,
    "release_id" TEXT NOT NULL,
    "environment_id" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "action" "DeploymentAction" NOT NULL,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'pending',
    "target" JSONB NOT NULL,
    "error" TEXT,
    "snapshot" JSONB,
    "operator" TEXT,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "accepted_at" TIMESTAMPTZ,
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Deployment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeploymentLog" (
    "deployment_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "line" TEXT NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "DeploymentLog_pkey" PRIMARY KEY ("deployment_id","seq")
);

-- CreateTable
CREATE TABLE "TargetState" (
    "environment_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "target" JSONB NOT NULL,
    "snapshot" JSONB NOT NULL,
    "reported_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "TargetState_pkey" PRIMARY KEY ("environment_id","key")
);

-- CreateTable
CREATE TABLE "TargetConfig" (
    "app_id" TEXT NOT NULL,
    "environment_id" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "overrides" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "TargetConfig_pkey" PRIMARY KEY ("app_id","environment_id","profile")
);

-- CreateTable
CREATE TABLE "TargetSecret" (
    "app_id" TEXT NOT NULL,
    "environment_id" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "TargetSecret_pkey" PRIMARY KEY ("app_id","environment_id","profile","name")
);

-- CreateTable
CREATE TABLE "AppToken" (
    "app_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "clusters" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppToken_pkey" PRIMARY KEY ("app_id")
);

-- CreateTable
CREATE TABLE "App" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "environment_id" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "release" TEXT NOT NULL,
    "chart_ref" TEXT NOT NULL,
    "values" TEXT NOT NULL DEFAULT '',
    "values_updated_by" TEXT,
    "values_updated_at" TIMESTAMPTZ,
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "repository" TEXT,
    "ci_values" TEXT,
    "ci_chart_ref" TEXT,
    "blocked_deploy" JSONB,

    CONSTRAINT "App_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserToken" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "namespaces" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expires_at" TIMESTAMPTZ,
    "last_used_at" TIMESTAMPTZ,
    "last_used_from" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClusterNamespace" (
    "environment_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "NamespaceKind" NOT NULL,
    "accounts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClusterNamespace_pkey" PRIMARY KEY ("environment_id","name")
);

-- CreateTable
CREATE TABLE "NamespaceSecret" (
    "environment_id" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT,
    "updated_by" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "NamespaceSecret_pkey" PRIMARY KEY ("environment_id","namespace","kind","name")
);

-- CreateIndex
CREATE INDEX "ConfigAuditLog_resource_type_resource_id_idx" ON "ConfigAuditLog"("resource_type", "resource_id");

-- CreateIndex
CREATE UNIQUE INDEX "Release_app_id_version_key" ON "Release"("app_id", "version");

-- CreateIndex
CREATE INDEX "Deployment_app_id_environment_id_profile_created_at_idx" ON "Deployment"("app_id", "environment_id", "profile", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "App_key_key" ON "App"("key");

-- CreateIndex
CREATE INDEX "App_environment_id_namespace_idx" ON "App"("environment_id", "namespace");

-- CreateIndex
CREATE UNIQUE INDEX "App_environment_id_namespace_name_key" ON "App"("environment_id", "namespace", "name");

-- CreateIndex
CREATE UNIQUE INDEX "App_environment_id_namespace_release_key" ON "App"("environment_id", "namespace", "release");

-- CreateIndex
CREATE UNIQUE INDEX "UserToken_token_hash_key" ON "UserToken"("token_hash");

-- CreateIndex
CREATE INDEX "UserToken_username_idx" ON "UserToken"("username");

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "Release"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "Environment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeploymentLog" ADD CONSTRAINT "DeploymentLog_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "Deployment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
