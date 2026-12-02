import { describe, expect, it } from "vitest";

import { addProfileAlias, setValue, toChartVersion } from "./bundle";

describe("setValue", () => {
  it("creates nested paths", () => {
    const values: Record<string, unknown> = { web: { replicas: 1 } };
    setValue(values, "web.image.tag=abc=1");
    expect(values).toEqual({ web: { replicas: 1, image: { tag: "abc=1" } } });
  });

  it("rejects malformed assignments", () => {
    expect(() => setValue({}, "novalue")).toThrow();
  });
});

describe("toChartVersion", () => {
  it("keeps semver and wraps anything else", () => {
    expect(toChartVersion("1.2.3")).toBe("1.2.3");
    expect(toChartVersion("1.2.3-rc.1")).toBe("1.2.3-rc.1");
    expect(toChartVersion("abc123")).toBe("0.0.0-abc123");
    expect(toChartVersion("main_2026")).toBe("0.0.0-main-2026");
  });
});

describe("addProfileAlias", () => {
  it("copies a profile under a new name", () => {
    const profiles = { preview: { values: { replicas: 1 }, env: {} } };
    addProfileAlias(profiles, "pr-123=preview");
    expect(Object.keys(profiles)).toEqual(["preview", "pr-123"]);
    // 记下来源：部署 pr-123 时它的 Secret 从 preview 的复制
    expect(profiles).toMatchObject({ "pr-123": { aliasOf: "preview" } });
  });

  it("keeps an existing profile instead of overwriting it", () => {
    const profiles = {
      preview: { values: { replicas: 1 }, env: {} },
      uat: { values: { replicas: 3 }, env: {} },
    };
    addProfileAlias(profiles, "uat=preview");
    expect(profiles.uat.values).toEqual({ replicas: 3 });
  });

  it("rejects unknown sources and invalid names", () => {
    const profiles = { preview: { values: {}, env: {} } };
    expect(() => addProfileAlias(profiles, "pr-1=nope")).toThrow();
    expect(() => addProfileAlias(profiles, "PR_1=preview")).toThrow();
    expect(() => addProfileAlias(profiles, "broken")).toThrow();
  });
});
