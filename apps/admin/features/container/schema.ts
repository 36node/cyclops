import { z } from "zod";

/** 推送镜像表单 */
export const pushImageSchema = z.object({
  projectName: z.string().min(1, "项目名称不能为空"),
  imageName: z
    .string()
    .regex(
      /^[a-z0-9]+([._-][a-z0-9]+)*(\/[a-z0-9]+([._-][a-z0-9]+)*)*$/,
      "请输入符合要求的镜像名"
    ),
  tag: z
    .string()
    .max(128)
    .regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/, "请输入符合要求的版本号"),
  fileName: z
    .string()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-zA-Z0-9]+$/i,
      "文件格式有误"
    ),
});

export type PushImageInput = z.infer<typeof pushImageSchema>;
