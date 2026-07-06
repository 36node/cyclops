import { notFound } from "next/navigation";

import { getApplication } from "@/lib/fixtures";
import { ApplicationWebHookPanel } from "./application-web-hook-panel";

type Props = { readonly params: Promise<{ readonly appId: string }> };

export default async function ApplicationSettingsWebHookPage({
  params,
}: Props) {
  const { appId } = await params;
  const application = getApplication(appId);
  if (!application) {
    notFound();
  }

  return <ApplicationWebHookPanel appId={application.id} />;
}
