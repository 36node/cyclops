"use client";

import { DataTable } from "@repo/next-table";
import type { Table } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";

import type { ApplicationConfig } from "@/features/application";
import { createColumns } from "./data-table-columns";
import { DataTableToolbar } from "./data-table-toolbar";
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

  const openDialog = useCallback(
    (application: ApplicationConfig | null, mode: DialogMode) => {
      setDialogApplication(application);
      setDialogMode(mode);
      setDialogOpen(true);
    },
    []
  );

  const siteOptions = useMemo(() => {
    const sites = new Set(data.map((application) => application.playbook.site));
    return Array.from(sites)
      .sort()
      .map((site) => ({ label: site, value: site }));
  }, [data]);

  const toolbar = useCallback(
    ({ table }: { table: Table<ApplicationConfig> }) => (
      <DataTableToolbar
        onCreate={() => openDialog(null, "create")}
        siteOptions={siteOptions}
        table={table}
      />
    ),
    [openDialog, siteOptions]
  );

  function handleRefresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  const columns = createColumns({
    onEdit: (application) => openDialog(application, "edit"),
    onView: (application) => openDialog(application, "view"),
  });

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        columns={columns}
        data={data}
        pending={isPending}
        refresh={handleRefresh}
        toolbarComponent={toolbar}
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
