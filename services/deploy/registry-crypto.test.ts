import { beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({
  REGISTRY_CREDENTIAL_KEYS: "",
  REGISTRY_CREDENTIAL_ACTIVE_KEY: "v1",
}));
vi.mock("@repo/config", () => ({ env: config }));

import {
  decryptRegistryPassword,
  encryptRegistryPassword,
} from "./registry-crypto";

const key = Buffer.alloc(32, 7).toString("base64");
beforeEach(() => {
  config.REGISTRY_CREDENTIAL_KEYS = JSON.stringify({ v1: key });
  config.REGISTRY_CREDENTIAL_ACTIVE_KEY = "v1";
});

describe("registry credential encryption", () => {
  it("随机 nonce，加密后可还原且密文不包含密码", () => {
    const first = encryptRegistryPassword("id", "alice", "secret-password");
    expect(first).not.toContain("secret-password");
    expect(first).not.toBe(
      encryptRegistryPassword("id", "alice", "secret-password")
    );
    expect(decryptRegistryPassword("id", "alice", first)).toBe(
      "secret-password"
    );
  });
  it("密文不能跨账号或记录挪用，篡改拒绝", () => {
    const sealed = encryptRegistryPassword("id", "alice", "secret-password");
    expect(() => decryptRegistryPassword("other", "alice", sealed)).toThrow(
      "解密失败"
    );
    expect(() => decryptRegistryPassword("id", "bob", sealed)).toThrow(
      "解密失败"
    );
    const broken = JSON.parse(sealed) as Record<string, string>;
    broken.data = Buffer.from("tampered").toString("base64");
    expect(() =>
      decryptRegistryPassword("id", "alice", JSON.stringify(broken))
    ).toThrow("解密失败");
  });
  it("轮换后可读旧密文，缺少密钥时拒绝", () => {
    const old = encryptRegistryPassword("id", "alice", "secret-password");
    config.REGISTRY_CREDENTIAL_KEYS = JSON.stringify({
      v1: key,
      v2: Buffer.alloc(32, 8).toString("base64"),
    });
    config.REGISTRY_CREDENTIAL_ACTIVE_KEY = "v2";
    expect(decryptRegistryPassword("id", "alice", old)).toBe("secret-password");
    const next = encryptRegistryPassword("id", "alice", "secret-password");
    expect(JSON.parse(next).key).toBe("v2");
    config.REGISTRY_CREDENTIAL_KEYS = "{}";
    expect(() =>
      encryptRegistryPassword("id", "alice", "secret-password")
    ).toThrow("密钥");
    expect(() => decryptRegistryPassword("id", "alice", old)).toThrow(
      "解密失败"
    );
  });
});
