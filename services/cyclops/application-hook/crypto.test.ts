import { describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret, timingSafeEqualStrings } from "./crypto";

describe("application hook crypto", () => {
  it("decrypts encrypted secrets with the original application id", () => {
    const encrypted = encryptSecret("sample-app", "secret-value");

    expect(decryptSecret("sample-app", encrypted)).toBe("secret-value");
  });

  it("uses a random nonce for each encryption", () => {
    const first = encryptSecret("sample-app", "secret-value");
    const second = encryptSecret("sample-app", "secret-value");

    expect(first.tokenNonce).not.toBe(second.tokenNonce);
    expect(first.encryptedSecret).not.toBe(second.encryptedSecret);
  });

  it("rejects tampered encrypted data and auth tags", () => {
    const encrypted = encryptSecret("sample-app", "secret-value");

    expect(
      decryptSecret("sample-app", {
        ...encrypted,
        encryptedSecret: Buffer.from("tampered").toString("base64"),
      })
    ).toBeNull();
    expect(
      decryptSecret("sample-app", {
        ...encrypted,
        tokenTag: Buffer.from("tampered").toString("base64"),
      })
    ).toBeNull();
  });

  it("binds encrypted data to the application id through AAD", () => {
    const encrypted = encryptSecret("sample-app", "secret-value");

    expect(decryptSecret("other-app", encrypted)).toBeNull();
  });

  it("compares strings with length and content checks", () => {
    expect(timingSafeEqualStrings("same", "same")).toBe(true);
    expect(timingSafeEqualStrings("same", "diff")).toBe(false);
    expect(timingSafeEqualStrings("same", "same-longer")).toBe(false);
  });
});
