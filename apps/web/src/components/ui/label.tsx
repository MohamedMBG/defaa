"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cva, type VariantProps } from "class-variance-authority";

import { ar } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const labelVariants = cva(
  "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
);

/**
 * `required` draws the red asterisk every mandatory field carries. The star is
 * decorative (`aria-hidden`); assistive technology reads «إلزامي» instead, and
 * the input itself should still carry `aria-required` / `required`. The word is
 * read from the catalogue directly rather than through `useI18n`, so a label
 * rendered outside the provider (an isolated component test) cannot throw.
 */
const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
    VariantProps<typeof labelVariants> & { required?: boolean }
>(({ className, required, children, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn(labelVariants(), className)} {...props}>
    {children}
    {required && (
      <>
        <span aria-hidden="true" className="ms-1 align-top text-base leading-none text-destructive">
          *
        </span>
        <span className="sr-only"> ({ar["common.required"]})</span>
      </>
    )}
  </LabelPrimitive.Root>
));
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };
