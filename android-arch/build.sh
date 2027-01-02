#!/usr/bin/env bash
# Builds the iiii app: its own Arch Linux, di inside, one package. See README.md.
#   ./build.sh <x86|arm> <di-runtime.tar.gz>     x86 = the test phone on a computer, arm = a real phone
# IIII_PRESS=9 packs faster and larger, for trying things out.
# IIII_KEYSTORE=<file.keystore> (password in <file>.password) signs it for real phones; without it: a test build.
# One part alone: ./build.sh <x86|arm> <di-runtime> native|engine|arch|di|app
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
flavor=${1:?x86 or arm}; runtime=$(realpath "${2:?the di runtime package}"); parts=${3:-native engine arch di app}
work=${IIII_BUILD_DIR:-$HOME/.cache/iiii-arch-app}
sdk=${ANDROID_HOME:-$HOME/tools/android-sdk}
ndk=${ANDROID_NDK_HOME:-$sdk/ndk/29.0.14206865}
case $flavor in
  x86) cpu=x86_64 abi=x86_64 node_cpu=x64 rust=x86_64-linux-android ;;
  arm) cpu=aarch64 abi=arm64-v8a node_cpu=arm64 rust=aarch64-linux-android ;;
  *) echo "x86 or arm" >&2; exit 2 ;;
esac
libs=$here/app/src/$flavor/jniLibs/$abi; assets=$here/app/src/$flavor/assets
root=$work/arch-$cpu; version=$(basename "$runtime" .tar.gz); version=${version#di-runtime-}
mkdir -p "$libs" "$assets" "$work/dl"

# proot runs Arch with no root rights. Termux's build for Android, unchanged but for two library names
# (Android only unpacks files called lib*.so). GPL-2.0, source: github.com/termux/proot v5.1.107.107
native() {
  local t=$work/native-$cpu sums
  rm -rf "$t"; mkdir -p "$t"
  sums=$(cat "$here/proot.sha256")
  for file in proot/proot_5.1.107.107 libt/libtalloc/libtalloc_2.6.0 liba/libandroid-shmem/libandroid-shmem_0.7; do
    [[ $file == proot/* ]] && file=p/$file
    local deb=${file##*/}_$cpu.deb
    [ -f "$work/dl/$deb" ] || curl -fsSL --retry 3 -o "$work/dl/$deb" "https://packages.termux.dev/apt/termux-main/pool/main/${file}_$cpu.deb"
    grep " $deb$" <<<"$sums" | (cd "$work/dl" && sha256sum -c --quiet -)
    (cd "$t" && ar p "$work/dl/$deb" data.tar.xz | tar xJ --strip-components=5)
  done
  install -m755 "$t/usr/bin/proot" "$libs/libproot.so"
  install -m755 "$t/usr/libexec/proot/loader" "$libs/libproot-loader.so"
  install -m755 "$t"/usr/lib/libtalloc.so.2.*.* "$libs/libtalloc.so"
  install -m755 "$t/usr/lib/libandroid-shmem.so" "$libs/libandroid-shmem.so"
  local edit=(uvx --from patchelf==0.19.3.0 patchelf --page-size 16384)
  "${edit[@]}" --replace-needed libtalloc.so.2 libtalloc.so --remove-rpath "$libs/libproot.so"
  "${edit[@]}" --set-soname libtalloc.so "$libs/libtalloc.so"
}

engine() {
  local cc=$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/${rust}29-clang up=${rust^^}
  (cd "$here/engine" && env "CARGO_TARGET_${up//-/_}_LINKER=$cc" \
    "CARGO_TARGET_${up//-/_}_RUSTFLAGS=-Clink-arg=-Wl,-z,max-page-size=16384" \
    cargo build --release --locked --target "$rust")
  install -m755 "$here/engine/target/$rust/release/libiiii_engine.so" "$libs/"
}

# The Arch root: packages of arch/packages.txt, our settings on top, no keys and no download leftovers.
arch() {
  "$here/arch/make-root.sh" "$cpu" "$root"
  unshare --map-auto --map-root-user tar -C "$root" --numeric-owner --owner=0 --group=0 --sort=name \
    --exclude=./etc/pacman.d/gnupg --exclude='./var/cache/pacman/pkg/*' --exclude='./var/lib/pacman/sync/*' \
    --exclude='./dev/*' --exclude='./proc/*' --exclude='./sys/*' --exclude='./run/*' --exclude='./tmp/*' \
    -cf - . | pack arch
}

# Packs what comes in, and notes how much room it needs on the phone.
pack() {
  tee >(wc -c > "$assets/$1.size") | zstd -q "-${IIII_PRESS:-19}" --long=23 -T0 -f -o "$assets/$1.tar.zst"
}

di() {
  local t=$work/di-$flavor/$version
  rm -rf "${t%/*}"; mkdir -p "$t"
  tar xzf "$runtime" -C "$t" --strip-components=1
  (cd "$t/serverXR" && npm ci --omit=dev --no-audit --no-fund --os=linux --cpu=$node_cpu --libc=glibc)
  tar -C "$t" --owner=0 --group=0 --numeric-owner --sort=name -cf - . | pack di
  printf '%s\n' "$version" > "$assets/di.version"
}

# The licence texts of what is packed, read in the app with: less /opt/iiii/LICENCES
licences() {
  local crate text
  cat "$here/LICENCES.head"
  printf '\n\n===== libandroid-shmem =====\n\n'; cat "$work/native-$cpu/usr/share/doc/libandroid-shmem/copyright"
  printf '\n\n===== xterm.js =====\n\n'; cat "$here/../node_modules/@xterm/xterm/LICENSE"
  printf '\n\n===== JetBrains Mono =====\n\n'; cat "$here/../public/fonts/OFL-JetBrains-Mono.txt"
  (cd "$here/engine" && cargo tree -e normal,no-proc-macro --target "$rust" --prefix none --locked --format '{p}') | sed 's/ (.*//; s/ v/-/' | sort -u | while read -r crate; do
    for text in "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/"$crate"/{LICENSE-MIT,LICENSE,LICENSE.txt,COPYRIGHT-RUST.txt}; do
      [ -f "$text" ] && { printf '\n\n===== %s (Rust, in the engine) =====\n\n' "$crate"; cat "$text"; break; }
    done || [[ $crate == iiii-engine* ]] || { echo "no licence text for $crate" >&2; exit 1; }
  done
}

app() {
  licences > "$here/app/src/main/assets/arch-side/LICENCES"
  local xterm=$here/../node_modules/@xterm web=$here/app/src/main/assets/terminal
  cp "$xterm/xterm/lib/xterm.js" "$xterm/xterm/css/xterm.css" "$xterm/addon-fit/lib/addon-fit.js" "$web/"
  # Gradle patches the last package in place and leaves the old Arch in it as dead weight: start it afresh.
  rm -rf "$here/app/build/outputs/apk/$flavor" "$here"/app/build/intermediates/incremental/package*
  local kind=Debug; [ -z "${IIII_KEYSTORE:-}" ] || kind=Release
  # Android takes an update only with a higher number than the one before: the hour it was built.
  (cd "$here" && IIII_BUILD=$(date -u +%y%m%d%H) ANDROID_HOME=$sdk JAVA_HOME=${JAVA_HOME:-$sdk/jdk} ./gradlew -q ":app:assemble${flavor^}$kind")
  ls -la "$here"/app/build/outputs/apk/"$flavor"/"${kind,,}"/*.apk
}

for part in $parts; do echo "== $part"; "$part"; done
