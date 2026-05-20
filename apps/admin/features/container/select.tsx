"use client";

import { CustomSelect } from "@repo/ui";

import { useProjectOptions } from "./hook";

export function ProjectSelect({ placeholder = "请选择项目", ...props }) {
  const { data, isLoading } = useProjectOptions();

  return (
    <CustomSelect
      loading={isLoading}
      options={data ?? []}
      placeholder={placeholder}
      {...props}
    />
  );
}
