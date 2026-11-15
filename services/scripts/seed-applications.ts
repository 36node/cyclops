import "dotenv/config";

import { seedApplicationsFromConfigFile } from "../cyclops/application/seed";

async function main() {
  const { applications, configPath } = await seedApplicationsFromConfigFile(
    process.argv[2]
  );

  console.log(
    `Seeded ${applications.length} applications from ${configPath}: ${applications
      .map((application) => application.id)
      .join(", ")}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
