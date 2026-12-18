import type { KeyboardEvent as ReactKeyboardEvent } from "react";

function composing(event: KeyboardEvent) {
  // Safari 在输入法结束时可能只保留 229。
  return event.isComposing || event.keyCode === 229;
}

function primaryButton(dialog: HTMLElement) {
  return dialog.querySelector<HTMLButtonElement>(
    dialog.hasAttribute("data-dialog-info")
      ? '[data-slot="dialog-close"]'
      : "button[data-dialog-primary]"
  );
}

/** 纯确认框默认聚焦主按钮。表单仍由 Radix 聚焦首个输入框。 */
function onOpenAutoFocus(event: Event) {
  const dialog = event.currentTarget;
  if (event.defaultPrevented || !(dialog instanceof HTMLElement)) {
    return;
  }
  const primary = primaryButton(dialog);
  if (primary && !dialog.querySelector("input, textarea, select")) {
    event.preventDefault();
    (primary.disabled ? dialog : primary).focus({ preventScroll: true });
  }
}

function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
  const { currentTarget: dialog, target } = event;
  if (
    event.key !== "Enter" ||
    event.defaultPrevented ||
    composing(event.nativeEvent) ||
    !(target instanceof HTMLElement) ||
    target.closest('[role="dialog"], [role="alertdialog"]') !== dialog ||
    target.isContentEditable ||
    target.closest(
      'textarea, select, [role="combobox"], [role="listbox"], [role="menu"]'
    )
  ) {
    return;
  }

  if (event.repeat) {
    event.preventDefault();
    return;
  }
  // 原生表单保留必填校验及各自的提交按钮。Tab 到取消等按钮后也尊重焦点。
  if (
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    target.closest('form, button, a, [role="button"], input[type="search"]')
  ) {
    return;
  }
  const primary = primaryButton(dialog);
  if (primary) {
    event.preventDefault();
    if (!primary.disabled) {
      primary.click();
    }
  }
}

function onEscapeKeyDown(event: KeyboardEvent) {
  if (composing(event) || event.repeat) {
    event.preventDefault();
  }
}

export const dialogKeyboard = { onEscapeKeyDown, onKeyDown, onOpenAutoFocus };
