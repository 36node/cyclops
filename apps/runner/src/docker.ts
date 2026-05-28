import { spawn } from "node:child_process";

type LogFn = (msg: string) => Promise<void>;

type SpawnResult = {
  stderr: string;
  stdout: string;
};

function logChunk(logFn: LogFn, chunk: Buffer, pending: Promise<void>[]) {
  const message = chunk.toString().trimEnd();
  if (message) {
    pending.push(logFn(message));
  }
}

export function spawnWithLogs(
  cmd: string,
  args: string[],
  logFn: LogFn
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    const stdout: string[] = [];
    const stderr: string[] = [];
    const pending: Promise<void>[] = [];

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout.push(chunk.toString());
      logChunk(logFn, chunk, pending);
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk.toString());
      logChunk(logFn, chunk, pending);
    });
    proc.on("close", (code) => {
      const result = {
        stderr: stderr.join(""),
        stdout: stdout.join(""),
      };
      Promise.all(pending).then(() => {
        if (code === 0) {
          resolve(result);
        } else {
          reject(
            new Error(
              `${cmd} ${args.join(" ")} 失败: ${result.stderr} ${result.stdout}`.trim()
            )
          );
        }
      }, reject);
    });
  });
}

export function spawnDocker(
  args: string[],
  logFn: LogFn
): Promise<SpawnResult> {
  return spawnWithLogs("docker", args, logFn);
}

export function dockerLogin(
  registry: string,
  username: string,
  password: string,
  logFn: LogFn
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("docker", [
      "login",
      registry,
      "-u",
      username,
      "--password-stdin",
    ]);
    proc.stdin.write(password);
    proc.stdin.end();

    const stderr: string[] = [];
    const pending: Promise<void>[] = [];
    proc.stdout.on("data", (chunk: Buffer) => logChunk(logFn, chunk, pending));
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk.toString());
      logChunk(logFn, chunk, pending);
    });
    proc.on("close", (code) => {
      if (code === 0) {
        pending.push(logFn(`Docker login succeeded for ${registry}`));
      }
      Promise.all(pending).then(() => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`docker login 失败: ${stderr.join("")}`));
        }
      }, reject);
    });
  });
}
