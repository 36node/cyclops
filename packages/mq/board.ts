import type { AddressInfo } from "node:net";

import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { HonoAdapter } from "@bull-board/hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { type ConnectionOptions, Queue } from "bullmq";
import { Hono } from "hono";

const basePath = process.env.BULL_BOARD_BASE_PATH ?? "";
const hostname = process.env.HOSTNAME ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 5566);
const queueName = process.env.BULL_QUEUE_NAME ?? "cyclops";
const readOnlyMode = process.env.BULL_BOARD_READ_ONLY_MODE === "true";

const redisOptions: ConnectionOptions = {
  url: process.env.REDIS_URL ?? "redis://localhost:6379",
};

const createQueue = (name: string): Queue =>
  new Queue(name, { connection: redisOptions });

const run = (): void => {
  const queue = createQueue(queueName);
  const app = new Hono();
  const serverAdapter = new HonoAdapter(serveStatic);

  createBullBoard({
    queues: [new BullMQAdapter(queue, { readOnlyMode })],
    serverAdapter,
  });

  serverAdapter.setBasePath(basePath);
  app.route(basePath, serverAdapter.registerPlugin());

  serve(
    { fetch: app.fetch, port, hostname },
    ({ address, port: listeningPort }: AddressInfo) => {
      console.log(
        `Bull Board is available at http://${address}:${listeningPort}${basePath}`
      );
      if (readOnlyMode) {
        console.log(`Queue "${queueName}" is mounted in read-only mode`);
      }
    }
  );
};

try {
  run();
} catch (error) {
  console.error(error);
  process.exit(1);
}
