import { readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

function inside(directory, path) {
  const fromDirectory = relative(directory, path);
  return !(
    isAbsolute(fromDirectory) ||
    fromDirectory === ".." ||
    fromDirectory.startsWith(`..${sep}`)
  );
}

function requiredFile(directory, name) {
  const path = realpathSync(join(directory, name));
  if (!(inside(directory, path) && statSync(path).isFile())) {
    throw new Error(`${name} 必须是目标目录里的文件`);
  }
  return path;
}

try {
  const [workspacePath, target, modulesPath] = process.argv.slice(2);
  const require = createRequire(resolve(modulesPath, "package.json"));
  const { z } = require("zod");
  const { parse } = require("yaml");
  const slug = z.string().regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/);
  const envSchema = z.strictObject({
    cluster: slug,
    namespace: slug,
    name: slug.max(53).regex(/^[a-z]/),
  });

  const workspace = realpathSync(workspacePath);
  const directory = realpathSync(
    join(workspace, ".cyclops", slug.parse(target))
  );
  if (!inside(join(workspace, ".cyclops"), directory)) {
    throw new Error("部署目标必须在仓库的 .cyclops/ 下");
  }

  const envPath = requiredFile(directory, "env.yaml");
  const valuesPath = requiredFile(directory, "values.yaml");
  const env = envSchema.parse(
    parse(readFileSync(envPath, "utf8"), {
      maxAliasCount: 0,
    })
  );
  process.stdout.write(
    JSON.stringify({
      ...env,
      valuesFile: relative(workspace, valuesPath),
    })
  );
} catch {
  console.error(
    "::error::读取部署目标失败。检查 target 名称和 .cyclops/<target>/ 下的 env.yaml、values.yaml。env.yaml 必须包含有效的 cluster、namespace、name。"
  );
  process.exitCode = 1;
}
