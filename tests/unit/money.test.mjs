/* Copyright © 2026 Zenin Easa Panthakkalakath */

// Money in more than one currency (packages/toolbox/lib/money.mjs): how sums are written, exchange rates (the user's and
// the European Central Bank's), results shown in another currency and figures given in another currency.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
    cleanRates, conversionWords, currenciesFor, currencyCode, ecbRates, inRupees, missingRateText, moneyInputs, moneyView, moneyWords, rateBetween, rateSource, rateWords,
    setMoneyCurrency, withEcbRates
} from '../../packages/toolbox/lib/money.mjs';
import { setField, createPin } from '../../packages/toolbox/lib/network.mjs';
import { defaultCatalogue, setVehicleField } from '../../packages/toolbox/lib/vehicles.mjs';
import { defaultCategoryCatalogue, setCategoryField } from '../../packages/toolbox/lib/categories.mjs';
import { runningCostWords, storesParts } from '../../packages/toolbox/lib/summary.mjs';

// The ECB's daily file of 11 December 2026, as it answered.
const ecb = ecbRates(readFileSync(new URL('../fixtures/ecb-daily.xml', import.meta.url), 'utf8'));
const yours = (from, to, rate, date = '2026-12-01') => ({ from, to, rate, date, source: 'yours' });

test('a currency is known by its code, its symbol or its name; anything else cannot be converted', () => {
    for (const [said, code] of [['INR', 'INR'], ['inr', 'INR'], ['₹', 'INR'], ['Rs.', 'INR'], ['rupees', 'INR'], ['$', 'USD'], ['US$', 'USD'], ['€', 'EUR'], ['euros', 'EUR'], ['£', 'GBP'], ['chf', 'CHF']]) assert.equal(currencyCode(said), code, said);
    for (const said of ['', null, 'cost units', 'EURO2']) assert.equal(currencyCode(said), null, said);
    assert.equal(inRupees('₹'), true);
});

test('a large sum is said in the words of its money: lakh and crore for rupees, millions and billions for the rest', () => {
    assert.equal(moneyWords(8807670390, 'INR'), '881 crore');
    assert.equal(moneyWords(95295182, 'USD'), '95.3 million');
    assert.equal(moneyWords(1234567890, 'EUR'), '1.2 billion');
    assert.equal(moneyWords(950000, 'USD'), '950,000');
    // Money in no currency the toolbox knows, in full, as before.
    assert.equal(moneyWords(95295182, 'cost units'), '95,295,182');
    assert.equal(moneyWords(95295182, ''), '95,295,182');
});

test('the ECB\'s reference rates are read from its daily file: one euro in each currency, on its day', () => {
    assert.equal(ecb.length, 29);
    assert.deepEqual(ecb.find((rate) => rate.to === 'INR'), { from: 'EUR', to: 'INR', rate: 100.004, date: '2026-12-11', source: 'ECB' });
    assert.throws(() => ecbRates('<html>Service unavailable</html>'), /no reference rates/);
    // Fetched again, the ECB's replace its older ones; the user's stay.
    const merged = withEcbRates([yours('USD', 'INR', 90), { ...ecb[0], rate: 1 }], ecb);
    assert.equal(merged.length, 30);
    assert.equal(merged.filter((rate) => rate.source === 'yours').length, 1);
    // A saved list made fit to use: a rate without two codes or a positive figure is dropped.
    assert.deepEqual(cleanRates([yours('usd', '₹', '90'), { from: 'USD', to: 'INR', rate: 0 }, { from: 'USD', to: 'USD', rate: 1 }, null]), [yours('USD', 'INR', 90)]);
});

