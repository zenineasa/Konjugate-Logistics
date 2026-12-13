/* Copyright © 2026 Zenin Easa Panthakkalakath */

// Runs a network with a port, placed as the window places it (a port handing 120 TEU a day inland, in pallets, to two
// warehouses over heavy-truck lanes, serving three customer areas on an invented city grid), through the engine:
//   - baseline: the yard holds still at the port's own time in the yard (22.7 hours, as JNPA's was in March 2026 by
//     the Logistics Data Bank), read a day at a time as the window's summary reads it
//   - the trucks on the port's lanes cut by half for ten days: boxes wait longer in the yard, the longest near the
//     cut's end, and the yard clears after the trucks are back
//   - the same port with no figure of its own starts its yard at the assumed 72 hours: the same cut piles up the same
//     extra containers, and more extra hours, since every box in a fuller yard leaves as slowly: the normal matters
// All must conserve goods and vehicles.
//
// Usage: node tests/engine/portYardNetwork.mjs [path/to/konjugateEngine]

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPin, networkSelection, routeLinks, suggestLinks } from '../../packages/toolbox/lib/network.mjs';
import { buildRegionModel } from '../../packages/toolbox/lib/regionModel.mjs';
import { buildRoadGraph } from '../../packages/toolbox/lib/roadGraph.mjs';
import { compactRoadGraph, createNetworkRouter } from '../../packages/toolbox/lib/routing.mjs';
import { fleetPlan } from '../../packages/toolbox/lib/scenarios.mjs';
import { yardLine } from '../../packages/toolbox/lib/summary.mjs';
import { defaultCatalogue } from '../../packages/toolbox/lib/vehicles.mjs';
import { loadTemplates, ModelBuilder } from '../../scripts/templatePlacement.mjs';
import { gridRoads } from '../fixtures/roadGrid.mjs';
import { checkInvariants, checkSteady, day, runDocument } from './harness.mjs';

const directory = await mkdtemp(join(tmpdir(), 'konjugateLogisticsPortYard-'));
const templates = await loadTemplates();
const grid = gridRoads({ size: 40, spacing: 400 });
const router = createNetworkRouter(compactRoadGraph(buildRoadGraph(grid.features)));
const catalogue = defaultCatalogue();
const days = 30;

function network(portFields) {
    const pins = [];
    const add = (role, point, options = {}) => { const pin = createPin(role, point, { pins, ...options }); pins.push(pin); return pin; };
    add('port', grid.at(2, 2), { name: 'Harbour', fields: { teuPerDay: 120, ...portFields } });
    add('warehouse', grid.at(12, 10));
    add('warehouse', grid.at(26, 24));
    for (const [x, y] of [[8, 30], [30, 8], [34, 34]]) add('customerArea', grid.at(x, y), { fields: { demand: 400 } });
    const links = suggestLinks(pins, [], router);
    routeLinks(pins, links, router);
    const placed = networkSelection(pins, links, { catalogue });
    const kinds = { ports: 'port', zones: 'zone', towns: 'town' };
    const selection = Object.fromEntries(Object.entries(placed.selection).map(([group, entries]) => [group, entries.map((entry) => ({ ...entry, kind: kinds[group], user: true }))]));
    return (change = () => {}) => {
        const builder = new ModelBuilder(templates);
        const built = buildRegionModel({ builder, selection, route: router.route, links: placed.links, options: { vehicles: placed.vehicles, unit: placed.unit } });
        change(builder, built);
        return { built, document: builder.document({ days, stepDays: 15 / 1440, outputDays: 1 / 24 }) };
    };
}
const follow = (byParameter) => (builder, built) => {
    for (const [key, { entities, samples }] of Object.entries(byParameter)) {
        for (const entity of entities) {
            const indexed = built.parameterIndex.find((entry) => entry.key === key && entry.entity === entity);
            assert.ok(indexed?.live, `${key} of ${entity} must be live for a scenario to change it.`);
            builder.sharedParameters.find((item) => item.id === indexed.sharedParameterId).schedule = { interpolation: 'linear', samples: samples[entity] };
        }
    }
};
// The port's yard a day at a time, as the window's summary reads it.
const yardOf = (run) => {
    const hourly = (symbol) => run.series(`Harbour.${symbol}`).map((value, index) => [index * 3600, value]);
    return yardLine({ stock: hourly('stock'), handled: hourly('handled') }).map(([time, hours]) => [time / day, hours]);
};
const window = { start: 5 * day, duration: 10 * day, forkAt: 0, runTime: days * day };

