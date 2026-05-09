"use client";

import type { ActionResult } from "@36node/next-form";
import {
  Form,
  FormControl,
  HiddenField,
  SubmitButton,
} from "@36node/next-form";
import { Input, PasswordInput } from "@repo/ui";
import { toast } from "sonner";

import { encryptPassword } from "@/lib/password-transport.client";
import { loginAction } from "./action";
import { loginSchema } from "./schema";

type LoginFormProps = {
  from?: string;
  publicKey: string;
};

export function LoginForm({ from, publicKey }: LoginFormProps) {
  const handleFail = (result: ActionResult) => {
    if (!result.success) {
      toast.warning(result.error.message);
    }
  };

  return (
    <Form
      action={async (data) =>
        loginAction({
          ...data,
          password: await encryptPassword(data.password, publicKey),
        })
      }
      className="gap-4"
      onFail={handleFail}
      schema={loginSchema}
    >
      <HiddenField name="from" value={from} />

      <FormControl label="账号" name="login">
        <Input autoComplete="username" placeholder="请输入账号" />
      </FormControl>

      <FormControl label="密码" name="password">
        <PasswordInput
          autoComplete="current-password"
          placeholder="请输入密码"
        />
      </FormControl>

      <SubmitButton className="h-10 w-full" disabledWhenUnchanged={false}>
        登 录
      </SubmitButton>
      <span className="mt-2 text-center text-muted-foreground text-sm">
        冒险者公会 - 36node团队
      </span>
    </Form>
  );
}
