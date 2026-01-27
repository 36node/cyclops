import { inspect } from "node:util";

import { database } from "@repo/database";
import type { Metadata } from "next";

import { Header } from "./components/header";

const title = "Acme Inc";
const description = "My application.";

export const metadata: Metadata = {
  title,
  description,
};

const App = async () => {
  let pages: Awaited<ReturnType<typeof database.page.findMany>>;
  try {
    pages = await database.page.findMany();
  } catch (error) {
    // Make the root cause visible in the dev server output instead of `Error: [object Object]`.
    console.error("[/ authenticated] database.page.findMany failed:", error);
    throw new Error(
      `database.page.findMany failed: ${inspect(error, { depth: 5 })}`
    );
  }

  return (
    <>
      <Header page="Data Fetching" pages={["Building Your Application"]} />
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
        <div className="grid auto-rows-min gap-4 md:grid-cols-3">
          {pages.map((page) => (
            <div className="aspect-video rounded-xl bg-muted/50" key={page.id}>
              {page.name}
            </div>
          ))}
        </div>
        <div className="min-h-screen flex-1 rounded-xl bg-muted/50 md:min-h-min" />
      </div>
    </>
  );
};

export default App;
