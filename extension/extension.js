import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    readPowerStatus,
    formatDuration,
    formatPanelLabel,
    pickStatusIconName,
} from './powerReader.js';

const MAX_HISTORY_SAMPLES = 30;
const DISPLAY_STYLES = ['detailed', 'compact', 'watts-only'];
const STYLE_NAMES = {
    detailed: 'Detailed',
    compact: 'Compact',
    'watts-only': 'Watts Only',
};

const PowerStatusIndicator = GObject.registerClass(
class PowerStatusIndicator extends PanelMenu.Button {
    _init(extension, settings) {
        super._init(0.0, 'Power Input & Usage Monitor', false);

        this._extension = extension;
        this._settings = settings;
        this._samples = [];
        this._peakW = 0;
        this._lastFlowMode = null;
        this._portRows = new Map();

        // Top bar container
        this._box = new St.BoxLayout({
            style_class: 'panel-status-menu-box power-status-box',
        });

        this._icon = new St.Icon({
            icon_name: 'battery-good-symbolic',
            style_class: 'system-status-icon power-status-icon',
        });

        this._label = new St.Label({
            text: 'Power…',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'power-status-label',
        });

        this._box.add_child(this._icon);
        this._box.add_child(this._label);
        this.add_child(this._box);

        this._buildMenu();

        this._menuOpenSignalId = this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen)
                this.refresh();
        });
    }

    _addSectionHeader(title) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'power-status-header-item',
        });
        const label = new St.Label({
            text: title,
            style_class: 'power-status-section-title',
        });
        item.add_child(label);
        this.menu.addMenuItem(item);
        return item;
    }

    _addInfoRow(keyText, parentMenu = this.menu) {
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'power-status-row',
        });

        const keyLabel = new St.Label({
            text: keyText,
            style_class: 'power-status-key',
            y_align: Clutter.ActorAlign.CENTER,
        });

        const valueLabel = new St.Label({
            text: '--',
            style_class: 'power-status-value',
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
        });

        item.add_child(keyLabel);
        item.add_child(valueLabel);
        parentMenu.addMenuItem(item);

        return {item, keyLabel, valueLabel};
    }

    _buildMenu() {
        // Section 1: Power Input
        this._addSectionHeader('POWER INPUT');
        this._rowInputStatus = this._addInfoRow('Source');
        this._rowInputPower = this._addInfoRow('Input Power');
        this._rowInputElectrical = this._addInfoRow('Adapter Rating');

        this._portsSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._portsSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Section 2: Power Usage & Battery Flow
        this._addSectionHeader('POWER USAGE');
        this._rowUsageState = this._addInfoRow('State');
        this._rowUsagePower = this._addInfoRow('Power');
        this._rowEstSystemDraw = this._addInfoRow('Est. System Draw');
        this._rowUsageElectrical = this._addInfoRow('Voltage / Current');
        this._rowUsageStats = this._addInfoRow('Avg / Peak');

        this._batterySeparator = new PopupMenu.PopupSeparatorMenuItem();
        this.menu.addMenuItem(this._batterySeparator);

        // Section 3: Battery
        this._batteryHeader = this._addSectionHeader('BATTERY');
        this._rowBatLevel = this._addInfoRow('Charge Level');
        this._rowBatTime = this._addInfoRow('Time Estimate');
        this._rowBatHealth = this._addInfoRow('Health & Cycles');
        this._rowBatThreshold = this._addInfoRow('Charge Limit');

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        // Footer Controls
        this._styleItem = new PopupMenu.PopupMenuItem('Display Style: Detailed');
        this._styleItem.connect('activate', () => {
            const current = this._settings.get_string('display-style');
            const nextIdx = (DISPLAY_STYLES.indexOf(current) + 1) % DISPLAY_STYLES.length;
            this._settings.set_string('display-style', DISPLAY_STYLES[nextIdx]);
        });
        this.menu.addMenuItem(this._styleItem);

        const refreshItem = new PopupMenu.PopupMenuItem('Refresh Now');
        refreshItem.connect('activate', () => this.refresh());
        this.menu.addMenuItem(refreshItem);

        const prefsItem = new PopupMenu.PopupMenuItem('Preferences…');
        prefsItem.connect('activate', () => this._extension.openPreferences());
        this.menu.addMenuItem(prefsItem);
    }

    _updateStats(status, powerW) {
        const mode = status === 'Charging' ? 'charging'
            : (status === 'Discharging' ? 'discharging' : 'idle');

        if (mode !== this._lastFlowMode) {
            this._samples = [];
            this._peakW = 0;
            this._lastFlowMode = mode;
        }

        if (mode === 'idle')
            return {avgW: 0, peakW: 0};

        if (powerW > 0) {
            this._samples.push(powerW);
            if (this._samples.length > MAX_HISTORY_SAMPLES)
                this._samples.shift();
            if (powerW > this._peakW)
                this._peakW = powerW;
        }

        const avgW = this._samples.length > 0
            ? this._samples.reduce((a, b) => a + b, 0) / this._samples.length
            : powerW;

        return {avgW, peakW: this._peakW};
    }

    _syncPorts(inputSources) {
        const currentNames = inputSources.map(s => s.name);
        const existingNames = Array.from(this._portRows.keys());

        const needsRebuild = currentNames.length !== existingNames.length ||
            currentNames.some((name, idx) => name !== existingNames[idx]);

        if (needsRebuild) {
            this._portsSection.removeAll();
            this._portRows.clear();

            for (const src of inputSources) {
                const row = this._addInfoRow(src.label, this._portsSection);
                row.keyLabel.add_style_class_name('power-status-port-key');
                this._portRows.set(src.name, row);
            }
        }

        for (const src of inputSources) {
            const row = this._portRows.get(src.name);
            if (!row)
                continue;

            row.valueLabel.remove_style_class_name('power-status-online');
            row.valueLabel.remove_style_class_name('power-status-offline');

            if (src.online) {
                const parts = ['Online'];
                if (src.isUsb && src.usbProtocol)
                    parts.push(src.usbProtocol);
                const watts = src.powerNowW > 0 ? src.powerNowW : src.powerMaxW;
                if (watts > 0)
                    parts.push(`${watts.toFixed(1)}W`);
                row.valueLabel.text = parts.join(' · ');
                row.valueLabel.add_style_class_name('power-status-online');
            } else {
                row.valueLabel.text = 'Offline';
                row.valueLabel.add_style_class_name('power-status-offline');
            }
        }
    }

    refresh() {
        const data = readPowerStatus();
        const style = this._settings.get_string('display-style');
        const showIcon = this._settings.get_boolean('show-icon');
        const decimals = this._settings.get_int('decimal-places');

        // Update top bar
        this._icon.visible = showIcon;
        this._icon.icon_name = pickStatusIconName(data);
        this._label.text = formatPanelLabel(data, style, decimals);

        this._label.remove_style_class_name('power-status-charging');
        this._label.remove_style_class_name('power-status-discharging');
        if (data.input.isOnline && data.battery.status === 'Charging')
            this._label.add_style_class_name('power-status-charging');
        else if (data.battery.status === 'Discharging' && data.battery.powerW >= 25)
            this._label.add_style_class_name('power-status-discharging');

        this._styleItem.label.text = `Display Style: ${STYLE_NAMES[style] || 'Detailed'}`;

        // Update Power Input section
        const {input, battery} = data;
        if (input.isOnline) {
            this._rowInputStatus.valueLabel.text = input.sourceLabel;
            this._rowInputStatus.valueLabel.remove_style_class_name('power-status-offline');
            this._rowInputStatus.valueLabel.add_style_class_name('power-status-online');

            if (input.knownW !== null) {
                this._rowInputPower.item.visible = true;
                this._rowInputPower.keyLabel.text = (input.isMaxOnly || input.matchesContract)
                    ? 'Negotiated Max'
                    : 'Live Input';
                this._rowInputPower.valueLabel.text = `${input.knownW.toFixed(2)} W`;
            } else {
                this._rowInputPower.item.visible = true;
                this._rowInputPower.keyLabel.text = 'Input Power';
                this._rowInputPower.valueLabel.text = 'AC Connected (not metered)';
            }

            const src = input.primarySource;
            if (src && (src.voltageNowV > 0 || src.voltageMaxV > 0)) {
                const v = src.voltageNowV > 0 ? src.voltageNowV : src.voltageMaxV;
                const a = src.currentNowA > 0 ? src.currentNowA : src.currentMaxA;
                this._rowInputElectrical.item.visible = true;
                this._rowInputElectrical.valueLabel.text = `${v.toFixed(2)} V · ${a.toFixed(2)} A`;
            } else {
                this._rowInputElectrical.item.visible = false;
            }
        } else {
            this._rowInputStatus.valueLabel.text = 'Unplugged (On Battery)';
            this._rowInputStatus.valueLabel.remove_style_class_name('power-status-online');
            this._rowInputStatus.valueLabel.add_style_class_name('power-status-offline');
            this._rowInputPower.item.visible = true;
            this._rowInputPower.keyLabel.text = 'Input Power';
            this._rowInputPower.valueLabel.text = '0.00 W';
            this._rowInputElectrical.item.visible = false;
        }

        this._syncPorts(data.inputSources);

        // Update Power Usage section
        const stats = this._updateStats(battery.status, battery.powerW);

        if (battery.present) {
            if (battery.status === 'Discharging') {
                this._rowUsageState.valueLabel.text = input.isOnline
                    ? 'Draining (Load > Input)'
                    : 'Discharging';
                this._rowUsagePower.keyLabel.text = 'System Usage';
                this._rowUsagePower.valueLabel.text = `${battery.powerW.toFixed(2)} W`;
            } else if (battery.status === 'Charging') {
                this._rowUsageState.valueLabel.text = 'Charging';
                this._rowUsagePower.keyLabel.text = 'Battery Charge Rate';
                this._rowUsagePower.valueLabel.text = `+${battery.powerW.toFixed(2)} W`;
            } else if (battery.status === 'Full') {
                this._rowUsageState.valueLabel.text = 'Full (AC Bypass)';
                this._rowUsagePower.keyLabel.text = 'Battery Flow';
                this._rowUsagePower.valueLabel.text = '0.00 W';
            } else if (battery.status === 'Not charging') {
                this._rowUsageState.valueLabel.text = 'Idle / Threshold (AC Bypass)';
                this._rowUsagePower.keyLabel.text = 'Battery Flow';
                this._rowUsagePower.valueLabel.text = '0.00 W';
            } else {
                this._rowUsageState.valueLabel.text = battery.status;
                this._rowUsagePower.keyLabel.text = 'Battery Flow';
                this._rowUsagePower.valueLabel.text = `${battery.powerW.toFixed(2)} W`;
            }

            if (battery.status === 'Charging' && battery.estimatedSystemDrawW !== null) {
                this._rowEstSystemDraw.item.visible = true;
                this._rowEstSystemDraw.valueLabel.text = `~${battery.estimatedSystemDrawW.toFixed(2)} W`;
            } else {
                this._rowEstSystemDraw.item.visible = false;
            }

            if (battery.voltageV > 0) {
                this._rowUsageElectrical.item.visible = true;
                this._rowUsageElectrical.valueLabel.text =
                    `${battery.voltageV.toFixed(2)} V · ${battery.currentA.toFixed(2)} A`;
            } else {
                this._rowUsageElectrical.item.visible = false;
            }

            if (battery.status === 'Discharging' || battery.status === 'Charging') {
                this._rowUsageStats.item.visible = true;
                this._rowUsageStats.valueLabel.text =
                    `${stats.avgW.toFixed(1)} W / ${stats.peakW.toFixed(1)} W`;
            } else {
                this._rowUsageStats.item.visible = false;
            }
        } else {
            this._rowUsageState.valueLabel.text = 'Desktop / No Battery';
            this._rowUsagePower.keyLabel.text = 'Power';
            this._rowUsagePower.valueLabel.text = input.knownW !== null
                ? `${input.knownW.toFixed(2)} W`
                : 'Not reported by hardware';
            this._rowEstSystemDraw.item.visible = false;
            this._rowUsageElectrical.item.visible = false;
            this._rowUsageStats.item.visible = false;
        }

        // Update Battery Details section
        this._batterySeparator.visible = battery.present;
        this._batteryHeader.visible = battery.present;
        this._rowBatLevel.item.visible = battery.present;
        this._rowBatTime.item.visible = battery.present;
        this._rowBatHealth.item.visible = battery.present;
        this._rowBatThreshold.item.visible = false;

        if (battery.present) {
            const pctStr = battery.percentage !== null ? `${battery.percentage}%` : '--';
            if (battery.energyNowWh !== null && battery.energyFullWh !== null) {
                this._rowBatLevel.valueLabel.text =
                    `${pctStr} (${battery.energyNowWh.toFixed(1)} / ${battery.energyFullWh.toFixed(1)} Wh)`;
            } else {
                this._rowBatLevel.valueLabel.text = pctStr;
            }

            const dur = formatDuration(battery.timeRemainingMinutes);
            if (dur && battery.status === 'Discharging') {
                this._rowBatTime.item.visible = true;
                this._rowBatTime.valueLabel.text = `${dur} remaining`;
            } else if (dur && battery.status === 'Charging') {
                this._rowBatTime.item.visible = true;
                this._rowBatTime.valueLabel.text = `${dur} to full`;
            } else {
                this._rowBatTime.item.visible = false;
            }

            const healthParts = [];
            if (battery.healthPercent !== null)
                healthParts.push(`${Math.min(100, battery.healthPercent).toFixed(1)}%`);
            if (battery.cycleCount !== null)
                healthParts.push(`${battery.cycleCount} cycles`);
            if (healthParts.length > 0) {
                this._rowBatHealth.item.visible = true;
                this._rowBatHealth.valueLabel.text = healthParts.join(' · ');
            } else {
                this._rowBatHealth.item.visible = false;
            }

            if (battery.chargeEndThreshold !== null && battery.chargeEndThreshold > 0 && battery.chargeEndThreshold < 100) {
                this._rowBatThreshold.item.visible = true;
                const start = battery.chargeStartThreshold;
                this._rowBatThreshold.valueLabel.text = (start !== null && start > 0 && start < battery.chargeEndThreshold)
                    ? `${start}% – ${battery.chargeEndThreshold}%`
                    : `Stop at ${battery.chargeEndThreshold}%`;
            }
        }
    }

    destroy() {
        if (this._menuOpenSignalId) {
            this.menu.disconnect(this._menuOpenSignalId);
            this._menuOpenSignalId = 0;
        }
        this._portRows.clear();
        this._extension = null;
        this._settings = null;
        super.destroy();
    }
});

export default class PowerStatusExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._timeoutId = 0;
        this._signalIds = [];

        this._mountIndicator();

        this._signalIds.push(
            this._settings.connect('changed::refresh-interval', () => this._restartTimer()),
            this._settings.connect('changed::panel-position', () => this._remountIndicator()),
            this._settings.connect('changed::display-style', () => this._indicator?.refresh()),
            this._settings.connect('changed::show-icon', () => this._indicator?.refresh()),
            this._settings.connect('changed::decimal-places', () => this._indicator?.refresh())
        );

        this._restartTimer();
    }

    _mountIndicator() {
        const position = this._settings.get_string('panel-position') || 'right';
        this._indicator = new PowerStatusIndicator(this, this._settings);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, position);
        this._indicator.refresh();
    }

    _remountIndicator() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        this._mountIndicator();
    }

    _restartTimer() {
        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }

        const interval = Math.max(1, this._settings.get_int('refresh-interval'));
        this._timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, interval, () => {
            if (this._indicator)
                this._indicator.refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }

        if (this._settings && this._signalIds) {
            for (const id of this._signalIds)
                this._settings.disconnect(id);
            this._signalIds = [];
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        this._settings = null;
    }
}
