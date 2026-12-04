import GLib from 'gi://GLib';

const POWER_SUPPLY_DIR = '/sys/class/power_supply';
const decoder = new TextDecoder('utf-8');

function readTextFile(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (!ok || !bytes)
            return null;
        return decoder.decode(bytes).trim();
    } catch {
        return null;
    }
}

function parseUevent(content) {
    const map = {};
    if (!content)
        return map;

    for (const line of content.split('\n')) {
        const idx = line.indexOf('=');
        if (idx <= 0)
            continue;
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        map[key] = val;
    }
    return map;
}

function toNumber(value) {
    if (value === undefined || value === null || value === '')
        return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function parseUsbType(raw) {
    if (!raw)
        return 'USB';
    const match = raw.match(/\[([^\]]+)\]/);
    const active = match ? match[1] : raw.trim().split(/\s+/)[0];
    switch (active) {
    case 'PD':
        return 'USB-C PD';
    case 'PD_PPS':
        return 'USB-C PPS';
    case 'PD_DRP':
        return 'USB-C DRP';
    case 'C':
        return 'USB-C';
    case 'DCP':
        return 'USB DCP';
    case 'CDP':
        return 'USB CDP';
    case 'SDP':
        return 'USB SDP';
    default:
        return active || 'USB';
    }
}

function friendlySourceName(deviceName, type) {
    const usbcMatch = deviceName.match(/USBC\d+:0*(\d+)/i);
    if (usbcMatch)
        return `USB-C Port ${usbcMatch[1]}`;
    if (/^ucsi/i.test(deviceName))
        return `USB-C (${deviceName.slice(-3)})`;
    if (type === 'Mains')
        return deviceName === 'AC' ? 'AC Adapter' : `AC (${deviceName})`;
    return deviceName;
}

function parseBattery(name, dirPath, uevent) {
    const present = uevent.POWER_SUPPLY_PRESENT !== '0';
    const status = uevent.POWER_SUPPLY_STATUS || 'Unknown';

    const voltageMinDesignV = (toNumber(uevent.POWER_SUPPLY_VOLTAGE_MIN_DESIGN) ?? 0) / 1e6;
    const voltageNowV = (toNumber(uevent.POWER_SUPPLY_VOLTAGE_NOW) ?? 0) / 1e6;
    const refVoltageV = voltageNowV > 0 ? voltageNowV : voltageMinDesignV;

    const rawPowerUw = toNumber(uevent.POWER_SUPPLY_POWER_NOW);
    const rawCurrentUa = toNumber(uevent.POWER_SUPPLY_CURRENT_NOW);

    let powerNowW = 0;
    if (rawPowerUw !== null)
        powerNowW = Math.abs(rawPowerUw) / 1e6;
    else if (rawCurrentUa !== null && refVoltageV > 0)
        powerNowW = (Math.abs(rawCurrentUa) / 1e6) * refVoltageV;

    let currentNowA = 0;
    if (rawCurrentUa !== null)
        currentNowA = Math.abs(rawCurrentUa) / 1e6;
    else if (powerNowW > 0 && refVoltageV > 0)
        currentNowA = powerNowW / refVoltageV;

    let energyNowWh = null;
    if (toNumber(uevent.POWER_SUPPLY_ENERGY_NOW) !== null)
        energyNowWh = toNumber(uevent.POWER_SUPPLY_ENERGY_NOW) / 1e6;
    else if (toNumber(uevent.POWER_SUPPLY_CHARGE_NOW) !== null && refVoltageV > 0)
        energyNowWh = (toNumber(uevent.POWER_SUPPLY_CHARGE_NOW) / 1e6) * (voltageMinDesignV || refVoltageV);

    let energyFullWh = null;
    if (toNumber(uevent.POWER_SUPPLY_ENERGY_FULL) !== null)
        energyFullWh = toNumber(uevent.POWER_SUPPLY_ENERGY_FULL) / 1e6;
    else if (toNumber(uevent.POWER_SUPPLY_CHARGE_FULL) !== null && refVoltageV > 0)
        energyFullWh = (toNumber(uevent.POWER_SUPPLY_CHARGE_FULL) / 1e6) * (voltageMinDesignV || refVoltageV);

    let energyFullDesignWh = null;
    if (toNumber(uevent.POWER_SUPPLY_ENERGY_FULL_DESIGN) !== null)
        energyFullDesignWh = toNumber(uevent.POWER_SUPPLY_ENERGY_FULL_DESIGN) / 1e6;
    else if (toNumber(uevent.POWER_SUPPLY_CHARGE_FULL_DESIGN) !== null && refVoltageV > 0)
        energyFullDesignWh = (toNumber(uevent.POWER_SUPPLY_CHARGE_FULL_DESIGN) / 1e6) * (voltageMinDesignV || refVoltageV);

    let capacity = toNumber(uevent.POWER_SUPPLY_CAPACITY);
    if (capacity === null && energyNowWh !== null && energyFullWh && energyFullWh > 0)
        capacity = Math.round((energyNowWh / energyFullWh) * 100);

    const cycleCount = toNumber(uevent.POWER_SUPPLY_CYCLE_COUNT);

    const endThresholdRaw = readTextFile(`${dirPath}/charge_control_end_threshold`) ??
        readTextFile(`${dirPath}/charge_stop_threshold`);
    const chargeEndThreshold = toNumber(endThresholdRaw);

    const startThresholdRaw = readTextFile(`${dirPath}/charge_control_start_threshold`) ??
        readTextFile(`${dirPath}/charge_start_threshold`);
    const chargeStartThreshold = toNumber(startThresholdRaw);

    return {
        name,
        present,
        status,
        voltageNowV,
        currentNowA,
        powerNowW,
        energyNowWh,
        energyFullWh,
        energyFullDesignWh,
        capacity,
        cycleCount: cycleCount !== null && cycleCount >= 0 ? cycleCount : null,
        chargeEndThreshold,
        chargeStartThreshold,
        technology: uevent.POWER_SUPPLY_TECHNOLOGY || null,
        model: uevent.POWER_SUPPLY_MODEL_NAME || null,
        manufacturer: uevent.POWER_SUPPLY_MANUFACTURER || null,
    };
}

