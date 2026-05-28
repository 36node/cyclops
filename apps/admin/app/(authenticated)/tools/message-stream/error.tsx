"use client";

import { PageError } from "@/components/page-error";

type ErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function MessageStreamError({ error, reset }: ErrorProps) {
  return <PageError error={error} reset={reset} title="加载信息流时出错" />;
}
