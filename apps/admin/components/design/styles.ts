/**
 * 设计稿里反复出现的几组样式，页面统一从这里取，不各写各的。
 * 对应设计稿（Cyclops 管理后台改版设计稿）里的 .th / .td / 下划线标签页 / 页面标题。
 */

/** 侧栏分组右侧的快捷操作，居中对齐 34px 高的标题。 */
export const SIDEBAR_ACTION =
  "size-6 cursor-pointer hover:bg-sidebar-border peer-data-[size=default]/menu-button:top-[5px]";

/** 页面标题：22px / 30px，600 */
export const PAGE_TITLE = "font-semibold text-[22px] leading-[30px]";

/** 页面内容区：靠左，最宽 1200px（布局的 main 已经给了 28px 32px 的内边距） */
export const PAGE_WIDE = "max-w-[1200px]";

/** 下划线式标签页，套在 TabsList / TabsTrigger 上 */
export const TABS_LIST =
  "h-auto w-full justify-start gap-[22px] rounded-none border-b bg-transparent p-0";
export const TABS_TRIGGER =
  "h-10 flex-none rounded-none border-0 border-transparent border-b-2 bg-transparent px-0 py-0 font-normal text-muted-foreground shadow-none data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none dark:data-[state=active]:border-foreground dark:data-[state=active]:bg-transparent";

/** 表格外框：10px 圆角 */
export const TABLE_FRAME = "overflow-hidden rounded-[10px] border";
/** 表头单元格：13px 灰字 500，左右 12px；首列再加 TABLE_FIRST */
export const TH = "h-10 px-3 font-medium text-[13px] text-muted-foreground";
/** 表格单元格：上下 14px、左右 12px */
export const TD = "px-3 py-3.5";
export const TABLE_FIRST = "pl-4";
export const TABLE_LAST = "pr-4 text-right";
/** 行悬停色 #fafafa */
export const TABLE_ROW = "hover:bg-neutral-50 dark:hover:bg-neutral-900";

/** 输入框和下拉：8px 圆角，无阴影 */
export const FIELD = "rounded-lg shadow-none";
/** 字段下的提示：12px 灰字 */
export const HINT = "text-muted-foreground text-xs";
