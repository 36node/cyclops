"use client";

import { SidebarProvider, useSidebar } from "@repo/ui";
import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { z } from "zod";

const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 240;
const MAX_WIDTH = 420;
const STORAGE_KEY = "cyclops.sidebar.width";
const storedWidthSchema = z.coerce.number().min(MIN_WIDTH).max(MAX_WIDTH);

function saveWidth(width: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(width));
  } catch {
    // Storage may be disabled; resizing still works for this session.
  }
}

const ResizeContext = createContext<{
  width: number;
  maxWidth: number;
  setWidth: (width: number) => void;
  setDragging: (dragging: boolean) => void;
} | null>(null);

export function ResizableSidebarProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [maxWidth, setMaxWidth] = useState(MAX_WIDTH);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    try {
      const saved = storedWidthSchema.safeParse(
        localStorage.getItem(STORAGE_KEY)
      );
      if (saved.success) {
        setWidth(saved.data);
      }
    } catch {
      // Fall back to the default when browser storage is unavailable.
    }
    const resize = () =>
      setMaxWidth(
        Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, window.innerWidth - 480))
      );
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    if (!dragging) {
      return;
    }
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [dragging]);

  return (
    <ResizeContext.Provider value={{ width, maxWidth, setWidth, setDragging }}>
      <SidebarProvider
        className="data-[resizing=true]:[&_[data-slot=sidebar-container]]:transition-none data-[resizing=true]:[&_[data-slot=sidebar-gap]]:transition-none"
        data-resizing={dragging}
        style={
          {
            "--sidebar-width": `clamp(${MIN_WIDTH}px, ${width}px, min(${MAX_WIDTH}px, 100vw - 480px))`,
          } as CSSProperties
        }
      >
        {children}
      </SidebarProvider>
    </ResizeContext.Provider>
  );
}

function ResizeHandle() {
  const context = useContext(ResizeContext);
  if (!context) {
    throw new Error("SidebarResizeHandle requires ResizableSidebarProvider");
  }
  const { width, maxWidth, setWidth, setDragging } = context;
  const drag = useRef<{ x: number; width: number; original: number } | null>(
    null
  );
  const currentWidth = Math.min(width, maxWidth);
  const clamp = (value: number) =>
    Math.max(MIN_WIDTH, Math.min(maxWidth, value));

  useEffect(() => () => setDragging(false), [setDragging]);

  const finish = (event: PointerEvent<HTMLDivElement>, cancel = false) => {
    if (!drag.current) {
      return;
    }
    const next = cancel
      ? drag.current.original
      : clamp(drag.current.width + event.clientX - drag.current.x);
    drag.current = null;
    setWidth(next);
    saveWidth(next);
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const reset = () => {
    setWidth(DEFAULT_WIDTH);
    saveWidth(DEFAULT_WIDTH);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = clamp(currentWidth - 8);
        break;
      case "ArrowRight":
        next = clamp(currentWidth + 8);
        break;
      case "Home":
        next = MIN_WIDTH;
        break;
      case "End":
        next = maxWidth;
        break;
      case "Enter":
        next = DEFAULT_WIDTH;
        break;
      default:
        return;
    }
    event.preventDefault();
    setWidth(next);
    saveWidth(next);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: This focusable separator is an interactive window splitter, not a thematic break.
    <div
      aria-label="调整侧栏宽度"
      aria-orientation="vertical"
      aria-valuemax={maxWidth}
      aria-valuemin={MIN_WIDTH}
      aria-valuenow={currentWidth}
      aria-valuetext={`${currentWidth} 像素`}
      className="-right-1 absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px hover:after:bg-primary/50 focus-visible:after:w-0.5 focus-visible:after:bg-ring"
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      onLostPointerCapture={() => {
        if (drag.current) {
          setWidth(drag.current.original);
          drag.current = null;
          setDragging(false);
        }
      }}
      onPointerCancel={(event) => finish(event, true)}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) {
          return;
        }
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          x: event.clientX,
          width: currentWidth,
          original: width,
        };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (drag.current) {
          setWidth(clamp(drag.current.width + event.clientX - drag.current.x));
        }
      }}
      onPointerUp={(event) => finish(event)}
      role="separator"
      tabIndex={0}
      title="拖动调整侧栏宽度；双击或按 Enter 恢复默认宽度"
    />
  );
}

const subscribeHydration = () => () => {
  // Hydration is provided by React; there are no external events to unsubscribe.
};
const clientHydrated = () => true;
const serverHydrated = () => false;

export function SidebarResizeHandle() {
  // A suspended sidebar can hydrate after the provider has restored its width.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientHydrated,
    serverHydrated
  );
  const { isMobile, state } = useSidebar();
  return !hydrated || isMobile || state === "collapsed" ? null : (
    <ResizeHandle />
  );
}
