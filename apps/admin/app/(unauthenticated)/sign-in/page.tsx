import type { Metadata } from "next";

import { getPasswordPublicKey } from "@/lib/password-transport.server";
import { LoginForm } from "./login-form";

type SearchParams = Promise<{ from?: string }>;

export const metadata: Metadata = {
  title: "运维管理系统 - 登录",
  description: "运维管理系统登录页面",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const { from } = await searchParams;
  const publicKey = getPasswordPublicKey();

  return (
    <>
      <div className="flex flex-col space-y-2 text-center">
        <h1 className="font-semibold text-2xl text-foreground tracking-tight">
          运维管理系统
        </h1>
        <p className="text-muted-foreground text-sm">请使用账号密码登录</p>
      </div>
      <LoginForm from={from} publicKey={publicKey} />
    </>
  );
}
