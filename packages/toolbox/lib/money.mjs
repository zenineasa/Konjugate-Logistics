/* Copyright © 2026 Zenin Easa Panthakkalakath */

// Money: how a sum is written, and money in more than one currency.
//
// A network's money is in one currency, the user's word for it (Money, in the Network step). A sum is written as it is
// where that money is used: rupees in lakh and crore, the currencies an investor thinks in in millions and billions.
// Exchange rates are the user's, typed, or the European Central Bank's daily reference rates, fetched when asked; each
// says where it came from and on what day. With rates, a figure may be given in another currency (converted into the
// network's when the model is built, each conversion said where the costs are explained) and the results shown in
// another currency (converted for the eye only: the runs are kept in the network's money, so a new rate needs no new
// run). Nothing is converted without a rate the user can see.

const number = (value, digits = 0) => Number(value).toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- currencies ------------------------------------------------------------------------------------------------------
// The words and symbols people write for the currencies they are most likely to, as ISO 4217 codes; any three letters
// are taken as a code. Anything else ("cost units") is no currency the toolbox can convert.
const spelled = {
    '₹': 'INR', rs: 'INR', 'rs.': 'INR', rupee: 'INR', rupees: 'INR',
    $: 'USD', us$: 'USD', 'us dollar': 'USD', 'us dollars': 'USD', dollar: 'USD', dollars: 'USD',
    '€': 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', pound: 'GBP', pounds: 'GBP', '¥': 'JPY', yen: 'JPY', yuan: 'CNY', 'fr.': 'CHF', dirham: 'AED', dirhams: 'AED'
};
export function currencyCode(text) {
    const said = String(text ?? '').trim().toLowerCase();
    if (!said) return null;
    if (spelled[said]) return spelled[said];
    return /^[a-z]{3}$/.test(said) ? said.toUpperCase() : null;
}
// Rupees as they are written in India: digits grouped in lakh and crore (8,80,76,70,390).
export const inRupees = (currency = '') => currencyCode(currency) === 'INR';

// ---- how a sum is written --------------------------------------------------------------------------------------------
// A sum in a table: every digit, grouped as its money is written.
export const moneyFigure = (value, currency = '') => (inRupees(currency) ? Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 }) : number(value));
// A sum in a sentence: rupees above a lakh in lakh or crore (880.8 crore); a known currency above a million in millions
// or billions (118 million); one decimal under a hundred. Money in no currency the toolbox knows, in full.
export function moneyWords(value, currency = '') {
    const scaled = (amount, unit, locale) => `${Number(amount).toLocaleString(locale, { maximumFractionDigits: Math.abs(amount) < 100 ? 1 : 0 })} ${unit}`;
    if (inRupees(currency)) return Math.abs(value) >= 1e7 ? scaled(value / 1e7, 'crore', 'en-IN') : Math.abs(value) >= 1e5 ? scaled(value / 1e5, 'lakh', 'en-IN') : moneyFigure(value, currency);
    if (currencyCode(currency)) return Math.abs(value) >= 1e9 ? scaled(value / 1e9, 'billion', 'en') : Math.abs(value) >= 1e6 ? scaled(value / 1e6, 'million', 'en') : number(value);
    return number(value);
}
// A sum of money as it is written: with what the user says money is in, when they have said ("35,781 INR").
export const money = (value, currency = '') => `${moneyWords(value, currency)}${currency ? ` ${currency}` : ''}`;
// What money is in, for a sentence: the user's word, or that none was given.
export const moneyIn = (currency = '') => (currency ? currency : 'no currency (the figures you gave, and the placeholders you did not replace, as they are)');
// What the user typed as their currency, made fit to show: trimmed, at most 12 characters.
export const cleanCurrency = (text) => String(text ?? '').trim().slice(0, 12);

// ---- exchange rates --------------------------------------------------------------------------------------------------
// A rate: one `from` is `rate` `to`, on `date` (YYYY-MM-DD, or null), from `source`: 'yours' (typed) or 'ECB'.
export const ecbUrl = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const ecbHost = 'www.ecb.europa.eu';

// A session's or a project's rates made fit to use: each with two codes and a positive rate, the rest dropped.
export function cleanRates(saved) {
    if (!Array.isArray(saved)) return [];
    return saved.map((item) => ({
        from: currencyCode(item?.from), to: currencyCode(item?.to), rate: Number(item?.rate),
        date: /^\d{4}-\d{2}-\d{2}$/.test(item?.date ?? '') ? item.date : null, source: item?.source === 'ECB' ? 'ECB' : 'yours'
    })).filter((item) => item.from && item.to && item.from !== item.to && Number.isFinite(item.rate) && item.rate > 0);
}

