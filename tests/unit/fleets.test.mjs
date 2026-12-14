/* Copyright © 2026 Zenin Easa Panthakkalakath */

// The fleets a build gave its links, kept with each run: two runs on builds whose fleets differ are told apart, and the
// network can be given the other run's fleets, link by link, so the same shortage is of the same fleet in both.

import assert from 'node:assert/strict';
import test from 'node:test';
import { fleetDifference, fleetsOfBuild, fleetsToGive } from '../../packages/toolbox/lib/fleets.mjs';

// A port's two lanes to freight stations on container trailers, one in two categories (its vehicles shared between
// them), a rail lane, a standby lane and a lane of the earlier trucks.
const lanes = [
    { fromSite: 'Port', site: 'CFS A', vehicles: [{ type: 'heavyTruck', fleet: 47 }] },
    { fromSite: 'Port', site: 'CFS B', vehicles: [{ type: 'heavyTruck', fleet: 150.4 }] },
    { fromSite: 'Port', site: 'CFS B', vehicles: [{ type: 'heavyTruck', fleet: 77.6 }] },
    { fromSite: 'Port', site: 'Gateway', vehicles: [{ type: 'freightTrain', fleet: 29 }] },
    { fromSite: 'Port', site: 'CFS C', standby: true, vehicles: [{ type: 'heavyTruck', fleet: 0 }] },
    { from: 'Old port', to: 'Zone', fleet: 12, fleet2: 3 }
];

test('a build\'s fleets are kept by link and type, a link\'s categories added up again', () => {
    assert.deepEqual(fleetsOfBuild(lanes), {
        'Port → CFS A': { heavyTruck: 47 }, 'Port → CFS B': { heavyTruck: 228 }, 'Port → Gateway': { freightTrain: 29 }, 'Old port → Zone': { trucks: 12, trucks2: 3 }
    });
    assert.deepEqual(fleetsOfBuild(undefined), {});
});

test('two runs\' fleets are told apart by type, on the links both have, with each type\'s vehicles in all in each', () => {
    const then = fleetsOfBuild(lanes);
    // A build with more by rail: fewer trailers on one road link, more trains, and a link the other lacks.
    const now = { 'Port → CFS A': { heavyTruck: 40 }, 'Port → CFS B': { heavyTruck: 228 }, 'Port → Gateway': { freightTrain: 48 }, 'Port → Depot': { heavyTruck: 9 } };
    const difference = fleetDifference(now, then);
    assert.deepEqual(difference.types, [
        { type: 'heavyTruck', links: ['Port → CFS A'], now: 268, then: 275 },
        { type: 'freightTrain', links: ['Port → Gateway'], now: 48, then: 29 }
    ]);
    assert.deepEqual(difference.links, ['Port → CFS A', 'Port → Gateway']);
    assert.deepEqual(fleetDifference(then, then).types, [], 'the same build: nothing to say');
    // A fleet shared among categories comes back a hair off: not a difference.
    assert.deepEqual(fleetDifference({ 'Port → CFS A': { heavyTruck: 47.04 } }, { 'Port → CFS A': { heavyTruck: 47 } }).types, []);
    assert.equal(fleetDifference(now, undefined), null, 'a run kept before fleets were kept');
});

test('the network is given another run\'s fleet of one type in whole vehicles, its other types as they are', () => {
    const then = fleetsOfBuild(lanes);
    const names = { p: 'Port', a: 'CFS A', b: 'CFS B', g: 'Gateway', n: 'New CFS' };
    const links = [{ id: 'pa', from: 'p', to: 'a' }, { id: 'pb', from: 'p', to: 'b' }, { id: 'pg', from: 'p', to: 'g' }, { id: 'pn', from: 'p', to: 'n' }];
    // As the window has them now: the trailers sized by the build, one link on two types, the train link on 48 trains.
    const current = (link) => ({ pa: [{ type: 'heavyTruck', fleet: null }], pb: [{ type: 'heavyTruck', fleet: null }, { type: 'mediumTruck', fleet: 4 }], pg: [{ type: 'freightTrain', fleet: 48 }], pn: [{ type: 'heavyTruck', fleet: null }] })[link.id];
    const given = fleetsToGive(then, links, (id) => names[id], 'heavyTruck', current);
    assert.deepEqual(given.map(({ link, vehicles }) => [link.id, vehicles]), [
        ['pa', [{ type: 'heavyTruck', fleet: 47 }]],
        ['pb', [{ type: 'heavyTruck', fleet: 228 }, { type: 'mediumTruck', fleet: 4 }]]
    ], 'the trains are left as they are, and the new link has no fleet in that run');
    assert.deepEqual(fleetsToGive(undefined, links, (id) => names[id], 'heavyTruck', current), []);
});
