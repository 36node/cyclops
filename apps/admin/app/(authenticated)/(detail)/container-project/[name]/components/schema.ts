import { z } from "zod";

/** 搜索参数 */
export const searchSchema = z.object({
  page: z.coerce.number().default(0),
  size: z.coerce.number().default(10),
  name: z.string().optional(),
});

export type SearchInput = Partial<z.input<typeof searchSchema>>;
