import { z } from "zod";

export const loginSchema = z.object({
  login: z
    .string({ error: "请输入账号" })
    .min(1, { message: "请输入正确的账号" }),
  password: z.string({ error: "请输入密码" }).min(1, { message: "请输入密码" }),
  from: z.string().optional(),
});

export type LoginSchemaType = typeof loginSchema;
export type LoginFormData = z.infer<LoginSchemaType>;
