# App themes

## Three separate layers

| Layer | Storage | What it styles | Code |
|---|---|---|---|
| **App theme** | `MM_theme` | app chrome, cards, menus, buttons | `app-themes.js` (registry) + `mm-ui-legacy.css` (palettes) |
| **Page colour** | `MM_page_theme` | reader / qbank content surfaces | `page-themes.js` |
| **Session skin** | `MM_qbank_appearance_map` | MingMing / NBME / AMBOSS question layout | `qbank-appearance-map.js`, `platform-keys.js` |

A page colour is applied inside a session subtree and overrides the app
theme's surface tokens there. The "App theme" page colour follows whatever
app theme is active.

## The registry

`public/assets/app-themes.js` is the single list of app themes. Each entry:

```js
{
  id: "khyber",          // matches :root[data-theme='khyber']
  label: "Khyber",       // picker / menu text
  isDark: true,          // native chrome, toaster, qbank token choice
  family: "Khyber",      // grouping in the picker
  description: "…",      // card tooltip
  swatch: ["#171012", "#201418", "#C96674", "#F6EDEB"] // bg, surface, accent, text
}
```

`isDark` is metadata, never inferred from the id. Do not add a second theme
list anywhere: `UserSettings.js`, `local-menu.js`, `ui-components.js` and
`index.html` all derive from the registry.

## Token contract

The palette lives in `public/assets/mm-ui-legacy.css` under
`:root[data-theme='<id>']`.

Required by every theme:

```
--bg-primary --bg-secondary --bg-tertiary --nav-bg --border-color
--text-primary --text-secondary --accent-primary --accent-primary-hover
--correct --incorrect
```

Required by the Modern and Khyber families (full contract):

```
--modal-bg --text-tertiary --correct-answer-bg --wrong-answer-bg
--selected-answer-bg --hint-bg --hint-border --dropdown-bg
--glass-bg --glass-border --glass-shadow --modal-backdrop
--content-link --content-link-hover --hammer-filter
--hsl-bg --hsl-surface --hsl-raised --hsl-ink --hsl-muted
--hsl-accent --hsl-accent-ink --hsl-accent-soft --hsl-border
--hsl-correct --hsl-wrong
--background --foreground --card --card-foreground --popover
--popover-foreground --primary --primary-foreground --secondary
--secondary-foreground --muted --muted-foreground --accent
--accent-foreground --destructive --destructive-foreground
--border --input --ring
```

`color-scheme: light|dark` must also be set on the theme block.

### Why the HSL bridge

`index.css` is a compiled Tailwind artifact: many utilities consume
`hsl(var(--background))`-style triplets, while the app palette is hex.
A theme that does not define the triplets falls back to the light defaults
(dark text on dark surfaces). The `--hsl-*` triplets are the palette in HSL
form and the shadcn tokens point at them:

```css
--hsl-bg: 343 18% 8%;
--background: var(--hsl-bg);
```

`tests/electron/app-themes.test.cjs` converts each triplet back to RGB and
asserts it matches its hex token, so the two cannot drift.

## Depth & motion

Themes can tune elevation and motion through tokens in `mm-ui-legacy.css`:

```
--mm-radius-card --mm-radius-control
--mm-shadow-color --mm-shadow-1 --mm-shadow-2 --mm-shadow-3
--mm-lift --mm-press
--mm-tilt --mm-perspective
--mm-duration-fast --mm-duration-base --mm-ease-out
```

Defaults live in `:root`; Modern, Modern Dark, Khyber, Khyber Light, Light
and Dark have depth profiles. Radii are family traits (both Modern themes
share one value, both Khyber themes share one). `card-tilt.js` attaches one
delegated listener to the whole app and tilts the surfaces listed in its
selector (Home cards, tab cards, shared cards, sidebar items, settings
cards/chips, theme previews). It runs only for fine pointers and never under
`prefers-reduced-motion`. `--mm-tilt: 0deg` keeps a theme flat (Modern). `--mm-accent-ink` is the
foreground for controls sitting on `--accent-primary` (it flips to dark when
the accent is light, as in Modern Dark) and is reused for switch thumbs.

Radius remaps apply to the Modern/Khyber families: card surfaces, Home
cards, dialogs, the sidebar panel, the tab header back button and icon chip,
plus the `rounded-*` utility scale (`.rounded-xl/2xl/3xl` use the card radius,
`.rounded-lg/md` the control radius, `.rounded/sm/xs` half of it).
`rounded-full` is never remapped, so pills, badges and circular icons stay
round. Light and Dark keep their existing corner radii.

## Atmosphere

Modern, Modern Dark, Khyber, Khyber Light, Light and Dark paint a fixed
sparkle dot field over a tinted paper wash (`--mm-dots` / `--mm-tint` in
`mm-ui-legacy.css`). The dots sit on a pseudo-element of the page surface and
drift for 90 seconds on `transform`/`opacity` only; `prefers-reduced-motion`
stops the animation. A theme opts in by defining both variables; Surgical
Scrub and Champion Gold do not.

## Adding a theme

1. Add an entry to `APP_THEMES` in `public/assets/app-themes.js`.
2. Add a `:root[data-theme='<id>']` block to `mm-ui-legacy.css` with the
   contract above (copy the nearest family block and change colours).
3. Keep surfaces opaque (hex or `rgb`); translucent `--bg-secondary` /
   `--bg-tertiary` force the `!important` surface patches.
4. Run `npm run gate`. The theme test checks registry ↔ CSS parity, the
   token contract, HSL parity and text contrast (4.5:1 primary, 3:1 muted).

## Verification

- `node --test tests/electron/app-themes.test.cjs`
- Playwright sweep: switch every theme in Settings → Appearance, check Home,
  Settings, a reader, a qbank session and modals; watch for console errors and
  unstyled surfaces.
- Native widgets: check the Android status bar and a native `<select>` list in
  both a light and a dark theme.
