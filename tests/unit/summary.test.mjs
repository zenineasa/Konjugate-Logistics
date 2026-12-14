/* Copyright © 2026 Zenin Easa Panthakkalakath */

// A run's summary in words: a run that is its baseline's is told apart from one that lost nothing, a store that ran
// short is counted though it never ran out, and the sentence on the stores says which.

import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanCurrency, differs, money, moneyIn, runningCostWords, sameSeries, shortDays, storesParts, unchangedText, yardLine, moneyFigure, moneyWords, inRupees, exactSums } from '../../packages/toolbox/lib/summary.mjs';

const day = 86400;

test('a run that is its baseline\'s to the last digit is told apart from one that differs anywhere', () => {
    const run = (made) => ({ Dairy: { made: [[0, 0], [day, made]] }, Shop: { stock: [[0, 5], [day, 5]] } });
    assert.equal(sameSeries(run(20), run(20)), true);
    assert.equal(sameSeries(run(20), run(20.000001)), false, 'the smallest difference is a difference');
    assert.equal(sameSeries(run(20), { ...run(20), Depot: { stock: [[0, 1]] } }), false);
    assert.equal(sameSeries(run(20), { Dairy: { made: [[0, 0]] }, Shop: run(20).Shop }), false);
    // Nothing to compare is not "the same".
    assert.equal(sameSeries({}, {}), false);
    assert.match(unchangedText, /Do not read this as "nothing was lost"/);
});

test('a store is short on the days its lost sales grow by more than a fiftieth of what is asked of it', () => {
    // 10 pallets a day asked; from day 2 to day 5 it loses 3 a day, then nothing; before the start does not count.
    const lost = [0, 0, 0, 3, 6, 9, 9, 9].map((value, index) => [index * day, value]);
    assert.equal(shortDays(lost, 10), 3);
    assert.equal(shortDays(lost, 10, 4 * day), 1);
    // A trickle under the share is the baseline's own, not a shortage.
    assert.equal(shortDays([[0, 0], [day, 0.1], [2 * day, 0.2]], 10), 0);
    assert.equal(shortDays(undefined, 10), 0);
});

test('the sentence on the stores: which ran out, which ran short when none did, and what was lost of what', () => {
    const pair = (scenario, baseline = 0) => ({ baseline, scenario });
    const store = (name, out, short) => ({ name, emptyDays: pair(out), shortDays: pair(short) });
    const byCategory = (...lost) => ['Ambient', 'Chilled', 'Frozen'].map((name, index) => ({ name, lost: pair(lost[index]) }));
    const say = (stores, lost, categories) => storesParts({ stores, totals: { lost: pair(lost), lostValue: pair(lost * 1000) }, byCategory: categories, unit: 'pallets' }).join(', ');
    // None empty and sales lost: the stores that ran short are named, so the two do not contradict each other.
    assert.equal(say([store('A', 0, 6.5), store('B', 0, 4), store('C', 0, 0)], 36, byCategory(0, 36, 0)),
        'No store ran out, but 2 stores ran short of Chilled, A longest at 6.5 days, losing 36 pallets of sales, worth 36,000');
    assert.equal(say([store('A', 0, 6.5), store('C', 0, 0)], 4, byCategory(0, 4, 0)), 'No store ran out, but A ran short of Chilled for 6.5 days, losing 4.0 pallets of sales, worth 4,000');
    // One that ran out is said as before, and nothing lost as before.
    assert.equal(say([{ ...store('A', 5, 5), categories: byCategory(1, 1, 1).map((each) => ({ ...each, emptyDays: pair(5) })) }], 30, byCategory(10, 10, 10)),
        'A ran out of Ambient, Chilled and Frozen for 5.0 days, losing 30 pallets of sales, worth 30,000');
    assert.equal(say([store('A', 0, 0)], 0, byCategory(0, 0, 0)), 'No store ran out, and no sales were lost');
    // Sales lost with no store short by the measure (spread thin over many): said as lost, of what.
    assert.equal(say([store('A', 0, 0)], 2, byCategory(0, 2, 0)), 'No store ran out, but 2.0 pallets of Chilled sales were lost, worth 2,000');
});

test('two runs\' figures differ beyond noise: an amount by half a percent, a share by what shows at a decimal of a point', () => {
    // 99.3% of demand met against 98.9%: 0.4 points, under half a percent of either, and a difference all the same.
    assert.equal(differs(0.989, 0.993, 0.0005, 0), true);
    assert.equal(differs(0.9930, 0.9933, 0.0005, 0), false);
    // Amounts: 1,000,000 against 1,004,000 is the same run to a manager; against 1,010,000 it is not.
    assert.equal(differs(1004000, 1000000, 0.5), false);
    assert.equal(differs(1010000, 1000000, 0.5), true);
    assert.equal(differs(0.3, 0, 0.5), false);
});

