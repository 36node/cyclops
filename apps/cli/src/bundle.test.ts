import { describe, expect, it } from "vitest";

import { setValue, toChartVersion } from "./bundle";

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
