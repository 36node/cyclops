import { makeAction } from "@repo/lib/action";

import { errorMap } from "@/error-map";

export const createAction = makeAction({ errorMap });

export type { ActionResult } from "@repo/lib/action";
