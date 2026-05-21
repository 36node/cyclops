import { spawn } from "node:child_process";

type SpawnResult = {
  stderr: string;
  stdout: string;
};

function logChunk(logFn: (msg: string) => void, chunk: Buffer) {
  const message = chunk.toString().trimEnd();
  if (message) {
    logFn(message);
  }
}

export function spawnWithLogs(
  cmd: string,
  args: string[],
  logFn: (msg: string) => void
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    const stdout: string[] = [];
    const stderr: string[] = [];

    proc.stdout.on("data", (chunk: Buffer) => {
      stdout.push(chunk.toString());
      logChunk(logFn, chunk);
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk.toString());
      logChunk(logFn, chunk);
    });
    proc.on("close", (code) => {
      const result = {
        stderr: stderr.join(""),
        stdout: stdout.join(""),
      };
      if (code === 0) {
        resolve(result);
        return;
      }

      reject(
        new Error(
          `${cmd} ${args.join(" ")} 失败: ${result.stderr} ${result.stdout}`.trim()
        )
      );
    });
  });
}

export function spawnDocker(
  args: string[],
  logFn: (msg: string) => void
): Promise<SpawnResult> {
  return spawnWithLogs("docker", args, logFn);
}

export function dockerLogin(
  registry: string,
  username: string,
  password: string,
  logFn: (msg: string) => void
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
    proc.stdout.on("data", (chunk: Buffer) => logChunk(logFn, chunk));
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk.toString());
      logChunk(logFn, chunk);
    });
    proc.on("close", (code) => {
      if (code === 0) {
        logFn(`Docker login succeeded for ${registry}`);
        resolve();
        return;
      }

      reject(new Error(`docker login 失败: ${stderr.join("")}`));
    });
  });
}
