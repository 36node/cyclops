import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = () =>
  createEnv({
    server: {
      DATABASE_URL: z
        .url()
        .optional()
        .default(
          "postgresql://placeholder:placeholder@localhost:5432/placeholder"
        ),
    },
    runtimeEnv: {
      DATABASE_URL: process.env.DATABASE_URL,
    },
  });
