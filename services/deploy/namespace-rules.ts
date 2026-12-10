/** 精确令牌范围；空范围仍受账号当前的命名空间访问权限限制。 */
export function tokenAllows(
  scopes: readonly string[],
  cluster: string,
  namespace: string
): boolean {
  if (scopes.length === 0) {
    return true;
  }
  return scopes.includes(`${cluster}/${namespace}`);
}
