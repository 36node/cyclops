import { env } from "../../packages/config/env";
import { db } from "../../packages/db";
import {
  issueUserToken,
  revokeUserToken,
} from "../../services/deploy/user-token";

const database = new URL(process.env.DATABASE_URL ?? "about:blank");
if (
  env.CYCLOPS_AUTH_MODE !== "local" ||
  !["localhost", "127.0.0.1"].includes(database.hostname) ||
  !/^\/cyclops(?:_[a-z0-9_]+)?$/.test(database.pathname)
) {
  throw new Error("E2E tokens require a local Cyclops database");
}

const viewer = { username: env.LOCAL_USERNAME, isAdmin: true };
const [action, ...args] = process.argv.slice(2);

try {
  if (action === "issue") {
    const { token, summary } = await issueUserToken(viewer, {
      name: "local E2E",
      namespaces: args,
      expiresInDays: 1,
    });
    console.log(`${summary.id}\t${token}`);
  } else if (action === "revoke" && args[0]) {
    await revokeUserToken(viewer, args[0]);
  } else {
    throw new Error("Expected issue [namespace scopes] or revoke <id>");
  }
} finally {
  await db.$disconnect();
}