function parseInputSource(name, type, uevent) {
    const online = uevent.POWER_SUPPLY_ONLINE === '1';
    const voltageNowV = (toNumber(uevent.POWER_SUPPLY_VOLTAGE_NOW) ?? 0) / 1e6;
    const currentNowA = (toNumber(uevent.POWER_SUPPLY_CURRENT_NOW) ?? 0) / 1e6;
    const voltageMaxV = (toNumber(uevent.POWER_SUPPLY_VOLTAGE_MAX) ?? 0) / 1e6;
    const currentMaxA = (toNumber(uevent.POWER_SUPPLY_CURRENT_MAX) ?? 0) / 1e6;

    const rawPowerUw = toNumber(uevent.POWER_SUPPLY_POWER_NOW);
    const rawInputLimitUw = toNumber(uevent.POWER_SUPPLY_INPUT_POWER_LIMIT);

    let powerNowW = 0;
    if (rawPowerUw !== null && rawPowerUw > 0)
        powerNowW = rawPowerUw / 1e6;
    else if (voltageNowV > 0 && currentNowA > 0)
        powerNowW = voltageNowV * currentNowA;

    let powerMaxW = 0;
    if (voltageMaxV > 0 && currentMaxA > 0)
        powerMaxW = voltageMaxV * currentMaxA;
    else if (rawInputLimitUw !== null && rawInputLimitUw > 0)
        powerMaxW = rawInputLimitUw / 1e6;

    const isUsb = type.toUpperCase().startsWith('USB');
    const usbProtocol = isUsb ? parseUsbType(uevent.POWER_SUPPLY_USB_TYPE) : null;

    return {
        name,
        label: friendlySourceName(name, type),
        type,
        isUsb,
        online,
        usbProtocol,
        voltageNowV,
        currentNowA,
        voltageMaxV,
        currentMaxA,
        powerNowW,
        powerMaxW,
    };
}

