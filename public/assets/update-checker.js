// update-checker.js — startup app update check against GitHub Releases.
// Shows a modal with changelog + Download now / Ask later. No caching.
// Storage keys live in constants.js (LS_KEYS) like every other app key.

import { LS_KEYS } from "./constants.js";
import { escapeHtml } from "./html-utils.js";
import { toastApi } from "./toast.js";
import { isNewer } from "./version-utils.js";
import { fetchLatestRelease, pickAsset } from "./update-service.js";

// ---- update-notes markdown (pure block: tested by update-checker.test.cjs) ----
// A release body is untrusted markdown from GitHub. This renderer is
// deliberately small and DOM-free:
//   - every text run is escaped BEFORE any markup is added, so raw HTML in the
//     release body can only ever show up as literal text;
//   - generated tags are held in slots and restored last, so an emphasis or
//     link pass can never rewrite the HTML this renderer itself emitted;
//   - a link only becomes an anchor when its target starts with http(s) -
//     javascript:, data: and relative targets stay plain text.
// The modal's vertical sizing contract lives here too: the card never grows
// past the viewport, the changelog body is the only scrolling region, and the
// header/actions stay visible. The surface styling itself is in
// mm-ui-legacy.css (`.mm-update-*`).

const UPDATE_MODAL_MAX_HEIGHT = "min(80vh, 720px)";
const MD_SLOT = "\u0000";

