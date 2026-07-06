import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { applicationConfigs } from "@/lib/fixtures";
import { ApplicationConfigTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "设计演练场 - 设置 - 应用设置",
  description: "运维管理系统应用配置维护页面（模拟数据）",
};

export default function ApplicationSettingsPage() {
  return (
    <>
      <PageHeader
        subTitle="维护应用的命名空间、目标集群和站点剧本目录"
        title="应用设置"
      />
      <ApplicationConfigTable initialData={applicationConfigs} />
    </>
  );
}
