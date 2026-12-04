import Gio from 'gi://Gio';
import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/shell/extensions/prefs.js';

const DISPLAY_STYLE_VALUES = ['detailed', 'compact', 'watts-only'];
const DISPLAY_STYLE_LABELS = [
    'Detailed (e.g. In: Off · Dis: 12.0W / In: 65W · Chg: +32.4W)',
    'Compact (e.g. ↓ 12.0W / ⚡65W ↑32.4W)',
    'Watts Only (e.g. -12.0W / +32.4W)',
];

const PANEL_POS_VALUES = ['left', 'center', 'right'];
const PANEL_POS_LABELS = ['Left', 'Center', 'Right'];

export default class PowerStatusPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'battery-good-symbolic',
        });
        window.add(page);

        // Appearance group
        const appearanceGroup = new Adw.PreferencesGroup({
            title: 'Top Bar Display',
            description: 'Customize how power input and usage appear in the GNOME panel.',
        });
        page.add(appearanceGroup);

        const styleModel = Gtk.StringList.new(DISPLAY_STYLE_LABELS);
        const styleRow = new Adw.ComboRow({
            title: 'Display Style',
            model: styleModel,
        });
        const currentStyleIdx = Math.max(0, DISPLAY_STYLE_VALUES.indexOf(settings.get_string('display-style')));
        styleRow.selected = currentStyleIdx;
        styleRow.connect('notify::selected', row => {
            const val = DISPLAY_STYLE_VALUES[row.selected];
            if (val)
                settings.set_string('display-style', val);
        });
        appearanceGroup.add(styleRow);

        const posModel = Gtk.StringList.new(PANEL_POS_LABELS);
        const posRow = new Adw.ComboRow({
            title: 'Panel Position',
            model: posModel,
        });
        const currentPosIdx = Math.max(0, PANEL_POS_VALUES.indexOf(settings.get_string('panel-position')));
        posRow.selected = currentPosIdx;
        posRow.connect('notify::selected', row => {
            const val = PANEL_POS_VALUES[row.selected];
            if (val)
                settings.set_string('panel-position', val);
        });
        appearanceGroup.add(posRow);

        const showIconRow = new Adw.SwitchRow({
            title: 'Show Status Icon',
            subtitle: 'Display a symbolic power or battery icon beside the wattage readout.',
        });
        settings.bind('show-icon', showIconRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(showIconRow);

        const decimalsRow = new Adw.SpinRow({
            title: 'Decimal Places',
            subtitle: 'Number of decimal places shown for watts in the top bar.',
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 2,
                step_increment: 1,
            }),
        });
        settings.bind('decimal-places', decimalsRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(decimalsRow);

        // Polling group
        const pollingGroup = new Adw.PreferencesGroup({
            title: 'Sensor Polling',
            description: 'Configure how frequently sysfs power supply sensors are read.',
        });
        page.add(pollingGroup);

        const intervalRow = new Adw.SpinRow({
            title: 'Refresh Interval (seconds)',
            subtitle: 'Lower values update faster; higher values reduce polling overhead.',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 30,
                step_increment: 1,
            }),
        });
        settings.bind('refresh-interval', intervalRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        pollingGroup.add(intervalRow);
    }
}
