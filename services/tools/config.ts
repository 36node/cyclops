import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import { env } from "@repo/config";
import z from "zod";

import type { MessageStreamConfig } from "./types";

const DEFAULT_MESSAGE_STREAM_CONFIG_PATH = "data/message-stream.config.json";

const messageStreamKeyFieldSchema = z.object({
  label: z.string().min(1),
  path: z.string().min(1),
  searchable: z.boolean().default(false),
});

const messageStreamConfigItemSchema = z
  .object({
    id: z.string().min(1),
    topic: z.string().min(1),
    name: z.string().min(1).optional(),
    keyFields: z.array(messageStreamKeyFieldSchema).optional(),
    summaryFields: z.array(z.string().min(1)).optional(),
  })
  .superRefine((stream, ctx) => {
    const paths = new Set<string>();

    stream.keyFields?.forEach((field, index) => {
      if (paths.has(field.path)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate key field path: ${field.path}`,
          path: ["keyFields", index, "path"],
        });
      }
      paths.add(field.path);
    });
  });

const messageStreamConfigSchema = z
  .object({
    streams: z.array(messageStreamConfigItemSchema).default([]),
  })
  .superRefine((config, ctx) => {
    const ids = new Set<string>();
    const topics = new Set<string>();

    config.streams.forEach((stream, index) => {
      if (ids.has(stream.id)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate message stream id: ${stream.id}`,
          path: ["streams", index, "id"],
        });
      }
      ids.add(stream.id);

      if (topics.has(stream.topic)) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate message stream topic: ${stream.topic}`,
          path: ["streams", index, "topic"],
        });
      }
      topics.add(stream.topic);
    });
  });

type MessageStreamConfigFile = z.infer<typeof messageStreamConfigSchema>;

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function resolveConfigPath() {
  if (isAbsolute(env.CYCLOPS_MESSAGE_STREAM_CONFIG_PATH)) {
    return env.CYCLOPS_MESSAGE_STREAM_CONFIG_PATH;
  }

  return resolve(process.cwd(), env.CYCLOPS_MESSAGE_STREAM_CONFIG_PATH);
}

async function readConfigFile(configPath: string) {
  if (
    !(await stat(configPath)
      .then((s) => s.isFile())
      .catch(() => false))
  ) {
    throw new Error(`Message stream config path is not a file: ${configPath}`);
  }

  try {
    return await readFile(configPath, "utf8");
  } catch (error) {
    if (
      env.CYCLOPS_MESSAGE_STREAM_CONFIG_PATH !==
        DEFAULT_MESSAGE_STREAM_CONFIG_PATH ||
      !isEnoent(error)
    ) {
      throw error;
    }

    const adminConfigPath = join(
      process.cwd(),
      "apps/admin/data/message-stream.config.json"
    );

    try {
      return await readFile(adminConfigPath, "utf8");
    } catch (fallbackError) {
      if (isEnoent(fallbackError)) {
        return JSON.stringify({ streams: [] });
      }

      throw fallbackError;
    }
  }
}

async function loadMessageStreamConfig(): Promise<MessageStreamConfigFile> {
  const configPath = resolveConfigPath();
  const rawConfig = await readConfigFile(configPath);
  const parsedConfig = JSON.parse(rawConfig);

  return messageStreamConfigSchema.parse(parsedConfig);
}

let messageStreamConfigCache: MessageStreamConfigFile | undefined;

export async function getMessageStreamConfigs() {
  messageStreamConfigCache ??= await loadMessageStreamConfig();
  return messageStreamConfigCache.streams;
}

export async function getMessageStreamConfigById(
  id: string
): Promise<MessageStreamConfig | null> {
  const streams = await getMessageStreamConfigs();
  return streams.find((stream) => stream.id === id) ?? null;
}
