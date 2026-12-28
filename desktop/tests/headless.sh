#!/bin/sh
# Runs a command with a screen nobody sees, a runtime folder and a message bus
# of its own that starts no services, so that neither the person's desktop nor
# their keychain has a part in the tests. KEYCHAIN=1 adds an empty keychain.
set -eu
home=$(mktemp -d /tmp/lb-XXXXXX)
trap 'rm -rf "$home"' EXIT
trap 'exit 1' INT TERM
mkdir -m 700 "$home/run"
cat > "$home/bus.conf" <<BUS
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:dir=$home/run</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>
BUS
unset DISPLAY WAYLAND_DISPLAY GNOME_KEYRING_CONTROL SSH_AUTH_SOCK
export XDG_RUNTIME_DIR="$home/run" LEARNBETTER_TEST_HOME="$home"
dbus-run-session --config-file="$home/bus.conf" -- sh -eu -c '
  mutter --headless --no-x11 --virtual-monitor 1280x900 --wayland-display lb >/dev/null 2>&1 &
  mutter=$!
  trap "kill $mutter 2>/dev/null || true" EXIT
  tries=0
  until [ -S "$XDG_RUNTIME_DIR/lb" ]; do tries=$((tries + 1)); [ $tries -lt 100 ]; sleep 0.1; done
  if [ -n "${KEYCHAIN:-}" ]; then
    printf test | XDG_DATA_HOME="$LEARNBETTER_TEST_HOME/data" gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1
  fi
  export WAYLAND_DISPLAY=lb XDG_CURRENT_DESKTOP=GNOME
  "$@"
' headless "$@"
