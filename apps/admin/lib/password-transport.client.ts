import { PASSWORD_CIPHERTEXT_PREFIX } from "./password-transport.constants";

const PUBLIC_KEY_PEM_RE =
  /-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s+/g;

type ForgeModule = typeof import("node-forge");

function pemToDerBuffer(publicKey: string): ArrayBuffer {
  const derBase64 = publicKey.replace(PUBLIC_KEY_PEM_RE, "");
  const der = atob(derBase64);
  const bytes = Uint8Array.from(der, (char) => char.charCodeAt(0));
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  );
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return btoa(String.fromCharCode(...bytes));
}

function hasWebCryptoSubtle(): boolean {
  return Boolean(
    globalThis.crypto?.subtle &&
      typeof globalThis.crypto.subtle.importKey === "function" &&
      typeof globalThis.crypto.subtle.encrypt === "function"
  );
}

function resolveForgeModule(module: ForgeModule): ForgeModule {
  return (module as ForgeModule & { default?: ForgeModule }).default ?? module;
}

async function encryptWithWebCrypto(
  plaintext: string,
  publicKey: string
): Promise<string> {
  const importedKey = await crypto.subtle.importKey(
    "spki",
    pemToDerBuffer(publicKey),
    {
      name: "RSA-OAEP",
      hash: "SHA-256",
    },
    false,
    ["encrypt"]
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "RSA-OAEP" },
    importedKey,
    new TextEncoder().encode(plaintext)
  );

  return `${PASSWORD_CIPHERTEXT_PREFIX}${toBase64(ciphertext)}`;
}

async function encryptWithForge(
  plaintext: string,
  publicKey: string
): Promise<string> {
  const forge = resolveForgeModule(await import("node-forge"));
  const importedKey = forge.pki.publicKeyFromPem(publicKey);
  const ciphertext = importedKey.encrypt(
    forge.util.encodeUtf8(plaintext),
    "RSA-OAEP",
    {
      md: forge.md.sha256.create(),
      mgf1: {
        md: forge.md.sha256.create(),
      },
    }
  );

  return `${PASSWORD_CIPHERTEXT_PREFIX}${forge.util.encode64(ciphertext)}`;
}

export function encryptPassword(
  plaintext: string,
  publicKey: string
): Promise<string> {
  if (hasWebCryptoSubtle()) {
    return encryptWithWebCrypto(plaintext, publicKey);
  }

  return encryptWithForge(plaintext, publicKey);
}
