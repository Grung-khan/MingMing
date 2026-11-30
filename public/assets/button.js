// ----------------------------------------------------------------
// button.js — Button component with variant/size support
// ----------------------------------------------------------------
// Provides a reusable Button component built on cva with multiple
// variants (default, destructive, outline, secondary, ghost, link)
// and sizes. Integrates click sound feedback via useClickSound.
//
// Exports: Button
// Imports: vendor.js (React, jsxRuntime, Slot, cva),
//          index.js (useClickSound, cn)
// Used by: AdminPage, HomeScreen, SessionSetup, many others
// ----------------------------------------------------------------

import { r as React, b as jsxRuntime, dd as Slot, cJ as cva } from "./vendor.js";

import { useHaptics as useClickSound, cn as cn } from "./index.js";

const buttonVariants = cva("inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", {
    variants: {
        variant: {
            default: "bg-primary text-primary-foreground shadow-soft hover:bg-primary/90 hover:shadow-soft-lg hover:-translate-y-[1px] active:translate-y-0 active:shadow-soft",
            destructive: "bg-destructive text-destructive-foreground shadow-soft hover:bg-destructive/90 hover:shadow-soft-lg hover:-translate-y-[1px] active:translate-y-0",
            outline: "border border-input bg-background shadow-soft hover:bg-accent hover:text-accent-foreground hover:-translate-y-[1px]",
            secondary: "bg-secondary text-secondary-foreground shadow-soft hover:bg-secondary/80 hover:-translate-y-[1px]",
            ghost: "hover:bg-accent hover:text-accent-foreground",
            link: "text-primary underline-offset-4 hover:underline"
        },
        size: {
            default: "h-9 px-4 py-2",
            sm: "h-8 rounded-lg px-3 text-xs",
            lg: "h-10 rounded-lg px-8",
            icon: "h-9 w-9"
        }
    },
    defaultVariants: {
        variant: "default",
        size: "default"
    }
}), Button = React.forwardRef(({className: className, variant: variant, size: size, asChild: asChild = false, onClick: onClick, ...restProps}, ref) => {
    const Comp = asChild ? Slot : "button", clickSound = useClickSound();
    return jsxRuntime.jsx(Comp, {
        className: cn(buttonVariants({
            variant: variant,
            size: size,
            className: className
        })),
        ref: ref,
        onClick: event => {
            restProps.disabled || clickSound.click(), onClick?.(event);
        },
        ...restProps
    });
});

Button.displayName = "Button";

export { Button };
