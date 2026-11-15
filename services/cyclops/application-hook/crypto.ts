import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import { env } from "@repo/config";

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;

export type EncryptedSecret = {
  encryptedSecret: string;
  tokenNonce: string;
  tokenTag: string;
};

let cachedKey: Buffer | undefined;

function getEncryptionKey(): Buffer {
  cachedKey ??= createHash("sha256")
    .update(env.WEBHOOK_TOKEN_ENCRYPTION_KEY)
    .digest();
  return cachedKey;
}

export function encryptSecret(
  applicationId: string,
  secret: string
): EncryptedSecret {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, getEncryptionKey(), nonce);
  cipher.setAAD(Buffer.from(applicationId, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);

  return {
    encryptedSecret: ciphertext.toString("base64"),
    tokenNonce: nonce.toString("base64"),
    tokenTag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptSecret(
  applicationId: string,
  data: EncryptedSecret
): string | null {
  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      getEncryptionKey(),
      Buffer.from(data.tokenNonce, "base64")
    );
    decipher.setAAD(Buffer.from(applicationId, "utf8"));
    decipher.setAuthTag(Buffer.from(data.tokenTag, "base64"));

    return Buffer.concat([
      decipher.update(Buffer.from(data.encryptedSecret, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
