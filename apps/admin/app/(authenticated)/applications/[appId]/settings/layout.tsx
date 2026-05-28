import { NavBar } from "@repo/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { getApplicationVariablesDetail } from "@/features/application";

type LayoutProps = {
  readonly children: ReactNode;
  readonly params: Promise<{
    readonly appId: string;
  }>;
};

export default async function ApplicationSettingsLayout({
  children,
  params,
}: LayoutProps) {
  const { appId } = await params;
  const detail = await getApplicationVariablesDetail(appId);
  if (!detail) {
    notFound();
  }

  return (
    <div className="flex h-[calc(100svh-113px)] min-h-0 flex-col gap-6 overflow-hidden">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-semibold text-base leading-6">
          {detail.applicationName} 的应用设置
        </h1>
        <Link
          className="text-muted-foreground text-sm hover:text-foreground"
          href={`/applications/${detail.site}`}
        >
          返回
        </Link>
      </div>

      <NavBar
        className="max-h-[34px] flex-auto [&_a]:h-6 [&_a]:focus:font-semibold [&_li]:h-6 [&_ul]:p-[5px]"
        routes={[
          {
            href: `/applications/${detail.site}/settings/variables`,
            title: "变量",
          },
          {
            href: `/applications/${detail.site}/settings/web-hook`,
            title: "web-hook",
          },
        ]}
      />

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {children}
      </div>
    </div>
  );
}