function renderInlineMarkdown(raw) {
    const slots = [];
    const hold = function (html) {
        slots.push(html);
        return MD_SLOT + (slots.length - 1) + MD_SLOT;
    };
    // A literal NUL in the release body could forge a slot marker.
    let text = escapeHtml(raw).replace(/\u0000/g, "");

    // Inline code first: its content is literal and must not be emphasized.
    text = text.replace(/`([^`]+)`/g, function (_match, content) {
        return hold('<code class="mm-update-md-code">' + content + "</code>");
    });

    // Links: the escaped target must still start with http(s).
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, function (_match, label, href) {
        return hold('<a class="mm-update-md-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + "</a>");
    });

    text = text.replace(/\*\*([^*]+)\*\*/g, function (_match, content) {
        return hold("<strong>" + content + "</strong>");
    });
    text = text.replace(/__([^_]+)__/g, function (_match, content) {
        return hold("<strong>" + content + "</strong>");
    });
    text = text.replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<em>$2</em>");
    text = text.replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");

    // Restore held HTML until no slot marker is left. Slots can reference
    // earlier slots (bold around code), never themselves, so this terminates.
    const slotPattern = /\u0000(\d+)\u0000/g;
    for (let pass = 0; pass <= slots.length && text.indexOf(MD_SLOT) !== -1; pass += 1) {
        const next = text.replace(slotPattern, function (_match, index) {
            const slot = slots[Number(index)];
            return slot === undefined ? "" : slot;
        });
        if (next === text) break;
        text = next;
    }
    return text;
}

function renderUpdateNotesMarkdown(markdown) {
    // HTML comments carry no information for the user; drop them before the
    // escape pass so they do not show up as literal text.
    const source = String(markdown == null ? "" : markdown)
        .replace(/\r\n?/g, "\n")
        .replace(/<!--[\s\S]*?-->/g, "");
    if (!source.trim()) return "";

    const lines = source.split("\n");
    const out = [];
    let paragraph = [];
    let index = 0;

    const flushParagraph = function () {
        if (!paragraph.length) return;
        out.push('<p class="mm-update-md-p">' + paragraph.map(renderInlineMarkdown).join("<br>") + "</p>");
        paragraph = [];
    };

    while (index < lines.length) {
        const line = lines[index];

        const fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/);
        if (fence) {
            flushParagraph();
            const marker = fence[1][0];
            const language = fence[2].replace(/[^\w+#.-]/g, "");
            const closing = new RegExp("^\\s*" + marker + "{3,}");
            const codeLines = [];
            index += 1;
            while (index < lines.length && !closing.test(lines[index])) {
                codeLines.push(lines[index]);
                index += 1;
            }
            index += 1; // closing fence (or past the end for an unclosed one)
            out.push(
                '<pre class="mm-update-md-pre"><code' +
                (language ? ' class="language-' + language + '"' : "") +
                ">" + escapeHtml(codeLines.join("\n")) + "</code></pre>"
            );
            continue;
        }

        if (/^\s*$/.test(line)) {
            flushParagraph();
            index += 1;
            continue;
        }

        const heading = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
        if (heading) {
            flushParagraph();
            const level = heading[1].length;
            out.push('<h' + level + ' class="mm-update-md-heading">' + renderInlineMarkdown(heading[2]) + "</h" + level + ">");
            index += 1;
            continue;
        }

        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
            flushParagraph();
            out.push('<hr class="mm-update-md-hr">');
            index += 1;
            continue;
        }

        if (/^\s*>/.test(line)) {
            flushParagraph();
            const quote = [];
            while (index < lines.length && /^\s*>/.test(lines[index])) {
                quote.push(renderInlineMarkdown(lines[index].replace(/^\s*>\s?/, "")));
                index += 1;
            }
            out.push('<blockquote class="mm-update-md-quote">' + quote.join("<br>") + "</blockquote>");
            continue;
        }

        if (/^\s*[-*+]\s+/.test(line)) {
            flushParagraph();
            const items = [];
            while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
                items.push(renderInlineMarkdown(lines[index].replace(/^\s*[-*+]\s+/, "")));
                index += 1;
            }
            out.push('<ul class="mm-update-md-list">' + items.map(item => "<li>" + item + "</li>").join("") + "</ul>");
            continue;
        }

        if (/^\s*\d+[.)]\s+/.test(line)) {
            flushParagraph();
            const items = [];
            while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
                items.push(renderInlineMarkdown(lines[index].replace(/^\s*\d+[.)]\s+/, "")));
                index += 1;
            }
            out.push('<ol class="mm-update-md-list">' + items.map(item => "<li>" + item + "</li>").join("") + "</ol>");
            continue;
        }

        paragraph.push(line.trim());
        index += 1;
    }

    flushParagraph();
    return out.join("");
}

function applyUpdateModalLayout(card, notes) {
    if (!card || !card.style || !notes || !notes.style) return;
    // The card is the viewport-bounded column; only the notes scroll.
    card.style.display = "flex";
    card.style.flexDirection = "column";
    card.style.maxHeight = UPDATE_MODAL_MAX_HEIGHT;
    card.style.overflow = "hidden";
    notes.style.flex = "1 1 auto";
    notes.style.minHeight = "0";
    notes.style.maxHeight = "none";
    notes.style.overflowY = "auto";
    // Markdown output is real HTML; pre-wrap would double the line spacing.
    notes.style.whiteSpace = "normal";
    // Header and actions keep their natural height when the card is short.
    const head = typeof card.querySelector === "function" ? card.querySelector(".mm-update-head") : null;
    const actions = typeof card.querySelector === "function" ? card.querySelector(".mm-update-actions") : null;
    if (head && head.style) head.style.flexShrink = "0";
    if (actions && actions.style) actions.style.flexShrink = "0";
}
// ---- end update-notes markdown ----

(function () {
  "use strict";

  // "Ask later" suppresses the auto check for 8 hours. There is deliberately
  // no fetch cooldown: every app launch checks once unless the user deferred
  // the prompt recently.

  const DEFER_MS = 8 * 60 * 60 * 1000;

  function deferredRecently() {
    try {
      const at = Number(localStorage.getItem(LS_KEYS.UPDATE_LAST_PROMPT_DATE));
      return Number.isFinite(at) && Date.now() - at < DEFER_MS;
    } catch (_) { return false; }
  }

  function markDeferred() {
    try { localStorage.setItem(LS_KEYS.UPDATE_LAST_PROMPT_DATE, String(Date.now())); } catch (_) {} // best-effort UI preference
  }

  function getCurrentVersion() {
    const raw = (window.__APP_VERSION__ || "").trim();
    if (!raw) return "";
    return raw.split("-")[0].replace(/^v/i, "");
  }

  function closeOverlay() {
    const el = document.getElementById("mm-update-modal");
    if (el) el.remove();
  }

  function showUpdateModal(latest, current) {
    closeOverlay();
    // Styling lives in mm-ui-legacy.css: the theme safety net rewrites inline
    // theme-variable backgrounds to transparent, which made the card
    // see-through. Class-based surfaces stay solid. Layout-only inline styles
    // (no colours) are applied below for the vertical sizing contract.
    const overlay = document.createElement("div");
    overlay.id = "mm-update-modal";
    overlay.className = "mm-update-overlay";

    const card = document.createElement("div");
    card.className = "mm-update-card";

    const assetUrl = pickAsset(latest.assets);
    const downloadUrl = assetUrl || latest.htmlUrl;
    const notesSource = latest.body && latest.body.trim()
      ? latest.body
      : "See the release page for details.";

    card.innerHTML = `
      <div class="mm-update-head">
        <div class="mm-update-icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        </div>
        <div>
          <h2 class="mm-update-title">Update available</h2>
          <p class="mm-update-sub">v${escapeHtml(latest.version)} — you're on v${escapeHtml(current)}</p>
        </div>
      </div>
      <div class="mm-update-notes mm-update-notes--md">${renderUpdateNotesMarkdown(notesSource)}</div>
      <div class="mm-update-actions">
        <button id="mm-update-later" class="mm-update-btn mm-update-btn--later">Ask later</button>
        <button id="mm-update-now" class="mm-update-btn mm-update-btn--now">Download now</button>
      </div>
    `;

    overlay.appendChild(card);
    document.body.appendChild(overlay);

    applyUpdateModalLayout(card, card.querySelector(".mm-update-notes"));

    document.getElementById("mm-update-now").onclick = async function () {
      try {
        if (window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === "function") {
          await window.__TAURI__.core.invoke("open_external_url", { url: downloadUrl });
        } else {
          window.open(downloadUrl, "_blank");
        }
      } catch (e) {
        try { window.open(downloadUrl, "_blank"); } catch (_) {}
      }
      markDeferred();
      closeOverlay();
    };

    document.getElementById("mm-update-later").onclick = function () {
      markDeferred();
      closeOverlay();
    };

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) {
        markDeferred();
        closeOverlay();
      }
    });
  }

  function showToast(msg) {
    try {
      toastApi.message(msg);
      return;
    } catch (_) {}
    // Fallback: transient banner
    const el = document.createElement("div");
    el.textContent = msg;
    el.style.cssText = "position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1e293b;color:#fff;padding:10px 16px;border-radius:8px;z-index:9999;font-size:13px;box-shadow:0 4px 20px rgba(0,0,0,.4);";
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }

  async function checkForUpdates(opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    // Web/PWA: native release assets (.exe/.deb/.apk) are not the right
    // update path. The PWA ships a static version.json and reloads in place.
    if (!window.__TAURI__) {
      const pwa = window.__MM_PWA_UPDATE__;
      if (pwa) {
        const info = await pwa.checkPwaUpdate();
        if (info && info.available) pwa.showPwaUpdateBanner(info);
        else if (manual) showToast(info ? "Web app is up to date (v" + info.current + ")." : "Couldn't check for a web update right now.");
        return;
      }
      if (manual) showToast("Web updater is not available in this build.");
      return;
    }
    const current = getCurrentVersion();
    if (!current || current === "dev") {
      if (manual) showToast("Unable to determine current version.");
      return;
    }

    // Every launch checks for a new release. The only thing that suppresses
    // the startup check is the user choosing "Ask later" in the last 8 hours.
    // A manual check always runs.
    if (!manual && deferredRecently()) return;

    const latest = await fetchLatestRelease();

    if (!latest) {
      if (manual) showToast("Couldn't check for updates right now. Please try again later.");
      return;
    }

    if (!isNewer(latest.version, current)) {
      if (manual) showToast("You're up to date (v" + current + ").");
      return;
    }

    showUpdateModal(latest, current);
  }

  function autoStart() {
    if (!window.__TAURI__) return; // web/PWA handled by pwa-update.js
    try {
      const auto = localStorage.getItem(LS_KEYS.UPDATE_AUTO_CHECK);
      if (auto === "false") return;
    } catch (_) {}
    setTimeout(function () { checkForUpdates({ manual: false }); }, 4000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoStart);
  } else {
    autoStart();
  }

  // Public API
  window.checkForUpdates = function (manual) { return checkForUpdates({ manual: manual !== false }); };
  window.__MM_UPDATE__ = { checkForUpdates: checkForUpdates };
})();
