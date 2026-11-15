export type { Task, TaskStatus, TaskType } from "@repo/db";

import type { Task, TaskStatus, TaskType } from "@repo/db";

import type { PaginationQuery } from "../types";

type Parameters = Record<string, string>;

export type TaskLogEntries = string[];

export type CreateTaskInput = Pick<Task, "jobId" | "type"> & {
  parameters: Parameters;
  status?: TaskStatus;
};

export type UpdateTaskInput = Partial<
  Pick<Task, "jobId" | "status" | "startedAt" | "finishedAt">
>;

export type ListTaskQuery = PaginationQuery & {
  type?: TaskType;
  status?: TaskStatus;
};

export type Paged<T> = {
  data: T[];
  total: number;
};
