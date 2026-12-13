import { readFileSync, writeFileSync } from "node:fs";

const [cluster = "", preview = ""] = process.argv.slice(2);
const clusterPattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const previewPattern = /^pr-[1-9][0-9]{0,35}$/;

if (
  !(
    clusterPattern.test(cluster) &&
    previewPattern.test(preview) &&
    cluster.trim() === cluster &&
    preview.trim() === preview
  )
) {
  throw new Error("Expected a Cyclops cluster ID and a pr-<number> preview");
}

const envPath = ".cyclops/pr/env.yaml";
const template = readFileSync(envPath, "utf8");
if (!(template.includes("__CLUSTER__") && template.includes("__PREVIEW__"))) {
  throw new Error("Expected cluster and preview placeholders in the PR target");
}

writeFileSync(
  envPath,
  template.replaceAll("__CLUSTER__", cluster).replaceAll("__PREVIEW__", preview)
);
