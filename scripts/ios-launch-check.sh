#!/usr/bin/env bash
# Does the iOS app actually START? Run on a Mac (Codemagic), from the repo root,
# after `npm run build && npx cap sync ios`.
#
# Builds the Debug app for a simulator on the newest installed iOS, launches it
# and checks four things, in order:
#   1. the process is still alive (a launch crash is exit code 1),
#   2. Capacitor loaded the web app and the web app reached the native bridge,
#   3. a custom-scheme URL opened while the app is running reaches JavaScript,
#   4. the process is still alive after that.
# It also prints what is on the simulator's screen as text, read from a
# screenshot by scripts/ios-screen-text.swift.
#
# About 3: a simulator asks "Open in <app>?" before it hands over a
# custom-scheme URL that `simctl openurl` opened, and an unattended run has
# nobody to tap Open. The script approves the scheme for this simulator first
# (approve_scheme below), which is what Expo's tooling does. If the prompt
# shows anyway, 3 is reported as SKIP: not a pass, not a failure.
#
# Why this exists: build 44 passed every build step and then died the moment
# it was opened on a phone (Xcode 27 and the UIScene lifecycle). A green build
# says the app compiles. Only starting it says it starts.
#
# Output: build/launch-check/ (the app's console, a screenshot, crash notes).
set -uo pipefail

BUNDLE_ID="${BUNDLE_ID:-com.mashpotato.app}"
URL_SCHEME="${URL_SCHEME:-com.mashpotato.app}"
PROJECT="${XCODE_PROJECT:-ios/App/App.xcodeproj}"
SCHEME="${XCODE_SCHEME:-App}"
OUT="${LAUNCH_CHECK_OUT:-build/launch-check}"
DERIVED="${LAUNCH_CHECK_DERIVED:-build/launch-check-derived}"
BOOT_WAIT="${LAUNCH_CHECK_WAIT:-90}" # seconds to wait for the web app

HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$OUT"
LOG="$OUT/app-console.log"
: > "$LOG"

say() { printf '\n== %s ==\n' "$*"; }

# ---- pick simulators: ordinary iPhones on the newest iOS runtime ----
PICK="$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
devices = json.load(sys.stdin)["devices"]
def version(key):
    # ...SimRuntime.iOS-27-2 is a plain runtime. Skip device-specific ones
    # (iOS-27-2-iPhone19-4): the check should run on an ordinary iPhone.
    m = re.fullmatch("iOS-([0-9]+(?:-[0-9]+)*)", key.rsplit(".", 1)[-1])
    return tuple(int(p) for p in m.group(1).split("-")) if m else None
def phones(key):
    return [d for d in devices[key] if d["name"].startswith("iPhone")]
runtimes = [k for k in devices if version(k) and phones(k)]
if not runtimes:
    sys.exit(1)
runtime = max(runtimes, key=version)
for device in phones(runtime)[:3]:
    print(device["udid"] + "|" + runtime.rsplit(".", 1)[-1] + "|" + device["name"])
')"
if [ -z "$PICK" ]; then
  echo "FATAL: no iPhone simulator is installed on this machine."
  xcrun simctl list devices available | head -n 40
  exit 4
fi

booted() {
  xcrun simctl list devices -j | python3 -c '
import json, sys
states = [d["state"] for group in json.load(sys.stdin)["devices"].values() for d in group if d["udid"] == sys.argv[1]]
sys.exit(0 if states == ["Booted"] else 1)
' "$1"
}

# Boot with a time limit, then ask the simulator itself whether it is up.
boot() {
  xcrun simctl bootstatus "$1" -b > "$OUT/boot.log" 2>&1 &
  local pid=$! waited=0
  while kill -0 "$pid" 2>/dev/null; do
    sleep 2
    waited=$((waited + 2))
    if [ "$waited" -ge 300 ]; then
      kill "$pid" 2>/dev/null
      echo "(boot timed out after ${waited}s)"
      return 1
    fi
  done
  tail -n 2 "$OUT/boot.log"
  booted "$1"
}

# ---- boot one of them, before spending time on a build ----
# A simulator that will not boot is the build machine's problem, not the
# app's: try the next one, and report it as such (exit 4) if none will.
xcodebuild -version
UDID=""
OLD_IFS="$IFS"
IFS=$'\n'
for LINE in $PICK; do
  IFS="$OLD_IFS"
  CANDIDATE="${LINE%%|*}"
  REST="${LINE#*|}"
  say "Booting ${REST#*|} on ${REST%%|*} ($CANDIDATE)"
  if boot "$CANDIDATE"; then
    UDID="$CANDIDATE"
    break
  fi
  echo "(it did not boot; trying the next simulator)"
  xcrun simctl shutdown "$CANDIDATE" > /dev/null 2>&1