test('money is written with what the user says it is in, and a sum priced at an assumed value of a pallet says so', () => {
    assert.deepEqual([money(35781.4), money(35781.4, 'INR'), money(0, '₹')], ['35,781', '35,781 INR', '0 ₹']);
    assert.deepEqual([cleanCurrency('  INR '), cleanCurrency(undefined), cleanCurrency('a currency with a long name')], ['INR', '', 'a currency w']);
    assert.equal(moneyIn('INR'), 'INR');
    assert.match(moneyIn(''), /^no currency/);
    const pair = (scenario, baseline = 0) => ({ baseline, scenario });
    const result = { stores: [{ name: 'A', emptyDays: pair(5), shortDays: pair(5) }], totals: { lost: pair(30), lostValue: pair(30000) }, byCategory: null, unit: 'pallets' };
    assert.equal(storesParts(result).join(', '), 'A ran out for 5.0 days, losing 30 pallets of sales, worth 30,000');
    assert.equal(storesParts({ ...result, currency: 'INR', assumedValue: true }).join(', '), 'A ran out for 5.0 days, losing 30 pallets of sales, worth 30,000 INR at an assumed value of a pallet');
});

test('a store empty for hours and short for weeks is said to be both, so the days out do not stand alone against what was lost', () => {
    const pair = (scenario, baseline = 0) => ({ baseline, scenario });
    const store = (name, out, short) => ({ name, emptyDays: pair(out), shortDays: pair(short) });
    const say = (stores, lost) => storesParts({ stores, totals: { lost: pair(lost), lostValue: pair(0) }, byCategory: null, unit: 'pallets' }).join(', ');
    // Out for a third of a day, short on 22.5 of 28: 57 pallets are not lost in 0.3 days.
    assert.equal(say([store('Koramangala store', 0.3, 22.5)], 57), 'Koramangala store ran out for 0.3 days and was short for 22.5, losing 57 pallets of sales');
    // Short no longer than it was out, to half a day: the days out say it.
    assert.equal(say([store('A', 5, 5.4)], 30), 'A ran out for 5.0 days, losing 30 pallets of sales');
    // Several stores: the longest out, and the longest short where that is longer.
    assert.equal(say([store('A', 0.3, 2), store('B', 0.2, 22.5), store('C', 0, 9)], 80), '2 stores ran out, A longest at 0.3 days; 3 were short, B longest at 22.5 days, losing 80 pallets of sales');
    assert.equal(say([store('A', 6, 6), store('B', 4, 4.2)], 80), '2 stores ran out, A longest at 6.0 days, losing 80 pallets of sales');
});

test('the headline\'s running costs say the parts that moved, not "as in the baseline" above transport up a third', () => {
    // Trains loaded short at Lugano (15 October 2026): transport 3,103 to 4,149, the whole up 0.4%.
    const lugano = { transport: { baseline: 3103, scenario: 4149 }, fleet: { baseline: 240000, scenario: 240000 }, holding: { baseline: 20000, scenario: 20000 } };
    assert.equal(runningCostWords(lugano), 'running costs up 1,046 (0.4%) against the baseline, transport up 34%');
    // Nothing moved: as in the baseline.
    const same = { transport: { baseline: 100, scenario: 100 }, fleet: { baseline: 50, scenario: 50 } };
    assert.equal(runningCostWords(same), 'running costs as in the baseline');
    // Down, sales lost: from carrying less; two parts moved.
    const less = { transport: { baseline: 1000, scenario: 700 }, fleet: { baseline: 1000, scenario: 1000 }, holding: { baseline: 200, scenario: 100 } };
    assert.equal(runningCostWords(less, { lostSales: true }), 'running costs down 400 (18%) against the baseline, as less was carried, transport down 30% and holding stock down 50%');
});

