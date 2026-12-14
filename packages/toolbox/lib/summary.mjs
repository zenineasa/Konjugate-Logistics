/* Copyright © 2026 Zenin Easa Panthakkalakath */

// What a scenario's run comes to, in words: whether it differs from its baseline at all, how long a store ran short,
// and the sentence on the stores that heads a result.

import { listed, lostSalesOf } from './categories.mjs';

const day = 86400;
const number = (value, digits = 0) => Number(value).toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
// Rupees as they are written in India: digits grouped in lakh and crore (8,80,76,70,390), and a large sum in a sentence
// in lakh or crore (880.8 crore). Any other money, or none, as it was.
export const inRupees = (currency = '') => /^(inr|₹|rs\.?|rupees?)$/i.test(String(currency).trim());
export const moneyFigure = (value, currency = '') => (inRupees(currency) ? Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 }) : number(value));
export function moneyWords(value, currency = '') {
    if (!inRupees(currency)) return number(value);
    const scaled = (amount, unit) => `${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: Math.abs(amount) < 100 ? 1 : 0 })} ${unit}`;
    return Math.abs(value) >= 1e7 ? scaled(value / 1e7, 'crore') : Math.abs(value) >= 1e5 ? scaled(value / 1e5, 'lakh') : moneyFigure(value, currency);
}
// A sum of money as it is written: with what the user says money is in, when they have said ("35,781 INR").
export const money = (value, currency = '') => `${moneyWords(value, currency)}${currency ? ` ${currency}` : ''}`;
// Each sum that escaped HTML says in lakh or crore, for the amounts given, marked so hovering over it shows it to the
// rupee ("2.4 lakh" with "2,40,123 INR" in its title). An amount said in full, or money not in rupees, is left as it is;
// a sum already marked is not marked again.
export function exactSums(html, amounts, currency = '') {
    if (!inRupees(currency)) return html;
    const attribute = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    let marked = html;
    for (const amount of amounts) {
        const value = Math.abs(Number(amount) || 0);
        const words = moneyWords(value, currency);
        if (!/ (lakh|crore)$/.test(words)) continue;
        const pattern = new RegExp(`(^|[^\\d,.>])${words.replace(/[.]/g, '\\.')}(?![\\d])`);
        marked = marked.replace(pattern, `$1<span class="exact" title="${attribute(`${moneyFigure(value, currency)} ${currency}`)}">${words}</span>`);
    }
    return marked;
}
// What money is in, for a sentence: the user's word, or that none was given.
export const moneyIn = (currency = '') => (currency ? currency : 'no currency (the figures you gave, and the placeholders you did not replace, as they are)');
// What the user typed as their currency, made fit to show: trimmed, at most 12 characters.
export const cleanCurrency = (text) => String(text ?? '').trim().slice(0, 12);
// Days out or short under this are the baseline's own noise.
export const outNoise = 0.04;

// Whether two runs' series ({ [node]: { [signal]: [[seconds, value], ...] } }) are the same to the last digit. A
// scenario that changes anything that moves differs from its baseline somewhere; one that is the same in every figure
// either touched nothing that moves or was never applied, and is not to be read as "nothing was lost".
export function sameSeries(first, second) {
    const nodes = new Set([...Object.keys(first ?? {}), ...Object.keys(second ?? {})]);
    if (!nodes.size) return false;
    for (const node of nodes) {
        const signals = new Set([...Object.keys(first?.[node] ?? {}), ...Object.keys(second?.[node] ?? {})]);
        for (const signal of signals) {
            const [a, b] = [first?.[node]?.[signal] ?? [], second?.[node]?.[signal] ?? []];
            if (a.length !== b.length) return false;
            for (let index = 0; index < a.length; index += 1) if (a[index][0] !== b[index][0] || a[index][1] !== b[index][1]) return false;
        }
    }
    return true;
}

