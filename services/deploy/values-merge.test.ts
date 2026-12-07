import { describe, expect, it } from "vitest";

import { mergeCiValues, parseSetPath } from "./values-merge";

describe("mergeCiValues", () => {
  it("第一次（没有基准）：仓库里的键全部写进去，界面上独有的键保留", () => {
    const result = mergeCiValues({
      current: "# 界面上写的\nreplicas: 2\n",
      base: null,
      incoming: "domain: a.example.com\nreplicas: 1\n",
    });
    expect(result.text).toContain("# 界面上写的");
    expect(result.text).toContain("domain: a.example.com");
    expect(result.text).toContain("replicas: 1");
    expect(result.changes.map((change) => change.path).sort()).toEqual([
      "domain",
      "replicas",
    ]);
    expect(result.changes.every((change) => !change.overridden)).toBe(true);
  });

  it("仓库里没变的键不碰：界面上改过的保留", () => {
    const base = "replicas: 1\ningress:\n  host: a.example.com\n";
    const result = mergeCiValues({
      current: "replicas: 3\ningress:\n  host: a.example.com\n",
      base,
      incoming: "replicas: 1\ningress:\n  host: b.example.com\n",
    });
    expect(result.text).toContain("replicas: 3");
    expect(result.text).toContain("host: b.example.com");
    expect(result.changes).toEqual([
      { path: "ingress.host", from: "a.example.com", to: "b.example.com" },
    ]);
  });

  it("两边都改了同一个键：以 CI 为准，并标出覆盖了界面上的修改", () => {
    const result = mergeCiValues({
      current: "replicas: 3\n",
      base: "replicas: 1\n",
      incoming: "replicas: 2\n",
    });
    expect(result.text).toBe("replicas: 2\n");
    expect(result.changes).toEqual([
      { path: "replicas", from: 3, to: 2, overridden: true },
    ]);
  });

  it("仓库里删掉的键：界面上没改过才删，删空的上层一并删", () => {
    const result = mergeCiValues({
      current: "a:\n  b: 1\nc: 5\nkeep: x\n",
      base: "a:\n  b: 1\nc: 2\n",
      incoming: "keep: x\n",
    });
    expect(result.text).toBe("c: 5\nkeep: x\n");
    expect(result.changes).toEqual([{ path: "a.b", from: 1, to: undefined }]);
  });

  it("set 每次都覆盖，值按字符串写，注释和模板字符串保留", () => {
    const current = [
      "# 入口",
      'domain: "{{ .Values.x }}"',
      "adminWeb:",
      "  image:",
      "    tag: old # 每次 CI 更新",
      "",
    ].join("\n");
    const result = mergeCiValues({
      current,
      base: null,
      incoming: null,
      set: { "adminWeb.image.tag": "input-abc", "busJob.image.tag": "2.4" },
    });
    expect(result.text).toContain("# 入口");
    expect(result.text).toContain('domain: "{{ .Values.x }}"');
    expect(result.text).toContain("tag: input-abc # 每次 CI 更新");
    expect(result.text).toContain('tag: "2.4"');
    expect(result.changes).toEqual([
      { path: "adminWeb.image.tag", from: "old", to: "input-abc", set: true },
      { path: "busJob.image.tag", from: undefined, to: "2.4", set: true },
    ]);
  });

  it("没有变化时返回原文、没有改动", () => {
    const current = "a: 1\n";
    const result = mergeCiValues({
      current,
      base: "a: 1\n",
      incoming: "a: 1\n",
      set: {},
    });
    expect(result.text).toBe(current);
    expect(result.changes).toEqual([]);
  });

  it("路径上原来是标量时换成映射", () => {
    const result = mergeCiValues({
      current: "image: nginx\n",
      base: null,
      incoming: null,
      set: { "image.tag": "1" },
    });
    expect(result.text).toBe('image:\n  tag: "1"\n');
  });

  it("从空的 values 开始", () => {
    const result = mergeCiValues({
      current: "",
      base: null,
      incoming: "a:\n  list: [1, 2]\n",
    });
    expect(result.text).toBe("a:\n  list:\n    - 1\n    - 2\n");
  });
});

describe("parseSetPath", () => {
  it("用 . 分隔，不能有空段和空白", () => {
    expect(parseSetPath("a.b.c")).toEqual(["a", "b", "c"]);
    expect(parseSetPath("a..b")).toBeNull();
    expect(parseSetPath("a b")).toBeNull();
    expect(parseSetPath("")).toBeNull();
  });
});
