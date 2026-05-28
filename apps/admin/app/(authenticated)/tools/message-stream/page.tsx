import { listMessageStreams } from "@repo/services/tools";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { env } from "@/env";
import { MessageStreamTable } from "./components/data-table";

export const metadata: Metadata = {
  title: "运维管理系统 - 工具 - 消息",
  description: "运维管理系统工具消息页面",
};

export default async function MessagePage() {
  const topics = env.MQTT_TOPICS.split(";")
    .map((t) => t.trim())
    .filter((t) => t);
  const messageStreams = await listMessageStreams(topics, env.NAMESPACE);

  return (
    <>
      <PageHeader title="消息流信息" />
      <MessageStreamTable data={messageStreams} />
    </>
  );
}
