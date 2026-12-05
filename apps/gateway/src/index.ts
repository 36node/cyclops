import { createServer } from "node:http";

import { createAuthenticator } from "./auth";
import { loadConfig } from "./config";
import { createHandler, type Upstream } from "./server";

function upstream(
  url: string | undefined,
  basicAuth: string | undefined,
  extra: Record<string, string> = {}
): Upstream | undefined {
  if (!url) {
    return;
  }
  const headers = { ...extra };
  if (basicAuth) {
    headers.authorization = `Basic ${Buffer.from(basicAuth).toString("base64")}`;
  }
  return { url, headers };
}

function main() {
  const config = loadConfig();
  const handler = createHandler({
    authenticate: createAuthenticator({
      url: config.CYCLOPS_AUTH_URL,
      token: config.CYCLOPS_AUTH_TOKEN,
      timeoutMs: config.UPSTREAM_TIMEOUT_MS,
    }),
    prometheus: upstream(
      config.PROMETHEUS_REMOTE_WRITE_URL,
      config.PROMETHEUS_BASIC_AUTH
    ),
    loki: upstream(
      config.LOKI_PUSH_URL,
      config.LOKI_BASIC_AUTH,
      config.LOKI_TENANT ? { "x-scope-orgid": config.LOKI_TENANT } : {}
    ),
    maxBodyBytes: config.MAX_BODY_BYTES,
    maxDecodedBytes: config.MAX_DECODED_BYTES,
    upstreamTimeoutMs: config.UPSTREAM_TIMEOUT_MS,
  });

  const server = createServer(handler);
  server.listen(config.PORT, () => {
    console.log(
      `[gateway] listening on :${config.PORT} metrics=${config.PROMETHEUS_REMOTE_WRITE_URL ?? "-"} logs=${config.LOKI_PUSH_URL ?? "-"}`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main();
