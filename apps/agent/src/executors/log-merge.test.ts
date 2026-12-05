import { describe, expect, it } from "vitest";

import { mergeByTime, timestampNs } from "./log-merge";

describe("timestampNs", () => {
  it("reads fractions of any length and zone offsets", () => {
    expect(timestampNs("2026-12-05T10:00:00Z a")).toBe(
      timestampNs("2026-12-05T18:00:00.000+08:00 a")
    );
    const short = timestampNs("2026-12-05T10:00:00.5Z a");
    const long = timestampNs("2026-12-05T10:00:00.123456789Z a");
    expect(short).not.toBeNull();
    expect(long).not.toBeNull();
    expect((short ?? 0n) > (long ?? 0n)).toBe(true);
  });

  it("returns null for a line without a timestamp", () => {
    expect(timestampNs("    at Object.get (file.js:1:2)")).toBeNull();
  });
});

describe("mergeByTime", () => {
  it("interleaves instances by time and prefixes the instance name", () => {
    const merged = mergeByTime(
      [
        {
          name: "web-1",
          lines: ["2026-12-05T10:00:01Z one", "2026-12-05T10:00:03Z three"],
        },
        { name: "db-0", lines: ["2026-12-05T10:00:02.5Z two"] },
      ],
      10
    );
    expect(merged).toEqual([
      "[web-1] 2026-12-05T10:00:01Z one",
      "[db-0] 2026-12-05T10:00:02.5Z two",
      "[web-1] 2026-12-05T10:00:03Z three",
    ]);
  });

  it("keeps only the newest lines across all instances", () => {
    const merged = mergeByTime(
      [
        {
          name: "a",
          lines: ["2026-12-05T10:00:01Z a1", "2026-12-05T10:00:04Z a2"],
        },
        {
          name: "b",
          lines: ["2026-12-05T10:00:02Z b1", "2026-12-05T10:00:03Z b2"],
        },
      ],
      2
    );
    expect(merged).toEqual([
      "[b] 2026-12-05T10:00:03Z b2",
      "[a] 2026-12-05T10:00:04Z a2",
    ]);
  });

  it("keeps a line without a timestamp right after the line before it", () => {
    const merged = mergeByTime(
      [
        { name: "a", lines: ["2026-12-05T10:00:01Z boom", "  at stack"] },
        { name: "b", lines: ["2026-12-05T10:00:02Z later"] },
      ],
      10
    );
    expect(merged).toEqual([
      "[a] 2026-12-05T10:00:01Z boom",
      "[a]   at stack",
      "[b] 2026-12-05T10:00:02Z later",
    ]);
  });
});
