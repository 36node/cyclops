import "dotenv/config";

import { db } from "../cyclops/db";

type ApplicationHookRow = { applicationId: string; updatedAt: Date };
type TableExistsRow = { name: string | null };

async function applicationHookTableExists() {
  const [row] = await db.$queryRaw<TableExistsRow[]>`
    SELECT to_regclass('public."ApplicationHook"')::text AS name
  `;
  return !!row?.name;
}

async function fetchRows(): Promise<ApplicationHookRow[]> {
  if (!(await applicationHookTableExists())) {
    return [];
  }

  return db.$queryRaw<ApplicationHookRow[]>`
    SELECT "applicationId", "updated_at" AS "updatedAt"
    FROM "ApplicationHook"
    ORDER BY "applicationId" ASC
  `;
}

async function prepareLegacyTableForSchemaPush() {
  if (!(await applicationHookTableExists())) {
    return 0;
  }

  await db.$executeRaw`
    ALTER TABLE "ApplicationHook"
    DROP CONSTRAINT IF EXISTS "ApplicationHook_token_key"
  `;
  return db.$executeRaw`DELETE FROM "ApplicationHook"`;
}

async function main() {
  const rows = await fetchRows();

  console.log(`Found ${rows.length} ApplicationHook row(s):`);
  for (const row of rows) {
    console.log(
      ` - ${row.applicationId} (updated ${row.updatedAt.toISOString()})`
    );
  }

  if (rows.length === 0 && !process.argv.includes("--yes")) {
    console.log(
      "\nNo hook rows found. Re-run with `-- --yes` if you still need to drop legacy constraints before applying the new schema."
    );
    return;
  }

  if (!process.argv.includes("--yes")) {
    console.log(
      "\nDry run only (default). Re-run with `-- --yes` to actually delete these rows before applying the new schema."
    );
    return;
  }

  const deletedCount = await prepareLegacyTableForSchemaPush();
  console.log(
    `Deleted ${deletedCount} row(s) and dropped the legacy token unique constraint if it existed. Existing webhook URLs are now invalid; visit each application's "设置 → web-hook" page (or click 重新生成) to mint a new one.`
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
