# GNOME Power Input & Usage Monitor

A lightweight GNOME Shell extension (GNOME 45–48) that displays real-time **power input** (AC / USB-C PD) and **battery charge / discharge wattage** directly in the top bar, along with a detailed breakdown menu.

Reads live hardware sensors directly from Linux `/sys/class/power_supply/` — no root privileges or background daemons required.

## Features

- **Top Bar Readout** with 3 switchable display styles:
  - **Detailed:** `In: Off · Dis: 7.8W` / `In: 100W · Chg: +42.6W` / `In: 100W · Full`
  - **Compact:** `↓ 7.8W` / `⚡100W ↑42.6W` / `⚡100W · Full`
  - **Watts Only:** `-7.8W` / `+42.6W` / `0.0W`
- **Dropdown Menu Breakdown:**
  - **Power Input:** Active source (USB-C PD / PPS / AC Adapter), negotiated or live input wattage, adapter voltage/current rating, and per-port online/offline status.
  - **Power Usage:** Charge/discharge state, live wattage, voltage/current, estimated system draw (when reported by hardware), and rolling session average/peak wattage.
  - **Battery:** Percentage & Wh (`now / full`), estimated time remaining / time to full, battery health & cycle count, and charge threshold limits (if supported by your laptop).
- **Preferences Window (GTK4 / Libadwaita):**
  - Display style, panel position (`Left` / `Center` / `Right`), optional status icon (off by default), decimal places (`0–2`), and polling interval (`1–30s`).

## Requirements

- GNOME Shell **45, 46, 47, or 48**
- `glib-compile-schemas` (provided by `libglib2.0-bin` on Debian/Ubuntu or `glib2` on Fedora/Arch)

## Installation

```bash
git clone https://github.com/saralray/gnome-power-status.git
cd gnome-power-status
chmod +x install.sh uninstall.sh
./install.sh
```

### Activating the Extension

- **Wayland:** Log out and log back in for GNOME Shell to discover and load the extension (it is pre-enabled automatically by `install.sh`).
- **X11:** Press `Alt+F2`, type `r`, and press `Enter`.

To preview without logging out on Wayland:

```bash
MUTTER_DEBUG_DUMMY_MODE_SPECS=1366x768 dbus-run-session -- gnome-shell --nested --wayland
```

## Preferences

Click the top bar indicator and choose **Preferences…**, or run:

```bash
gnome-extensions prefs power-status@saral
```

| Setting Key | Default | Description |
| --- | --- | --- |
| `display-style` | `detailed` | `detailed`, `compact`, or `watts-only` |
| `panel-position` | `right` | `left`, `center`, or `right` |
| `show-icon` | `false` | Show symbolic battery/power icon beside text |
| `decimal-places` | `1` | Decimal precision (`0`–`2`) for top bar wattage |
| `refresh-interval` | `2` | Sensor polling interval in seconds (`1`–`30`) |

## Uninstall

```bash
./uninstall.sh
```

To also remove saved extension settings from `dconf`:

```bash
./uninstall.sh --purge
```

## Notes

- **AC barrel chargers** on many laptops only report online/offline state in Linux sysfs (not adapter input wattage), so the extension displays `In: AC` alongside battery charge/discharge wattage.
- **USB-C PD chargers** expose negotiated voltage/current via `ucsi-source-psy-*`, allowing the extension to display adapter wattage (e.g. `In: 100W`) and port status.
