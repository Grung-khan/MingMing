# Update Checker

Source of truth: `public/assets/update-checker.js` (ES module, imports
`LS_KEYS` from `constants.js`). Modal styling lives in
`public/assets/mm-ui-legacy.css` (`.mm-update-*`).

## Release feed

- `GET https://api.github.com/repos/Grung-khan/MingMing-releases/releases/latest`
- Needs a **published, non-draft, non-prerelease** GitHub Release on the
  **releases** repo. A bare git tag on the code repo (`Grung-khan/MingMing`)
  does nothing; the checker only reads Releases.
- Current version comes from `window.__APP_VERSION__`, injected into
  `index.html` by `vite.config.js` / `scripts/prepare-tauri-build.cjs`.
  Empty or `dev` skips the check.

## Behaviour

- **Every app launch checks once**, ~4 s after load. There is no fetch
  cooldown.
- **Ask later** (or dismissing the backdrop / starting a download) stores a
  timestamp in `mm_update_last_prompt_date`; auto checks then stop for **8
  hours**. A manual check always runs. Legacy `YYYY-M-D` values are treated as
  expired, so no migration is needed.
- `mm_update_auto_check === "false"` disables the startup check only.
- Manual check: Settings → **Check now** → `window.checkForUpdates(true)`.
- **Download now** opens the asset for the current platform (APK / setup.exe /
  deb / rpm) in the external browser; with no matching asset it opens the
  release page.

## Storage keys

Declared in `public/assets/constants.js` (`LS_KEYS`) — do not re-type the
literals elsewhere.

| Key | Value | Meaning |
|---|---|---|
| `mm_update_last_prompt_date` | epoch ms (string) | time the prompt was deferred; auto checks skip for 8 hours |
| `mm_update_auto_check` | `"false"` | disables the startup check |

The retired `mm_update_last_check` key is no longer read.

## Modal

- Class-based, not inline: the theme safety net rewrites inline
  `--bg-primary` backgrounds to transparent, which made the old card
  see-through.
- Opaque surfaces in every theme; `z-index: 1000000` so the prompt sits above
  app dialogs.
- Guarded by `tests/electron/update-checker.test.cjs`.

## Testing with a temporary release

```sh
gh release create v0.14.3 --repo Grung-khan/MingMing-releases \
  --title "MingMing v0.14.3 (test)" --notes "Temporary update-checker test."

# clean up
gh release delete v0.14.3 --repo Grung-khan/MingMing-releases --yes
gh api -X DELETE repos/Grung-khan/MingMing-releases/git/refs/tags/v0.14.3
```

Then reload the app. Clear `mm_update_last_prompt_date` first if it was set
within the last 8 hours.
