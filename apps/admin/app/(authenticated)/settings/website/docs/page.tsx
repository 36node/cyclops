"use client";

import {
  SideTabs,
  SideTabsContent,
  SideTabsList,
  SideTabsNav,
  SideTabsTrigger,
} from "@repo/ui/components/side-tabs";

export default function WebsiteDocsPage() {
  return (
    <div className="space-y-4">
      {/* 头部标题和描述 */}
      <div>
        <h2 className="font-semibold text-lg">文档</h2>
        <p className="text-muted-foreground text-sm">
          管理员可以配置隐私政策、用户协议等文档内容
        </p>
      </div>

      {/* SideTabs 布局 */}
      <SideTabs defaultValue="privacy-policy">
        <SideTabsNav width={200}>
          <SideTabsList>
            <SideTabsTrigger value="privacy-policy">隐私政策</SideTabsTrigger>
            <SideTabsTrigger value="user-agreement">用户协议</SideTabsTrigger>
            <SideTabsTrigger value="privacy-policy-en">
              Privacy Policy
            </SideTabsTrigger>
            <SideTabsTrigger value="user-agreement-en">
              User Agreement
            </SideTabsTrigger>
            <SideTabsTrigger value="privacy-policy-old">
              隐私政策（旧）
            </SideTabsTrigger>
            <SideTabsTrigger value="user-agreement-old">
              用户协议（旧）
            </SideTabsTrigger>
          </SideTabsList>
        </SideTabsNav>

        <SideTabsContent value="privacy-policy">
          <h3 className="mb-2 font-semibold text-lg">隐私政策</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            编辑中文版隐私政策内容
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="请输入隐私政策内容..."
          />
        </SideTabsContent>

        <SideTabsContent value="user-agreement">
          <h3 className="mb-2 font-semibold text-lg">用户协议</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            编辑中文版用户协议内容
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="请输入用户协议内容..."
          />
        </SideTabsContent>

        <SideTabsContent value="privacy-policy-en">
          <h3 className="mb-2 font-semibold text-lg">Privacy Policy</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            Edit English version of Privacy Policy
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="Enter Privacy Policy content..."
          />
        </SideTabsContent>

        <SideTabsContent value="user-agreement-en">
          <h3 className="mb-2 font-semibold text-lg">User Agreement</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            Edit English version of User Agreement
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="Enter User Agreement content..."
          />
        </SideTabsContent>

        <SideTabsContent value="privacy-policy-old">
          <h3 className="mb-2 font-semibold text-lg">隐私政策（旧）</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            旧版隐私政策内容（仅供参考）
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="旧版隐私政策内容..."
          />
        </SideTabsContent>

        <SideTabsContent value="user-agreement-old">
          <h3 className="mb-2 font-semibold text-lg">用户协议（旧）</h3>
          <p className="mb-4 text-muted-foreground text-sm">
            旧版用户协议内容（仅供参考）
          </p>
          <textarea
            className="min-h-[300px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="旧版用户协议内容..."
          />
        </SideTabsContent>
      </SideTabs>
    </div>
  );
}
