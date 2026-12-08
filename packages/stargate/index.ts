import { createStargateClient } from "@36node/stargate-sdk";
import { env } from "@repo/config";

export type { Account } from "@36node/stargate-sdk";
export { StargateApiError } from "@36node/stargate-sdk";

// Lazy initialization keeps local authentication independent of Stargate configuration.
export function getStargateClient() {
  return createStargateClient({
    endpoint: env.STARGATE_ENDPOINT,
    apiKey: env.STARGATE_API_KEY,
    ns: env.STARGATE_NAMESPACE,
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
  });
}
