# Release Checklist

## Release automation (GitHub Actions)

Releases are automated by the `Release` workflow
(`.github/workflows/release.yml`).

- **Trigger:** push of a `v*` tag (or manual `workflow_dispatch`).
- **Build:** Windows NSIS, Linux deb/rpm, Android APK (signed).
- **Publish:** runs `npm run release:public`, which stages the artifacts and
  creates/updates the GitHub Release on `Grung-khan/MingMing` (primary),
  best-effort mirrored to `Grung-khan/MingMing-releases`. Override targets
  with `MM_RELEASE_REPO` (comma-separated).

Required repository secrets (code repo → Settings → Secrets and variables →
Actions):

- `GH_TOKEN` — PAT with repo scope.
- `ANDROID_KEYSTORE_BASE64` — base64 of `android/release-key.jks`.
- `ANDROID_STORE_PASSWORD` / `ANDROID_KEY_PASSWORD` — keystore passwords.

## Before release

1. Bump version:
   ```bash
   npm run version:bump:patch   # 0.12.3 → 0.12.4
   npm run version:bump:minor   # 0.12.3 → 0.13.0
   npm run version:bump:major   # 0.12.3 → 1.0.0
   ```
   (Synced to `Cargo.toml` + `tauri.conf.json` automatically.)
2. Update `CHANGELOG.md` with new version's changes
3. Run tests:
   ```bash
   npm run test:electron
   ```
4. Smoke test locally:
   ```bash
   npm run tauri:dev
   ```
5. Build desktop bundles (host platform, or pick what the release needs):
   ```bash
   npm run tauri:build:win           # Windows NSIS (cross-build)
   npm run tauri:build:linux         # deb/rpm (host arch)
   npm run tauri:build:linux:arm64   # deb/rpm for arm64 (cross-build)
   ```
   arm64 cross-build needs `rustup target add aarch64-unknown-linux-gnu` and an
   aarch64 sysroot with the WebKitGTK dev libs. Set `ARM64_SYSROOT` to an
   extracted sysroot (no root needed), or install the native multiarch packages
   (`gcc-aarch64-linux-gnu`, `libwebkit2gtk-4.1-dev:arm64`,
   `libayatana-appindicator3-dev:arm64`, `librsvg2-dev:arm64`).
6. Build Android AAB/APK (Tauri):
   ```bash
   npm run tauri:android:build
   ```

## Commit and tag

```bash
git add .
git commit -m "Release vX.Y.Z"
git tag vX.Y.Z
```

## Android signing (unchanged key, upgrades install-over)

- The release keystore lives at `android/release-key.jks` + `android/release-signing.properties` (gitignored, never committed).
- `src-tauri/gen/android/app/build.gradle.kts` reads them so every Tauri build is signed with the SAME key — users can install over older versions without uninstalling.
- Do not re-generate the keystore; do not move these files. Back them up with the rest of the signing material.

## Post-release

- Create the public GitHub Release:
  ```bash
  npm run release:public
  ```
- Verify the APK installs over a previous version on a device (no uninstall needed)
- Verify the EXE installs/runs on a clean Windows machine
- Confirm the Linux bundles install on a fresh distro
- Check `git log --oneline` to confirm clean history