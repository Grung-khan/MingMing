// ----------------------------------------------------------------
// ConfirmationModal.js — Confirmation dialog component
// ----------------------------------------------------------------
// Modal dialog for confirm/cancel actions with variant styles
// (danger, info, warning). Renders icon, title, message, and
// confirm/cancel buttons. Auto-closes optional.
//
// Exports: ConfirmationModal
// Imports: vendor.js (React)
// Used by: AdminPage, UserSettings, data management flows
// ----------------------------------------------------------------

import { b as React } from "./vendor.js";

const ConfirmationModal = ({isOpen, title, message, confirmText = "Confirm", cancelText = "Cancel", onConfirm, onCancel, type = "warning", className, confirmTextColor, cancelTextColor}) => {
    if (!isOpen) return null;
    const variantStyles = (() => {
        switch (type) {
          case "danger":
            return {
                headerBg: "bg-red-600",
                confirmBg: "bg-red-600 hover:bg-red-700",
                icon: "⚠️"
            };

          case "info":
            return {
                headerBg: "bg-[var(--accent-primary)]",
                confirmBg: "bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)]",
                icon: "ℹ️"
            };

          default:
            return {
                headerBg: "bg-[var(--accent-primary)]",
                confirmBg: "bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)]",
                icon: "⚠️"
            };
        }
    })();
    return React.jsx("div", {
        className: `${className || ""} fixed inset-0 flex items-center justify-center z-50 bg-black/60 backdrop-blur-sm p-4`,
        onClick: onCancel,
        children: React.jsx("div", {
            className: "bg-[var(--bg-secondary)] rounded-2xl shadow-lift max-w-md w-full border border-[var(--border-color)]/50 animate-modal-in",
            onClick: event => event.stopPropagation(),
            children: React.jsxs("div", {
                className: "p-6",
                children: [ React.jsxs("div", {
                    className: "flex items-center gap-3 mb-4",
                    children: [ React.jsx("span", {
                        className: "text-2xl",
                        children: variantStyles.icon
                    }), React.jsx("h3", {
                        className: "text-lg font-bold text-[var(--text-primary)]",
                        children: title
                    }) ]
                }), React.jsx("p", {
                    className: "mb-6 text-[var(--text-secondary)] leading-relaxed",
                    children: message
                }), React.jsxs("div", {
                    className: "flex justify-end gap-3",
                    children: [ React.jsx("button", {
                        onClick: onCancel,
                        className: `px-4 py-2.5 font-medium rounded-xl transition-all duration-200 bg-[var(--bg-tertiary)] ${cancelTextColor || "text-[var(--text-primary)]"} border border-[var(--border-color)]/50 hover:bg-[var(--bg-primary)] hover:-translate-y-[1px]`,
                        children: cancelText
                    }), React.jsx("button", {
                        onClick: onConfirm,
                        className: `px-4 py-2.5 ${confirmTextColor || "text-white"} font-medium rounded-xl transition-all duration-200 hover:-translate-y-[1px] hover:shadow-soft-lg active:translate-y-0 ${variantStyles.confirmBg}`,
                        children: confirmText
                    }) ]
                }) ]
            })
        })
    });
};

export { ConfirmationModal };
