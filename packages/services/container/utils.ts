import { env } from "../env";

export async function harborFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const url = `${env.HARBOR_BASE_URL}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Basic ${btoa(`${env.HARBOR_USERNAME}:${env.HARBOR_PASSWORD}`)}`,
      ...init?.headers,
    },
  });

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
  const url = `${env.HARBOR_BASE_URL}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Basic ${btoa(`${env.HARBOR_USERNAME}:${env.HARBOR_PASSWORD}`)}`,
      ...init?.headers,
    },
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