// The European Central Bank's daily reference rates (its eurofxref-daily.xml): one euro in each currency, on one day.
export function ecbRates(xml) {
    const date = String(xml).match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1] ?? null;
    const rates = [...String(xml).matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)]
        .map(([, code, rate]) => ({ from: 'EUR', to: code, rate: Number(rate), date, source: 'ECB' }))
        .filter((item) => item.rate > 0);
    if (!date || !rates.length) throw new Error('The European Central Bank\'s answer had no reference rates in it.');
    return rates;
}
// The rates with the ECB's fetched afresh: its older ones replaced, the user's kept.
export const withEcbRates = (rates, fetched) => [...rates.filter((item) => item.source !== 'ECB'), ...fetched];

// One `from` in `to`, and the rates that make it: a direct rate either way, else a chain through other currencies (the
// ECB's rates are all from the euro, so dollars to rupees go through it). The fewest steps; at each, the user's rates
// before the ECB's. Null when no chain of rates joins them.
export function rateBetween(from, to, rates = []) {
    const [start, end] = [currencyCode(from), currencyCode(to)];
    if (!start || !end) return null;
    if (start === end) return { rate: 1, via: [] };
    // A rate being typed (no figure yet) joins nothing.
    const usable = rates.filter((item) => item && item.from && item.to && Number(item.rate) > 0);
    const ordered = [...usable.filter((item) => item.source !== 'ECB'), ...usable.filter((item) => item.source === 'ECB')];
    const seen = new Set([start]);
    let level = [{ code: start, rate: 1, via: [] }];
    while (level.length) {
        const next = [];
        for (const step of level) {
            for (const item of ordered) {
                const onward = item.from === step.code ? { code: item.to, factor: item.rate } : item.to === step.code ? { code: item.from, factor: 1 / item.rate } : null;
                if (!onward || seen.has(onward.code)) continue;
                const reached = { code: onward.code, rate: step.rate * onward.factor, via: [...step.via, item] };
                if (onward.code === end) return { rate: reached.rate, via: reached.via };
                seen.add(onward.code);
                next.push(reached);
            }
        }
        level = next;
    }
    return null;
}

// A rate in words, the way round that reads as more than one: "92.43 INR a USD", "1.082 USD a EUR".
const significant = (value) => Number(value.toPrecision(4)).toLocaleString('en', { maximumFractionDigits: 6 });
export const rateWords = (factor, from, to) => (factor >= 1 ? `${significant(factor)} ${to} a ${from}` : `${significant(1 / factor)} ${from} a ${to}`);
const dayWords = (date) => (date ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null);
// Where a chain of rates came from: "the ECB's reference rates of 11 Dec 2026, through EUR", "your rate of 1 Dec 2026".
export function rateSource(via, from) {
    if (!via.length) return '';
    const sources = [...new Set(via.map((item) => (item.source === 'ECB' ? `the ECB's reference rate${via.length > 1 ? 's' : ''}` : `your rate${via.length > 1 ? 's' : ''}`)))];
    const dates = [...new Set(via.map((item) => item.date).filter(Boolean))].map(dayWords);
    const through = [];
    let code = currencyCode(from);
    for (const item of via.slice(0, -1)) { code = item.from === code ? item.to : item.from; through.push(code); }
    return `${sources.join(' and ')}${dates.length ? ` of ${dates.join(' and ')}` : ''}${through.length ? `, through ${through.join(' and ')}` : ''}`;
}

