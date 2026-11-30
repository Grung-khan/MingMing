// ----------------------------------------------------------------
// switch.js — Toggle switch component
// ----------------------------------------------------------------
// Provides a toggle Switch component wrapping Radix SwitchRoot
// and SwitchThumb with styled checked/unchecked states.
//
// Exports: Switch
// Imports: vendor.js (React, SwitchRoot, SwitchThumb),
//          index.js (cn utility)
// Used by: UserSettings, AdminPage, settings panels
// ----------------------------------------------------------------

import { b as React, cV as SwitchRoot, cW as SwitchThumb } from "./vendor.js";

import { cn as cn } from "./index.js";

function Switch({className: rootClassName, ...props}) {
    return React.jsx(SwitchRoot, {
        "data-slot": "switch",
        className: cn("peer data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-gray-300 focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 inline-flex h-8 w-14 shrink-0 items-center rounded-full border border-transparent shadow-sm transition-all outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50", rootClassName),
        ...props,
        children: React.jsx(SwitchThumb, {
            "data-slot": "switch-thumb",
            className: cn("bg-white pointer-events-none block h-7 w-7 rounded-full shadow-md ring-0 transition-transform data-[state=checked]:translate-x-6 data-[state=unchecked]:translate-x-0.5")
        })
    });
}

export { Switch };