done
IFS="$OLD_IFS"
if [ -z "$UDID" ]; then
  echo "FATAL: no simulator would boot on this machine. Nothing was learned about the app."
  exit 4
fi

# ---- let this simulator open the app's links without asking ----
# Without this, check 3 can never pass unattended: iOS shows "Open in
# <app>?" and waits for a tap. The approval lives in the simulator's own
# preferences, keyed "<who opened it>--><scheme>", and only covers URLs that
# simctl openurl opens. Apple does not document it; if a future iOS ignores
# it, check 3 reports SKIP (the prompt is read off the screen).
approve_scheme() {
  local scheme domain=com.apple.launchservices.schemeapproval
  scheme="$(printf '%s' "$URL_SCHEME" | tr '[:upper:]' '[:lower:]')"
  xcrun simctl spawn "$UDID" defaults write "$domain" \
    "com.apple.CoreSimulator.CoreSimulatorBridge-->$scheme" -string "$BUNDLE_ID" 2>&1
  xcrun simctl spawn "$UDID" defaults read "$domain" 2>&1 | head -n 6
}
say "Approving $URL_SCHEME:// links for this simulator"
approve_scheme

# ---- build the Debug app for that simulator ----
# Debug, because debug.xcconfig turns on Capacitor's console logging, which is
# what steps 2 and 3 read. No signing: a simulator build needs none.
say "Building for the simulator"
if ! xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug \
  -destination "platform=iOS Simulator,id=$UDID" \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO build > "$OUT/xcodebuild.log" 2>&1; then
  tail -n 60 "$OUT/xcodebuild.log"
  echo "FATAL: the simulator build failed (full log in $OUT/xcodebuild.log)."
  exit 5
fi
tail -n 3 "$OUT/xcodebuild.log"
APP="$DERIVED/Build/Products/Debug-iphonesimulator/App.app"
if [ ! -d "$APP" ]; then
  echo "FATAL: built app not found at $APP"
  exit 5
fi

# ---- install, launch with the console captured ----
say "Installing"
if ! xcrun simctl install "$UDID" "$APP"; then
  echo "FATAL: could not install the app on the simulator."
  exit 5
fi

# Two ways to see the process, either is enough: the simulator's own service
# list, and the host's process table (a simulator app is a host process).
alive() {
  xcrun simctl spawn "$UDID" launchctl list 2>/dev/null |
    awk -v id="UIKitApplication:$BUNDLE_ID" '$1 ~ /^[0-9]+$/ && index($3, id) == 1 { found = 1 } END { exit !found }' && return 0
  pgrep -f "$UDID/data/Containers/Bundle/Application/.*/App.app/App" > /dev/null 2>&1
}

crash_notes() {
  say "The app is not running. What the system says"
  sleep 3 # let the crash report land
  xcrun simctl spawn "$UDID" log show --last 3m --style compact \
    --predicate 'process == "App" OR (eventMessage CONTAINS[c] "UIScene")' 2>/dev/null |
    grep -i -E 'failed to launch|life cycle is required|terminating app|uncaught exception|fatal error|assertion fail|failure in ' |
    cut -c1-600 | tail -n 12 | tee "$OUT/system-log.txt"
  local report
  report="$(ls -t "$HOME"/Library/Logs/DiagnosticReports/App-*.ips 2>/dev/null | head -n 1)"
  if [ -n "$report" ]; then
    cp "$report" "$OUT/crash.ips"
    echo "-- crash report: $(basename "$report")"
    grep -m 12 -i -E '"type"|"signal"|"indicator"|termination|asi|uiscene|life cycle' "$report" | cut -c1-400
  else
    echo "(no crash report file found)"
  fi
  echo "-- app console so far:"
  tail -n 30 "$LOG"
}

# What the simulator is showing, as text: takes a screenshot and has the
# Mac's text recognition read it. Best effort. Empty output means the reader
# failed, not that the screen is blank; why_no_screen_text says why.
screen_text() {
  : > "$OUT/screen-text.log"
  xcrun simctl io "$UDID" screenshot "$1" >> "$OUT/screen-text.log" 2>&1
  xcrun swift "$HERE/ios-screen-text.swift" "$1" 2>> "$OUT/screen-text.log"
}
why_no_screen_text() {
  echo "(could not read the screen; the picture is $1. The reader said:)"
  grep -v -E '^(Wrote screenshot|Detected file type)' "$OUT/screen-text.log" | tail -n 8 | cut -c1-300 | sed 's/^/    /'
}

