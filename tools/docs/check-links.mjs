#!/usr/bin/env node

/**
 * 检查仓库内 Markdown 的相对链接是否指向存在的文件或目录。
 *
 * 范围：git 跟踪和未跟踪（未被 ignore）的 *.md，排除各单元由 release-please 生成的 CHANGELOG.md。
 * 只检查相对路径；http(s)、mailto 和纯锚点（#xxx）跳过。
 *
 * 用法：node tools/docs/check-links.mjs
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const SKIP_FILE = /(^|\/)CHANGELOG\.md$/;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
// [text](target) 或 [text](target "title")；图片同理
const INLINE_LINK = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
// [label]: target
const REFERENCE_LINK = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+.*)?$/gm;

const repoRoot = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

const files = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "*.md",
  ],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
)
  .split("\0")
  .filter((file) => file && !SKIP_FILE.test(file));

/** 去掉代码块和行内代码，避免把示例里的链接当真 */
/** @param {string} markdown */
function stripCode(markdown) {
  return markdown
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "")
    .replace(/`[^`\n]*`/g, "");
}

/** @type {{ file: string, line: number, target: string }[]} */
const broken = [];

for (const file of files) {
  const absoluteFile = path.join(repoRoot, file);
  if (!existsSync(absoluteFile)) {
    continue;
  }
  const source = readFileSync(absoluteFile, "utf8");
  const content = stripCode(source);

  for (const pattern of [INLINE_LINK, REFERENCE_LINK]) {
    for (const match of content.matchAll(pattern)) {
      const raw = match[1];
      if (!raw || EXTERNAL.test(raw)) {
        continue;
      }
      const target = decodeURI(raw.split("#")[0].split("?")[0]);
      if (!target) {
        continue;
      }
      const resolved = target.startsWith("/")
        ? path.join(repoRoot, target)
        : path.resolve(path.dirname(absoluteFile), target);
      if (!existsSync(resolved)) {
        const line = source.slice(0, source.indexOf(raw)).split("\n").length;
        broken.push({ file, line, target: raw });
      }
    }
  }
}

if (broken.length > 0) {
  for (const { file, line, target } of broken) {
    console.error(`${file}:${line}  ${target}`);
  }
  console.error(`\n${broken.length} broken link(s) in ${files.length} files`);
  process.exit(1);
}

console.log(`All relative links resolve (${files.length} files)`);
