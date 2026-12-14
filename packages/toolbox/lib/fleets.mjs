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

// How two runs' fleets differ, by vehicle type, on the links both have: for each type, the links whose fleet of it
// differs (by more than a tenth of a vehicle) and its vehicles in all on the links both have, in each run. Only the
// types that differ are listed. Null when either run kept none.
// A comparison often means to change one type and hold the rest: more by rail is more trains on the same trailers.
export function fleetDifference(now, then) {
    if (!now || !then) return null;
    const shared = Object.keys(now).filter((key) => then[key]);
    const types = [...new Set(shared.flatMap((key) => [...Object.keys(now[key]), ...Object.keys(then[key])]))];
    const byType = types.map((type) => {
        const links = shared.filter((key) => Math.abs((now[key][type] ?? 0) - (then[key][type] ?? 0)) > 0.1);
        const total = (fleets) => shared.reduce((sum, key) => sum + (fleets[key][type] ?? 0), 0);
        return { type, links, now: total(now), then: total(then) };
    }).filter((item) => item.links.length);
    return { types: byType, links: [...new Set(byType.flatMap((item) => item.links))] };
}

// The vehicles to give each link so that its fleet of `type` is the one `then` had: [{ link, vehicles }] for the links
// (`links`, the window's { id, from, to }, with `nameOf` a pin's name by id) that `then` has a fleet of that type for,
// and that carry it now (`current(link)`: the link's vehicles, [{ type, fleet }]). Its other types are left as they are.
export function fleetsToGive(then, links, nameOf, type, current) {
    const given = [];
    for (const link of links) {
        const count = then?.[`${nameOf(link.from)} → ${nameOf(link.to)}`]?.[type];
        const carried = current(link);
        if (count === undefined || !carried.some((item) => item.type === type)) continue;
        given.push({ link, vehicles: carried.map((item) => (item.type === type ? { type, fleet: Math.max(0, Math.round(count)) } : { ...item })) });
    }
    return given;
}
