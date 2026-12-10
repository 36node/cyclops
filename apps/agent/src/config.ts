import { nameSchema } from "@repo/agent-protocol";
import z from "zod";

import packageJson from "../package.json" with { type: "json" };

const configSchema = z.object({
  /** Chart 注入实际镜像版本；本地运行使用包版本。 */
  CYCLOPS_AGENT_VERSION: z.string().min(1).default(packageJson.version),
  /** 本 agent 所属集群的 id，在 cyclops 里登记 */
  CYCLOPS_ENV_ID: nameSchema,
  MQTT_BROKER_URL: z.string().min(1),
  /** 默认是 agent:<集群 id>，和 cyclops 签发凭证时的用户名一致 */
  MQTT_USERNAME: z.string().min(1).optional(),
  /** 在 cyclops 里登记集群时签发的凭证（cya_），用它换 MQTT token */
  MQTT_PASSWORD: z.string().min(1),
  /**
   * cyclops 的地址，用来换 MQTT token（ADR-0008）。一般不用填：按约定从 MQTT_BROKER_URL 推出
   * （wss://<域名>/mqtt → https://<域名>/api/agent/mqtt-token）。本地开发 broker 和 cyclops 不在一个地址时才填
   */
  CYCLOPS_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional()
  ),
  /** 不允许部署到的 namespace（逗号分隔），防止应用装进系统 namespace */
  CYCLOPS_PROTECTED_NAMESPACES: z
    .string()
    .default("kube-system,kube-public,kube-node-lease"),
  /** agent 自己所在的 namespace（chart 通过 downward API 注入），同样不允许部署 */
  POD_NAMESPACE: z.string().optional(),
  /** 不在集群内运行时，密钥对存在哪个 namespace（集群内用 POD_NAMESPACE） */
  CYCLOPS_AGENT_NAMESPACE: z.string().default("cyclops-agent"),
  /** 保存已处理指令的结果，用于去重 */
  CYCLOPS_AGENT_WORKDIR: z.string().default("/var/lib/cyclops-agent"),
  /** 拉取 chart 的 registry 是否是明文 HTTP（仅本地开发） */
  /** 整个集群的默认仓库登录信息（docker config 格式的文件）。helm 自己也读这个变量 */
  HELM_REGISTRY_CONFIG: z.string().optional(),
  CYCLOPS_REGISTRY_PLAIN_HTTP: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  /** 观测数据网关的地址（如 https://cyclops.example.com/gateway）。不填就不开本地转发 */
  CYCLOPS_GATEWAY_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.url().optional()
  ),
  /** 本地转发监听的地址和端口：同集群的 Alloy 把指标和日志写到这里 */
  CYCLOPS_FORWARD_HOST: z.string().default("0.0.0.0"),
  CYCLOPS_FORWARD_PORT: z.coerce.number().int().positive().default(9095),
  /** 不在集群内运行 helm 模式时必须显式指定 kube context，不使用当前 context */
  CYCLOPS_KUBE_CONTEXT: z.string().optional(),
  KUBERNETES_SERVICE_HOST: z.string().optional(),
});

export type AgentConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const config = configSchema.parse(env);

  if (!(config.KUBERNETES_SERVICE_HOST || config.CYCLOPS_KUBE_CONTEXT)) {
    throw new Error(
      "不在集群内运行时必须设置 CYCLOPS_KUBE_CONTEXT，避免误操作当前 kube context"
    );
  }

  return config;
}