export function readPowerStatus() {
    const batteries = [];
    const inputSources = [];

    let dir = null;
    try {
        dir = GLib.Dir.open(POWER_SUPPLY_DIR, 0);
        let entry;
        while ((entry = dir.read_name()) !== null) {
            const devPath = `${POWER_SUPPLY_DIR}/${entry}`;
            const ueventText = readTextFile(`${devPath}/uevent`);
            if (!ueventText)
                continue;

            const uevent = parseUevent(ueventText);
            const scope = uevent.POWER_SUPPLY_SCOPE || 'System';
            if (scope === 'Device')
                continue;

            const type = uevent.POWER_SUPPLY_TYPE || readTextFile(`${devPath}/type`) || '';
            if (type === 'Battery') {
                const bat = parseBattery(entry, devPath, uevent);
                if (bat.present)
                    batteries.push(bat);
            } else if (type === 'Mains' || type.toUpperCase().startsWith('USB')) {
                inputSources.push(parseInputSource(entry, type, uevent));
            }
        }
    } catch {
        // Return empty snapshot if sysfs cannot be read
    } finally {
        if (dir)
            dir.close();
    }

    inputSources.sort((a, b) => {
        if (a.online !== b.online)
            return a.online ? -1 : 1;
        if (a.isUsb !== b.isUsb)
            return a.isUsb ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
    batteries.sort((a, b) => a.name.localeCompare(b.name));

    const onlineUsb = inputSources.filter(s => s.isUsb && s.online);
    const onlineMains = inputSources.filter(s => !s.isUsb && s.online);

    // Aggregate batteries
    const hasBattery = batteries.length > 0;
    let batStatus = 'Unknown';
    if (batteries.some(b => b.status === 'Charging'))
        batStatus = 'Charging';
    else if (batteries.some(b => b.status === 'Discharging'))
        batStatus = 'Discharging';
    else if (hasBattery && batteries.every(b => b.status === 'Full'))
        batStatus = 'Full';
    else if (batteries.some(b => b.status === 'Not charging'))
        batStatus = 'Not charging';

    const totalBatPowerW = batteries.reduce((sum, b) => sum + (b.powerNowW || 0), 0);
    const totalBatCurrentA = batteries.reduce((sum, b) => sum + (b.currentNowA || 0), 0);
    const avgBatVoltageV = hasBattery
        ? batteries.reduce((sum, b) => sum + (b.voltageNowV || 0), 0) / batteries.length
        : 0;

    const hasEnergy = batteries.some(b => b.energyNowWh !== null && b.energyFullWh !== null);
    const totalEnergyNowWh = hasEnergy
        ? batteries.reduce((sum, b) => sum + (b.energyNowWh || 0), 0)
        : null;
    const totalEnergyFullWh = hasEnergy
        ? batteries.reduce((sum, b) => sum + (b.energyFullWh || 0), 0)
        : null;
    const totalEnergyDesignWh = batteries.some(b => b.energyFullDesignWh !== null)
        ? batteries.reduce((sum, b) => sum + (b.energyFullDesignWh || 0), 0)
        : null;

    let percentage = null;
    if (totalEnergyNowWh !== null && totalEnergyFullWh && totalEnergyFullWh > 0)
        percentage = Math.min(100, Math.round((totalEnergyNowWh / totalEnergyFullWh) * 100));
    else if (hasBattery && batteries[0].capacity !== null)
        percentage = batteries[0].capacity;

    const healthPercent = totalEnergyFullWh && totalEnergyDesignWh && totalEnergyDesignWh > 0
        ? (totalEnergyFullWh / totalEnergyDesignWh) * 100
        : null;

    let timeRemainingMinutes = null;
    if (hasEnergy && totalBatPowerW > 0.1) {
        if (batStatus === 'Discharging' && totalEnergyNowWh !== null)
            timeRemainingMinutes = (totalEnergyNowWh / totalBatPowerW) * 60;
        else if (batStatus === 'Charging' && totalEnergyFullWh !== null && totalEnergyNowWh !== null)
            timeRemainingMinutes = Math.max(0, (totalEnergyFullWh - totalEnergyNowWh) / totalBatPowerW) * 60;
    }

    // Aggregate input
    const isPluggedIn = onlineUsb.length > 0 || onlineMains.length > 0 ||
        batStatus === 'Charging' || batStatus === 'Full';

    let inputLiveW = 0;
    let inputMaxW = 0;
    let primarySourceLabel = 'Unplugged';
    let primarySourceDetail = null;

    if (onlineUsb.length > 0) {
        inputLiveW = onlineUsb.reduce((sum, s) => sum + s.powerNowW, 0);
        inputMaxW = onlineUsb.reduce((sum, s) => sum + s.powerMaxW, 0);
        const primary = onlineUsb[0];
        primarySourceLabel = primary.usbProtocol || primary.label;
        primarySourceDetail = primary;
    } else if (onlineMains.length > 0) {
        inputLiveW = onlineMains.reduce((sum, s) => sum + s.powerNowW, 0);
        inputMaxW = onlineMains.reduce((sum, s) => sum + s.powerMaxW, 0);
        primarySourceLabel = onlineMains[0].label;
        primarySourceDetail = onlineMains[0];
    } else if (isPluggedIn) {
        primarySourceLabel = 'External Power';
    }

    const inputWattsKnown = inputLiveW > 0 ? inputLiveW : (inputMaxW > 0 ? inputMaxW : null);
    const inputIsMaxOnly = inputLiveW <= 0 && inputMaxW > 0;
    const inputMatchesContract = inputLiveW > 0 && inputMaxW > 0 && Math.abs(inputLiveW - inputMaxW) < 0.05;

    // Estimated system draw when charging if live USB-C input is distinct from contract ceiling
    let estimatedSystemDrawW = null;
    if (batStatus === 'Discharging') {
        estimatedSystemDrawW = totalBatPowerW;
    } else if (batStatus === 'Charging' && inputLiveW > 0 && !inputMatchesContract && inputLiveW >= totalBatPowerW) {
        estimatedSystemDrawW = inputLiveW - totalBatPowerW;
    }

    return {
        timestamp: Date.now(),
        batteries,
        inputSources,
        input: {
            isOnline: isPluggedIn,
            sourceLabel: primarySourceLabel,
            primarySource: primarySourceDetail,
            liveW: inputLiveW,
            maxW: inputMaxW,
            knownW: inputWattsKnown,
            isMaxOnly: inputIsMaxOnly,
            matchesContract: inputMatchesContract,
        },
        battery: {
            present: hasBattery,
            status: batStatus,
            powerW: totalBatPowerW,
            voltageV: avgBatVoltageV,
            currentA: totalBatCurrentA,
            energyNowWh: totalEnergyNowWh,
            energyFullWh: totalEnergyFullWh,
            energyDesignWh: totalEnergyDesignWh,
            percentage,
            healthPercent,
            timeRemainingMinutes,
            estimatedSystemDrawW,
            cycleCount: hasBattery ? batteries[0].cycleCount : null,
            chargeEndThreshold: hasBattery ? batteries[0].chargeEndThreshold : null,
            chargeStartThreshold: hasBattery ? batteries[0].chargeStartThreshold : null,
        },
    };
}

export function formatDuration(minutes) {
    if (minutes === null || !Number.isFinite(minutes) || minutes < 1)
        return null;
    const totalMins = Math.round(minutes);
    const h = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    if (h > 0 && m > 0)
        return `${h}h ${m}m`;
    if (h > 0)
        return `${h}h`;
    return `${m}m`;
}

export function formatWatts(watts, decimals = 1) {
    if (watts === null || watts === undefined || !Number.isFinite(watts))
        return '--';
    return `${watts.toFixed(decimals)}W`;
}

export function formatPanelLabel(data, style = 'detailed', decimals = 1) {
    const {input, battery} = data;
    const wBat = formatWatts(battery.powerW, decimals);
    const wIn = input.knownW !== null
        ? `${input.knownW >= 10 ? Math.round(input.knownW) : input.knownW.toFixed(1)}W`
        : 'AC';

    if (!battery.present) {
        if (!input.isOnline)
            return 'No Power Info';
        return style === 'compact' ? `⚡${wIn}` : `In: ${wIn}`;
    }

    if (style === 'watts-only') {
        if (battery.status === 'Charging')
            return `+${wBat}`;
        if (battery.status === 'Discharging')
            return `-${wBat}`;
        return formatWatts(0, decimals);
    }

    if (style === 'compact') {
        if (!input.isOnline)
            return `↓ ${wBat}`;
        if (battery.status === 'Charging')
            return `⚡${wIn} ↑${wBat}`;
        if (battery.status === 'Discharging')
            return `⚡${wIn} ↓${wBat}`;
        if (battery.status === 'Full')
            return `⚡${wIn} · Full`;
        return `⚡${wIn} · Idle`;
    }

    // 'detailed' (default): explicitly shows Power Input and Chg/Dis flow
    if (!input.isOnline)
        return `In: Off · Dis: ${wBat}`;

    if (battery.status === 'Charging')
        return `In: ${wIn} · Chg: +${wBat}`;
    if (battery.status === 'Discharging')
        return `In: ${wIn} · Dis: -${wBat}`;
    if (battery.status === 'Full')
        return `In: ${wIn} · Full`;
    return `In: ${wIn} · Idle`;
}

export function pickStatusIconName(data) {
    const {input, battery} = data;
    if (!battery.present)
        return 'ac-adapter-symbolic';

    const pct = battery.percentage ?? 50;

    if (input.isOnline) {
        if (battery.status === 'Full')
            return 'battery-full-charged-symbolic';
        if (battery.status === 'Charging') {
            if (pct >= 80)
                return 'battery-full-charging-symbolic';
            if (pct >= 40)
                return 'battery-good-charging-symbolic';
            if (pct >= 15)
                return 'battery-low-charging-symbolic';
            return 'battery-caution-charging-symbolic';
        }
        return 'ac-adapter-symbolic';
    }

    if (pct >= 80)
        return 'battery-full-symbolic';
    if (pct >= 40)
        return 'battery-good-symbolic';
    if (pct >= 15)
        return 'battery-low-symbolic';
    return 'battery-caution-symbolic';
}
