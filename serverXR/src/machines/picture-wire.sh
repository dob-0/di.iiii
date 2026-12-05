#!/usr/bin/env bash
# picture-wire — the two halves of a picture wire (SPEC_machine_share.md, step 2). Each half runs as a systemd user unit
# that wires.js writes on its own machine; nothing here is started by hand.
#   picture-wire.sh send DEVICE HOST PORT [WxH] [FPS]   camera / capture card -> H.264 -> SRT caller to HOST:PORT
#   picture-wire.sh show PORT OUTPUT                     SRT listener -> decode -> full screen on the screen OUTPUT (e.g. DP-3)
#   picture-wire.sh probe PORT SECONDS                   SRT listener -> decode -> nothing; prints frames and frames per second
# The settings are the ones di-atlas tools/di-cam360.sh measured on 2026-12-04 (capture card on machine-a -> machine-b over the
# tailnet on 2.4 GHz Wi-Fi): 8 Mbit/s H.264, SRT buffer 120 ms, 1128-byte packets (tailnet MTU 1280), card read at 30 fps.
set -euo pipefail
LATENCY_MS=${DI_WIRE_LATENCY_MS:-120}
BITRATE=${DI_WIRE_BITRATE:-8M}
PKT=1128
MAXBW=$(( ${BITRATE%M} * 1000000 / 8 * 2 ))
die() { echo "picture-wire: $*" >&2; exit 1; }

send() {
  local dev=$1 host=$2 port=$3 size=${4:-1920x1080} fps=${5:-30}
  [ -e "$dev" ] || die "$dev is not plugged in"
  fuser -s "$(readlink -f "$dev")" 2>/dev/null && die "$dev is in use by another program"
  local out="srt://$host:$port?mode=caller&latency=$((LATENCY_MS*1000))&pkt_size=$PKT&maxbw=$MAXBW&connect_timeout=3000"
  local dec=() vf=format=yuv420p enc=(-c:v libx264 -preset ultrafast -tune zerolatency)
  if [ -e /dev/dri/renderD128 ] && ffmpeg -hide_banner -loglevel quiet -vaapi_device /dev/dri/renderD128 -f lavfi -i color=s=64x64 \
       -frames:v 1 -vf format=nv12,hwupload -c:v h264_vaapi -f null - 2>/dev/null; then
    dec=(-hwaccel vaapi -hwaccel_device /dev/dri/renderD128 -hwaccel_output_format vaapi); vf=scale_vaapi=format=nv12
    enc=(-c:v h264_vaapi -rc_mode CBR); fi
  echo "sending $dev ($size, $fps fps) to $host:$port"
  # -timestamps abs: the frame times are the wall clock, so the far end can measure the delay (probe)
  exec ffmpeg -hide_banner -loglevel warning -nostats "${dec[@]}" -f v4l2 -timestamps abs -input_format mjpeg -video_size "$size" \
    -framerate "$fps" -thread_queue_size 8 -i "$dev" -copyts -vf "$vf" "${enc[@]}" -b:v "$BITRATE" -maxrate "$BITRATE" \
    -bufsize "$(( ${BITRATE%M} * 2000 / fps ))k" -g "$fps" -bf 0 -muxdelay 0 -muxpreload 0 -flush_packets 1 -f mpegts "$out"
}

decoder() {   # the fastest H.264 decoder this machine has
  local e; for e in nvh264dec vah264dec avdec_h264; do gst-inspect-1.0 "$e" >/dev/null 2>&1 && { echo "$e"; return; }; done
  die "no H.264 decoder (install gst-plugins-bad or gst-libav)"
}
src() { echo "srtsrc uri=srt://:$1?mode=listener&latency=$LATENCY_MS&pkt_size=$PKT wait-for-connection=true ! tsdemux ! h264parse"; }

show() {
  local port=$1 output=$2
  [ -n "${WAYLAND_DISPLAY:-}" ] || die "no screen session on this machine (WAYLAND_DISPLAY is not set for user services)"
  echo "showing port $port full screen on $output"
  # shellcheck disable=SC2046
  exec gst-launch-1.0 -q $(src "$port") ! "$(decoder)" ! videoconvert ! \
    waylandsink fullscreen=true fullscreen-output="$output" sync=false
}

probe() {
  local port=$1 seconds=${2:-15}
  timeout "$seconds" ffmpeg -hide_banner -loglevel info -fflags nobuffer -flags low_delay \
    -i "srt://0.0.0.0:$port?mode=listener&latency=$((LATENCY_MS*1000))&pkt_size=$PKT" -copyts -vf showinfo -f null - 2>&1 \
    | python3 -u -c '
import re, sys, time
wrap = 2**33 / 90000
seen = []
for line in sys.stdin:
    m = re.search(r"pts_time:([0-9.]+)", line)
    if m: seen.append((float(m.group(1)), time.time()))
if not seen: print("no frames"); sys.exit(1)
d = sorted(((now % wrap) - pts) * 1000 for pts, now in seen)
fps = (len(seen) - 1) / (seen[-1][1] - seen[0][1]) if len(seen) > 1 else 0
print(f"frames {len(seen)} fps {fps:.1f} delay median {d[len(d)//2]:.0f} ms p90 {d[int(len(d)*0.9)]:.0f} ms (clock offset not removed)")
' || true
}

case "${1:-}" in
  send) shift; send "$@" ;;
  show) shift; show "$@" ;;
  probe) shift; probe "$@" ;;
  *) sed -n '2,6p' "$0"; exit 2 ;;
esac
