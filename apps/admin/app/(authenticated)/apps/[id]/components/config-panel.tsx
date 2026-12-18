"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, toast } from "@repo/ui";
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import {
  type ChartDefaults,
  checkValuesYaml,
  formatTime,
  ValuesEditor,
} from "@/features/apps";
import {
  chartDefaultsAction,
  saveAppValuesAction,
} from "@/features/apps/action";

const SMALL = "h-[30px] rounded-lg px-2.5 text-[13px]";

type ValuesDraft = { text: string; updatedAt: string | null };

export function ConfigPanel({ app }: { app: AppDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<ValuesDraft | null>(null);
  const [editor, setEditor] = useState<ValuesDraft | null>(null);
  const [defaults, setDefaults] = useState<ChartDefaults>({ state: "loading" });

  // 自动刷新和标签切换期间，未保存的草稿仍须按开始编辑时的版本校验。
  const saved = { text: app.values, updatedAt: app.valuesUpdatedAt };
  const current = editor ?? draft ?? saved;
  const { text } = current;
  const problem = useMemo(() => checkValuesYaml(text), [text]);
  const dirty = text !== app.values;
  const canDeploy = app.chartVersion !== null;

  const save = (values: string, deploy: boolean) =>
    startTransition(async () => {
      const result = await saveAppValuesAction({
        id: app.id,
        values,
        deploy,
        expectedUpdatedAt: current.updatedAt,
      });
      if (result.success) {
        setDraft(null);
        setEditor(null);
        toast.success(deploy ? "已保存，已下发部署" : "已保存，下次部署生效");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  const openEditor = () => {
    setEditor(current);
    setDefaults({ state: "loading" });
    startTransition(async () => {
      const result = await chartDefaultsAction({
        environmentId: app.environmentId,
        namespace: app.namespace,
        chartRef: app.chartRef,
        ...(app.chartVersion && { chartVersion: app.chartVersion }),
      });
      setDefaults(
        result.success
          ? { state: "ready", text: result.data }
          : { state: "error", message: result.error.message }
      );
    });
  };

  return (
    <>
      <section className="rounded-[10px] border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-[15px]">Helm values</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              覆盖 chart 默认值的 YAML，没写的项用 chart
              的默认值。保存后重新部署才生效。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button className={SMALL} onClick={openEditor} variant="outline">
              全屏编辑，对照默认值
            </Button>
            <Button
              className={SMALL}
              disabled={pending || !dirty || problem !== null}
              onClick={() => save(text, false)}
              variant="outline"
            >
              保存
            </Button>
            <Button
              className={SMALL}
              disabled={pending || problem !== null || !canDeploy}
              onClick={() => save(text, true)}
              title={
                canDeploy ? undefined : "还没部署过，先到「版本」里选一个版本"
              }
            >
              保存并部署
            </Button>
          </div>
        </div>
        <Textarea
          aria-label="Helm values"
          className="field-sizing-fixed mt-3.5 min-h-[304px] resize-y rounded-lg bg-neutral-50 px-3.5 py-3 font-mono text-[13px] leading-5 shadow-none md:text-[13px] dark:bg-neutral-900"
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next === app.values ? null : { ...current, text: next });
          }}
          readOnly={pending}
          rows={14}
          spellCheck={false}
          value={text}
        />
        <p
          className={
            problem
              ? "mt-2 text-destructive text-xs"
              : "mt-2 text-muted-foreground text-xs"
          }
        >
          {problem ? (
            `YAML 有问题：${problem}`
          ) : (
            <>
              最后修改：{app.valuesUpdatedBy ?? "—"}，
              {formatTime(app.valuesUpdatedAt)}。保存时会检查 YAML
              格式。密码等敏感信息请在{" "}
              <Link
                className="text-foreground underline"
                href={`/apps/${app.id}?tab=secrets`}
                replace
                scroll={false}
              >
                Secrets
              </Link>{" "}
              中添加。
            </>
          )}
        </p>
      </section>

      <ValuesEditor
        actions={(value, valid) => (
          <>
            <Button
              disabled={pending || !valid}
              onClick={() => save(value, false)}
              variant="outline"
            >
              保存
            </Button>
            <Button
              data-dialog-primary=""
              disabled={pending || !valid || !canDeploy}
              onClick={() => save(value, true)}
            >
              保存并部署
            </Button>
          </>
        )}
        defaults={defaults}
        initial={text}
        onCancel={() => setEditor(null)}
        open={editor !== null}
        subtitle={`${app.name} · ${app.chartName} ${app.chartVersion ?? "（未部署）"}`}
      />
    </>
  );
}
