import * as React from "react";

import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[88px] w-full rounded-xl border border-input bg-muted/25 px-3.5 py-2.5 text-sm text-foreground transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-muted-foreground/80 hover:border-foreground/25 hover:bg-muted/40 focus:bg-background focus:outline-none focus-visible:outline-none focus:border-sky-500/65 focus:ring-[3px] focus:ring-sky-500/15 dark:focus:border-sky-400/65 dark:focus:ring-sky-400/18 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
