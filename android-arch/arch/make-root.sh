#!/usr/bin/env bash
# Makes the Arch root for one kind of processor, with no root rights on this machine.
#   arch/make-root.sh <x86_64|aarch64> <folder>
# A run that was cut off keeps what it downloaded; a finished folder only gets our files and settings again.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); cpu=$1 root=$2; side=$root.build
mkdir -p "$side" "$root/var/cache/pacman/pkg"

case $cpu in
  x86_64) servers='https://geo.mirror.pkgbuild.com/$repo/os/$arch' more='' ;;
  aarch64) servers='http://mirror.archlinuxarm.org/$arch/$repo' more='alarm aur' ;;
  *) echo "x86_64 or aarch64" >&2; exit 2 ;;
esac
{ cat "$here/files/etc/pacman.conf"; for r in $more; do printf '\n[%s]\nInclude = /etc/pacman.d/mirrorlist\n' "$r"; done; } > "$side/pacman.conf"
sed "s/^Architecture = auto/Architecture = $cpu/; s#^Include = .*#Server = $servers#" "$side/pacman.conf" > "$side/build.conf"

inside() { unshare --map-auto --map-root-user "$@"; }

# Every package is checked against its maker's signature. This machine knows Arch's keys; Arch Linux ARM's
# come from their own repository, pinned by sum (their mirrors speak plain http).
if [ "$cpu" = aarch64 ]; then
  keys=$side/keys
  sed -i "/^\[options\]/a GPGDir = $keys" "$side/build.conf"
  if [ ! -f "$keys/ready" ]; then
    curl -fsSL --retry 3 -o "$side/alarm.gpg" https://raw.githubusercontent.com/archlinuxarm/archlinuxarm-keyring/master/archlinuxarm.gpg
    echo "50a08f82ce3cd524a552da4bfa37f3e04b2c9da468e2fce5783474b58a34c518  $side/alarm.gpg" | sha256sum -c --quiet
    inside pacman-key --gpgdir "$keys" --init
    inside pacman-key --gpgdir "$keys" --add "$side/alarm.gpg"
    for k in 02922214DE8981D14DC2ACABBC704E86B823CD25 9D22B7BB678DC056B1F7723CB55C5315DCD9EE1A 69DD6C8FD314223E14362848BF7EEF7A9C6B5765 \
             68B3537F39A313B3E574D06777193F152BDBE6A6; do
      inside pacman-key --gpgdir "$keys" --lsign-key "$k"
    done
    inside touch "$keys/ready"
  fi
fi

if ! cmp -s "$here/packages.txt" "$side/made"; then
  # A root for another processor cannot run its own after-install steps here: opt/iiii/first-start.sh does them on the phone.
  # What goes behind the folder's name goes to pacman: a longer list only brings what is missing or newer.
  xargs -a "$here/packages.txt" pacstrap -N -G -C "$side/build.conf" "$root" -u --needed
  # pacstrap answers "fine" even when pacman failed, so look at the result itself.
  [ -x "$root/usr/bin/zoxide" ] && [ -x "$root/usr/bin/node" ] && [ -x "$root/usr/bin/gcc" ] && [ -x "$root/usr/bin/fastfetch" ] || { echo "the Arch packages did not go in" >&2; exit 1; }
  cp "$here/packages.txt" "$side/made"
fi

if [ "$cpu" = x86_64 ]; then
  sdk=${ANDROID_HOME:-$HOME/tools/android-sdk}
  "${ANDROID_NDK_HOME:-$sdk/ndk/29.0.14206865}/toolchains/llvm/prebuilt/linux-x86_64/bin/clang" --target=x86_64-linux-gnu \
    -shared -fPIC -O2 -nostdlib -fuse-ld=lld -Wl,-soname,iiii-creat.so "$here/x86/creat.c" -o "$side/iiii-creat.so"
fi

# Inside the root everything belongs to the root's own users, so our part is laid on from in there.
inside /bin/bash -euo pipefail -s "$root" "$here" "$side" "$servers" <<'SH'
root=$1 here=$2 side=$3 servers=$4
cp -r --no-preserve=ownership "$here/files/." "$root/"
cp "$side/pacman.conf" "$root/etc/pacman.conf"
echo "Server = $servers" > "$root/etc/pacman.d/mirrorlist"
mkdir -p "$root/root/.local/bin"
install -m755 "$here/../../scripts/di/shim/di" "$root/root/.local/bin/di"
sed -i 's#^\(root:.*:\)[^:]*$#\1/usr/bin/fish#' "$root/etc/passwd"
echo iiii > "$root/etc/hostname"
# The name di.stro; the hook beside it writes it again when Arch's own package brings a new os-release.
DI_OS_RELEASE=$root/usr/lib/os-release "$root/usr/share/libalpm/scripts/di-look-name" on
mkdir -p "$root/etc/xdg/fastfetch"
ln -sfn /opt/iiii/stro-info.jsonc "$root/etc/xdg/fastfetch/config.jsonc"
printf '127.0.0.1 localhost iiii diiii.localhost\n::1 localhost\n' > "$root/etc/hosts"
rm -f "$root/etc/resolv.conf"; : > "$root/etc/resolv.conf"
if [ -f "$side/iiii-creat.so" ]; then
  install -Dm755 "$side/iiii-creat.so" "$root/usr/local/lib/iiii-creat.so"
  echo /usr/local/lib/iiii-creat.so > "$root/etc/ld.so.preload"
fi
SH
