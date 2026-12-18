// ----------------------------------------------------------------
// card-tilt.js — pointer-driven 3D tilt for marked cards
// ----------------------------------------------------------------
// Attaches one delegated pointer listener to a container and writes
// --tilt-x / --tilt-y on the hovered [data-tilt] card. The CSS reads
// those plus the theme's --mm-tilt / --mm-perspective, so a theme can
// set its own tilt strength (0deg disables the effect visually).
//
// Guards: fine pointers only (never on touch), and nothing runs when
// prefers-reduced-motion is set.
//
// Exports: attachCardTilt
// Imports: none (leaf module)
// Used by: HomeScreen.js, UserSettings.js
// ----------------------------------------------------------------

// Surfaces that get the 3D treatment. Kept as one selector list so the
// delegated listener covers every screen (home, tabs, settings, sidebar)
// without marking each element in JSX.
const TILT_SELECTOR = [
    "[data-tilt]",
    ".home-card-grid > *",
    ".mm-card",
    ".mm-tab-card",
    ".mm-nav-item",
    ".mm-settings-nav-item",
    ".mm-settings-navcard",
    ".mm-theme-card",
    ".mm-notes-btn",
    ".mm-quick-resume"
].join(", ");

function media(query) {
    return typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query) : null;
}

function attachCardTilt(root) {
    if (!root || typeof window === "undefined") return () => {};
    const finePointer = media("(pointer: fine)");
    const reducedMotion = media("(prefers-reduced-motion: reduce)");
    let card = null;
    let frame = 0;
    let pending = null;

    const reset = () => {
        if (card) {
            card.style.removeProperty("--tilt-x");
            card.style.removeProperty("--tilt-y");
        }
        card = null;
        pending = null;
    };
    const apply = () => {
        frame = 0;
        if (!card || !pending) return;
        card.style.setProperty("--tilt-x", pending.x + "deg");
        card.style.setProperty("--tilt-y", pending.y + "deg");
    };
    const onMove = event => {
        if (finePointer && !finePointer.matches) return;
        if (reducedMotion && reducedMotion.matches) return;
        const target = event.target instanceof Element ? event.target.closest(TILT_SELECTOR) : null;
        if (!target || !root.contains(target)) {
            reset();
            return;
        }
        if (card && card !== target) reset();
        card = target;
        const rect = target.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const max = parseFloat(getComputedStyle(target).getPropertyValue("--mm-tilt")) || 0;
        if (!max) return;
        const px = (event.clientX - rect.left) / rect.width - 0.5;
        const py = (event.clientY - rect.top) / rect.height - 0.5;
        pending = {
            x: (-py * 2 * max).toFixed(2),
            y: (px * 2 * max).toFixed(2)
        };
        if (!frame) frame = requestAnimationFrame(apply);
    };
    const onLeave = () => reset();

    root.addEventListener("pointermove", onMove, { passive: !0 });
    root.addEventListener("pointerleave", onLeave);
    root.addEventListener("pointercancel", onLeave);
    return () => {
        root.removeEventListener("pointermove", onMove);
        root.removeEventListener("pointerleave", onLeave);
        root.removeEventListener("pointercancel", onLeave);
        if (frame) cancelAnimationFrame(frame);
        reset();
    };
}

export { attachCardTilt };
