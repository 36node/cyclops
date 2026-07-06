import { notFound } from "next/navigation";

import { getApplication, getApplicationVariables } from "@/lib/fixtures";
import { ApplicationSettingsForm } from "../application-settings-form";

type ApplicationSettingsVariablesPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationSettingsVariablesPage({
  params,
}: ApplicationSettingsVariablesPageProps) {
  const { appId } = await params;
  const application = getApplication(appId);
  if (!application) {
    notFound();
  }

  return (
    <ApplicationSettingsForm
      appId={application.id}
      applicationName={application.name}
      variables={getApplicationVariables(appId)}
    />
  );
}
