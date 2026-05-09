"use client";

import { useEffect, useRef } from "react";
import type { Path } from "react-hook-form";
import type { z } from "zod";

import { useFormContext } from "./context";
import type { FormZodType } from "./types";

export type HiddenFieldProps = {
  name: string;
  // biome-ignore lint/suspicious/noExplicitAny: hidden field value can be any form value type
  value: any;
};

export function HiddenField({ name, value }: HiddenFieldProps) {
  const context = useFormContext();
  const formRef = useRef(context?.form);
  formRef.current = context?.form;
  const formReady = !!context?.form;

  useEffect(() => {
    if (!formReady) {
      return;
    }
    formRef.current?.setValue(name as Path<z.infer<FormZodType>>, value, {
      shouldDirty: false,
      shouldValidate: false,
      shouldTouch: false,
    });
  }, [name, value, formReady]);

  return null;
}
