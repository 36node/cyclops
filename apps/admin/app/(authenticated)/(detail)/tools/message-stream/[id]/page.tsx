import { getMessageStreamConfigById, listMessages } from "@repo/services/tools";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { env } from "@/env";
import { MessageDetailTable } from "./components/data-table";

type MessageDetailPageProps = {
  readonly params: Promise<{
    readonly id: string;
  }>;
};

export default async function MessageDetailPage({
  params,
}: MessageDetailPageProps) {
  const { id } = await params;
  const config = await getMessageStreamConfigById(id);

  if (!config) {
    notFound();
  }

  const messages = await listMessages(config.topic, env.NAMESPACE);

  return (
    <div>
      <PageHeader
        back
        backClassName="text-muted-foreground"
        title={`${config.name ?? config.topic}的消息信息`}
      />
      <MessageDetailTable
        data={messages}
        keyFields={config.keyFields ?? []}
        summaryFields={config.summaryFields ?? []}
      />
    </div>
  );
}
