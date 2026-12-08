import "server-only";

import {
  constants,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  privateDecrypt,
} from "node:crypto";

import errorLib from "@repo/lib/error";

import { env } from "../env";
import {
  INVALID_PASSWORD_CIPHERTEXT,
  PASSWORD_CIPHERTEXT_PREFIX,
} from "./password-transport.constants";

const { ServiceError } = errorLib;

const BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

let cachedPrivateKey: KeyObject | undefined;
let cachedPublicKey: string | undefined;

function createInvalidPasswordCiphertextError() {
  return new ServiceError(INVALID_PASSWORD_CIPHERTEXT);
}

function getPrivateKey(): KeyObject {
  try {
    cachedPrivateKey ??= createPrivateKey(env.PASSWORD_RSA_PRIVATE_KEY);
    return cachedPrivateKey;
  } catch {
    throw createInvalidPasswordCiphertextError();
  }
}

/** 登录页给浏览器的公钥：配置了就用配置的，否则由私钥算出，两者总是一对 */
export function getPasswordPublicKey(): string {
  cachedPublicKey ??=
    env.PASSWORD_RSA_PUBLIC_KEY ??
    createPublicKey(getPrivateKey())
      .export({ type: "spki", format: "pem" })
      .toString();
  return cachedPublicKey;
}

function decodeCiphertext(value: string): Buffer {
  if (!value.startsWith(PASSWORD_CIPHERTEXT_PREFIX)) {
    throw createInvalidPasswordCiphertextError();
  }

  const base64 = value.slice(PASSWORD_CIPHERTEXT_PREFIX.length);
  if (!(base64 && BASE64_RE.test(base64))) {
    throw createInvalidPasswordCiphertextError();
  }

  return Buffer.from(base64, "base64");
}

export function decryptPassword(value: string): string {
  try {
    const plaintext = privateDecrypt(
      {
        key: getPrivateKey(),
        oaepHash: "sha256",
        padding: constants.RSA_PKCS1_OAEP_PADDING,
      },
      decodeCiphertext(value)
    );

    return plaintext.toString("utf8");
  } catch (error) {
    if (error instanceof ServiceError) {
      throw error;
    }
    throw createInvalidPasswordCiphertextError();
  }
}

export async function decryptPasswordFields<
  T extends Record<string, unknown>,
  K extends keyof T,
>(data: T, ...fields: K[]): Promise<T> {
  const updates = await Promise.all(
    fields.map((field) => {
      const value = data[field];
      if (typeof value !== "string") {
        throw createInvalidPasswordCiphertextError();
      }
      return [field, decryptPassword(value)] as const;
    })
  );

  return {
    ...data,
    ...Object.fromEntries(updates),
  };
}