test('a rate joins two currencies directly, either way, or through others; the user\'s before the ECB\'s', () => {
    assert.equal(rateBetween('USD', 'INR', [yours('USD', 'INR', 90)]).rate, 90);
    assert.equal(rateBetween('INR', 'USD', [yours('USD', 'INR', 90)]).rate, 1 / 90);
    // The ECB's are all from the euro: dollars to rupees go through it.
    const through = rateBetween('USD', 'INR', ecb);
    assert.ok(Math.abs(through.rate - 100.004 / 1.082) < 1e-9);
    assert.deepEqual(through.via.map((rate) => rate.to), ['USD', 'INR']);
    assert.equal(rateBetween('USD', 'INR', [...ecb, yours('USD', 'INR', 90)]).rate, 90);
    assert.equal(rateBetween('USD', 'INR', []), null);
    assert.equal(rateBetween('USD', 'cost units', ecb), null);
    // A rate still being typed joins nothing.
    assert.equal(rateBetween('USD', 'INR', [{ from: 'USD', to: 'INR', rate: null, source: 'yours' }]), null);
    assert.equal(rateWords(1.082 / 100.004, 'INR', 'USD'), '92.43 INR a USD');
    assert.equal(rateWords(1.082, 'EUR', 'USD'), '1.082 USD a EUR');
    assert.equal(rateSource(through.via, 'USD'), 'the ECB\'s reference rates of 11 Dec 2026, through EUR');
    assert.equal(rateSource([yours('USD', 'INR', 90)], 'USD'), 'your rate of 1 Dec 2026');
    // The currencies a figure may be given in, or the results shown in: the network's and each a chain reaches.
    assert.deepEqual(currenciesFor('INR', [yours('USD', 'INR', 90)]), ['INR', 'USD']);
    assert.equal(currenciesFor('INR', ecb).length, 30);
    assert.deepEqual(currenciesFor('cost units', ecb), []);
});

test('results shown in another currency: each sum converted, said in its words, and in the network\'s money on hover', () => {
    const shown = moneyView({ currency: 'INR', showIn: 'USD', rates: ecb });
    assert.equal(shown.converted, true);
    assert.equal(shown.label, 'USD');
    assert.equal(shown.words(8807670390), '95.3 million');
    assert.equal(shown.figure(8807670390), '95,295,182');
    assert.equal(shown.html(8807670390), '<span class="exact" title="95,295,182 USD; 8,80,76,70,390 INR at 92.43 INR a USD">95.3 million</span>');
    // Converted, every sum is marked, a small one too.
    assert.match(shown.html(972), /^<span class="exact" title="11 USD; 972 INR at 92.43 INR a USD">11<\/span>$/);
    assert.equal(shown.note, 'Money is shown in USD, converted from INR at 92.43 INR a USD (the ECB\'s reference rates of 11 Dec 2026, through EUR): hover over a sum for it in INR.');
    // The rate 10% either way: what the sum comes to with the rupee weaker and stronger.
    const range = shown.range(8807670390);
    assert.deepEqual(range.rates, ['83.18 INR a USD', '101.7 INR a USD']);
    assert.deepEqual([moneyWords(range.low, 'USD'), moneyWords(range.high, 'USD')], ['86.6 million', '106 million']);
    // In the network's own money: a sum shortened to lakh or crore is marked, one in full is not, and nothing is converted.
    const own = moneyView({ currency: 'INR', rates: ecb });
    assert.equal(own.converted, false);
    assert.equal(own.html(8807670390), '<span class="exact" title="8,80,76,70,390 INR">881 crore</span>');
    assert.equal(own.html(972), '972');
    assert.equal(own.range(8807670390), null);
    // Asked for a currency it cannot reach, it says why and shows the network's.
    assert.match(moneyView({ currency: 'INR', showIn: 'USD', rates: [] }).problem, /^No rate joins INR and USD/);
    assert.match(moneyView({ currency: 'cost units', showIn: 'USD', rates: ecb }).problem, /cannot be converted/);
    assert.equal(moneyView({ currency: 'INR', showIn: 'USD', rates: [] }).label, 'INR');
});

test('a headline says its sums through the window, so each can be marked or said in another currency', () => {
    const totals = { transport: { scenario: 1441759657, baseline: 1442289988 }, fleet: { scenario: 462304228, baseline: 508800000 }, holding: { scenario: 1507598413, baseline: 2003352000 }, yard: { scenario: 18630293313, baseline: 9279843233 } };
    const said = [];
    assert.match(runningCostWords(totals, { currency: 'USD', say: (sum) => { said.push(sum); return '<sum>'; } }), /^running costs up <sum> \(67%\)/);
    assert.equal(said.length, 1);
    const parts = storesParts({ stores: [], totals: { lost: { scenario: 10, baseline: 0 }, lostValue: { scenario: 240123, baseline: 0 } }, unit: 'pallets', currency: 'USD', say: () => '<sum>' });
    assert.ok(parts.some((part) => /worth <sum> USD/.test(part)), JSON.stringify(parts));
});

