import { spawn } from "node:child_process";
import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

import { deleteArtifact, listUntaggedDigests } from "@repo/services/container";

const SHARE_PATH = process.env.SHARE_PATH ?? "/var/lib/cyclops/shared";
const HARBOR_HOST = process.env.HARBOR_HOST ?? "";
const HARBOR_USERNAME = process.env.HARBOR_USERNAME ?? "";
const HARBOR_PASSWORD = process.env.HARBOR_PASSWORD ?? "";
const CLEANUP_AGE_SEC = Number(process.env.CLEANUP_AGE_SEC ?? 24 * 60 * 60);

const LOADED_IMAGE_RE = /Loaded image: (.+)/;

function spawnAsync(
  cmd: string,
  args: string[]
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    const stdout: string[] = [];
    const stderr: string[] = [];
    proc.stdout.on("data", (chunk: Buffer) => stdout.push(chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => stderr.push(chunk.toString()));
    proc.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout: stdout.join(""), stderr: stderr.join("") });
      } else {
        reject(
          new Error(
            `${cmd} ${args[0]} 失败: ${stderr.join("")} ${stdout.join("")}`.trim()
          )
        );
      }
    });
  });
}

function dockerLogin(
  registry: string,
  username: string,
  password: string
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
    proc.stderr.on("data", (chunk: Buffer) => stderr.push(chunk.toString()));
    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`docker login 失败: ${stderr.join("")}`));
      }
    });
  });
}

async function cleanupFiles(
  filePath: string,
  logFn: (msg: string) => void
): Promise<void> {
  const oneDayAgo = Date.now() - CLEANUP_AGE_SEC * 1000;

  await unlink(filePath).catch((_e) => {
    logFn(
      `clean up: failed to delete file ${filePath}, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  });

  try {
    const entries = await readdir(SHARE_PATH);
    await Promise.all(
      entries.map(async (entry) => {
        const entryPath = join(SHARE_PATH, entry);
        try {
          const s = await stat(entryPath);
          if (s.isFile() && s.mtimeMs < oneDayAgo) {
            await unlink(entryPath);
            logFn(`clean up: deleted old file ${entryPath}`);
          }
        } catch (_e) {
          logFn(
            `clean up: failed to process ${entryPath}, ${_e instanceof Error ? _e.message : String(_e)}`
          );
        }
      })
    );
  } catch (_e) {
    logFn(
      `clean up: failed to read share directory, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  }
}

async function cleanupUntaggedArtifacts(
  projectName: string,
  repoName: string,
  logFn: (msg: string) => void
): Promise<void> {
  try {
    const digests = await listUntaggedDigests(projectName, repoName);
    if (digests.length > 0) {
      logFn(
        `cleanupUntaggedArtifacts: found ${digests.length} untagged artifact(s) in ${projectName}/${repoName}`
      );
      await Promise.all(
        digests.map((digest) =>
          deleteArtifact(projectName, repoName, digest).catch((_e) => {
            logFn(
              `cleanupUntaggedArtifacts: failed to delete artifact ${digest}, ${_e instanceof Error ? _e.message : String(_e)}`
            );
          })
        )
      );
      logFn(
        `cleanupUntaggedArtifacts: deleted ${digests.length} untagged artifact(s)`
      );
    }
  } catch (_e) {
    logFn(
      `cleanupUntaggedArtifacts: failed to list untagged artifacts, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  }
}

export async function handleContainerImagePush(
  parameters: Record<string, string>,
  logFn: (msg: string) => void
): Promise<void> {
  const { projectName, imageName, tag, fileName } = parameters;
  const registry = HARBOR_HOST;
  const filePath = join(SHARE_PATH, fileName);
  const targetImage = `${registry}/${projectName}/${imageName}:${tag}`;

  // 1. docker load
  logFn(`Loading image from ${filePath}`);
  const { stdout: loadOutput } = await spawnAsync("docker", [
    "load",
    "-i",
    filePath,
  ]);
  logFn(loadOutput.trim());

  // parse: "Loaded image: name:tag" or "Loaded image ID: sha256:..."
  const loadedImageMatch = loadOutput.match(LOADED_IMAGE_RE);
  const loadedImage = loadedImageMatch?.[1]?.trim();
  if (!loadedImage) {
    throw new Error(`无法解析 docker load 输出: ${loadOutput}`);
  }

  // 2. docker tag
  logFn(`Tagging ${loadedImage} -> ${targetImage}`);
  await spawnAsync("docker", ["tag", loadedImage, targetImage]);

  // 3. docker login — 有凭据时始终重新登录，确保 token 未过期
  if (HARBOR_USERNAME && HARBOR_PASSWORD) {
    logFn(`Logging in to ${registry}`);
    await dockerLogin(registry, HARBOR_USERNAME, HARBOR_PASSWORD);
    logFn("Login succeeded");
  }

  // 4. docker push
  logFn(`Pushing ${targetImage}`);
  const { stdout: pushOutput } = await spawnAsync("docker", [
    "push",
    targetImage,
  ]);
  logFn(pushOutput.trim());

  // 5. cleanup: delete current file + all files older than 1 day in SHARE_PATH
  await cleanupFiles(filePath, logFn);
  await spawnAsync("docker", ["rmi", loadedImage, targetImage]).catch((_e) => {
    logFn(
      `clean up: failed to remove docker images ${loadedImage} and ${targetImage}, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  });

  // 6. cleanup: delete untagged artifacts from Harbor repository
  await cleanupUntaggedArtifacts(projectName, imageName, logFn);

  logFn("Cleanup done");
}
