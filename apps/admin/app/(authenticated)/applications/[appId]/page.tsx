import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { env } from "@/env";
import { getApplicationDetail } from "@/features/application";
import { ApplicationEmptyState } from "./components/application-empty-state";
import { ApplicationServiceList } from "./components/application-service-list";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ApplicationPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId: site } = await params;
  const application = await getApplicationDetail(site);

  if (!application) {
    notFound();
  }

  if (!application.isDeployed) {
    return (
      <>
        <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
        <ApplicationEmptyState application={application} />
      </>
    );
  }

  return (
    <>
      <AutoRefresh intervalMs={env.APPLICATION_REFRESH_MS} />
      <ApplicationServiceList application={application} />
    </>
  );
}
