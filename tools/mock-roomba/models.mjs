// Model profiles. Field names follow the reported state documented in dorita980 and the state attributes used by the
// Home Assistant roomba integration (both MIT). Values are invented; only the shape matters to a client.

const baseCap = { ota: 2, eco: 1, svcConf: 1 };

export const MODELS = {
    // i-series (i7 / i7+): maps and rooms, bin full detection, carpet boost.
    i7: {
        sku: 'i715020',
        cap: { ...baseCap, pose: 1, multiPass: 2, carpetBoost: 1, pp: 1, binFullDetect: 1, langOta: 1, maps: 1, edge: 1 },
        rooms: true,
        bin: true,
        preferences: { carpetBoost: true, vacHigh: false, openOnly: false, noAutoPasses: false, twoPass: false, binPause: true },
    },
    // j-series (j7 / j7+): as i-series, plus obstacle avoidance and Clean Base evacuation (`evac` phase).
    j7: {
        sku: 'j715020',
        cap: { ...baseCap, pose: 1, multiPass: 2, carpetBoost: 1, pp: 1, binFullDetect: 1, langOta: 1, maps: 1, edge: 1, obstacleAvoidance: 1 },
        rooms: true,
        bin: true,
        evac: true,
        preferences: { carpetBoost: true, vacHigh: false, openOnly: false, noAutoPasses: true, twoPass: false, binPause: true },
    },
    // s-series (s9 / s9+).
    s9: {
        sku: 's955020',
        cap: { ...baseCap, pose: 1, multiPass: 2, carpetBoost: 1, pp: 1, binFullDetect: 1, langOta: 1, maps: 1, edge: 1 },
        rooms: true,
        bin: true,
        evac: true,
        preferences: { carpetBoost: true, vacHigh: false, openOnly: false, noAutoPasses: true, twoPass: false, binPause: true },
    },
    // 900 series (Roomba 980): carpet boost and pose, but no maps or rooms.
    '980': {
        sku: 'R980020',
        cap: { ...baseCap, pose: 1, multiPass: 2, carpetBoost: 1 },
        bin: true,
        preferences: { carpetBoost: true, vacHigh: false, openOnly: false, noAutoPasses: true, twoPass: false, binPause: false },
    },
    // 600 series: no pose, no carpet boost, no vacHigh preference.
    '690': {
        sku: 'R690020',
        cap: { ...baseCap },
        bin: true,
        preferences: { openOnly: false, noAutoPasses: true, twoPass: false },
    },
    // Braava jet m6: a mop. No bin, but a pad, tank and lid.
    m6: {
        sku: 'm613020',
        cap: { ...baseCap, pose: 1, maps: 1, edge: 1 },
        rooms: true,
        mop: true,
        preferences: { openOnly: false, noAutoPasses: true, twoPass: false },
    },
};

export function modelFor(name) {
    const model = MODELS[name];

    if (!model) {
        throw new Error(`Unknown mock model "${name}". Choose one of: ${Object.keys(MODELS).join(', ')}`);
    }
    return model;
}
