import React from "react";

import type { FormContextType, FormZodType } from "./types";

// Form Context
export const FormContext =
  React.createContext<FormContextType<FormZodType> | null>(null);

// Hook 获取 Form Context
export const useFormContext = <
  TSchema extends FormZodType,
>(): FormContextType<TSchema> | null => {
  const context = React.useContext(FormContext);

  if (process.env.NODE_ENV === "development" && !context) {
    console.warn("useFormContext must be used inside <FormProvider>");
  }

  return context as FormContextType<TSchema> | null;
};

// Provider 组件
export type FormProviderProps<TSchema extends FormZodType> = {
  children: React.ReactNode;
  value: FormContextType<TSchema>;
};

export function FormProvider<TSchema extends FormZodType>({
  children,
  value,
}: FormProviderProps<TSchema>) {
  return (
    <FormContext.Provider
      value={value as unknown as FormContextType<FormZodType>}
    >
      {children}
    </FormContext.Provider>
  );
}
