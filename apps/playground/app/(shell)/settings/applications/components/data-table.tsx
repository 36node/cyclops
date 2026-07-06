"use client";

import { DataTable } from "@repo/next-table";
import { Button, toast } from "@repo/ui";
import { useState } from "react";

import type { ApplicationConfig } from "@/lib/fixtures";
import { createColumns } from "./data-table-columns";
import { ApplicationConfigDialog, type DialogMode } from "./dialog";

type ApplicationConfigTableProps = {
  initialData: ApplicationConfig[];
};

export function ApplicationConfigTable({
  initialData,
}: ApplicationConfigTableProps) {
  // 纯前端内存数据：新增/编辑/删除只作用于本地状态，刷新页面即还原
  const [data, setData] = useState(initialData);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<DialogMode>("view");
  const [dialogApplication, setDialogApplication] =
    useState<ApplicationConfig | null>(null);

  function openDialog(application: ApplicationConfig | null, mode: DialogMode) {
    setDialogApplication(application);
    setDialogMode(mode);
    setDialogOpen(true);
  }

  function handleSaved(application: ApplicationConfig) {
    setData((previous) => {
      const exists = previous.some((item) => item.id === application.id);
      if (exists) {
        return previous.map((item) =>
          item.id === application.id ? application : item
        );
      }
      return [...previous, application];
    });
    setDialogApplication(application);
    setDialogMode("view");
  }

  function handleDelete(application: ApplicationConfig) {
    setData((previous) =>
      previous.filter((item) => item.id !== application.id)
    );
    toast.success("应用配置已删除");
  }

  const columns = createColumns({
    onDelete: handleDelete,
    onEdit: (application) => openDialog(application, "edit"),
    onView: (application) => openDialog(application, "view"),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button onClick={() => openDialog(null, "create")} type="button">
          新增应用
        </Button>
      </div>
      <DataTable columns={columns} data={data} />
      <ApplicationConfigDialog
        application={dialogApplication}
        mode={dialogMode}
        onModeChange={setDialogMode}
        onOpenChange={setDialogOpen}
        onSaved={handleSaved}
        open={dialogOpen}
      />
    </div>
  );
}
