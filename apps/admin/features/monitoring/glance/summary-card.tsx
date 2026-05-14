import { Card, Separator } from "@repo/ui";
import { cn } from "@repo/ui/lib/utils";
import Link from "next/link";
import { Fragment } from "react";

import { HintTooltip } from "./hint-tooltip";
import { OverallStatusPill } from "./overall-status-pill";
import type { OverallStatus } from "./types";

type MetricTone = "default" | "warning" | "error";

type SummaryMetric = {
  ariaLabel?: string;
  href?: string;
  label: string;
  tone?: MetricTone;
  value: number;
};

type SummarySection = {
  error?: string;
  hint?: string;
  metrics: SummaryMetric[];
  status: OverallStatus;
  title: string;
};

type SummaryCardProps = {
  sections: SummarySection[];
};

const metricToneClassName = {
  default: "text-foreground",
  error: "text-destructive",
  warning: "text-warning",
} satisfies Record<MetricTone, string>;

function MetricValue({ metric }: { metric: SummaryMetric }) {
  const isClickable = Boolean(metric.href) && metric.value > 0;
  const className = cn(
    "font-semibold text-3xl tabular-nums leading-9 transition-opacity",
    metricToneClassName[metric.tone ?? "default"],
    isClickable && "hover:opacity-80"
  );

  if (isClickable && metric.href) {
    return (
      <Link
        aria-label={metric.ariaLabel ?? metric.label}
        className={className}
        href={metric.href}
      >
        {metric.value}
      </Link>
    );
  }

  return <span className={className}>{metric.value}</span>;
}

function SummarySectionView({ section }: { section: SummarySection }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 px-4 pt-4 pb-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <h2 className="whitespace-nowrap font-medium text-2xl text-foreground leading-8">
            {section.title}
          </h2>
          <OverallStatusPill status={section.status} />
        </div>
        {section.hint ? (
          <HintTooltip hint={section.hint} label={`${section.title}状态说明`} />
        ) : null}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        {section.metrics.map((metric) => (
          <div className="flex shrink-0 items-end gap-2" key={metric.label}>
            <MetricValue metric={metric} />
            <span className="whitespace-nowrap pb-1.5 text-muted-foreground text-xs leading-4">
              {metric.label}
            </span>
          </div>
        ))}
      </div>

      {section.error ? (
        <p className="text-muted-foreground text-xs">{section.error}</p>
      ) : null}
    </div>
  );
}

export function SummaryCard({ sections }: SummaryCardProps) {
  return (
    <Card className="flex flex-col items-stretch gap-0 p-0 shadow-sm lg:flex-row">
      {sections.map((section, index) => (
        <Fragment key={section.title}>
          <SummarySectionView section={section} />
          {index < sections.length - 1 ? (
            <>
              <div
                aria-hidden
                className="mx-auto h-px w-[80%] bg-border/80 lg:hidden"
              />
              <div
                aria-hidden
                className="hidden h-[60px] shrink-0 items-center self-center lg:flex"
              >
                <Separator
                  className="h-full bg-border/80"
                  orientation="vertical"
                />
              </div>
            </>
          ) : null}
        </Fragment>
      ))}
    </Card>
  );
}
