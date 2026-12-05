"use client";

import {
  SHARED_SECRET_NAME,
  sharedSecretContext,
} from "@repo/agent-protocol/namespace";
import { sealSecret } from "@repo/agent-protocol/secret";
import type {
  NamespaceScope,
  NamespaceSecretsView,
} from "@repo/services/deploy";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  toast,
} from "@repo/ui";
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import { useState, useTransition } from "react";

import { FIELD, HINT } from "@/components/design/styles";
import { setSharedSecretsAction } from "./action";
import { SECRET_DIALOG } from "./registry-credential-dialog";

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

type SharedSecretDialogProps = {
  scope: NamespaceScope;
  publicKey: string | null;
  /** 有名字是重新设置（名字不能改），没有是新增 */
  name?: string;
  onClose: () => void;
  onSaved: (view: NamespaceSecretsView) => void;
};

type ValueFieldProps = {
  value: string;
  onChange: (value: string) => void;
};

/** 值默认遮住、单行；证书、JSON 这类多行的值点「多行」换成文本框 */
function ValueField({ value, onChange }: ValueFieldProps) {
  const [multiline, setMultiline] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor="shared-secret-value">值</Label>
        <button
          aria-pressed={multiline}
          className="text-muted-foreground text-xs hover:text-foreground"
          onClick={() => setMultiline(!multiline)}
          type="button"
        >
          {multiline ? "单行" : "多行"}
        </button>
      </div>
      {multiline ? (
        <Textarea
          autoComplete="off"
          className={`${FIELD} font-mono text-[13px] md:text-[13px]`}
          id="shared-secret-value"
          onChange={(event) => onChange(event.target.value)}
          rows={4}
          spellCheck={false}
          value={value}
        />
      ) : (
        <Input
          autoComplete="new-password"
          className={FIELD}
          id="shared-secret-value"
          onChange={(event) => onChange(event.target.value)}
          type="password"
          value={value}
        />
      )}
      <span className={HINT}>
        用集群公钥加密后直接写进集群，这里不保存，之后也看不到。
        {multiline
          ? "多行输入时值是明文显示的。"
          : "证书、JSON 这类有换行的值先点「多行」再粘贴。"}
      </span>
    </div>
  );
}

/** 添加或重新设置一个共享 Secret：值在浏览器里用集群公钥加密后才提交 */
export function SharedSecretDialog({
  scope,
  publicKey,
  name: initialName = "",
  onClose,
  onSaved,
}: SharedSecretDialogProps) {
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(initialName);
  const [value, setValue] = useState("");
  const isNew = initialName === "";

  const submit = () => {
    const target = name.trim();
    if (!NAME_PATTERN.test(target)) {
      toast.error("名称只能包含字母、数字和下划线，且不能以数字开头");
      return;
    }
    if (!value) {
      toast.error("值不能为空");
      return;
    }
    if (!publicKey) {
      toast.error("这个集群还没有上报公钥，不能录入");
      return;
    }
    startTransition(async () => {
      const result = await setSharedSecretsAction({
        scope,
        items: [
          {
            name: target,
            sealed: await sealSecret(
              publicKey,
              sharedSecretContext(scope.environmentId, scope.namespace, target),
              value
            ),
          },
        ],
      });
      setValue("");
      if (result.success) {
        toast.success(`已保存 ${target}`);
        onSaved(result.data);
        onClose();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <Dialog onOpenChange={(open) => !open && onClose()} open>
      <DialogContent className={SECRET_DIALOG} showCloseButton={false}>
        <DialogHeader className="gap-1.5">
          <DialogTitle>
            {isNew ? "添加 Secret" : `重新设置 ${initialName}`}
          </DialogTitle>
          <DialogDescription className="text-[13px]">
            保存到 <span className="font-mono">{scope.environmentId}</span>{" "}
            的命名空间 <span className="font-mono">{scope.namespace}</span> 的
            Secret <span className="font-mono">{SHARED_SECRET_NAME}</span>
            ，这个命名空间里的应用都能引用。
          </DialogDescription>
        </DialogHeader>
        <div className="mt-[18px] flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="shared-secret-name">名称</Label>
            <Input
              autoComplete="off"
              className={`${FIELD} font-mono text-[13px] read-only:bg-muted/50 read-only:text-muted-foreground md:text-[13px]`}
              id="shared-secret-name"
              onChange={(event) => setName(event.target.value)}
              placeholder="SENTRY_DSN"
              readOnly={!isNew}
              value={name}
            />
          </div>
          <ValueField onChange={setValue} value={value} />
        </div>
        <DialogFooter className="mt-[22px]">
          <Button disabled={pending} onClick={onClose} variant="outline">
            取消
          </Button>
          <Button disabled={pending} onClick={submit}>
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
