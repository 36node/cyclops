import z from "zod";

/**
 * 应用 Secret 的加密格式（ADR-0003 第 4 条）。
 *
 * 值在录入的地方（浏览器，或 CLI / 测试脚本）用目标集群的公钥加密，
 * 只有那个集群的 agent 能解开。cyclops 只转发密文，不保存。
 *
 * 只用 WebCrypto（浏览器和 Node 都内置），这个文件不能依赖 Node 专有的模块：
 * admin 的客户端组件直接引用它。
 *
 * 每个变量一个信封：随机的 AES-256-GCM 密钥加密值，再用集群的 RSA-OAEP 公钥加密这把密钥。
 * 集群、应用、namespace、release、变量名和录入时间作为附加认证数据：
 * 密文被挪到别的目标或别的变量名下、或者被改了时间，agent 都解不开。
 */

/** 变量名同时是环境变量名和 K8s Secret 的 key */
export const secretNameSchema = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]{0,127}$/,
    "变量名只能包含字母、数字和下划线，且不能以数字开头"
  );

/** 单个值的上限（字节）。K8s Secret 整体不能超过 1MiB */
export const MAX_SECRET_BYTES = 64 * 1024;

/** 信封的有效期：agent 不接受更早录入的密文，防止旧密文被重放来把值改回去 */
export const SECRET_MAX_AGE_MS = 10 * 60_000;
/** 允许录入方的时钟比 agent 快这么多 */
const SECRET_MAX_SKEW_MS = 2 * 60_000;

const base64Schema = z.string().regex(/^[A-Za-z0-9+/]+=*$/);

export const sealedSecretSchema = z.object({
  v: z.literal(1),
  /** 加密时用的集群公钥的指纹。agent 的密钥换过之后可以据此给出明确的错误 */
  keyId: z.string().min(1),
  issuedAt: z.iso.datetime(),
  wrappedKey: base64Schema,
  iv: base64Schema,
  /** 最多约 64KiB 明文对应的 base64 */
  ciphertext: base64Schema.max(120_000),
});
export type SealedSecret = z.infer<typeof sealedSecretSchema>;

/** 这个值是给谁的。两边各自从自己知道的信息里算出来，不随密文传递 */
export type SecretContext = {
  envId: string;
  appId: string;
  namespace: string;
  release: string;
  name: string;
};

export class SecretOpenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretOpenError";
  }
}

const RSA_PARAMS = { name: "RSA-OAEP", hash: "SHA-256" } as const;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new TextEncoder().encode(text));
}

function additionalData(
  context: SecretContext,
  issuedAt: string
): Uint8Array<ArrayBuffer> {
  return utf8(
    JSON.stringify([
      "cyclops-secret",
      1,
      context.envId,
      context.appId,
      context.namespace,
      context.release,
      context.name,
      issuedAt,
    ])
  );
}

/** 公钥（SPKI，base64）的指纹：SHA-256 的十六进制。界面和 agent 日志都显示它，接入集群时人工核对 */
export async function publicKeyFingerprint(publicKey: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", fromBase64(publicKey));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** 生成集群的密钥对。公钥是 SPKI、私钥是 PKCS#8，都用 base64 表示 */
export async function generateSecretKeyPair(): Promise<{
  publicKey: string;
  privateKey: string;
}> {
  const pair = await crypto.subtle.generateKey(
    {
      ...RSA_PARAMS,
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    true,
    ["encrypt", "decrypt"]
  );
  const [publicKey, privateKey] = await Promise.all([
    crypto.subtle.exportKey("spki", pair.publicKey),
    crypto.subtle.exportKey("pkcs8", pair.privateKey),
  ]);
  return {
    publicKey: toBase64(new Uint8Array(publicKey)),
    privateKey: toBase64(new Uint8Array(privateKey)),
  };
}

/** 用集群公钥加密一个值。在录入的地方调用（浏览器），明文不离开调用方 */
export async function sealSecret(
  publicKey: string,
  context: SecretContext,
  value: string,
  now: Date = new Date()
): Promise<SealedSecret> {
  const plaintext = utf8(value);
  if (plaintext.length > MAX_SECRET_BYTES) {
    throw new Error(`值太大（上限 ${MAX_SECRET_BYTES} 字节）`);
  }
  const issuedAt = now.toISOString();
  const rsaKey = await crypto.subtle.importKey(
    "spki",
    fromBase64(publicKey),
    RSA_PARAMS,
    false,
    ["encrypt"]
  );
  const aesKey = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt"]
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const [ciphertext, rawKey] = await Promise.all([
    crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: additionalData(context, issuedAt),
      },
      aesKey,
      plaintext
    ),
    crypto.subtle.exportKey("raw", aesKey),
  ]);
  const wrappedKey = await crypto.subtle.encrypt(RSA_PARAMS, rsaKey, rawKey);
  return {
    v: 1,
    keyId: await publicKeyFingerprint(publicKey),
    issuedAt,
    wrappedKey: toBase64(new Uint8Array(wrappedKey)),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

/** agent 用：导入自己的私钥（PKCS#8，base64） */
export function importSecretPrivateKey(privateKey: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "pkcs8",
    fromBase64(privateKey),
    RSA_PARAMS,
    false,
    ["decrypt"]
  );
}

/**
 * agent 用：解开一个信封。context 由 agent 按指令里的目标自己算，
 * 所以给别的目标、别的变量名加密的密文在这里解不开。错误信息里不带任何密文或明文。
 */
export async function openSecret(
  privateKey: CryptoKey,
  context: SecretContext,
  sealed: SealedSecret,
  now: Date = new Date()
): Promise<string> {
  const age = now.getTime() - new Date(sealed.issuedAt).getTime();
  if (age > SECRET_MAX_AGE_MS || age < -SECRET_MAX_SKEW_MS) {
    throw new SecretOpenError(
      `${context.name} 的密文已过期或时间不对（录入方和集群的时钟相差太大），请重新录入`
    );
  }
  try {
    const rawKey = await crypto.subtle.decrypt(
      RSA_PARAMS,
      privateKey,
      fromBase64(sealed.wrappedKey)
    );
    const aesKey = await crypto.subtle.importKey(
      "raw",
      rawKey,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64(sealed.iv),
        additionalData: additionalData(context, sealed.issuedAt),
      },
      aesKey,
      fromBase64(sealed.ciphertext)
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    throw new SecretOpenError(
      `${context.name} 解不开：不是用这个集群当前的公钥、为这个目标加密的`
    );
  }
}
