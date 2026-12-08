import { isDeepStrictEqual } from "node:util";

import { type Document, isMap, isScalar, parseDocument } from "yaml";

/**
 * CI 传来的 values 和界面上编辑的 values 怎么合（docs/plans/2026-12-07-ci-deploy-ui-apps.md 第 4 节）。
 *
 * 按键做三方合并：基准是上一次 CI 传来的原文（base），只把「仓库里变了的键」改到应用当前的
 * values（current）上；仓库里没变的键不碰，所以界面上改过的会保留。最后套 set（每次都覆盖）。
 * 改的是 YAML 原文，注释和格式都保留。数组和标量一样当作一个整体值。
 */

type Path = string[];

export type ValuesChange = {
  /** 用 . 连起来的路径 */
  path: string;
  from: unknown;
  /** undefined 表示删掉了这个键 */
  to: unknown;
  /** 这个键界面上改过（和上一次 CI 给的不一样），这次被 CI 覆盖了 */
  overridden?: boolean;
  /** 来自 set（镜像 tag 这类） */
  set?: boolean;
};

export type MergeInput = {
  /** 应用当前的 values 原文 */
  current: string;
  /** 上一次 CI 传来的 values 原文；从来没有过时为 null */
  base: string | null;
  /** 这一次 CI 传来的 values 原文；不传时为 null，只套 set */
  incoming: string | null;
  /** 路径（用 . 分隔）→ 字符串值 */
  set?: Record<string, string>;
};

export type MergeResult = { text: string; changes: ValuesChange[] };

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toPlain(text: string | null): Record<string, unknown> {
  if (!text || text.trim() === "") {
    return {};
  }
  const value: unknown = parseDocument(text).toJS();
  return isPlainObject(value) ? value : {};
}

/** 叶子：标量、数组、空对象。路径 → 值 */
function leaves(
  value: Record<string, unknown>,
  prefix: Path = [],
  out = new Map<string, { path: Path; value: unknown }>()
) {
  for (const [key, child] of Object.entries(value)) {
    const path = [...prefix, key];
    if (isPlainObject(child) && Object.keys(child).length > 0) {
      leaves(child, path, out);
    } else {
      out.set(JSON.stringify(path), { path, value: child });
    }
  }
  return out;
}

function getPath(value: unknown, path: Path): unknown {
  let node = value;
  for (const key of path) {
    if (!isPlainObject(node)) {
      return;
    }
    node = node[key];
  }
  return node;
}

/** setIn 之前，把路径上不是映射的节点换成空映射（比如原来是标量），否则 yaml 会报错 */
function ensureMaps(doc: Document, path: Path) {
  if (!isMap(doc.contents)) {
    doc.contents = doc.createNode({});
  }
  for (let index = 1; index < path.length; index += 1) {
    const prefix = path.slice(0, index);
    const node = doc.getIn(prefix, true);
    if (!isMap(node)) {
      doc.setIn(prefix, doc.createNode({}));
    }
  }
}

function setPath(doc: Document, path: Path, value: unknown) {
  ensureMaps(doc, path);
  const existing = doc.getIn(path, true);
  // 标量换标量时只改值，行尾的注释留在原来的节点上
  if (isScalar(existing) && (typeof value !== "object" || value === null)) {
    existing.value = value;
    return;
  }
  doc.setIn(path, doc.createNode(value));
}

/** 删掉一个键；删完变空的上层映射一并删掉 */
function deletePath(doc: Document, path: Path) {
  doc.deleteIn(path);
  for (let length = path.length - 1; length > 0; length -= 1) {
    const prefix = path.slice(0, length);
    const node = doc.getIn(prefix, true);
    if (isMap(node) && node.items.length === 0) {
      doc.deleteIn(prefix);
    } else {
      break;
    }
  }
}

const SET_PATH = /^[^.\s]+(\.[^.\s]+)*$/;

/** set 的路径：用 . 分隔，不支持数组下标和带 . 的键 */
export function parseSetPath(path: string): Path | null {
  return SET_PATH.test(path) ? path.split(".") : null;
}

type Leaves = ReturnType<typeof leaves>;

type MergeState = {
  doc: Document;
  current: unknown;
  baseLeaves: Leaves;
  incomingLeaves: Leaves;
  hasBase: boolean;
};

/** 仓库里改了的键写进去；界面上也改过的，记为覆盖 */
function applyIncoming({
  doc,
  current,
  baseLeaves,
  incomingLeaves,
  hasBase,
}: MergeState): ValuesChange[] {
  const changes: ValuesChange[] = [];
  for (const [key, { path, value }] of incomingLeaves) {
    const before = baseLeaves.get(key);
    // 仓库里这个键没变：不碰，界面上的修改保留
    if (before && isDeepStrictEqual(before.value, value)) {
      continue;
    }
    const now = getPath(current, path);
    if (isDeepStrictEqual(now, value)) {
      continue;
    }
    const uiChanged =
      hasBase && now !== undefined && !isDeepStrictEqual(now, before?.value);
    setPath(doc, path, value);
    changes.push({
      path: path.join("."),
      from: now,
      to: value,
      ...(uiChanged && { overridden: true }),
    });
  }
  return changes;
}

/** 仓库里删掉的键：界面上没改过才删 */
function applyDeletions({
  doc,
  current,
  baseLeaves,
  incomingLeaves,
}: MergeState): ValuesChange[] {
  const changes: ValuesChange[] = [];
  for (const [key, { path, value }] of baseLeaves) {
    if (incomingLeaves.has(key)) {
      continue;
    }
    const now = getPath(current, path);
    if (now !== undefined && isDeepStrictEqual(now, value)) {
      deletePath(doc, path);
      changes.push({ path: path.join("."), from: now, to: undefined });
    }
  }
  return changes;
}

/** set 总是覆盖 */
function applySet(
  doc: Document,
  set: Record<string, unknown> | undefined
): ValuesChange[] {
  const changes: ValuesChange[] = [];
  const merged = toPlain(doc.toString());
  for (const [rawPath, value] of Object.entries(set ?? {})) {
    const path = parseSetPath(rawPath);
    if (!path) {
      throw new Error(`set 的路径不合法：${rawPath}`);
    }
    const now = getPath(merged, path);
    if (now === value) {
      continue;
    }
    setPath(doc, path, value);
    changes.push({ path: rawPath, from: now, to: value, set: true });
  }
  return changes;
}

export function mergeCiValues(input: MergeInput): MergeResult {
  const doc = parseDocument(input.current.trim() === "" ? "" : input.current);
  const current = toPlain(input.current);
  const changes: ValuesChange[] = [];

  if (input.incoming !== null) {
    const state: MergeState = {
      doc,
      current,
      baseLeaves: leaves(toPlain(input.base)),
      incomingLeaves: leaves(toPlain(input.incoming)),
      hasBase: input.base !== null,
    };
    changes.push(...applyIncoming(state), ...applyDeletions(state));
  }
  changes.push(...applySet(doc, input.set));

  const text =
    doc.contents === null || doc.contents === undefined ? "" : doc.toString();
  return { text, changes };
}
