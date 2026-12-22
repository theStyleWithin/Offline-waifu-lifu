#!/bin/sh
# Installs the built packages on clean distro images and checks the game screen draws.
# Run `npm run dist:linux` first. Needs Docker. Usage: packaging/test-distros.sh [name ...]
set -eu
cd "$(dirname "$0")/.."

# Behind a proxy, pass it and its certificate through.
extra=""
if [ -n "${HTTPS_PROXY:-}" ]; then
  extra="--network host -e HTTP_PROXY=$HTTPS_PROXY -e HTTPS_PROXY=$HTTPS_PROXY -e http_proxy=$HTTPS_PROXY -e https_proxy=$HTTPS_PROXY"
fi
[ -n "${EXTRA_CA:-}" ] && extra="$extra -v $EXTRA_CA:/extra-ca.crt:ro"

# Containers have no user namespaces or GPU, hence the two switches. Real desktops need neither.
run='OWL_SMOKE=1 timeout 60 xvfb-run -a'
flags='--no-sandbox --disable-gpu'

ca_deb='[ -f /extra-ca.crt ] && echo "Acquire::https::CaInfo \"/extra-ca.crt\";" > /etc/apt/apt.conf.d/99ca && sed -i s,http:,https:, $(ls /etc/apt/sources.list /etc/apt/sources.list.d/* 2>/dev/null);'
ca_rpm='[ -f /extra-ca.crt ] && cp /extra-ca.crt /etc/pki/ca-trust/source/anchors/ && update-ca-trust;'
ca_arch='[ -f /extra-ca.crt ] && trust anchor /extra-ca.crt;'
deb="$ca_deb apt-get update -qq && apt-get install -y -qq /d/*amd64.deb xvfb xauth >/dev/null && $run offline-waifu-life $flags"

fail=0
for name in ${*:-debian ubuntu fedora opensuse arch cachyos appimage aur}; do
  case $name in
    debian) image=debian:12; script=$deb ;;
    ubuntu) image=ubuntu:24.04; script=$deb ;;
    fedora) image=fedora:latest; script="$ca_rpm dnf install -y -q /d/*x86_64.rpm xorg-x11-server-Xvfb xorg-x11-xauth >/dev/null && $run offline-waifu-life $flags" ;;
    opensuse) image=opensuse/tumbleweed:latest; script="$ca_rpm zypper -n -q --no-gpg-checks install /d/*x86_64.rpm xvfb-run xauth dejavu-fonts >/dev/null && $run offline-waifu-life $flags" ;;
    cachyos) image=cachyos/cachyos:latest
      # pacman's network sandbox cannot start inside a container, which would skip the install script.
      script="$ca_arch sed -i 's/^\\[options\\]/&\\nDisableSandboxNetwork/' /etc/pacman.conf && pacman -Syu --noconfirm xorg-server-xvfb xorg-xauth >/dev/null && pacman -U --noconfirm /d/*x64.pacman >/dev/null && $run offline-waifu-life $flags" ;;
    # Builds the AUR recipe from this checkout (committed files only), then installs it.
    aur) image=archlinux:latest; script="$ca_arch pacman -Syu --noconfirm base-devel git nodejs npm xorg-server-xvfb xorg-xauth >/dev/null &&
      useradd -m b && echo 'b ALL=(ALL) NOPASSWD: ALL' >> /etc/sudoers && cp /repo/packaging/aur/PKGBUILD /home/b/ &&
      sed -i 's,git+https://github.com/theStyleWithin/Offline-waifu-lifu.git,git+file:///repo,' /home/b/PKGBUILD &&
      git config --system --add safe.directory '*' && cd /home/b && su b -c 'makepkg -si --noconfirm' >/dev/null && $run offline-waifu-life $flags" ;;
    arch) image=archlinux:latest; script="$ca_arch pacman -Syu --noconfirm xorg-server-xvfb xorg-xauth >/dev/null && pacman -U --noconfirm /d/*x64.pacman >/dev/null && $run offline-waifu-life $flags" ;;
    # The AppImage carries its own app but, like any desktop program, uses the system's GTK, NSS and graphics libraries.
    appimage) image=debian:12; script="$ca_deb apt-get update -qq && apt-get install -y -qq xvfb xauth libgtk-3-0 libnss3 libasound2 libgbm1 >/dev/null && cp /d/*x86_64.AppImage /tmp/g && chmod +x /tmp/g && cd /tmp && APPIMAGE_EXTRACT_AND_RUN=1 $run ./g $flags" ;;
    *) echo "unknown: $name"; exit 2 ;;
  esac
  echo "== $name"
  log=$(mktemp)
  # --init reaps the X server's helpers. The outer limit catches a hang in the package manager.
  timeout -k 10 1200 docker run --rm --init --name "owl-test-$name" $extra -v "$PWD/dist:/d:ro" -v "$PWD:/repo:ro" "$image" sh -c "$script" 2>&1 | tee "$log" || true
  docker rm -f "owl-test-$name" >/dev/null 2>&1 || true
  if grep -q 'smoke ok' "$log"; then
    echo "PASS $name"
  else
    echo "FAIL $name"; fail=1
  fi
  rm -f "$log"
done
exit $fail
