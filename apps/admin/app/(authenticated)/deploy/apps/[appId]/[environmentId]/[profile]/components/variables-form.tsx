"use client";

import type { TargetRef, TargetVariable } from "@repo/services/deploy";
import { Button, Input, Label, toast } from "@repo/ui";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveVariablesAction } from "@/features/deploy/action";

type VariablesFormProps = { target: TargetRef; variables: TargetVariable[] };

export function VariablesForm({ target, variables }: VariablesFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const overridable = variables.filter((variable) => variable.overridable);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      overridable.map((variable) => [
        variable.name,
        variable.value === null ? "" : String(variable.value),
      ])
    )
  );

  if (variables.length === 0) {
    return (
      <p className="py-6 text-muted-foreground text-sm">
        这个应用没有在 .cyclops/cyclops.yaml 里声明变量。
      </p>
    );
  }

  const save = () => {
    startTransition(async () => {
      const result = await saveVariablesAction({ ...target, values });
      if (result.success) {
        toast.success("已保存，下次部署时生效");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <div className="max-w-xl space-y-4 pt-2">
      {variables.map((variable) => (
        <div className="grid gap-2" key={variable.name}>
          <Label htmlFor={`var-${variable.name}`}>
            {variable.label}
            <span className="ml-2 font-mono text-muted-foreground text-xs">
              {variable.name}
            </span>
          </Label>
          <Input
            disabled={!variable.overridable || pending}
            id={`var-${variable.name}`}
            onChange={(event) =>
              setValues((current) => ({
                ...current,
                [variable.name]: event.target.value,
              }))
            }
            placeholder={`默认：${String(variable.default)}`}
            value={
              variable.overridable
                ? (values[variable.name] ?? "")
                : String(variable.default)
            }
          />
          {!variable.overridable && (
            <span className="text-muted-foreground text-xs">不允许覆盖</span>
          )}
        </div>
      ))}
      <div className="flex items-center gap-3">
        <Button disabled={pending || overridable.length === 0} onClick={save}>
          保存
        </Button>
        <span className="text-muted-foreground text-xs">
          留空表示用默认值；保存后需要重新部署才生效
        </span>
      </div>
    </div>
  );
}
