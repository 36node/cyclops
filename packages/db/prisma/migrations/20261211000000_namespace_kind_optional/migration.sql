-- 命名空间不再分个人和共享（ADR-0013）：kind 先改成可空，代码不再读写，下个版本删列和枚举
ALTER TABLE "ClusterNamespace" ALTER COLUMN "kind" DROP NOT NULL;
