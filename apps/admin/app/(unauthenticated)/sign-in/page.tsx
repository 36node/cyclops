"use client";

import { Button, Input, Label } from "@repo/ui";
import { type FormEvent, useState } from "react";

const SignInPage = () => {
  const [isSubmitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);

    const formData = new FormData(event.currentTarget);
    await fetch("/api/auth/login", {
      method: "POST",
      body: formData,
    });

    window.location.href = "/";
  };

  return (
    <>
      <div className="flex flex-col space-y-2 text-center">
        <h1 className="font-semibold text-2xl tracking-tight">
          登录 Cyclops 管理系统
        </h1>
        <p className="text-muted-foreground text-sm">
          开发模式：直接点击登录按钮即可
        </p>
      </div>
      <form className="grid gap-4" onSubmit={onSubmit}>
        <div className="grid gap-2">
          <Label htmlFor="username">用户名</Label>
          <Input
            autoComplete="username"
            defaultValue="admin"
            id="username"
            name="username"
            placeholder="admin"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">密码</Label>
          <Input
            autoComplete="current-password"
            defaultValue="admin"
            id="password"
            name="password"
            placeholder="任意密码"
            type="password"
          />
        </div>
        <Button disabled={isSubmitting} type="submit">
          {isSubmitting ? "登录中..." : "登录"}
        </Button>
      </form>
    </>
  );
};

export default SignInPage;
