import "server-only";

import { readFileSync } from "node:fs";

import { createEnv } from "@t3-oss/env-nextjs";
import z from "zod";

import {
  DEV_PASSWORD_RSA_PRIVATE_KEY,
  DEV_PASSWORD_RSA_PUBLIC_KEY,
} from "./lib/password-transport-dev-pem.server";

function normalizeSecret(value: string | undefined) {
  return value?.replace(/\\n/g, "\n").trim();
}

function readSecretFile(path: string | undefined, name: string) {
  if (!path) {
    return;
  }

  try {
    return normalizeSecret(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`Failed to read ${name} from ${path}`, {
      cause: error,
    });
  }
}

export const env = createEnv({
  server: {
    PASSWORD_RSA_PRIVATE_KEY_PATH: z.string().optional(),
    PASSWORD_RSA_PUBLIC_KEY_PATH: z.string().optional(),
    PASSWORD_RSA_PRIVATE_KEY: z.string().default(DEV_PASSWORD_RSA_PRIVATE_KEY),
    PASSWORD_RSA_PUBLIC_KEY: z.string().default(DEV_PASSWORD_RSA_PUBLIC_KEY),
  },
  client: {},
  runtimeEnv: {
    PASSWORD_RSA_PRIVATE_KEY_PATH: process.env.PASSWORD_RSA_PRIVATE_KEY_PATH,
    PASSWORD_RSA_PUBLIC_KEY_PATH: process.env.PASSWORD_RSA_PUBLIC_KEY_PATH,
    PASSWORD_RSA_PRIVATE_KEY:
      readSecretFile(
        process.env.PASSWORD_RSA_PRIVATE_KEY_PATH,
        "PASSWORD_RSA_PRIVATE_KEY"
      ) ?? normalizeSecret(process.env.PASSWORD_RSA_PRIVATE_KEY),
    PASSWORD_RSA_PUBLIC_KEY:
      readSecretFile(
        process.env.PASSWORD_RSA_PUBLIC_KEY_PATH,
        "PASSWORD_RSA_PUBLIC_KEY"
      ) ?? normalizeSecret(process.env.PASSWORD_RSA_PUBLIC_KEY),
  },
});
