import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  agentAcl,
  MQTT_TOKEN_TTL_SECONDS,
  serviceAcl,
  signAgentMqttToken,
} from "./mqtt-token";

const decode = (part: string) =>
  JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

describe("MQTT token", () => {
  it("agent 只能订阅自己的指令、发布自己的上报，最后一条拒绝其余", () => {
    const acl = agentAcl("cyclops", "e1");
    expect(acl.at(-1)).toEqual({
      permission: "deny",
      action: "all",
      topic: "#",
    });
    expect(acl).toContainEqual({
      permission: "allow",
      action: "subscribe",
      topic: "cyclops/env/e1/cmd",
    });
    expect(acl).toContainEqual({
      permission: "allow",
      action: "publish",
      topic: "cyclops/env/e1/state/+",
    });
    expect(acl.filter((rule) => rule.permission === "allow")).toHaveLength(5);
    expect(acl.some((rule) => rule.topic.includes("/e2/"))).toBe(false);
  });

  it("cyclops 自己收发这个前缀下的全部 topic", () => {
    expect(serviceAcl("cyclops-wt1")).toEqual([
      { permission: "allow", action: "all", topic: "cyclops-wt1/env/#" },
      { permission: "deny", action: "all", topic: "#" },
    ]);
  });

  it("签出的 token 是 HS256，sub 是 agent 用户名，有效期 25 小时", () => {
    const now = new Date("2026-12-08T00:00:00Z");
    const { token, expiresIn } = signAgentMqttToken({
      secret: "s3cret",
      root: "cyclops",
      envId: "e1",
      now,
    });
    const [header, payload, signature] = token.split(".");
    expect(decode(header ?? "")).toEqual({ alg: "HS256", typ: "JWT" });
    const claims = decode(payload ?? "");
    expect(claims.sub).toBe("agent:e1");
    expect(claims.exp - claims.iat).toBe(MQTT_TOKEN_TTL_SECONDS);
    expect(expiresIn).toBe(MQTT_TOKEN_TTL_SECONDS);
    expect(claims.acl).toEqual(agentAcl("cyclops", "e1"));
    expect(signature).toBe(
      createHmac("sha256", "s3cret")
        .update(`${header}.${payload}`)
        .digest("base64url")
    );
  });
});
