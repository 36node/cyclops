import { beforeAll, describe, expect, it } from "vitest";

import {
  generateSecretKeyPair,
  importSecretPrivateKey,
  openSecret,
  publicKeyFingerprint,
  type SecretContext,
  SecretOpenError,
  sealedSecretSchema,
  sealSecret,
} from "./secret";

const context: SecretContext = {
  envId: "prod",
  appId: "sample-app",
  namespace: "sample-app-prod",
  release: "sample-app-prod",
  name: "DATABASE_URL",
};
const value = "postgres://user:p@ss/库?sslmode=require";
const now = new Date("2026-12-02T10:00:00.000Z");

describe("secret envelope", () => {
  let publicKey: string;
  let privateKey: CryptoKey;
  let otherPrivateKey: CryptoKey;

  beforeAll(async () => {
    const [pair, other] = await Promise.all([
      generateSecretKeyPair(),
      generateSecretKeyPair(),
    ]);
    publicKey = pair.publicKey;
    privateKey = await importSecretPrivateKey(pair.privateKey);
    otherPrivateKey = await importSecretPrivateKey(other.privateKey);
  }, 60_000);

  it("round-trips through JSON: what the browser seals, the agent opens", async () => {
    const sealed = await sealSecret(publicKey, context, value, now);
    const wire = sealedSecretSchema.parse(JSON.parse(JSON.stringify(sealed)));
    expect(JSON.stringify(wire)).not.toContain("p@ss");
    expect(wire.keyId).toBe(await publicKeyFingerprint(publicKey));
    expect(await openSecret(privateKey, context, wire, now)).toBe(value);
  });

  it("does not open under a different cluster, app, target or name", async () => {
    const sealed = await sealSecret(publicKey, context, value, now);
    const moved: SecretContext[] = [
      { ...context, envId: "uat" },
      { ...context, appId: "other-app" },
      { ...context, namespace: "other" },
      { ...context, release: "other" },
      { ...context, name: "API_KEY" },
    ];
    for (const other of moved) {
      await expect(
        openSecret(privateKey, other, sealed, now)
      ).rejects.toBeInstanceOf(SecretOpenError);
    }
  });

  it("does not open with another cluster's key or after tampering", async () => {
    const sealed = await sealSecret(publicKey, context, value, now);
    await expect(
      openSecret(otherPrivateKey, context, sealed, now)
    ).rejects.toBeInstanceOf(SecretOpenError);
    const flipped = sealed.ciphertext.startsWith("A") ? "B" : "A";
    await expect(
      openSecret(
        privateKey,
        context,
        { ...sealed, ciphertext: flipped + sealed.ciphertext.slice(1) },
        now
      )
    ).rejects.toBeInstanceOf(SecretOpenError);
  });

  it("rejects replays: old envelopes and re-dated ones", async () => {
    const sealed = await sealSecret(publicKey, context, value, now);
    const later = new Date(now.getTime() + 11 * 60_000);
    await expect(
      openSecret(privateKey, context, sealed, later)
    ).rejects.toThrow("过期");
    // 把时间改新：时间在附加认证数据里，解不开
    await expect(
      openSecret(
        privateKey,
        context,
        { ...sealed, issuedAt: later.toISOString() },
        later
      )
    ).rejects.toThrow("解不开");
  });

  it("never puts the value in an error message", async () => {
    const sealed = await sealSecret(publicKey, context, value, now);
    const error = await openSecret(otherPrivateKey, context, sealed, now).catch(
      (caught: unknown) => caught
    );
    expect(String(error)).not.toContain("p@ss");
    expect(String(error)).not.toContain(sealed.ciphertext);
  });
});
