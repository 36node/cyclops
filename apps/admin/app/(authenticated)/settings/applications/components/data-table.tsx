"use client";

import { DataTable } from "@repo/next-table";
import { Button } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import type { ApplicationConfig } from "@/features/application";
import { createColumns } from "./data-table-columns";
import { ApplicationConfigDialog, type DialogMode } from "./dialog";

type ApplicationConfigTableProps = {
  data: ApplicationConfig[];
};

export function ApplicationConfigTable({ data }: ApplicationConfigTableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<DialogMode>("view");
  const [dialogApplication, setDialogApplication] =
    useState<ApplicationConfig | null>(null);

  function openDialog(application: ApplicationConfig | null, mode: DialogMode) {
    setDialogApplication(application);
    setDialogMode(mode);
    setDialogOpen(true);
  }

  const columns = createColumns({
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
      <DataTable
        columns={columns}
        data={data}
        pending={isPending}
        refresh={() => {
          startTransition(() => {
            router.refresh();
          });
        }}
      />
      <ApplicationConfigDialog
        application={dialogApplication}
        mode={dialogMode}
        onModeChange={setDialogMode}
        onOpenChange={setDialogOpen}
        onSaved={(application) => {
          setDialogApplication(application);
          setDialogMode("view");
          router.refresh();
        }}
        open={dialogOpen}
      />
    </div>
  );
}