say "Launching $BUNDLE_ID"
# --console-pty gives the app a terminal, and NSUnbufferedIO asks Foundation
# not to buffer stdout, so the app's console arrives as it is written.
export SIMCTL_CHILD_NSUnbufferedIO=YES
xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE_ID" > "$LOG" 2>&1 &
CONSOLE_PID=$!
cleanup() {
  kill "$CONSOLE_PID" 2>/dev/null
  xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null
  xcrun simctl shutdown "$UDID" 2>/dev/null
  return 0
}
trap cleanup EXIT

# 1 + 2: alive, and the web app reached the bridge (it registers the App
# plugin's URL listener in src/lib/authLinks.ts before React mounts).
# Dead means: it was seen running and is gone, or the console command (which
# blocks for as long as the app lives) has returned, or it never appeared.
READY=0
STARTED=0
for i in $(seq 1 "$BOOT_WAIT"); do
  sleep 1
  if alive; then
    STARTED=1
  elif [ "$STARTED" = 1 ] || ! kill -0 "$CONSOLE_PID" 2>/dev/null || [ "$i" -ge 45 ]; then
    crash_notes
    echo
    echo "FAIL (1/4): the app died at launch (after about ${i}s)."
    exit 1
  fi
  if grep -q -E 'To Native -> +App addListener' "$LOG"; then
    READY=1
    break
  fi
done

if ! alive; then
  crash_notes
  echo
  echo "FAIL (1/4): the app died at launch."
  exit 1
fi
echo "PASS (1/4): the app launched and is still running."

if [ "$READY" != 1 ] || ! grep -q 'Loading app at' "$LOG"; then
  say "App console"
  tail -n 40 "$LOG"
  echo
  echo "FAIL (2/4): the app is running, but the web app never reached the native bridge"
  echo "within ${BOOT_WAIT}s (or its console was not captured). See $OUT/launch.png."
  exit 2
fi
echo "PASS (2/4): Capacitor loaded the web app and JavaScript reached the bridge."

sleep 8 # let the first screen paint
say "On screen after launch"
SCREEN="$(screen_text "$OUT/launch.png")"
if [ -n "$SCREEN" ]; then
  echo "$SCREEN" | head -n 24 | cut -c1-120
else
  why_no_screen_text "$OUT/launch.png"
fi

# 3: a URL opened while running. Under the scene lifecycle this arrives at
# SceneDelegate, which hands it to Capacitor; before, at AppDelegate.
# The scheme was approved above, so iOS should hand it over without asking.
say "Opening a link"
PROBE="$URL_SCHEME://launch-check-$RANDOM"
URL_NOTE=""
xcrun simctl openurl "$UDID" "$PROBE"
DELIVERED=0
for i in $(seq 1 12); do
  sleep 1
  if grep 'TO JS' "$LOG" | grep -q "${PROBE##*//}"; then
    DELIVERED=1
    break
  fi
done
AFTER="$(screen_text "$OUT/after-url.png")"
if [ "$DELIVERED" = 1 ]; then
  echo "PASS (3/4): an opened URL reached JavaScript."
elif echo "$AFTER" | grep -q -i -E 'open in|open this page in'; then
  URL_NOTE=" (link delivery NOT checked: iOS asked for confirmation)"
  echo "SKIP (3/4): iOS is asking whether to open the link in the app, and nobody is"
  echo "here to tap Open. On screen:"
  echo "$AFTER" | grep -i -E -A3 'open in|open this page in' | head -n 5 | cut -c1-120 | sed 's/^/    /'
  echo "Link delivery (appUrlOpen, App.getLaunchUrl) is a phone check."
else
  say "On screen after the link was opened"
  if [ -n "$AFTER" ]; then echo "$AFTER" | head -n 24 | cut -c1-120; else why_no_screen_text "$OUT/after-url.png"; fi
  say "System log lines about the link"
  xcrun simctl spawn "$UDID" log show --last 1m --style compact \
    --predicate 'eventMessage CONTAINS[c] "launch-check" OR eventMessage CONTAINS[c] "openURL"' 2>/dev/null |
    cut -c1-400 | tail -n 12
  say "App console"
  tail -n 40 "$LOG"
  echo
  echo "FAIL (3/4): $PROBE was opened but never reached JavaScript (appUrlOpen),"
  if [ -n "$AFTER" ]; then
    echo "and iOS is not showing a confirmation prompt that would explain it."
  else
    echo "and the screen could not be read, so a confirmation prompt cannot be ruled out."
  fi
  exit 3
fi

if ! alive; then
  crash_notes
  echo
  echo "FAIL (4/4): the app died after the link was opened."
  exit 1
fi
echo "PASS (4/4): still running."

say "App console (first lines)"
head -n 40 "$LOG" | cut -c1-300
echo
echo "LAUNCH CHECK PASSED$URL_NOTE"