// How many days, from `start` (seconds), a store sold less than was asked of it for want of stock: the days on which
// its sales lost grew by more than `share` of its demand. `lost` is its running total of sales lost, `demand` what is
// asked of it a day. A store runs short before it runs out, and loses sales all the while.
export function shortDays(lost, demand, start = 0, share = 0.02) {
    const points = (lost ?? []).filter((point) => point[0] >= start - 1);
    let days = 0;
    for (let index = 1; index < points.length; index += 1) {
        const span = (points[index][0] - points[index - 1][0]) / day;
        if (span > 0 && (points[index][1] - points[index - 1][1]) / span > share * demand) days += span;
    }
    return days;
}

// The sentence's parts on the stores: which ran out and for how long or, when none did, which ran short, and the sales
// lost with what they were worth. `stores` are a result's (emptyDays, shortDays and categories, each a baseline and a
// scenario), `totals` its lost and lostValue, `byCategory` its categories, `unit` the goods' ("pallets").
// `currency` is what the user says money is in ('' for none said); `assumedValue` whether any sale lost was priced at
// a value of a pallet nobody gave: the sentence then says so, where it once gave the sum as if it were known.
export function storesParts({ stores, totals, byCategory, unit, currency = '', assumedValue = false }) {
    const parts = [];
    const beyond = (pair) => (pair ? pair.scenario - pair.baseline : 0);
    // Of what, when it sells several categories: those it ran out of.
    const ofWhat = (item) => listed((item.categories ?? []).filter((each) => beyond(each.emptyDays) > outNoise).map((each) => each.name));
    const out = stores.map((item) => ({ name: item.name, days: beyond(item.emptyDays), of: ofWhat(item) })).filter((item) => item.days > outNoise).sort((a, b) => b.days - a.days);
    const short = stores.map((item) => ({ name: item.name, days: beyond(item.shortDays) })).filter((item) => item.days > outNoise).sort((a, b) => b.days - a.days);
    const lost = beyond(totals.lost);
    const value = beyond(totals.lostValue);
    // Of what, when the sales lost were of some categories and not of all.
    const lostOf = lostSalesOf(byCategory);
    const amount = (of) => `${number(lost, lost < 10 ? 1 : 0)} ${unit} of ${of ? `${of} ` : ''}sales`;
    const worth = value > 0.5 ? `, worth ${money(value, currency)}${assumedValue ? ' at an assumed value of a pallet' : ''}` : '';
    // A store empty for a few hours may have been short for weeks, and its sales were lost all that while: the days
    // short are said beside the days out wherever they are longer by more than half a day, or the days out alone would
    // not account for what was lost.
    const shortOf = (name) => short.find((item) => item.name === name)?.days ?? 0;
    const longer = (days, than) => days - than > 0.5;
    if (out.length === 1) {
        const its = shortOf(out[0].name);
        parts.push(`${out[0].name} ran out${out[0].of ? ` of ${out[0].of}` : ''} for ${number(out[0].days, 1)} days${longer(its, out[0].days) ? ` and was short for ${number(its, 1)}` : ''}`);
    } else if (out.length) {
        const worst = short[0];
        const alsoShort = worst && longer(worst.days, out[0].days)
            ? `; ${short.length === 1 ? `${worst.name} was short for ${number(worst.days, 1)} days` : `${short.length} were short, ${worst.name} longest at ${number(worst.days, 1)} days`}` : '';
        parts.push(`${out.length} stores ran out, ${out[0].name} longest at ${number(out[0].days, 1)} days${out[0].of ? ` (of ${out[0].of})` : ''}${alsoShort}`);
    }
    else if (lost > 0.05 && short.length) {
        // None was empty, and yet sales were lost: the stores that ran short, which a manager would otherwise read as a contradiction.
        const of = lostOf ? ` of ${lostOf}` : '';
        parts.push(`No store ran out, but ${short.length === 1 ? `${short[0].name} ran short${of} for ${number(short[0].days, 1)} days` : `${short.length} stores ran short${of}, ${short[0].name} longest at ${number(short[0].days, 1)} days`}`);
        parts.push(`losing ${amount('')}${worth}`);
        return parts;
    } else parts.push('No store ran out');
    if (lost > 0.05) parts.push(out.length ? `losing ${amount(lostOf)}${worth}` : `but ${amount(lostOf)} were lost${worth}`);
    else if (totals.lost) parts.push(out.length ? 'but shoppers waited and no sales were lost' : 'and no sales were lost');
    return parts;
}

