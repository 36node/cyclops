/** 有查询失败时，在 tab 顶上说明哪些数据没查出来 */
export function DataNote({ error }: { error?: string }) {
  if (!error) {
    return null;
  }
  return (
    <div className="mb-3 rounded-lg border bg-muted/40 px-3.5 py-2.5 text-[13px] text-muted-foreground">
      部分数据没查出来：{error}
    </div>
  );
}

/** 表格里没有数据的单元格 */
export function NoData({ text = "没有数据" }: { text?: string }) {
  return <span className="text-muted-foreground text-xs">{text}</span>;
}