test('a figure given in another currency is converted into the network\'s when built, and each conversion is kept', () => {
    const given = moneyInputs({
        pins: [{ name: 'JNPA', fields: { yardCost: { value: 100, basis: 'user', currency: 'USD' }, holdingCost: { value: 5, basis: 'user' } } }],
        vehicles: [{ name: 'Container trailer', fields: { costPerKm: { value: 17.5, basis: 'user', currency: 'INR' } } }]
    }, 'INR', ecb);
    assert.ok(Math.abs(given.pins[0].fields.yardCost.value - 9242.513863) < 1e-5);
    assert.equal(given.pins[0].fields.yardCost.currency, undefined);
    assert.deepEqual(given.pins[0].fields.holdingCost, { value: 5, basis: 'user' });
    // A figure in the network's own currency is as it was.
    assert.deepEqual(given.vehicles[0].fields.costPerKm, { value: 17.5, basis: 'user' });
    assert.equal(given.conversions.length, 1);
    assert.equal(conversionWords(given.conversions[0], 'a TEU a day'), '100 USD a TEU a day at 92.43 INR a USD (the ECB\'s reference rates of 11 Dec 2026, through EUR)');
    // No rate: nothing converted, and why.
    const none = moneyInputs({ pins: [{ name: 'JNPA', fields: { yardCost: { value: 100, basis: 'user', currency: 'USD' } } }] }, 'INR', []);
    assert.deepEqual(none.missing, [{ kind: 'site', owner: 'JNPA', key: 'yardCost', currency: 'USD' }]);
    assert.equal(missingRateText(none.missing[0], 'INR', 'Yard cost'), 'JNPA\'s yard cost is in USD, and no rate joins USD and INR: add one under Money, or fetch the ECB\'s.');
    assert.match(missingRateText(none.missing[0], 'cost units', 'Yard cost'), /network's money is in "cost units"/);
});

test('a money field of the user\'s may be given in another currency, and keeps it when its figure changes', () => {
    assert.deepEqual(setMoneyCurrency({ value: 100, basis: 'user' }, 'usd'), { value: 100, basis: 'user', currency: 'USD' });
    assert.deepEqual(setMoneyCurrency({ value: 100, basis: 'user', currency: 'USD' }, ''), { value: 100, basis: 'user' });
    // An assumed placeholder is in no currency: it is not given one.
    assert.deepEqual(setMoneyCurrency({ value: 0.5, basis: 'assumed' }, 'USD'), { value: 0.5, basis: 'assumed' });
    const port = createPin('port', { lat: 18.95, lon: 72.95 }, []);
    setField(port, 'yardCost', '100');
    port.fields.yardCost = setMoneyCurrency(port.fields.yardCost, 'USD');
    setField(port, 'yardCost', '120');
    assert.deepEqual(port.fields.yardCost, { value: 120, basis: 'user', currency: 'USD' });
    setField(port, 'yardCost', '');
    assert.equal(port.fields.yardCost.currency, undefined);
    const [truck] = defaultCatalogue();
    setVehicleField(truck, 'costPerKm', '0.2');
    truck.fields.costPerKm = setMoneyCurrency(truck.fields.costPerKm, 'USD');
    setVehicleField(truck, 'costPerKm', '0.25');
    assert.deepEqual(truck.fields.costPerKm, { value: 0.25, basis: 'user', currency: 'USD' });
    const [ambient] = defaultCategoryCatalogue();
    setCategoryField(ambient, 'saleValue', '300');
    ambient.fields.saleValue = setMoneyCurrency(ambient.fields.saleValue, 'EUR');
    setCategoryField(ambient, 'saleValue', '320');
    assert.deepEqual(ambient.fields.saleValue, { value: 320, basis: 'user', currency: 'EUR' });
});
