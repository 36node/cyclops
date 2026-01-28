import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    SITE_NAME: z.string().default("Haivivi 跃然创新"),
    DEFAULT_LOCALE: z.string().default("zh"),
  },
  client: {
    NEXT_PUBLIC_WWW_URL: z.url().default("http://localhost:3000"),
  },
  runtimeEnv: {
    SITE_NAME: process.env.SITE_NAME,
    DEFAULT_LOCALE: process.env.DEFAULT_LOCALE,
    NEXT_PUBLIC_WWW_URL: process.env.NEXT_PUBLIC_WWW_URL,
  },
});
