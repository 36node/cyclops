import { Skeleton } from "@repo/ui";

type PageSkeletonProps = {
  /** 是否显示标题 */
  hasTitle?: boolean;
  /** 是否显示副标题 */
  hasSubTitle?: boolean;
  /** 是否显示工具栏，默认 true */
  hasToolbar?: boolean;
  /** 是否显示搜索框 */
  hasSearch?: boolean;
  /** 自适应 filter 按钮数量（在 2xl 屏幕以上才展示，小屏幕折叠为"更多"按钮） */
  filterCount?: number;
  /** toolbar 右侧按钮数量 */
  rightButtonCount?: number;
  /** 是否显示分页器 */
  hasPagination?: boolean;
  /** 表格骨架行数，默认 5 */
  rows?: number;
  /** 表格列数，默认 4 */
  columns?: number;
};

/**
 * 通用页面骨架屏组件
 *
 * 用于页面 loading 状态，支持配置标题、副标题、工具栏（搜索、filter、右侧按钮）、分页等。
 * filter 按钮遵循响应式规则：2xl 以上屏幕内联展示，小屏幕折叠为"更多"按钮。
 */
export function PageSkeleton({
  hasTitle = true,
  hasSubTitle = false,
  hasToolbar = true,
  hasSearch = true,
  filterCount = 0,
  rightButtonCount = 0,
  hasPagination = true,
  rows = 5,
  columns = 4,
}: PageSkeletonProps) {
  return (
    <div>
      {/* 标题区域 */}
      {(hasTitle || hasSubTitle) && (
        <div className="mb-4 space-y-1">
          {hasTitle && <Skeleton className="h-7 w-32" />}
          {hasSubTitle && <Skeleton className="h-4 w-56" />}
        </div>
      )}

      <div className="space-y-4">
        {/* 工具栏 */}
        {hasToolbar && (
          <ToolbarSkeleton
            filterCount={filterCount}
            hasSearch={hasSearch}
            rightButtonCount={rightButtonCount}
          />
        )}

        {/* 表格 */}
        <TableSkeleton columns={columns} rows={rows} />

        {/* 分页器 */}
        {hasPagination && <PaginationSkeleton />}
      </div>
    </div>
  );
}

/**
 * 工具栏骨架屏
 *
 * filter 按钮的自适应逻辑参考 data-table-toolbar.tsx：
 * - 在 2xl 及以上屏幕，filter 按钮内联展示
 * - 在小屏幕下，filter 按钮隐藏，始终展示一个"更多筛选"按钮
 */
function ToolbarSkeleton({
  hasSearch,
  filterCount,
  rightButtonCount,
}: Required<
  Pick<PageSkeletonProps, "hasSearch" | "filterCount" | "rightButtonCount">
>) {
  return (
    <div className="flex items-center justify-between">
      {/* 左侧：搜索 + filter */}
      <div className="flex flex-1 items-center gap-2">
        {/* 搜索框 */}
        {hasSearch && <Skeleton className="h-8 w-[220px] xl:w-[270px]" />}

        {/* filter 按钮：2xl 以上屏幕展示，小屏幕隐藏 */}
        {filterCount > 0 &&
          Array.from({ length: filterCount }).map((_, i) => (
            <Skeleton
              className="hidden h-8 w-[120px] 2xl:block"
              // biome-ignore lint/suspicious/noArrayIndexKey: 静态骨架屏无唯一标识符
              key={`filter-${i}`}
            />
          ))}

        {/* 更多筛选按钮：当有 filter 时始终展示 */}
        {filterCount > 0 && <Skeleton className="h-8 w-8" />}
      </div>

      {/* 右侧按钮 */}
      {rightButtonCount > 0 && (
        <div className="flex items-center gap-1">
          {Array.from({ length: rightButtonCount }).map((_, i) => (
            <Skeleton
              className="h-8 w-8"
              // biome-ignore lint/suspicious/noArrayIndexKey: 静态骨架屏无唯一标识符
              key={`right-btn-${i}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** 表格骨架屏 */
function TableSkeleton({ rows, columns }: { rows: number; columns: number }) {
  // 为不同列生成不同宽度，使骨架屏更真实
  const columnWidths = getColumnWidths(columns);

  return (
    <div className="rounded-md border">
      {/* 表头 */}
      <div className="flex border-b bg-muted/50 px-4 py-3">
        {columnWidths.map((width, i) => (
          <Skeleton
            className={`h-4 ${width} ${i > 0 ? "ml-8" : ""} ${i === columns - 1 ? "ml-auto" : ""}`}
            // biome-ignore lint/suspicious/noArrayIndexKey: 静态骨架屏无唯一标识符
            key={`header-${i}`}
          />
        ))}
      </div>

      {/* 表格行 */}
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          className="flex items-center border-b px-4 py-3 last:border-b-0"
          // biome-ignore lint/suspicious/noArrayIndexKey: 静态骨架屏无唯一标识符
          key={`row-${rowIdx}`}
        >
          {columnWidths.map((width, colIdx) => (
            <Skeleton
              className={`h-4 ${width} ${colIdx > 0 ? "ml-8" : ""} ${colIdx === columns - 1 ? "ml-auto" : ""}`}
              // biome-ignore lint/suspicious/noArrayIndexKey: 静态骨架屏无唯一标识符
              key={`cell-${rowIdx}-${colIdx}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** 分页器骨架屏 */
function PaginationSkeleton() {
  return (
    <div className="flex items-center justify-between">
      {/* 左侧：总条数 */}
      <Skeleton className="h-4 w-20" />

      {/* 右侧：分页控件 */}
      <div className="flex items-center gap-2">
        {/* 每页条数选择器：lg 以上屏幕才展示 */}
        <div className="hidden items-center gap-2 lg:flex">
          <Skeleton className="h-4 w-6" />
          <Skeleton className="h-8 w-[80px]" />
          <Skeleton className="h-4 w-4" />
        </div>

        {/* 分页按钮 */}
        <div className="flex items-center gap-1">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="hidden h-8 w-8 md:block" />
          <Skeleton className="hidden h-8 w-8 md:block" />
          <Skeleton className="hidden h-8 w-8 md:block" />
          <Skeleton className="h-8 w-20" />
        </div>
      </div>
    </div>
  );
}

/** 根据列数生成不同宽度的 className */
function getColumnWidths(columns: number): string[] {
  const pool = ["w-24", "w-32", "w-48", "w-20", "w-16", "w-36", "w-28"];
  return Array.from({ length: columns }, (_, i) => pool[i % pool.length]);
}
