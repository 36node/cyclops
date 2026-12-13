import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const reader = fileURLToPath(
  new URL("../../../tools/deploy-action/read-target.mjs", import.meta.url)
);
const previewTool = fileURLToPath(
  new URL("../../../tools/ci/prepare-preview-target.mjs", import.meta.url)
);
const previewDeclaration = fileURLToPath(
  new URL("../../../.cyclops/pr/", import.meta.url)
);
const cliPackage = fileURLToPath(new URL("../", import.meta.url));
const env = "cluster: k8s-prod\nnamespace: my-app\nname: my-app\n";

let workspace: string;
let targetDirectory: string;

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), "cyclops-target-"));
  targetDirectory = join(workspace, ".cyclops", "prod");
  mkdirSync(targetDirectory, { recursive: true });
});

afterEach(() => rmSync(workspace, { recursive: true, force: true }));

function readTarget(target = "prod") {
  return spawnSync(process.execPath, [reader, workspace, target, cliPackage], {
    encoding: "utf8",
  });
}

describe("Action 的目标声明", () => {
  it("读取固定目录中的目标和 values 路径", () => {
    writeFileSync(join(targetDirectory, "env.yaml"), env);
    writeFileSync(join(targetDirectory, "values.yaml"), "replicas: 2\n");

    const result = readTarget();
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      cluster: "k8s-prod",
      namespace: "my-app",
      name: "my-app",
      valuesFile: join(".cyclops", "prod", "values.yaml"),
    });
  });

  it("拒绝缺少 values 或目标字段的配置", () => {
    writeFileSync(join(targetDirectory, "env.yaml"), env);
    expect(readTarget().status).toBe(1);

    writeFileSync(join(targetDirectory, "values.yaml"), "{}\n");
    writeFileSync(join(targetDirectory, "env.yaml"), "cluster: k8s-prod\n");
    expect(readTarget().status).toBe(1);
  });

  it("拒绝路径穿越和指向目标目录外的 values", () => {
    const outside = join(workspace, "values.yaml");
    writeFileSync(outside, "{}\n");
    writeFileSync(join(targetDirectory, "env.yaml"), env);
    symlinkSync(outside, join(targetDirectory, "values.yaml"));

    expect(readTarget("../prod").status).toBe(1);
    expect(readTarget().status).toBe(1);
  });
  it("用同一个声明生成 PR 部署与清理的目标", () => {
    const preview = join(workspace, ".cyclops", "pr");
    mkdirSync(preview);
    copyFileSync(
      join(previewDeclaration, "values.yaml"),
      join(preview, "values.yaml")
    );

    for (const operation of ["deploy", "delete"]) {
      copyFileSync(
        join(previewDeclaration, "env.yaml"),
        join(preview, "env.yaml")
      );
      const prep = spawnSync(
        process.execPath,
        [previewTool, "k8s-stage", "pr-123"],
        {
          cwd: workspace,
          encoding: "utf8",
        }
      );
      expect(prep.status, operation).toBe(0);
      const result = readTarget("pr");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        cluster: "k8s-stage",
        namespace: "cyclops-pr-123",
        name: "cyclops-pr-123",
        valuesFile: join(".cyclops", "pr", "values.yaml"),
      });
    }
  });

  it("拒绝不合法的 PR 编号和集群 ID", () => {
    for (const [cluster, preview] of [
      ["k8s-stage", "pr-0"],
      ["k8s-stage", "uat"],
      ["k8s-stage", "pr-1\n"],
      ["k8s-stage\nname: other", "pr-1"],
    ]) {
      const prep = spawnSync(
        process.execPath,
        [previewTool, cluster, preview],
        {
          cwd: workspace,
          encoding: "utf8",
        }
      );
      expect(prep.status).toBe(1);
      expect(prep.stderr).toContain("Expected a Cyclops cluster ID");
    }
  });
});
