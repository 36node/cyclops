/**
 * Next.js 启动钩子：建立与各环境 agent 的 MQTT 监听（ADR-0002）。
 * 只在 Node 运行时执行；连接失败不阻塞启动，由 MQTT 客户端自动重连。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }
  // 默认不启用：没有配 agent 用的 MQTT broker 的部署不应该一直重连
  if (process.env.CYCLOPS_DEPLOY_ENABLED !== "true") {
    return;
  }

  const { ensureDeployListener } = await import("@repo/services/deploy");
  ensureDeployListener().catch((error: unknown) => {
    console.error("[deploy] failed to start MQTT listener:", error);
  });
}
