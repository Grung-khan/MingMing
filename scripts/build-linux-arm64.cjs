// Cross-build the Linux deb/rpm bundles for aarch64 from an amd64 host.
//
// Prerequisites (host):
//   rustup target add aarch64-unknown-linux-gnu
//   an aarch64 glibc sysroot with WebKitGTK dev libs, e.g. Debian multiarch:
//     dpkg --add-architecture arm64
//     apt install gcc-aarch64-linux-gnu libwebkit2gtk-4.1-dev:arm64 \
//       libayatana-appindicator3-dev:arm64 librsvg2-dev:arm64
//
// For an extracted sysroot (no root needed) set ARM64_SYSROOT to its path;
// the script generates a clang/lld linker wrapper around it. Otherwise it
// uses the system aarch64-linux-gnu-gcc.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const sysroot = process.env.ARM64_SYSROOT || "";
const env = { ...process.env };

if (sysroot) {
    const wrapper = path.join(os.tmpdir(), "mingming-arm64-clang");
    fs.writeFileSync(wrapper, [
        "#!/bin/sh",
        `exec "${process.env.ARM64_CC || "clang"}" --target=aarch64-linux-gnu --sysroot="${sysroot}" -fuse-ld=lld "$@"`,
        ""
    ].join("\n"), { mode: 0o755 });
    env.CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER = wrapper;
    env.CC_aarch64_unknown_linux_gnu = wrapper;
    const pc = [
        path.join(sysroot, "usr/lib/aarch64-linux-gnu/pkgconfig"),
        path.join(sysroot, "usr/share/pkgconfig"),
        path.join(sysroot, "usr/lib/pkgconfig"),
        // Arch-independent protocol .pc files (xproto, kbproto, …) live in
        // /usr/share/pkgconfig and come from Architecture: all packages.
        "/usr/share/pkgconfig"
    ].join(path.delimiter);
    env.PKG_CONFIG_PATH = pc;
    env.PKG_CONFIG_LIBDIR = pc;
    env.PKG_CONFIG_SYSROOT_DIR = sysroot;
} else if (process.arch !== "arm64") {
    env.CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER = "aarch64-linux-gnu-gcc";
    env.CC_aarch64_unknown_linux_gnu = "aarch64-linux-gnu-gcc";
    env.PKG_CONFIG_PATH = [
        "/usr/lib/aarch64-linux-gnu/pkgconfig",
        "/usr/share/pkgconfig"
    ].join(path.delimiter);
    env.PKG_CONFIG_LIBDIR = env.PKG_CONFIG_PATH;
}
env.PKG_CONFIG_ALLOW_CROSS = "1";

const args = ["build", "--target", "aarch64-unknown-linux-gnu", "--bundles", "deb,rpm", ...process.argv.slice(2)];
const result = spawnSync("npx", ["tauri", ...args], { stdio: "inherit", env });
process.exit(result.status == null ? 1 : result.status);
