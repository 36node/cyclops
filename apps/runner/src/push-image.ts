import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

import {
  deleteArtifact,
  isConfiguredProject,
  isWritableProject,
  listUntaggedDigests,
} from "@repo/services/container";

import { dockerLogin, spawnDocker } from "./docker";

const SHARE_PATH = process.env.SHARE_PATH ?? "/var/lib/cyclops/shared";
const HARBOR_HOST = process.env.HARBOR_HOST ?? "";
const HARBOR_USERNAME = process.env.HARBOR_USERNAME ?? "";
const HARBOR_PASSWORD = process.env.HARBOR_PASSWORD ?? "";
const CLEANUP_AGE_SEC = Number(process.env.CLEANUP_AGE_SEC ?? 24 * 60 * 60);

const LOADED_IMAGE_RE = /Loaded image(?: ID)?: (.+)/;

async function cleanupFiles(
  filePath: string,
  logFn: (msg: string) => Promise<void>
): Promise<void> {
  const oneDayAgo = Date.now() - CLEANUP_AGE_SEC * 1000;

  await unlink(filePath).catch(async (_e) => {
    await logFn(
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
            await logFn(`clean up: deleted old file ${entryPath}`);
          }
        } catch (_e) {
          await logFn(
            `clean up: failed to process ${entryPath}, ${_e instanceof Error ? _e.message : String(_e)}`
          );
        }
      })
    );
  } catch (_e) {
    await logFn(
      `clean up: failed to read share directory, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  }
}

async function cleanupUntaggedArtifacts(
  projectName: string,
  repoName: string,
  logFn: (msg: string) => Promise<void>
): Promise<void> {
  try {
    const digests = await listUntaggedDigests(projectName, repoName);
    if (digests.length > 0) {
      await logFn(
        `cleanupUntaggedArtifacts: found ${digests.length} untagged artifact(s) in ${projectName}/${repoName}`
      );
      await Promise.all(
        digests.map((digest) =>
          deleteArtifact(projectName, repoName, digest).catch(async (_e) => {
            await logFn(
              `cleanupUntaggedArtifacts: failed to delete artifact ${digest}, ${_e instanceof Error ? _e.message : String(_e)}`
            );
          })
        )
      );
      await logFn(
        `cleanupUntaggedArtifacts: deleted ${digests.length} untagged artifact(s)`
      );
    }
  } catch (_e) {
    await logFn(
      `cleanupUntaggedArtifacts: failed to list untagged artifacts, ${_e instanceof Error ? _e.message : String(_e)}`
    );
  }
}

export async function handleContainerImagePush(
  parameters: Record<string, string>,
  logFn: (msg: string) => Promise<void>
): Promise<void> {
  const { projectName, imageName, tag, fileName } = parameters;
  if (!(await isConfiguredProject(projectName))) {
    throw new Error("项目不存在或不在当前仓库配置中");
  }

  if (!(await isWritableProject(projectName))) {
    throw new Error("项目为只读，无法推送镜像");
  }

  const registry = HARBOR_HOST;
  const filePath = join(SHARE_PATH, fileName);
  const targetImage = `${registry}/${projectName}/${imageName}:${tag}`;

  await logFn(`Loading image from ${filePath}`);
  const { stdout: loadOutput } = await spawnDocker(
    ["load", "-i", filePath],
    logFn
  );

  const loadedImageMatch = loadOutput.match(LOADED_IMAGE_RE);
  const loadedImage = loadedImageMatch?.[1]?.trim();
  if (!loadedImage) {
    throw new Error(`无法解析 docker load 输出: ${loadOutput}`);
  }

  await logFn(`Tagging ${loadedImage} -> ${targetImage}`);
  await spawnDocker(["tag", loadedImage, targetImage], logFn);

  if (HARBOR_USERNAME && HARBOR_PASSWORD) {
    await logFn(`Logging in to ${registry}`);
    await dockerLogin(registry, HARBOR_USERNAME, HARBOR_PASSWORD, logFn);
  }

  await logFn(`Pushing ${targetImage}`);
  await spawnDocker(["push", targetImage], logFn);

  await cleanupFiles(filePath, logFn);
  await spawnDocker(["rmi", loadedImage, targetImage], logFn).catch(
    async (_e) => {
      await logFn(
        `clean up: failed to remove docker images ${loadedImage} and ${targetImage}, ${_e instanceof Error ? _e.message : String(_e)}`
      );
    }
  );

  await cleanupUntaggedArtifacts(projectName, imageName, logFn);

  await logFn("Cleanup done");
}
