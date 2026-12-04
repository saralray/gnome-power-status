#!/usr/bin/env bash
set -euo pipefail

UUID="power-status@saral"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$SCRIPT_DIR/extension"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

if [[ ! -d "$SRC_DIR" ]]; then
    echo "Error: extension source directory not found at $SRC_DIR" >&2
    exit 1
fi

if ! command -v glib-compile-schemas >/dev/null 2>&1; then
    echo "Error: 'glib-compile-schemas' is required but not installed." >&2
    echo "Install it via your package manager (e.g. 'sudo apt install libglib2.0-bin' or 'sudo dnf install glib2')." >&2
    exit 1
fi

echo "Installing $UUID to $DEST_DIR ..."
rm -rf "$DEST_DIR"
mkdir -p "$DEST_DIR"
cp -r "$SRC_DIR"/. "$DEST_DIR"/

echo "Compiling GSettings schema ..."
glib-compile-schemas "$DEST_DIR/schemas"

# Enable the extension if possible, or pre-register it in GSettings
if command -v gnome-extensions >/dev/null 2>&1 && gnome-extensions info "$UUID" >/dev/null 2>&1; then
    gnome-extensions enable "$UUID" || true
    echo "Enabled $UUID via gnome-extensions."
elif command -v gsettings >/dev/null 2>&1; then
    CURRENT_ENABLED="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null || echo '[]')"
    if [[ "$CURRENT_ENABLED" != *"'$UUID'"* ]]; then
        if [[ "$CURRENT_ENABLED" == "@as []" || "$CURRENT_ENABLED" == "[]" ]]; then
            NEW_ENABLED="['$UUID']"
        else
            NEW_ENABLED="${CURRENT_ENABLED%]*}, '$UUID']"
        fi
        gsettings set org.gnome.shell enabled-extensions "$NEW_ENABLED" || true
        echo "Pre-enabled $UUID in org.gnome.shell enabled-extensions."
    fi
fi

echo ""
echo "Installation complete!"
if [[ "${XDG_SESSION_TYPE:-}" == "wayland" ]]; then
    echo "You are running Wayland. Log out and log back in for GNOME Shell to load/reload the extension."
    echo "Tip: To preview without logging out, run:"
    echo "  MUTTER_DEBUG_DUMMY_MODE_SPECS=1366x768 dbus-run-session -- gnome-shell --nested --wayland"
else
    echo "On X11, press Alt+F2, type 'r', and press Enter (or log out and back in) to reload GNOME Shell."
fi
