import { notFound } from "next/navigation";

import { getApplicationVariablesDetail } from "@/features/application";
import { ApplicationSettingsForm } from "../application-settings-form";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ApplicationSettingsVariablesPageProps = {
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationSettingsVariablesPage({
  params,
}: ApplicationSettingsVariablesPageProps) {
  const { appId } = await params;
  const detail = await getApplicationVariablesDetail(appId);
  if (!detail) {
    notFound();
  }

  return <ApplicationSettingsForm detail={detail} />;
}
