import { notFound } from "next/navigation";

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
    return <ApplicationEmptyState application={application} />;
  }

  return <ApplicationServiceList application={application} />;
}
