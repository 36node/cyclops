"use client";

import type { UserTokenSummary } from "@repo/services/deploy";
import {
  Button,
  Checkbox,
  cn,
  confirm,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/shadcn/table";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  FIELD,
  HINT,
  PAGE_TITLE,
  TABLE_FIRST,
  TABLE_FRAME,
  TABLE_LAST,
  TABLE_ROW,
  TD,
  TH,
} from "@/components/design/styles";
import { Tag } from "@/components/design/tag";
import { formatTime } from "@/features/apps";
import { issueTokenAction, revokeTokenAction } from "@/features/tokens/action";

type TokensBoardProps = {
  tokens: UserTokenSummary[];
  /** 这个账号能用的命名空间：「集群/命名空间」 */
  namespaces: string[];
  username: string;
};

const EXPIRY_OPTIONS = [
  ["30", "30 天"],
  ["90", "90 天"],
  ["365", "1 年"],
  ["0", "不过期"],
] as const;

const CARD = "rounded-[10px] border p-4";
const ACTION_WORKFLOW = "36node/cyclops@v0";

function expiryText(token: UserTokenSummary): { text: string; warn: boolean } {
  if (!token.expiresAt) {
    return { text: "不过期", warn: false };
  }
  const expired = new Date(token.expiresAt).getTime() <= Date.now();
  return {
    text: `${expired ? "已过期" : "到期"}：${formatTime(token.expiresAt)}`,
    warn: expired,
  };
}

function IssueForm({
  namespaces,
  onIssued,
}: {
  namespaces: string[];
  onIssued: (token: string) => void;
}) {
  const [name, setName] = useState("");
  const [expires, setExpires] = useState("90");
  const [scoped, setScoped] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  const toggle = (value: string, checked: boolean) =>
    setScoped((current) =>
      checked ? [...current, value] : current.filter((item) => item !== value)
    );

  const submit = () =>
    startTransition(async () => {
      const result = await issueTokenAction({
        name,
        namespaces: scoped,
        expiresInDays: Number(expires),
      });
      if (result.success) {
        onIssued(result.data.token);
        setName("");
        setScoped([]);
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <section className={CARD}>
      <h2 className="font-semibold text-[15px]">签发令牌</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        令牌代表你本人，给应用仓库的 CI
        用：按名称在命名空间里创建、更新并部署应用，只能调用部署接口。管理员的令牌能用全部命名空间。
      </p>
      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_180px]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="token-name">名称</Label>
          <Input
            className={FIELD}
            id="token-name"
            onChange={(event) => setName(event.target.value)}
            placeholder="如 my-app CI"
            value={name}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>有效期</Label>
          <Select onValueChange={setExpires} value={expires}>
            <SelectTrigger aria-label="有效期" className={FIELD}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EXPIRY_OPTIONS.map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-1.5">
        <Label>能用的命名空间</Label>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {namespaces.map((value) => (
            <div className="flex items-center gap-2" key={value}>
              <Checkbox
                checked={scoped.includes(value)}
                id={`token-ns-${value}`}
                onCheckedChange={(checked) => toggle(value, checked === true)}
              />
              <Label
                className="font-mono font-normal text-sm"
                htmlFor={`token-ns-${value}`}
              >
                {value}
              </Label>
            </div>
          ))}
          {namespaces.length === 0 && (
            <span className="text-muted-foreground text-sm">
              你还没有可用的命名空间。
            </span>
          )}
        </div>
        <p className={HINT}>
          都不勾选时，令牌能用你现在和以后有权限的全部命名空间。建议只勾 CI
          要部署的那几个。你被移出某个命名空间后，令牌也就进不去了。以 *
          结尾的是模式（如每个 PR 一个命名空间），勾上后匹配它的命名空间都能用。
        </p>
      </div>
      <div className="mt-4">
        <Button
          className="rounded-lg"
          disabled={pending || name.trim() === ""}
          onClick={submit}
        >
          签发
        </Button>
      </div>
    </section>
  );
}

function IssuedToken({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      toast.success("已复制");
    } catch {
      toast.error("复制失败，请手动选中复制");
    }
  };
  return (
    <section className="rounded-[10px] border border-green-300 bg-green-50 p-4 dark:border-green-800 dark:bg-green-950/40">
      <div className="font-medium text-green-900 text-sm dark:text-green-200">
        令牌已签发，只显示这一次
      </div>
      <p className="mt-1 text-green-900/80 text-sm dark:text-green-100/80">
        存成应用仓库的 secret（如{" "}
        <span className="font-mono">CYCLOPS_TOKEN</span>
        ），离开这个页面后就看不到了。
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded-md border bg-background px-2.5 py-1.5 font-mono text-[13px]">
          {token}
        </code>
        <Button
          className="rounded-lg"
          onClick={copy}
          size="sm"
          variant="outline"
        >
          复制
        </Button>
        <Button
          className="rounded-lg"
          onClick={onClose}
          size="sm"
          variant="ghost"
        >
          我已保存
        </Button>
      </div>
    </section>
  );
}

