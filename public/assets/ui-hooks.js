// ----------------------------------------------------------------
// ui-hooks.js — shared React hooks for UI chrome.
// ----------------------------------------------------------------
// Small, dependency-free hooks used by more than one feature module.
// Import from here instead of copying a hook into a second module.
//
// Exports: useDraggableWindow
// ----------------------------------------------------------------
import { r as React } from "./vendor.js";

// Draggable floating windows (left/top, same technique everywhere).
// Returns a ref for the window node and the props for its drag handle.
export function useDraggableWindow() {
    const nodeRef = React.useRef(null), dragStateRef = React.useRef(null);
    const dragRef = React.useCallback(node => {
        nodeRef.current = node;
    }, []);
    const lockSelect = () => {
        document.body.style.userSelect = "none";
        document.body.style.webkitUserSelect = "none";
    }, unlockSelect = () => {
        document.body.style.userSelect = "";
        document.body.style.webkitUserSelect = "";
    };
    React.useEffect(() => () => {
        // A modal can unmount mid-drag (Escape); never leave the page locked.
        unlockSelect();
        document.documentElement.classList.remove("mm-drag-active");
    }, []);
    const onPointerMove = React.useCallback(e => {
        const d = dragStateRef.current, node = nodeRef.current;
        if (!d || !node) return;
        e.preventDefault();
        const maxX = Math.max(0, window.innerWidth - d.w), maxY = Math.max(0, window.innerHeight - d.h);
        const x = Math.min(Math.max(0, e.clientX - d.offX), maxX);
        const y = Math.min(Math.max(0, e.clientY - d.offY), maxY);
        node.style.left = `${x}px`;
        node.style.top = `${y}px`;
    }, []);
    const endDrag = React.useCallback(e => {
        if (!dragStateRef.current) return;
        dragStateRef.current = null;
        unlockSelect();
        nodeRef.current && nodeRef.current.classList.remove("mm-dragging");
        document.documentElement.classList.remove("mm-drag-active");
        document.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("pointerup", endDrag);
        document.removeEventListener("pointercancel", endDrag);
    }, [ onPointerMove ]);
    const onPointerDown = React.useCallback(e => {
        const node = nodeRef.current;
        if (!node) return;
        if (e.button != null && 0 !== e.button) return;
        if (e.target.closest && e.target.closest("button, a, input, select, textarea, [data-no-drag]")) return;
        e.preventDefault();
        const r = node.getBoundingClientRect();
        // Freeze the rendered geometry and switch to explicit left/top so the
        // drag moves the box directly. `left`/`top` are not in the global `*`
        // transition list, so the window follows the cursor with no easing.
        node.style.position = "fixed";
        node.style.left = `${r.left}px`;
        node.style.top = `${r.top}px`;
        node.style.width = `${r.width}px`;
        node.style.height = `${r.height}px`;
        node.style.maxWidth = "none";
        node.style.maxHeight = "none";
        node.style.margin = "0";
        node.style.transform = "none";
        lockSelect();
        node.classList.add("mm-dragging");
        document.documentElement.classList.add("mm-drag-active");
        dragStateRef.current = {
            offX: e.clientX - r.left,
            offY: e.clientY - r.top,
            w: r.width,
            h: r.height
        };
        document.addEventListener("pointermove", onPointerMove);
        document.addEventListener("pointerup", endDrag);
        document.addEventListener("pointercancel", endDrag);
    }, [ onPointerMove, endDrag ]);
    return { dragRef, handleProps: { onPointerDown } };
}
