import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

export const env = createEnv({
  server: {
    STARGATE_ENDPOINT: z.url().default("https://auth.cyclops-uat.36node.com"),
    STARGATE_API_KEY: z.string().default("abcdefg"),
    STARGATE_JWT_PUBLIC_KEY: z.string().optional(),
    STARGATE_JWT_SECRET: z.string().default("abcdefg"),
  },
  runtimeEnv: {
    STARGATE_ENDPOINT: process.env.STARGATE_ENDPOINT,
    STARGATE_API_KEY: process.env.STARGATE_API_KEY,
    STARGATE_JWT_PUBLIC_KEY: process.env.STARGATE_JWT_PUBLIC_KEY,
    STARGATE_JWT_SECRET: process.env.STARGATE_JWT_SECRET,
  },
});
