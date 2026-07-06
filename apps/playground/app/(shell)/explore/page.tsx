import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui";
import { CompassIcon } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = {
  title: "设计演练场 - 探索",
  description: "探索板块占位页面（设计中）",
};

export default function ExplorePage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader subTitle="新板块设计实验区" title="探索" />
      <Empty className="flex-1 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CompassIcon />
          </EmptyMedia>
          <EmptyTitle>探索板块设计中</EmptyTitle>
          <EmptyDescription>
            这里是"探索"侧边栏的占位页面，用于承载后续的设计实验。
            新的页面提案可以先在演练场中落地为可交互的设计稿，评审通过后再迁移到
            admin 应用。
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}
