import { spawn } from "node:child_process";

export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** stdout 和 stderr 的每一行 */
  onLine?: (line: string) => void;
};

export type RunResult = { code: number; stdout: string; stderr: string };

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
    const pending = { stdout: "", stderr: "" };

    const feed = (stream: "stdout" | "stderr", chunk: Buffer) => {
      const text = chunk.toString();
      if (stream === "stdout") {
        stdout += text;
      } else {
        stderr += text;
      }
      const lines = (pending[stream] + text).split("\n");
      pending[stream] = lines.pop() ?? "";
      for (const line of lines) {
        options.onLine?.(line);
      }
    };

    child.stdout.on("data", (chunk: Buffer) => feed("stdout", chunk));
    child.stderr.on("data", (chunk: Buffer) => feed("stderr", chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      for (const rest of [pending.stdout, pending.stderr]) {
        if (rest) {
          options.onLine?.(rest);
        }
      }
      resolve({ code: code ?? 1, stdout, stderr });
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
  if (result.code !== 0) {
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
