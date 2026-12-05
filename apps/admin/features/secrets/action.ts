"use server";

import {
  deleteRegistryCredential,
  deleteSharedSecret,
  ensureDeployListener,
  getNamespaceSecrets,
  type NamespaceScope,
  setRegistryCredential,
  setSharedSecrets,
} from "@repo/services/deploy";

import { createAction } from "@/lib/action";
import { requireViewer } from "@/lib/viewer";

/**
 * 命名空间级的 Secret：仓库凭证和共享 Secrets。权限（能不能用这个命名空间）在 services 里查。
 * 提交上来的值都是浏览器里用集群公钥加密过的密文，这里解不开，也不保存。
 */

export const getNamespaceSecretsAction = createAction(
  async (scope: NamespaceScope) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await getNamespaceSecrets(viewer, scope);
  }
);

export const setRegistryCredentialAction = createAction(
  async (input: {
    scope: NamespaceScope;
    host: string;
    username: string;
    sealed: unknown;
  }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    const { scope, ...credential } = input;
    return await setRegistryCredential(viewer, scope, credential);
  }
);

export const deleteRegistryCredentialAction = createAction(
  async (input: { scope: NamespaceScope; host: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await deleteRegistryCredential(viewer, input.scope, input.host);
  }
);

export const setSharedSecretsAction = createAction(
  async (input: {
    scope: NamespaceScope;
    items: { name: string; sealed: unknown }[];
  }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await setSharedSecrets(viewer, input.scope, input.items);
  }
);

export const deleteSharedSecretAction = createAction(
  async (input: { scope: NamespaceScope; name: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await deleteSharedSecret(viewer, input.scope, input.name);
  }
);
