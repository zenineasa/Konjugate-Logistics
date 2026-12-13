/* Copyright © 2026 Zenin Easa Panthakkalakath */

// The fleets a build gave its links, kept with each run, so two runs on different builds can be compared like with like.
// Each build sizes the fleets the user left to it from its own flows: build a network with more by rail and its road
// links get fewer vehicles, and "a quarter of the trucks short" is then a quarter of fewer. A comparison of the two says
// so, and can give the network the other run's fleets, as if each count were typed on its link's card.

// A build's fleets by link and vehicle type: { 'From → To': { typeId: count } }, from its lanes ({ fromSite, site, from,
// to, vehicles: [{ type, fleet }] }, or a lane of the earlier trucks, { fleet, fleet2 }). A link with categories is a
// lane for each, its vehicles shared among them by what each needs, so they are added up again here (to a tenth).
export function fleetsOfBuild(lanes = []) {
    const fleets = {};
    for (const lane of lanes) {
        if (lane.standby) continue;
        const key = `${lane.fromSite ?? lane.from} → ${lane.site ?? lane.to}`;
        const counts = (fleets[key] ??= {});
        const items = lane.vehicles ?? [{ type: 'trucks', fleet: lane.fleet ?? 0 }, ...(lane.fleet2 ? [{ type: 'trucks2', fleet: lane.fleet2 }] : [])];
        for (const item of items) counts[item.type] = (counts[item.type] ?? 0) + (Number(item.fleet) || 0);
    }
    for (const counts of Object.values(fleets)) for (const type of Object.keys(counts)) counts[type] = Math.round(counts[type] * 10) / 10;
    return fleets;
}

const totalOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

// How two runs' fleets differ, on the links both have: the links whose fleets differ (by more than a tenth of a vehicle
// of any type), and the vehicles in all on the links both have, in each. Null when either run kept none.
export function fleetDifference(now, then) {
    if (!now || !then) return null;
    const shared = Object.keys(now).filter((key) => then[key]);
    const links = shared.filter((key) => {
        const types = new Set([...Object.keys(now[key]), ...Object.keys(then[key])]);
        return [...types].some((type) => Math.abs((now[key][type] ?? 0) - (then[key][type] ?? 0)) > 0.1);
    });
    return { links, now: shared.reduce((sum, key) => sum + totalOf(now[key]), 0), then: shared.reduce((sum, key) => sum + totalOf(then[key]), 0) };
}

// The vehicles to give each link so it has the fleets of `then`: [{ link, vehicles: [{ type, fleet }] }] for the links
// (`links`, the window's { id, from, to }, with `nameOf` a pin's name by id) that `then` has a fleet for, in whole
// vehicles, of the types the catalogue still has (`known`, type ids), at most `most` types a link.
export function fleetsToGive(then, links, nameOf, known, most = 2) {
    const given = [];
    for (const link of links) {
        const counts = then?.[`${nameOf(link.from)} → ${nameOf(link.to)}`];
        if (!counts) continue;
        const vehicles = Object.entries(counts).filter(([type]) => known.has(type)).slice(0, most).map(([type, count]) => ({ type, fleet: Math.max(0, Math.round(count)) }));
        if (vehicles.length) given.push({ link, vehicles });
    }
    return given;
}
