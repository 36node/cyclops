import { spawn } from "node:child_process";

export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** stdout 和 stderr 的每一行 */
  onLine?: (line: string) => void;
  /** 到时间后结束进程（用于持续跟随日志这类不会自己退出的命令） */
  stopAfterMs?: number;
  /** 不保留完整输出，只通过 onLine 逐行交付（输出量大时用） */
  discardOutput?: boolean;
};

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
  /** 是否因为 stopAfterMs 到时间而被结束 */
  stopped: boolean;
};

/** 不经过 shell 执行命令，参数原样传给进程。 */
export function run(
  command: string,
  args: string[],
  options: RunOptions = {}
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let stopped = false;
    const timer = options.stopAfterMs
      ? setTimeout(() => {
          stopped = true;
          child.kill("SIGTERM");
        }, options.stopAfterMs)
      : undefined;
    const pending = { stdout: "", stderr: "" };

    const feed = (stream: "stdout" | "stderr", chunk: Buffer) => {
      const text = chunk.toString();
      if (stream === "stderr") {
        stderr += text;
      } else if (!options.discardOutput) {
        stdout += text;
      }
      const lines = (pending[stream] + text).split("\n");
      pending[stream] = lines.pop() ?? "";
      for (const line of lines) {
        options.onLine?.(line);
      }
    };

    child.stdout.on("data", (chunk: Buffer) => feed("stdout", chunk));
    child.stderr.on("data", (chunk: Buffer) => feed("stderr", chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      for (const rest of [pending.stdout, pending.stderr]) {
        if (rest) {
          options.onLine?.(rest);
        }
      }
      resolve({ code: code ?? 1, stdout, stderr, stopped });
    });
  });
}

/** 执行并在非零退出时抛错，错误信息取 stderr 的最后几行。 */
export async function runOrThrow(
  command: string,
  args: string[],
  options: RunOptions = {}
): Promise<RunResult> {
  const result = await run(command, args, options);
  if (result.code !== 0 && !result.stopped) {
    const tail = (result.stderr || result.stdout)
      .trim()
      .split("\n")
      .slice(-5)
      .join("\n");
    throw new Error(
      `${command} ${args[0] ?? ""} 退出码 ${result.code}: ${tail}`
    );
  }
  return result;
}
