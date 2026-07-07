import { Button } from "@repo/ui";
import { SettingsIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import type { ApplicationDetail } from "@/features/application";
import { ApplicationDeployButton } from "./application-deploy-button";
import { ApplicationPlaybookTaskNotifier } from "./application-playbook-task-notifier";
import gearImg from "./gear.png";

export function ApplicationEmptyState({
  application,
}: {
  application: ApplicationDetail;
}) {
  return (
    <div>
      <ApplicationPlaybookTaskNotifier deployTask={application.deployTask} />
      <div className="flex h-9 items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-base leading-6">
            {application.name}
          </h1>
          <Link
            aria-label="应用设置"
            className="text-muted-foreground hover:text-foreground"
            href={`/applications/${application.id}/settings/variables`}
          >
            <SettingsIcon className="size-4" />
          </Link>
        </div>
      </div>
      <div className="flex min-h-[calc(100svh-180px)] items-center justify-center">
        <div className="flex w-[350px] flex-col items-center text-center">
          <div className="mb-8">
            <Image alt="no-deploy" height={160} src={gearImg} width={160} />
          </div>
          <h2 className="font-semibold text-2xl text-foreground">暂未部署</h2>
          <p className="mt-2 text-muted-foreground text-sm">
            请点击下方按钮部署应用
          </p>
          <div className="mt-6 flex w-full flex-col gap-4">
            <ApplicationDeployButton
              appId={application.id}
              applicationName={application.name}
              className="h-9 w-full"
              deployTask={application.deployTask}
              mode="deploy"
            />
            <Button
              asChild
              className="h-9 w-full"
              type="button"
              variant="outline"
            >
              <Link href={`/applications/${application.id}/settings/variables`}>
                配置应用
              </Link>
            </Button>
          </div>
          <span className="sr-only">{application.name}</span>
        </div>
      </div>
    </div>
  );
}
