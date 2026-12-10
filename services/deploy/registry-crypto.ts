import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { env } from "@repo/config";
import z from "zod";

import { SecretInvalidError } from "./errors";

const envelopeSchema = z.object({
  key: z.string(),
  nonce: z.string(),
  tag: z.string(),
  data: z.string(),
});

function keyFor(id: string): Buffer {
  try {
    const keys = z
      .record(z.string(), z.string())
      .parse(JSON.parse(env.REGISTRY_CREDENTIAL_KEYS ?? "{}"));
    const key = Buffer.from(keys[id] ?? "", "base64");
    if (key.length !== 32) {
      throw new Error("Invalid encryption key length");
    }
    return key;
  } catch {
    throw new SecretInvalidError(
      "仓库凭证加密密钥未配置或不可用，请联系管理员"
    );
  }
}

const context = (id: string, owner: string) =>
  Buffer.from(JSON.stringify(["cyclops-registry-v1", id, owner]));

export function encryptRegistryPassword(
  id: string,
  owner: string,
  password: string
): string {
  const key = env.REGISTRY_CREDENTIAL_ACTIVE_KEY;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(key), nonce);
  cipher.setAAD(context(id, owner));
  const data = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return JSON.stringify({
    key,
    nonce: nonce.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  });
}

export function decryptRegistryPassword(
  id: string,
  owner: string,
  ciphertext: string
): string {
  try {
    const value = envelopeSchema.parse(JSON.parse(ciphertext));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFor(value.key),
      Buffer.from(value.nonce, "base64")
    );
    decipher.setAAD(context(id, owner));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(value.data, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretInvalidError("仓库凭证解密失败，请检查密钥或重新录入");
  }
}
