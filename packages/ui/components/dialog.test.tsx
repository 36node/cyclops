import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./confirm/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function renderDialog(children: ReactNode) {
  await act(() => {
    root.render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>登记</DialogTitle>
          <DialogDescription>输入名称</DialogDescription>
          {children}
        </DialogContent>
      </Dialog>
    );
  });
}

function key(target: Element, name: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

it("单行输入框回车复用主按钮，禁用、长按和输入法选词不会提交", async () => {
  const save = vi.fn();
  await renderDialog(
    <>
      <input aria-label="名称" />
      <button data-dialog-primary="" onClick={save} type="button">
        保存
      </button>
    </>
  );
  const input = document.querySelector("input");
  const button = document.querySelector<HTMLButtonElement>(
    "[data-dialog-primary]"
  );
  if (!(input && button)) {
    throw new Error("表单未打开");
  }
  expect(document.activeElement).toBe(input);
  key(input, "Enter", { isComposing: true });
  key(input, "Enter", { keyCode: 229 });
  key(input, "Enter", { repeat: true });
  button.disabled = true;
  key(input, "Enter");
  expect(save).not.toHaveBeenCalled();
  button.disabled = false;
  expect(key(input, "Enter")).toBe(true);
  expect(save).toHaveBeenCalledTimes(1);
});

it("多行输入、独立表单、选择框、已处理的按键和取消按钮保留原生行为", async () => {
  const submit = vi.fn();
  await renderDialog(
    <>
      <textarea aria-label="值" />
      <form>
        <input aria-label="表单" required />
      </form>
      <select aria-label="选择">
        <option>一</option>
      </select>
      <input aria-label="搜索" type="search" />
      <input
        aria-label="已处理"
        onKeyDown={(event) => event.preventDefault()}
      />
      <button type="button">取消</button>
      <button data-dialog-primary="" onClick={submit} type="button">
        确定
      </button>
    </>
  );
  for (const element of document.querySelectorAll(
    "textarea,select,input,button"
  )) {
    key(element, "Enter");
  }
  expect(submit).not.toHaveBeenCalled();
});

it.each([
  "Enter",
  "Escape",
])("删除对话框默认选中删除，%s 只触发一次对应回调", async (name) => {
  const cancel = vi.fn();
  const confirm = vi.fn();
  await act(() => {
    root.render(
      <ConfirmDialog
        confirmText="删除"
        description="确认删除"
        isOpen
        onCancel={cancel}
        onConfirm={confirm}
        variant="destructive"
      />
    );
  });
  const action = document.querySelector<HTMLButtonElement>(
    "[data-dialog-primary]"
  );
  if (!action) {
    throw new Error("确认框未打开");
  }
  expect(document.activeElement).toBe(action);
  key(action, "Escape", { isComposing: true });
  expect(cancel).not.toHaveBeenCalled();
  if (name === "Enter") {
    expect(key(action, "Enter", { repeat: true })).toBe(true);
    // jsdom 不模拟原生按钮在 Enter 后派发的 click。
    expect(key(action, "Enter")).toBe(false);
    act(() => action.click());
  } else {
    key(action, "Escape");
  }
  expect(confirm).toHaveBeenCalledTimes(name === "Enter" ? 1 : 0);
  expect(cancel).toHaveBeenCalledTimes(name === "Escape" ? 1 : 0);
});

it("禁用主操作时回车不会误选取消或提交", async () => {
  const cancel = vi.fn();
  const submit = vi.fn();
  await renderDialog(
    <>
      <button onClick={cancel} type="button">
        取消
      </button>
      <button data-dialog-primary="" disabled onClick={submit} type="button">
        部署
      </button>
    </>
  );
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) {
    throw new Error("弹窗未打开");
  }
  expect(document.activeElement).toBe(dialog);
  key(dialog, "Enter");
  expect(cancel).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

it("信息弹窗中的日志获得焦点后回车仍可关闭", async () => {
  const close = vi.fn();
  await act(() => {
    root.render(
      <Dialog onOpenChange={close} open>
        <DialogContent data-dialog-info="">
          <DialogTitle>日志</DialogTitle>
          <DialogDescription>执行记录</DialogDescription>
          <pre>ok</pre>
        </DialogContent>
      </Dialog>
    );
  });
  const log = document.querySelector("pre");
  if (!log) {
    throw new Error("日志未打开");
  }
  key(log, "Enter");
  expect(close).toHaveBeenCalledExactlyOnceWith(false);
});
