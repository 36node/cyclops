import { env } from "@repo/config";

function buildAuthHeaders(headers?: HeadersInit): Headers {
  const result = new Headers(headers);
  result.set(
    "Authorization",
    `Basic ${btoa(`${env.HARBOR_USERNAME}:${env.HARBOR_PASSWORD}`)}`
  );
  return result;
}

export async function harborFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const url = `${env.HARBOR_ENDPOINT}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: buildAuthHeaders(init?.headers),
  });

  if (!response.ok) {
    throw new Error(
      `Harbor API error: ${response.status} ${response.statusText}`
    );
  }

  return response.json() as Promise<T>;
}

/**
 * 与 harborFetch 行为一致，但 404 返回 null。
 * 用于"读取可能已被并发删除的资源"——例如刚删完最后一个 tag 后再 getArtifact。
 */
export async function harborFetchOrNull<T>(
  path: string,
  init?: RequestInit
): Promise<T | null> {
  const url = `${env.HARBOR_ENDPOINT}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: buildAuthHeaders(init?.headers),
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(
      `Harbor API error: ${response.status} ${response.statusText}`
    );
  }

  return response.json() as Promise<T>;
}

export async function harborFetchPaged<T>(
  path: string,
  init?: RequestInit
): Promise<{ data: T[]; total: number }> {
  const url = `${env.HARBOR_ENDPOINT}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: buildAuthHeaders(init?.headers),
  });

  if (!response.ok) {
    throw new Error(
      `Harbor API error: ${response.status} ${response.statusText}`
    );
  }

  const total = Number(response.headers.get("X-Total-Count") ?? "0");
  const data = (await response.json()) as T[];
  return { data, total };
}

export async function harborDelete(path: string): Promise<void> {
  const url = `${env.HARBOR_ENDPOINT}${path}`;
  const response = await fetch(url, {
    headers: buildAuthHeaders(),
    method: "DELETE",
  });

  if (!response.ok) {
    throw new Error(
      `Harbor API error: ${response.status} ${response.statusText}`
    );
  }
}
