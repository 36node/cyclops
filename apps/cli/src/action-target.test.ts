import { spawnSync } from "node:child_process";
import {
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
});