function TokensTable({ tokens }: { tokens: UserTokenSummary[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const revoke = async (token: UserTokenSummary) => {
    const yes = await confirm({
      title: `吊销「${token.name}」？`,
      description: "用这个令牌的 CI 会立即失效。",
      confirmText: "吊销",
    });
    if (!yes) {
      return;
    }
    startTransition(async () => {
      const result = await revokeTokenAction(token.id);
      if (result.success) {
        toast.success("已吊销");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });
  };

  return (
    <div className={cn(TABLE_FRAME, "overflow-x-auto")}>
      <Table className="min-w-[760px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className={cn(TH, TABLE_FIRST)}>名称</TableHead>
            <TableHead className={TH}>命名空间</TableHead>
            <TableHead className={TH}>有效期</TableHead>
            <TableHead className={TH}>最后使用</TableHead>
            <TableHead className={cn(TH, TABLE_LAST, "w-[100px]")}>
              操作
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tokens.map((token) => {
            const expiry = expiryText(token);
            return (
              <TableRow className={TABLE_ROW} key={token.id}>
                <TableCell className={cn(TD, TABLE_FIRST, "font-medium")}>
                  {token.name}
                  <div className="mt-0.5 text-muted-foreground text-xs">
                    签发于 {formatTime(token.createdAt)}
                  </div>
                </TableCell>
                <TableCell className={cn(TD, "whitespace-normal")}>
                  {token.namespaces.length === 0 ? (
                    <span className="text-muted-foreground text-sm">
                      全部有权限的
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {token.namespaces.map((value) => (
                        <Tag key={value} mono>
                          {value}
                        </Tag>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell className={TD}>
                  {expiry.warn ? (
                    <Tag tone="bad">{expiry.text}</Tag>
                  ) : (
                    <span className="text-sm">{expiry.text}</span>
                  )}
                </TableCell>
                <TableCell className={cn(TD, "text-muted-foreground")}>
                  {token.lastUsedAt ? formatTime(token.lastUsedAt) : "没用过"}
                  {token.lastUsedFrom && (
                    <div className="font-mono text-xs">
                      {token.lastUsedFrom}
                    </div>
                  )}
                </TableCell>
                <TableCell className={cn(TD, TABLE_LAST)}>
                  <Button
                    className="h-[30px] rounded-lg px-2.5 text-[13px]"
                    disabled={pending}
                    onClick={() => revoke(token)}
                    variant="outline"
                  >
                    吊销
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
          {tokens.length === 0 && (
            <TableRow className="hover:bg-transparent">
              <TableCell
                className="py-10 text-center text-muted-foreground text-sm"
                colSpan={5}
              >
                还没有令牌。
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export function TokensBoard({
  tokens,
  namespaces,
  username,
}: TokensBoardProps) {
  const router = useRouter();
  const [issued, setIssued] = useState<string | null>(null);
  return (
    <>
      <h1 className={PAGE_TITLE}>访问令牌</h1>
      <p className="mt-1.5 text-[13px] text-muted-foreground">
        {username} 的个人令牌。在应用仓库的 workflow 里用{" "}
        <span className="font-mono">{ACTION_WORKFLOW}</span> 部署应用：按「集群
        + 命名空间 + 名称」找到应用，不存在就创建。用法见{" "}
        <Link
          className="text-foreground underline"
          href="https://github.com/36node/cyclops/blob/main/docs/runbooks/onboard-app.md"
          rel="noreferrer"
          target="_blank"
        >
          给应用接入 cyclops
        </Link>
        。
      </p>
      <div className="mt-5 flex flex-col gap-5">
        {issued && (
          <IssuedToken onClose={() => setIssued(null)} token={issued} />
        )}
        <IssueForm
          namespaces={namespaces}
          onIssued={(token) => {
            setIssued(token);
            router.refresh();
          }}
        />
        <TokensTable tokens={tokens} />
      </div>
    </>
  );
}
