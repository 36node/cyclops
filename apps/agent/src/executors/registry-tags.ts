import { readFile } from "node:fs/promises";

/**
 * 直接问 OCI 仓库一个仓库路径下有哪些标签（helm 没有这个命令）。
 * 只读，只用「拉取」权限；经手的登录信息不进日志和错误信息，错误里只有状态码。
 */

const PAGE_SIZE = 200;
const MAX_PAGES = 10;
const DEFAULT_TIMEOUT_MS = 10_000;
const CHALLENGE_PARAM = /(\w+)="([^"]*)"/g;
const NEXT_LINK = /<([^>]+)>\s*;\s*rel="?next"?/;
const BEARER = /^bearer\s/i;
const BASIC = /^basic\s/i;

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type ListTagsOptions = {
  host: string;
  repository: string;
  /** base64 的「用户名:密码」；没有就匿名 */
  auth?: string;
  plainHttp?: boolean;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
};

/** agent 自己的仓库登录信息（HELM_REGISTRY_CONFIG 指向的文件）里这个仓库的那一条 */
export async function agentRegistryAuth(
  host: string,
  file = process.env.HELM_REGISTRY_CONFIG
): Promise<string | undefined> {
  if (!file) {
    return;
  }
  try {
    const config = JSON.parse(await readFile(file, "utf8")) as {
      auths?: Record<
        string,
        { auth?: string; username?: string; password?: string }
      >;
    };
    const entry = config.auths?.[host];
    if (entry?.auth) {
      return entry.auth;
    }
    return entry?.username && entry.password
      ? Buffer.from(`${entry.username}:${entry.password}`).toString("base64")
      : undefined;
  } catch {
    // 文件没有或者坏了当作没配：错误信息里不能带出内容
    return;
  }
}

function parseChallenge(header: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const match of header.matchAll(CHALLENGE_PARAM)) {
    const [, key, value] = match;
    if (key && value !== undefined) {
      params[key] = value;
    }
  }
  return params;
}

type Session = {
  scheme: string;
  origin: string;
  repository: string;
  auth?: string;
  send: (url: string, header?: string) => Promise<Response>;
};

/** 按仓库的质询换出之后每个请求要带的 Authorization */
async function answerChallenge(
  session: Session,
  challenge: string
): Promise<string | undefined> {
  const basic = session.auth ? `Basic ${session.auth}` : undefined;
  if (BASIC.test(challenge)) {
    return basic;
  }
  const { realm, service, scope } = parseChallenge(challenge);
  // 登录信息只发给同样用加密连接的令牌服务
  if (!(BEARER.test(challenge) && realm?.startsWith(`${session.scheme}://`))) {
    return;
  }
  const tokenUrl = new URL(realm);
  if (service) {
    tokenUrl.searchParams.set("service", service);
  }
  tokenUrl.searchParams.set(
    "scope",
    scope ?? `repository:${session.repository}:pull`
  );
  const response = await session.send(tokenUrl.toString(), basic);
  if (!response.ok) {
    throw new Error(`仓库拒绝登录（${response.status}）`);
  }
  const body = (await response.json()) as {
    token?: unknown;
    access_token?: unknown;
  };
  const token = body.token ?? body.access_token;
  return typeof token === "string" ? `Bearer ${token}` : undefined;
}

/** 下一页只认同一个仓库的地址，登录信息不跟着跳到别处 */
function nextPage(session: Session, response: Response): string | null {
  const next = NEXT_LINK.exec(response.headers.get("link") ?? "")?.[1];
  const url = next ? new URL(next, session.origin).toString() : null;
  return url?.startsWith(`${session.origin}/`) ? url : null;
}

/** 取一页；第一次被要求登录时按质询换出凭据再试一次 */
async function fetchPage(
  session: Session,
  pageUrl: string,
  credential: string | undefined
): Promise<{ response: Response; credential: string | undefined }> {
  const first = await session.send(pageUrl, credential);
  if (first.status !== 401 || credential) {
    return { response: first, credential };
  }
  const answered = await answerChallenge(
    session,
    first.headers.get("www-authenticate") ?? ""
  );
  return {
    response: answered ? await session.send(pageUrl, answered) : first,
    credential: answered,
  };
}

export async function listRegistryTags(
  options: ListTagsOptions
): Promise<string[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const scheme = options.plainHttp ? "http" : "https";
  const deadline = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const session: Session = {
    scheme,
    origin: `${scheme}://${options.host}`,
    repository: options.repository,
    auth: options.auth,
    send: (target, header) =>
      fetchImpl(target, {
        headers: header ? { authorization: header } : {},
        redirect: "error",
        signal: deadline,
      }),
  };

  const tags: string[] = [];
  let credential: string | undefined;
  let url: string | null =
    `${session.origin}/v2/${options.repository}/tags/list?n=${PAGE_SIZE}`;
  for (let page = 0; url && page < MAX_PAGES; page += 1) {
    const result = await fetchPage(session, url, credential);
    credential = result.credential;
    if (!result.response.ok) {
      throw new Error(`读不到版本列表（仓库返回 ${result.response.status}）`);
    }
    const body = (await result.response.json()) as { tags?: unknown };
    const names = Array.isArray(body.tags) ? body.tags : [];
    tags.push(...names.filter((tag): tag is string => typeof tag === "string"));
    url = nextPage(session, result.response);
  }
  return tags;
}
