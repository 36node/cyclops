import { Button } from "@repo/ui";
import { SettingsIcon } from "lucide-react";
import Image from "next/image";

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
      <div className="flex h-9 items-center gap-2">
        <h1 className="font-semibold text-base leading-6">
          {application.name}
        </h1>
        <SettingsIcon className="size-4 text-muted-foreground" />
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
              applicationName={application.name}
              className="h-9 w-full"
              deployTask={application.deployTask}
              mode="deploy"
              site={application.site}
            />
            <Button className="h-9 w-full" type="button" variant="outline">
              配置应用
            </Button>
          </div>
          <span className="sr-only">{application.name}</span>
        </div>
      </div>
    </div>
  );
}
