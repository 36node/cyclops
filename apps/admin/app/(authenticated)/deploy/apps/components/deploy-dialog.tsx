"use client";

import type { EnvironmentSummary, ReleaseSummary } from "@repo/services/deploy";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { createDeploymentAction } from "@/features/deploy/action";

type DeployDialogProps = {
  environments: EnvironmentSummary[];
  releases: ReleaseSummary[];
  defaultEnvironmentId?: string;
};

type FieldProps = {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
};

function Field({ label, value, placeholder, options, onChange }: FieldProps) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      <Select onValueChange={onChange} value={value}>
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem
              disabled={option.disabled}
              key={option.value}
              value={option.value}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function DeployDialog({
  environments,
  releases,
  defaultEnvironmentId,
}: DeployDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [appId, setAppId] = useState("");
  const [version, setVersion] = useState("");
  const [environmentId, setEnvironmentId] = useState(
    defaultEnvironmentId ?? ""
  );
  const [profile, setProfile] = useState("");

  const apps = useMemo(() => {
    const names = new Map<string, string>();
    for (const release of releases) {
      if (!names.has(release.appId)) {
        names.set(release.appId, release.name);
      }
    }
    return [...names.entries()];
  }, [releases]);

  const versions = releases.filter((item) => item.appId === appId);
  const release = versions.find((item) => item.version === version);
  const matchingEnvironments = environments.filter(
    (environment) => !release || environment.type === release.type
  );

  const selectApp = (next: string) => {
    setAppId(next);
    const latest = releases.find((item) => item.appId === next);
    setVersion(latest?.version ?? "");
    setProfile(latest?.profiles[0] ?? "");
    if (
      latest &&
      environments.find((env) => env.id === environmentId)?.type !== latest.type
    ) {
      setEnvironmentId("");
    }
  };

  const submit = () => {
    startTransition(async () => {
      const result = await createDeploymentAction({
        appId,
        version,
        environmentId,
        profile,
        action: "deploy",
      });
      if (result.success) {
        toast.success(
          `已下发：${appId}@${version} → ${environmentId}/${profile}`
        );
        setOpen(false);
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        <Button disabled={releases.length === 0}>部署应用</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>部署应用</DialogTitle>
          <DialogDescription>
            版本由应用仓库的 .cyclops/ 发布而来；指令下发给环境里的 agent 执行。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field
            label="应用"
            onChange={selectApp}
            options={apps.map(([id, name]) => ({
              value: id,
              label: `${name}（${id}）`,
            }))}
            placeholder="选择应用"
            value={appId}
          />
          <Field
            label="版本"
            onChange={setVersion}
            options={versions.map((item) => ({
              value: item.version,
              label: item.version,
            }))}
            placeholder="选择版本"
            value={version}
          />
          <Field
            label="环境"
            onChange={setEnvironmentId}
            options={matchingEnvironments.map((environment) => ({
              value: environment.id,
              label: `${environment.id}（${environment.type}${environment.online ? "" : "，离线"}）`,
              disabled: !environment.online,
            }))}
            placeholder={release ? `选择 ${release.type} 环境` : "选择环境"}
            value={environmentId}
          />
          <Field
            label="Profile"
            onChange={setProfile}
            options={(release?.profiles ?? []).map((name) => ({
              value: name,
              label: name,
            }))}
            placeholder="选择 profile"
            value={profile}
          />
        </div>
        <DialogFooter>
          <Button
            disabled={
              pending || !(appId && version && environmentId && profile)
            }
            onClick={submit}
          >
            {pending ? "下发中…" : "部署"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
