import { notFound } from "next/navigation";

import { getApplication } from "@/lib/fixtures";
import { ApplicationDetailMock } from "./components/application-detail-mock";

type ApplicationPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationPage({
  params,
}: ApplicationPageProps) {
  const { appId } = await params;
  const application = getApplication(appId);

  if (!application) {
    notFound();
  }

  return <ApplicationDetailMock application={application} />;
}
