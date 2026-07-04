import { notFound } from "next/navigation";

import {
  buildHookActionPath,
  getApplicationVariablesDetail,
  getOrCreateApplicationHook,
} from "@/features/application";
import { resolveAbsoluteWebhookUrl } from "@/lib/webhook-url";
import { ApplicationWebHookPanel } from "./application-web-hook-panel";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Props = { readonly params: Promise<{ readonly appId: string }> };

export default async function ApplicationSettingsWebHookPage({
  params,
}: Props) {
  const { appId } = await params;
  const detail = await getApplicationVariablesDetail(appId);
  if (!detail) {
    notFound();
  }

  const hook = await getOrCreateApplicationHook(detail.id);
  const [deployUrl, uninstallUrl] = await Promise.all([
    resolveAbsoluteWebhookUrl(buildHookActionPath(hook.token, "deploy")),
    resolveAbsoluteWebhookUrl(buildHookActionPath(hook.token, "uninstall")),
  ]);

  return (
    <ApplicationWebHookPanel
      appId={detail.id}
      deployUrl={deployUrl}
      uninstallUrl={uninstallUrl}
    />
  );
}