// ---- results shown in another currency -----------------------------------------------------------------------------
// How the window writes money: in the network's currency, or converted into `showIn` at the rate that joins them, for the
// eye only. `value`, `words` and `figure` take a sum in the network's money; `html` writes it marked, where it is
// shortened (lakh, crore, million) or converted, so hovering over it shows it in full and, converted, what it was;
// `note` says once what the sums are in and at what rate; `range` what a sum comes to with the rate a share either way.
// `problem` says why a currency asked for cannot be shown.
export function moneyView({ currency = '', showIn = '', rates = [] } = {}) {
    const from = currencyCode(currency);
    const to = showIn ? currencyCode(showIn) : null;
    let shown = { label: currency, converted: false, factor: 1, problem: null };
    if (to && to !== from) {
        const found = from ? rateBetween(from, to, rates) : null;
        shown = found ? { label: to, converted: true, factor: found.rate, via: found.via, problem: null }
            : { ...shown, problem: from ? `No rate joins ${from} and ${to}: add one under Money, or fetch the ECB's.` : `Money is in ${currency ? `"${currency}"` : 'no currency'}, which cannot be converted: give it as a code such as INR, USD or EUR.` };
    }
    const value = (amount) => Number(amount) * shown.factor;
    const words = (amount) => moneyWords(value(amount), shown.label);
    const figure = (amount) => moneyFigure(value(amount), shown.label);
    const full = (amount, label = shown.label, factor = shown.factor) => `${moneyFigure(Number(amount) * factor, label)}${label ? ` ${label}` : ''}`;
    const title = (amount) => (shown.converted ? `${full(amount)}; ${full(amount, currency, 1)} at ${rateWords(shown.factor, from, to)}` : full(amount));
    const html = (amount, text = words(amount)) => (shown.converted || text !== figure(amount) ? `<span class="exact" title="${escapeHtml(title(amount))}">${escapeHtml(text)}</span>` : escapeHtml(text));
    const note = shown.converted ? `Money is shown in ${to}, converted from ${from} at ${rateWords(shown.factor, from, to)} (${rateSource(shown.via, from)}): hover over a sum for it in ${from}.` : '';
    // The same sum at the rate a share weaker and stronger: one `to` costs that much more or less `from`.
    const range = (amount, share = 0.1) => {
        if (!shown.converted) return null;
        const [weaker, stronger] = [shown.factor / (1 + share), shown.factor / (1 - share)];
        return { share, low: Number(amount) * weaker, high: Number(amount) * stronger, rates: [rateWords(stronger, from, to), rateWords(weaker, from, to)] };
    };
    return { ...shown, from, to: shown.converted ? to : from, value, words, figure, html, title, note, range };
}

// ---- figures given in another currency -----------------------------------------------------------------------------
// The network's inputs with each figure given in another currency (its `currency`) converted into the network's: what
// the model is built from. `conversions` lists each, for the costs' explanation; `missing` each that has no rate to the
// network's currency (the build is refused, with the reason). Pins, vehicle types and categories, each with `fields` of
// { value, basis, currency }; only money fields carry a currency.
export function moneyInputs({ pins = [], vehicles = [], categories = [] } = {}, currency = '', rates = []) {
    const to = currencyCode(currency);
    const conversions = [];
    const missing = [];
    const convert = (fields, owner, kind) => {
        let changed = null;
        for (const [key, given] of Object.entries(fields ?? {})) {
            if (!given?.currency || given.value === null || given.value === undefined) continue;
            const code = currencyCode(given.currency);
            changed ??= { ...fields };
            const { currency: dropped, ...rest } = given;
            if (code && code === to) { changed[key] = rest; continue; }
            const found = to && code ? rateBetween(code, to, rates) : null;
            if (!found) { missing.push({ kind, owner, key, currency: dropped }); continue; }
            changed[key] = { ...rest, value: Number(given.value) * found.rate };
            conversions.push({ kind, owner, key, given: Number(given.value), currency: code, value: Number(given.value) * found.rate, to, rate: found.rate, via: found.via });
        }
        return changed ?? fields;
    };
    const each = (items, kind) => items.map((item) => {
        const fields = convert(item.fields, item.name, kind);
        return fields === item.fields ? item : { ...item, fields };
    });
    return { pins: each(pins, 'site'), vehicles: each(vehicles, 'vehicle'), categories: each(categories, 'category'), conversions, missing };
}
// Why a figure cannot be converted, for the build's refusal.
export function missingRateText(item, currency, label) {
    const code = currencyCode(currency);
    return code ? `${item.owner}'s ${label.toLowerCase()} is in ${item.currency}, and no rate joins ${item.currency} and ${code}: add one under Money, or fetch the ECB's.`
        : `${item.owner}'s ${label.toLowerCase()} is in ${item.currency}, but the network's money is in ${currency ? `"${currency}"` : 'no currency'}: give it as a code such as INR, USD or EUR to convert into it.`;
}
// A conversion in words, for the costs' explanation: "0.19 USD a km at 92.43 INR a USD (the ECB's reference rates of
// 11 Dec 2026, through EUR)".
export const conversionWords = (item, unit = '') => `${significant(item.given)} ${item.currency}${unit ? ` ${unit}` : ''} at ${rateWords(item.rate, item.currency, item.to)} (${rateSource(item.via, item.currency)})`;
// A money field's figure given in another currency, or back in the network's (null): the figure the user typed kept.
export function setMoneyCurrency(given, code) {
    if (!given || given.basis !== 'user') return given;
    const { currency, ...rest } = given;
    return code ? { ...rest, currency: currencyCode(code) } : rest;
}
// The currencies a money field may be given in: the network's own, and every other a chain of rates joins to it.
export function currenciesFor(currency, rates = []) {
    const home = currencyCode(currency);
    if (!home) return [];
    const codes = new Set(rates.filter((item) => Number(item?.rate) > 0).flatMap((item) => [item.from, item.to]));
    return [home, ...[...codes].filter((code) => code !== home && rateBetween(code, home, rates)).sort()];
}
