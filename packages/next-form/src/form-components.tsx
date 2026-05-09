import { cva, type VariantProps } from "class-variance-authority";
import type React from "react";

import { useFormContext } from "./context";
import { cn } from "./utils/cn";

// FormItem 样式变体
const formItemVariants = cva("space-y-2", {
  variants: {
    orientation: {
      vertical: "flex flex-col",
      horizontal: "grid grid-cols-3 items-center gap-4 space-y-0",
    },
  },
  defaultVariants: {
    orientation: "vertical",
  },
});

export type FormItemProps = React.HTMLAttributes<HTMLDivElement> &
  VariantProps<typeof formItemVariants>;

export function FormItem({
  className,
  orientation,
  ref,
  ...props
}: FormItemProps & { ref?: React.Ref<HTMLDivElement> }) {
  return (
    <div
      className={cn(formItemVariants({ orientation }), className)}
      ref={ref}
      {...props}
    />
  );
}

// FormLabel
export type FormLabelProps = React.LabelHTMLAttributes<HTMLLabelElement> & {
  required?: boolean;
};

export function FormLabel({
  className,
  required,
  children,
  ref,
  ...props
}: FormLabelProps & { ref?: React.Ref<HTMLLabelElement> }) {
  const formContext = useFormContext();
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: label is associated via htmlFor prop passed through rest props
    <label
      className={cn(
        "font-medium text-foreground text-sm leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        className
      )}
      ref={ref}
      {...props}
    >
      {children}
      {formContext?.requireMark === "required" && required && (
        <span className="font-normal text-muted-foreground">（必填）</span>
      )}
      {formContext?.requireMark === "optional" && !required && (
        <span className="font-normal text-muted-foreground">（可选）</span>
      )}
    </label>
  );
}

// FormDescription
export function FormDescription({
  className,
  ref,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement> & {
  ref?: React.Ref<HTMLParagraphElement>;
}) {
  return (
    <p
      className={cn("text-muted-foreground text-sm leading-5", className)}
      ref={ref}
      {...props}
    />
  );
}

// FormMessage（错误或帮助信息）
export type FormMessageProps = React.HTMLAttributes<HTMLParagraphElement> & {
  error?: boolean;
};

export function FormMessage({
  className,
  error,
  children,
  ref,
  ...props
}: FormMessageProps & { ref?: React.Ref<HTMLParagraphElement> }) {
  if (!children) {
    return null;
  }

  return (
    <p
      className={cn(
        "wrap-anywhere min-w-0 font-medium text-sm",
        error !== false ? "text-destructive" : "text-muted-foreground",
        className
      )}
      ref={ref}
      {...props}
    >
      {children}
    </p>
  );
}
