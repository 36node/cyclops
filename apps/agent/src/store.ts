import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Result } from "@repo/agent-protocol";

const MAX_ENTRIES = 500;

/** 已处理指令的结果，用来对重复投递（QoS 1）去重。 */
export type ResultStore = {
  get(requestId: string): Result | undefined;
  save(result: Result): Promise<void>;
};

export function createMemoryStore(): ResultStore {
  const results = new Map<string, Result>();
  return {
    get: (requestId) => results.get(requestId),
    save: (result) => {
      results.set(result.requestId, result);
      return Promise.resolve();
    },
  };
}

/** 落盘的结果存储，agent 重启后仍能识别已执行过的指令。 */
export async function createFileStore(path: string): Promise<ResultStore> {
  const results = new Map<string, Result>();

  try {
    const saved = JSON.parse(await readFile(path, "utf8")) as Result[];
    for (const result of saved) {
      results.set(result.requestId, result);
    }
  } catch {
    // 首次启动没有文件
  }

  await mkdir(dirname(path), { recursive: true });

  return {
    get: (requestId) => results.get(requestId),
    async save(result) {
      results.set(result.requestId, result);
      while (results.size > MAX_ENTRIES) {
        const oldest = results.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        results.delete(oldest);
      }
      const tmp = `${path}.tmp`;
      await writeFile(tmp, JSON.stringify([...results.values()]));
      await rename(tmp, path);
    },
  };
}
