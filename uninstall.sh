#!/usr/bin/env bash
set -euo pipefail

UUID="power-status@saral"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
DCONF_PATH="/org/gnome/shell/extensions/power-status/"
PURGE=false

for arg in "$@"; do
    case "$arg" in
        --purge)
            PURGE=true
            ;;
        -h|--help)
            echo "Usage: ./uninstall.sh [--purge]"
            echo "  --purge   Also reset saved extension preferences in dconf."
            exit 0
            ;;
        *)
            echo "Unknown option: $arg" >&2
            exit 1
            ;;
    esac
done

echo "Uninstalling $UUID ..."

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
fi

# Remove from enabled-extensions in GSettings if still present
if command -v gsettings >/dev/null 2>&1; then
    CURRENT_ENABLED="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null || echo '[]')"
    if [[ "$CURRENT_ENABLED" == *"'$UUID'"* ]]; then
        if command -v python3 >/dev/null 2>&1; then
            NEW_ENABLED="$(python3 - "$CURRENT_ENABLED" "$UUID" <<'PY'
import ast, sys
raw = sys.argv[1].removeprefix('@as ').strip()
uuid = sys.argv[2]
items = [x for x in ast.literal_eval(raw) if x != uuid]
print(repr(items))
PY
)"
            gsettings set org.gnome.shell enabled-extensions "$NEW_ENABLED" || true
        fi
    fi
fi

if [[ -d "$DEST_DIR" ]]; then
    rm -rf "$DEST_DIR"
    echo "Removed $DEST_DIR"
else
    echo "Extension directory $DEST_DIR not found (already removed)."
fi

if [[ "$PURGE" == true ]]; then
    if command -v dconf >/dev/null 2>&1; then
        dconf reset -f "$DCONF_PATH" || true
        echo "Purged saved settings at $DCONF_PATH"
    else
        echo "Warning: 'dconf' not found; skipped purging saved settings."
    fi
fi

echo ""
echo "Uninstall complete."
if [[ "${XDG_SESSION_TYPE:-}" == "wayland" ]]; then
    echo "Log out and log back in if the extension was active in your current Wayland session."
fi
