// ----------------------------------------------------------------
// toast.js — the toast API and the one Toaster mount
// ----------------------------------------------------------------
// `toastApi` is the app-facing wrapper re-exported by index.js; the
// Toaster element itself is mounted once by AppBootstrap.
//
// Exports: toastApi, AppToaster
// Imports: vendor.js (React, jsx runtime, sonner toast/Toaster),
//          app-themes.js (isDarkTheme)
// ----------------------------------------------------------------

import { b as jsxRuntime, r as React, t as toast, T as Toaster } from "./vendor.js";
import { isDarkTheme } from "./app-themes.js";

const toastApi = {
    success: (...e) => toast.success(...e),
    error: (...e) => toast.error(...e),
    info: (...e) => toast.info(...e),
    warning: (...e) => toast.warning(...e),
    loading: toast.loading,
    promise: toast.promise,
    custom: toast.custom,
    message: toast.message,
    dismiss: toast.dismiss
};

const AppToaster = ({...props}) => {
    const [theme, setTheme] = React.useState("dark");
    React.useEffect(() => {
        const sync = () => {
            const id = document.documentElement.getAttribute("data-theme");
            setTheme(isDarkTheme(id) ? "dark" : "light");
        };
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(document.documentElement, {
            attributes: !0,
            attributeFilter: [ "data-theme" ]
        });
        return () => observer.disconnect();
    }, []);
    return jsxRuntime.jsx(Toaster, {
        theme: theme,
        className: "toaster group",
        position: "top-center",
        toastOptions: {
            duration: 2e3,
            style: {
                backgroundColor: "var(--bg-secondary)",
                color: "var(--text-primary)",
                borderColor: "var(--border-color)",
                boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)"
            },
            classNames: {
                toast: "group toast group-[.toaster]:max-w-[400px] group-[.toaster]:w-[calc(100vw-2rem)]",
                description: "group-[.toast]:!text-[var(--text-secondary)]",
                actionButton: "group-[.toast]:!bg-[var(--accent-primary)] group-[.toast]:!text-white",
                cancelButton: "group-[.toast]:!bg-[var(--bg-tertiary)] group-[.toast]:!text-[var(--text-secondary)] group-[.toast]:!border-[var(--border-color)]"
            }
        },
        ...props
    });
};

export { toastApi, AppToaster };
