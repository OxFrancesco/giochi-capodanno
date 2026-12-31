#!/usr/bin/env bash
# setup.sh [folder]: gets an Ubuntu 24.04 (Google Colab) or Debian 13 (InstaBox) x86-64 machine ready for Bloodshot 0.1.1. Default folder: ~/bloodshot.
# Safe to run again. Use a temporary machine: it puts FFmpeg 8.1 and wgpu in /usr/local, which stops Blotion from building there.
set -euo pipefail
dir=${1:-$HOME/bloodshot}; commit=bc679889deb3487fc10228a65d6ea817e763db4d; export DEBIAN_FRONTEND=noninteractive
root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo -E "$@"; fi; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/ff.tar.xz" https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-linux64-gpl-shared-8.1.tar.xz & a=$!
curl -fsSL -o "$tmp/w.zip" https://github.com/gfx-rs/wgpu-native/releases/download/v29.0.1.1/wgpu-linux-x86_64-release.zip & b=$!
root apt-get update -qq; magick=libmagickwand-6.q16-dev; apt-cache policy "$magick" | grep "Candidate: [0-9]" >/dev/null || magick=libmagickwand-7.q16-dev # Debian 13 only has version 7
(root apt-get install -y -qq git curl unzip xz-utils bc clang-19 lld-19 libclang-rt-19-dev glslc rsync util-linux pkg-config libwayland-dev wayland-protocols libxcb1-dev 'libxcb-*-dev' libx11-xcb-dev libxkbcommon-dev libxkbcommon-x11-dev libfontconfig-dev libharfbuzz-dev libfreetype-dev libfribidi-dev libicu-dev libglu1-mesa-dev libegl-dev libgles-dev libcairo2-dev libpng-dev libexif-dev zlib1g-dev "$magick" libvulkan-dev mesa-vulkan-drivers vulkan-tools fonts-noto-core fonts-dejavu fonts-liberation fonts-inter libva-dev libdrm-dev) > "$tmp/apt.log" 2>&1 || { tail -20 "$tmp/apt.log" >&2; exit 1; }
wait "$a"; wait "$b"
mkdir "$tmp/ff" "$tmp/w"; tar -xf "$tmp/ff.tar.xz" -C "$tmp/ff" --strip-components=1; unzip -qo "$tmp/w.zip" -d "$tmp/w"
for d in lib include bin; do root cp -a "$tmp/ff/$d/." "/usr/local/$d/"; done
root cp -a "$tmp/w/include/." /usr/local/include/; root cp -a "$tmp/w/lib/." /usr/local/lib/
root sed -i 's#^prefix=.*#prefix=/usr/local#' /usr/local/lib/pkgconfig/lib{av,sw}*.pc
root ln -sf /usr/bin/clang-19 /usr/local/bin/clang; root ln -sf /usr/bin/clang++-19 /usr/local/bin/clang++; root ln -sf /usr/bin/lld-19 /usr/local/bin/lld; root ln -sf /usr/bin/ld.lld-19 /usr/local/bin/ld.lld
root ldconfig 2>/dev/null
if ! [ -d "$dir/.git" ]; then git init -q "$dir"; git -C "$dir" remote add origin https://github.com/anomalyco/bloodshot; fi
git -C "$dir" cat-file -e "$commit" 2>/dev/null || git -C "$dir" fetch -q --depth 1 origin "$commit"
git -C "$dir" -c advice.detachedHead=false checkout -q "$commit"
cd "$dir"; ./scripts/bloodshot setup
echo "Ready: $dir"
