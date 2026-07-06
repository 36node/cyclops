import { type RefObject, useEffect, useState } from "react";

export type UseVisibleRowsOptions = {
  lineHeight: number;
  minRows?: number;
  fallback?: number;
};

export function useVisibleRows<T extends HTMLElement>(
  ref: RefObject<T | null>,
  { lineHeight, minRows = 5, fallback = 20 }: UseVisibleRowsOptions
): number {
  const [rows, setRows] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const update = () => {
      const height = el.clientHeight;
      if (height <= 0) {
        return;
      }
      const next = Math.max(minRows, Math.floor(height / lineHeight));
      setRows(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, lineHeight, minRows]);

  return rows;
}