try {
    const results = {};
    for (const [label, fields, normal] of [['own', { yardHours: 22.7 }, 22.7], ['assumed', {}, 72]]) {
        const build = network(fields);
        const plain = build();
        const said = plain.built.provenance.find((entry) => entry.entity === 'Harbour' && entry.parameter === 'Time in the yard');
        assert.deepEqual([said.value, said.basis], [normal, label === 'own' ? 'user' : 'assumed']);
        const baseline = await runDocument(directory, `port-yard-${label}`, plain.document, days);
        checkInvariants(baseline);
        checkSteady(baseline);
        const steady = yardOf(baseline);
        assert.ok(steady.every(([, hours]) => Math.abs(hours - normal) < 0.01 * normal), `${label}: the yard holds at ${normal} hours (${steady.map(([, hours]) => hours.toFixed(2)).join(', ')})`);

        const portLanes = plain.built.lanes.filter((lane) => lane.from === 'Harbour');
        assert.ok(portLanes.length === 2 && portLanes.every((lane) => lane.fleet >= 4), `the port's lanes have trucks to cut (${portLanes.map((lane) => lane.fleet).join(', ')})`);
        const cut = await runDocument(directory, `port-yard-${label}-cut`, build(follow(fleetPlan({ lanes: portLanes, change: -0.5, ...window }).supplied)).document, days);
        checkInvariants(cut, { fleetsChange: true });
        const line = yardOf(cut);
        const [peakDay, peak] = line.reduce((best, point) => (point[1] > best[1] ? point : best));
        assert.ok(peak > normal + 12, `${label}: boxes wait longer in the yard with half the trucks (${peak.toFixed(1)} hours at the longest against ${normal})`);
        assert.ok(peakDay >= 12 && peakDay <= 18, `${label}: the longest wait near the cut's end (day ${peakDay})`);
        assert.ok(line.at(-1)[1] < normal + 0.1 * (peak - normal), `${label}: the yard clears after the trucks are back (${line.at(-1)[1].toFixed(1)} hours on day ${line.at(-1)[0]})`);
        const stock = cut.series('Harbour.stock');
        results[label] = { normal, peak, added: peak - normal, extraStock: Math.max(...stock) - stock[0] };
    }
    // The same cut piles up the same extra containers whatever the yard's normal, and adds more hours to a fuller yard:
    // the yard's normal changes how bad the same trouble reads, so it is the port's own figure to give.
    assert.ok(Math.abs(results.own.extraStock - results.assumed.extraStock) < 0.02 * results.assumed.extraStock, `the same extra containers (${results.own.extraStock.toFixed(0)} and ${results.assumed.extraStock.toFixed(0)} pallets)`);
    assert.ok(results.assumed.added > results.own.added, `more extra hours on the fuller yard (${results.assumed.added.toFixed(1)} against ${results.own.added.toFixed(1)})`);
    console.log(`✓ a port's yard: at its own 22.7 hours it holds still, and half its trucks for ten days have a box wait up to ${results.own.peak.toFixed(1)} hours; at the assumed 72 hours the same cut piles up the same ${(results.own.extraStock / 10).toFixed(0)} TEU and adds ${results.assumed.added.toFixed(1)} hours (against ${results.own.added.toFixed(1)}); goods and trucks conserved.`);
} finally {
    await rm(directory, { recursive: true, force: true });
}
