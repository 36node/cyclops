import type React from "react";

import type { Adapter, AdapterContext } from "../types";

// 默认适配器实现
// biome-ignore lint/suspicious/noExplicitAny: adapter value type varies per component
export class BaseAdapter<TValue = any> implements Adapter<TValue> {
  valueProp: string | null;
  handlerName: string;
  getValue: (element: React.ReactElement) => TValue;
  setValue: (value: TValue, context: AdapterContext) => void;
  // biome-ignore lint/suspicious/noExplicitAny: coerceIn receives raw external values
  coerceIn?: (raw: any) => TValue;
  // biome-ignore lint/suspicious/noExplicitAny: coerceOut produces values for external consumers
  coerceOut?: (val: TValue) => any;

  // biome-ignore lint/nursery/useMaxParams: adapter requires all these config parameters
  constructor(
    valueProp: string | null,
    handlerName: string,
    getValue: (element: React.ReactElement) => TValue,
    setValue: (value: TValue, context: AdapterContext) => void,
    // biome-ignore lint/suspicious/noExplicitAny: coerceIn receives raw external values
    coerceIn?: (raw: any) => TValue,
    // biome-ignore lint/suspicious/noExplicitAny: coerceOut produces values for external consumers
    coerceOut?: (val: TValue) => any
  ) {
    this.valueProp = valueProp;
    this.handlerName = handlerName;
    this.getValue = getValue;
    this.setValue = setValue;
    this.coerceIn = coerceIn;
    this.coerceOut = coerceOut;
  }
}

// 便捷的适配器创建函数
// biome-ignore lint/suspicious/noExplicitAny: adapter value type varies per component
export function createAdapter<TValue = any>(config: {
  valueProp: string | null;
  handlerName: string;
  getValue: (element: React.ReactElement) => TValue;
  setValue: (value: TValue, context: AdapterContext) => void;
  // biome-ignore lint/suspicious/noExplicitAny: coerceIn receives raw external values
  coerceIn?: (raw: any) => TValue;
  // biome-ignore lint/suspicious/noExplicitAny: coerceOut produces values for external consumers
  coerceOut?: (val: TValue) => any;
}): Adapter<TValue> {
  return new BaseAdapter(
    config.valueProp,
    config.handlerName,
    config.getValue,
    config.setValue,
    config.coerceIn,
    config.coerceOut
  );
}

// 通用的事件处理适配器
// biome-ignore lint/suspicious/noExplicitAny: adapter value type varies per component
export const createEventAdapter = <TValue = any>(
  valueProp: string | null,
  handlerName: string,
  // biome-ignore lint/suspicious/noExplicitAny: coerceIn receives raw external values
  coerceIn?: (raw: any) => TValue,
  // biome-ignore lint/suspicious/noExplicitAny: coerceOut produces values for external consumers
  coerceOut?: (val: TValue) => any
): Adapter<TValue> =>
  createAdapter({
    valueProp,
    handlerName,
    getValue: (el) =>
      valueProp
        ? ((
            (el as React.ReactElement<Record<string, unknown>>).props as Record<
              string,
              unknown
            >
          )[valueProp] as unknown as TValue)
        : (undefined as unknown as TValue),
    setValue: (value, { onChange }) => onChange(value),
    coerceIn,
    coerceOut,
  });
