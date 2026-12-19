// ----------------------------------------------------------------
// class-names.js — the single cn() implementation
// ----------------------------------------------------------------
// clsx normalises the inputs, tailwind-merge resolves conflicting
// Tailwind classes (last one wins). Both are vendor aliases.
//
// Exports: cn
// Imports: vendor.js (clsx, twMerge)
// Used by: index.js, ui-components.js, every feature module
// ----------------------------------------------------------------

import { I as twMerge, J as clsx } from "./vendor.js";

function cn(...inputs) {
    return twMerge(clsx(inputs));
}

export { cn };