test('the time a box waits in a port\'s yard is read a day at a time, as a port measures its dwell', () => {
    // Hourly samples over four days: the berths hand 240 a day into the yard.
    const hours = Array.from({ length: 4 * 24 + 1 }, (_, index) => index * 3600);
    const handled = hours.map((time) => [time, 240 * time / day]);
    // A steady yard of 240: a day's worth, so a box waits 24 hours.
    const steady = yardLine({ stock: hours.map((time) => [time, 240]), handled });
    assert.equal(steady.length, 4);
    assert.ok(steady.every(([, value]) => Math.abs(value - 24) < 1e-9));
    // A yard that holds a day's worth for two days, then gains 120 a day: half of what arrives stays, so what leaves
    // halves and a box waits more than twice as long, and longer each day.
    const stock = hours.map((time) => [time, time <= 2 * day ? 240 : 240 + 120 * (time - 2 * day) / day]);
    const filling = yardLine({ stock, handled });
    assert.ok(Math.abs(filling[1][1] - 24) < 1e-9, 'the second day as normal');
    assert.ok(filling[2][1] > 48 && filling[3][1] > filling[2][1], `the yard fills: ${filling.map(([, value]) => value.toFixed(1)).join(', ')} hours`);
    // From a later time; and a run with no yard to read (a supplier, or a session from before) gives none.
    assert.equal(yardLine({ stock: hours.map((time) => [time, 240]), handled }, 2 * day).length, 2);
    assert.equal(yardLine({ stock: [[0, 1]] }), null);
    assert.equal(yardLine(undefined), null);
});

test('a run that kept boxes waiting in a yard that costs nothing is not called cheaper without saying so; a priced yard is a part of the running cost', () => {
    // A quarter of the trailers short: fewer vehicles ran, so the fleet cost fell.
    const totals = { transport: { scenario: 40.1, baseline: 40.2 }, fleet: { scenario: 22.3, baseline: 23.9 }, holding: { scenario: 1.1, baseline: 1.5 } };
    const plain = runningCostWords(totals);
    assert.match(plain, /^running costs down /);
    assert.doesNotMatch(plain, /yard/);
    assert.match(runningCostWords(totals, { unpricedWait: true }), /, while the boxes waiting longer in the yard cost nothing: give the port a yard cost to count them$/);
    // Priced, the yard is in the sum and said when it moved: here more than makes up for the fleet.
    const priced = runningCostWords({ ...totals, yard: { scenario: 9, baseline: 2 } });
    assert.match(priced, /^running costs up .*the yard up 350%/);
    // Costs that rose are not explained away.
    assert.doesNotMatch(runningCostWords({ ...totals, fleet: { scenario: 30, baseline: 23.9 } }, { unpricedWait: true }), /cost nothing/);
});

test('rupees are written as they are in India: lakh and crore, digits grouped in twos above a thousand', () => {
    for (const currency of ['INR', 'inr', '₹', 'Rs', 'Rs.', 'rupees']) assert.equal(inRupees(currency), true, currency);
    for (const currency of ['', 'EUR', 'USD', 'CHF']) assert.equal(inRupees(currency), false, currency);
    assert.equal(moneyFigure(8807670390, 'INR'), '8,80,76,70,390');
    assert.equal(moneyFigure(8807670390, 'EUR'), '8,807,670,390');
    assert.equal(moneyWords(8807670390, 'INR'), '881 crore');
    assert.equal(moneyWords(574128838, '₹'), '57.4 crore');
    assert.equal(moneyWords(250000, 'Rs'), '2.5 lakh');
    assert.equal(moneyWords(35781, 'INR'), '35,781');
    assert.equal(moneyWords(8807670390, ''), '8,807,670,390');
    // The headline's running costs, in crore when money is in rupees.
    const totals = { transport: { scenario: 1441759657, baseline: 1442289988 }, fleet: { scenario: 462304228, baseline: 508800000 }, holding: { scenario: 1507598413, baseline: 2003352000 }, yard: { scenario: 18630293313, baseline: 9279843233 } };
    assert.match(runningCostWords(totals, { currency: 'INR' }), /^running costs up 881 crore \(67%\) against the baseline/);
    assert.match(runningCostWords(totals), /^running costs up 8,807,670,390 /);
});

test('a sum said in lakh or crore shows its exact figure on hover; one said in full, or money not in rupees, is left as it is', () => {
    assert.equal(exactSums('running costs up 881 crore (67%)', [8807670390], 'INR'), 'running costs up <span class="exact" title="8,80,76,70,390 INR">881 crore</span> (67%)');
    // Two amounts that say the same words each mark their own, in order.
    assert.equal(exactSums('2.4 lakh, then 2.4 lakh', [240123, 241000], 'INR'), '<span class="exact" title="2,40,123 INR">2.4 lakh</span>, then <span class="exact" title="2,41,000 INR">2.4 lakh</span>');
    // A sign or a negative amount is the same sum; a figure that only ends in the same digits is not it.
    assert.equal(exactSums('−73.4 crore', [-734000000], '₹'), '−<span class="exact" title="73,40,00,000 ₹">73.4 crore</span>');
    assert.equal(exactSums('173.4 crore', [734000000], 'INR'), '173.4 crore');
    assert.equal(exactSums('worth 972 INR', [972], 'INR'), 'worth 972 INR');
    assert.equal(exactSums('up 2.4 lakh', [240123], 'EUR'), 'up 2.4 lakh');
});