// What heads a result whose run is its baseline's to the last digit.
export const unchangedText = 'This run is the baseline\'s in every figure, to the last digit: the scenario changed nothing that moves, or its changes were never applied (Konjugate up to 1.1.10 ignores a scenario\'s changes on some models; update it). Do not read this as "nothing was lost".';

// Whether a figure of one run differs from another's by more than noise: by more than `noise`, and by more than
// `relative` of the other's (half a percent, for amounts). A share is compared by `noise` alone: 0.4 points of demand
// met is a difference, though it is under half a percent of 99%.
// The running costs in a scenario's headline, against the baseline: the total as it changed, and each part of it
// (transport, the fleet, holding stock) that moved by a twentieth or more, so the headline does not call costs the same
// above a line that went up by a third (trains loaded short: transport up 34%, the whole up 0.4%, 15 October 2026).
// `totals` holds { transport, fleet, holding } as { scenario, baseline }, and `yard` where a port's yard is priced;
// `lostSales`: sales were lost, so a fall in cost is said to be from carrying less; `unpricedWait`: boxes waited longer
// in a port's yard that has no yard cost, so a fall in cost is not a saving, and is said so.
export const costParts = [['transport', 'transport'], ['fleet', 'the fleet'], ['holding', 'holding stock'], ['yard', 'the yard']];
export function runningCostWords(totals, { lostSales = false, unpricedWait = false, currency = '' } = {}) {
    const sum = (side) => costParts.reduce((total, [key]) => total + (totals[key]?.[side] ?? 0), 0);
    const [scenario, baseline] = [sum('scenario'), sum('baseline')];
    const change = scenario - baseline;
    const share = Math.abs(change) / Math.max(1e-9, baseline);
    const percent = (value) => `${Number((value * 100).toFixed(value < 0.1 ? 1 : 0)).toLocaleString('en')}%`;
    const moved = costParts.map(([key, words]) => [words, totals[key]])
        .filter(([, value]) => value?.baseline > 0 && Math.abs(value.scenario - value.baseline) / value.baseline >= 0.05)
        .map(([words, value]) => `${words} ${value.scenario > value.baseline ? 'up' : 'down'} ${percent(Math.abs(value.scenario - value.baseline) / value.baseline)}`);
    const whole = share < 0.0005 ? 'running costs as in the baseline'
        : `running costs ${change > 0 ? 'up' : 'down'} ${moneyWords(Math.abs(change), currency)} (${percent(share)}) against the baseline${change < 0 && lostSales ? ', as less was carried' : ''}`;
    const said = moved.length ? `${whole}, ${listed(moved)}` : whole;
    return change < 0 && unpricedWait ? `${said}, while the boxes waiting longer in the yard cost nothing: give the port a yard cost to count them` : said;
}

export const differs = (now, then, noise, relative = 0.005) => Math.abs(now - then) > Math.max(noise, relative * Math.abs(then));

// How long a box waits in a port's yard, a day at a time from `from` (seconds) to the end of the run, in hours, as a port
// measures its dwell: the yard's mean stock over a day divided by what left it that day (what the berths handled into
// it, less what it gained), by Little's law. `states` are a port's series ({ stock, handled }, each [[seconds, value]]).
// [[seconds at the day's end, hours]], or null for a port whose run has no yard to read.
export function yardLine(states, from = 0) {
    const stock = states?.stock;
    const handled = states?.handled;
    if (!stock?.length || !handled?.length) return null;
    const day = 86400;
    const at = (series, time) => series.reduce((best, point) => (Math.abs(point[0] - time) < Math.abs(best[0] - time) ? point : best))[1];
    const line = [];
    for (let time = Math.max(from, stock[0][0]); time + day <= stock.at(-1)[0] + 1; time += day) {
        const held = stock.filter((point) => point[0] >= time && point[0] <= time + day);
        const left = (at(handled, time + day) - at(handled, time)) - (at(stock, time + day) - at(stock, time));
        if (held.length && left > 1e-9) line.push([time + day, 24 * held.reduce((sum, point) => sum + point[1], 0) / held.length / left]);
    }
    return line.length ? line : null;
}
