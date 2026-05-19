"use client";

import { cn } from "@repo/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";

export type PageHeaderProps = {
  title: string | React.ReactNode;
  subTitle?: string | React.ReactNode;
  extra?: React.ReactNode;
  className?: string;
  titleClassName?: string;
  back?: boolean;
  backClassName?: string;
};

export function PageHeader({
  title,
  subTitle,
  extra,
  className,
  titleClassName,
  back,
  backClassName,
}: PageHeaderProps) {
  const router = useRouter();

  return (
    <div
      className={cn(
        "mb-6 inline-flex w-full items-center justify-between gap-2",
        className
      )}
    >
      <div className="inline-flex items-baseline gap-2">
        <h1 className={cn("font-semibold text-xl", titleClassName)}>{title}</h1>
        {subTitle && (
          <span className="text-muted-foreground text-sm">{subTitle}</span>
        )}
      </div>
      <div className="inline-flex items-center gap-2">
        {extra}
        {back && (
          <Link
            className={cn("cursor-pointer text-primary text-sm", backClassName)}
            href="#"
            onClick={(e) => {
              e.preventDefault();
              router.back();
            }}
          >
            返回
          </Link>
        )}
      </div>
    </div>
  );
}
