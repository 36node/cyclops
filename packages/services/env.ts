import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

export const env = createEnv({
  server: {
    STARTGATE_ENDPOINT: z.url().default("https://auth.cyclops-uat.36node.com"),
    STARTGATE_API_KEY: z.string().default("abcdefg"),
    STARGATE_JWT_SECRET: z.string().default("abcdefg"),
  },
  runtimeEnv: {
    STARTGATE_ENDPOINT: process.env.STARTGATE_ENDPOINT,
    STARTGATE_API_KEY: process.env.STARTGATE_API_KEY,
    STARGATE_JWT_SECRET: process.env.STARGATE_JWT_SECRET,
  },
});
