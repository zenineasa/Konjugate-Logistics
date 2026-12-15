/* Copyright © 2026 Zenin Easa Panthakkalakath */

// The Logistics Toolbox window: load the roads of a city or region, place the network on them (suppliers,
// ports, warehouses, stores, dark stores and customer areas, linked as suggested or as the user draws), bring
// in suggestions from public data only when asked, and build a model in Konjugate's canvas. The window only
// names declared things to the host (an importer, a file role, a listed host); the host fetches, reads files
// and runs the importer.

import { MapView } from './mapView.mjs';
import { cityTileKilometres, maximumCityKilometres, maximumSplitDepth, overpassRequests, overpassStatusUrl, overpassUrl, retryDelaysSeconds, retryPauseSeconds, splitRequest, statusWaitSeconds } from './lib/overpass.mjs';
import { nominatimSearchUrl, rankPlaces } from './lib/places.mjs';
import { chokepointById, chokepointDependence, chokepointRecentUrl, chokepoints, chokepointYearlyUrl, disruptionPlan, summariseTransits } from './lib/chokepoints.mjs';
import { portwatchActivityUrl, portwatchPortsUrl, breakPeriods } from './lib/portwatch.mjs';
import { closurePlan, demandPlan, diversionPlan, fleetPlan, heldPath, keptOutPlan, lowWaterPlan, mostLateDays, siteDownPlan, supplierPlan } from './lib/scenarios.mjs';
import { createNetworkRouter } from './lib/routing.mjs';
import { compareSites } from './lib/siteComparison.mjs';
import { explainCosts, reportedCosts } from './lib/costs.mjs';
import { checkedMapLink, checksumUrlOf, mapAge, mapServers } from './lib/mapServers.mjs';
import { bytesText, keptAs, proposeSource } from './lib/mapSource.mjs';
import { differs, outNoise, runningCostWords, sameSeries, shortDays, storesParts, unchangedText, yardLine } from './lib/summary.mjs';
import { cleanCurrency, cleanRates, conversionWords, currenciesFor, currencyCode, ecbRates, ecbUrl, missingRateText, moneyFigure, moneyIn, moneyInputs, moneyView, moneyWords, rateSource, setMoneyCurrency, withEcbRates } from './lib/money.mjs';
import { fleetDifference, fleetsOfBuild, fleetsToGive } from './lib/fleets.mjs';
import { createHoliday, describeHoliday, holidayProblem } from './lib/holidays.mjs';
import { assumedInGoods, goodsUnits, inGoods, completeFields, createPin, defaultRecipe, isCandidate, kindOf, openNetwork, linkId, linkProblem, networkFromSites, networkProblems, networkSelection, pinFromCandidate, roleIds, setCandidate, roles, routeLinks, setField, suggestLinks } from './lib/network.mjs';
import { calibration, calibrationAdvised, calibrationMinimum, formatDuration, googleMapsUrl, howLabels, modelHours, openStreetMapUrl, parseTravelTimes, suspectTime, timeFrom, whenLabels, writeTravelTimes } from './lib/travelTimes.mjs';
import { affectedAcross, closureAcross, diversionAcross, mergeSeries, siteView } from './lib/builtView.mjs';
import { calendarKinds, calendarOf, dayNames, describeCalendar, kindsFor, setHours, wholeCalendar } from './lib/calendars.mjs';
import { categoryFields, clearMix, completeCategories, createCategory, defaultCategoryCatalogue, eitherOf, hasMix, listed, lostSalesOf, mixOf, mostCategories, setCategoryField, setLeadDays, setMix } from './lib/categories.mjs';
import { anyVehicle, carriersFor, carriesVehicles, completeCatalogue, createVehicle, defaultCatalogue, linkKind, modeVehicles, setVehicleField, setVehicleHours, typeFits, typeMode, typesPerLink, vehicleFields, vehiclesOf, withModeType } from './lib/vehicles.mjs';
import { linkMode, modeIds, modeLegProblem, modeProblem, modes } from './lib/modes.mjs';
import { writeSites } from './lib/sites.mjs';
import { addsToSelection, commandHeld, platformKeys } from './lib/platform.mjs';

const api = window.konjugateLauncher;
const $ = (selector) => document.querySelector(selector);
const importerId = 'region';
const maximumSpanKilometres = 250;
// What a file may be read for: far more than the public server is asked for (it is the user's own computer that reads
// it), as far as the window can then take its roads. City streets a hundred kilometres across, major roads a thousand
// (500 km around a place). Kept in step with the importer's own (importers/region.mjs, maximumExtractKilometres).
const maximumFileKilometres = { major: 1000, city: 100 };
const maximumMarginKilometres = 500;
// How far around the place, in kilometres: the slider and the figure kept in step, within 0 and the most there is.
const marginKilometres = () => Math.min(maximumMarginKilometres, Math.max(0, Math.round(Number($('#marginInput').value) || 0)));
function setMargin(kilometres) {
    const value = String(Math.min(maximumMarginKilometres, Math.max(0, Math.round(Number(kilometres) || 0))));
    $('#marginInput').value = value;
    $('#marginRange').value = value;
}
// What a build may send the host (it accepts 2 MB of options), with room for the settings.
const maximumNetworkBytes = 1.8 * 1024 * 1024;
// What each suggestion source fetches from OpenStreetMap (beside the roads and place names), and the candidates it shows.
const sources = {
    ports: { label: 'Ports', kinds: ['ports'], group: 'ports', portwatch: true },
    warehouses: { label: 'Warehouses', kinds: ['logistics'], group: 'zones' },
    towns: { label: 'Towns', kinds: [], group: 'towns' }
};
const noticeKinds = { ports: ['ports', 'portwatch'], warehouses: ['warehouses'], towns: ['towns'] };
const allRoles = ['roads', 'places', 'water', 'rail', 'ports', 'logistics', 'portwatchPorts', 'portwatchActivity'];
const basisLabel = { user: 'yours', assumed: 'assumed', sourced: 'sourced' };

const state = {
    place: null, bbox: null, roadLevel: 'major',
    // Routers along the railways and navigable waterways loaded ({ rail, water }), for links by rail and by water.
    lines: {},
    // The roads step's answer (map, graph, coverage, notices) and the router over its graph.
    roads: null, router: null,
    // The user's network: pins and links, the suggested links the user deleted and what is selected; and the vehicle
    // types its links run on.
    pins: [], links: [], dismissed: new Set(), selection: [], selected: null, listRole: 'all', vehicles: defaultCatalogue(), categories: defaultCategoryCatalogue(), holidays: [], currency: '', rates: [], showIn: '', goodsUnit: 'pallets',
    // Suggestions from public data, by source, once asked for; the roles whose answers the host holds.
    suggestions: {}, available: new Set(), sourceTab: null,
    // When the data in hand was fetched, by kind ({ at, cached }), and whether this area was loaded fresh.
    fetchedAt: {}, fresh: false,
    // The file the roads were read from, when they were not fetched: its name.
    extract: null,
    // An extract chosen and not yet read ({ name, bytes }): in hand while the place to read from it is chosen.
    extractFile: null,
    portVolume: null, built: null, busy: false, rebuildTimer: null,
    // The chokepoint disruption: the user's own shares (port name -> { chokepoint id -> share }), the transits
    // fetched per chokepoint, and the last run's summary.
    dependence: new Map(), transits: new Map(), scenario: null,
    // The runs made on this network, in business terms, to set one beside another (the latest last), and the number of
    // the run the latest is compared with (null: none; undefined: the one before it).
    runs: [], compareWith: undefined,
    // The scenario tab chosen.
    scenarioTab: 'chokepointDisruption',
    // Ports with standby lanes in the model, for cargo diverted to them.
    standby: new Set()
};

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const number = (value, digits = 0) => Number(value).toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const notice = (level, text) => `<div class="notice ${level}">${escape(text)}</div>`;

async function call(promise) {
    const answer = await promise;
    if (!answer?.ok) throw new Error(answer?.message ?? 'The request failed.');
    return answer;
}

const pinById = (id) => state.pins.find((pin) => pin.id === id);
// The built model by site and link: a link's lanes, a store's stock rooms and shoppers, one for each category, as one
// (lib/builtView.mjs). What the window lists, draws and summarises; a scenario's paths go to the model's own copies.
let viewed = { built: null, view: null };
function view() {
    if (viewed.built !== state.built) viewed = { built: state.built, view: state.built ? siteView(state.built) : null };
    return viewed.view;
}
const pinNamed = (name) => state.pins.find((pin) => pin.name === name);

const map = new MapView($('#map'), {
    onAdd: (role, point) => addPin(role, point),
    onMove: (id, lat, lon) => movePins([{ id, lat, lon }]),
    onMoveMany: (moves) => movePins(moves),
    onSelect: (selected, { adding = false } = {}) => select(selected, { adding }),
    onSelectArea: (bounds, { adding }) => selectArea(bounds, { adding }),
    onToggle: (id) => adopt(id),
    onLink: (from, to) => drawLink(from, to),
    onRelink: (id, end, pin) => relink(id, end, pin),
    onView: () => { placePopover(); closeMenu(); },
    onRename: (id) => rename(id),
    onContextMenu: (context) => openMenu(context)
});

// The platform's keys, as its users press and read them: ⌘ and ⌫ on a Mac, Ctrl and Delete on Windows and Linux.
const keys = platformKeys();

// ---- selection and history ----------------------------------------------------------------------------------
// What is selected: pins and links ([{ kind, id }]); the last one selected is the one the card and the popover show.
function setSelection(list) {
    const seen = new Set();
    state.selection = list.filter((item) => item && !seen.has(`${item.kind}:${item.id}`) && seen.add(`${item.kind}:${item.id}`));
    state.selected = state.selection.at(-1) ?? null;
}
const selectedPins = () => state.selection.filter((item) => item.kind === 'pin').map((item) => pinById(item.id)).filter(Boolean);
const selectedLinks = () => state.selection.filter((item) => item.kind === 'link').map((item) => state.links.find((link) => link.id === item.id)).filter(Boolean);

// Every change to the network can be undone, and redone: a copy of the network before each change, the last hundred
// kept. Changes of one kind in quick succession (a pin nudged with the arrow keys, a figure typed) are one step.
const history = { past: [], future: [], lastLabel: null, lastTime: 0 };
const copyLink = (link) => ({ ...link, ...(link.vehicles ? { vehicles: link.vehicles.map((item) => ({ ...item })) } : {}) });
const snapshot = () => ({ pins: structuredClone(state.pins), links: state.links.map(copyLink), dismissed: [...state.dismissed], selection: [...state.selection], vehicles: structuredClone(state.vehicles), categories: structuredClone(state.categories), holidays: structuredClone(state.holidays), currency: state.currency, rates: structuredClone(state.rates), showIn: state.showIn, goodsUnit: state.goodsUnit, useCalibration: Boolean(state.useCalibration) });
function checkpoint(label, { merge = false } = {}) {
    const now = performance.now();
    if (merge && label === history.lastLabel && now - history.lastTime < 1500) { history.lastTime = now; return; }
    history.past.push({ label, network: snapshot() });
    if (history.past.length > 100) history.past.shift();
    history.future = [];
    history.lastLabel = label;
    history.lastTime = now;
    renderHistoryButtons();
}
function restore(network) {
    state.pins = structuredClone(network.pins);
    state.links = network.links.map(copyLink);
    state.dismissed = new Set(network.dismissed);
    state.vehicles = structuredClone(network.vehicles);
    state.categories = structuredClone(network.categories ?? state.categories);
    state.holidays = structuredClone(network.holidays ?? state.holidays);
    renderHolidays();
    state.currency = network.currency ?? '';
    state.rates = structuredClone(network.rates ?? []);
    state.showIn = network.showIn ?? '';
    state.goodsUnit = network.goodsUnit === 'TEU' ? 'TEU' : 'pallets';
    renderMoney();
    state.useCalibration = Boolean(network.useCalibration);
    renderVehicles();
    renderCategories();
    setSelection(network.selection.filter((item) => (item.kind === 'pin' ? pinById(item.id) : state.links.some((link) => link.id === item.id))));
    $('#selectionCard').dataset.for = '';
    networkChanged();
    renderSuggestions();
}
function undo() {
    const step = history.past.pop();
    if (!step) return;
    history.future.push({ label: step.label, network: snapshot() });
    history.lastLabel = null;
    restore(step.network);
    renderHistoryButtons();
    toast(`Undone: ${step.label}.`, { redo: true });
}
function redo() {
    const step = history.future.pop();
    if (!step) return;
    history.past.push({ label: step.label, network: snapshot() });
    history.lastLabel = null;
    restore(step.network);
    renderHistoryButtons();
    toast(`Redone: ${step.label}.`);
}
function renderHistoryButtons() {
    $('#undoButtonTool').disabled = !history.past.length;
    $('#redoButtonTool').disabled = !history.future.length;
    $('#undoButtonTool').title = history.past.length ? `Undo ${history.past.at(-1).label} (${keys.undo})` : `Nothing to undo (${keys.undo})`;
    $('#redoButtonTool').title = history.future.length ? `Redo ${history.future.at(-1).label} (${keys.redo})` : `Nothing to redo (${keys.redo})`;
}
$('#undoButtonTool').addEventListener('click', undo);
$('#popoverDelete').title = `Delete it (${keys.delete})`;
$('#redoButtonTool').addEventListener('click', redo);

// A short message at the foot of the map, with Undo (or Redo) beside it for a few seconds.
function toast(text, { undoable = false, redo: offerRedo = false } = {}) {
    clearTimeout(state.toastTimer);
    $('#undoText').textContent = text;
    $('#undoButton').hidden = !undoable;
    $('#redoButton').hidden = !offerRedo;
    $('#undoToast').hidden = false;
    state.toastTimer = setTimeout(() => { $('#undoToast').hidden = true; }, 8000);
}
$('#undoButton').addEventListener('click', undo);
$('#redoButton').addEventListener('click', redo);

// ---- layout, accordion & splitter ---------------------------------------------------------------------

document.querySelectorAll('.stepHeader').forEach((header) => {
    header.addEventListener('click', (event) => {
        // Prevent toggle if clicking on an interactive element inside header
        if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT') return;
        const step = header.closest('.step');
        if (step) step.classList.toggle('collapsed');
        if (step?.id === 'stepScenario') renderMarks();
    });
});

function updateStepSummaries() {
    const regSummary = $('#stepRegionSummary');
    if (regSummary) {
        if (state.place) regSummary.textContent = `${state.place.display_name.split(',')[0]} · ${marginKilometres()} km`;
        else if (state.roads) regSummary.textContent = 'Sample region';
        else regSummary.textContent = '';
    }
    const networkSummary = $('#stepNetworkSummary');
    if (networkSummary) {
        const count = (kind) => state.pins.filter((pin) => kindOf(pin.role) === kind).length;
        networkSummary.textContent = state.pins.length ? `${count('source')} sources · ${count('warehouse')} warehouses · ${count('demand')} demand · ${state.links.length} links` : '';
    }
    const bldSummary = $('#stepBuildSummary');
    if (bldSummary && state.built) {
        bldSummary.textContent = `${state.built.nodes} nodes · ${state.built.edges} edges`;
    }
    const scnSummary = $('#stepScenarioSummary');
    if (scnSummary && state.scenario) {
        const idName = { chokepointDisruption: 'Chokepoint', chokepointDiversion: 'Chokepoint', roadClosure: 'Road closure', fleetChange: 'Fleet', demandSurge: 'Demand' }[state.scenario.id] ?? 'Scenario';
        scnSummary.textContent = `${idName} run`;
    }
}

// Resizable panel splitter
const splitter = $('#splitter');
const panel = $('#panel');
let resizing = false;
let startX = 0;
let startWidth = 0;

if (splitter && panel) {
    splitter.addEventListener('pointerdown', (event) => {
        resizing = true;
        startX = event.clientX;
        startWidth = panel.getBoundingClientRect().width;
        splitter.setPointerCapture(event.pointerId);
        splitter.classList.add('dragging');
        document.body.style.userSelect = 'none';
    });

    splitter.addEventListener('pointermove', (event) => {
        if (!resizing) return;
        const newWidth = Math.max(320, Math.min(800, startWidth + (event.clientX - startX)));
        panel.style.width = `${newWidth}px`;
    });

    const stopResize = (event) => {
        if (!resizing) return;
        resizing = false;
        splitter.classList.remove('dragging');
        document.body.style.userSelect = '';
        try { splitter.releasePointerCapture(event.pointerId); } catch {}
    };
    splitter.addEventListener('pointerup', stopResize);
    splitter.addEventListener('pointercancel', stopResize);
    splitter.addEventListener('dblclick', () => { panel.style.width = '420px'; });
}

$('#zoomInButton')?.addEventListener('click', () => map.zoom(0.75));
$('#zoomOutButton')?.addEventListener('click', () => map.zoom(1.33));
$('#fitButton').addEventListener('click', () => map.fit());

// ---- the map: a place, its roads ----------------------------------------------------------------------

function boundsAround(place, marginKilometres) {
    const [south, north, west, east] = place.boundingbox.map(Number);
    const dLat = marginKilometres / 111.32;
    const dLon = marginKilometres / (111.32 * Math.cos((south + north) / 2 * Math.PI / 180));
    return { south: south - dLat, north: north + dLat, west: west - dLon, east: east + dLon };
}

function spanOf(bbox) {
    const height = (bbox.north - bbox.south) * 111.32;
    const width = (bbox.east - bbox.west) * 111.32 * Math.cos((bbox.south + bbox.north) / 2 * Math.PI / 180);
    return { width, height };
}

function showArea() {
    if (!state.place) return;
    // A place chosen from a file is a point, with no extent of its own: its area is what is included around it.
    const point = Boolean(state.place.fromFile);
    $('#marginRange').min = point ? '1' : '0';
    $('#marginInput').min = point ? '1' : '0';
    if (point && marginKilometres() === 0) setMargin(10);
    state.bbox = boundsAround(state.place, marginKilometres());
    const { width, height } = spanOf(state.bbox);
    const across = Math.max(width, height);
    const city = $('#roadLevelSelect').value === 'city';
    // Two limits: what the public map server is asked for (a shared, free server: fetched in tiles, one region at a
    // time), and what a file of the user's may be read for (as far as the window can take the roads).
    const serverLimit = city ? maximumCityKilometres : maximumSpanKilometres;
    const fileLimit = maximumFileKilometres[city ? 'city' : 'major'];
    const forServer = across <= serverLimit;
    const forFile = across <= fileLimit;
    const size = `${number(width)} × ${number(height)} km`;
    // With files in hand, the area is read from them: the server's limit is no reason to stop.
    const files = state.extractFile ? (state.extractFile.names?.length > 1 ? `the ${state.extractFile.names.length} files in hand` : `${state.extractFile.name}, in hand`) : null;
    $('#areaSize').innerHTML = !forFile
        ? `<span style="color:var(--danger)">${size}: too large${city ? ` for city streets, which are read for areas up to ${fileLimit} km across; choose major roads, or less around the place` : `: roads are read for areas up to ${fileLimit} km across; choose less around the place`}.</span>`
        : files
            ? `${size}: read from ${escape(files)}.`
            : !forServer
            ? `${size}: too large to fetch from the public map server (${serverLimit} km across${city ? ' for city streets' : ''}): read it from a file instead.`
            : `${size}${across > (city ? 2 * cityTileKilometres : 120) && !state.extractFile && !api?.storedFiles ? '. A large area: loading from the map server may take a minute.' : ''}`;
    $('#extractHereButton').disabled = !forFile || state.busy;
    $('#downloadLoadButton').disabled = !forFile || state.busy;
    $('#fetchButton').disabled = !forServer || state.busy;
    updateStepSummaries();
    updateSource();
}

$('#searchForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = $('#searchInput').value.trim();
    if (!query) return;
    $('#regionStatus').innerHTML = '';
    $('#searchButton').disabled = true;
    try {
        const { text } = await call(api.fetchText(nominatimSearchUrl(query)));
        const places = rankPlaces(JSON.parse(text));
        const list = $('#searchResults');
        list.hidden = false;
        list.innerHTML = places.length
            // The kind of area as well as its type: two administrative areas of one name (Rotterdam the city and the
            // municipality, which reaches its port at the sea) otherwise look the same.
            ? places.map((place, index) => `<li><button type="button" data-index="${index}">${escape(place.display_name)} <span class="kind">${escape(place.type ?? '')}${place.addresstype && place.addresstype !== place.type ? ` · ${escape(place.addresstype)}` : ''}</span></button></li>`).join('')
            : '<li><button type="button" disabled>No place found by that name.</button></li>';
        list.querySelectorAll('button[data-index]').forEach((button) => button.addEventListener('click', () => {
            state.place = places[Number(button.dataset.index)];
            state.sourceChoice = null;
            state.extractFile = null;
            list.hidden = true;
            $('#chosenRegion').hidden = false;
            $('#chosenName').textContent = state.place.display_name;
            showArea();
        }));
    } catch (error) {
        $('#regionStatus').innerHTML = notice('error', `The place search failed: ${error.message}`);
    } finally {
        $('#searchButton').disabled = false;
    }
});
$('#marginRange').addEventListener('input', () => { setMargin($('#marginRange').value); showArea(); });
$('#marginInput').addEventListener('change', () => { setMargin($('#marginInput').value); showArea(); });
$('#roadLevelSelect').addEventListener('change', showArea);

const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));
// The host reports a busy server by its status (429, 502 to 504) or a timeout: worth trying again after a pause.
const busy = (message) => /answered (429|50[234])|did not answer within/.test(message);
// How long the map server says to wait for a free slot; null when its status page says nothing usable.
async function serverWait() {
    try {
        return statusWaitSeconds((await call(api.fetchText(overpassStatusUrl()))).text);
    } catch {
        return null;
    }
}
const countdown = async (row, seconds, why) => {
    offerDownloadInstead('The public map server is busy');
    for (let left = seconds; left > 0; left -= 1) {
        if (state.abandonServer) throw new Error(switchedToDownload);
        row.querySelector('.state').textContent = `${why}, trying again in ${left} s`;
        await wait(1);
    }
};
// A server load taking long (half a minute, or the server busy) offers the area's maps to download instead, where they
// are known: pressed, the server is left at its next step and the maps are downloaded and read.
const switchedToDownload = 'Switched to downloading the maps.';
const slowServerSeconds = 30;
function offerDownloadInstead(why) {
    const proposal = state.proposal;
    if (!state.loadingFromServer || !proposal?.download?.length || $('#downloadInstead')) return;
    $('#regionStatus').innerHTML = `<div class="notice">${escape(why)}. <button class="link" type="button" id="downloadInstead">Download ${escape(sourceNames(proposal.download))}${proposal.bytes ? ` (${bytesText(proposal.bytes)})` : ''} instead</button>, keep ${proposal.download.length === 1 ? 'it' : 'them'}, and read the roads from ${proposal.download.length === 1 ? 'it' : 'them'}.</div>`;
    $('#downloadInstead').addEventListener('click', () => { state.abandonServer = true; });
}

const labels = { ports: 'Ports and anchorages', logistics: 'Warehouses and industrial land', roads: 'Roads', rail: 'Railways', water: 'Water and waterways', places: 'Place names' };

// Map data is kept in Konjugate's cache of what this add-on fetched (on disk, kept across reinstalls), so an area loaded
// once loads again at once and offline. Data older than this is fetched again; Load fresh fetches it all again now.
const cacheDays = 30;
const fetchMode = (fresh) => ({ cache: fresh ? 'refresh' : 'use', maximumAgeDays: cacheDays });
const dateOf = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
// When the data in hand was fetched, by kind: the oldest part of each, and whether it came from the cache.
const fetched = (kind, answer) => {
    const known = state.fetchedAt[kind];
    state.fetchedAt[kind] = { at: !known || answer.retrievedAt < known.at ? answer.retrievedAt : known.at, cached: (known?.cached ?? true) && Boolean(answer.cached) };
};

// Fetches some kinds of OpenStreetMap data for the region, one request at a time (the public server is shared), with
// a row of `progress` per kind. Tiles too large or too slow are fetched again as quarters; a busy server is waited for.
// Answers from the cache need no server: the server's status is asked only once one answer has come from it.
async function fetchKinds(kinds, progress, { fresh = false } = {}) {
    const requests = overpassRequests(state.bbox, { kinds, roadLevel: state.roadLevel });
    const bytes = {};
    const fromCache = {};
    const parts = {};
    let live = false;
    for (const kind of kinds) delete state.fetchedAt[kind];
    const queue = [...requests];
    while (queue.length) {
        const request = queue.shift();
        const row = progress.querySelector(`[data-kind="${request.kind}"]`);
        const label = request.parts > 1 || request.depth ? `part ${request.part} of ${request.parts}` : 'fetching';
        for (let attempt = 0; ; attempt += 1) {
            if (state.abandonServer) throw new Error(switchedToDownload);
            if (live || attempt > 0) {
                const before = await serverWait();
                if (before > 0) await countdown(row, before + 1, 'waiting for a free slot');
            }
            row.querySelector('.state').textContent = `${label}…`;
            try {
                const answer = await call(api.fetchFile(importerId, request.kind, overpassUrl(request.query), `${request.kind}-${request.part}.json`, fetchMode(fresh)));
                bytes[request.kind] = (bytes[request.kind] ?? 0) + answer.bytes;
                parts[request.kind] = (parts[request.kind] ?? 0) + 1;
                if (answer.cached) fromCache[request.kind] = (fromCache[request.kind] ?? 0) + 1;
                else live = true;
                fetched(request.kind, answer);
                break;
            } catch (error) {
                // Too large to accept, or too slow to answer in time: fetch the tile again as four quarters.
                if (/larger than the size limit|did not answer within/.test(error.message) && request.depth < maximumSplitDepth) {
                    queue.unshift(...splitRequest(request));
                    break;
                }
                if (!busy(error.message) || attempt >= retryDelaysSeconds.length) {
                    row.classList.add('failed');
                    row.querySelector('.state').textContent = 'failed';
                    throw new Error(`${labels[request.kind]}: ${error.message}${/larger than the size limit/.test(error.message) ? ' Choose a smaller area.' : busy(error.message) ? ' The public map server is overloaded; try again later, or choose a smaller area.' : ''}`);
                }
                await countdown(row, retryPauseSeconds(attempt, await serverWait()), `server busy (${attempt + 1} of ${retryDelaysSeconds.length})`);
            }
        }
        if (!queue.some((next) => next.kind === request.kind) && bytes[request.kind] !== undefined) {
            row.classList.add('done');
            const kept = fromCache[request.kind] ?? 0;
            row.querySelector('.state').textContent = kept === parts[request.kind]
                ? `from the cache, fetched ${dateOf(state.fetchedAt[request.kind].at)}`
                : `${number(bytes[request.kind] / 1024)} KB${kept ? ` (${kept} of ${parts[request.kind]} parts from the cache)` : ''}`;
            state.available.add(request.kind);
        }
    }
    renderCacheSummary();
}

// When the map data in hand was fetched, and a way to fetch it fresh.
function renderDataAge() {
    const roads = state.fetchedAt.roads;
    $('#dataAge').hidden = !roads && !state.extract;
    $('#dataAgeFresh').hidden = Boolean(state.extract);
    if (state.extract) {
        // The date of the maps' data, where they say it (kept maps do): the oldest of them, for being honest about it.
        const kept = (state.extractFile?.stored ?? []).map((id) => state.library.find((file) => file.id === id)).filter(Boolean);
        const dates = kept.map((file) => file.details?.dataDate).filter(Boolean).sort();
        // Where they came from: downloaded (from which server) or the user's own; files chosen in a dialog are the user's.
        const origins = kept.length ? listed([...new Set(kept.map((file) => (file.origin?.kind === 'download' ? `from ${file.origin.server ?? new URL(file.origin.url).hostname}` : 'yours')))]) : null;
        const whose = origins ? ` (${origins})` : `, ${state.extractSeveral ? 'files of yours' : 'a file of yours'}`;
        $('#dataAgeText').textContent = `Roads read from ${state.extract}${whose}${dates.length ? `: OpenStreetMap as of ${dayOfDate(dates[0])}` : `: as fresh as ${state.extractSeveral ? 'they are' : 'the file'}`}.`;
        return;
    }
    if (!roads) return;
    $('#dataAgeText').textContent = `Roads fetched on ${dateOf(roads.at)}${roads.cached ? ', from the cache' : ''}.`;
}

// How much the cache of fetched maps holds, and clearing it.
async function renderCacheSummary() {
    if (!api?.cacheInfo) { $('#cacheRow').hidden = true; return; }
    try {
        const info = await call(api.cacheInfo());
        $('#cacheRow').hidden = false;
        $('#cacheSummary').textContent = info.entries
            ? `Roads fetched from map servers, kept on this computer: ${bytesText(info.bytes) ?? '0 KB'}, fetched from ${dateOf(info.oldest)}${info.newest && dateOf(info.newest) !== dateOf(info.oldest) ? ` to ${dateOf(info.newest)}` : ''}.`
            : 'No roads fetched from map servers kept on this computer yet: an area loaded is kept, to load again at once and offline.';
        $('#clearCacheButton').hidden = !info.entries;
    } catch {
        $('#cacheRow').hidden = true;
    }
}
$('#clearCacheButton').addEventListener('click', async () => {
    try {
        const before = await call(api.cacheInfo());
        await call(api.clearCache());
        toast(`Cleared ${number(before.bytes / 1048576, 1)} MB of kept maps. What is loaded now stays until you load it again.`);
    } catch (error) {
        toast(`The kept maps could not be cleared: ${error.message}`);
    }
    renderCacheSummary();
});

$('#fetchButton').addEventListener('click', () => loadArea({ fresh: false }));
$('#dataAgeFresh').addEventListener('click', () => loadArea({ fresh: true }));

// Loads the roads and place names of the area chosen: from the cache where it holds them, or (fresh) all from the map
// servers. Suggestions asked for afterwards follow suit.
async function loadArea({ fresh }) {
    if (!state.bbox || state.busy) return;
    setBusy(true);
    state.fresh = fresh;
    state.roadLevel = $('#roadLevelSelect').value;
    const progress = $('#fetchProgress');
    progress.hidden = false;
    progress.innerHTML = ['roads', 'places', 'water', 'rail'].map((kind) => `<li data-kind="${kind}"><span>${state.roadLevel === 'city' && kind === 'roads' ? 'Roads and city streets' : labels[kind]}</span><span class="state">waiting</span></li>`).join('');
    $('#regionStatus').innerHTML = '';
    try {
        // A new region replaces the last one's data, suggestions included (your own sites file stays).
        for (const role of allRoles) await call(api.clearFile(importerId, role));
        state.available.clear();
        state.suggestions = {};
        state.sample = false;
        state.extract = null;
        state.loadingFromServer = true;
        state.abandonServer = false;
        const slow = setTimeout(() => offerDownloadInstead(`Still loading after ${slowServerSeconds} seconds`), slowServerSeconds * 1000);
        // Water and railways after the roads: for drawing the lakes and rivers, and for links by rail and by water. A
        // map without them still has its roads, so their failing is said and the roads load all the same.
        let linesProblem = null;
        try {
            await fetchKinds(['roads', 'places'], progress, { fresh });
            try {
                await fetchKinds(['water', 'rail'], progress, { fresh });
            } catch (error) {
                if (error.message === switchedToDownload) throw error;
                linesProblem = error.message;
            }
        } finally {
            clearTimeout(slow);
            state.loadingFromServer = false;
        }
        $('#regionStatus').innerHTML = '';
        await loadRoads({ keepNetwork: true });
        if (linesProblem) $('#regionStatus').insertAdjacentHTML('beforeend', notice('warning', `The roads are loaded, but not all the water and railways: ${linesProblem} Links go by road until they are; load the area again for them.`));
        renderDataAge();
    } catch (error) {
        if (error.message === switchedToDownload) {
            progress.hidden = true;
            $('#regionStatus').innerHTML = '';
            setBusy(false);
            await downloadAndLoad();
            return;
        }
        $('#regionStatus').innerHTML = notice('error', error.message);
    } finally {
        setBusy(false);
    }
}

// The roads step: the map and the road graph the network is routed over. A network already placed is kept where it
// lies within the new map, so the roads can be loaded again (city streets after major roads, say).
async function loadRoads({ keepNetwork = false } = {}) {
    const answer = await call(api.runImport(importerId, { step: 'roads', roadLevel: state.roadLevel, ...(state.bbox ? { bbox: state.bbox } : {}) }));
    if (answer.report?.errors?.length) throw new Error(answer.report.errors.join(' '));
    state.roads = answer.data;
    const started = performance.now();
    state.router = createNetworkRouter(answer.data.graph);
    // Railways and navigable waterways, where they were loaded: links by rail and by water are routed along them.
    // A mode loaded with none in the area is null: its links say there is none here, not that it should be loaded again.
    state.lines = Object.fromEntries(['rail', 'water'].filter((mode) => answer.data.lineKilometres?.[mode] !== undefined).map((mode) => [mode, answer.data.graphs?.[mode] ? createNetworkRouter(answer.data.graphs[mode]) : null]));
    state.routerMilliseconds = performance.now() - started;
    state.portVolume ??= answer.data.defaults.portTeuPerDay;
    $('#portVolume').value = state.portVolume;
    const bbox = answer.data.map.bbox;
    const inside = (pin) => pin.lat >= bbox.south && pin.lat <= bbox.north && pin.lon >= bbox.west && pin.lon <= bbox.east;
    const outside = keepNetwork ? state.pins.filter((pin) => !inside(pin)) : state.pins;
    if (outside.length) {
        const gone = new Set(outside.map((pin) => pin.id));
        state.pins = state.pins.filter((pin) => !gone.has(pin.id));
        state.links = state.links.filter((link) => !gone.has(link.from) && !gone.has(link.to));
        if (keepNetwork) $('#regionStatus').insertAdjacentHTML('beforeend', notice('warning', `${outside.map((pin) => pin.name).join(', ')} ${outside.length === 1 ? 'lies' : 'lie'} outside the new map, so ${outside.length === 1 ? 'it was' : 'they were'} taken off the network.`));
    }
    // Every leg is routed again over these roads.
    for (const link of state.links) delete link.ends;
    $('#mapEmpty').hidden = true;
    $('#attribution').textContent = answer.data.map.attribution;
    map.setOverlay(null);
    map.setMap(answer.data.map);
    const borders = answer.data.map.geography?.borders ?? [];
    $('#legendBorder').hidden = !borders.some((border) => border.settled);
    $('#legendUnsettled').hidden = !borders.some((border) => !border.settled);
    renderCoverage();
    for (const section of ['#stepNetwork', '#stepBuild']) $(section).hidden = false;
    $('#stepRegion').classList.add('completed');
    $('#saveSitesButton').disabled = false;
    renderSuggestions();
    if (!state.restoring) networkChanged({ rebuild: Boolean(state.built) });
}

function renderCoverage() {
    const roads = state.roads?.coverage?.roads;
    const box = $('#coverageSummary');
    box.hidden = !roads;
    // Under Details, folded: what was loaded, its notes and what is kept from the server. Its summary says what is there.
    $('#roadDetails').hidden = !roads;
    if (!roads) return;
    const level = (value) => (value ? `<span class="level ${value}">${value}</span>` : '');
    const byClass = Object.entries(roads.byClass ?? {}).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, value]) => `${name} ${number(value)}`).join(', ');
    box.innerHTML = [
        ['Roads', `${number(roads.kilometres)} km${byClass ? ` (${byClass})` : ''}`, roads.level],
        ['Place names', `${number(state.roads.coverage.places)} cities, towns and suburbs`, null],
        ['Routing', `${number(state.roads.graph.vertices.length)} junctions${state.routerMilliseconds !== undefined ? `, ready in ${number(state.routerMilliseconds)} ms` : ''}`, null],
        // Where railways and water were loaded: how much of each a link by rail or by water may run on.
        ...['rail', 'water'].filter((mode) => state.roads.lineKilometres?.[mode] !== undefined).map((mode) => [
            mode === 'rail' ? 'Railways' : 'Waterways for barges',
            state.roads.lineKilometres[mode] > 0
                ? `${number(state.roads.lineKilometres[mode])} km${mode === 'water' ? ' (by their class or as marked for ships)' : ` of line${state.roads.lineKilometres.railService > 0 ? `, and ${number(state.roads.lineKilometres.railService)} km of sidings and yards (routed over, not drawn)` : ''}`}`
                : mode === 'rail' ? 'none mapped here' : 'none marked as navigable for freight here', null
        ])
    ].map(([title, text, value]) => `<div class="item"><b>${title}${level(value)}</b><span>${escape(text)}</span></div>`).join('');
    const notes = state.roads.notices ?? [];
    $('#notices').innerHTML = notes.map((item) => notice(item.level, item.text)).join('');
    $('#roadDetailsSummary').textContent = `${number(roads.kilometres)} km of roads, ${number(state.roads.graph.vertices.length)} junctions${notes.length ? `, ${notes.length} note${notes.length === 1 ? '' : 's'}` : ''}`;
    // A warning is not to be missed: the details open for it.
    if (notes.some((item) => item.level === 'warning' || item.level === 'error')) $('#roadDetails').open = true;
}

$('#sampleButton').addEventListener('click', async () => {
    setBusy(true);
    try {
        await call(api.useSample(importerId));
        state.place = null;
        state.bbox = null;
        state.sample = true;
        state.extract = null;
        // The sample holds every kind of data, so its suggestions need no fetch; none is shown until asked for.
        state.available = new Set(allRoles.filter((role) => !role.startsWith('portwatch')));
        state.suggestions = {};
        $('#chosenRegion').hidden = true;
        $('#fetchProgress').hidden = true;
        $('#regionStatus').innerHTML = notice('ok', 'The sample region: a made-up stretch of coast, for trying the toolbox without a network.');
        resetNetwork();
        await loadRoads();
    } catch (error) {
        $('#regionStatus').innerHTML = notice('error', error.message);
    } finally {
        setBusy(false);
    }
});

// Roads from a file: an OpenStreetMap extract of the user's (.osm.pbf), read on this computer for the place searched,
// or for the whole of a file small enough, at the road level chosen. No map server is asked, so a city's streets
// load in the time it takes to read the file. What is read is kept in the file's place, as fetched roads are.
// With no place chosen and a file that covers more than can be loaded whole (a country, a zone of one), the file's own
// cities and towns are offered to choose from: the place search asks a map server, and a file is for doing without.
// A file chosen stays in hand (state.extractFile) until it is read, so choosing a place does not ask for it again.
async function readFromFile({ choose = true } = {}) {
    if (state.busy) return;
    setBusy(true);
    const progress = $('#fetchProgress');
    try {
        if (choose || !state.extractFile) {
            const chosen = await call(api.chooseFile(importerId, 'extract'));
            if (!chosen.chosen) return;
            // One file or several (a city on a border: an extract for each country), read as one map.
            const names = chosen.names ?? [chosen.name];
            state.extractFile = { name: listed(names), names, bytes: chosen.bytes };
        }
        const file = state.extractFile;
        // With a place chosen, the road level chosen for it; with none, by the size of what the file covers.
        const roadLevel = state.bbox ? $('#roadLevelSelect').value : 'auto';
        progress.hidden = false;
        progress.innerHTML = `<li data-kind="roads"><span>${roadLevel === 'city' ? 'Roads and city streets' : labels.roads}</span><span class="state">reading ${escape(file.name)} (${number(file.bytes / 1048576, 1)} MB)…</span></li>${readingBar()}`;
        startReading();
        $('#regionStatus').innerHTML = '';
        const row = progress.querySelector('[data-kind="roads"]');
        const answer = await call(api.runImport(importerId, { step: 'extract', roadLevel, useBinaryFiles: true, ...(state.bbox ? { bbox: state.bbox } : {}) }));
        if (answer.report?.errors?.length) {
            const reason = answer.report.errors.join(' ');
            // Too much to load whole, and no place chosen: which of the file's places, then?
            if (!state.bbox && /covers? an area that (together )?is/.test(reason)) {
                row.querySelector('.state').textContent = `looking for the places in ${file.name}…`;
                startReading();
                const found = await call(api.runImport(importerId, { step: 'extractPlaces', useBinaryFiles: true }));
                if (found.report?.errors?.length) throw new Error(found.report.errors.join(' '));
                progress.hidden = true;
                showFilePlaces(found.data.places, file, reason.replace(/ Search a place first.*$/, ''));
                return;
            }
            throw new Error(reason);
        }
        // A new region replaces the last one's data, suggestions included (your own sites file stays). What the read gave
        // stays: its roads and place names, and its water and railways where it found any (where it found none, the last
        // area's are cleared with the rest).
        const read = new Set(['roads', 'places', ...['water', 'rail'].filter((role) => answer.data.coverage?.[role] > 0)]);
        for (const role of allRoles.filter((item) => !read.has(item))) await call(api.clearFile(importerId, role));
        state.roadLevel = answer.data.roadLevel;
        $('#roadLevelSelect').value = state.roadLevel;
        state.available.clear();
        state.available.add('roads');
        state.available.add('places');
        state.suggestions = {};
        state.sample = false;
        state.fetchedAt = {};
        state.extract = answer.data.file;
        state.extractSeveral = (answer.data.files?.length ?? 1) > 1;
        // The files stay in hand: a larger area, or another place, is read from them again with no dialog.
        state.bbox ??= answer.data.bbox;
        row.classList.add('done');
        row.querySelector('span').textContent = state.roadLevel === 'city' ? 'Roads and city streets' : labels.roads;
        row.querySelector('.state').textContent = `${number(answer.data.coverage.roads)} roads and ${number(answer.data.coverage.places)} place names, from ${answer.data.file}`;
        await loadRoads({ keepNetwork: true });
        renderDataAge();
        // A file that does not reach the area was not read: said, where it was once passed over in silence.
        if (answer.report?.warnings?.length) $('#regionStatus').insertAdjacentHTML('beforeend', answer.report.warnings.map((text) => notice('warning', text)).join(''));
        showArea();
    } catch (error) {
        progress.querySelector('[data-kind="roads"]')?.classList.add('failed');
        $('#regionStatus').innerHTML = notice('error', error.message);
    } finally {
        stopReading();
        setBusy(false);
        showFileButton();
    }
}
// A reading of a file shows how far it has got (the importer says, through the host) and how long it has taken: a
// gigabyte of map takes the best part of a minute, and a line saying "reading…" all that while looked like nothing.
const readingBar = () => '<li class="reading" id="reading"><progress id="readingBar" max="1000" value="0"></progress><span id="readingText" class="muted small">starting…</span></li>';
function startReading() {
    stopReading();
    state.readingStarted = performance.now();
    state.readingShare = 0;
    state.readingWhat = '';
    if (!$('#reading')) $('#fetchProgress').insertAdjacentHTML('beforeend', readingBar());
    $('#readingBar').value = 0;
    state.readingTimer = setInterval(showReading, 1000);
    showReading();
}
function showReading() {
    const text = $('#readingText');
    if (!text) return;
    const seconds = Math.round((performance.now() - state.readingStarted) / 1000);
    const share = state.readingShare;
    // How long is left, once enough of it is done to say: by the pace so far.
    const left = share > 0.05 && seconds > 2 ? Math.round(seconds * (1 - share) / share) : null;
    text.textContent = `${state.readingWhat ? `${state.readingWhat}: ` : ''}${number(share * 100)}%, ${seconds} s${left !== null ? `, about ${left} s to go` : ''}`;
}
function stopReading() {
    clearInterval(state.readingTimer);
    state.readingTimer = null;
    $('#reading')?.remove();
}
function heardReading(progress) {
    if (progress?.stage !== 'import' || !state.readingTimer) return;
    state.readingShare = Math.min(1, Math.max(0, progress.done / progress.total));
    state.readingWhat = progress.message ?? '';
    const bar = $('#readingBar');
    if (bar) bar.value = Math.round(state.readingShare * 1000);
    showReading();
}
// The file in hand is named on the button that reads from it, and that button leads while there is one.
// The place card's source says the files in hand: worked out again whenever they change.
function showFileButton() {
    if (state.proposal) renderSource(state.proposal);
}
// The cities and towns of a file, to choose the place to read from it: a box to find one by name, the largest first.
function showFilePlaces(places, file, why) {
    const list = $('#searchResults');
    const million = (count) => (count >= 1e6 ? `${number(count / 1e6, 1)} million` : `${number(count)}`);
    const item = (place, index) => `<li data-name="${escape(`${place.name} ${place.also ?? ''}`.toLowerCase())}"><button type="button" data-file-place="${index}">${escape(place.name)}${place.also ? ` <span class="kind">${escape(place.also)}</span>` : ''} <span class="kind">${place.place}${place.population ? ` · ${million(place.population)} people` : ''}</span></button></li>`;
    $('#regionStatus').innerHTML = notice('', `${escape(why)} Choose the place to read from it, below: its ${number(places.length)} cities and towns, the largest first. No map server is asked.`);
    list.hidden = false;
    list.innerHTML = `<li class="filter"><input type="search" id="filePlaceFilter" placeholder="A city or town in ${escape(file.name)}" aria-label="Find a place in the file" autocomplete="off"></li>${places.map(item).join('')}`;
    const filter = $('#filePlaceFilter');
    filter.addEventListener('input', () => {
        const wanted = filter.value.trim().toLowerCase();
        list.querySelectorAll('li[data-name]').forEach((entry) => { entry.hidden = Boolean(wanted) && !entry.dataset.name.includes(wanted); });
    });
    list.querySelectorAll('[data-file-place]').forEach((button) => button.addEventListener('click', () => {
        const place = places[Number(button.dataset.filePlace)];
        // A place of the file is a point: the area is what is included around it.
        state.place = { display_name: `${place.name}, from ${file.name}`, boundingbox: [place.lat, place.lat, place.lon, place.lon], fromFile: true };
        list.hidden = true;
        $('#regionStatus').innerHTML = '';
        $('#chosenRegion').hidden = false;
        $('#chosenName').textContent = state.place.display_name;
        if (marginKilometres() === 0) setMargin(25);
        showArea();
        showFileButton();
    }));
    filter.focus();
}
// ---- map files kept on this computer ---------------------------------------------------------------------------
// OpenStreetMap extracts kept in Konjugate's own data folder (its file store): downloaded from a server, or brought in
// by the user, each with where it came from and how old its data is. The place card proposes where an area's roads come
// from (lib/mapSource.mjs): kept maps covering it, else its maps downloaded when it is large, else the public server.
// Keeping them (dates, updating, removing, adding) is under Manage maps, a sheet over the steps.
state.library = [];
state.libraryTicked = new Set();
state.partials = [];
state.sizes = {};
const dayOfDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const sizeText = (bytes) => bytesText(bytes) ?? '1 KB';
const mapTitle = (file) => (file.details?.region ? `${file.details.region}${file.details.parent ? `, ${file.details.parent}` : ''}` : file.name);
function mapOrigin(file) {
    if (file.origin?.kind === 'download') return `from ${file.origin.server ?? new URL(file.origin.url).hostname}, ${dayOfDate(file.storedAt)}`;
    return `yours, added ${dayOfDate(file.storedAt)}${file.origin?.name && file.origin.name !== file.name ? ` as ${file.origin.name}` : ''}`;
}
// What the dialog for files of the user's offers and takes: OpenStreetMap extracts, nothing else.
const mapFileKinds = { accept: ['osm.pbf'], title: 'OpenStreetMap extracts (.osm.pbf) to keep' };
async function refreshLibrary() {
    if (!api?.storedFiles) { $('#manageMapsButton').hidden = true; return; }
    try {
        const { files, bytes } = await call(api.storedFiles());
        state.library = files;
        state.libraryBytes = bytes;
        for (const id of [...state.libraryTicked]) if (!files.some((file) => file.id === id)) state.libraryTicked.delete(id);
        const old = files.filter((file) => mapAge(file).old).length;
        // Downloads that stopped part way are kept to continue (a Konjugate that does not say so keeps none).
        state.partials = [];
        if (api.partialDownloads) { try { state.partials = (await call(api.partialDownloads())).partials; } catch {} }
        const unfinished = state.partials.length ? `${state.partials.length} download${state.partials.length === 1 ? '' : 's'} unfinished` : '';
        $('#mapLibrarySummary').innerHTML = [files.length ? `${files.length} kept, ${sizeText(bytes)}${old ? ` · <span class="danger">${old} may be out of date</span>` : ''}` : '', unfinished].filter(Boolean).join(' · ');
        renderLibrary();
        renderPartials();
        updateSource();
    } catch (error) {
        $('#mapLibraryStatus').innerHTML = notice('error', error.message);
    }
}
// Downloads that stopped part way (the connection dropped, or Cancel): what arrived is kept, and Resume asks the server
// for the rest, if its file is unchanged, else starts again. Discard gives it up, on a second press.
function renderPartials() {
    $('#partialBox').hidden = !state.partials.length;
    const list = $('#partialList');
    list.innerHTML = state.partials.map((partial) => `<li data-partial="${partial.id}">
            <span class="what" title="${escape(partial.url)}">${escape(mapTitle({ name: partial.name, details: partial.details }))}</span>
            <span class="actions"><button class="link small" type="button" data-resume-download="${partial.id}" title="Ask the server for the rest of it">Resume</button> <button class="link small" type="button" data-discard-download="${partial.id}" title="Give it up and free the space">Discard</button></span>
            <span class="about">${partial.total ? `${sizeText(partial.bytes)} of ${sizeText(partial.total)}` : `${sizeText(partial.bytes)} so far`} · from ${escape(partial.server ?? new URL(partial.url).hostname)}, stopped ${dayOfDate(partial.updatedAt)}</span></li>`).join('');
    list.querySelectorAll('[data-resume-download]').forEach((button) => button.addEventListener('click', async () => {
        const partial = state.partials.find((item) => item.id === button.dataset.resumeDownload);
        if (!partial || state.download) return;
        const file = await downloadMap({ url: partial.url, server: partial.server ?? new URL(partial.url).hostname, checksumUrl: checksumUrlOf(partial.url), details: partial.details ?? {}, into: '#sheetDownloadProgress' });
        if (file) await refreshLibrary();
    }));
    list.querySelectorAll('[data-discard-download]').forEach((button) => button.addEventListener('click', async () => {
        if (button.dataset.armed !== 'yes') { button.dataset.armed = 'yes'; button.textContent = 'Discard for good?'; return; }
        try { await call(api.discardPartialDownload(button.dataset.discardDownload)); } catch (error) { $('#mapLibraryStatus').innerHTML = notice('error', error.message); }
        await refreshLibrary();
    }));
}
function renderLibrary() {
    $('#manageMapsUsage').textContent = state.library.length ? `${state.library.length} map file${state.library.length === 1 ? '' : 's'} kept in Konjugate's own data folder, ${sizeText(state.libraryBytes)} in all. The place card proposes one when it covers the area; or tick maps and read them here.` : 'No map files kept yet. A large area\'s maps are downloaded when you load its roads; or add files of yours below.';
    const list = $('#mapList');
    list.innerHTML = state.library.map((file) => {
        const age = mapAge(file);
        const ageText = age.basis === 'data' ? `roads as of ${dayOfDate(age.from)}` : 'date of its data not known';
        const warning = age.old ? ` · may be out of date: ${age.basis === 'data' ? 'its data is' : 'it was kept'} ${number(age.days)} days old` : '';
        return `<li class="${age.old ? 'old' : ''}" data-map="${file.id}"><input type="checkbox" data-tick-map="${file.id}" ${state.libraryTicked.has(file.id) ? 'checked' : ''} aria-label="Read from ${escape(file.name)}">
            <span class="what" title="${escape(file.origin?.url ?? file.origin?.name ?? '')}">${escape(mapTitle(file))}</span>
            <span class="actions">${file.origin?.kind === 'download' ? `<button class="link small" type="button" data-update-map="${file.id}" title="Download it again from the same address, replacing this copy">Update</button> ` : ''}<button class="link small" type="button" data-remove-map="${file.id}" title="Remove it from this computer">Remove</button></span>
            <span class="about"><span class="age">${ageText}${warning}</span> · ${sizeText(file.bytes)} · ${escape(mapOrigin(file))}</span></li>`;
    }).join('');
    list.querySelectorAll('[data-tick-map]').forEach((box) => box.addEventListener('change', () => {
        if (box.checked) state.libraryTicked.add(box.dataset.tickMap); else state.libraryTicked.delete(box.dataset.tickMap);
        renderLibrary();
    }));
    // Removing asks twice: the second press removes it, a file of a gigabyte that may have taken a while to come.
    list.querySelectorAll('[data-remove-map]').forEach((button) => button.addEventListener('click', async () => {
        if (button.dataset.armed !== 'yes') { button.dataset.armed = 'yes'; button.textContent = 'Remove for good?'; return; }
        try { await call(api.removeStoredFile(button.dataset.removeMap)); } catch (error) { $('#mapLibraryStatus').innerHTML = notice('error', error.message); }
        state.libraryTicked.delete(button.dataset.removeMap);
        if (state.extractFile?.stored?.includes(button.dataset.removeMap)) state.extractFile = null;
        await refreshLibrary();
    }));
    // Updating downloads it again from the same address; the copy replaced goes once the new one is whole.
    list.querySelectorAll('[data-update-map]').forEach((button) => button.addEventListener('click', async () => {
        const file = state.library.find((item) => item.id === button.dataset.updateMap);
        if (!file) return;
        const fresh = await downloadMap({ url: file.origin.url, server: file.origin.server ?? new URL(file.origin.url).hostname, checksumUrl: checksumUrlOf(file.origin.url), details: Object.fromEntries(Object.entries(file.details ?? {}).filter(([key]) => !['dataDate', 'bounds', 'program'].includes(key))), into: '#sheetDownloadProgress' });
        if (!fresh) return;
        await call(api.removeStoredFile(file.id));
        if (state.extractFile?.stored?.includes(file.id)) state.extractFile = null;
        $('#mapLibraryStatus').innerHTML = notice('ok', `${mapTitle(file)} is updated${fresh.details?.dataDate ? `: roads as of ${dayOfDate(fresh.details.dataDate)}` : ''}.`);
        await refreshLibrary();
    }));
    $('#useMapsButton').hidden = !state.libraryTicked.size;
    $('#useMapsButton').disabled = state.busy;
    $('#useMapsButton').textContent = state.libraryTicked.size > 1 ? `Read roads from the ${state.libraryTicked.size} maps ticked` : 'Read roads from the map ticked';
}
// Stored files in hand for the importer: given to the extract role, and named on the file button.
async function holdStored(ids) {
    const { files } = await call(api.useStoredFiles(importerId, 'extract', ids));
    state.extractFile = { name: listed(files.map((file) => file.name)), names: files.map((file) => file.name), bytes: files.reduce((sum, file) => sum + file.bytes, 0), stored: ids };
    return files;
}
// What newly kept files say of themselves (the area they cover, the date of their data), kept with them. Describing
// one is not choosing it: the files in hand before are put back.
async function describeKept(files) {
    if (!files.length) return;
    const before = state.extractFile;
    await holdStored(files.map((file) => file.id));
    const answer = await call(api.runImport(importerId, { step: 'describeExtracts', useBinaryFiles: true }));
    for (const [index, header] of (answer.data?.files ?? []).entries()) {
        const file = files[index];
        if (!file || header.error) continue;
        await call(api.describeStoredFile(file.id, { ...(header.dataDate ? { dataDate: header.dataDate } : {}), ...(header.bounds ? { bounds: header.bounds } : {}), ...(header.program ? { program: header.program } : {}) }));
    }
    if (before?.stored?.length) await holdStored(before.stored);
    else state.extractFile = null;
}
$('#useMapsButton').addEventListener('click', async () => {
    try { await holdStored([...state.libraryTicked]); } catch (error) { $('#mapLibraryStatus').innerHTML = notice('error', error.message); return; }
    showManageMaps(false);
    await readFromFile({ choose: false });
});
// Files of the user's, copied in. With no place chosen, the roads are read from them straight away (the whole of a
// region's file, or the places of a country's to choose from).
$('#addMapButton').addEventListener('click', async () => {
    try {
        const { files } = await call(api.storeFiles({}, mapFileKinds));
        if (!files.length) return;
        $('#mapLibraryStatus').innerHTML = notice('', `Reading what ${listed(files.map((file) => file.name))} ${files.length === 1 ? 'says' : 'say'} of ${files.length === 1 ? 'itself' : 'themselves'}…`);
        await describeKept(files);
        $('#mapLibraryStatus').innerHTML = notice('ok', `${listed(files.map((file) => file.name))} ${files.length === 1 ? 'is' : 'are'} kept on this computer, marked as yours.`);
        await refreshLibrary();
        if (!state.place) {
            await holdStored(files.map((file) => file.id));
            showManageMaps(false);
            await readFromFile({ choose: false });
        }
    } catch (error) {
        $('#mapLibraryStatus').innerHTML = notice('error', error.message);
        await refreshLibrary();
    }
});
// A link from any of the servers listed, Geofabrik's too: which one is read from the link. Each server's downloads open
// in the browser, to find a file and copy its link; what each offers is said on hovering it.
$('#mapServerLinks').innerHTML = eitherOf(mapServers.map((server) => `<button class="link" type="button" data-server="${server.id}" title="${escape(`${server.detail} Opens ${server.site} in your browser.`)}">${escape(server.name)} ↗</button>`));
$('#mapServerLinks').addEventListener('click', (event) => {
    const server = mapServers.find((item) => item.id === event.target.closest('[data-server]')?.dataset.server);
    if (server) openExternal(server.site, `${server.name}'s downloads`);
});
$('#mapLinkButton').addEventListener('click', async () => {
    let link;
    try { link = checkedMapLink($('#mapLinkInput').value); } catch (error) { $('#mapLibraryStatus').innerHTML = notice('error', error.message); return; }
    const server = mapServers.find((item) => item.name === link.server);
    const file = await downloadMap({ url: link.url, server: link.server, checksumUrl: checksumUrlOf(link.url), details: { serverId: server?.id }, into: '#sheetDownloadProgress' });
    if (file) { $('#mapLinkInput').value = ''; await refreshLibrary(); }
});
// A download into the file store, with a bar, a way to cancel, and what the file says of itself kept with it.
async function downloadMap({ url, server, checksumUrl, details, into = '#downloadProgress', status = '#mapLibraryStatus' }) {
    const progress = $(into);
    const downloadId = `download-${Date.now()}`;
    const name = decodeURIComponent(url.split('/').pop());
    state.download = { id: downloadId, started: performance.now(), name };
    progress.hidden = false;
    progress.innerHTML = `<li class="reading"><progress class="downloadBar" max="1000" value="0"></progress><span class="downloadText muted small">Downloading ${escape(name)} from ${escape(server)}…</span> <button class="link small" type="button" data-cancel-download>Cancel</button></li>`;
    progress.querySelector('[data-cancel-download]').addEventListener('click', () => call(api.cancelDownload(downloadId)).catch(() => {}));
    state.downloadInto = into;
    try {
        const { file } = await call(api.downloadFile(url, { server, checksumUrl, details, downloadId }));
        progress.innerHTML = `<li class="reading"><span class="muted small">Reading what ${escape(file.name)} says of itself…</span></li>`;
        await describeKept([file]);
        $(status).innerHTML = notice('ok', `${file.name} is downloaded from ${server} and kept on this computer${checksumUrl ? ', its checksum matched' : ''}.`);
        return { ...file, details: { ...file.details } };
    } catch (error) {
        // What arrived is kept: said, and listed under Manage maps to resume or discard.
        await refreshLibrary();
        const kept = state.partials.some((partial) => partial.url === url);
        $(status).innerHTML = notice(/cancelled/.test(error.message) ? 'warning' : 'error', `${error.message}${kept ? `${/[.!?]$/.test(error.message) ? '' : '.'} What arrived is kept: downloading it again continues from there, or Manage maps can resume or discard it.` : ''}`);
        return null;
    } finally {
        state.download = null;
        progress.hidden = true;
        progress.innerHTML = '';
    }
}
function heardDownload(progress) {
    if (progress?.stage !== 'download' || progress.downloadId !== state.download?.id) return;
    const box = $(state.downloadInto ?? '#downloadProgress');
    const bar = box?.querySelector('.downloadBar');
    const text = box?.querySelector('.downloadText');
    if (!bar || !text) return;
    const seconds = Math.round((performance.now() - state.download.started) / 1000);
    const share = progress.total ? progress.done / progress.total : null;
    if (share !== null) bar.value = Math.round(share * 1000); else bar.removeAttribute('value');
    // The time left follows the speed of what is fetched now, not of what was already there when it was continued.
    const resumedFrom = progress.resumedFrom ?? 0;
    const fetched = progress.total ? (progress.done - resumedFrom) / (progress.total - resumedFrom) : null;
    const left = fetched > 0.02 && seconds > 2 ? Math.round(seconds * (1 - fetched) / fetched) : null;
    text.textContent = `Downloading ${state.download.name}: ${number(progress.done / 1048576)}${progress.total ? ` of ${number(progress.total / 1048576)}` : ''} MB${resumedFrom ? ` (continued from ${number(resumedFrom / 1048576)} MB)` : ''}, ${seconds} s${left !== null ? `, about ${left} s to go` : ''}`;
}
async function openExternal(url, name) {
    try {
        if (!api?.openLink) throw new Error('unavailable');
        await call(api.openLink(url));
        toast(`${name} are open in your browser.`);
    } catch {
        try { await navigator.clipboard.writeText(url); toast(`This Konjugate cannot open a browser: the address of ${name} is copied, to paste in yours.`); } catch { toast(`Open this in your browser: ${url}`); }
    }
}
// The sheet over the steps: opened from the step's Manage maps, closed with Done or Escape.
function showManageMaps(open) {
    $('#manageMaps').hidden = !open;
    $('#panel').classList.toggle('sheetOpen', open);
    if (open) { $('#panel').scrollTop = 0; refreshLibrary(); renderCacheSummary(); $('#manageMapsDone').focus(); }
}
$('#manageMapsButton').addEventListener('click', () => showManageMaps(true));
$('#manageMapsDone').addEventListener('click', () => showManageMaps(false));

// ---- where the area's roads come from: proposed ------------------------------------------------------------------
// Worked out again as the area changes (the place, how far around it, the road level), the maps kept, or the files in
// hand: which of Geofabrik's extracts cover it (its index, kept a week), how large those not kept are (asked of the
// server), and from that the proposal. Change lists the others.
const geofabrik = mapServers.find((server) => server.indexUrl);
const bboxKey = (bbox) => ['south', 'west', 'north', 'east'].map((side) => bbox[side].toFixed(3)).join(',');
async function coveringOf(bbox) {
    const key = bboxKey(bbox);
    if (state.covering?.key === key) return state.covering.answer;
    let answer = null;
    try {
        await call(api.fetchFile(importerId, 'mapIndex', geofabrik.indexUrl, 'geofabrik-index.json', { cache: 'use', maximumAgeDays: 7 }));
        const found = await call(api.runImport(importerId, { step: 'mapsCovering', bbox }));
        await call(api.clearFile(importerId, 'mapIndex'));
        if (!found.report?.errors?.length) answer = found.data;
    } catch { answer = null; }
    state.covering = { key, answer };
    return answer;
}
async function sizesOf(maps) {
    for (const map of maps) {
        if (state.sizes[map.url] !== undefined) continue;
        try { state.sizes[map.url] = (await call(api.fileSize(map.url))).bytes; } catch { state.sizes[map.url] = null; }
    }
}
let sourceTimer = null;
function updateSource() {
    clearTimeout(sourceTimer);
    sourceTimer = setTimeout(workOutSource, 350);
}
async function workOutSource() {
    if (!state.place || !state.bbox) return;
    const ticket = (state.sourceTicket ?? 0) + 1;
    state.sourceTicket = ticket;
    const { width, height } = spanOf(state.bbox);
    const across = Math.max(width, height);
    const level = $('#roadLevelSelect').value === 'city' ? 'city' : 'major';
    const serverLimit = level === 'city' ? maximumCityKilometres : maximumSpanKilometres;
    const store = Boolean(api?.storedFiles);
    let covering = null;
    if (store) {
        renderSource({ kind: 'working' });
        covering = await coveringOf(state.bbox);
        if (covering?.maps?.length) await sizesOf(covering.maps.filter((map) => !keptAs(state.library, map)));
    }
    if (ticket !== state.sourceTicket) return;
    state.proposal = proposeSource({ bbox: state.bbox, across, level, serverLimit, kept: store ? state.library : [], covering, sizes: state.sizes });
    renderSource(state.proposal);
}
const sourceNames = (list) => listed(list.map((item) => (item.details ? mapTitle(item) : `${item.name}${item.parent ? `, ${item.parent}` : ''}`)));
function renderSource(proposal) {
    const choice = state.sourceChoice && proposal.alternatives?.includes(state.sourceChoice) ? state.sourceChoice : proposal.kind;
    const shown = { server: $('#fetchButton'), kept: $('#extractHereButton'), hand: $('#extractHereButton'), download: $('#downloadLoadButton') };
    // Files in hand (read before, or chosen under Manage maps) are what Load roads reads, whatever is proposed.
    const kind = state.extractFile && choice !== 'server' && choice !== 'download' ? 'hand' : choice;
    for (const button of ['#fetchButton', '#extractHereButton', '#downloadLoadButton']) $(button).hidden = shown[kind] !== $(button);
    const dates = (files) => files.map((file) => file.details?.dataDate).filter(Boolean).sort();
    let text = '';
    if (kind === 'working') text = '<span class="muted">Looking for the maps that cover it…</span>';
    else if (kind === 'hand') text = `From ${escape(state.extractFile.name)}`;
    else if (kind === 'kept') {
        // Proposed, the maps that cover it; chosen instead, every kept map that reaches it.
        const files = proposal.kind === 'kept' ? proposal.use : proposal.overlapping;
        text = `From your map${files.length === 1 ? '' : 's'}: ${escape(sourceNames(files))}${dates(files).length ? ` (OpenStreetMap as of ${dayOfDate(dates(files)[0])})` : ''}`;
    }
    else if (kind === 'download') text = `From Geofabrik: ${escape(sourceNames(proposal.download))}${proposal.use.length ? `, with your ${escape(sourceNames(proposal.use))}` : ''}<br><span class="muted small">${proposal.bytes ? `${bytesText(proposal.bytes)}, ` : ''}downloaded once and kept</span>`;
    else if (kind === 'server') text = 'From OpenStreetMap\'s server';
    else text = '<span class="danger">No way to these roads yet</span>';
    $('#sourceText').innerHTML = text;
    $('#sourceWhy').textContent = kind === proposal.kind ? proposal.why ?? '' : kind === 'hand' ? 'The map files in hand, read before or chosen under Manage maps.' : 'Chosen instead of what was proposed.';
    $('#changeSourceButton').hidden = kind === 'working' || !proposal.alternatives?.length;
    $('#extractHereButton').textContent = 'Load roads';
    renderSourceChoices(proposal, kind);
}
const choiceText = {
    server: () => ['From OpenStreetMap\'s server', 'Asked for this area now; slow for a large one.'],
    // Offered when they do not cover it all, or when which maps do is not known: said which.
    kept: (proposal) => [`From your map${proposal.overlapping.length === 1 ? '' : 's'}: ${sourceNames(proposal.overlapping)}`, proposal.download.length
        ? `Part of this area only: ${sourceNames(proposal.download)} ${proposal.download.length === 1 ? 'is' : 'are'} not kept.`
        : 'Whether they hold all of this area is not known: Geofabrik\'s index of maps could not be read.'],
    download: (proposal) => [`Download from Geofabrik: ${sourceNames(proposal.download)}`, `${proposal.bytes ? `${bytesText(proposal.bytes)}, ` : ''}kept on this computer.`],
    file: () => ['A file of yours…', 'A .osm.pbf file from your disk, copied in and kept.']
};
function renderSourceChoices(proposal, kind) {
    const list = $('#sourceChoices');
    const others = [...new Set([proposal.kind, ...(proposal.alternatives ?? [])])].filter((item) => item !== kind && item !== 'none' && choiceText[item]);
    list.innerHTML = others.map((item) => { const [title, detail] = choiceText[item](proposal); return `<li><button class="link" type="button" data-source="${item}">${escape(title)}</button><span class="muted small">${escape(detail)}</span></li>`; }).join('');
    list.querySelectorAll('[data-source]').forEach((button) => button.addEventListener('click', async () => {
        list.hidden = true;
        $('#changeSourceButton').setAttribute('aria-expanded', 'false');
        if (button.dataset.source === 'file') { await addFileForArea(); return; }
        if (button.dataset.source === 'kept') state.extractFile = null;
        state.sourceChoice = button.dataset.source;
        renderSource(state.proposal);
    }));
}
$('#changeSourceButton').addEventListener('click', () => {
    const list = $('#sourceChoices');
    list.hidden = !list.hidden;
    $('#changeSourceButton').setAttribute('aria-expanded', String(!list.hidden));
});
async function addFileForArea() {
    try {
        const { files } = await call(api.storeFiles({}, mapFileKinds));
        if (!files.length) return;
        await describeKept(files);
        await refreshLibrary();
        await holdStored(files.map((file) => file.id));
        renderSource(state.proposal);
    } catch (error) {
        $('#regionStatus').innerHTML = notice('error', error.message);
    }
}
// Load roads from the maps in hand or the kept maps proposed.
$('#extractHereButton').addEventListener('click', async () => {
    const choice = state.sourceChoice ?? state.proposal?.kind;
    if (!state.extractFile) {
        const files = choice === 'kept' && state.sourceChoice === 'kept' ? state.proposal.overlapping : state.proposal?.use ?? [];
        if (!files.length) { showManageMaps(true); return; }
        try { await holdStored(files.map((file) => file.id)); } catch (error) { $('#regionStatus').innerHTML = notice('error', error.message); return; }
    }
    await readFromFile({ choose: false });
});
// Download and load: the maps not kept downloaded one by one, with the kept ones read with them.
async function downloadAndLoad() {
    const proposal = state.proposal;
    if (!proposal?.download?.length) return;
    const fresh = [];
    for (const map of proposal.download) {
        const file = await downloadMap({ url: map.url, server: geofabrik.name, checksumUrl: map.checksumUrl, details: { region: map.name, ...(map.parent ? { parent: map.parent } : {}), serverId: geofabrik.id, indexId: map.id }, status: '#regionStatus' });
        if (!file) return;
        fresh.push(file);
    }
    await refreshLibrary();
    await holdStored([...proposal.use.map((file) => file.id), ...fresh.map((file) => file.id)]);
    state.sourceChoice = null;
    await readFromFile({ choose: false });
}
$('#downloadLoadButton').addEventListener('click', downloadAndLoad);
refreshLibrary();
// ---- the network: pins and links ----------------------------------------------------------------------

function resetNetwork() {
    state.pins = [];
    state.links = [];
    state.dismissed.clear();
    setSelection([]);
    history.past = [];
    history.future = [];
    renderHistoryButtons();
    state.built = null;
    state.scenario = null;
    state.ranking = null;
    state.runs = [];
    state.compareWith = undefined;
    map.setFlows(null);
    $('#buildResult').innerHTML = '';
    $('#buildStatus').innerHTML = '';
}

// A pin is far from the roads when its access leg is long: its legs are estimates more than routes.
const farMetres = 2000;
function snapOf(pin) {
    const snapped = state.router?.snap(pin);
    return snapped ? snapped.metres : null;
}

// Everything that follows a change to the network: links suggested and routed again (only the legs whose ends moved),
// the map, the lists and the card redrawn and the model marked out of date (and rebuilt, when kept in step).
function networkChanged({ rebuild = true } = {}) {
    // The candidates named in the New site tab follow the map.
    renderSiteHint();
    if (state.router) {
        state.links = suggestLinks(state.pins, state.links, state.router, state.dismissed);
        const started = performance.now();
        state.lastRouted = { legs: routeLinks(state.pins, state.links, state.router, state.lines), milliseconds: performance.now() - started };
    }
    renderNetwork();
    updateStepSummaries();
    keepSessionSoon();
    const errors = networkProblems(state.pins, state.links, state.vehicles, state.categories, state.holidays).filter((problem) => problem.level === 'error');
    $('#buildButton').disabled = state.busy || errors.length > 0 || !state.pins.length;
    $('#buildStatus').innerHTML = errors.length && state.pins.length ? notice('warning', 'Resolve what Network lists to build a model.') : '';
    if (state.built) {
        $('#buildStatus').innerHTML += notice('warning', 'The model no longer matches the network.');
        // Counted, so a rebuild queued behind other work runs only if something changed after the last build began.
        state.edits = (state.edits ?? 0) + 1;
        if (rebuild && $('#keepInStep').checked && !errors.length) {
            clearTimeout(state.rebuildTimer);
            state.rebuildTimer = setTimeout(() => build({ focus: false }), 600);
        }
    }
}

const legHow = (leg, mode = 'road') => (mode !== 'road' ? `along the ${modes[mode].noun}` : ({ routed: 'over the roads', local: 'by local streets (the sites are close)', 'straight-line': 'as a straight-line estimate (no road route found)' })[leg.basis] ?? '');
// A link's leg as the model times it: by rail or by water, at least its length at its slowest vehicle's top speed (the
// lines are timed faster than any train or barge, so the vehicles decide), as the builder takes it (regionModel.mjs,
// laneTiming). By road, as routed.
const timedLeg = (link) => {
    const leg = link.leg;
    if (!leg || leg.problem || linkMode(link) === 'road') return leg;
    const speeds = linkVehicles(link).map((item) => Number(typeNamed(item.type)?.fields.speed.value)).filter((speed) => speed > 0);
    return speeds.length ? { ...leg, hours: Math.max(leg.hours, leg.kilometres / Math.min(...speeds)) } : leg;
};
// A link's leg in words: its length and time, or why a link by rail or by water could not be routed.
const legText = (link) => {
    const leg = timedLeg(link);
    if (!leg) return 'Not routed yet.';
    if (leg.problem) return modeLegProblem(leg, linkMode(link), pinById(link.from)?.name, pinById(link.to)?.name);
    const mode = linkMode(link);
    return `${number(leg.kilometres, 1)} km, ${number(leg.hours, 1)} h ${legHow(leg, mode)}${mode === 'road' ? '' : ` at the ${typeNamed(linkVehicles(link)[0]?.type)?.name.toLowerCase() ?? 'vehicle'}'s speed`}.`;
};

function renderNetwork() {
    const problems = networkProblems(state.pins, state.links, state.vehicles, state.categories, state.holidays);
    const troubled = new Set(problems.filter((problem) => problem.level === 'error').flatMap((problem) => problem.pins));
    const adopted = new Set(state.pins.map((pin) => pin.candidate?.id).filter(Boolean));
    const roleOfGroup = { ports: 'port', zones: 'warehouse', towns: 'customerArea' };
    const suggestions = Object.entries(state.suggestions).flatMap(([source, found]) => (found.candidates?.[sources[source].group] ?? [])
        .filter((candidate) => !adopted.has(candidate.id))
        .map((candidate) => ({ id: candidate.id, role: roleOfGroup[sources[source].group], name: candidate.name, lat: candidate.lat, lon: candidate.lon, kept: false })));
    map.setSites([
        ...suggestions,
        ...state.pins.map((pin) => {
            const metres = snapOf(pin);
            const far = !state.router ? null : metres === null ? 'too far from any road: its legs are straight-line estimates' : metres > farMetres ? `${number(metres / 1000, 1)} km from the nearest road` : null;
            return { id: pin.id, role: pin.role, name: pin.name, lat: pin.lat, lon: pin.lon, kept: true, problem: troubled.has(pin.id), far, candidate: isCandidate(pin) };
        })
    ]);
    const unused = new Set((state.built?.unusedLinks ?? []).map((item) => `${item.from}>${item.to}`));
    // The legend names only what is on the map.
    $('#legendSuggestedLink').hidden = !state.links.some((link) => link.basis !== 'user');
    $('#legendYourLink').hidden = !state.links.some((link) => link.basis === 'user');
    $('#legendRail').hidden = !state.links.some((link) => linkMode(link) === 'rail');
    $('#legendWater').hidden = !state.links.some((link) => linkMode(link) === 'water');
    $('#legendSuggestion').hidden = !suggestions.length;
    map.setLinks(state.links.map((link) => {
        const from = pinById(link.from);
        const to = pinById(link.to);
        const leg = link.leg;
        return {
            id: link.id, from: link.from, to: link.to, basis: link.basis, points: leg?.path?.points ?? null, mode: linkMode(link), problem: Boolean(leg?.problem),
            unused: Boolean(from && to && unused.has(`${from.name}>${to.name}`)),
            title: leg?.problem ? legText(link) : leg ? `${number(leg.kilometres, 1)} km, ${number(timedLeg(link).hours, 1)} h ${legHow(leg, linkMode(link))}; ${link.basis === 'user' ? 'your link' : 'suggested'}${vehicleWords(link)}` : ''
        };
    }));
    map.setSelected(state.selection);
    renderNetworkStatus(problems);
    showPortSettings();
    renderPinList(troubled);
    renderCard();
    renderPopover();
    renderVehicles();
    renderTravelTimes();
    renderMarks();
}

// Beside what is selected on the map: its name, to rename it there, and Delete.
function renderPopover() {
    const popover = $('#pinPopover');
    const pin = state.selected?.kind === 'pin' ? pinById(state.selected.id) : null;
    const link = state.selected?.kind === 'link' ? state.links.find((item) => item.id === state.selected.id) : null;
    // Not while placing pins: it would sit where the next one goes.
    popover.hidden = (!pin && !link) || Boolean(map.addKind);
    if (popover.hidden) return;
    const name = $('#popoverName');
    const several = state.selection.length > 1;
    name.hidden = !pin || several;
    if (pin && document.activeElement !== name) name.value = pin.name;
    $('#popoverRole').textContent = several ? `${state.selection.length} selected` : pin ? roles[pin.role].label : `${pinById(link.from)?.name ?? ''} → ${pinById(link.to)?.name ?? ''}`;
    popover.dataset.for = state.selected.id;
    placePopover();
}

function placePopover() {
    const popover = $('#pinPopover');
    if (popover.hidden || !state.selected) return;
    const pin = state.selected.kind === 'pin' ? pinById(state.selected.id) : null;
    const link = state.selected.kind === 'link' ? state.links.find((item) => item.id === state.selected.id) : null;
    const at = pin ?? (link && pinById(link.to));
    const screen = at ? map.toScreen(at.lat, at.lon) : null;
    if (!screen) { popover.hidden = true; return; }
    // Placed within the map area (an SVG has no offsetTop: measured from both rectangles instead).
    const area = $('.mapArea').getBoundingClientRect();
    const rect = $('#map').getBoundingClientRect();
    const [width, height] = [popover.offsetWidth, popover.offsetHeight];
    const clamp = ({ x, y }) => ({ x: Math.max(4, Math.min(rect.width - width - 4, x)), y: Math.max(4, Math.min(rect.height - height - 4, y)) });
    // Where it may go, in order of preference: above and to the right of the site, as before, then the other corners
    // and the sides. It takes the first that covers no other site (and never the site itself or its link handle, up
    // and to its right), else the one that covers fewest.
    const candidates = [
        { x: screen.x + 16, y: screen.y - height - 14 }, { x: screen.x - width - 16, y: screen.y - height - 14 },
        { x: screen.x + 16, y: screen.y + 14 }, { x: screen.x - width - 16, y: screen.y + 14 },
        { x: screen.x + 22, y: screen.y - height / 2 }, { x: screen.x - width - 22, y: screen.y - height / 2 }
    ].map(clamp);
    const others = state.pins.filter((other) => other !== at).map((other) => map.toScreen(other.lat, other.lon))
        .filter((point) => point && point.x > -20 && point.y > -20 && point.x < rect.width + 20 && point.y < rect.height + 20);
    const covers = (box, point, margin) => point.x > box.x - margin && point.x < box.x + width + margin && point.y > box.y - margin && point.y < box.y + height + margin;
    const own = [screen, { x: screen.x + 13, y: screen.y - 13 }];
    const cost = (box) => (own.some((point) => covers(box, point, 6)) ? 1000 : 0) + others.filter((point) => covers(box, point, 8)).length;
    const best = candidates.reduce((chosen, box) => (cost(box) < cost(chosen) ? box : chosen));
    popover.style.left = `${rect.left - area.left + best.x}px`;
    popover.style.top = `${rect.top - area.top + best.y}px`;
}

$('#popoverName').addEventListener('change', () => {
    const pin = state.selected?.kind === 'pin' ? pinById(state.selected.id) : null;
    if (pin) renamePin(pin, $('#popoverName').value);
});
// Enter keeps the new name; Escape puts the old one back. Either way the keyboard goes back to the map.
$('#popoverName').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        const pin = state.selected?.kind === 'pin' ? pinById(state.selected.id) : null;
        if (pin) $('#popoverName').value = pin.name;
    }
    if (event.key === 'Enter' || event.key === 'Escape') { event.stopPropagation(); $('#popoverName').blur(); }
});
$('#popoverDelete').addEventListener('click', () => deleteSelected());

function renderPinList(troubled) {
    const counts = Object.fromEntries(roleIds.map((role) => [role, state.pins.filter((pin) => pin.role === role).length]));
    const shown = ['all', ...roleIds.filter((role) => counts[role])];
    if (!shown.includes(state.listRole)) state.listRole = 'all';
    $('#roleTabs').innerHTML = shown.map((role) => `<button type="button" role="tab" data-role="${role}" class="${state.listRole === role ? 'active' : ''}">${role === 'all' ? 'All' : roles[role].label} <span class="count" data-count="${role}">${role === 'all' ? state.pins.length : counts[role]}</span></button>`).join('');
    $('#roleTabs').hidden = !state.pins.length;
    $('#roleTabs').querySelectorAll('button').forEach((button) => button.addEventListener('click', () => { state.listRole = button.dataset.role; renderNetwork(); }));
    const listed = state.pins.filter((pin) => state.listRole === 'all' || pin.role === state.listRole);
    $('#pinList').innerHTML = listed.map((pin) => {
        const into = state.links.filter((link) => link.to === pin.id).map((link) => pinById(link.from)?.name).filter(Boolean);
        const first = roles[pin.role].fields[0];
        const field = pin.fields[first.key];
        const figure = field?.value !== null && field?.value !== undefined ? `${number(shownValue(first, field))} ${shownUnit(first)}${field.basis === 'assumed' ? ' (assumed)' : ''}` : '';
        return `<li data-id="${escape(pin.id)}" class="${state.selection.some((item) => item.id === pin.id) ? 'selected' : ''}${troubled.has(pin.id) ? ' problem' : ''}">
            <i class="swatch ${pin.role}"></i><span class="name" title="${escape(pin.name)}">${escape(pin.name)}</span><span class="muted small">${escape(figure)}</span>
            <span class="detail">${escape(roles[pin.role].label)}${into.length ? ` · from ${into.join(', ')}` : ''}${pin.basis === 'sourced' ? ' · from OpenStreetMap' : ''}</span>
        </li>`;
    }).join('');
    $('#pinList').querySelectorAll('li').forEach((row) => {
        row.addEventListener('click', (event) => select({ kind: 'pin', id: row.dataset.id }, { adding: addsToSelection(event, keys) }));
        row.addEventListener('dblclick', () => rename(row.dataset.id));
        row.addEventListener('mouseenter', () => map.setHighlight(row.dataset.id));
        row.addEventListener('mouseleave', () => map.setHighlight(null));
    });
}

// A pin or link clicked: selected alone, or (with Shift, Cmd or Ctrl) added to the selection, or taken out of it. While
// a link is being drawn from the menu (Link to...), the pin clicked is where it goes.
// The Network step's status: for a network not yet begun, the steps to take, ticked off as they are done (no errors for
// what a newcomer has not had the chance to do yet); then what stops a build, and what to know.
function renderNetworkStatus(problems) {
    const has = (kind) => state.pins.some((pin) => kindOf(pin.role) === kind);
    const steps = [
        ['source', 'Place where goods come from: a supplier (1) or a port (2).'],
        ['warehouse', 'Place a warehouse (3).'],
        ['demand', 'Place stores (4), dark stores (5) or customer areas (6). Links appear on their own.']
    ];
    const starting = steps.some(([kind]) => !has(kind));
    const missing = /^Place (a supplier|a warehouse|a store)/;
    $('#networkStatus').innerHTML = (starting && state.roads ? `<ol class="checklist">${steps.map(([kind, text]) => `<li class="${has(kind) ? 'done' : ''}">${escape(text)}</li>`).join('')}</ol>` : '')
        + problems.filter((problem) => !(starting && missing.test(problem.text))).map((problem) => notice(problem.level, problem.text)).join('');
    const errors = problems.filter((problem) => problem.level === 'error');
    $('#buildButton').title = errors.length ? `Not yet: ${errors[0].text}` : 'Build the model from the network (it opens in the canvas)';
}

function select(selected, { adding = false } = {}) {
    if (state.linkFrom && selected?.kind === 'pin') {
        const from = state.linkFrom;
        stopLinking();
        // That click finished the link: the next one on this pin is not the second of a double click.
        map.lastClick = null;
        if (from !== selected.id) drawLink(from, selected.id);
        return;
    }
    stopLinking();
    if (adding && selected) {
        const has = state.selection.some((item) => item.kind === selected.kind && item.id === selected.id);
        setSelection(has ? state.selection.filter((item) => !(item.kind === selected.kind && item.id === selected.id)) : [...state.selection, selected]);
    } else {
        setSelection(selected ? [selected] : []);
    }
    renderNetwork();
}

// Every pin in a box drawn on the map with Shift.
function selectArea(bounds, { adding }) {
    const inside = state.pins.filter((pin) => pin.lat >= bounds.south && pin.lat <= bounds.north && pin.lon >= bounds.west && pin.lon <= bounds.east).map((pin) => ({ kind: 'pin', id: pin.id }));
    setSelection(adding ? [...state.selection, ...inside] : inside);
    renderNetwork();
}

function selectAll() {
    setSelection(state.pins.map((pin) => ({ kind: 'pin', id: pin.id })));
    renderNetwork();
}

// A maker's recipe, where it has none: the first category made from the second, assumed until chosen on its card.
function withRecipe(pin) {
    if (pin.role === 'maker' && !pin.recipe && defaultRecipe(state.categories)) pin.recipe = { ...defaultRecipe(state.categories), basis: 'assumed' };
    if (pin.role !== 'maker') delete pin.recipe;
    return pin;
}
function addPin(role, point) {
    checkpoint(`placing a ${roles[role].label.toLowerCase()}`);
    const pin = withRecipe(createPin(role, point, { pins: state.pins }));
    state.pins.push(pin);
    setSelection([{ kind: 'pin', id: pin.id }]);
    networkChanged();
}

function movePins(moves, { label = null, merge = false } = {}) {
    const pins = moves.map((move) => pinById(move.id)).filter(Boolean);
    if (!pins.length) return;
    checkpoint(label ?? `moving ${pins.length === 1 ? pins[0].name : `${pins.length} sites`}`, { merge });
    for (const move of moves) Object.assign(pinById(move.id) ?? {}, { lat: move.lat, lon: move.lon });
    networkChanged();
}

// The selected pins moved a few pixels with the arrow keys (Shift: further).
function nudge(dx, dy, far) {
    const pins = selectedPins();
    if (!pins.length) return;
    const kilometres = map.unit() * (far ? 50 : 8);
    const moves = pins.map((pin) => ({ id: pin.id, lat: pin.lat - dy * kilometres / 111.32, lon: pin.lon + dx * kilometres / (111.32 * Math.cos(pin.lat * Math.PI / 180)) }));
    movePins(moves, { label: `moving ${pins.length === 1 ? pins[0].name : `${pins.length} sites`}`, merge: true });
}

// Copies of the selected pins beside them, with their figures, as the user's own sites; selected, to be moved.
function duplicateSelected() {
    const pins = selectedPins();
    if (!pins.length) return;
    checkpoint(`duplicating ${pins.length === 1 ? pins[0].name : `${pins.length} sites`}`);
    const offset = map.unit() * 24;
    const copies = pins.map((pin) => {
        const copy = createPin(pin.role, { lat: pin.lat - offset / 111.32, lon: pin.lon + offset / (111.32 * Math.cos(pin.lat * Math.PI / 180)) }, {
            pins: state.pins, name: copyName(pin.name),
            fields: Object.fromEntries(Object.entries(pin.fields).filter(([, field]) => field.basis === 'user').map(([key, field]) => [key, field.value]))
        });
        state.pins.push(copy);
        return copy;
    });
    setSelection(copies.map((pin) => ({ kind: 'pin', id: pin.id })));
    networkChanged();
}
function copyName(name) {
    for (let index = 2; ; index += 1) {
        const candidate = `${name.replace(/ \(\d+\)$/, '')} (${index})`;
        if (!pinNamed(candidate)) return candidate;
    }
}

function rename(id) {
    stopLinking();
    setAddRole(null);
    setSelection([{ kind: 'pin', id }]);
    renderNetwork();
    $('#popoverName').focus();
    $('#popoverName').select();
}

// Link to...: the next pin clicked is where the link goes.
function startLinking(id) {
    state.linkFrom = id;
    $('#mapHint').hidden = false;
    $('#mapHint').textContent = `Click the site to link ${pinById(id)?.name} to. Escape to cancel.`;
}
function stopLinking() {
    if (!state.linkFrom) return;
    state.linkFrom = null;
    $('#mapHint').hidden = !map.addKind;
}

// What a pin keeps of the candidate it was adopted from: what the window shows and the scenarios use (the importer reads
// the rest again from the map data when it builds).
function slimCandidate(candidate) {
    const keep = ['id', 'name', 'lat', 'lon', 'areaSquareKilometres', 'commercial', 'anchorages', 'portwatch', 'chokepoints', 'floorAreaSquareMetres', 'floorAreaBasis', 'buildings', 'population', 'populationBasis', 'city'];
    const slim = Object.fromEntries(keep.filter((key) => candidate[key] !== undefined).map((key) => [key, candidate[key]]));
    if (candidate.activity) {
        const { importTonnesPerDay, containerCallsPerDay, from, to, shift } = candidate.activity;
        slim.activity = { importTonnesPerDay, containerCallsPerDay, from, to, ...(shift ? { shift } : {}) };
    }
    return slim;
}

function adoptCandidate(candidate, group) {
    if (state.pins.some((pin) => pin.candidate?.id === candidate.id)) return null;
    const pin = pinFromCandidate(slimCandidate(candidate), group, state.pins);
    // A town and a port of one name (Port Alder the port, Port Alder the town) are two sites.
    if (pinNamed(pin.name)) pin.name = `${pin.name} (${roles[pin.role].label.toLowerCase()})`;
    state.pins.push(pin);
    return pin;
}

// A suggestion clicked on the map, or adopted from the list: a pin with what was found there.
function adopt(candidateId) {
    for (const [source, found] of Object.entries(state.suggestions)) {
        const group = sources[source].group;
        const candidate = found.candidates?.[group]?.find((item) => item.id === candidateId);
        if (!candidate) continue;
        checkpoint(`adopting ${candidate.name}`);
        const pin = adoptCandidate(candidate, group);
        if (pin) setSelection([{ kind: 'pin', id: pin.id }]);
        networkChanged();
        renderSuggestions();
        return;
    }
}

// A link drawn by the user. Drawing into a site makes the links already suggested into it the user's too: the user is
// now choosing what supplies it, and the others are not taken away.
// A link that cannot be is refused where the user is looking (the map) and in the Network step.
function refuse(problem) {
    toast(problem);
    $('#networkStatus').insertAdjacentHTML('afterbegin', notice('error', problem));
}

function drawLink(fromId, toId, { record = true } = {}) {
    const problem = linkProblem(pinById(fromId), pinById(toId));
    if (problem) {
        refuse(problem);
        return;
    }
    if (record) checkpoint(`linking ${pinById(fromId).name} to ${pinById(toId).name}`);
    const id = linkId(fromId, toId);
    state.dismissed.delete(id);
    for (const link of state.links) if (link.to === toId) link.basis = 'user';
    const existing = state.links.find((link) => link.id === id);
    if (existing) existing.basis = 'user';
    else state.links.push({ id, from: fromId, to: toId, basis: 'user' });
    setSelection([{ kind: 'link', id }]);
    networkChanged();
}

// One end of a link dragged to another site.
function relink(id, end, pinId) {
    const link = state.links.find((item) => item.id === id);
    if (!link) return;
    const from = end === 'from' ? pinId : link.from;
    const to = end === 'to' ? pinId : link.to;
    if (from === link.from && to === link.to) return;
    const problem = linkProblem(pinById(from), pinById(to));
    if (problem) {
        refuse(problem);
        return;
    }
    checkpoint(`moving the link from ${pinById(link.from)?.name} to ${pinById(link.to)?.name}`);
    removeLink(link);
    drawLink(from, to, { record: false });
}

// A link made the user's (by changing it, or Make it mine), with the other links into its site, as drawing a link into a
// site does: else the site's other suggested links would be suggested away, a warehouse keeping only the link changed.
function keepLink(link) {
    for (const other of state.links) if (other.to === link.to) other.basis = 'user';
    link.basis = 'user';
}

function removeLink(link) {
    state.links = state.links.filter((item) => item !== link);
    // A suggested link the user took away is not suggested again; and the other links into its site are the user's now.
    state.dismissed.add(link.id);
    for (const other of state.links) if (other.to === link.to) other.basis = 'user';
}

function removePin(pin) {
    state.pins = state.pins.filter((item) => item !== pin);
    state.links = state.links.filter((link) => link.from !== pin.id && link.to !== pin.id);
    setSelection(state.selection.filter((item) => item.id !== pin.id));
}

// Everything selected deleted at once (a pin with its links), as one step to undo.
function deleteSelected() {
    const pins = selectedPins();
    const links = selectedLinks().filter((link) => !pins.some((pin) => pin.id === link.from || pin.id === link.to));
    if (!pins.length && !links.length) return;
    const what = pins.length + links.length > 1
        ? [pins.length ? `${pins.length} site${pins.length === 1 ? '' : 's'}` : '', links.length ? `${links.length} link${links.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')
        : pins.length ? pins[0].name : `the link from ${pinById(links[0].from)?.name} to ${pinById(links[0].to)?.name}`;
    checkpoint(`deleting ${what}`);
    for (const link of links) removeLink(link);
    for (const pin of pins) removePin(pin);
    setSelection([]);
    networkChanged();
    renderSuggestions();
    toast(`Deleted ${what}.`, { undoable: true });
}

// ---- the vehicles on the links -----------------------------------------------------------------------------------
// A link's kind for its vehicles (supply, store, dark store, customer area), and the vehicles it runs on.
const kindOfLink = (link) => linkKind(pinById(link.from)?.role, pinById(link.to)?.role);
const linkVehicles = (link) => vehiclesOf(link, kindOfLink(link), state.vehicles);
const typeNamed = (id) => state.vehicles.find((type) => type.id === id);
// May this type carry this link: anything to a warehouse; to a store or dark store only what may deliver to stores.
const typeAllowed = (type, link) => typeFits(type, kindOfLink(link), linkMode(link));
// "; on medium trucks" for a link's title on the map.
function vehicleWords(link) {
    const carried = linkVehicles(link);
    if (!carried.length) return kindOfLink(link) === 'customerArea' ? '; by a delivery service' : '';
    return `; on ${carried.map((item) => `${typeNamed(item.type)?.name.toLowerCase()}s`).join(' and ')}`;
}

// The links given carried by `typeId` (as their first type, keeping a second that differs), each made the user's: one
// step to undo. Links that carry no vehicles, or may not take that type, are left as they are and said so.
function carryBy(links, typeId) {
    const type = typeNamed(typeId);
    if (!type) return;
    const able = links.filter((link) => carriesVehicles(kindOfLink(link)) && typeAllowed(type, link));
    const left = links.length - able.length;
    if (!able.length) {
        refuse(links.length === 1 && carriesVehicles(kindOfLink(links[0])) ? `${type.name} may not deliver to stores: choose another vehicle.` : 'Deliveries to a customer area have no vehicles of their own.');
        return;
    }
    checkpoint(`carrying ${able.length === 1 ? `${pinById(able[0].from)?.name} → ${pinById(able[0].to)?.name}` : `${able.length} links`} by ${type.name.toLowerCase()}`);
    for (const link of able) {
        const second = linkVehicles(link)[1];
        link.vehicles = [{ type: typeId, fleet: null }, ...(second && second.type !== typeId ? [second] : [])];
        keepLink(link);
    }
    $('#selectionCard').dataset.for = '';
    networkChanged();
    toast(`${able.length === 1 ? 'The link is' : `${able.length} links are`} carried by ${type.name.toLowerCase()}s${left ? `; ${left} other${left === 1 ? '' : 's'} left as ${left === 1 ? 'it was' : 'they were'}` : ''}.`, { undoable: true });
}

// One of a link's vehicles changed on its card: its type, its fleet (empty: sized by the toolbox), added or taken off.
function changeLinkVehicles(link, change, label) {
    checkpoint(label, { merge: true });
    const carried = linkVehicles(link).map((item) => ({ ...item }));
    change(carried);
    link.vehicles = carried.slice(0, typesPerLink);
    keepLink(link);
    $('#selectionCard').dataset.for = '';
    networkChanged();
}

// The next type a link may take, for V: through the catalogue, wrapping round.
function cycleVehicles() {
    const links = selectedLinks().filter((link) => carriesVehicles(kindOfLink(link)));
    if (!links.length) { refuse('Select a link that runs on vehicles first: V gives it the next vehicle type.'); return; }
    const current = linkVehicles(links[0])[0]?.type;
    const allowed = state.vehicles.filter((type) => links.every((link) => typeAllowed(type, link)));
    if (!allowed.length) return;
    const next = allowed[(allowed.findIndex((type) => type.id === current) + 1) % allowed.length];
    carryBy(links, next.id);
}

// ---- how a link carries: by road, by rail or by water ------------------------------------------------------------
// Why a link may not go by `mode` now, or null: to a store it goes by road, and a mode whose lines are not loaded
// cannot be routed.
function modeRefusal(link, mode) {
    const kind = kindOfLink(link);
    if (!carriesVehicles(kind)) return 'Deliveries to a customer area have no vehicles of their own: they go by a delivery service.';
    if (modeProblem(mode, kind) || mode === 'road' || state.lines?.[mode]) return modeProblem(mode, kind);
    // Loaded, and none here; or not loaded at all.
    if (state.lines && mode in state.lines) return mode === 'rail' ? 'No railway is mapped in the area loaded.' : 'No waterway in the area loaded is marked as navigable for freight (by its CEMT class, or for ships).';
    return `No ${mode === 'rail' ? 'railways are' : 'navigable waterways are'} loaded for this area: load the area again to fetch them.`;
}
// The links given carried by `mode`, each made the user's, its vehicles its mode's (a freight train or a barge is added
// to the catalogue, its figures assumed, when it has none): one step to undo. Links that may not are left as they are,
// and said so.
function setLinkMode(links, mode) {
    const able = links.filter((link) => linkMode(link) !== mode && !modeRefusal(link, mode));
    if (!able.length) {
        const why = links.map((link) => modeRefusal(link, mode)).find(Boolean);
        if (why) refuse(why);
        // The card's choice back to the mode it has.
        $('#selectionCard').dataset.for = '';
        renderCard();
        return;
    }
    checkpoint(`carrying ${able.length === 1 ? `${pinById(able[0].from)?.name} → ${pinById(able[0].to)?.name}` : `${able.length} links`} by ${mode}`);
    const before = state.vehicles.length;
    state.vehicles = withModeType(state.vehicles, mode);
    const added = state.vehicles.length > before ? state.vehicles.at(-1) : null;
    for (const link of able) {
        if (mode === 'road') delete link.mode; else link.mode = mode;
        // Its vehicles were its old mode's: it takes its new mode's usual ones.
        delete link.vehicles;
        keepLink(link);
    }
    $('#selectionCard').dataset.for = '';
    networkChanged();
    if (added) renderVehicles();
    const left = links.length - able.length;
    toast(`${able.length === 1 ? 'The link goes' : `${able.length} links go`} by ${mode}${added ? `, on a ${added.name.toLowerCase()} added under Vehicles with assumed figures` : ''}${left ? `; ${left} other${left === 1 ? '' : 's'} left as ${left === 1 ? 'it was' : 'they were'}` : ''}.`, { undoable: true });
}
// The next mode the selected links may take, for M: road, rail, water, wrapping round.
function cycleModes() {
    const links = selectedLinks().filter((link) => carriesVehicles(kindOfLink(link)));
    if (!links.length) { refuse('Select a link that runs on vehicles first: M carries it by road, by rail or by water.'); return; }
    const current = modeIds.indexOf(linkMode(links[0]));
    for (let step = 1; step < modeIds.length; step += 1) {
        const mode = modeIds[(current + step) % modeIds.length];
        if (links.some((link) => !modeRefusal(link, mode))) { setLinkMode(links, mode); return; }
    }
    refuse(links.map((link) => modeRefusal(link, modeIds[(current + 1) % modeIds.length])).find(Boolean) ?? 'These links can go by road only.');
}
// A link's mode on its card: road, rail or water, each with why it may not be chosen when it may not.
function renderLinkMode(link) {
    if (!carriesVehicles(kindOfLink(link))) return '';
    const current = linkMode(link);
    return `<div class="field modeChoice" role="radiogroup" aria-label="Carried by"><span>By</span><span class="modes">${modeIds.map((mode) => {
        const why = mode === current ? null : modeRefusal(link, mode);
        return `<label title="${escape(why ?? `Carry it by ${mode} (M)`)}"><input type="radio" name="linkMode" data-link-mode value="${mode}" ${mode === current ? 'checked' : ''} ${why ? 'disabled' : ''}>${modes[mode].name}</label>`;
    }).join('')}</span></div>`;
}

// ---- the vehicle catalogue ------------------------------------------------------------------------------------------
// The types every link chooses from: each a card of its figures (each labelled assumed or yours), whether it may deliver
// to stores, and how many links run on it.
function renderVehicles() {
    const panel = $('#vehicleList');
    if (!panel) return;
    // Being typed in: keep the fields as they are.
    if (panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    const uses = (type) => state.links.filter((link) => linkVehicles(link).some((item) => item.type === type.id)).length;
    $('#vehiclesSummary').textContent = `${state.vehicles.length} type${state.vehicles.length === 1 ? '' : 's'}`;
    panel.innerHTML = state.vehicles.map((type) => `
        <li class="vehicle" data-type="${escape(type.id)}">
            <div class="row"><input type="text" data-vehicle-name value="${escape(type.name)}" aria-label="Name of the vehicle type"><span class="muted small">${uses(type) ? `on ${uses(type)} link${uses(type) === 1 ? '' : 's'}` : 'unused'}</span>
                <button class="link remove" type="button" data-vehicle-delete title="Delete this type" aria-label="Delete ${escape(type.name)}"${state.vehicles.length === 1 ? ' disabled' : ''}>✕</button></div>
            ${vehicleFields.map((field) => {
                const value = type.fields[field.key];
                return `<div class="field" title="${escape(field.detail)}"><label for="vehicle-${escape(type.id)}-${field.key}">${escape(field.label)}</label><span><input type="number" min="0" step="any" id="vehicle-${escape(type.id)}-${field.key}" data-vehicle-field="${field.key}" value="${shownValue(field, value)}">${moneyChoice(field, value, `data-vehicle-currency="${field.key}"`)} <span class="muted">${escape(shownUnit(field))}</span></span><span class="basis ${value.basis}">${escape(basisLabel[value.basis])}</span></div>`;
            }).join('')}
            <div class="field" title="A link carries only vehicles of its own mode: trucks by road, trains by rail, barges by water"><label for="vehicle-${escape(type.id)}-mode">Runs by</label><select id="vehicle-${escape(type.id)}-mode" data-vehicle-mode>${modeIds.map((mode) => `<option value="${mode}" ${typeMode(type) === mode ? 'selected' : ''}>${modes[mode].name}</option>`).join('')}</select></div>
            <label class="row small"><input type="checkbox" data-vehicle-stores ${type.toStores ? 'checked' : ''}${typeMode(type) === 'road' ? '' : ' disabled'}> May deliver to stores and dark stores</label>
            <label class="row small" title="Chilled and frozen goods go by refrigerated vehicles only; other goods by any"><input type="checkbox" data-vehicle-cold ${type.refrigerated ? 'checked' : ''}> Refrigerated</label>
            ${vehicleHoursRow(type)}
        </li>`).join('');
    panel.querySelectorAll('[data-type]').forEach((row) => {
        const type = state.vehicles.find((item) => item.id === row.dataset.type);
        row.querySelector('[data-vehicle-name]').addEventListener('change', (event) => {
            const name = event.target.value.trim();
            if (!name || name === type.name) { event.target.value = type.name; return; }
            if (state.vehicles.some((other) => other !== type && other.name === name)) { refuse(`There is already a vehicle type named ${name}.`); event.target.value = type.name; return; }
            checkpoint(`renaming the ${type.name.toLowerCase()}`);
            type.name = name;
            vehiclesChanged();
        });
        row.querySelectorAll('[data-vehicle-field]').forEach((input) => input.addEventListener('change', () => {
            checkpoint(`changing the ${type.name.toLowerCase()}'s ${vehicleFields.find((field) => field.key === input.dataset.vehicleField).label.toLowerCase()}`, { merge: true });
            setVehicleField(type, input.dataset.vehicleField, input.value);
            input.blur();
            vehiclesChanged();
        }));
        row.querySelectorAll('[data-vehicle-currency]').forEach((choice) => choice.addEventListener('change', () => {
            const key = choice.dataset.vehicleCurrency;
            checkpoint(`giving the ${type.name.toLowerCase()}'s ${vehicleFields.find((field) => field.key === key).label.toLowerCase()} in ${choice.value || state.currency}`);
            type.fields[key] = setMoneyCurrency(type.fields[key], choice.value);
            vehiclesChanged();
        }));
        row.querySelector('[data-vehicle-mode]').addEventListener('change', (event) => {
            const mode = event.target.value;
            checkpoint(`making the ${type.name.toLowerCase()} run by ${mode}`);
            if (mode === 'road') delete type.mode; else { type.mode = mode; type.toStores = false; }
            // The links it ran on take their own mode's usual vehicles.
            const left = state.links.filter((link) => (link.vehicles ?? []).some((item) => item.type === type.id) && linkMode(link) !== mode);
            for (const link of left) link.vehicles = link.vehicles.filter((item) => item.type !== type.id);
            vehiclesChanged();
            if (left.length) toast(`${left.length === 1 ? 'A link' : `${left.length} links`} it ran on ${left.length === 1 ? 'takes' : 'take'} ${left.length === 1 ? 'its' : 'their'} own mode's vehicles now.`, { undoable: true });
        });
        row.querySelector('[data-vehicle-stores]').addEventListener('change', (event) => {
            checkpoint(`${event.target.checked ? 'letting' : 'keeping'} the ${type.name.toLowerCase()} ${event.target.checked ? 'deliver to' : 'off'} stores`);
            type.toStores = event.target.checked;
            vehiclesChanged();
        });
        row.querySelector('[data-vehicle-cold]').addEventListener('change', (event) => {
            checkpoint(`making the ${type.name.toLowerCase()} ${event.target.checked ? 'refrigerated' : 'not refrigerated'}`);
            type.refrigerated = event.target.checked;
            vehiclesChanged();
        });
        row.querySelectorAll('[data-vehicle-hours]').forEach((input) => input.addEventListener('change', () => {
            checkpoint(`changing when the ${type.name.toLowerCase()} runs`, { merge: true });
            setVehicleHours(type, { [input.dataset.vehicleHours]: input.value });
            input.blur();
            vehiclesChanged();
        }));
        row.querySelectorAll('[data-vehicle-day]').forEach((box) => box.addEventListener('change', () => {
            checkpoint(`changing when the ${type.name.toLowerCase()} runs`, { merge: true });
            setVehicleHours(type, { day: Number(box.dataset.vehicleDay), on: box.checked });
            vehiclesChanged();
        }));
        row.querySelector('[data-vehicle-delete]').addEventListener('click', () => deleteVehicle(type));
    });
}
// The hours a vehicle type runs, in its row: from an hour to an hour (past midnight too) on the days ticked. Empty,
// every day: round the clock, as a large vehicle with two drivers who take turns does.
function vehicleHoursRow(type) {
    const hours = wholeCalendar(type.hours);
    const days = hours?.days ?? Array(7).fill(true);
    return `<div class="row small vehicleHours" title="When it is on the road: a link on it loads only in these hours (on two types, while either runs). Empty, every day: round the clock, as a large vehicle with two drivers who take turns. Small vehicles that deliver by day: 8 to 20.">Runs
        <span><input type="number" min="0" max="24" step="0.25" data-vehicle-hours="from" value="${hours && hours.from > 0 ? hours.from : ''}" placeholder="0" aria-label="${escape(type.name)} runs from, hour of the day"> to <input type="number" min="0" max="24" step="0.25" data-vehicle-hours="to" value="${hours && hours.to < 24 ? hours.to : ''}" placeholder="24" aria-label="${escape(type.name)} runs to, hour of the day"></span>
        <span class="days">${dayNames.map((name, index) => `<label title="${name}"><input type="checkbox" data-vehicle-day="${index}" ${days[index] ? 'checked' : ''} aria-label="${escape(type.name)} runs on ${name}">${name.slice(0, 2)}</label>`).join('')}</span>
        <span class="basis ${hours ? 'user' : 'assumed'}">${hours ? escape(describeCalendar(hours)) : 'round the clock'}</span></div>`;
}
function vehiclesChanged() {
    renderVehicles();
    $('#selectionCard').dataset.for = '';
    networkChanged();
}
function addVehicle() {
    checkpoint('adding a vehicle type');
    const type = createVehicle({}, state.vehicles);
    state.vehicles.push(type);
    $('#vehicles').open = true;
    vehiclesChanged();
    $(`#vehicleList [data-type="${type.id}"] [data-vehicle-name]`)?.select();
}
// A type deleted: the links that ran on it run on what their kind usually takes.
function deleteVehicle(type) {
    if (state.vehicles.length === 1) return;
    const on = state.links.filter((link) => linkVehicles(link).some((item) => item.type === type.id)).length;
    checkpoint(`deleting the ${type.name.toLowerCase()}`);
    state.vehicles = state.vehicles.filter((item) => item !== type);
    vehiclesChanged();
    toast(`Deleted the ${type.name.toLowerCase()}${on ? `: its ${on} link${on === 1 ? ' runs' : 's run'} on ${on === 1 ? 'its' : 'their'} usual vehicles now` : ''}.`, { undoable: true });
}
$('#addVehicleButton').addEventListener('click', addVehicle);
renderVehicles();

// ---- holidays and peaks ------------------------------------------------------------------------------------------------
// The network's calendar of dated events (lib/holidays.mjs): a list to add to, change and delete from, as the vehicle
// types and the categories are. Every figure is the user's.
// What the network's money is in: the user's word for it, written beside every sum; the exchange rates (the user's,
// and the ECB's reference rates when fetched); and the currency the results are shown in (lib/money.mjs).
const shownMoney = () => moneyView({ currency: state.currency, showIn: state.showIn, rates: state.rates });
function renderMoney() {
    const input = $('#currencyInput');
    if (!input) return;
    if (document.activeElement !== input) input.value = state.currency;
    const money = shownMoney();
    $('#moneySummary').textContent = state.currency ? `in ${state.currency}${money.converted ? `, shown in ${money.label}` : ''}` : 'no currency given';
    // The currencies the results may be shown in: the network's own, and each a chain of rates joins to it; one asked
    // for that no rate reaches any more stays, with why it is not shown.
    const home = currencyCode(state.currency);
    const codes = currenciesFor(state.currency, state.rates).filter((code) => code !== home);
    if (state.showIn && !codes.includes(state.showIn) && state.showIn !== home) codes.push(state.showIn);
    $('#showInSelect').innerHTML = `<option value="">${escape(state.currency ? `the network's money (${state.currency})` : 'the network\'s money')}</option>${codes.map((code) => `<option value="${escape(code)}">${escape(code)}</option>`).join('')}`;
    $('#showInSelect').value = state.showIn && state.showIn !== home ? state.showIn : '';
    $('#moneyNote').innerHTML = money.problem ? notice('warning', money.problem) : money.converted ? `<p class="small">${escape(money.note)}</p>` : '';
    // The user's rates, each a row to change; the ECB's, one line for them all.
    const own = state.rates.map((rate, index) => ({ rate, index })).filter(({ rate }) => rate.source !== 'ECB');
    const ecb = state.rates.filter((rate) => rate.source === 'ECB');
    $('#rateList').innerHTML = own.map(({ rate, index }) => `<li data-rate="${index}">1 <input type="text" maxlength="3" data-rate-field="from" value="${escape(rate.from ?? '')}" aria-label="From currency"> = <input type="number" min="0" step="any" data-rate-field="rate" value="${rate.rate ?? ''}" aria-label="Rate"> <input type="text" maxlength="3" data-rate-field="to" value="${escape(rate.to ?? '')}" aria-label="To currency"><input type="date" data-rate-field="date" value="${escape(rate.date ?? '')}" aria-label="The rate's date"><span class="basis user">yours</span><span class="spacer"></span><button class="link remove" type="button" data-rate-delete title="Delete this rate" aria-label="Delete this rate">✕</button></li>`).join('')
        + (ecb.length ? `<li data-ecb><span>The ECB's reference rates of ${escape(rateSource([ecb[0]], 'EUR').replace(/^the ECB's reference rate of /, ''))}: one euro in ${ecb.length} currencies</span><span class="basis sourced">sourced</span><span class="spacer"></span><button class="link remove" type="button" data-rate-delete-ecb title="Delete the ECB's rates" aria-label="Delete the ECB's rates">✕</button></li>` : '');
    // And what the goods are counted in.
    if ($('#goodsUnitSelect')) $('#goodsUnitSelect').value = state.goodsUnit;
    if ($('#goodsSummary')) $('#goodsSummary').textContent = `in ${state.goodsUnit === 'TEU' ? 'TEU' : 'pallets'}`;
}
// A figure on a card or a list in the network's unit: an assumed one said in it (a tenth as many TEU as pallets, a price
// ten times as much), one the user gave as they gave it; and a field's unit in it, where the field counts goods.
// (Declared, not assigned: the lists are drawn as the window loads, before this line is reached.)
function shownValue(field, value) { return value?.basis === 'assumed' ? assumedInGoods(field, value.value, state.goodsUnit) : value?.value; }
function shownUnit(field) { return field.goods ? inGoods(field.unit, state.goodsUnit) : field.unit; }
// The currency a money field of the user's is given in, as a choice beside it: the network's own, or any a chain of
// rates joins to it; beside a figure of the user's only. None while there are no rates; one given in a currency no rate
// reaches any more stays, so the build can say why it is refused. `attribute` marks the select for its list's handler.
function moneyChoice(field, value, attribute) {
    if (!field.money) return '';
    const home = currencyCode(state.currency);
    const own = currencyCode(value?.currency);
    const codes = currenciesFor(state.currency, state.rates);
    const mine = value?.basis === 'user';
    // Beside a figure of the user's only: an assumed placeholder is in no currency, and an empty field has no figure.
    if (!own && (codes.length < 2 || !mine)) return '';
    const options = [...new Set([...(home ? [home] : []), ...codes, ...(own ? [own] : [])])];
    const title = mine ? 'The currency this figure is in: converted into the network\'s money when the model is built, at the rate under Money' : 'Give a figure of your own to give it in another currency';
    return `<select class="moneyIn" ${attribute} aria-label="Currency of ${escape(field.label.toLowerCase())}" title="${escape(title)}"${mine ? '' : ' disabled'}>${home ? '' : '<option value="">as the network\'s</option>'}${options.map((code) => `<option value="${code === home ? '' : escape(code)}"${(own ?? home) === code ? ' selected' : ''}>${escape(code)}</option>`).join('')}</select>`;
}
// The currency the results are shown in changed: drawn again, nothing else. It is for the eye only, so it is no change
// to the network (and does not rebuild a model kept in step, which would clear the result being read).
function moneyShownChanged() {
    renderMoney();
    if (state.scenario || state.ranking || state.siteComparison) renderScenarioResult();
    keepSessionSoon();
}
// The rates, or the network's currency, changed: the Money panel, the money fields' currency choices and the results
// drawn again. The network has changed only where a figure is given in another currency (the rates then change what the
// model is built from), or when `network` says so.
const givenInOtherCurrency = () => [...state.pins, ...state.vehicles, ...state.categories].some((item) => Object.values(item.fields ?? {}).some((value) => value?.currency));
function ratesChanged({ network = false } = {}) {
    renderMoney();
    renderVehicles();
    renderCategories();
    $('#selectionCard').dataset.for = '';
    renderCard();
    if (network || givenInOtherCurrency()) networkChanged(); else keepSessionSoon();
    if (state.scenario || state.ranking || state.siteComparison) renderScenarioResult();
}
async function fetchEcbRates() {
    $('#ratesStatus').innerHTML = notice('', 'Fetching the European Central Bank\'s reference rates…');
    try {
        const answer = await call(api.fetchText(ecbUrl));
        const fetched = ecbRates(answer.text);
        checkpoint('fetching the ECB\'s reference rates');
        state.rates = withEcbRates(state.rates, fetched);
        $('#ratesStatus').innerHTML = notice('ok', `${fetched.length} rates against the euro, of ${rateSource([fetched[0]], 'EUR').replace(/^the ECB's reference rate of /, '')}.`);
        ratesChanged();
    } catch (error) {
        $('#ratesStatus').innerHTML = notice('error', `The ECB's rates could not be fetched: ${error.message}`);
    }
}
function wireMoney() {
    $('#showInSelect')?.addEventListener('change', (event) => {
        const next = currencyCode(event.target.value) ?? '';
        if (next === state.showIn) return;
        checkpoint(next ? `showing money in ${next}` : 'showing money in the network\'s currency');
        state.showIn = next;
        moneyShownChanged();
    });
    $('#addRateButton')?.addEventListener('click', () => {
        checkpoint('adding an exchange rate');
        const home = currencyCode(state.currency);
        state.rates.push({ from: home === 'USD' ? 'EUR' : 'USD', to: home ?? '', rate: null, date: today(), source: 'yours' });
        renderMoney();
        $('#rateList li[data-rate]:last-of-type [data-rate-field="rate"]')?.focus();
    });
    $('#fetchRatesButton')?.addEventListener('click', fetchEcbRates);
    $('#rateList')?.addEventListener('change', (event) => {
        const row = event.target.closest('li[data-rate]');
        const rate = row && state.rates[Number(row.dataset.rate)];
        const key = event.target.dataset.rateField;
        if (!rate || !key) return;
        checkpoint('changing an exchange rate', { merge: true });
        if (key === 'rate') rate.rate = Number(event.target.value) > 0 ? Number(event.target.value) : null;
        else if (key === 'date') rate.date = /^\d{4}-\d{2}-\d{2}$/.test(event.target.value) ? event.target.value : null;
        else rate[key] = currencyCode(event.target.value) ?? '';
        ratesChanged();
    });
    $('#rateList')?.addEventListener('click', (event) => {
        if (event.target.closest('[data-rate-delete]')) {
            checkpoint('deleting an exchange rate');
            state.rates.splice(Number(event.target.closest('li[data-rate]').dataset.rate), 1);
            ratesChanged();
        } else if (event.target.closest('[data-rate-delete-ecb]')) {
            checkpoint('deleting the ECB\'s rates');
            state.rates = state.rates.filter((rate) => rate.source !== 'ECB');
            ratesChanged();
        }
    });
    $('#currencyInput')?.addEventListener('change', (event) => {
        const next = cleanCurrency(event.target.value);
        if (next === state.currency) return;
        checkpoint(next ? `giving money in ${next}` : 'taking the currency off');
        state.currency = next;
        ratesChanged({ network: true });
    });
    $('#goodsUnitSelect')?.addEventListener('change', (event) => {
        const next = event.target.value === 'TEU' ? 'TEU' : 'pallets';
        if (next === state.goodsUnit) return;
        checkpoint(`counting goods in ${next}`);
        state.goodsUnit = next;
        renderMoney();
        renderVehicles();
        renderCategories();
        $('#selectionCard').dataset.for = '';
        networkChanged();
    });
}

function renderHolidays() {
    const panel = $('#holidayList');
    if (!panel) return;
    if (panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    $('#holidaysSummary').textContent = state.holidays.length ? state.holidays.map((event) => event.name).join(', ') : 'none';
    const field = (event, key, label, unit, value, extra = '') => `<span class="holidayField"><label for="holiday-${escape(event.id)}-${key}">${label}</label> <input type="number" step="any" id="holiday-${escape(event.id)}-${key}" data-holiday-field="${key}" value="${value ?? ''}" ${extra}> <span class="muted">${unit}</span></span>`;
    panel.innerHTML = state.holidays.map((event) => {
        const issue = holidayProblem(event);
        return `<li class="vehicle holiday" data-holiday="${escape(event.id)}">
            <div class="row"><input type="text" data-holiday-name value="${escape(event.name)}" aria-label="Name of the holiday or peak"><span class="basis user">yours</span>
                <button class="link remove" type="button" data-holiday-delete title="Delete this event" aria-label="Delete ${escape(event.name)}">✕</button></div>
            <div class="row small">${field(event, 'day', 'From day', '', event.day, 'min="0" step="1"')}${field(event, 'days', 'for', 'days', event.days, 'min="1" step="1"')}</div>
            <div class="row small" title="The change in what every store and customer area sells while it lasts: +80 for four fifths more, -100 for nothing (everything is closed). Empty: no change.">Demand while it lasts: ${state.categories.map((category) => `<span class="holidayField"><label for="holiday-${escape(event.id)}-demand-${escape(category.id)}">${escape(category.name)}</label> <input type="number" step="any" min="-100" id="holiday-${escape(event.id)}-demand-${escape(category.id)}" data-holiday-demand="${escape(category.id)}" value="${event.demand?.[category.id] ?? ''}" placeholder="0"> <span class="muted">%</span></span>`).join('')}</div>
            <div class="row small" title="People stock up before it, and buy less after">${field(event, 'beforeDays', 'The', 'days before:', event.beforeDays || '', 'min="0" step="1" placeholder="0"')}${field(event, 'beforePercent', '', '%', event.beforePercent || '', 'min="-100" placeholder="0" aria-label="Change in demand in the days before"')}</div>
            <div class="row small">${field(event, 'afterDays', 'The', 'days after:', event.afterDays || '', 'min="0" step="1" placeholder="0"')}${field(event, 'afterPercent', '', '%', event.afterPercent || '', 'min="-100" placeholder="0" aria-label="Change in demand in the days after"')}</div>
            <label class="row small"><input type="checkbox" data-holiday-suppliers ${event.suppliersClosed ? 'checked' : ''}> Suppliers do not dispatch while it lasts</label>
            ${issue ? `<div class="notice error">${escape(issue)}</div>` : `<div class="detail">${escape(describeHoliday(event, null, null, state.categories))}</div>`}
        </li>`;
    }).join('');
    panel.querySelectorAll('[data-holiday]').forEach((row) => {
        const event = state.holidays.find((item) => item.id === row.dataset.holiday);
        const changed = (label, change) => { checkpoint(label, { merge: true }); change(); holidaysChanged(); };
        row.querySelector('[data-holiday-name]').addEventListener('change', (input) => {
            const name = input.target.value.trim();
            if (!name || name === event.name) { input.target.value = event.name; return; }
            changed(`renaming ${event.name}`, () => { event.name = name; });
        });
        row.querySelectorAll('[data-holiday-field]').forEach((input) => input.addEventListener('change', () => {
            changed(`changing ${event.name}`, () => { event[input.dataset.holidayField] = input.value === '' ? 0 : Number(input.value); });
            input.blur();
        }));
        row.querySelectorAll('[data-holiday-demand]').forEach((input) => input.addEventListener('change', () => {
            changed(`changing demand over ${event.name}`, () => {
                event.demand = { ...(event.demand ?? {}) };
                if (input.value === '' || !Number(input.value)) delete event.demand[input.dataset.holidayDemand]; else event.demand[input.dataset.holidayDemand] = Number(input.value);
            });
            input.blur();
        }));
        row.querySelector('[data-holiday-suppliers]').addEventListener('change', (input) => changed(`${input.target.checked ? 'closing' : 'opening'} the suppliers over ${event.name}`, () => { event.suppliersClosed = input.target.checked; }));
        row.querySelector('[data-holiday-delete]').addEventListener('click', () => {
            checkpoint(`deleting ${event.name}`);
            state.holidays = state.holidays.filter((item) => item !== event);
            holidaysChanged();
            toast(`Deleted ${event.name}.`, { undoable: true });
        });
    });
}
function holidaysChanged() {
    renderHolidays();
    networkChanged();
}
$('#addHolidayButton').addEventListener('click', () => {
    checkpoint('adding a holiday or peak');
    const event = createHoliday(state.holidays);
    state.holidays.push(event);
    $('#holidays').open = true;
    holidaysChanged();
    $(`#holidayList [data-holiday="${event.id}"] [data-holiday-name]`)?.select();
});
// The panel's long explanations are cut to two lines, each with a switch for the rest: newcomers read on, and those
// who know the window get its lists and fields back.
document.querySelectorAll('.panel p.muted.small:not([id])').forEach((text) => {
    if (text.textContent.trim().length < 170 || text.querySelector('button, a, input, select')) return;
    text.classList.add('clamped');
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'link moreText';
    more.textContent = 'more';
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
        const open = text.classList.toggle('clamped') === false;
        more.textContent = open ? 'less' : 'more';
        more.setAttribute('aria-expanded', String(open));
    });
    text.after(more);
});
renderHolidays();
wireMoney();
renderMoney();

// ---- the product categories ------------------------------------------------------------------------------------------
// The kinds of goods the network carries (lib/categories.mjs): a list to rename, change, add to and delete from, as the
// vehicle types are. Each site that supplies or sells carries them in their usual shares until its card gives it a mix.
function renderCategories() {
    const panel = $('#categoryList');
    if (!panel) return;
    // Being typed in: keep the fields as they are.
    if (panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    const carriers = (category) => state.pins.filter((pin) => hasMix(pin.role) && mixOf(pin, state.categories).find((item) => item.id === category.id)?.share > 0).length;
    $('#categoriesSummary').textContent = state.categories.map((category) => category.name).join(', ');
    $('#addCategoryButton').disabled = state.categories.length >= mostCategories;
    $('#addCategoryButton').title = state.categories.length >= mostCategories ? `At most ${mostCategories}: each category is a copy of the network in the model.` : '';
    panel.innerHTML = state.categories.map((category) => `
        <li class="vehicle" data-category="${escape(category.id)}">
            <div class="row"><input type="text" data-category-name value="${escape(category.name)}" aria-label="Name of the category"><span class="muted small">${carriers(category) ? `at ${carriers(category)} site${carriers(category) === 1 ? '' : 's'}` : 'unused'}</span>
                <button class="link remove" type="button" data-category-delete title="Delete this category" aria-label="Delete ${escape(category.name)}"${state.categories.length === 1 ? ' disabled' : ''}>✕</button></div>
            ${categoryFields.map((field) => {
                const value = category.fields[field.key];
                return `<div class="field" title="${escape(field.detail)}"><label for="category-${escape(category.id)}-${field.key}">${escape(field.goods ? inGoods(field.label, state.goodsUnit) : field.label)}</label><span><input type="number" min="0" step="any" id="category-${escape(category.id)}-${field.key}" data-category-field="${field.key}" value="${value.value ?? ''}"${field.optional ? ' placeholder="they keep"' : ''}>${moneyChoice(field, value, `data-category-currency="${field.key}"`)} <span class="muted">${escape(shownUnit(field))}</span></span><span class="basis ${value.basis ?? ''}">${escape(basisLabel[value.basis] ?? value.basis ?? '')}</span></div>`;
            }).join('')}
            <label class="row small" title="Chilled and frozen goods: carried only by vehicle types ticked Refrigerated"><input type="checkbox" data-category-chilled ${category.chilled ? 'checked' : ''}> Needs refrigerated vehicles</label>
        </li>`).join('');
    panel.querySelectorAll('[data-category]').forEach((row) => {
        const category = state.categories.find((item) => item.id === row.dataset.category);
        row.querySelector('[data-category-name]').addEventListener('change', (event) => {
            const name = event.target.value.trim();
            if (!name || name === category.name) { event.target.value = category.name; return; }
            if (state.categories.some((other) => other !== category && other.name.toLowerCase() === name.toLowerCase())) { refuse(`There is already a category named ${name}.`); event.target.value = category.name; return; }
            checkpoint(`renaming ${category.name}`);
            category.name = name;
            categoriesChanged();
        });
        row.querySelectorAll('[data-category-field]').forEach((input) => input.addEventListener('change', () => {
            checkpoint(`changing ${category.name}'s ${categoryFields.find((field) => field.key === input.dataset.categoryField).label.toLowerCase()}`, { merge: true });
            setCategoryField(category, input.dataset.categoryField, input.value);
            input.blur();
            categoriesChanged();
        }));
        row.querySelectorAll('[data-category-currency]').forEach((choice) => choice.addEventListener('change', () => {
            const key = choice.dataset.categoryCurrency;
            checkpoint(`giving ${category.name}'s ${categoryFields.find((field) => field.key === key).label.toLowerCase()} in ${choice.value || state.currency}`);
            category.fields[key] = setMoneyCurrency(category.fields[key], choice.value);
            categoriesChanged();
        }));
        row.querySelector('[data-category-chilled]').addEventListener('change', (event) => {
            checkpoint(`${category.name} ${event.target.checked ? 'needing' : 'no longer needing'} refrigerated vehicles`);
            category.chilled = event.target.checked;
            categoriesChanged();
        });
        row.querySelector('[data-category-delete]').addEventListener('click', () => deleteCategory(category));
    });
}
function categoriesChanged() {
    renderCategories();
    $('#selectionCard').dataset.for = '';
    networkChanged();
}
function addCategory() {
    if (state.categories.length >= mostCategories) return;
    checkpoint('adding a category');
    const category = createCategory({}, state.categories);
    state.categories.push(category);
    $('#categories').open = true;
    categoriesChanged();
    $(`#categoryList [data-category="${category.id}"] [data-category-name]`)?.select();
}
// A category deleted: the sites that carried it carry the others, in the shares they had among themselves.
function deleteCategory(category) {
    if (state.categories.length === 1) return;
    checkpoint(`deleting ${category.name}`);
    state.categories = state.categories.filter((item) => item !== category);
    categoriesChanged();
    toast(`Deleted ${category.name}: its sites carry the other categories now.`, { undoable: true });
}
$('#addCategoryButton').addEventListener('click', addCategory);
renderCategories();

// ---- travel times of the user's own ----------------------------------------------------------------------------------
// A link's time door to door, as the user knows it or reads it off a map: typed on the link's card or in the Travel
// times list, pasted from a spreadsheet, loaded from a CSV. From a few, a calibration the user may apply to the rest.

// The links that run on vehicles, with what the table shows of each: its ends, kind and the model's own estimate.
function timedLinks() {
    return state.links.map((link) => {
        const kind = kindOfLink(link);
        if (!carriesVehicles(kind) || !link.leg || link.leg.problem) return null;
        const from = pinById(link.from);
        const to = pinById(link.to);
        return { link, from, to, kind: anyVehicle(kind) ? 'supply' : 'store', leg: timedLeg(link), time: link.time ?? null };
    }).filter(Boolean).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'supply' ? -1 : 1) || a.from.name.localeCompare(b.from.name) || a.to.name.localeCompare(b.to.name));
}
const currentCalibration = () => calibration(timedLinks());
// The factor the model is built with: the calibration, when the user chose to use it.
const timeFactor = () => {
    const found = state.useCalibration ? currentCalibration() : null;
    return found ? { factor: found.factor, count: found.count } : null;
};
const today = () => new Date().toISOString().slice(0, 10);
// A time as it is typed: 1:40.
const clock = (hours) => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; };

// A link's time set (or cleared with null), as one step to undo; the link becomes the user's. `how` is where it was read:
// the map last opened for this link, else the user's own figure.
function setLinkTime(link, time, { label = null } = {}) {
    const ends = `${pinById(link.from)?.name} → ${pinById(link.to)?.name}`;
    checkpoint(label ?? `${time ? 'setting' : 'clearing'} the travel time of ${ends}`, { merge: true });
    if (time) link.time = { ...time };
    else delete link.time;
    keepLink(link);
    $('#selectionCard').dataset.for = '';
    networkChanged();
}

// A time typed for a link: read, checked, and kept with where it was read and when.
function typeLinkTime(link, text, when) {
    if (!String(text).trim()) { if (link.time) setLinkTime(link, null); return true; }
    const how = state.mapOpened?.[link.id] ?? 'yours';
    const read = timeFrom(text, { when, how, kilometres: link.time?.kilometres ?? null, note: link.time?.note ?? '', checkedOn: how === 'yours' ? link.time?.checkedOn ?? null : today() });
    if (read.error) { refuse(read.error); return false; }
    setLinkTime(link, read.time);
    return true;
}

// A map's directions between a link's ends, in the browser: the user reads the time there and types it back. Konjugate
// opens only the hosts the add-on declares; one without that ability gets the address to paste.
async function openDirections(link, which) {
    const from = pinById(link.from);
    const to = pinById(link.to);
    if (!from || !to) return;
    const url = which === 'osm' ? openStreetMapUrl(from, to) : googleMapsUrl(from, to);
    state.mapOpened = { ...(state.mapOpened ?? {}), [link.id]: which === 'osm' ? 'osm' : 'google' };
    const name = which === 'osm' ? 'OpenStreetMap' : 'Google Maps';
    try {
        if (!api?.openLink) throw new Error('unavailable');
        await call(api.openLink(url));
        toast(`${name} is open in your browser with ${from.name} → ${to.name}. Type the time it shows here, door to door.`);
    } catch {
        try { await navigator.clipboard.writeText(url); toast(`This Konjugate cannot open a browser: the address of ${name}'s directions is copied, to paste in yours.`); } catch { toast(`Open this in your browser: ${url}`); }
    }
}

// The Travel times list: every link that runs on vehicles, its estimate by the route, your time, when it holds, the maps
// to read it from and a flag on a time that looks wrong; and the calibration from your times.
function renderTravelTimes() {
    const panel = $('#travelTable');
    if (!panel) return;
    const rows = timedLinks();
    const timed = rows.filter((row) => row.time?.hours > 0);
    $('#travelSummary').textContent = rows.length ? `${timed.length} of ${rows.length} yours` : '';
    $('#saveTimesButton').disabled = !timed.length;
    // Being typed in (a value not yet kept): keep the fields as they are. Otherwise redraw, with the cursor where it was.
    const active = document.activeElement;
    if (panel.contains(active) && active.tagName === 'INPUT' && active.value !== active.defaultValue) return;
    const focused = panel.contains(active) && active.dataset.timeInput ? active.dataset.timeInput : null;
    // Out of the field before it is replaced: removing a focused field fires its blur in the middle of the redraw.
    if (panel.contains(active)) active.blur();
    const found = currentCalibration();
    const untimed = rows.length - timed.length;
    $('#calibrationRow').innerHTML = found
        ? `<label title="The model's estimate is the routed time plus the hours at the gates. Your times are compared with it on the links you timed, and the middle ratio is used, so one odd time does not swing it."><input type="checkbox" id="useCalibration" ${state.useCalibration ? 'checked' : ''} ${untimed ? '' : 'disabled'}> Your ${found.count} times take ${number(found.factor, 2)} × the route's estimate (from ${number(found.low, 2)} to ${number(found.high, 2)}). Use it for the ${untimed} link${untimed === 1 ? '' : 's'} without a time of yours${found.count < calibrationAdvised ? `; ${calibrationAdvised} or more make it steadier` : ''}.</label>`
        : `<span class="muted">Give ${calibrationMinimum} or more times of your own and the rest can be scaled by them.</span>`;
    $('#useCalibration')?.addEventListener('change', (event) => {
        checkpoint(`${event.target.checked ? 'using' : 'not using'} your times for the other links`);
        state.useCalibration = event.target.checked;
        networkChanged();
    });
    if (!rows.length) { panel.innerHTML = '<p class="muted small">Links to warehouses and stores show here once they are routed.</p>'; return; }
    // A list rather than a table, to fit the side panel: each link's name and the route's estimate, then your time, when it
    // holds and the maps to read it off.
    panel.innerHTML = `<ul class="travelTimes">${rows.map((row) => {
            const suspect = suspectTime(row.time, row.leg, row.kind);
            const selected = state.selection.some((item) => item.kind === 'link' && item.id === row.link.id);
            const how = row.time ? `${howLabels[row.time.how] ?? 'your figure'}${row.time.checkedOn ? `, ${row.time.checkedOn}` : ''}` : '';
            return `<li data-link="${escape(row.link.id)}" class="${selected ? 'selected' : ''}${suspect ? ' suspect' : ''}">
                <div class="travelLink"><button class="link" type="button" data-select-link="${escape(row.link.id)}">${escape(row.from.name)} → ${escape(row.to.name)}</button>
                    <span class="muted" title="Routed time plus the hours at the gates: what the model takes without a time of yours">route ${number(row.leg.kilometres, 1)} km, ${escape(clock(modelHours(row.leg, row.kind)))}</span></div>
                <div class="travelEntry"><input type="text" data-time-input="${escape(row.link.id)}" value="${escape(row.time ? clock(row.time.hours) : '')}" placeholder="h:mm" aria-label="Your time from ${escape(row.from.name)} to ${escape(row.to.name)}, door to door" title="${escape(how || 'Door to door: loading, the drive and unloading. 1:25, 85 min or 1 h 25 min. Paste a column of times from a spreadsheet to fill this link and the ones below.')}">${suspect ? `<span class="flag" title="${escape(suspect)}">⚠</span>` : ''}
                    <select data-time-when="${escape(row.link.id)}" aria-label="When it holds">${Object.entries(whenLabels).map(([key, label]) => `<option value="${key}" ${(row.time?.when ?? 'any') === key ? 'selected' : ''}>${escape(label)}</option>`).join('')}</select>
                    ${linkMode(row.link) === 'road' ? `<button class="link" type="button" data-directions="google" data-for="${escape(row.link.id)}" title="Directions in Google Maps, in your browser">Google ↗</button>
                    <button class="link" type="button" data-directions="osm" data-for="${escape(row.link.id)}" title="Directions on OpenStreetMap, in your browser">OSM ↗</button>` : ''}</div>
            </li>`;
        }).join('')}</ul>`;
    wireTimeInputs(panel);
    if (focused) panel.querySelector(`[data-time-input="${CSS.escape(focused)}"]`)?.focus();
}

// Time inputs, in the list or on a link's card: Enter keeps the time and moves to the next row, as in a spreadsheet; a
// column of times pasted fills this row and those below; rows with sites' names pasted fill those links.
function wireTimeInputs(root) {
    const linkOf = (id) => state.links.find((link) => link.id === id);
    const whenFor = (id) => root.querySelector(`[data-time-when="${CSS.escape(id)}"]`)?.value ?? linkOf(id)?.time?.when ?? 'any';
    root.querySelectorAll('[data-time-input]').forEach((input) => {
        input.addEventListener('change', () => {
            // Kept now: a redraw may replace it.
            input.defaultValue = input.value;
            const link = linkOf(input.dataset.timeInput);
            if (link && !typeLinkTime(link, input.value, whenFor(link.id))) input.value = link.time ? clock(link.time.hours) : '';
        });
        input.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const inputs = [...root.querySelectorAll('[data-time-input]')];
            const next = inputs[inputs.indexOf(input) + 1];
            input.blur();
            const target = next && root.querySelector(`[data-time-input="${CSS.escape(next.dataset.timeInput)}"]`);
            (target ?? next)?.focus();
        });
        input.addEventListener('paste', (event) => {
            const text = event.clipboardData?.getData('text/plain') ?? '';
            if (!/[\n\t]/.test(text.trim())) return;
            event.preventDefault();
            pasteTimes(text, input.dataset.timeInput);
        });
    });
    root.querySelectorAll('[data-time-when]').forEach((choice) => choice.addEventListener('change', () => {
        const link = linkOf(choice.dataset.timeWhen);
        if (link?.time) setLinkTime(link, { ...link.time, when: choice.value }, { label: `changing when the travel time of ${pinById(link.from)?.name} → ${pinById(link.to)?.name} holds` });
    }));
    root.querySelectorAll('[data-directions]').forEach((button) => button.addEventListener('click', () => {
        const link = linkOf(button.dataset.for);
        if (link) openDirections(link, button.dataset.directions);
    }));
    root.querySelectorAll('[data-select-link]').forEach((button) => button.addEventListener('click', () => select({ kind: 'link', id: button.dataset.selectLink })));
}

// Cells pasted from a spreadsheet: rows that name their sites (from, to, time, ...) fill those links; a column of times
// alone fills the row pasted into and those below it, in the list's order. One step to undo.
function pasteTimes(text, startId) {
    const rows = timedLinks();
    const named = parseTravelTimes(text);
    const byNames = new Map(rows.map((row) => [`${row.from.name}|${row.to.name}`, row]));
    const changes = [];
    const problems = [];
    if (named.rows.length && named.rows.every((row) => byNames.has(`${row.from}|${row.to}`))) {
        for (const row of named.rows) changes.push([byNames.get(`${row.from}|${row.to}`).link, row.time]);
    } else {
        const start = Math.max(0, rows.findIndex((row) => row.link.id === startId));
        String(text).split(/\r?\n/).map((line) => line.split('\t')[0].trim()).filter(Boolean).forEach((cell, offset) => {
            const row = rows[start + offset];
            if (!row) { problems.push(`${cell}: no link left to put it on`); return; }
            const read = timeFrom(cell, { when: row.time?.when ?? 'any' });
            if (read.error) problems.push(read.error);
            else changes.push([row.link, read.time]);
        });
    }
    if (!changes.length) { refuse(problems[0] ?? 'Nothing in it could be read as a time.'); return; }
    checkpoint(`pasting ${changes.length} travel time${changes.length === 1 ? '' : 's'}`);
    for (const [link, time] of changes) { link.time = { ...time }; keepLink(link); }
    networkChanged();
    toast(`${changes.length} travel time${changes.length === 1 ? '' : 's'} pasted${problems.length ? `; ${problems.length} not: ${problems[0]}` : ''}.`, { undoable: true });
}

// A file of times: matched to the links by their sites' names.
$('#loadTimesButton').addEventListener('click', async () => {
    try {
        const chosen = await call(api.chooseFile(importerId, 'times'));
        if (!chosen.chosen) return;
        const answer = await call(api.runImport(importerId, { step: 'times' }));
        if (answer.report?.errors?.length) throw new Error(answer.report.errors.join(' '));
        const rows = timedLinks();
        const byNames = new Map(rows.map((row) => [`${row.from.name}|${row.to.name}`, row]));
        const matched = answer.data.rows.filter((row) => byNames.has(`${row.from}|${row.to}`));
        const unmatched = answer.data.rows.filter((row) => !byNames.has(`${row.from}|${row.to}`));
        if (!matched.length) throw new Error(`None of the ${answer.data.rows.length} times in the file is for a link on the map: match the sites' names, as in ${rows[0] ? `${rows[0].from.name} → ${rows[0].to.name}` : 'the network'}.`);
        checkpoint(`loading ${matched.length} travel time${matched.length === 1 ? '' : 's'}`);
        for (const row of matched) { const link = byNames.get(`${row.from}|${row.to}`).link; link.time = { ...row.time }; keepLink(link); }
        networkChanged();
        $('#travelStatus').innerHTML = notice('ok', `${matched.length} time${matched.length === 1 ? '' : 's'} from your file.`)
            + (unmatched.length ? notice('warning', `Not on the map, so left out: ${unmatched.slice(0, 5).map((row) => `${row.from} → ${row.to}`).join(', ')}${unmatched.length > 5 ? ` and ${unmatched.length - 5} more` : ''}.`) : '')
            + (answer.report?.warnings ?? []).map((text) => notice('warning', text)).join('');
    } catch (error) {
        $('#travelStatus').innerHTML = notice('error', error.message);
    }
});
$('#saveTimesButton').addEventListener('click', () => {
    const text = writeTravelTimes(timedLinks().map((row) => ({ from: row.from.name, to: row.to.name, time: row.time })));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    link.download = 'travelTimes.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    state.savedTimesCsv = text;
});

// T: the selected link's time on its card, ready to type; with no link selected, the list, at its first empty row.
function focusTravelTime() {
    const link = selectedLinks().find((item) => carriesVehicles(kindOfLink(item)));
    if (link) {
        setSelection([{ kind: 'link', id: link.id }]);
        renderNetwork();
        $('#selectionCard [data-time-input]')?.focus();
        return;
    }
    $('#travelTimes').open = true;
    renderTravelTimes();
    ([...$('#travelTable').querySelectorAll('[data-time-input]')].find((input) => !input.value) ?? $('#travelTable [data-time-input]'))?.focus();
}

// ---- the keyboard ------------------------------------------------------------------------------------------
// Every action has a button or a menu item; these are the quicker ways, listed under ? (and in each menu and tooltip).
const shortcuts = [
    ['1 to 7', 'Place a supplier, port, warehouse, store, dark store, customer area or maker (again to stop)'],
    ['Escape', 'Stop placing, cancel a link, close a menu, or clear the selection'],
    [keys.deleteKeys, 'Delete what is selected'],
    [keys.undo, 'Undo'], [keys.redo, 'Redo'],
    [keys.selectAll, 'Select every site'], [keys.duplicate, 'Duplicate the selected sites'],
    [keys.addClick, 'Add to the selection, or take out of it'],
    ['Shift-drag on the map', `Select the sites in a box (with ${keys.modifier} too: add them)`],
    ['Shift-drag from a site', 'Link it to another site'],
    ['Arrow keys (Shift: further)', 'Move the selected sites'],
    ['Enter or F2, or click twice', 'Rename the selected site'],
    ['L', 'Link the selected site to the next one clicked'],
    ['V', 'Carry the selected links by the next vehicle type'],
    ['M', 'Send the selected links by the next mode they may take: road, rail or water'],
    ['T', 'Type the selected link\'s travel time (with no link selected: the Travel times list)'],
    ['C', 'Open or fold How these costs are worked out, under a result'],
    ['Enter, in the Travel times list', 'Keep the time and go to the next link'],
    ['F', 'Fit the map to the selection, or to the network'], ['0', 'Fit the map to the region'], ['+ and -', 'Zoom'],
    [keys.menu, 'The menu of a site, a link or the map'], ['?', 'Show or hide these shortcuts']
];
$('#shortcutList').innerHTML = shortcuts.map(([keys, what]) => `<tr><td><kbd>${escape(keys)}</kbd></td><td>${escape(what)}</td></tr>`).join('');
const toggleShortcuts = (show = $('#shortcuts').hidden) => { $('#shortcuts').hidden = !show; };
$('#shortcutsButton').addEventListener('click', () => toggleShortcuts());
$('#shortcutsClose').addEventListener('click', () => toggleShortcuts(false));

document.addEventListener('keydown', (event) => {
    const typing = event.target.closest?.('input, select, textarea');
    // The platform's command key only: ⌘ on a Mac (where Control is for menus), Ctrl elsewhere (where the Windows key
    // belongs to the system).
    const mod = commandHeld(event, keys);
    if (event.key === 'Escape') {
        if (!$('#manageMaps').hidden) showManageMaps(false);
        else if (!$('#contextMenu').hidden) closeMenu();
        else if (!$('#shortcuts').hidden) toggleShortcuts(false);
        else if (state.linkFrom) stopLinking();
        else if (map.addKind) setAddRole(null);
        else if (!typing) select(null);
        return;
    }
    if (typing || !state.roads) return;
    const key = event.key.toLowerCase();
    let handled = true;
    if (mod && key === 'z' && !event.shiftKey) undo();
    else if ((mod && key === 'z' && event.shiftKey) || (mod && key === 'y')) redo();
    else if (mod && key === 'a') selectAll();
    else if (mod && key === 'd') duplicateSelected();
    else if (mod) handled = false;
    else if (event.key === 'Delete' || event.key === 'Backspace') deleteSelected();
    else if (/^[1-7]$/.test(event.key)) { const role = roleIds[Number(event.key) - 1]; setAddRole(map.addKind === role ? null : role); }
    else if ((event.key === 'Enter' || event.key === 'F2') && state.selected?.kind === 'pin') rename(state.selected.id);
    else if (key === 'l' && state.selected?.kind === 'pin') startLinking(state.selected.id);
    else if (key === 'v') cycleVehicles();
    else if (key === 'm') cycleModes();
    else if (key === 't') focusTravelTime();
    else if (key === 'c') handled = toggleCostPanel();
    else if (event.key.startsWith('Arrow')) nudge({ ArrowLeft: -1, ArrowRight: 1 }[event.key] ?? 0, { ArrowUp: -1, ArrowDown: 1 }[event.key] ?? 0, event.shiftKey);
    else if (key === 'f') fitNetwork();
    else if (event.key === '0') map.fit();
    else if (event.key === '+' || event.key === '=') map.zoom(0.75);
    else if (event.key === '-' || event.key === '_') map.zoom(1.33);
    else if (event.key === '?') toggleShortcuts();
    else handled = false;
    if (handled) event.preventDefault();
});

// The map fitted to the selected sites, or to the whole network.
function fitNetwork() {
    const pins = selectedPins().length ? selectedPins() : state.pins;
    if (!pins.length) { map.fit(); return; }
    map.fitTo(pins);
}

// ---- the menu of a pin, a link, a suggestion or the map (a right click) ---------------------------------------
function openMenu({ target, point, clientX, clientY }) {
    if (!state.roads) return;
    // A right click on something outside the selection selects it, as file browsers do.
    if (target && (target.kind === 'pin' || target.kind === 'link') && !state.selection.some((item) => item.kind === target.kind && item.id === target.id)) {
        setSelection([target]);
        renderNetwork();
    }
    const items = [];
    const item = (label, keys, action, { danger = false } = {}) => items.push({ label, keys, action, danger });
    const pins = selectedPins();
    const links = selectedLinks();
    if (target?.kind === 'suggestion') {
        item('Adopt it into the network', 'click', () => adopt(target.id));
    } else if (target?.kind === 'pin' && pins.length > 1) {
        item(`Duplicate ${pins.length} sites`, keys.duplicate, duplicateSelected);
        item(`Fit the map to them`, 'F', fitNetwork);
        item(`Delete ${pins.length} sites${links.length ? ` and ${links.length} links` : ''}`, keys.delete, deleteSelected, { danger: true });
    } else if (target?.kind === 'pin') {
        const pin = pinById(target.id);
        item('Rename', 'Enter', () => rename(pin.id));
        item('Link it to another site…', 'L', () => startLinking(pin.id));
        if (builtSuppliers().some((supplier) => supplier.name === pin.name)) item('Make it late or short…', '', () => planSupplierTrouble(pin));
        if (downSites().some((site) => site.name === pin.name)) item(pin.role === 'warehouse' ? 'Take it down…' : 'Close it…', '', () => planSiteDown(pin));
        for (const role of roleIds.filter((role) => role !== pin.role)) item(`Make it a ${roles[role].label.toLowerCase()}`, '', () => changeRole(pin, role));
        item('Duplicate', keys.duplicate, duplicateSelected);
        item('Delete', keys.delete, deleteSelected, { danger: true });
    } else if (target?.kind === 'link') {
        const link = state.links.find((each) => each.id === target.id);
        if (link?.basis !== 'user') item('Make it mine (keep it as it is)', '', () => { checkpoint('keeping a suggested link'); keepLink(link); networkChanged(); });
        // Between warehouses: a standing link, or a backup that carries nothing until a scenario orders over it.
        if (links.length === 1 && kindOfLink(link) === 'transfer') item(link.backup ? 'Make it a standing link' : 'Make it a backup', '', () => setBackup(link, !link.backup));
        // The vehicles it runs on: every type that may take all the links selected.
        const carrying = links.filter((each) => carriesVehicles(kindOfLink(each)));
        const current = carrying.length === 1 ? linkVehicles(carrying[0])[0]?.type : null;
        for (const type of state.vehicles.filter((each) => carrying.length && each.id !== current && carrying.every((each2) => typeAllowed(each, each2)))) {
            item(`Carry ${carrying.length > 1 ? `${carrying.length} links` : 'it'} by ${type.name.toLowerCase()}`, 'V', () => carryBy(carrying, type.id));
        }
        // How it carries: by road, by rail or by water, for every link selected that may.
        for (const mode of modeIds) {
            if (carrying.length && carrying.some((each) => linkMode(each) !== mode) && carrying.every((each) => !modeProblem(mode, kindOfLink(each)))) {
                item(`Carry ${carrying.length > 1 ? `${carrying.length} links` : 'it'} by ${mode}`, 'M', () => setLinkMode(carrying, mode));
            }
        }
        if (links.length === 1 && carriesVehicles(kindOfLink(link))) {
            item('Type its travel time…', 'T', focusTravelTime);
            // Driving directions: for a link by road.
            if (linkMode(link) === 'road') {
                item('Check its time in Google Maps', '', () => openDirections(link, 'google'));
                item('Check its time on OpenStreetMap', '', () => openDirections(link, 'osm'));
            }
        }
        item(links.length > 1 ? `Delete ${links.length} links` : 'Delete', keys.delete, deleteSelected, { danger: true });
    } else {
        roleIds.forEach((role, index) => item(`Place a ${roles[role].label.toLowerCase()} here`, String(index + 1), () => addPin(role, point)));
        if (state.pins.length) item('Select every site', keys.selectAll, selectAll);
        item('Fit the map to the network', 'F', fitNetwork);
        item('Fit the map to the region', '0', () => map.fit());
        if (costPanelShown()) item('How these costs are worked out', 'C', () => toggleCostPanel(true));
    }
    const menu = $('#contextMenu');
    menu.innerHTML = items.map((entry, index) => `<button type="button" role="menuitem" data-index="${index}" class="${entry.danger ? 'danger' : ''}"><span>${escape(entry.label)}</span>${entry.keys ? `<kbd>${escape(entry.keys)}</kbd>` : ''}</button>`).join('');
    menu.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => { closeMenu(); items[Number(button.dataset.index)].action(); }));
    menu.hidden = false;
    $('#pinPopover').hidden = true;
    const area = $('.mapArea').getBoundingClientRect();
    menu.style.left = `${Math.min(clientX - area.left, area.width - menu.offsetWidth - 6)}px`;
    menu.style.top = `${Math.min(clientY - area.top, area.height - menu.offsetHeight - 6)}px`;
    menu.querySelector('button')?.focus();
}
function closeMenu() {
    if ($('#contextMenu').hidden) return;
    $('#contextMenu').hidden = true;
    renderPopover();
}
document.addEventListener('pointerdown', (event) => { if (!event.target.closest('#contextMenu')) closeMenu(); });
// Up and down move through the menu, as in any menu.
$('#contextMenu').addEventListener('keydown', (event) => {
    const buttons = [...$('#contextMenu').querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { buttons[(at + 1) % buttons.length].focus(); event.preventDefault(); }
    if (event.key === 'ArrowUp') { buttons[(at - 1 + buttons.length) % buttons.length].focus(); event.preventDefault(); }
});

function changeRole(pin, role) {
    checkpoint(`making ${pin.name} a ${roles[role].label.toLowerCase()}`);
    Object.assign(pin, createPin(role, pin, { id: pin.id, name: pin.name, source: pin.source, basis: pin.basis, candidate: pin.candidate ?? null }));
    withRecipe(pin);
    $('#selectionCard').dataset.for = '';
    networkChanged();
}

// The card of what is selected: a pin's name, role, figures (each labelled where it comes from), its road and its links;
// or a link's ends, how it was routed and whose it is.
function renderCard() {
    const card = $('#selectionCard');
    // A field about to be replaced loses the focus first (removing a focused field fires its blur mid-redraw); one
    // being typed in is kept, below.
    const blurInCard = () => { if (card.contains(document.activeElement)) document.activeElement.blur(); };
    const selected = state.selected;
    const pin = selected?.kind === 'pin' ? pinById(selected.id) : null;
    const link = selected?.kind === 'link' ? state.links.find((item) => item.id === selected.id) : null;
    card.hidden = !pin && !link;
    if (state.selection.length > 1) {
        // Several selected: what they are, and what can be done to all of them.
        const pins = selectedPins();
        const links = selectedLinks();
        card.dataset.for = state.selection.map((item) => item.id).join('|');
        const carrying = links.filter((link) => carriesVehicles(kindOfLink(link)));
        const offered = state.vehicles.filter((type) => carrying.every((link) => typeAllowed(type, link)));
        blurInCard();
        card.innerHTML = `
            <h3>${[pins.length ? `${pins.length} site${pins.length === 1 ? '' : 's'}` : '', links.length ? `${links.length} link${links.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')} selected</h3>
            <div class="detail">${escape(pins.map((item) => item.name).join(', '))}</div>
            ${carrying.length ? `<div class="field"><label for="modeAll">Send ${carrying.length === links.length ? 'them' : `the ${carrying.length} that run on vehicles`} by</label><select id="modeAll" title="M sends them by the next mode they may take"><option value="">road, rail or water</option>${modeIds.map((mode) => `<option value="${mode}">${modes[mode].name}</option>`).join('')}</select></div>` : ''}
            ${carrying.length ? `<div class="field"><label for="carryAll">Carry ${carrying.length === links.length ? 'them' : `the ${carrying.length} that run on vehicles`} by</label><select id="carryAll" title="V gives them the next type"><option value="">choose a vehicle</option>${offered.map((type) => `<option value="${escape(type.id)}">${escape(type.name)}</option>`).join('')}</select></div>` : ''}
            <div class="row">${pins.length ? `<button class="button small" type="button" id="duplicateSelection" title="${keys.duplicate}">Duplicate</button><button class="button small" type="button" id="fitSelection" title="F">Fit the map to them</button>` : ''}<button class="button small danger" type="button" id="deleteSelection" title="${keys.delete}">Delete</button></div>
            <div class="detail">Drag any of them on the map to move them together; the arrow keys move them too. Shift-click to add or take out one.</div>`;
        $('#duplicateSelection')?.addEventListener('click', duplicateSelected);
        $('#fitSelection')?.addEventListener('click', fitNetwork);
        $('#carryAll')?.addEventListener('change', (event) => { if (event.target.value) carryBy(carrying, event.target.value); });
        $('#modeAll')?.addEventListener('change', (event) => { if (event.target.value) setLinkMode(carrying, event.target.value); });
        $('#deleteSelection').addEventListener('click', deleteSelected);
        return;
    }
    if (pin) {
        // Being typed in: keep the fields as they are.
        if (card.dataset.for === pin.id && card.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
        card.dataset.for = pin.id;
        // The public record it was adopted from, if any (not the mark of a candidate site: network.mjs, isCandidate).
        const found = pin.candidate && typeof pin.candidate === 'object' ? pin.candidate : null;
        // Its links, as lists to add to and take from: what supplies it, and what it supplies.
        const linkList = (direction) => {
            const own = state.links.filter((item) => (direction === 'in' ? item.to : item.from) === pin.id);
            const others = state.pins.filter((other) => other.id !== pin.id && !own.some((item) => (direction === 'in' ? item.from : item.to) === other.id)
                && !linkProblem(direction === 'in' ? other : pin, direction === 'in' ? pin : other));
            if (!own.length && !others.length) return '';
            const title = direction === 'in' ? 'Supplied from' : 'Supplies';
            return `<div class="links"><b>${title}</b><ul>${own.map((item) => {
                const other = pinById(direction === 'in' ? item.from : item.to);
                return `<li><button class="link" type="button" data-select-link="${escape(item.id)}">${escape(other?.name ?? '')}</button> <span class="basis ${item.basis === 'user' ? 'user' : ''}">${item.basis === 'user' ? 'yours' : 'suggested'}</span><button class="link remove" type="button" data-remove-link="${escape(item.id)}" title="Remove this link" aria-label="Remove the link with ${escape(other?.name ?? '')}">✕</button></li>`;
            }).join('')}</ul>${others.length ? `<select data-add-link="${direction}" aria-label="${title}: add a site"><option value="">+ add a site</option>${others.map((other) => `<option value="${escape(other.id)}">${escape(other.name)} (${escape(roles[other.role].label.toLowerCase())})</option>`).join('')}</select>` : ''}</div>`;
        };
        blurInCard();
        card.innerHTML = `
            <h3><i class="swatch ${pin.role}"></i><select id="pinRole" aria-label="Role">${roleIds.map((role) => `<option value="${role}" ${role === pin.role ? 'selected' : ''}>${roles[role].label}</option>`).join('')}</select></h3>
            <input type="text" id="pinName" value="${escape(pin.name)}" aria-label="Name">
            ${roles[pin.role].fields.map((field) => {
                const value = pin.fields[field.key] ?? {};
                const placeholder = field.key === 'teuPerDay' ? (found?.activity ? 'from PortWatch' : `${number(state.portVolume ?? 100)} assumed`) : field.key === 'capacity' ? 'no limit' : field.key === 'makes' ? 'half as much again' : '';
                return `<div class="field" title="${escape(field.detail)}"><label for="field-${field.key}">${escape(field.goods ? inGoods(field.label, state.goodsUnit) : field.label)}</label><span><input type="number" min="0"${field.max ? ` max="${field.max}"` : ''} step="any" id="field-${field.key}" data-field="${field.key}" value="${shownValue(field, value) ?? ''}" placeholder="${escape(placeholder)}">${moneyChoice(field, value, `data-field-currency="${field.key}"`)} <span class="muted">${escape(shownUnit(field))}</span></span><span class="basis ${value.basis ?? ''}">${escape(basisLabel[value.basis] ?? '')}</span></div><div class="detail help">${escape(field.detail)}</div>`;
            }).join('')}
            ${renderRecipe(pin)}
            ${renderMix(pin)}
            ${renderHours(pin)}
            ${pin.role === 'warehouse' ? `<label class="row small" title="A candidate is not built into the model: A new site, under Scenarios, compares the network as it is with the network with it open"><input type="checkbox" id="pinCandidate" ${isCandidate(pin) ? 'checked' : ''}> A candidate: not open yet, to compare</label>` : ''}
            <div class="detail road">${escape(roadText(pin))}</div>
            ${found ? `<div class="detail">Adopted from OpenStreetMap${found.activity ? `; IMF PortWatch: about ${number(found.activity.importTonnesPerDay)} t of container imports a day, ${found.activity.from} to ${found.activity.to}` : ''}${found.population ? `; population ${number(found.population)}` : ''}${found.floorAreaSquareMetres ? `; ${number(found.floorAreaSquareMetres)} m² of floor area` : ''}.</div>` : ''}
            ${linkList('in')}${linkList('out')}
            <div class="row"><button class="button small" type="button" id="duplicatePin" title="${keys.duplicate}">Duplicate</button><button class="button small danger" type="button" id="deletePin" title="${keys.delete}">Delete</button><span class="spacer"></span><button class="link small" type="button" id="explainFields" aria-pressed="${state.explain ? 'true' : 'false'}" title="Each field is explained while you are in it, and when you point at it; this shows every explanation at once">${state.explain ? 'Hide the explanations' : 'Explain every field'}</button></div>
            <div class="fieldHelp" id="fieldHelp" aria-live="polite">Click a field for what it means.</div>`;
        card.classList.toggle('explained', Boolean(state.explain));
        $('#explainFields').addEventListener('click', () => { state.explain = !state.explain; card.dataset.for = ''; renderCard(); });
        // The explanation of the field in hand, at the foot of the card: it stays when the focus leaves, so nothing moves.
        card.querySelectorAll('.field[title], .hours li[title]').forEach((field) => field.addEventListener('focusin', () => { $('#fieldHelp').textContent = field.title; }));
        $('#pinName').addEventListener('change', () => renamePin(pin, $('#pinName').value));
        $('#pinRole').addEventListener('change', () => changeRole(pin, $('#pinRole').value));
        card.querySelectorAll('[data-field]').forEach((input) => input.addEventListener('change', () => {
            checkpoint(`changing ${pin.name}'s ${input.dataset.field}`, { merge: true });
            setField(pin, input.dataset.field, input.value);
            card.dataset.for = '';
            networkChanged();
        }));
        card.querySelectorAll('[data-field-currency]').forEach((choice) => choice.addEventListener('change', () => {
            const key = choice.dataset.fieldCurrency;
            checkpoint(`giving ${pin.name}'s ${key} in ${choice.value || state.currency}`);
            pin.fields[key] = setMoneyCurrency(pin.fields[key], choice.value);
            card.dataset.for = '';
            networkChanged();
        }));
        wireMix(pin, card);
        wireRecipe(pin, card);
        wireHours(pin, card);
        $('#pinCandidate')?.addEventListener('change', (event) => {
            checkpoint(event.target.checked ? `making ${pin.name} a candidate` : `opening ${pin.name}`);
            setCandidate(pin, event.target.checked);
            card.dataset.for = '';
            networkChanged();
        });
        card.querySelectorAll('[data-select-link]').forEach((button) => button.addEventListener('click', () => select({ kind: 'link', id: button.dataset.selectLink })));
        card.querySelectorAll('[data-remove-link]').forEach((button) => button.addEventListener('click', () => {
            const item = state.links.find((each) => each.id === button.dataset.removeLink);
            if (!item) return;
            checkpoint(`removing the link from ${pinById(item.from)?.name} to ${pinById(item.to)?.name}`);
            removeLink(item);
            card.dataset.for = '';
            networkChanged();
        }));
        card.querySelectorAll('[data-add-link]').forEach((choice) => choice.addEventListener('change', () => {
            if (!choice.value) return;
            const [from, to] = choice.dataset.addLink === 'in' ? [choice.value, pin.id] : [pin.id, choice.value];
            drawLink(from, to);
            // Stay on the site, to add more.
            setSelection([{ kind: 'pin', id: pin.id }]);
            card.dataset.for = '';
            renderNetwork();
        }));
        $('#duplicatePin').addEventListener('click', duplicateSelected);
        $('#deletePin').addEventListener('click', deleteSelected);
    } else if (link) {
        // Being typed in: keep the fields as they are.
        if (card.dataset.for === link.id && card.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
        card.dataset.for = link.id;
        const from = pinById(link.from);
        const to = pinById(link.to);
        const leg = link.leg;
        const unused = (state.built?.unusedLinks ?? []).find((item) => item.from === from?.name && item.to === to?.name);
        blurInCard();
        card.innerHTML = `
            <h3>${escape(from?.name)} → ${escape(to?.name)}</h3>
            <div class="detail${leg?.problem ? ' problemText' : ''}">${escape(legText(link))} ${link.basis === 'user' ? 'Your link.' : 'Suggested.'}</div>
            ${renderLinkMode(link)}
            ${unused ? `<div class="detail">Left out of the model: it ${escape(unused.why)}.</div>` : ''}
            ${renderTransfer(link, to)}
            ${renderLinkVehicles(link)}
            ${renderLinkTime(link)}
            <div class="row">${link.basis === 'user' ? '' : '<button class="button small" type="button" id="keepLink">Make it mine</button>'}<button class="button small danger" type="button" id="deleteLink" title="${keys.delete}">Delete</button></div>
            <div class="detail">Drag either end on the map to another site to move it.</div>`;
        $('#keepLink')?.addEventListener('click', () => { checkpoint('keeping a suggested link'); keepLink(link); networkChanged(); });
        $('#deleteLink').addEventListener('click', deleteSelected);
        $('#linkBackup')?.addEventListener('change', (event) => setBackup(link, event.target.checked));
        $('#linkShare')?.addEventListener('change', (event) => {
            const value = Number(event.target.value);
            checkpoint(`changing what ${from?.name} sends ${to?.name}`, { merge: true });
            if (event.target.value !== '' && value > 0 && value <= 100) link.share = value; else delete link.share;
            card.dataset.for = '';
            networkChanged();
        });
        card.querySelectorAll('[data-link-mode]').forEach((choice) => choice.addEventListener('change', () => { if (choice.checked) setLinkMode([link], choice.value); }));
        wireLinkVehicles(link);
        wireTimeInputs(card);
    } else {
        card.dataset.for = '';
    }
}

// A link between two warehouses, on its card: a standing link, with the share of what the warehouse it leads to needs
// that comes over it (empty: an even share of what its other links leave), or a backup, which carries nothing until a
// scenario has that warehouse order over it.
function renderTransfer(link, to) {
    if (kindOfLink(link) !== 'transfer') return '';
    return `<div class="links transfer"><b>Between warehouses</b>
        <label class="row small" title="A backup carries nothing, and has no vehicles, until a road closes, a supplier is short or a warehouse is down and ${escape(to?.name)} orders elsewhere: then it takes those orders first"><input type="checkbox" id="linkBackup" ${link.backup ? 'checked' : ''}> A backup: nothing until a scenario orders over it</label>
        ${link.backup ? '' : `<div class="field"><label for="linkShare">Carries</label><span><input type="number" min="0" max="100" step="any" id="linkShare" value="${link.share ?? ''}" placeholder="an even share"> <span class="muted">% of what ${escape(to?.name)} needs</span></span><span class="basis ${link.share > 0 ? 'user' : 'assumed'}">${link.share > 0 ? 'yours' : 'assumed'}</span></div>`}
    </div>`;
}
function setBackup(link, backup) {
    checkpoint(backup ? 'making a link a backup' : 'making a backup a standing link');
    if (backup) { link.backup = true; delete link.share; } else delete link.backup;
    $('#selectionCard').dataset.for = '';
    networkChanged();
}

// A maker's recipe on its card: what it makes, and from what (how much of it for each pallet is a field above). Each
// category's shelf life is said, as the reason a maker is worth having: flour keeps months where bread keeps days.
function renderRecipe(pin) {
    if (pin.role !== 'maker') return '';
    const recipe = pin.recipe ?? {};
    const options = (chosen) => state.categories.map((category) => `<option value="${escape(category.id)}" ${category.id === chosen ? 'selected' : ''}>${escape(category.name)}</option>`).join('');
    const keeps = (id) => { const category = state.categories.find((item) => item.id === id); const days = Number(category?.fields.shelfDays?.value); return category ? `${category.name} ${days > 0 ? `keeps ${number(days)} day${days === 1 ? '' : 's'}` : 'keeps'}` : null; };
    const said = [keeps(recipe.uses), keeps(recipe.makes)].filter(Boolean);
    return `<div class="recipe"><b>Recipe</b> <span class="basis ${recipe.basis === 'user' ? 'user' : 'assumed'}">${recipe.basis === 'user' ? 'yours' : 'assumed'}</span>
        <div class="field"><label for="recipeMakes">Makes</label><select id="recipeMakes" data-recipe="makes">${options(recipe.makes)}</select></div>
        <div class="field"><label for="recipeUses">From</label><select id="recipeUses" data-recipe="uses">${options(recipe.uses)}</select></div>
        <div class="detail help">It holds what it makes from in its own store, ordered as it makes, and sends what it makes to the warehouses it is linked to.${said.length ? ` ${escape(listed(said))}.` : ''}</div></div>`;
}
function wireRecipe(pin, card) {
    card.querySelectorAll('[data-recipe]').forEach((select) => select.addEventListener('change', () => {
        checkpoint(`changing what ${pin.name} makes`);
        pin.recipe = { ...(pin.recipe ?? {}), [select.dataset.recipe]: select.value, basis: 'user' };
        card.dataset.for = '';
        networkChanged();
    }));
}

// The hours a site keeps, on its card: when a store is open, when a store or a warehouse receives and when a warehouse
// or a supplier dispatches, each from an hour to an hour on the days ticked. Empty, with every day ticked: round the clock.
function renderHours(pin) {
    const kinds = kindsFor(pin.role);
    if (!kinds.length) return '';
    const row = (kind) => {
        const calendar = calendarOf(pin, kind);
        const days = calendar?.days ?? Array(7).fill(true);
        return `<li title="${escape(calendarKinds[kind].detail)}"><span class="hoursKind">${calendarKinds[kind].label}</span>
            <span><input type="number" min="0" max="24" step="0.25" data-hours="${kind}" data-end="from" value="${calendar && calendar.from > 0 ? calendar.from : ''}" placeholder="0" aria-label="${calendarKinds[kind].label} from, hour of the day"> to <input type="number" min="0" max="24" step="0.25" data-hours="${kind}" data-end="to" value="${calendar && calendar.to < 24 ? calendar.to : ''}" placeholder="24" aria-label="${calendarKinds[kind].label} to, hour of the day"></span>
            <span class="days">${dayNames.map((name, index) => `<label title="${name}"><input type="checkbox" data-hours-day="${kind}" data-day="${index}" ${days[index] ? 'checked' : ''} aria-label="${calendarKinds[kind].label} on ${name}">${name.slice(0, 2)}</label>`).join('')}</span>
            <span class="basis ${calendar ? 'user' : 'assumed'}">${calendar ? escape(describeCalendar(calendar)) : 'round the clock'}</span></li>`;
    };
    return `<div class="hours"><b>Hours</b><ul>${kinds.map(row).join('')}</ul>
        <div class="detail help">Hours of the day, 0 to 24 (8.5 is half past eight; 22 to 6 runs through the night). Empty, every day: round the clock. A run starts on a Monday.</div></div>`;
}
function wireHours(pin, card) {
    const changed = (kind, change) => {
        checkpoint(`changing when ${pin.name} ${calendarKinds[kind].verb}`, { merge: true });
        setHours(pin, kind, change);
        card.dataset.for = '';
        networkChanged();
    };
    card.querySelectorAll('[data-hours]').forEach((input) => input.addEventListener('change', () => changed(input.dataset.hours, { [input.dataset.end]: input.value })));
    card.querySelectorAll('[data-hours-day]').forEach((box) => box.addEventListener('change', () => changed(box.dataset.hoursDay, { day: Number(box.dataset.day), on: box.checked })));
}

// A site's mix of categories on its card: of what it supplies or sells, each category's share (0: it does not carry
// it), the usual shares until the user gives one; and for a supplier, its own lead time for each (empty: the category's).
function renderMix(pin) {
    if (!hasMix(pin.role)) return '';
    const mix = mixOf(pin, state.categories);
    const own = mix[0]?.basis === 'user';
    const what = { supplier: 'Of what it supplies', port: 'Of what it hands inland', store: 'Of what it sells', darkStore: 'Of what it delivers', customerArea: 'Of what it orders' }[pin.role];
    const shown = (item) => (own ? item.weight : Number((item.share * 100).toFixed(1)));
    return `<div class="mix"><b>${what}</b> <span class="basis ${own ? 'user' : 'assumed'}">${own ? 'your mix' : 'usual shares, assumed'}</span>
        <ul>${mix.map((item) => {
            const category = state.categories.find((each) => each.id === item.id);
            const lead = pin.role === 'supplier' ? `<span title="From an order reaching it to the goods standing ready to load. Empty: the category's lead time."><input type="number" min="0" step="any" data-lead="${escape(item.id)}" value="${pin.leadDays?.[item.id] ?? ''}" placeholder="${category.fields.leadDays.value}" aria-label="Lead time for ${escape(item.name)}"${item.share > 0 ? '' : ' disabled'}> <span class="muted">days</span></span>` : '';
            return `<li><label for="mix-${escape(item.id)}">${escape(item.name)}</label><span><input type="number" min="0" step="any" id="mix-${escape(item.id)}" data-mix="${escape(item.id)}" value="${shown(item)}" title="Its share of this site's goods; 0: the site does not carry it"> <span class="muted">%</span></span>${lead}</li>`;
        }).join('')}</ul>
        ${own ? '<button class="link" type="button" id="clearMix">Use the usual shares</button>' : ''}</div>`;
}
function wireMix(pin, card) {
    card.querySelectorAll('[data-mix]').forEach((input) => input.addEventListener('change', () => {
        const before = structuredClone(pin.mix ?? null);
        checkpoint(`changing what ${pin.name} carries`, { merge: true });
        if (!setMix(pin, input.dataset.mix, input.value, state.categories)) {
            if (before) pin.mix = before; else delete pin.mix;
            refuse(`${pin.name} carries at least one category.`);
        }
        card.dataset.for = '';
        networkChanged();
    }));
    card.querySelectorAll('[data-lead]').forEach((input) => input.addEventListener('change', () => {
        checkpoint(`changing ${pin.name}'s lead time`, { merge: true });
        setLeadDays(pin, input.dataset.lead, input.value);
        card.dataset.for = '';
        networkChanged();
    }));
    card.querySelector('#clearMix')?.addEventListener('click', () => {
        checkpoint(`giving ${pin.name} the usual shares`);
        clearMix(pin);
        card.dataset.for = '';
        networkChanged();
    });
}

// A link's vehicles on its card: each type it runs on, with its fleet (empty: sized by the toolbox, as the last build
// sized it), a second type to add or take off; or why it has none.
function renderLinkVehicles(link) {
    const kind = kindOfLink(link);
    if (kind === 'customerArea') return '<div class="detail">Delivered by a parcel or courier service: no vehicles of its own.</div>';
    if (!carriesVehicles(kind)) return '';
    const carried = linkVehicles(link);
    const lane = view()?.lanes?.find((item) => item.from === pinById(link.from)?.name && (item.site ?? item.to) === pinById(link.to)?.name);
    // As the last build sized it: over every category the link carries by that type.
    const sized = (index) => { const built = lane?.vehicles?.find((item) => item.type === carried[index].type); return built ? `auto (${number(built.fleet)})` : 'auto'; };
    // Goods that need refrigerated vehicles go by the link's refrigerated ones or, when it has none, by the first that may.
    const chilled = state.categories.filter((category) => category.chilled);
    const cold = chilled.length ? carriersFor(carried, kind, state.vehicles, true, linkMode(link)) : [];
    const coldNote = !chilled.length ? ''
        : !cold.length ? `<div class="detail">${escape(listed(chilled.map((category) => category.name)))} ${chilled.length === 1 ? 'needs' : 'need'} a refrigerated vehicle, and no vehicle type that may go here is one.</div>`
            : carried.some((item) => item.type === cold[0].type) ? ''
                : `<div class="detail">${escape(listed(chilled.map((category) => category.name)))} ${chilled.length === 1 ? 'goes' : 'go'} by ${escape(typeNamed(cold[0].type)?.name.toLowerCase() ?? 'refrigerated vehicle')}, as many as ${chilled.length === 1 ? 'it needs' : 'they need'}: none of the vehicles chosen here is refrigerated.</div>`;
    const row = (item, index) => `<div class="field vehicleChoice">
            <select data-link-vehicle="${index}" aria-label="${index ? 'Second vehicle type' : 'Vehicle type'}" title="V gives it the next type">${state.vehicles.filter((type) => typeMode(type) === linkMode(link)).map((type) => `<option value="${escape(type.id)}" ${type.id === item.type ? 'selected' : ''} ${typeAllowed(type, link) ? '' : 'disabled'}>${escape(type.name)}${typeAllowed(type, link) ? '' : ' (not to stores)'}</option>`).join('')}</select>
            <span><input type="number" min="0" step="1" data-link-fleet="${index}" value="${item.fleet ?? ''}" placeholder="${escape(sized(index))}" aria-label="How many"> <span class="muted">vehicles</span></span>
            <span class="basis ${item.fleet === null ? 'assumed' : 'user'}">${item.fleet === null ? 'sized' : 'yours'}</span>
            ${index ? `<button class="link remove" type="button" data-link-vehicle-remove title="Take this type off the link" aria-label="Take ${escape(typeNamed(item.type)?.name ?? '')} off the link">✕</button>` : ''}
        </div>`;
    return `<div class="links"><b>Vehicles</b>${carried.map(row).join('')}
        ${carried.length < typesPerLink && state.vehicles.length > 1 ? '<button class="link" type="button" id="addLinkVehicle">+ a second type</button>' : ''}
        <div class="detail">Empty: as many as its flow needs, plus a reserve. Two types share its loads by their capacity.</div>${coldNote}</div>`;
}
// A link's travel time on its card: the route's estimate, your time door to door and when it holds, the maps to read it
// from, and a flag when it looks wrong.
function renderLinkTime(link) {
    const kind = kindOfLink(link);
    if (!carriesVehicles(kind) || !link.leg || link.leg.problem) return '';
    const estimate = modelHours(timedLeg(link), anyVehicle(kind) ? 'supply' : 'store');
    const suspect = suspectTime(link.time, timedLeg(link), anyVehicle(kind) ? 'supply' : 'store');
    const how = link.time ? `${howLabels[link.time.how] ?? 'your figure'}${link.time.checkedOn ? `, ${link.time.checkedOn}` : ''}` : '';
    return `<div class="links travelTime"><b>Travel time, door to door</b>
        <div class="field"><label for="linkTime">Your time</label><span><input type="text" id="linkTime" data-time-input="${escape(link.id)}" value="${escape(link.time ? clock(link.time.hours) : '')}" placeholder="${escape(clock(estimate))}" title="${escape(how || 'Loading, the drive and unloading: 1:25, 85 min or 1 h 25 min (T)')}"></span><span class="basis ${link.time ? 'user' : 'assumed'}">${link.time ? 'yours' : 'routed'}</span></div>
        <div class="field"><label for="linkTimeWhen">When</label><select id="linkTimeWhen" data-time-when="${escape(link.id)}">${Object.entries(whenLabels).map(([key, label]) => `<option value="${key}" ${(link.time?.when ?? 'any') === key ? 'selected' : ''}>${escape(label)}</option>`).join('')}</select></div>
        ${suspect ? `<div class="detail flag">⚠ ${escape(suspect)}</div>` : ''}
        <div class="detail">${link.time ? `${escape(how.charAt(0).toUpperCase() + how.slice(1))}. ` : `Empty: ${escape(formatDuration(timedLeg(link).hours))} ${linkMode(link) === 'road' ? 'on the road' : `on the ${modes[linkMode(link)].noun}`} and ${escape(formatDuration(estimate - timedLeg(link).hours))} at the gates (loading and unloading, assumed), ${escape(formatDuration(estimate))} in all. `}${linkMode(link) !== 'road' ? '' : `Read it off <button class="link" type="button" data-directions="google" data-for="${escape(link.id)}">Google Maps ↗</button> or <button class="link" type="button" data-directions="osm" data-for="${escape(link.id)}">OpenStreetMap ↗</button>.`}</div></div>`;
}

function wireLinkVehicles(link) {
    const card = $('#selectionCard');
    const ends = `${pinById(link.from)?.name} → ${pinById(link.to)?.name}`;
    card.querySelectorAll('[data-link-vehicle]').forEach((choice) => choice.addEventListener('change', () => {
        const index = Number(choice.dataset.linkVehicle);
        changeLinkVehicles(link, (carried) => {
            carried[index] = { type: choice.value, fleet: null };
            // The same type twice is one type.
            if (carried.length === 2 && carried[0].type === carried[1].type) carried.splice(1, 1);
        }, `choosing the vehicles of ${ends}`);
    }));
    card.querySelectorAll('[data-link-fleet]').forEach((input) => input.addEventListener('change', () => {
        const index = Number(input.dataset.linkFleet);
        const value = input.value === '' ? null : Math.max(0, Math.round(Number(input.value)));
        changeLinkVehicles(link, (carried) => { carried[index].fleet = Number.isFinite(value) ? value : null; }, `changing the fleet of ${ends}`);
    }));
    card.querySelector('[data-link-vehicle-remove]')?.addEventListener('click', () => changeLinkVehicles(link, (carried) => carried.splice(1, 1), `taking a vehicle off ${ends}`));
    $('#addLinkVehicle')?.addEventListener('click', () => {
        const carried = linkVehicles(link);
        const other = state.vehicles.find((type) => typeAllowed(type, link) && !carried.some((item) => item.type === type.id));
        if (!other) { refuse('Every vehicle type that may take this link already does.'); return; }
        changeLinkVehicles(link, (list) => list.push({ type: other.id, fleet: null }), `adding a vehicle to ${ends}`);
    });
}

function renamePin(pin, text) {
    const name = String(text ?? '').trim();
    if (!name || name === pin.name) return;
    checkpoint(`renaming ${pin.name}`);
    pin.name = name;
    $('#selectionCard').dataset.for = '';
    networkChanged();
}

function roadText(pin) {
    if (!state.router) return '';
    const metres = snapOf(pin);
    if (metres === null) return 'Too far from any road loaded: its legs are straight-line estimates.';
    return metres > farMetres ? `${number(metres / 1000, 1)} km from the nearest road loaded: its legs start with a long access leg.` : `On the roads (${number(metres)} m from the nearest).`;
}

// The palette: a role chosen, then clicks on the map place pins of it, until Escape or the same role again.
function setAddRole(role) {
    map.setAddKind(role);
    document.querySelectorAll('[data-add]').forEach((each) => each.classList.toggle('active', each.dataset.add === role));
    $('#mapHint').hidden = !role;
    if (role) $('#mapHint').textContent = `Click the map to place a ${roles[role].label.toLowerCase()}, as many as you like. Escape (or ${roleIds.indexOf(role) + 1} again) to stop.`;
    renderPopover();
}
document.querySelectorAll('[data-add]').forEach((button) => button.addEventListener('click', () => {
    if (!state.roads) { $('#regionStatus').innerHTML = notice('warning', 'Load the roads of a place, or use the sample region, first.'); return; }
    setAddRole(map.addKind === button.dataset.add ? null : button.dataset.add);
}));

// ---- the network: a file of sites -------------------------------------------------------------------------

$('#sitesButton').addEventListener('click', async () => {
    try {
        const chosen = await call(api.chooseFile(importerId, 'sites'));
        if (!chosen.chosen) return;
        setBusy(true);
        const answer = await call(api.runImport(importerId, { step: 'sites' }));
        if (answer.report?.errors?.length) throw new Error(answer.report.errors.join(' '));
        checkpoint('loading your sites');
        const loaded = networkFromSites(answer.data.sites, state.pins, state.categories);
        loaded.pins.forEach(withRecipe);
        state.pins.push(...loaded.pins);
        state.links.push(...loaded.links);
        const warnings = [...(answer.report?.warnings ?? []), ...loaded.problems];
        $('#sitesStatus').innerHTML = notice('ok', `${loaded.pins.length} site${loaded.pins.length === 1 ? '' : 's'} and ${loaded.links.length} link${loaded.links.length === 1 ? '' : 's'} from your file.`) + warnings.map((text) => notice('warning', text)).join('');
        for (const section of ['#stepNetwork', '#stepBuild']) $(section).hidden = false;
        networkChanged();
        // Sites of the file that lie beyond the roads loaded are brought into view.
        const area = state.roads?.map?.bbox;
        if (area && loaded.pins.some((pin) => pin.lat < area.south || pin.lat > area.north || pin.lon < area.west || pin.lon > area.east)) map.fit();
        $('#saveSitesButton').disabled = false;
    } catch (error) {
        $('#sitesStatus').innerHTML = notice('error', error.message);
    } finally {
        setBusy(false);
    }
});

// The network as a CSV the user keeps: Load your sites reads it back.
$('#saveSitesButton').addEventListener('click', () => {
    const text = writeSites(state.pins, state.links, state.categories);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    link.download = 'network.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    state.savedCsv = text;
});

// ---- suggestions from public data, only when asked for ------------------------------------------------------

document.querySelectorAll('[data-fetch-source]').forEach((button) => button.addEventListener('click', () => fetchSuggestions(button.dataset.fetchSource)));

async function fetchSuggestions(source) {
    if (state.busy || !state.roads) return;
    const row = $(`[data-source-state="${source}"]`);
    setBusy(true);
    row.className = 'state small';
    $('#suggestionNotices').innerHTML = '';
    let portwatchProblem = null;
    try {
        const missing = sources[source].kinds.filter((kind) => !state.available.has(kind));
        if (missing.length) {
            if (!state.bbox) throw new Error('The sample region holds no more data to suggest from.');
            const progress = $('#fetchProgress');
            progress.hidden = false;
            progress.innerHTML = missing.map((kind) => `<li data-kind="${kind}"><span>${labels[kind]}</span><span class="state">waiting</span></li>`).join('')
                + (sources[source].portwatch ? '<li data-kind="portwatch"><span>Port activity (IMF PortWatch)</span><span class="state">waiting</span></li>' : '');
            row.textContent = 'fetching…';
            await fetchKinds(missing, progress, { fresh: state.fresh });
            if (sources[source].portwatch) portwatchProblem = await fetchPortActivity(progress.querySelector('[data-kind="portwatch"]'));
        }
        await discoverSuggestions([...new Set([...Object.keys(state.suggestions), source])]);
        state.sourceTab = source;
        $('#suggestions').open = true;
        renderSuggestions();
        renderNetwork();
        if (portwatchProblem) $('#suggestionNotices').insertAdjacentHTML('afterbegin', notice('warning', `Port activity could not be fetched from IMF PortWatch (${portwatchProblem}), so every port starts with an assumed volume. Load the roads and ask for ports again later to match it.`));
    } catch (error) {
        row.className = 'state small failed';
        row.textContent = 'failed';
        $('#suggestionNotices').innerHTML = notice('error', error.message);
        $('#suggestions').open = true;
        $('#suggestionView').hidden = false;
    } finally {
        setBusy(false);
    }
}

// The suggestions of the sources asked for, from the data the host holds.
async function discoverSuggestions(asked) {
    const answer = await call(api.runImport(importerId, { step: 'discover', sources: asked, ...(state.bbox ? { bbox: state.bbox } : {}) }));
    if (answer.report?.errors?.length) throw new Error(answer.report.errors.join(' '));
    const data = answer.data;
    state.suggestions = Object.fromEntries(asked.map((source) => [source, {
        candidates: { [sources[source].group]: data.candidates[sources[source].group] ?? [] },
        coverage: data.coverage[source], notices: data.notices.filter((item) => noticeKinds[source].includes(item.kind))
    }]));
    map.setOverlay(data.overlay);
    if (data.attribution && !$('#attribution').textContent.includes(data.attribution)) $('#attribution').textContent = `${$('#attribution').textContent} · ${data.attribution}`;
    renderHistoryHint();
}

// IMF PortWatch: the ports around the region, then a year of history for each that matches a port found.
// Optional: if it fails, the ports are still suggested with assumed volumes, and the problem is returned.
async function fetchPortActivity(row) {
    const show = (text) => { row.querySelector('.state').textContent = text; };
    const fetchWithRetry = async (role, url, name) => {
        for (let attempt = 0; ; attempt += 1) {
            try {
                const answer = await call(api.fetchFile(importerId, role, url, name, fetchMode(state.fresh)));
                fetched(role, answer);
                return answer;
            } catch (error) {
                if (!busy(error.message) || attempt >= 1) throw error;
                await countdown(row, retryDelaysSeconds[0], 'server busy');
            }
        }
    };
    try {
        show('ports…');
        let bytes = (await fetchWithRetry('portwatchPorts', portwatchPortsUrl(state.bbox), 'portwatch-ports.json')).bytes;
        // Which listed ports match a port found: discovery decides, so ask it before fetching histories.
        const first = await call(api.runImport(importerId, { step: 'discover', sources: ['ports'], bbox: state.bbox }));
        const portids = [...new Set((first.data?.candidates.ports ?? []).map((port) => port.portwatch?.portid).filter(Boolean))];
        for (const [index, portid] of portids.entries()) {
            show(`history ${index + 1} of ${portids.length}…`);
            bytes += (await fetchWithRetry('portwatchActivity', portwatchActivityUrl(portid), `portwatch-${portid}.json`)).bytes;
        }
        row.classList.add('done');
        show(`${portids.length} port${portids.length === 1 ? '' : 's'} matched, ${number(bytes / 1024)} KB`);
        state.available.add('portwatchPorts');
        state.available.add('portwatchActivity');
        return null;
    } catch (error) {
        row.classList.add('failed');
        show('not available');
        // Without the ports list, a partial set of histories would only confuse: clear both.
        for (const role of ['portwatchPorts', 'portwatchActivity']) await call(api.clearFile(importerId, role)).catch(() => {});
        return error.message;
    }
}

function describeCandidate(site, group) {
    if (group === 'ports') {
        const land = `${number(site.areaSquareKilometres, 2)} km² of port land${site.commercial ? ', commercial' : ''}${site.anchorages ? `, ${site.anchorages} anchorage${site.anchorages === 1 ? '' : 's'}` : ''}`;
        if (site.activity) return `${land} · IMF PortWatch (${site.portwatch.name}): about ${number(site.activity.importTonnesPerDay / conversion().tonnesPerTeu * conversion().inlandShare)} TEU/day inland, ${number(site.activity.containerCallsPerDay, 1)} container ships a day, ${site.activity.from} to ${site.activity.to}`;
        return site.portwatch ? `${land} · IMF PortWatch (${site.portwatch.name}): no recent activity` : land;
    }
    if (group === 'zones') {
        const basis = { mapped: 'mapped', approximate: 'from building outlines', estimated: 'estimated from industrial land' }[site.floorAreaBasis] ?? site.floorAreaBasis;
        return `${number(site.floorAreaSquareMetres / 1000)}k m² floor area (${basis})${site.buildings ? `, ${site.buildings} buildings` : ''}${site.roadKilometres !== null && site.roadKilometres !== undefined ? `, ${number(site.roadKilometres, 1)} km to a major road` : ''}`;
    }
    const basis = { assumed: ' (assumed)', shared: ` (an even share of ${site.city}'s population)` }[site.populationBasis] ?? '';
    return `Population ${number(site.population)}${basis}${site.suburbs?.length ? ` · ${site.suburbs.length} suburb${site.suburbs.length === 1 ? '' : 's'}: ${site.suburbs.slice(0, 4).join(', ')}${site.suburbs.length > 4 ? '…' : ''}` : ''}`;
}

function renderSuggestions() {
    const asked = Object.keys(state.suggestions);
    for (const source of Object.keys(sources)) {
        const row = $(`[data-source-state="${source}"]`);
        const found = state.suggestions[source];
        if (found) {
            row.className = 'state small done';
            const kind = sources[source].kinds[0];
            const when = kind && state.fetchedAt[kind] ? `, fetched ${dateOf(state.fetchedAt[kind].at)}${state.fetchedAt[kind].cached ? ' (kept)' : ''}` : '';
            row.textContent = `${found.candidates[sources[source].group]?.length ?? 0} found${when}`;
        } else if (!row.classList.contains('failed')) {
            row.className = 'state small';
            row.textContent = '';
        }
    }
    $('#suggestionView').hidden = !asked.length;
    if (!asked.length) return;
    if (!asked.includes(state.sourceTab)) state.sourceTab = asked[0];
    $('#sourceTabs').innerHTML = asked.map((source) => `<button type="button" role="tab" data-tab="${source}" class="${source === state.sourceTab ? 'active' : ''}">${sources[source].label}</button>`).join('');
    $('#sourceTabs').querySelectorAll('button').forEach((button) => button.addEventListener('click', () => { state.sourceTab = button.dataset.tab; renderSuggestions(); }));
    const group = sources[state.sourceTab].group;
    const candidates = state.suggestions[state.sourceTab].candidates[group] ?? [];
    const adopted = new Set(state.pins.map((pin) => pin.candidate?.id).filter(Boolean));
    $('#suggestionNotices').innerHTML = (state.suggestions[state.sourceTab].notices ?? []).map((item) => notice(item.level, item.text)).join('');
    $('#candidateList').innerHTML = candidates.map((site) => `
        <li data-id="${escape(site.id)}" class="${adopted.has(site.id) ? 'adopted' : ''}">
            <span></span>
            <span class="name" title="${escape(site.name)}">${escape(site.name)}</span>
            ${adopted.has(site.id) ? '<span class="muted small">in your network</span>' : `<button class="link" type="button" data-adopt="${escape(site.id)}">Adopt</button>`}
            <span class="detail">${escape(describeCandidate(site, group))}</span>
        </li>`).join('');
    $('#candidateList').querySelectorAll('[data-adopt]').forEach((button) => button.addEventListener('click', () => adopt(button.dataset.adopt)));
    $('#candidateList').querySelectorAll('li').forEach((row) => {
        row.addEventListener('mouseenter', () => map.setHighlight(row.dataset.id));
        row.addEventListener('mouseleave', () => map.setHighlight(null));
    });
}

$('#applyTop').addEventListener('click', () => {
    const count = Math.max(0, Math.round(Number($('#topN').value) || 0));
    const group = sources[state.sourceTab]?.group;
    if (!group) return;
    checkpoint(`adopting the top ${count}`);
    for (const candidate of (state.suggestions[state.sourceTab].candidates[group] ?? []).slice(0, count)) adoptCandidate(candidate, group);
    networkChanged();
    renderSuggestions();
});

// ---- the model ----------------------------------------------------------------------------------------------

$('#portVolume').addEventListener('input', () => {
    const value = Number($('#portVolume').value);
    if (value > 0) state.portVolume = value;
});
$('#portVolume').addEventListener('change', () => {
    const value = Number($('#portVolume').value);
    if (value > 0) state.portVolume = value;
    networkChanged();
});
$('#arrivalsSelect').addEventListener('change', () => networkChanged());
$('#historyFromInput').addEventListener('change', () => { state.historyChosen = true; state.historyAuto = null; networkChanged(); });
// How PortWatch's tonnes become TEU handed inland: the weight of a TEU, and the share not transhipped.
function conversion() {
    const tonnes = Number($('#tonnesPerTeuInput').value);
    const share = Number($('#inlandShareInput').value);
    return {
        tonnesPerTeu: tonnes >= 1 && tonnes <= 40 ? tonnes : 10,
        inlandShare: share > 0 && share <= 100 ? share / 100 : 1
    };
}
for (const selector of ['#tonnesPerTeuInput', '#inlandShareInput']) $(selector).addEventListener('change', () => { renderSuggestions(); networkChanged(); });

// A fleet operator: none, an invented one made for the model's lanes, or the user's own from a JSON file.
function showOperatorChoice() {
    $('#operatorFileButton').hidden = $('#operatorSelect').value !== 'file';
}
$('#operatorSelect').addEventListener('change', () => {
    showOperatorChoice();
    // Your own needs its file first; the build asks for it if it is missing.
    if ($('#operatorSelect').value !== 'file' || state.operatorFile) networkChanged();
    else $('#operatorFileButton').click();
});
$('#operatorFileButton').addEventListener('click', async () => {
    try {
        const chosen = await call(api.chooseFile(importerId, 'operator'));
        if (!chosen.chosen) return;
        state.operatorFile = true;
        $('#operatorFileButton').textContent = 'Choose another file';
        networkChanged();
    } catch (error) {
        $('#buildStatus').innerHTML = notice('error', error.message);
    }
});

// The port settings show once the network has a port.
const showPortSettings = () => { $('#portSettings').hidden = !state.pins.some((pin) => pin.role === 'port'); };

// The network's inputs with each figure given in another currency converted into its money, at the rates under Money
// (lib/money.mjs): what a model is built from. Refused, with why, when a figure's currency has no rate to the network's.
const moneyFieldLabel = ({ kind, key }) => (kind === 'vehicle' ? vehicleFields : kind === 'category' ? categoryFields : Object.values(roles).flatMap((role) => role.fields)).find((field) => field.key === key)?.label ?? key;
function givenInputs({ refuse: refused = true } = {}) {
    const given = moneyInputs({ pins: state.pins, vehicles: state.vehicles, categories: state.categories }, state.currency, state.rates);
    if (refused && given.missing.length) throw new Error(given.missing.map((item) => missingRateText(item, state.currency, moneyFieldLabel(item))).join(' '));
    return given;
}

async function build({ focus = false } = {}) {
    // Asked while something else runs (another build, a fetch, a scenario): build once that ends, if anything changed
    // after the last build began, so no change is lost and nothing is rebuilt for nothing.
    if (state.busy) { state.buildAgain = true; return; }
    const editsAtStart = state.edits ?? 0;
    setBusy(true);
    $('#buildStatus').innerHTML = notice('', 'Building the model…');
    try {
        if (state.router) routeLinks(state.pins, state.links, state.router, state.lines);
        // The host accepts 2 MB of options: a large network's roads are left out, and its lanes drawn straight.
        const given = givenInputs();
        let network = networkSelection(given.pins, state.links, { catalogue: given.vehicles, categories: given.categories, holidays: state.holidays, unit: state.goodsUnit });
        const straight = JSON.stringify(network).length > maximumNetworkBytes;
        if (straight) network = networkSelection(given.pins, state.links, { paths: false, catalogue: given.vehicles, categories: given.categories, holidays: state.holidays, unit: state.goodsUnit });
        const answer = await call(api.runImport(importerId, {
            step: 'buildNetwork', ...(state.bbox ? { bbox: state.bbox } : {}), network,
            settings: { portTeuPerDay: state.portVolume, arrivals: $('#arrivalsSelect').value, historyFrom: $('#historyFromInput').value || null, ...conversion(), operator: null, standbyPorts: [...state.standby], timeFactor: timeFactor() }
        }));
        if (!answer.imported) throw new Error((answer.report?.errors ?? ['The model could not be built.']).join(' '));
        state.built = answer.data;
        // When it was built: two runs on different builds ran on different networks, and their comparison says so.
        state.built.builtAt = Date.now();
        // The figures given in another currency, and what each came to: said where the costs are explained.
        state.built.conversions = given.conversions;
        // The host now holds this model, so a scenario can run on it.
        state.imported = true;
        state.builtEdits = editsAtStart;
        await call(api.openInCanvas(null, { focus, silent: true, session: sessionState() }));
        $('#showButton').disabled = false;
        const histories = state.built.histories ?? [];
        $('#buildStatus').innerHTML = notice('ok', `${answer.report.summary}: ${state.built.nodes} nodes and ${state.built.edges} relationships, now in the canvas.`)
            + (histories.length ? notice('', `Arrivals follow IMF PortWatch history: ${histories.map((item) => `${item.port} from ${item.from} (model day 0) to ${item.to}`).join('; ')}.`) : '')
            + state.built.warnings.map((text) => notice('warning', text)).join('')
            + (straight ? notice('', 'The lanes are drawn straight on the map: the roads of this many links are more than the window may send in one go. Their times and distances are routed over the roads as usual.') : '')
            + (state.built.unusedLinks?.length ? notice('', `Suggested links left out of the model: ${state.built.unusedLinks.map((item) => `${item.from} → ${item.to} (it ${item.why})`).join(', ')}. Make one yours to build it anyway.`) : '');
        renderBuilt();
        renderNetwork();
        $('#stepNetwork').classList.add('completed');
        $('#stepBuild').classList.add('completed');
        updateStepSummaries();
        state.scenario = null;
        renderScenario({ fetchTransits: true });
    } catch (error) {
        $('#buildStatus').innerHTML = notice('error', error.message);
    } finally {
        setBusy(false);
    }
}

// The lanes on the map: what the model was built to carry or, after a scenario run, what each lane carried while the
// scenario lasted, drawn against the same scale so a lane that lost its cargo is visibly thinner, and coloured where it
// carried less or more than in the baseline over the same days.
function renderFlows() {
    const built = state.built;
    const flows = state.scenario?.flows && built?.corridors ? state.scenario.flows : null;
    const toggle = $('#flowView');
    toggle.hidden = !flows;
    if (flows) {
        // The days are in a second, small line of the button, which keeps one height whatever the width of the bar.
        toggle.querySelector('[data-flows="scenario"]').innerHTML = `Scenario <small>day ${number(state.scenario.start)} to ${number(state.scenario.until)}</small>`;
        toggle.querySelectorAll('[data-flows]').forEach((button) => button.classList.toggle('active', button.dataset.flows === (state.mapShows ?? 'scenario')));
    }
    const during = flows && state.mapShows !== 'baseline' ? flows : null;
    $('#legendFell').hidden = !during;
    $('#legendRose').hidden = !during;
    renderMarks();
    if (!built) { map.setFlows(null); return; }
    const positions = new Map(state.pins.map((pin) => [pin.name, pin]));
    const sum = (names, index) => names.reduce((total, name) => total + (during[name]?.[index] ?? 0), 0);
    map.setFlows({
        // The roads the lanes run on (a build saved before corridors falls back to straight lanes).
        corridors: built.corridors?.map((corridor) => {
            if (!during) return corridor;
            const baseline = sum(corridor.lanes, 0);
            const rate = sum(corridor.lanes, 1);
            // Changed when it moved by more than a tenth and more than a TEU a day; stopped when almost nothing moved.
            const change = baseline >= 1 && rate < 0.05 * baseline ? 'stopped' : rate < 0.9 * baseline - 1 ? 'fell' : rate > 1.1 * baseline + 1 ? 'rose' : null;
            return { ...corridor, rate, baseline, change };
        }) ?? null,
        // One scale for both views: the busiest corridor as built.
        scale: during ? Math.max(1, ...built.corridors.map((corridor) => corridor.rate)) : null,
        lanes: view().lanes.filter((lane) => positions.has(lane.from) && positions.has(lane.site ?? lane.to)).map((lane) => ({
            from: positions.get(lane.from), to: positions.get(lane.site ?? lane.to), rate: lane.rate,
            title: `${laneEnds(lane)}: ${number(lane.rate, 1)} ${goods()}/day, ${number(lane.kilometres, 1)} km, ${number(lane.leadTime * 24, 1)} h, ${trucksOf(lane)}${lane.vehicles ? '' : ' trucks'}${lane.operator ? ` (${built.operator.name})` : ''}`
        })),
        // Who serves whom is drawn by the links themselves.
        serves: [],
        unit: goods()
    });
}

// Where on the map a lane's X goes: half way along the road its link was routed over, else half way between its ends.
function laneMidpoint(lane) {
    const from = pinNamed(lane.from);
    const to = pinNamed(lane.site ?? lane.to);
    if (!from || !to) return null;
    const points = state.links.find((link) => link.from === from.id && link.to === to.id)?.leg?.path?.points;
    if (!points?.length) return { lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2 };
    const step = (a, b) => Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180));
    const total = points.slice(1).reduce((sum, point, index) => sum + step(points[index], point), 0);
    let walked = 0;
    for (let index = 1; index < points.length; index += 1) {
        const length = step(points[index - 1], points[index]);
        if (walked + length >= total / 2 && length > 0) {
            const share = (total / 2 - walked) / length;
            return { lat: points[index - 1].lat + share * (points[index].lat - points[index - 1].lat), lon: points[index - 1].lon + share * (points[index].lon - points[index - 1].lon) };
        }
        walked += length;
    }
    return points[Math.floor(points.length / 2)];
}

// A red X on a closed road: on the road a road closure scenario closed, while the map shows that scenario; and, fainter,
// on the road chosen in the Road closure tab before it runs, once the user has turned to that tab or chosen a road there
// (not merely because it is the tab open after a build) and while the Scenarios step is open. A detour keeps the road
// open: no X.
function renderMarks() {
    const marks = [];
    const built = state.built;
    const ran = state.scenario?.id === 'roadClosure' ? state.scenario.closure : null;
    const showing = ran && state.mapShows !== 'baseline' && ran.mode !== 'detour';
    if (built && showing) {
        const lane = view().lanes.find((item) => item.name === ran.lane);
        const at = lane && laneMidpoint(lane);
        if (at) marks.push({ ...at, kind: 'closed', title: `${laneEnds(lane)}: ${ran.open > 0 ? `open ${ran.open}% of the way` : 'closed'} from day ${ran.startDay} for ${ran.days} days` });
    }
    const choosing = built && state.closureChosen && !$('#stepScenario').hidden && !$('#stepScenario').classList.contains('collapsed')
        && state.scenarioTab === 'roadClosure' && $('#closureModeSelect').value !== 'detour';
    const chosen = choosing ? view().lanes.find((item) => item.name === $('#closureLaneSelect').value) : null;
    if (chosen && !(showing && chosen.name === ran.lane)) {
        const at = laneMidpoint(chosen);
        if (at) marks.push({ ...at, kind: 'planned', title: `${laneEnds(chosen)}: to be closed when the scenario runs` });
    }
    // A ring round a supplier short or late: those of the scenario shown on the map.
    const trouble = built && state.scenario?.id === 'supplierTrouble' && state.mapShows !== 'baseline' ? state.scenario.supplierTrouble : null;
    const rings = (trouble?.suppliers ?? []).map((name) => ({ pin: pinNamed(name), name })).filter((item) => item.pin).map(({ pin, name }) => ({
        lat: pin.lat, lon: pin.lon, kind: 'supplier',
        title: `${name}: ${[trouble.short > 0 ? `makes ${trouble.short}% less` : '', trouble.late > 0 ? `takes ${String(trouble.late)} days longer` : ''].filter(Boolean).join(' and ')} from day ${trouble.startDay} for ${trouble.days} days`
    }));
    // And one round a site that is down.
    const downed = built && state.scenario?.id === 'siteDown' && state.mapShows !== 'baseline' ? state.scenario.siteDown : null;
    const downPin = downed ? pinNamed(downed.site) : null;
    const downRings = downPin ? [{ lat: downPin.lat, lon: downPin.lon, kind: 'down', title: `${downed.site}: ${downed.kind === 'warehouse' ? 'down' : 'closed'} from day ${downed.startDay} for ${downed.days} days` }] : [];
    // Each port's yard, after a run whose lanes are on the map: its time in the yard, the normal in the baseline view and
    // the longest while the scenario lasted in the scenario's. A jam a shortage makes is in the yard, not on the lanes.
    const result = built && state.scenario?.flows && built.corridors ? state.scenario : null;
    const yards = (result?.ports ?? []).filter((port) => port.yard && pinNamed(port.name)).map((port) => {
        const pin = pinNamed(port.name);
        const hours = state.mapShows === 'baseline' ? port.yard.baseline : port.yard.scenario;
        const worse = hours > 1.1 * port.yard.normal + 1;
        return {
            lat: pin.lat, lon: pin.lon, kind: 'yard', hours, normal: port.yard.normal, worse,
            label: worse ? `${number(hours, 1)} h in the yard, normally ${number(port.yard.normal, 1)}` : `${number(hours, 1)} h in the yard`,
            title: `${port.name}: ${state.mapShows === 'baseline' ? 'its normal time in the yard' : 'the longest a box waited in its yard while the scenario lasted'}`
        };
    });
    map.setMarks([...marks, ...rings, ...downRings, ...yards]);
    $('#legendYard').hidden = !yards.length;
    $('#legendDown').hidden = !downRings.length;
    $('#legendSupplier').hidden = !rings.length;
    $('#legendClosed').hidden = !marks.length;
    $('#legendClosedText').textContent = marks.some((mark) => mark.kind === 'closed') ? 'Road closed' : 'Road to close';
}

function renderBuilt() {
    renderFlows();
    const built = state.built;
    const basisLabel = { routed: 'routed', local: 'local streets', 'straight-line': 'straight line' };
    const count = (basis) => built.provenance.filter((entry) => entry.basis === basis).length;
    const bases = ['assumed', 'synthetic', 'user'].filter((basis) => count(basis)).map((basis) => `${count(basis)} ${basis === 'user' ? 'yours' : basis}`);
    $('#buildResult').innerHTML = `
        <table>
            <thead><tr><th>Road lane</th><th class="number">${goods()}/day</th><th class="number">km</th><th class="number">hours</th></tr></thead>
            <tbody>${view().lanes.map((lane) => `<tr><td>${escape(laneEnds(lane))} <span class="basis ${lane.basis === 'routed' ? '' : 'assumed'}">${basisLabel[lane.basis]}</span>${lane.operator ? ` <span class="basis ${built.operator.synthetic ? 'synthetic' : 'user'}">operator</span>` : ''}${lane.standby ? ' <span class="basis" title="Carries nothing until cargo is diverted to its port">standby</span>' : ''}<div class="basis" title="${built.operator ? `${escape(built.operator.trucks.map((truck) => truck.label).join(' + '))}` : built.vehicles ? 'The vehicles it runs on, of each type' : 'Trucks of the first size'}">${built.vehicles ? '' : 'trucks: '}${trucksOf(lane)}</div></td><td class="number">${number(lane.rate, 1)}</td><td class="number">${number(lane.kilometres, 1)}</td><td class="number">${number(lane.leadTime * 24, 1)}</td></tr>`).join('')}</tbody>
        </table>
        ${renderOperator(built.operator)}
        <table>
            <thead><tr><th>Store or customer area</th><th>Served from</th><th class="number">${goods()}/day</th></tr></thead>
            <tbody>${view().served.map((item) => `<tr><td>${escape(item.town)}</td><td>${escape(item.zone)}</td><td class="number">${number(item.demand, 1)}</td></tr>`).join('')}</tbody>
        </table>
        <details><summary>Where every value comes from (${built.provenance.length}${bases.length ? `; ${bases.join(', ')}` : ''})</summary>
            <table><thead><tr><th>Site</th><th>Value</th><th>Basis</th></tr></thead>
            <tbody>${built.provenance.map((entry) => `<tr><td>${escape(entry.entity)}</td><td>${escape(entry.parameter)}: ${number(entry.value, entry.unit === 'day' ? 3 : 1)} ${escape(entry.unit)}<div class="basis">${escape(entry.detail ?? '')}</div></td><td><span class="basis ${['assumed', 'synthetic', 'user'].includes(entry.basis) ? entry.basis : ''}">${escape(entry.basis === 'user' ? 'yours' : entry.basis)}</span></td></tr>`).join('')}</tbody></table>
        </details>`;
}

// A lane's trucks: of the first size, plus the second when it has any; with vehicle types, each by its name.
const trucksOf = (lane) => (lane.vehicles
    // A fleet shared among categories is added up again here, and comes back a hair off a whole number: written to a
    // tenth, not to the last digit the sum left.
    ? lane.vehicles.map((item) => `${vehicleCount(item.fleet)} ${item.name.toLowerCase()}${vehicleCount(item.fleet) === '1' ? '' : 's'}`).join(' + ')
    : lane.fleet2 ? `${vehicleCount(lane.fleet)} + ${vehicleCount(lane.fleet2)}` : `${vehicleCount(lane.fleet)}`);
const vehicleCount = (count) => String(Number(Number(count).toFixed(1)));
// What the model counts: pallets for a network with vehicle types, TEU for one built before them.
const goods = () => state.built?.unit ?? 'TEU';
// A lane's ends as the user named them: a store's lane ends at the store, not at its stock room's node.
const laneEnds = (lane) => `${lane.from} → ${lane.site ?? lane.to}`;

// The fleet operator: its trucks and costs, its depots, and each lane it carries with the capacity it has there
// against what the lane's flow needs on the road.
function renderOperator(operator) {
    if (!operator) return '';
    const label = operator.synthetic ? '<span class="basis synthetic">synthetic: invented and plausible, not a real company</span>' : '<span class="basis user">yours</span>';
    return `
        <p class="small"><b>${escape(operator.name)}</b> ${label}</p>
        <table><thead><tr><th>Truck</th><th class="number">TEU</th><th class="number">per km</th><th class="number">per day</th></tr></thead>
            <tbody>${operator.trucks.map((truck) => `<tr><td>${escape(truck.label)}</td><td class="number">${number(truck.teu)}</td><td class="number">${number(truck.costPerKm, 2)}</td><td class="number">${number(truck.costPerDay)}</td></tr>`).join('')}</tbody></table>
        <table><thead><tr><th>Lane it carries</th><th>Depot</th><th class="number">trucks</th><th class="number" title="TEU of trucks on the lane, against what its flow needs to keep up: the trucks on the road, loaded and returning, and a loading period's flow idle at the port">capacity / need</th></tr></thead>
            <tbody>${operator.lanes.map((lane) => `<tr><td>${escape(lane.name.replace(/^Road /, ''))}</td><td>${escape(lane.depot)}</td><td class="number">${trucksOf(lane)}</td><td class="number${lane.capacity < lane.need ? ' worse' : ''}">${number(lane.capacity)} / ${number(lane.need)}</td></tr>`).join('')}</tbody></table>
        <p class="muted small">Costs are in ${escape(operator.currency ?? 'cost units')}. Lanes it does not carry use its truck sizes and costs too, with a fleet sized to their flow.</p>`;
}

// A click is a change of its own: if a build is running, the model is built again once it ends.
$('#buildButton').addEventListener('click', () => { state.edits = (state.edits ?? 0) + 1; build({ focus: false }); });
$('#showButton').addEventListener('click', async () => {
    // The session goes with it, so settings changed since the last build are kept when the project is saved.
    try { await call(api.openInCanvas(null, { focus: true, silent: true, session: sessionState() })); } catch (error) { $('#buildStatus').innerHTML = notice('error', error.message); }
});

// ---- the session kept with the project ------------------------------------------------------------------
// Kept after every change too, not only with a build: a network placed and not yet built is saved with the project.
function keepSessionSoon() {
    if (!api?.keepSession || state.restoring) return;
    clearTimeout(state.keepTimer);
    state.keepTimer = setTimeout(() => {
        if (state.restoring || !state.roads) return;
        api.keepSession(sessionState()).catch?.(() => {});
    }, 800);
}

// Everything the window needs to carry on where it was: the place, the network and the last build's tables. The host
// keeps the fetched map data beside it, so a saved project reopens its region offline.
function sessionState() {
    return {
        version: 2, place: state.place ? { display_name: state.place.display_name, boundingbox: state.place.boundingbox } : null,
        margin: String(marginKilometres()), bbox: state.bbox, roadLevel: state.roadLevel, sample: Boolean(state.sample), portVolume: state.portVolume,
        // Links without their legs, which are routed again when the session is restored (from the same roads, the same legs).
        holidays: state.holidays, currency: state.currency, rates: state.rates, showIn: state.showIn, goodsUnit: state.goodsUnit, extract: state.extract, extractStored: state.extractFile?.stored ?? null, pins: state.pins, links: state.links.map(({ id, from, to, basis, mode, vehicles, time, backup, share }) => ({ id, from, to, basis, ...(mode && mode !== 'road' ? { mode } : {}), ...(vehicles ? { vehicles } : {}), ...(time ? { time } : {}), ...(backup ? { backup: true } : {}), ...(Number(share) > 0 ? { share: Number(share) } : {}) })), vehicles: state.vehicles, categories: state.categories,
        useCalibration: Boolean(state.useCalibration),
        dismissed: [...state.dismissed], suggestions: Object.keys(state.suggestions), available: [...state.available], listRole: state.listRole,
        built: state.built, keepInStep: $('#keepInStep').checked,
        arrivals: $('#arrivalsSelect').value, historyFrom: $('#historyFromInput').value || null, historyChosen: Boolean(state.historyChosen), ...conversion(),
        operator: $('#operatorSelect').value || null, operatorFile: Boolean(state.operatorFile), standby: [...state.standby],
        disruption: { ...disruptionSettings(), dependence: [...state.dependence], transits: [...state.transits].filter(([, value]) => value && !value.error) },
        scenarioTab: state.scenarioTab, scenarioSettings: scenarioSettings(), scenario: state.scenario,
        runs: state.runs, compareWith: state.compareWith ?? null, ranking: state.ranking ?? null, siteComparison: state.siteComparison ?? null, siteStress: $('#siteStressSelect').value || 'none',
        rank: { suppliers: $('#rankSuppliers').checked, warehouses: $('#rankWarehouses').checked, roads: $('#rankRoads').checked, storeRoads: $('#rankStoreRoads').checked }
    };
}

// A session kept by the earlier curation workflow: its kept and added sites become pins, linked as suggested.
async function migrateSession(saved) {
    const asked = Object.keys(sources).filter((source) => sources[source].kinds.every((kind) => state.available.has(kind)));
    if (asked.length) await discoverSuggestions(asked);
    const sourceOf = { ports: 'ports', zones: 'warehouses', towns: 'towns' };
    const changes = new Map(saved.changes ?? []);
    for (const group of ['ports', 'zones', 'towns']) {
        const candidates = state.suggestions[sourceOf[group]]?.candidates[group] ?? [];
        for (const id of saved.kept?.[group] ?? []) {
            const candidate = candidates.find((item) => item.id === id);
            if (!candidate) continue;
            const change = changes.get(id) ?? {};
            const pin = adoptCandidate({ ...candidate, ...(change.lat !== undefined ? { lat: change.lat, lon: change.lon } : {}), ...(change.name ? { name: change.name } : {}) }, group);
            if (pin && change.teuPerDay > 0 && pin.role === 'port') setField(pin, 'teuPerDay', change.teuPerDay);
        }
    }
    for (const site of saved.added ?? []) {
        const role = { port: 'port', zone: 'warehouse', town: 'customerArea' }[site.kind];
        const fields = site.teuPerDay > 0 ? { [role === 'port' ? 'teuPerDay' : 'demand']: site.teuPerDay } : {};
        state.pins.push(createPin(role, site, { name: site.name, pins: state.pins, fields }));
    }
}

async function restoreSession() {
    if (!api?.restoreSession) return;
    let answer;
    try {
        answer = await call(api.restoreSession());
    } catch {
        return;
    }
    const saved = answer.session;
    if (!saved || ![1, 2].includes(saved.version)) return;
    setBusy(true);
    state.restoring = true;
    try {
        state.place = saved.place;
        state.bbox = saved.bbox;
        state.roadLevel = saved.roadLevel ?? 'major';
        state.sample = Boolean(saved.sample);
        if (saved.margin) setMargin(saved.margin);
        $('#roadLevelSelect').value = state.roadLevel;
        if (state.place) {
            $('#chosenRegion').hidden = false;
            $('#chosenName').textContent = state.place.display_name;
        }
        // The roles the host holds: what the session says, else what its inputs list.
        state.available = new Set(saved.available ?? (answer.inputs ?? []).map((input) => input.role));
        state.portVolume = saved.portVolume ?? null;
        $('#keepInStep').checked = saved.keepInStep !== false;
        if (saved.arrivals) $('#arrivalsSelect').value = saved.arrivals;
        $('#historyFromInput').value = saved.historyFrom ?? '';
        // A session from before the period was chosen for the user keeps the period it had.
        state.historyChosen = saved.historyChosen ?? true;
        $('#tonnesPerTeuInput').value = saved.tonnesPerTeu ?? 10;
        $('#inlandShareInput').value = Math.round((saved.inlandShare ?? 1) * 100);
        $('#operatorSelect').value = saved.operator ?? '';
        state.operatorFile = Boolean(saved.operatorFile);
        state.standby = new Set(saved.standby ?? []);
        if (state.operatorFile) $('#operatorFileButton').textContent = 'Choose another file';
        showOperatorChoice();
        state.scenarioTab = saved.scenarioTab ?? 'chokepointDisruption';
        state.savedScenarioSettings = saved.scenarioSettings ?? null;
        if (saved.disruption) {
            state.dependence = new Map(saved.disruption.dependence ?? []);
            state.transits = new Map(saved.disruption.transits ?? []);
            $('#cutInput').value = saved.disruption.cut ?? 50;
            $('#startInput').value = saved.disruption.startDay ?? 10;
            $('#durationInput').value = saved.disruption.days ?? 30;
            $('#delayedInput').value = saved.disruption.delayed ?? 0;
            $('#catchUpInput').value = saved.disruption.catchUpDays ?? 20;
            $('#divertedInput').value = saved.disruption.diverted ?? 0;
            $('#trucksFoundInput').value = saved.disruption.trucksFound ?? 100;
            $('#divertBerthsInput').value = saved.disruption.divertBerths ?? '';
            $('#demandDuringInput').value = saved.disruption.demandDuring ?? 0;
            state.savedDivertTo = saved.disruption.divertTo ?? null;
            $('#divertedInput2').value = saved.disruption.diverted2 ?? 0;
            $('#divertBerthsInput2').value = saved.disruption.divertBerths2 ?? '';
            state.savedDivertTo2 = saved.disruption.divertTo2 ?? null;
            state.savedChokepoint = saved.disruption.chokepoint ?? null;
        }
        state.built = null;
        // A session from before stock and vehicles: its pins get the figures they lack, and the default vehicles.
        state.pins = (saved.version === 2 ? saved.pins ?? [] : []).map(completeFields);
        state.links = saved.version === 2 ? saved.links ?? [] : [];
        // And one from before categories: the default three, and a refrigerated vehicle for the chilled ones to go by.
        state.vehicles = completeCatalogue(saved.vehicles, { refrigerated: !saved.categories });
        state.categories = completeCategories(saved.categories);
        state.holidays = Array.isArray(saved.holidays) ? saved.holidays : [];
        renderHolidays();
        state.currency = cleanCurrency(saved.currency);
        state.rates = cleanRates(saved.rates);
        state.showIn = currencyCode(saved.showIn) ?? '';
        state.goodsUnit = saved.goodsUnit === 'TEU' ? 'TEU' : 'pallets';
        renderMoney();
        state.useCalibration = Boolean(saved.useCalibration);
        renderVehicles();
        renderCategories();
        state.dismissed = new Set(saved.dismissed ?? []);
        state.listRole = saved.listRole ?? 'all';
        await loadRoads({ keepNetwork: true });
        if (saved.version === 2 && saved.suggestions?.length) await discoverSuggestions(saved.suggestions);
        if (saved.version === 1) await migrateSession(saved);
        if (saved.built) state.built = saved.built;
        state.restoring = false;
        renderSuggestions();
        networkChanged({ rebuild: false });
        if (saved.built) {
            renderBuilt();
            $('#showButton').disabled = false;
            state.scenario = saved.scenario ?? null;
            state.ranking = saved.ranking ?? null;
            state.siteComparison = saved.siteComparison ?? null;
            state.savedSiteStress = saved.siteStress ?? null;
            if (saved.rank) for (const [key, id] of [['suppliers', '#rankSuppliers'], ['warehouses', '#rankWarehouses'], ['roads', '#rankRoads'], ['storeRoads', '#rankStoreRoads']]) $(id).checked = Boolean(saved.rank[key]);
            state.runs = Array.isArray(saved.runs) ? saved.runs : [];
            state.compareWith = saved.compareWith ?? undefined;
            renderScenario();
            $('#buildStatus').innerHTML = notice('ok', `The model in the canvas is the one this session built: ${saved.built.nodes} nodes and ${saved.built.edges} relationships.`);
        }
        const when = answer.savedAt ? new Date(answer.savedAt).toLocaleString() : 'earlier';
        // When the map data the session holds was fetched, by kind, or the file it was read from.
        state.fetchedAt = {};
        state.extract = (answer.inputs ?? []).find((input) => input.role === 'roads' && input.derivedFrom)?.derivedFrom ?? (typeof saved.extract === 'string' ? saved.extract : null);
        // The files themselves are not kept with a session: none is in hand after a restore.
        state.extractFile = null;
        // Maps from the file store the session was read from are put in hand again, if still kept: no dialog to reopen it.
        if (Array.isArray(saved.extractStored) && saved.extractStored.length && api?.useStoredFiles) {
            refreshLibrary().then(() => {
                const ids = saved.extractStored.filter((id) => state.library.some((file) => file.id === id));
                if (ids.length) holdStored(ids).catch(() => {});
            });
        }
        for (const input of (answer.inputs ?? []).filter((item) => item.retrievedAt)) {
            const known = state.fetchedAt[input.role];
            if (!known || input.retrievedAt < known.at) state.fetchedAt[input.role] = { at: input.retrievedAt, cached: false };
        }
        renderDataAge();
        const fetched = (answer.inputs ?? []).filter((input) => input.retrievedAt).map((input) => input.retrievedAt).sort()[0];
        $('#regionStatus').innerHTML = notice('ok', `Restored the session kept with this project (saved ${when}).${fetched ? ` Its map data was fetched on ${new Date(fetched).toLocaleDateString()}; load the roads again for newer data.` : ''}`)
            + (saved.version === 1 ? notice('warning', 'This session was kept by the earlier workflow, which kept sites from lists: they are now pins on the map, linked as suggested. The model in the canvas was built the earlier way; build again to build it from the links shown.') : '');
    } catch (error) {
        $('#regionStatus').innerHTML = notice('error', `The session kept with this project could not be restored: ${error.message}`);
    } finally {
        state.restoring = false;
        setBusy(false);
    }
}

function setBusy(busy) {
    state.busy = busy;
    if (!busy && state.buildAgain) {
        state.buildAgain = false;
        if ((state.edits ?? 0) !== state.builtEdits) setTimeout(() => build({ focus: false }), 0);
    }
    // Run waits too: a scenario asked for while the model is being built would otherwise be silently ignored.
    for (const selector of ['#fetchButton', '#sampleButton', '#extractHereButton', '#downloadLoadButton', '#sitesButton', '#searchButton', '#runScenarioButton', ...Object.keys(sources).map((source) => `[data-fetch-source="${source}"]`)]) $(selector).disabled = busy;
    if (!busy) showArea();
    const errors = networkProblems(state.pins, state.links, state.vehicles, state.categories, state.holidays).filter((problem) => problem.level === 'error');
    $('#buildButton').disabled = busy || errors.length > 0 || !state.pins.length;
}

// For the window tests: the state, to read how long routing took (only when the page is opened with ?inspect).
if (new URLSearchParams(location.search).has('inspect')) window.logisticsToolboxState = state;

if (!api) $('#regionStatus').innerHTML = notice('error', 'This window must be opened from Konjugate.');
else { restoreSession(); renderCacheSummary(); }

// ---- the scenarios: a chokepoint disruption --------------------------------------------------------------------------
// Fewer ships through a chokepoint for a while: each kept port's arrivals fall by its share of ships through it times
// the cut. The shares start from geography (a port in an enclosed sea depends on the strait that closes it) and are
// the user's to change. The scenario forks the model on the day the disruption starts.
const day = 86400;

// The port pin of a built port: what was found there when adopted, else the pin itself. A supplier has no sea.
const portSite = (port) => {
    const pin = state.pins.find((item) => item.name === port.name && item.role === 'port');
    return pin ? { ...pin, ...(pin.candidate ?? {}), lat: pin.lat, lon: pin.lon } : null;
};
// A port's shares through each chokepoint: the user's own, else the sea it lies in.
function sharesOf(port) {
    if (port.supplier) return {};
    if (state.dependence.has(port.name)) return state.dependence.get(port.name);
    const site = portSite(port);
    return (site?.chokepoints ?? (site ? chokepointDependence(site) : { shares: {} })).shares;
}
const seaOf = (port) => {
    const site = portSite(port);
    return (site?.chokepoints ?? (site ? chokepointDependence(site) : { sea: null })).sea;
};
// The ports of the model, without its suppliers: what ships reach.
const builtPorts = () => (view()?.ports ?? []).filter((port) => !port.supplier);
// The sites that can go down: its warehouses, and the stores and dark stores that hold stock, each with the nodes of
// the model that hold its stock (one for each category). None in a build saved before deliveries could be stopped.
function downSites() {
    const shown = view();
    if (!shown || !state.built.deliveries) return [];
    const stores = (shown.stores ?? []).map((item) => ({ name: item.name, kind: item.role === 'darkStore' ? 'dark store' : 'store', stock: item.stock, demand: item.demand, lostShare: item.lostShare }));
    const warehouses = [...new Set(shown.lanes.filter((lane) => lane.kind !== 'store').map((lane) => lane.to))].map((name) => ({ name, kind: 'warehouse', stock: name }));
    return [...warehouses, ...stores].map((site) => ({ ...site, nodes: shown.members.get(site.stock) ?? [] })).filter((site) => site.nodes.length);
}
const chosenDownSite = (choice = $('#downSiteSelect').value) => downSites().find((site) => `site:${site.name}` === choice) ?? null;
// A node that holds a site's stock, as the user names the site: a store by its name, not its stock room's.
const siteNamed = (node) => { const name = view().siteOf(node); return (view().stores ?? []).find((item) => item.stock === name)?.name ?? name; };
// And its suppliers, which make what is ordered from them (a build saved before they did has none to make late).
const builtSuppliers = () => (view()?.ports ?? []).filter((port) => port.supplier && port.members.every((copy) => copy.leadDays > 0));

function disruptionSettings() {
    return {
        chokepoint: $('#chokepointSelect').value || null,
        cut: Number($('#cutInput').value), startDay: Number($('#startInput').value), days: Number($('#durationInput').value),
        delayed: Number($('#delayedInput').value) || 0, catchUpDays: Number($('#catchUpInput').value) || 0,
        diverted: Number($('#divertedInput').value) || 0, divertTo: $('#divertToSelect').value || null,
        trucksFound: $('#trucksFoundInput').value === '' ? 100 : Number($('#trucksFoundInput').value),
        divertBerths: Number($('#divertBerthsInput').value) > 0 ? Number($('#divertBerthsInput').value) : null,
        demandDuring: Number($('#demandDuringInput').value) || 0,
        diverted2: Number($('#divertedInput2').value) || 0, divertTo2: $('#divertToSelect2').value || null,
        divertBerths2: Number($('#divertBerthsInput2').value) > 0 ? Number($('#divertBerthsInput2').value) : null
    };
}

function renderScenario({ fetchTransits = false } = {}) {
    const built = state.built;
    $('#stepScenario').hidden = !view()?.ports;
    if (!view()?.ports) return;
    // The chokepoints a kept port depends on first, then the rest.
    const used = new Set(view().ports.flatMap((port) => Object.entries(sharesOf(port)).filter(([, share]) => share > 0).map(([id]) => id)));
    const previous = $('#chokepointSelect').value || state.savedChokepoint;
    state.savedChokepoint = null;
    const option = (item) => `<option value="${item.id}">${escape(item.name)}</option>`;
    $('#chokepointSelect').innerHTML = (used.size ? `<optgroup label="Your ports depend on">${chokepoints.filter((item) => used.has(item.id)).map(option).join('')}</optgroup>` : '')
        + `<optgroup label="${used.size ? 'Other chokepoints' : 'Chokepoints'}">${chokepoints.filter((item) => !used.has(item.id)).map(option).join('')}</optgroup>`;
    if (previous && chokepointById.has(previous)) $('#chokepointSelect').value = previous;
    // A network with no port has no chokepoint to disrupt: its tab is hidden, and nothing is fetched for it.
    const hasPorts = builtPorts().length > 0;
    offerScenario('chokepointDisruption', hasPorts);
    if (!hasPorts && state.scenarioTab === 'chokepointDisruption') state.scenarioTab = 'roadClosure';
    // And one with no supplier has none to be short or late.
    offerScenario('supplierTrouble', builtSuppliers().length);
    if (!builtSuppliers().length && state.scenarioTab === 'supplierTrouble') state.scenarioTab = 'roadClosure';
    // Nor can a site go down in a build from before deliveries could be stopped.
    offerScenario('siteDown', downSites().length);
    // And failures are ranked where a site can go down: a network placed on the map.
    offerScenario('weakestLink', downSites().length);
    if (!downSites().length && state.scenarioTab === 'weakestLink') state.scenarioTab = 'roadClosure';
    // And the network as planned, with its hours and holidays and no disruption.
    offerScenario('asPlanned', downSites().length);
    if (!downSites().length && state.scenarioTab === 'asPlanned') state.scenarioTab = 'roadClosure';
    // And candidate sites are compared there too.
    offerScenario('newSite', downSites().length);
    if (!downSites().length && state.scenarioTab === 'newSite') state.scenarioTab = 'roadClosure';
    if (!downSites().length && state.scenarioTab === 'siteDown') state.scenarioTab = 'roadClosure';
    // Low water where links go by water (or by rail: a train may be loaded short too).
    offerScenario('lowWater', lowWaterLanes('all').length);
    renderLowWaterWords();
    if (!lowWaterLanes('all').length && state.scenarioTab === 'lowWater') state.scenarioTab = 'roadClosure';
    renderDependence();
    // After a fresh build, fetch the chokepoint's transits; when restoring a session (perhaps offline), show only what was kept.
    if (hasPorts) renderTransits({ fetch: fetchTransits });
    renderScenarioChoices();
    renderScenarioResult();
}

// The ports cargo can be diverted to: kept ports the chokepoint doesn't reach.
function renderDiversion() {
    const chokepoint = $('#chokepointSelect').value;
    const previous = $('#divertToSelect').value || state.savedDivertTo;
    state.savedDivertTo = null;
    const outside = builtPorts().filter((port) => !((sharesOf(port)[chokepoint] ?? 0) > 0));
    $('#divertToSelect').innerHTML = outside.length
        ? outside.map((port) => `<option value="${escape(port.name)}">${escape(port.name)} (berths for ${number(port.berths ?? port.arrivals * 1.5)} ${goods()}/day)</option>`).join('')
        : '<option value="">no kept port outside it</option>';
    if (previous && outside.some((port) => port.name === previous)) $('#divertToSelect').value = previous;
    // A second port: any other kept port outside the chokepoint.
    const previous2 = $('#divertToSelect2').value || state.savedDivertTo2;
    state.savedDivertTo2 = null;
    const others = outside.filter((port) => port.name !== $('#divertToSelect').value);
    $('#divertToSelect2').innerHTML = others.map((port) => `<option value="${escape(port.name)}">${escape(port.name)} (berths for ${number(port.berths ?? port.arrivals * 1.5)} ${goods()}/day)</option>`).join('');
    if (previous2 && others.some((port) => port.name === previous2)) $('#divertToSelect2').value = previous2;
    showDiversionRows();
}
// The trucks and berths row once anything is diverted; the second port once there is one to choose.
function showDiversionRows() {
    const diverting = Number($('#divertedInput').value) > 0;
    $('#diversionRow').hidden = !diverting;
    $('#diversionRow2').hidden = !(diverting && $('#divertToSelect2').options.length);
}
$('#divertedInput').addEventListener('input', showDiversionRows);
$('#divertToSelect').addEventListener('change', renderDiversion);

function renderDependence() {
    renderDiversion();
    const chokepoint = $('#chokepointSelect').value;
    $('#dependenceTable').innerHTML = `<thead><tr><th>Port</th><th>Sea</th><th class="number" title="The share of the port's ships that pass this chokepoint: from the sea it lies in, an assumption you can change">Through it</th></tr></thead><tbody>${
        builtPorts().map((port) => `<tr data-port="${escape(port.name)}"><td>${escape(port.name)}</td><td class="sea">${escape(seaOf(port) ?? 'open sea')}</td>`
            + `<td class="number"><input type="number" min="0" max="100" step="5" value="${Math.round((sharesOf(port)[chokepoint] ?? 0) * 100)}" aria-label="Share of ${escape(port.name)}'s ships through the chokepoint"> %</td></tr>`).join('')
    }</tbody>`;
    $('#dependenceTable').querySelectorAll('input').forEach((input) => input.addEventListener('change', () => {
        const name = input.closest('tr').dataset.port;
        const port = view().ports.find((item) => item.name === name);
        const value = Math.min(100, Math.max(0, Number(input.value) || 0)) / 100;
        state.dependence.set(name, { ...sharesOf(port), [$('#chokepointSelect').value]: value });
        input.value = Math.round(value * 100);
        renderDiversion();
        // A port's own drop, as a cut, depends on its share through the chokepoint.
        renderTransits({ fetch: false });
    }));
}

// The chokepoint's container ships a day lately against its busiest full year, from PortWatch: the cut it shows.
async function renderTransits({ fetch = true } = {}) {
    const chokepoint = $('#chokepointSelect').value;
    const box = $('#transitSummary');
    if (!chokepoint) { box.hidden = true; return; }
    box.hidden = false;
    if (!state.transits.has(chokepoint) && !fetch) {
        box.innerHTML = `How busy ${escape(chokepointById.get(chokepoint).name)} is lately: <button class="link" type="button" id="fetchTransits">Fetch its transits from IMF PortWatch</button>`;
        $('#fetchTransits').addEventListener('click', () => renderTransits());
        return;
    }
    if (!state.transits.has(chokepoint)) {
        box.textContent = 'Fetching its transits from IMF PortWatch…';
        try {
            const [yearly, recent] = [await call(api.fetchText(chokepointYearlyUrl(chokepoint))), await call(api.fetchText(chokepointRecentUrl(chokepoint)))];
            state.transits.set(chokepoint, summariseTransits(yearly.text, recent.text));
        } catch (error) {
            state.transits.set(chokepoint, { error: error.message });
        }
        if ($('#chokepointSelect').value !== chokepoint) return;
    }
    // A port's own fall in imports is often the better cut than the strait's: some ships still come, or cargo for it
    // comes another way. For a port that receives only part of its ships through the chokepoint, the cut that gives
    // its fall is that fall over its share.
    const months = (month) => new Date(`${month}-01T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const own = (view()?.ports ?? []).map((port) => ({ port, share: sharesOf(port)[chokepoint] ?? 0 }))
        .filter(({ port, share }) => share > 0 && port.shift?.change < 0)
        .map(({ port, share }) => ({ name: port.name, fell: Math.round(-port.shift.change * 100), cut: Math.min(100, Math.round(-port.shift.change / share * 100)), month: months(port.shift.month), share }));
    const ownLinks = own.map((item) => ` ${escape(item.name)}'s own imports fell ${item.fell}% from ${item.month}${item.share < 1 ? ` (${Math.round(item.share * 100)}% of its ships pass here)` : ''}: <button class="link" type="button" data-own-cut="${item.cut}" title="Often the better cut for one port: some ships still come, or cargo comes another way">use ${item.cut}%</button>.`).join('');
    const listenOwn = () => box.querySelectorAll('[data-own-cut]').forEach((button) => button.addEventListener('click', () => { $('#cutInput').value = button.dataset.ownCut; }));
    const transits = state.transits.get(chokepoint);
    if (!transits || transits.error) {
        box.innerHTML = `Its transits could not be fetched from IMF PortWatch${transits?.error ? ` (${escape(transits.error)})` : ''}. Set the cut yourself.${ownLinks}`;
        listenOwn();
        return;
    }
    const percent = Math.round(transits.drop * 100);
    box.innerHTML = `${escape(chokepointById.get(chokepoint).name)}: ${number(transits.recent.containerShips, 1)} container ships a day from ${transits.recent.from} to ${transits.recent.to}, against ${number(transits.usual.containerShips, 1)} in ${transits.usual.year}, its busiest full year`
        + (percent > 0 ? `: ${percent}% fewer. <button class="link" type="button" id="useDrop">Use ${percent}%</button>.` : '.')
        + ownLinks
        + ' <span class="muted">IMF PortWatch (Source: International Monetary Fund).</span>';
    $('#useDrop')?.addEventListener('click', () => { $('#cutInput').value = percent; });
    listenOwn();
}

$('#chokepointSelect').addEventListener('change', () => { renderDependence(); renderTransits(); });

// ---- the scenarios: choosing one ----------------------------------------------------------------------------------
// Six scenarios share the days they run for and the summary of what they changed: a chokepoint disruption (above), a
// road closed, the fleet changed, demand stepped up, a supplier short or late and a site down.
const scenarioIds = ['asPlanned', 'chokepointDisruption', 'roadClosure', 'lowWater', 'fleetChange', 'demandSurge', 'supplierTrouble', 'siteDown', 'weakestLink', 'newSite'];

// Whether a scenario is offered in the picker: one that does not apply to the network built is left out of it.
function offerScenario(id, offered) {
    const option = $(`#scenarioSelect option[value="${id}"]`);
    option.hidden = !offered;
    option.disabled = !offered;
}
function showScenarioTab() {
    $('#scenarioSelect').value = state.scenarioTab;
    document.querySelectorAll('.scenarioPanel').forEach((panel) => { panel.hidden = panel.dataset.panel !== state.scenarioTab; });
    $('#runScenarioButton').textContent = { weakestLink: 'Run them all and rank', newSite: 'Build and compare them', asPlanned: 'Run it as planned' }[state.scenarioTab] ?? 'Run the scenario';
    renderRanking();
    renderSiteComparison();
    renderMarks();
}
$('#scenarioSelect').addEventListener('change', (event) => {
    state.scenarioTab = event.target.value;
    if (state.scenarioTab === 'roadClosure') state.closureChosen = true;
    showScenarioTab();
});

// ---- a new site: the network as it is and with each candidate open, built, run and set side by side -----------------
// The disruptions a comparison can run under: normal weeks alone, or one of the scenarios as its own tab has it set.
const siteStresses = [['none', 'normal weeks only'], ['roadClosure', 'the road closure, as you have set it under Scenarios'], ['supplierTrouble', 'the supplier short or late, as you have set it under Scenarios'], ['siteDown', 'the site down, as you have set it under Scenarios'], ['demandSurge', 'the change in demand, as you have set it under Scenarios'], ['fleetChange', 'the change in vehicles, as you have set it under Scenarios']];
function renderSiteHint() {
    const select = $('#siteStressSelect');
    const chosen = select.value || state.savedSiteStress || 'none';
    state.savedSiteStress = null;
    select.innerHTML = siteStresses.filter(([id]) => id !== 'supplierTrouble' || builtSuppliers().length).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
    if ([...select.options].some((option) => option.value === chosen)) select.value = chosen;
    const candidates = state.pins.filter(isCandidate);
    $('#siteHint').textContent = candidates.length
        ? `${candidates.length} candidate${candidates.length === 1 ? '' : 's'} to compare with the network as it is: ${candidates.map((pin) => pin.name).join(', ')}. ${candidates.length + 1} networks are built and run, one after another.`
        : 'No candidate yet: place a warehouse, tick A candidate on its card, and link it.';
}
// The model of the network with these candidates open, built in the host (not shown in the canvas).
async function importVariant(open) {
    if (state.router) routeLinks(state.pins, state.links, state.router, state.lines);
    const given = givenInputs();
    const choose = (paths) => networkSelection(given.pins, state.links, { paths, catalogue: given.vehicles, categories: given.categories, open, holidays: state.holidays, unit: state.goodsUnit });
    let network = choose(true);
    if (JSON.stringify(network).length > maximumNetworkBytes) network = choose(false);
    const answer = await call(api.runImport(importerId, {
        step: 'buildNetwork', ...(state.bbox ? { bbox: state.bbox } : {}), network,
        settings: { portTeuPerDay: state.portVolume, arrivals: $('#arrivalsSelect').value, historyFrom: $('#historyFromInput').value || null, ...conversion(), operator: null, standbyPorts: [...state.standby], timeFactor: timeFactor() }
    }));
    if (!answer.imported) throw new Error((answer.report?.errors ?? ['The model could not be built.']).join(' '));
    return answer.data;
}
// A run that changes nothing, for normal weeks: one site's demand held as it is.
function quietRun(common) {
    const [town] = state.built.towns;
    return { id: 'demandSurge', supplied: { byParameter: { baseDemand: { entities: [town.name], samples: { [town.name]: heldPath({ outside: town.demand, inside: town.demand, ...common }) } } } }, lanes: [], describe: 'Normal weeks.' };
}
async function compareCandidates(start, runTime, status) {
    // Fixed costs and costs to open in the network's money, as the models are built.
    const given = givenInputs();
    const candidates = given.pins.filter(isCandidate);
    if (!candidates.length) throw new Error('Place a warehouse, tick A candidate on its card and link it first: there is no candidate to compare.');
    const stress = $('#siteStressSelect').value;
    const duration = Number($('#durationInput').value) * day;
    const common = { start, duration, forkAt: start, runTime };
    const fixedOf = (open) => openNetwork(given.pins, state.links, open).pins.reduce((sum, pin) => sum + (Number(pin.fields?.fixedCost?.value) > 0 ? Number(pin.fields.fixedCost.value) : 0), 0);
    const variants = [{ name: 'As it is', candidate: null, open: [] }, ...candidates.map((pin) => ({ name: `With ${pin.name}`, candidate: pin.name, open: [pin.id], openingCost: Number(pin.fields?.openingCost?.value) > 0 ? Number(pin.fields.openingCost.value) : null }))];
    const kept = state.built;
    const rows = [];
    let described = null;
    try {
        for (const [index, variant] of variants.entries()) {
            status.innerHTML = notice('', `Building and running network ${index + 1} of ${variants.length}: ${variant.name.toLowerCase()}…`);
            const row = { name: variant.name, candidate: variant.candidate, openingCost: variant.openingCost ?? null, fixedMonthly: fixedOf(variant.open) };
            try {
                state.built = await importVariant(variant.open);
                state.imported = true;
                // The choices of the scenario tabs, for this network: what was chosen is kept where it is still there.
                renderScenarioChoices();
                const run = stress === 'none' ? quietRun(common) : scenarioRun(stress, start, runTime, status);
                if (!run) throw new Error('the disruption chosen needs an answer under its own scenario first.');
                const id = run.id ?? stress;
                const answer = await call(api.runScenario(id, { supplied: run.supplied, forkAt: start, runTime, signals: summarySignals, retain: false }));
                const result = summariseRun(answer, id, run, start, duration);
                described ??= stress === 'none' ? null : run.describe;
                const out = (result.stores ?? []).map((item) => item.emptyDays.scenario - item.emptyDays.baseline).filter((span) => span > outNoise);
                const cost = runningCost(result.totals);
                Object.assign(row, {
                    days: result.days, running: cost.baseline, lostNormal: result.totals.lostValue?.baseline ?? 0,
                    stress: stress === 'none' ? null : { lostValue: result.totals.lostValue?.scenario ?? 0, lost: result.totals.lost?.scenario ?? 0, storesOut: out.length, longest: Math.max(0, ...out), running: cost.scenario }
                });
            } catch (error) {
                row.error = error.message;
            }
            rows.push(row);
        }
    } finally {
        state.built = kept;
    }
    state.siteComparison = { start: start / day, days: duration / day, stress, described, rows: compareSites(rows) };
    status.innerHTML = notice('', 'Building the network as it is again…');
    // The host holds the last network built: build the one on the map again, so the canvas and the scenarios are its own.
    setBusy(false);
    await build();
    status.innerHTML = '';
    state.scenarioTab = 'newSite';
    showScenarioTab();
    keepSessionSoon();
}
function renderSiteComparison() {
    const panel = $('#siteComparison');
    const comparison = state.siteComparison;
    panel.hidden = !comparison || state.scenarioTab !== 'newSite';
    if (panel.hidden) { panel.innerHTML = ''; return; }
    const stressed = comparison.rows.some((row) => row.stress);
    const [asIs] = comparison.rows;
    const mark = (row, value, base, lowerIsBetter = true) => (row === asIs || base === undefined ? '' : Math.abs(value - base) <= 1e-6 * Math.max(1, Math.abs(base)) ? '' : (value < base) === lowerIsBetter ? ' better' : ' worse');
    panel.innerHTML = `
        <p class="small">${comparison.described ? `Under: ${escape(comparison.described)}` : `Normal weeks, from day ${number(comparison.start)} to the end of the run.`}</p>
        <table class="business" id="siteTable"><thead><tr><th>Network</th><th class="number" title="Transport, fleet and holding costs in normal weeks, scaled to 30 days, with the fixed costs of its sites">cost a month</th><th class="number" title="Of that: the fixed costs you gave its sites">fixed</th>${stressed ? `<th class="number">stores out</th><th class="number" title="In the disruption, from the day it starts to the end of the run">sales lost (value)</th>` : ''}</tr></thead>
            <tbody>${comparison.rows.map((row) => (row.error
        ? `<tr><td>${escape(row.name)}</td><td colspan="${stressed ? 4 : 2}" class="muted">${escape(row.verdict)}</td></tr>`
        : `<tr><td>${escape(row.name)}${row === asIs ? '' : `<div class="basis">${escape(row.verdict)}</div>`}</td><td class="number${mark(row, row.monthlyCost, asIs.monthlyCost)}">${moneyFigureHtml(row.monthlyCost)}</td><td class="number">${moneyFigureHtml(row.fixedMonthly)}</td>${stressed ? `<td class="number${mark(row, row.stress.storesOut, asIs.stress?.storesOut)}">${number(row.stress.storesOut)}</td><td class="number${mark(row, row.stress.lostValue, asIs.stress?.lostValue)}">${moneyFigureHtml(row.stress.lostValue)}</td>` : ''}</tr>`)).join('')}</tbody></table>
        <p class="muted small">Each network was built and run on its own over the same days. A store linked to a candidate and to another warehouse draws on both, by their size and nearness. Fixed costs and the cost to open are your figures: a site with none given counts for nothing. Costs are in ${escape(moneyIn(shownMoney().label))}.</p>${moneyNoteHtml()}
        ${costPanel('sites')}`;
    wireCostPanel(panel);
}
$('#siteStressSelect').addEventListener('change', () => keepSessionSoon());

// ---- the weakest link: every failure run in turn, and ranked -------------------------------------------------------
// The failures the Weakest link tab runs, as ticked: each supplier starting nothing new (what it is making ships), each warehouse down, each road into
// a warehouse closed and, when asked for, each road to a store. Each is one of the window's own scenarios, with its
// sites waiting (no one orders elsewhere), so the ranking says what each failure costs if nothing is done about it.
function failuresToRank() {
    if (!view() || !downSites().length) return [];
    const ticked = (id) => $(id).checked;
    const roads = view().lanes.filter((lane) => !lane.standby && lane.rate > 0 && (lane.kind === 'store' ? ticked('#rankStoreRoads') : ticked('#rankRoads')));
    return [
        ...(ticked('#rankSuppliers') ? builtSuppliers().map((supplier) => ({ kind: 'supplier', name: supplier.name, what: `${supplier.name} starts nothing new` })) : []),
        ...(ticked('#rankWarehouses') ? downSites().filter((site) => site.kind === 'warehouse').map((site) => ({ kind: 'warehouse', name: site.name, what: `${site.name} is down` })) : []),
        ...roads.map((lane) => ({ kind: 'road', name: lane.name, what: `${laneEnds(lane)} is closed` }))
    ];
}
// The scenario a failure is, as scenarioRun would make it from its tab.
function failureRun(failure, common) {
    if (failure.kind === 'supplier') {
        const supplier = builtSuppliers().find((item) => item.name === failure.name);
        const plan = supplierPlan({ lanes: state.built.lanes, suppliers: state.built.ports.filter((port) => port.supplier), chosen: supplier.members.map((copy) => copy.name), short: 1, mode: 'wait', ...common });
        return { id: 'supplierTrouble', supplied: { byParameter: plan.supplied }, lanes: [], describe: failure.what };
    }
    if (failure.kind === 'warehouse') {
        const site = downSites().find((item) => item.name === failure.name);
        const plan = siteDownPlan({ lanes: state.built.lanes, deliveries: state.built.deliveries, nodes: site.nodes, mode: 'wait', ...common });
        return { id: 'siteDown', supplied: { byParameter: plan.supplied }, lanes: [], describe: failure.what };
    }
    const plan = closureAcross(state.built, view(), { closed: failure.name, mode: 'wait', open: 0, detourHours: 0, ...common });
    return { id: 'roadClosure', supplied: { byParameter: plan.supplied }, lanes: [], describe: failure.what };
}
// What a failure cost, from its run's summary: the figures the ranking shows, beyond the baseline's.
function failureCost(failure, result) {
    const stores = result.stores ?? [];
    const out = stores.map((item) => item.emptyDays.scenario - item.emptyDays.baseline).filter((span) => span > outNoise);
    const beyond = (pair) => (pair ? pair.scenario - pair.baseline : 0);
    return {
        ...failure, storesOut: out.length, longest: Math.max(0, ...out), lost: Math.max(0, beyond(result.totals.lost)), lostValue: Math.max(0, beyond(result.totals.lostValue)),
        fillDrop: Math.max(0, -beyond(result.totals.fill)), wait: Math.max(0, beyond(result.totals.wait)),
        of: (result.byCategory ?? []).filter((item) => item.storesOut > 0).map((item) => item.name),
        ...(result.unchanged ? { unchanged: true } : {})
    };
}
// Worst first: by the value of the sales lost, then the stores out and how long, then the demand not met and how long
// orders waited (a network of customer areas alone loses no sales).
const byCost = (a, b) => (b.lostValue - a.lostValue) || (b.lost - a.lost) || (b.storesOut - a.storesOut) || (b.longest - a.longest) || (b.fillDrop - a.fillDrop) || (b.wait - a.wait);

async function rankFailures(start, runTime, status) {
    const failures = failuresToRank();
    if (!failures.length) throw new Error('Tick at least one kind of failure to run.');
    const duration = Number($('#durationInput').value) * day;
    const common = { start, duration, forkAt: start, runTime };
    const rows = [];
    for (const [index, failure] of failures.entries()) {
        status.innerHTML = notice('', `Running failure ${index + 1} of ${failures.length}: ${failure.what}…`);
        const run = failureRun(failure, common);
        // Not kept in the canvas: one of many, summarised and let go.
        const answer = await call(api.runScenario(run.id, { supplied: run.supplied, forkAt: start, runTime, signals: summarySignals, retain: false }));
        rows.push(failureCost(failure, summariseRun(answer, run.id, run, start, duration)));
    }
    state.ranking = { start: start / day, days: duration / day, builtAt: state.built.builtAt ?? null, rows: rows.sort(byCost) };
    status.innerHTML = '';
    renderRanking();
    keepSessionSoon();
}

// The ranking, under the Weakest link tab: worst first, each with a button that runs it alone, for its map and details.
function renderRanking() {
    const panel = $('#rankingResult');
    const ranking = state.ranking;
    panel.hidden = !ranking || state.scenarioTab !== 'weakestLink';
    if (panel.hidden) { panel.innerHTML = ''; return; }
    const hasStores = Boolean(view()?.stores?.length);
    const stale = ranking.builtAt && state.built?.builtAt && ranking.builtAt !== state.built.builtAt;
    const harmless = ranking.rows.filter((row) => !(row.lost > 0.05 || row.storesOut || row.fillDrop > 0.0005 || row.wait > 0.01));
    const head = hasStores
        ? `<th class="number" title="Sales lost, in ${goods()}">lost</th><th class="number" title="What the sales lost were worth">value</th>`
        : '<th class="number">demand not met (points)</th><th class="number">days an order waited more</th>';
    const cells = (row) => (hasStores
        ? `<td class="number${row.lost > 0.05 ? ' worse' : ''}">${number(row.lost, 1)}</td><td class="number${row.lostValue > 0.5 ? ' worse' : ''}">${moneyFigureHtml(row.lostValue)}</td>`
        : `<td class="number${row.fillDrop > 0.0005 ? ' worse' : ''}">${number(row.fillDrop * 100, 1)}</td><td class="number${row.wait > 0.01 ? ' worse' : ''}">${number(row.wait, 2)}</td>`);
    panel.innerHTML = `
        <p class="headline">${withSums((say, label) => rankingHeadline(ranking, harmless.length, { say, label }))}</p>${moneyNoteHtml()}
        ${stale ? notice('warning', 'The network has been built again since these were run: run them again to rank it as it is now.') : ''}
        <table class="business" id="rankingTable"><thead><tr><th></th><th title="Each for ${number(ranking.days)} days from day ${number(ranking.start)}">If</th>${head}<th></th></tr></thead>
            <tbody>${ranking.rows.map((row, index) => `<tr><td class="number">${index + 1}</td><td>${escape(row.what)}${hasStores && row.storesOut ? `<div class="basis">${number(row.storesOut)} store${row.storesOut === 1 ? '' : 's'} out${row.of?.length ? ` of ${escape(listed(row.of))}` : ''}, the longest ${number(row.longest, 1)} days</div>` : ''}${row.unchanged ? '<div class="basis worse">its run is the baseline\'s to the last digit: it touches nothing that moves, or was never applied</div>' : ''}</td>${cells(row)}<td class="action"><button class="link" type="button" data-run-failure="${index}" title="Run this one alone, for its map and details">Run</button></td></tr>`).join('')}</tbody></table>
        <p class="muted small">Each failure was run on its own, with nothing done about it: no one orders elsewhere. Sales lost are in ${goods()} and values in ${escape(moneyIn(shownMoney().label))}, beyond the baseline's. A supplier that starts nothing new still ships what it was already making, over its lead time, so a short stop of a supplier with a long lead time costs less than a road from it closed for the same days.</p>`;
    panel.querySelectorAll('[data-run-failure]').forEach((button) => button.addEventListener('click', () => runFailureAlone(ranking.rows[Number(button.dataset.runFailure)])));
}
function rankingHeadline(ranking, harmless, { say = (sum) => moneyWords(sum, state.currency), label = state.currency } = {}) {
    const [worst] = ranking.rows;
    const costs = worst.lostValue > 0.5 ? `losing sales worth ${say(worst.lostValue)}${label ? ` ${label}` : ''}` : worst.lost > 0.05 ? `losing ${number(worst.lost, 1)} ${goods()} of sales`
        : worst.storesOut ? `${worst.storesOut} store${worst.storesOut === 1 ? '' : 's'} running out` : worst.fillDrop > 0.0005 ? `${number(worst.fillDrop * 100, 1)} points of demand not met` : null;
    if (!costs) return `None of the ${ranking.rows.length} failures run lost a sale or emptied a store over ${number(ranking.days)} days.`;
    const safe = harmless ? ` ${harmless} of the ${ranking.rows.length} cost nothing.` : '';
    return `The weakest link: ${worst.what.replace(/ (starts nothing new|is down|is closed)$/, '')}. If ${worst.what} for ${number(ranking.days)} days, it costs most, ${costs}.${safe}`;
}
// One failure of the ranking, run from its own tab as it was ranked, so its map and details show.
function runFailureAlone(row) {
    $('#startInput').value = state.ranking.start;
    $('#durationInput').value = state.ranking.days;
    if (row.kind === 'supplier') {
        state.scenarioTab = 'supplierTrouble';
        $('#supplierSelect').value = `supplier:${row.name}`;
        renderSupplierGoods('all');
        $('#supplierShortInput').value = 100;
        $('#supplierLateInput').value = 0;
        $('#supplierModeSelect').value = 'wait';
    } else if (row.kind === 'warehouse') {
        state.scenarioTab = 'siteDown';
        $('#downSiteSelect').value = `site:${row.name}`;
        $('#downModeSelect').value = 'wait';
    } else {
        state.scenarioTab = 'roadClosure';
        state.closureChosen = true;
        $('#closureLaneSelect').value = row.name;
        $('#closureModeSelect').value = 'wait';
        $('#closureOpenInput').value = 0;
    }
    showScenarioTab();
    renderScenarioHints();
    $('#runScenarioButton').click();
}
for (const selector of ['#rankSuppliers', '#rankWarehouses', '#rankRoads', '#rankStoreRoads']) $(selector).addEventListener('change', renderScenarioHints);

// From a warehouse's or a store's menu on the map: the Site down tab, with that site chosen, in view.
function planSiteDown(pin) {
    state.scenarioTab = 'siteDown';
    $('#stepScenario').classList.remove('collapsed');
    $('#downSiteSelect').value = `site:${pin.name}`;
    showScenarioTab();
    renderScenarioHints();
    $('#stepScenario').scrollIntoView({ block: 'nearest' });
    $('#downSiteSelect').focus();
}

// From a supplier's menu on the map: the Supplier tab, with that supplier chosen, in view.
function planSupplierTrouble(pin) {
    state.scenarioTab = 'supplierTrouble';
    $('#stepScenario').classList.remove('collapsed');
    $('#supplierSelect').value = `supplier:${pin.name}`;
    renderSupplierGoods();
    showScenarioTab();
    renderScenarioHints();
    $('#stepScenario').scrollIntoView({ block: 'nearest' });
    $('#supplierShortInput').focus();
}

// The lanes, fleets and towns each scenario can choose from, after a build.
function renderScenarioChoices() {
    const built = state.built;
    const saved = state.savedScenarioSettings;
    state.savedScenarioSettings = null;
    const keep = (selector, value) => { if (value !== undefined && value !== null && [...$(selector).options].some((option) => option.value === value)) $(selector).value = value; };
    // An operator that has just appeared is what a fleet change is first about: its lanes, not every lane.
    const operatorAppeared = built.operator && ![...$('#fleetLanesSelect').options].some((option) => option.value === 'operator');
    const previous = {
        down: $('#downSiteSelect').value || saved?.down?.site,
        supplier: $('#supplierSelect').value || saved?.supplier?.supplier, goods: $('#supplierGoodsSelect').value || saved?.supplier?.goods,
        lane: $('#closureLaneSelect').value || saved?.closure?.lane,
        fleet: saved?.fleet?.lanes ?? (operatorAppeared ? 'operator' : $('#fleetLanesSelect').value),
        towns: $('#demandTownsSelect').value || saved?.demand?.towns,
        lowWater: $('#lowWaterLanesSelect').value || saved?.lowWater?.lanes
    };
    // The lanes that may be in low water: every one by water, each one by water or by rail.
    const byWater = lowWaterLanes('water');
    $('#lowWaterLanesSelect').innerHTML = (byWater.length > 1 ? '<option value="water">every lane by water</option>' : '')
        + lowWaterLanes('all').map((lane) => `<option value="lane:${escape(lane.name)}">${escape(lane.mode === 'rail' ? 'by rail, ' : '')}${escape(laneEnds(lane))} (${number(lane.rate)} ${goods()}/day)</option>`).join('');
    keep('#lowWaterLanesSelect', previous.lowWater);
    if (saved?.lowWater) {
        $('#lowWaterShareInput').value = saved.lowWater.share ?? 40;
        $('#lowWaterModeSelect').value = saved.lowWater.mode ?? 'wait';
    }
    // Busiest lanes first: closing one of them matters most.
    $('#closureLaneSelect').innerHTML = [...view().lanes].sort((a, b) => b.rate - a.rate)
        .map((lane) => `<option value="${escape(lane.name)}">${lane.mode && lane.mode !== 'road' ? `by ${lane.mode}, ` : ''}${escape(laneEnds(lane))} (${number(lane.rate)} ${goods()}/day)</option>`).join('');
    keep('#closureLaneSelect', previous.lane);
    $('#fleetLanesSelect').innerHTML = (built.operator ? `<option value="operator">every lane ${escape(built.operator.name)} carries</option>` : '')
        + '<option value="all">every lane</option>'
        // With vehicle types: every lane a type runs on, as when vans or drivers of one kind are short.
        + (built.vehicles ?? []).filter((type) => view().lanes.some((lane) => lane.vehicles?.some((item) => item.type === type.id)))
            .map((type) => `<option value="type:${escape(type.id)}">every lane with ${escape(type.name.toLowerCase())}s</option>`).join('')
        + view().lanes.map((lane) => `<option value="lane:${escape(lane.name)}">${escape(laneEnds(lane))}</option>`).join('');
    keep('#fleetLanesSelect', previous.fleet);
    $('#demandTownsSelect').innerHTML = `<option value="all">${view().stores ? 'every store, dark store and customer area' : 'every town'}</option>`
        + [...(view().towns ?? [])].sort((a, b) => b.demand - a.demand).map((town) => `<option value="town:${escape(town.name)}">${escape(town.name)} (${number(town.demand, 1)} ${goods()}/day)</option>`).join('');
    keep('#demandTownsSelect', previous.towns);
    // The suppliers, the one that supplies most first: its trouble matters most.
    const suppliers = [...builtSuppliers()].sort((a, b) => b.arrivals - a.arrivals);
    $('#supplierSelect').innerHTML = suppliers.map((supplier) => `<option value="supplier:${escape(supplier.name)}">${escape(supplier.name)} (${number(supplier.arrivals, 1)} ${goods()}/day)</option>`).join('')
        + (suppliers.length > 1 ? '<option value="all">every supplier</option>' : '');
    keep('#supplierSelect', previous.supplier);
    renderSupplierGoods(previous.goods);
    // The sites that can go down, warehouses first.
    const group = (label, sites) => (sites.length ? `<optgroup label="${label}">${sites.map((site) => `<option value="site:${escape(site.name)}">${escape(site.name)}</option>`).join('')}</optgroup>` : '');
    $('#downSiteSelect').innerHTML = group('Warehouses', downSites().filter((site) => site.kind === 'warehouse')) + group('Stores and dark stores', downSites().filter((site) => site.kind !== 'warehouse'));
    keep('#downSiteSelect', previous.down);
    if (saved?.down) $('#downModeSelect').value = saved.down.mode ?? 'wait';
    if (saved?.supplier) {
        $('#supplierShortInput').value = saved.supplier.short ?? 50;
        $('#supplierLateInput').value = saved.supplier.late ?? 0;
        $('#supplierModeSelect').value = saved.supplier.mode ?? 'wait';
    }
    if (saved) {
        if (saved.closure) {
            $('#closureOpenInput').value = saved.closure.open ?? 0;
            $('#closureModeSelect').value = saved.closure.mode ?? 'wait';
            $('#detourHoursInput').value = saved.closure.detourHours ?? 3;
        }
        if (saved.fleet) $('#fleetChangeInput').value = saved.fleet.change ?? -30;
        if (saved.demand) $('#demandChangeInput').value = saved.demand.change ?? 30;
    }
    showScenarioTab();
    renderScenarioHints();
}

// The suppliers chosen in the Supplier tab, and the goods of theirs in trouble: everything they supply, or one category.
const chosenSuppliers = (choice = $('#supplierSelect').value) => builtSuppliers().filter((supplier) => choice === 'all' || `supplier:${supplier.name}` === choice);
function renderSupplierGoods(wanted = $('#supplierGoodsSelect').value) {
    const carried = new Set(chosenSuppliers().flatMap((supplier) => supplier.members.map((copy) => copy.category)));
    const categories = (view()?.categories ?? []).filter((category) => carried.has(category.id));
    $('#supplierGoodsSelect').innerHTML = `<option value="all">everything ${chosenSuppliers().length === 1 ? 'it supplies' : 'they supply'}</option>`
        + (categories.length > 1 ? categories.map((category) => `<option value="${escape(category.id)}">${escape(category.name)}</option>`).join('') : '');
    if ([...$('#supplierGoodsSelect').options].some((option) => option.value === wanted)) $('#supplierGoodsSelect').value = wanted;
}
// Their copies in the model: one for each category in trouble.
const supplierCopies = (settings) => chosenSuppliers(settings.supplier).flatMap((supplier) => supplier.members).filter((copy) => settings.goods === 'all' || copy.category === settings.goods);

function scenarioSettings() {
    return {
        down: { site: $('#downSiteSelect').value || null, mode: $('#downModeSelect').value },
        supplier: { supplier: $('#supplierSelect').value || null, goods: $('#supplierGoodsSelect').value || 'all', short: Number($('#supplierShortInput').value) || 0, late: Number($('#supplierLateInput').value) || 0, mode: $('#supplierModeSelect').value },
        closure: { lane: $('#closureLaneSelect').value || null, mode: $('#closureModeSelect').value, open: Number($('#closureOpenInput').value) || 0, detourHours: Number($('#detourHoursInput').value) || 0 },
        fleet: { lanes: $('#fleetLanesSelect').value || null, change: Number($('#fleetChangeInput').value) },
        demand: { towns: $('#demandTownsSelect').value || null, change: Number($('#demandChangeInput').value) },
        lowWater: { lanes: $('#lowWaterLanesSelect').value || null, share: Number($('#lowWaterShareInput').value), mode: $('#lowWaterModeSelect').value }
    };
}
// The low-water scenario in the words of what it is offered for: low water where any lane goes by water, trains loaded
// short where only lanes by rail do (a river and barges would mean nothing to a network with none).
const lowWaterIsRail = () => !lowWaterLanes('water').length && lowWaterLanes('all').length > 0;
function renderLowWaterWords() {
    const rail = lowWaterIsRail();
    $('#scenarioSelect option[value="lowWater"]').textContent = rail ? 'Trains loaded short' : 'Low water';
    $('#lowWaterIntro').textContent = rail
        ? 'Trains may load only part of what they can carry for a while: a weight limit on a bridge, or shorter trains while a line is worked on. Trains already loaded arrive with what they carry.'
        : 'A river runs low for a while: barges may load only part of what they can carry. Vehicles already loaded arrive with what they carry.';
    $('#lowWaterShareRow').title = rail
        ? 'How much of its capacity a train may load meanwhile. The figure is yours.'
        : 'How much of its capacity a vehicle may load while the water is low: on the Rhine it follows the level at gauges such as Kaub. The figure is yours: nothing here reads a gauge.';
}
// The lanes by water (and by rail) a low-water scenario may choose: 'water' every lane by water, 'all' those by rail
// too, or one, 'lane:<name>'. Standby lanes carry nothing to cut.
function lowWaterLanes(choice) {
    const lanes = (view()?.lanes ?? []).filter((lane) => (lane.mode === 'water' || lane.mode === 'rail') && !lane.standby);
    if (choice === 'all') return lanes;
    if (choice === 'water') return lanes.filter((lane) => lane.mode === 'water');
    return lanes.filter((lane) => `lane:${lane.name}` === choice);
}

const fleetLanes = (choice) => {
    const lanes = view().lanes;
    if (choice === 'operator') return lanes.filter((lane) => lane.operator);
    if (choice === 'all') return lanes;
    if (choice?.startsWith('type:')) return lanes.filter((lane) => lane.vehicles?.some((item) => `type:${item.type}` === choice));
    return lanes.filter((lane) => `lane:${lane.name}` === choice);
};
// A build saved before demand could be changed has no towns: rebuild to change it.
const demandTowns = (choice) => (choice === 'all' ? view().towns ?? [] : (view().towns ?? []).filter((town) => `town:${town.name}` === choice));

// Where a lane's goods come from, in the user's word: a warehouse (to a store), a supplier or a port.
const sourceKind = (lane) => (lane.kind === 'store' || lane.kind === 'transfer' ? 'warehouse' : view().ports.find((port) => port.name === lane.from)?.supplier ? 'supplier' : 'port');
// What limits the lanes orders are moved to: a warehouse or a port ships what it holds, a supplier what it can make.
function sourcesHave(lanes) {
    const kinds = [...new Set(lanes.map(sourceKind))];
    const one = lanes.length === 1;
    if (kinds.length > 1) return 'their suppliers can make and their ports hold';
    if (kinds[0] === 'supplier') return one ? 'its supplier can make' : 'their suppliers can make';
    return one ? `its ${kinds[0]} holds` : `their ${kinds[0]}s hold`;
}

// What each choice means, in a line under it.
function renderScenarioHints() {
    if (!view()?.lanes?.length) return;
    const settings = scenarioSettings();
    const lane = view().lanes.find((item) => item.name === settings.closure.lane);
    const mode = settings.closure.mode;
    $('#closureOpenRow').hidden = mode === 'detour';
    $('#closureDetourRow').hidden = mode !== 'detour';
    $('#closureVehiclesLabel').textContent = state.built.vehicles ? 'Its vehicles' : 'Its trucks';
    $('#trucksFoundLabel').textContent = state.built.vehicles ? 'vehicles found' : 'trucks found';
    if (lane) {
        const others = view().lanes.filter((item) => item.to === lane.to && item !== lane);
        // Who orders elsewhere, and from whom: a store from its other warehouses, a warehouse from its other suppliers or ports.
        const kinds = [...new Set((others.length ? others : [lane]).map(sourceKind))];
        const elsewhere = `its other ${kinds.length === 1 ? `${kinds[0]}s` : 'suppliers and ports'}`;
        $('#closureModeSelect option[value="otherPorts"]').textContent = `${lane.site ?? lane.to} orders from ${elsewhere}`;
        $('#closureHint').textContent = {
            wait: `${number(lane.leadTime * 24, 1)} h a trip today. ${lane.site ?? lane.to}'s orders over it queue until it reopens.`,
            detour: `${number(lane.leadTime * 24, 1)} h a trip today, over ${number(lane.kilometres)} km: the detour adds as many kilometres in proportion.`,
            otherPorts: others.length
                ? `${lane.site ?? lane.to} also orders over ${others.map((item) => `${item.from} (${number(item.rate)} ${goods()}/day)`).join(', ')}, which ship${others.length === 1 ? 's' : ''} only what ${sourcesHave(others)}.`
                : `${lane.site ?? lane.to} has no other lane: its orders wait for the road to reopen.`
        }[mode];
    }
    renderSupplierHint(settings.supplier);
    renderDownHint(settings.down);
    const kept = state.pins.filter((pin) => pin.hours).length;
    $('#plannedHint').textContent = `${state.holidays.length ? `${state.holidays.length} holiday${state.holidays.length === 1 ? '' : 's'} or peak${state.holidays.length === 1 ? '' : 's'} in the calendar: ${state.holidays.map((event) => `${event.name} (day ${event.day})`).join(', ')}` : 'No holiday or peak in the calendar'}; ${kept ? `${kept} site${kept === 1 ? ' keeps' : 's keep'} hours` : 'no site keeps hours'}.`;
    renderSiteHint();
    const failures = failuresToRank();
    const counted = ['supplier', 'warehouse', 'road'].map((kind) => [failures.filter((item) => item.kind === kind).length, kind]).filter(([count]) => count).map(([count, kind]) => `${count} ${kind}${count === 1 ? '' : 's'}`);
    $('#rankHint').textContent = failures.length ? `${failures.length} failure${failures.length === 1 ? '' : 's'} to run, one after another: ${counted.join(', ')}.` : 'Tick what may fail.';
    const lanes = fleetLanes(settings.fleet.lanes);
    const trucks = lanes.reduce((sum, item) => sum + item.fleet + (item.fleet2 ?? 0), 0);
    $('#fleetHint').textContent = `${lanes.length} lane${lanes.length === 1 ? '' : 's'} with ${number(trucks)} ${state.built.vehicles ? 'vehicles' : 'trucks'}.`;
    const low = lowWaterLanes(settings.lowWater.lanes);
    if (low.length) {
        const share = settings.lowWater.share / 100;
        const vehicles = low.reduce((sum, lane) => sum + lane.fleet + (lane.fleet2 ?? 0), 0);
        const others = low.flatMap((lane) => view().lanes.filter((item) => item.to === lane.to && !low.includes(item) && (item.rate > 0 || item.standby)));
        $('#lowWaterHint').textContent = `${low.length === 1 ? laneEnds(low[0]) : `${low.length} lanes`}: ${number(low.reduce((sum, lane) => sum + lane.rate, 0), 1)} ${goods()} a day on ${number(vehicles)} vehicle${vehicles === 1 ? '' : 's'}. `
            + { wait: 'Each carries what its vehicles can at that share; a fleet with room to spare carries it all.', moreVehicles: `They would need ${number(low.reduce((sum, lane) => sum + Math.ceil((lane.fleet + (lane.fleet2 ?? 0)) / Math.max(share, 0.01) - 1e-9), 0))} vehicles to carry what they do: whether as many are to be had is yours to judge.`, otherSources: others.length ? `${listed([...new Set(others.map((item) => item.from))])} ${others.length === 1 ? 'takes' : 'take'} the rest, shipping only what ${sourcesHave(others)}.` : 'Their sites have no other lane: their orders wait.' }[settings.lowWater.mode];
    }
    const towns = demandTowns(settings.demand.towns);
    $('#demandHint').textContent = `${towns.length} ${view().stores ? 'site' : 'town'}${towns.length === 1 ? '' : 's'} ordering ${number(towns.reduce((sum, town) => sum + town.demand, 0), 1)} ${goods()}/day.`;
}
// What the Supplier tab's choice comes to, in figures: what the supplier makes meanwhile, how long its orders take, and
// which warehouses order the goods from it alone.
function renderSupplierHint(settings) {
    const copies = supplierCopies(settings);
    if (!copies.length) { $('#supplierHint').textContent = ''; return; }
    const ordered = copies.reduce((sum, copy) => sum + copy.arrivals, 0);
    const names = chosenSuppliers(settings.supplier).map((supplier) => supplier.name);
    const who = names.length === 1 ? names[0] : `${names.length} suppliers`;
    const parts = [];
    if (settings.short > 0) parts.push(`${who} ${names.length === 1 ? 'makes' : 'make'} ${number(ordered * (1 - Math.min(100, settings.short) / 100), 1)} of the ${number(ordered, 1)} ${goods()} a day ordered from ${names.length === 1 ? 'it' : 'them'}`);
    if (settings.late > 0) {
        const leads = [...new Set(copies.map((copy) => copy.leadDays))].sort((a, b) => a - b);
        // 3, 3.5 or 0.06: as few decimals as say it.
        const plain = (days) => String(Number(days.toFixed(2)));
        parts.push(`${settings.short > 0 ? (names.length === 1 ? 'its' : 'their') : `${who}'s`} orders take ${leads.map((lead) => plain(lead + settings.late)).join(' or ')} days in place of ${leads.map(plain).join(' or ')}`);
    }
    // The warehouses that order these goods from no one else: they can only wait.
    const raw = state.built.lanes;
    const from = new Set(copies.map((copy) => copy.name));
    const alone = [...new Set(raw.filter((lane) => from.has(lane.from) && lane.rate > 0 && !raw.some((other) => other.to === lane.to && !from.has(other.from) && other.rate > 0)).map((lane) => lane.site ?? lane.to))];
    const others = settings.short > 0 ? (alone.length ? ` ${listed(alone)} ${alone.length === 1 ? 'orders' : 'order'} ${settings.goods === 'all' ? 'these goods' : 'them'} from ${names.length === 1 ? 'it' : 'them'} alone${settings.mode === 'otherSuppliers' ? ', so can only wait' : ''}.` : ' Every warehouse it supplies has another supplier of the same goods.') : '';
    $('#supplierHint').textContent = parts.length ? `${listed(parts)}.${others}` : 'Neither short nor late: give it a share it does not make, or days its orders take longer.';
}
// What a site going down comes to: what a warehouse no longer sends out and who has no other warehouse, or what a
// closed store no longer sells and how much of it is lost.
function renderDownHint(settings) {
    const site = chosenDownSite(settings.site);
    $('#downModeRow').hidden = !site || site.kind !== 'warehouse';
    if (!site) { $('#downHint').textContent = ''; return; }
    if (site.kind !== 'warehouse') {
        $('#downHint').textContent = `${site.name} sells ${number(site.demand, 1)} ${goods()} a day: closed, ${number((site.lostShare ?? 0) * 100)}% of that is lost and the rest waits for it to open. It keeps its stock, and receives nothing.`;
        return;
    }
    const down = new Set(site.nodes);
    const raw = state.built.lanes;
    const out = raw.filter((lane) => down.has(lane.from));
    const alone = [...new Set(out.filter((lane) => !raw.some((other) => other.to === lane.to && !down.has(other.from) && other.rate > 0)).map((lane) => lane.site ?? lane.to))];
    const areas = [...new Set(state.built.deliveries.filter((delivery) => down.has(delivery.from)).map((delivery) => delivery.site))];
    const restocked = new Set(out.map((lane) => lane.site ?? lane.to)).size;
    $('#downHint').textContent = `${site.name} restocks ${restocked} site${restocked === 1 ? '' : 's'} with ${number(out.reduce((sum, lane) => sum + lane.rate, 0), 1)} ${goods()} a day`
        + `${areas.length ? ` and delivers to ${listed(areas)}, whose orders wait` : ''}.`
        + `${alone.length && restocked ? ` ${alone.length === restocked ? (restocked === 1 ? 'It has' : 'None of them has') : `${listed(alone)} ${alone.length === 1 ? 'has' : 'have'}`} no other warehouse${settings.mode === 'otherWarehouses' ? ', so can only wait' : ''}.` : restocked ? ' Each has another warehouse.' : ''}`;
}
for (const selector of ['#downSiteSelect', '#downModeSelect']) $(selector).addEventListener('change', () => { renderScenarioHints(); renderMarks(); });
$('#supplierSelect').addEventListener('change', () => { renderSupplierGoods(); renderScenarioHints(); renderMarks(); });
for (const selector of ['#supplierGoodsSelect', '#supplierShortInput', '#supplierLateInput', '#supplierModeSelect']) $(selector).addEventListener('input', renderScenarioHints);
for (const selector of ['#closureLaneSelect', '#closureModeSelect', '#fleetLanesSelect', '#demandTownsSelect', '#lowWaterLanesSelect', '#lowWaterModeSelect']) $(selector).addEventListener('change', renderScenarioHints);
$('#lowWaterShareInput').addEventListener('input', renderScenarioHints);
for (const selector of ['#closureLaneSelect', '#closureModeSelect']) $(selector).addEventListener('change', () => { state.closureChosen = true; renderMarks(); });

// ---- the scenarios: running one ------------------------------------------------------------------------------------

// The chokepoint disruption's data, or null when the window has asked the user something first.
function chokepointRun(settings, start, runTime, status) {
    if (!(settings.cut > 0 && settings.cut <= 100)) throw new Error('Cut the transits by more than 0% and at most 100%.');
    if (!(settings.delayed >= 0 && settings.delayed <= 100)) throw new Error('The share of the cargo that arrives later is from 0% to 100%.');
    if (settings.delayed > 0 && !(settings.catchUpDays > 0)) throw new Error('The delayed cargo must arrive over at least a day.');
    // The ports the cargo is diverted to: the first, and a second when it takes a share (only beside a first).
    const targets = settings.diverted > 0 ? [{ to: settings.divertTo, diverted: settings.diverted, berths: settings.divertBerths }, ...(settings.diverted2 > 0 ? [{ to: settings.divertTo2, diverted: settings.diverted2, berths: settings.divertBerths2 }] : [])] : [];
    const divertedAll = targets.reduce((sum, target) => sum + target.diverted, 0);
    if (!(settings.diverted >= 0 && settings.diverted2 >= 0 && settings.delayed + divertedAll <= 100)) throw new Error('The cargo that arrives later and the cargo diverted add up to at most 100% of what is kept out.');
    if (targets.some((target) => !target.to)) throw new Error('Choose a port outside the chokepoint to divert the cargo to.');
    if (targets.length === 2 && targets[0].to === targets[1].to) throw new Error('Divert to two different ports, or to one.');
    const affected = view().ports.map((port) => ({ port, share: sharesOf(port)[settings.chokepoint] ?? 0 })).filter((item) => item.share > 0);
    if (!affected.length) throw new Error(`None of the ports depends on ${chokepointById.get(settings.chokepoint).name}. Set a port's share through it to run the disruption.`);
    // A period already far below a port's usual traffic may be the disruption itself: cutting it again counts it twice.
    const already = affected.filter((item) => item.port.usual > 0 && item.port.arrivals < 0.5 * item.port.usual);
    const confirmation = JSON.stringify({ ...settings, ports: already.map((item) => item.port.name), from: $('#historyFromInput').value });
    if (already.length && state.confirmedDisruption !== confirmation) {
        const transits = state.transits.get(settings.chokepoint);
        const busy = transits && !transits.error ? ` PortWatch counts ${number(transits.recent.containerShips, 1)} container ships a day through ${escape(chokepointById.get(settings.chokepoint).name)} lately, against ${number(transits.usual.containerShips, 1)} in ${transits.usual.year}.` : '';
        status.innerHTML = `<div class="notice warning">The period modelled is already far below the usual traffic at ${already.map((item) => `${escape(item.port.name)} (${number(item.port.arrivals)} TEU a day against about ${number(item.port.usual)} before its history ${item.port.shift?.change < 0 ? 'fell' : 'changed'})`).join(', ')}.${busy} Cutting it again would count the disruption twice; choose a period before the break under History from, or <button class="link" type="button" id="runAnyway">run it anyway</button>.</div>`;
        $('#runAnyway').addEventListener('click', () => {
            state.confirmedDisruption = confirmation;
            $('#runScenarioButton').click();
        });
        return null;
    }
    // Each of a port's copies in the model (one for each category it hands inland) loses the same share of its arrivals.
    const supplied = { entities: [], samples: {} };
    const volumes = {};
    for (const { port, share } of affected) {
        volumes[port.name] = { keptOut: 0, caughtUp: 0 };
        for (const copy of port.members) {
            const plan = disruptionPlan({
                base: copy.schedule ?? copy.arrivals, dependence: share, cut: settings.cut / 100,
                start, duration: settings.days * day, forkAt: start, runTime,
                delayedShare: settings.delayed / 100, catchUp: settings.catchUpDays * day
            });
            supplied.entities.push(copy.name);
            supplied.samples[copy.name] = plan.path;
            // TEU: the paths are TEU a day over seconds.
            volumes[port.name].keptOut += plan.keptOut / day;
            volumes[port.name].caughtUp += plan.caughtUp / day;
        }
    }
    const name = chokepointById.get(settings.chokepoint).name;
    const reaching = `${name}: transits cut by ${settings.cut}% from day ${settings.startDay} for ${settings.days} days, reaching ${affected.map((item) => `${item.port.name} (${Math.round(item.share * 100)}% of its ships)`).join(', ')}`;
    const later = settings.delayed > 0 ? `; ${settings.delayed}% of the cargo kept out arrives over the ${settings.catchUpDays} days after` : '';
    const extra = { chokepoint: name, affected: affected.map((item) => ({ port: item.port.name, share: item.share, ...volumes[item.port.name] })), demandDuring: settings.demandDuring };
    // Every town's orders while the cut lasts: as before unless the user says people buy less (or more).
    const towns = (view().towns ?? []).flatMap((town) => town.members);
    const baseDemand = settings.demandDuring
        ? demandPlan({ towns, change: settings.demandDuring / 100, start, duration: settings.days * day, forkAt: start, runTime }).supplied.baseDemand
        : { entities: towns.map((town) => town.name), samples: Object.fromEntries(towns.map((town) => [town.name, heldPath({ outside: town.demand, inside: town.demand, start, duration: settings.days * day, forkAt: start, runTime })])) };
    const demandNote = settings.demandDuring ? `; ${view().stores ? 'every store\'s, dark store\'s and customer area\'s' : 'every town\'s'} orders ${settings.demandDuring < 0 ? 'fall' : 'rise'} ${Math.abs(settings.demandDuring)}% while it lasts` : '';
    const reached = affected.map((item) => ({ port: item.port.name, share: item.share }));
    if (!targets.length) {
        // The cargo kept out is lost (or arrives later): the warehouses stop ordering what will not come while the cut lasts.
        const orders = keptOutPlan({ lanes: state.built.lanes, affected: affectedAcross(view(), reached), cut: settings.cut / 100, start, duration: settings.days * day, forkAt: start, runTime });
        return { id: 'chokepointDisruption', supplied: { byParameter: { vesselArrivals: supplied, orderShare: orders.supplied.orderShare, baseDemand } }, lanes: [], describe: `${reaching}${later || '; the cargo kept out is lost'}${demandNote}.`, extra };
    }
    // Part of it lands at ports outside the chokepoint and is trucked inland from there.
    const diversion = diversionAcross(state.built, view(), {
        affected: reached,
        // The berths the user gives are in TEU a day, as a port counts them; the model may count pallets.
        targets: targets.map((target) => ({ to: target.to, diverted: target.diverted / 100, berths: target.berths ? target.berths * (state.built.perTeu ?? 1) : target.berths })),
        cut: settings.cut / 100, trucksFound: settings.trucksFound / 100,
        start, duration: settings.days * day, forkAt: start, runTime, ...state.built.trucking
    });
    const byParameter = { ...diversion.supplied, vesselArrivals: { entities: [...supplied.entities, ...diversion.supplied.vesselArrivals.entities], samples: { ...supplied.samples, ...diversion.supplied.vesselArrivals.samples } }, baseDemand };
    const port = (item) => `${item.to} (${number(item.teu)} ${goods()}), whose berths take ${number(item.berths)} ${goods()}/day`;
    const [first, second] = diversion.targets;
    const where = `${Math.round(first.diverted * 100)}% of it is diverted to ${port(first)}${second ? `, and ${Math.round(second.diverted * 100)}% to ${port(second)};` : ', and'}`;
    const unreachable = diversion.unreachable;
    const over = [...new Set(diversion.lanes.map(view().siteOf))];
    return {
        id: 'chokepointDiversion', supplied: { byParameter }, lanes: over,
        describe: `${reaching}${later}; ${where} ${state.built.vehicles ? 'carried' : 'trucked'} inland over ${over.length} lane${over.length === 1 ? '' : 's'} with ${number(diversion.trucks)} ${state.built.vehicles ? 'vehicles' : 'trucks'}${settings.trucksFound < 100 ? ` (${settings.trucksFound}% of those needed)` : ''}${unreachable.length ? `; ${unreachable.join(', ')} ${unreachable.length === 1 ? 'has' : 'have'} no lane from ${diversion.targets.length > 1 ? 'one of them' : 'it'}, so ${unreachable.length === 1 ? 'its' : 'their'} share stays kept out` : ''}${demandNote}.`,
        extra: { ...extra, diversion: { to: diversion.targets.map((item) => item.to), teu: diversion.divertedTeu } }
    };
}

function scenarioRun(id, start, runTime, status) {
    const common = { start, duration: Number($('#durationInput').value) * day, forkAt: start, runTime };
    const days = `from day ${$('#startInput').value} for ${$('#durationInput').value} days`;
    const settings = scenarioSettings();
    if (id === 'chokepointDisruption') return chokepointRun(disruptionSettings(), start, runTime, status);
    // As planned: nothing is changed, and the result is what the plan does, not what a disruption adds to it.
    if (id === 'asPlanned') {
        return {
            ...quietRun(common), resultId: 'asPlanned', absolute: true,
            describe: `The network as planned, counted from day ${$('#startInput').value}: ${state.holidays.length ? state.holidays.map((event) => describeHoliday(event, null, null, state.categories)).join('; ') : 'no holiday or peak'}; no disruption.`
        };
    }
    if (id === 'roadClosure') {
        const { mode } = settings.closure;
        const open = settings.closure.open / 100;
        const plan = closureAcross(state.built, view(), { closed: settings.closure.lane, mode, open, detourHours: settings.closure.detourHours, ...common });
        const lane = view().lanes.find((item) => item.name === settings.closure.lane);
        const what = mode === 'detour'
            ? `on a detour ${days}: ${number(plan.detour.hours, 1)} h and ${number(plan.detour.kilometres)} km more each way`
            : `${open > 0 ? `restricted to ${settings.closure.open}% of its loads` : 'closed'} ${days}: ${number(plan.teuPerDay, 1)} ${goods()} a day it no longer carries${plan.reroutedTo.length ? `, ordered from ${listed(view().lanes.filter((item) => plan.reroutedTo.includes(item.name)).map((item) => item.from))} instead` : ', its orders waiting for the road to reopen'}`;
        return {
            supplied: { byParameter: plan.supplied }, lanes: [...new Set(plan.supplied.orderShare.entities.map(view().siteOf))], describe: `${laneEnds(lane)} ${what}.`,
            // For the map's X on the closed road.
            extra: { closure: { lane: lane.name, mode, open: settings.closure.open, startDay: Number($('#startInput').value), days: Number($('#durationInput').value) } }
        };
    }
    if (id === 'lowWater') {
        const low = lowWaterLanes(settings.lowWater.lanes);
        if (!low.length) throw new Error('Choose a lane by water or by rail in low water.');
        const share = settings.lowWater.share / 100;
        // Each lane's copies, one for each category it carries.
        const plan = lowWaterPlan({ lanes: state.built.lanes, chosen: low.flatMap((lane) => lane.members).map((lane) => lane.name), share, mode: settings.lowWater.mode, ...common });
        const which = settings.lowWater.lanes === 'water' ? 'every lane by water' : laneEnds(low[0]);
        const elsewhere = [...new Set(plan.reroutedTo.map((lane) => view().lanes.find((item) => item.name === view().siteOf(lane))?.from).filter(Boolean))];
        const meanwhile = { wait: 'orders waiting for room', moreVehicles: 'each hiring enough vehicles to carry what it did', otherSources: elsewhere.length ? `the rest ordered from ${listed(elsewhere)}` : 'its orders waiting: no other lane leads to its site' }[settings.lowWater.mode];
        return {
            supplied: { byParameter: plan.supplied }, lanes: [...new Set([...low.map((lane) => lane.name), ...plan.supplied.orderShare.entities.map(view().siteOf)])],
            describe: `${low.every((lane) => lane.mode === 'rail') ? 'Trains loaded short' : 'Low water'} on ${which} ${days}: ${low.every((lane) => lane.mode === 'rail') ? 'trains' : 'vehicles'} load ${settings.lowWater.share}% of what they can carry, ${meanwhile}.`
        };
    }
    if (id === 'fleetChange') {
        const lanes = fleetLanes(settings.fleet.lanes);
        const type = settings.fleet.lanes?.startsWith('type:') ? (state.built.vehicles ?? []).find((item) => `type:${item.id}` === settings.fleet.lanes) : null;
        // A link's lanes, one for each category it carries: all of them, or with a vehicle type those that run on it.
        const plan = fleetPlan({ lanes: lanes.flatMap((lane) => lane.members).filter((lane) => !type || lane.vehicles?.some((item) => item.type === type.id)), change: settings.fleet.change / 100, ...common });
        const which = settings.fleet.lanes === 'operator' ? `on the lanes ${state.built.operator.name} carries` : settings.fleet.lanes === 'all' ? 'on every lane' : type ? `on every lane with ${type.name.toLowerCase()}s` : `on ${laneEnds(lanes[0])}`;
        return {
            supplied: { byParameter: plan.supplied }, lanes: lanes.map((lane) => lane.name),
            describe: `${state.built.vehicles ? 'Vehicles' : 'Trucks'} ${which} changed by ${settings.fleet.change > 0 ? '+' : ''}${settings.fleet.change}% ${days}: ${number(plan.trucks.before)} to ${number(plan.trucks.after)}.`
        };
    }
    if (id === 'siteDown') {
        const site = chosenDownSite(settings.down.site);
        if (!site) throw new Error('Choose a site that is down.');
        const warehouse = site.kind === 'warehouse';
        const plan = siteDownPlan({ lanes: state.built.lanes, deliveries: state.built.deliveries, nodes: site.nodes, mode: warehouse ? settings.down.mode : 'wait', ...common });
        const elsewhere = [...new Set(plan.reroutedTo.map((lane) => view().lanes.find((item) => item.name === view().siteOf(lane))?.site).filter(Boolean))];
        const waiting = [...new Set(plan.waiting.map(siteNamed))];
        const meanwhile = !warehouse ? ''
            : settings.down.mode === 'otherWarehouses' && elsewhere.length ? `; ${listed(elsewhere)} ${elsewhere.length === 1 ? 'orders' : 'order'} from ${elsewhere.length === 1 ? 'its' : 'their'} other warehouse${waiting.length ? `, and ${listed(waiting)} ${waiting.length === 1 ? 'has' : 'have'} none and ${waiting.length === 1 ? 'waits' : 'wait'}` : ''}`
                : settings.down.mode === 'otherWarehouses' ? '; none of the sites it restocks has another warehouse, so they wait' : '; the sites it restocks wait for it';
        return {
            supplied: { byParameter: plan.supplied }, lanes: [...new Set(plan.lanes.map(view().siteOf))],
            describe: `${site.name} ${warehouse ? 'down' : 'closed'} ${days}: nothing goes into it or out of it${warehouse ? ` (${number(plan.perDay, 1)} ${goods()} a day it no longer sends out)` : ', and it sells nothing'}${meanwhile}.`,
            // For the ring round the site on the map, and the note beside a closed store.
            extra: { siteDown: { site: site.name, kind: site.kind, startDay: Number($('#startInput').value), days: Number($('#durationInput').value) } }
        };
    }
    if (id === 'supplierTrouble') {
        const chosen = settings.supplier;
        const copies = supplierCopies(chosen);
        if (!copies.length) throw new Error('Choose a supplier that is short or late.');
        if (!(chosen.short >= 0 && chosen.short <= 100)) throw new Error('A supplier makes from 0% to 100% less than is ordered from it.');
        if (!(chosen.late >= 0 && chosen.late <= mostLateDays)) throw new Error(`A supplier's orders take from 0 to ${mostLateDays} days longer.`);
        const plan = supplierPlan({ lanes: state.built.lanes, suppliers: state.built.ports.filter((port) => port.supplier), chosen: copies.map((copy) => copy.name), short: chosen.short / 100, lateDays: chosen.late, mode: chosen.mode, ...common });
        const names = chosenSuppliers(chosen.supplier).map((supplier) => supplier.name);
        const category = chosen.goods === 'all' ? null : view().categories?.find((item) => item.id === chosen.goods);
        const what = [
            ...(chosen.short > 0 ? [`${names.length === 1 ? 'makes' : 'make'} ${chosen.short}% less${category ? ` ${category.name}` : ''} than is ordered (${number(plan.shortPerDay, 1)} ${goods()} a day)`] : []),
            ...(chosen.late > 0 ? [`${names.length === 1 ? 'takes' : 'take'} ${String(chosen.late)} days longer over ${category ? `${category.name} ` : ''}orders`] : [])
        ].join(' and ');
        const elsewhere = [...new Set(plan.reroutedTo.map((lane) => view().siteOf(lane)))].map((link) => view().lanes.find((lane) => lane.name === link)?.from).filter(Boolean);
        const waiting = [...new Set(plan.waiting.map(view().siteOf))];
        const meanwhile = chosen.short > 0 && chosen.mode === 'otherSuppliers'
            ? (elsewhere.length ? `; its warehouses order what it cannot make from ${listed([...new Set(elsewhere)])}${waiting.length ? `, but ${listed(waiting)} ${waiting.length === 1 ? 'has' : 'have'} no other supplier of it and ${waiting.length === 1 ? 'waits' : 'wait'}` : ''}` : '; none of its warehouses has another supplier of the same goods, so they wait')
            : '; its warehouses wait for it';
        return {
            supplied: { byParameter: plan.supplied }, lanes: [...new Set(plan.lanes.map(view().siteOf))], describe: `${listed(names)} ${what} ${days}${meanwhile}.`,
            // For the ring round the supplier on the map, and its row in the details.
            extra: { supplierTrouble: { suppliers: names, short: chosen.short, late: chosen.late, startDay: Number($('#startInput').value), days: Number($('#durationInput').value) } }
        };
    }
    const towns = demandTowns(settings.demand.towns);
    const plan = demandPlan({ towns: towns.flatMap((town) => town.members), change: settings.demand.change / 100, ...common });
    const servedBy = new Set(view().served.filter((item) => towns.some((town) => town.name === item.town)).map((item) => item.zone));
    return {
        // The lanes into the warehouses that serve them, and those to the stores themselves.
        supplied: { byParameter: plan.supplied }, lanes: view().lanes.filter((lane) => servedBy.has(lane.to) || towns.some((town) => town.name === lane.site)).map((lane) => lane.name),
        describe: `Demand ${settings.demand.change > 0 ? 'up' : 'down'} ${Math.abs(settings.demand.change)}% in ${settings.demand.towns === 'all' ? (view().stores ? 'every store, dark store and customer area' : 'every town') : towns[0].name} ${days}: ${number(Math.abs(plan.extraTeu))} ${goods()} ${settings.demand.change > 0 ? 'more' : 'fewer'} ordered.`
    };
}

$('#runScenarioButton').addEventListener('click', async () => {
    if (state.busy || !state.built) return;
    const id = state.scenarioTab;
    const runTime = state.built.days * day;
    const startDay = Number($('#startInput').value);
    const start = startDay * day;
    const status = $('#scenarioStatus');
    try {
        if (!(startDay >= 0 && start < runTime)) throw new Error(`Start the scenario from day 0 to day ${state.built.days - 1}.`);
        if (!(Number($('#durationInput').value) > 0)) throw new Error('The scenario must last at least a day.');
        // Cargo diverted to a port needs lanes from it to the warehouses that lose it: build them first, on standby. And a
        // session restored from a saved project has its tables but not yet a model in the host: build it again first.
        const diverting = id === 'chokepointDisruption' && Number($('#divertedInput').value) > 0;
        const divertTo = diverting ? [$('#divertToSelect').value, ...(Number($('#divertedInput2').value) > 0 ? [$('#divertToSelect2').value] : [])].filter(Boolean) : [];
        const needsStandby = divertTo.filter((port) => !state.built.standbyPorts?.includes(port));
        if (needsStandby.length || !state.imported) {
            for (const port of needsStandby) state.standby.add(port);
            status.innerHTML = notice('', needsStandby.length ? `Adding standby lanes from ${listed(needsStandby)} to the model…` : 'Building the model from the session kept with this project…');
            // A build already under way (Keep the canvas in step, after the last change) would make this one wait its
            // turn and return at once, before the standby lanes exist: let it finish, then build, and once more if a
            // change queued another build in between.
            for (let attempt = 0; attempt < 3; attempt += 1) {
                while (state.busy) await new Promise((resolve) => setTimeout(resolve, 100));
                clearTimeout(state.rebuildTimer);
                await build();
                if (state.imported && !needsStandby.some((port) => !state.built?.standbyPorts?.includes(port))) break;
            }
            if (!state.imported || needsStandby.some((port) => !state.built?.standbyPorts?.includes(port))) throw new Error('The model could not be built; see Model above.');
        }
        if (id === 'newSite') {
            setBusy(true);
            $('#runScenarioButton').disabled = true;
            await compareCandidates(start, runTime, status);
            return;
        }
        if (id === 'weakestLink') {
            setBusy(true);
            $('#runScenarioButton').disabled = true;
            await rankFailures(start, runTime, status);
            return;
        }
        const run = scenarioRun(id, start, runTime, status);
        if (!run) return;
        const scenarioId = run.id ?? id;
        setBusy(true);
        $('#runScenarioButton').disabled = true;
        status.innerHTML = notice('', 'Running the baseline and the scenario…');
        const answer = await call(api.runScenario(scenarioId, { supplied: run.supplied, forkAt: start, runTime, signals: summarySignals }));
        state.scenario = summariseRun(answer, run.resultId ?? scenarioId, run, start, Number($('#durationInput').value) * day);
        state.mapShows = 'scenario';
        // The host holds a value outside a parameter's range to it: say so, since the run is then not what was asked for.
        const clamped = (answer.interventions ?? []).filter((change) => change.clamped);
        state.scenario.clamped = clamped.map((change) => `${change.name}: ${change.clamped.count} of ${change.clamped.of} values held to ${number(change.clamped.minimum, 2)} to ${number(change.clamped.maximum, 2)}`);
        keepRun(state.scenario);
        // Keep the session (with this result) with the project before showing it, so closing the window as soon as
        // the result appears loses nothing.
        await call(api.openInCanvas(scenarioId, { focus: false, silent: true, session: sessionState() }));
        status.innerHTML = '';
        renderScenarioResult();
        // The result, not the form above it, is what there is to read now: its sentence at the top of the panel.
        $('#scenarioResult').scrollIntoView({ block: 'start', behavior: 'smooth' });
        $('#showScenarioButton').disabled = false;
    } catch (error) {
        status.innerHTML = notice('error', error.message);
    } finally {
        setBusy(false);
        $('#runScenarioButton').disabled = false;
    }
});

document.querySelectorAll('#flowView [data-flows]').forEach((button) => button.addEventListener('click', () => {
    state.mapShows = button.dataset.flows;
    renderFlows();
}));

$('#showScenarioButton').addEventListener('click', async () => {
    try { await call(api.openInCanvas(state.scenario?.id ?? 'chokepointDisruption', { focus: true, silent: true, session: sessionState() })); } catch (error) { $('#scenarioStatus').innerHTML = notice('error', error.message); }
});

api?.onProgress?.((progress) => {
    heardReading(progress);
    heardDownload(progress);
    if (progress?.stage === 'import' || progress?.stage === 'download') return;
    if (state.busy && progress?.message && !$('#stepScenario').hidden && $('#scenarioStatus').textContent) $('#scenarioStatus').innerHTML = notice('', progress.message);
});

// ---- the scenarios: what a run showed --------------------------------------------------------------------------------

const summarySignals = ['arrived', 'queue', 'waitDays', 'handled', 'stock', 'spaceUsed', 'backlog', 'delivered', 'ordered', 'lost', 'arriving', 'utilisation', 'transportCost', 'fleetCost', 'holdingCost', 'backlogCost', 'toMake', 'made', 'spoiled'];

// What the run showed, from the day the scenario starts to the end of the run, kept small enough to save with the
// session: the share of demand met, the sales lost (in goods and in money) and the costs, how long an order waited, per
// store how long it ran out and what it lost, per port the longest anchorage wait and time in the yard,
// per lane what it carried and how busy its trucks were, per warehouse the lowest stock and per town the highest
// backlog, each against the baseline; and for the map, what every lane carried while the scenario lasted.
function summariseRun(answer, id, run, start, duration) {
    // By site and by link: a network with categories runs as a copy of itself for each, added up here.
    const raw = answer.branches.map((branch) => branch.series);
    const shown = view();
    const [baseline, scenario] = raw.map((series) => mergeSeries(series, shown));
    const built = state.built;
    const from = (series) => series?.filter((point) => point[0] >= start - 1) ?? [];
    const at = (series, time) => (series?.length ? series.reduce((best, point) => (Math.abs(point[0] - time) < Math.abs(best[0] - time) ? point : best))[1] : 0);
    // How much a running total grew from the start of the scenario to the end of the run.
    const grew = (series) => (series?.length ? series.at(-1)[1] - at(series, start) : 0);
    const extreme = (series, pick) => {
        const points = from(series);
        return points.length ? points.reduce((best, point) => (pick(point[1], best[1]) ? point : best)) : [0, 0];
    };
    const mean = (series) => {
        const points = from(series);
        return points.length ? points.reduce((sum, point) => sum + point[1], 0) / points.length : 0;
    };
    // A level held over time (a backlog in TEU), summed from the start of the scenario: TEU-days.
    const area = (series) => {
        const points = from(series);
        let sum = 0;
        for (let index = 1; index < points.length; index += 1) sum += (points[index][0] - points[index - 1][0]) * (points[index][1] + points[index - 1][1]) / 2;
        return sum / day;
    };
    // The mean while the scenario lasts, not to the end of the run, where a two-week closure would be averaged away.
    const end = Math.min(start + duration, built.days * day);
    const during = (series) => {
        const points = series?.filter((point) => point[0] >= start && point[0] <= end) ?? [];
        return points.length ? points.reduce((sum, point) => sum + point[1], 0) / points.length : 0;
    };
    const both = (pick) => ({ baseline: pick(baseline), scenario: pick(scenario) });
    // A run of the network as planned has no baseline to be judged against: what it loses and wastes is all its own, so
    // those figures are set against nothing.
    const ref = (value) => (run.absolute ? 0 : value);
    const own = (pair) => ({ baseline: ref(pair.baseline), scenario: pair.scenario });
    const total = (series, names, symbol) => names.reduce((sum, name) => sum + grew(series[name]?.[symbol]), 0);
    const townNames = [...new Set(view().served.map((item) => item.town))];
    const laneNames = view().lanes.map((lane) => lane.name);
    // Warehouses are where supply lanes end; a store's stock room is where its own lane ends.
    const warehouseNames = [...new Set(view().lanes.filter((lane) => lane.kind !== 'store').map((lane) => lane.to))];
    const stores = view().stores ?? [];
    const days = (built.days * day - start) / day;
    const pricedYards = view().ports.filter((port) => !port.supplier && port.yardCost > 0);
    const sampleSpark = (series, startTime, count = 12) => {
        if (!series || !series.length) return [];
        const pts = series.filter((p) => p[0] >= startTime - 1);
        if (!pts.length) return [];
        if (pts.length <= count) return pts.map((p) => p[1]);
        const step = (pts.length - 1) / (count - 1);
        return Array.from({ length: count }, (_, i) => pts[Math.round(i * step)][1]);
    };
    // Each store's lowest stock, and how long it sold nothing for want of stock (under a tenth of a day's sales): of any
    // category when it sells several, each with its own days out and sales lost.
    const outDays = (series, stock, demand) => {
        const points = from(series[stock]?.stock);
        const step = points.length > 1 ? (points.at(-1)[0] - points[0][0]) / (points.length - 1) / day : 0;
        return points.filter((point) => point[1] < 0.1 * demand * 0.1).length * step;
    };
    const storeResults = stores.map((item) => {
        const low = extreme(scenario[item.stock]?.stock, (value, best) => value < best);
        const lost = own(both((series) => grew(series[item.name]?.lost)));
        // Priced copy by copy: a category may have a value of a pallet of its own.
        const priced = (pair, value = item.saleValue) => ({ baseline: pair.baseline * (value ?? 0), scenario: pair.scenario * (value ?? 0) });
        const lostOf = (member) => ({ baseline: ref(grew(raw[0][member.name]?.lost)), scenario: grew(raw[1][member.name]?.lost) });
        const valueLost = item.members.map((member) => priced(lostOf(member), member.saleValue)).reduce((all, each) => ({ baseline: all.baseline + each.baseline, scenario: all.scenario + each.scenario }), { baseline: 0, scenario: 0 });
        const categories = shown.categories && item.members.length > 1 ? item.members.map((member) => {
            const itsLost = lostOf(member);
            return { name: member.categoryName, emptyDays: { baseline: ref(outDays(raw[0], member.stock, member.demand)), scenario: outDays(raw[1], member.stock, member.demand) },
                shortDays: { baseline: ref(shortDays(raw[0][member.name]?.lost, member.demand, start)), scenario: shortDays(raw[1][member.name]?.lost, member.demand, start) }, lost: itsLost, lostValue: priced(itsLost, member.saleValue) };
        }) : null;
        const worst = (side) => Math.max(...categories.map((each) => each.emptyDays[side]));
        return {
            name: item.name, baseline: extreme(baseline[item.stock]?.stock, (value, best) => value < best)[1], low: low[1], day: low[0] / day,
            lost, lostValue: valueLost,
            emptyDays: categories ? { baseline: worst('baseline'), scenario: worst('scenario') } : { baseline: ref(outDays(baseline, item.stock, item.demand)), scenario: outDays(scenario, item.stock, item.demand) },
            // Short of any category it sells: it lost sales for want of stock, empty or not.
            shortDays: categories ? { baseline: Math.max(...categories.map((each) => each.shortDays.baseline)), scenario: Math.max(...categories.map((each) => each.shortDays.scenario)) }
                : { baseline: ref(shortDays(baseline[item.name]?.lost, item.demand, start)), scenario: shortDays(scenario[item.name]?.lost, item.demand, start) },
            ...(categories ? { categories } : {}),
            scenPts: sampleSpark(scenario[item.stock]?.stock, start), basePts: sampleSpark(baseline[item.stock]?.stock, start)
        };
    });
    // Goods wasted past their shelf life, at every warehouse and store, when any category keeps only so long: in all, and
    // by category (each category's own copies of the sites that hold it).
    const perishable = (built.categories ?? []).some((category) => category.shelfDays > 0);
    const holders = (category) => [...new Set(built.lanes.filter((lane) => lane.category === category).map((lane) => lane.to))];
    const wastedOf = (category) => ({ baseline: ref(holders(category).reduce((sum, node) => sum + grew(raw[0][node]?.spoiled), 0)), scenario: holders(category).reduce((sum, node) => sum + grew(raw[1][node]?.spoiled), 0) });
    const wasted = perishable ? (built.categories ?? []).map((category) => wastedOf(category.id)).reduce((all, each) => ({ baseline: all.baseline + each.baseline, scenario: all.scenario + each.scenario }), { baseline: 0, scenario: 0 }) : null;
    // And each category over every store: how many ran out of it, the longest, and the sales of it lost.
    const byCategory = shown.categories && storeResults.some((item) => item.categories) ? shown.categories.map((category) => {
        const rows = storeResults.flatMap((item) => (item.categories ?? []).filter((each) => each.name === category.name));
        const out = rows.map((each) => each.emptyDays.scenario - each.emptyDays.baseline).filter((span) => span > outNoise);
        const sum = (key) => ({ baseline: rows.reduce((all, each) => all + each[key].baseline, 0), scenario: rows.reduce((all, each) => all + each[key].scenario, 0) });
        return { name: category.name, storesOut: out.length, longest: Math.max(0, ...out), lost: sum('lost'), lostValue: sum('lostValue'), ...(category.shelfDays > 0 ? { wasted: wastedOf(category.id) } : {}) };
    }) : null;
    return {
        id, describe: run.describe, start: start / day, days, until: end / day, ...run.extra, ...(run.absolute ? { absolute: true } : {}),
        // A scenario's run that is its baseline's to the last digit is said to be, not read as good news.
        ...(!run.absolute && sameSeries(raw[0], raw[1]) ? { unchanged: true } : {}),
        // Whether a sale lost was priced at a value of a pallet nobody gave.
        ...((built.stores ?? []).some((store) => store.saleValueBasis === 'assumed') ? { assumedValue: true } : {}),
        // Per lane, TEU a day while the scenario lasts: [baseline, scenario].
        flows: Object.fromEntries(laneNames.map((name) => [name, [during(baseline[name]?.arriving), during(scenario[name]?.arriving)]])),
        totals: {
            // Fill rate: of what was ordered since the scenario began, the share delivered.
            fill: both((series) => total(series, townNames, 'delivered') / Math.max(1e-9, total(series, townNames, 'ordered'))),
            // How long an order waited, on average: the TEU-days spent in backlog over what was ordered (Little's law).
            // A closure every order outlasts still delivers them all, so the fill rate alone hides it; this does not.
            wait: both((series) => townNames.reduce((sum, name) => sum + area(series[name]?.backlog), 0) / Math.max(1e-9, total(series, townNames, 'ordered'))),
            transport: both((series) => total(series, laneNames, 'transportCost')),
            fleet: both((series) => total(series, laneNames, 'fleetCost')),
            holding: both((series) => total(series, [...warehouseNames, ...stores.map((item) => item.stock)], 'holdingCost')),
            // The boxes in a port's yard, charged its yard cost for every day they are there, where a port has one.
            ...(pricedYards.length ? { yard: both((series) => pricedYards.reduce((sum, port) => sum + area(series[port.name]?.stock) * port.yardCost, 0)) } : {}),
            backlog: both((series) => total(series, townNames, 'backlogCost')),
            // Sales the stores could not make and that were lost, not waited for: in goods, and priced at each store's
            // value of a pallet sold.
            ...(wasted ? { wasted } : {}),
            ...(stores.length ? {
                lost: own(both((series) => total(series, stores.map((item) => item.name), 'lost'))),
                lostValue: { baseline: storeResults.reduce((sum, item) => sum + item.lostValue.baseline, 0), scenario: storeResults.reduce((sum, item) => sum + item.lostValue.scenario, 0) }
            } : {})
        },
        // The suppliers in trouble: the most orders that waited to be made at once, and what they made.
        ...(run.extra?.supplierTrouble ? { suppliers: run.extra.supplierTrouble.suppliers.map((name) => ({
            name, waiting: { baseline: extreme(baseline[name]?.toMake, (value, best) => value > best)[1], scenario: extreme(scenario[name]?.toMake, (value, best) => value > best)[1] },
            made: both((series) => grew(series[name]?.made))
        })) } : {}),
        ports: view().ports.filter((port) => !port.supplier).map((port) => {
            const yard = { baseline: yardLine(baseline[port.name], start - day), scenario: yardLine(scenario[port.name], start - day) };
            const peak = yard.scenario?.length ? yard.scenario.reduce((best, point) => (point[1] > best[1] ? point : best)) : null;
            return {
                name: port.name, lost: grew(baseline[port.name]?.arrived) - grew(scenario[port.name]?.arrived),
                wait: { baseline: extreme(baseline[port.name]?.waitDays, (value, best) => value > best)[1], scenario: extreme(scenario[port.name]?.waitDays, (value, best) => value > best)[1] },
                // How long a box waited in its yard, day by day: the longest since the scenario began, in each branch,
                // the normal (the baseline's first day) and the day of the longest.
                ...(peak ? { yard: {
                    baseline: Math.max(...yard.baseline.map((point) => point[1])), scenario: peak[1], normal: yard.baseline[0][1], day: peak[0] / day,
                    scenPts: sampleSpark(yard.scenario, start), basePts: sampleSpark(yard.baseline, start)
                } } : {})
            };
        }),
        // The lanes the scenario changed (or whose warehouses it reaches), else the busiest.
        lanes: (run.lanes.length ? run.lanes : [...laneNames].sort((a, b) => mean(scenario[b]?.utilisation) - mean(scenario[a]?.utilisation)).slice(0, 6)).map((name) => ({
            name, carried: { baseline: mean(baseline[name]?.arriving), scenario: mean(scenario[name]?.arriving) },
            busiest: { baseline: extreme(baseline[name]?.utilisation, (value, best) => value > best)[1], scenario: extreme(scenario[name]?.utilisation, (value, best) => value > best)[1] }
        })),
        warehouses: warehouseNames.map((name) => {
            const low = extreme(scenario[name]?.stock, (value, best) => value < best);
            return {
                name, baseline: extreme(baseline[name]?.stock, (value, best) => value < best)[1], low: low[1], day: low[0] / day,
                // Its fullest, as a share of its storage capacity (a model built before capacities has none).
                space: scenario[name]?.spaceUsed ? { baseline: extreme(baseline[name]?.spaceUsed, (value, best) => value > best)[1], scenario: extreme(scenario[name]?.spaceUsed, (value, best) => value > best)[1] } : null,
                scenPts: sampleSpark(scenario[name]?.stock, start), basePts: sampleSpark(baseline[name]?.stock, start)
            };
        }),
        stores: storeResults, ...(byCategory ? { byCategory } : {}),
        towns: townNames.map((name) => {
            const peak = extreme(scenario[name]?.backlog, (value, best) => value > best);
            return {
                name, baseline: extreme(baseline[name]?.backlog, (value, best) => value > best)[1], peak: peak[1], day: peak[0] / day,
                scenPts: sampleSpark(scenario[name]?.backlog, start), basePts: sampleSpark(baseline[name]?.backlog, start)
            };
        })
    };
}

// ---- runs side by side -----------------------------------------------------------------------------------------------
// Every run is kept in business terms (a few numbers, small enough to save with the session), so the latest can be set
// beside an earlier one: the same closure with more stock cover, say, or the same network under two scenarios.
const runsKept = 8;
// Days a store was out beyond the baseline's, under which it did not run out (an hour).

function keepRun(result) {
    const next = (state.runs.at(-1)?.number ?? 0) + 1;
    const stores = (result.stores ?? []).map((item) => ({ name: item.name, out: Math.max(0, item.emptyDays.scenario - item.emptyDays.baseline), lost: item.lost?.scenario ?? 0, lostValue: item.lostValue?.scenario ?? 0 }));
    const byCategory = (result.byCategory ?? []).map((item) => ({ name: item.name, storesOut: item.storesOut, lost: item.lost.scenario }));
    // The longest a box waited in a port's yard, where the network has a port.
    const yards = (result.ports ?? []).filter((port) => port.yard).map((port) => port.yard.scenario);
    result.run = next;
    state.runs.push({
        number: next, at: Date.now(), builtAt: state.built?.builtAt ?? null, describe: result.describe, headline: scenarioHeadline(result),
        start: result.start, totals: result.totals, stores, ...(byCategory.length ? { byCategory } : {}), ...(yards.length ? { yard: Math.max(...yards) } : {}),
        // The fleets its build gave each link, so a run on another build can be compared like with like.
        fleets: fleetsOfBuild(state.built?.lanes)
    });
    state.runs = state.runs.slice(-runsKept);
    // A new run is set beside the one before it, unless the user chose to compare with none.
    if (state.compareWith !== null) state.compareWith = undefined;
}

// The run the latest is set beside: the one the user chose, else the one before it; null for none.
function comparedRun(result) {
    if (state.compareWith === null || !result?.run) return null;
    const others = state.runs.filter((run) => run.number !== result.run);
    return (state.compareWith === undefined ? others.at(-1) : others.find((run) => run.number === state.compareWith)) ?? null;
}

// The two runs' business figures side by side, with the difference: better in green, worse in red. Three columns of
// figures share the panel, so money is said as the headline says it (crore and lakh in rupees), not digit by digit.
function renderComparison(result) {
    const others = state.runs.filter((run) => run.number !== result.run);
    if (!result.run || !others.length) return '';
    const other = comparedRun(result);
    const time = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const options = `<option value="">nothing</option>${[...others].reverse().map((run) => `<option value="${run.number}"${other?.number === run.number ? ' selected' : ''}>Run ${run.number}, ${time(run.at)}: ${escape(run.describe.length > 70 ? `${run.describe.slice(0, 68)}…` : run.describe)}</option>`).join('')}`;
    const choose = `<div class="field compareChoice"><label for="compareSelect">Set beside run ${result.run}</label><select id="compareSelect">${options}</select></div>`;
    if (!other) return `<div class="comparison">${choose}</div>`;
    const latest = state.runs.find((run) => run.number === result.run);
    if (!latest) return `<div class="comparison">${choose}</div>`;
    const percent = (value) => `${number(value * 100, 1)}%`;
    // A sum in lakh or crore, its exact figure on hover.
    const shown = shownMoney();
    const moneyCell = (value) => shown.html(value);
    const outOf = (run) => run.stores.filter((item) => item.out > outNoise);
    const longest = (run) => Math.max(0, ...run.stores.map((item) => item.out));
    const hasStores = latest.stores.length && other.stores.length;
    // [label, value of a run, format, higher is better, noise]
    const rows = [
        // A share differs by what shows at a decimal of a point, whatever its size.
        ['Share of demand met', (run) => run.totals.fill.scenario, percent, true, 0.0005, (value) => `${value > 0 ? '+' : ''}${number(value * 100, 1)} points`, 0],
        ...(hasStores ? [
            ['Stores that ran out', (run) => outOf(run).length, (value) => number(value), false, 0.5],
            ['Longest a store was out (days)', longest, (value) => number(value, 1), false, 0.05],
            [`Sales lost (${goods()})`, (run) => run.totals.lost?.scenario ?? 0, (value) => number(value, 1), false, 0.05],
            ['Value of sales lost', (run) => run.totals.lostValue?.scenario ?? 0, moneyCell, false, 0.5],
            // By category, for those both runs carried.
            ...(latest.byCategory ?? []).filter((item) => other.byCategory?.some((each) => each.name === item.name))
                .map((item) => [`Sales lost, ${escape(item.name)} (${goods()})`, (run) => run.byCategory.find((each) => each.name === item.name)?.lost ?? 0, (value) => number(value, 1), false, 0.05])
        ] : []),
        ...(latest.yard !== undefined && other.yard !== undefined ? [['Longest in a port\'s yard (hours)', (run) => run.yard, (value) => number(value, 1), false, 0.05]] : []),
        ...(latest.totals.wait && other.totals.wait ? [['Days an order waited', (run) => run.totals.wait.scenario, (value) => number(value, 2), false, 0.01]] : []),
        ['Running cost', (run) => runningCost(run.totals).scenario, moneyCell, false, 0.5]
    ];
    const body = rows.map(([label, value, format, higherIsBetter, noise, formatDifference, relative]) => {
        const [now, then] = [value(latest), value(other)];
        const difference = now - then;
        const significant = differs(now, then, noise, relative);
        const better = significant && (difference > 0) === higherIsBetter;
        const shown = significant ? (formatDifference ?? ((change) => `${change > 0 ? '+' : '−'}${format(Math.abs(change))}`))(difference) : 'same';
        return `<tr><td>${label}</td><td class="number">${format(now)}</td><td class="number">${format(then)}</td><td class="number${significant ? (better ? ' better' : ' worse') : ' muted'}">${shown}</td></tr>`;
    }).join('');
    const network = latest.builtAt && other.builtAt && latest.builtAt !== other.builtAt
        ? 'on the network as it is now and as it was built then' : 'on the same build of the network';
    const sameStart = latest.start === other.start ? '' : ` Run ${other.number} counts from day ${number(other.start)}, this one from day ${number(latest.start)}.`;
    // Two builds may have sized their fleets differently (each sizes what the user left to it from its own flows): said,
    // with a way to give this network the other run's fleets, so a shortage of a share is of the same fleet in both.
    const fleets = fleetDifference(latest.fleets, other.fleets);
    const typeName = (id) => state.vehicles.find((type) => type.id === id)?.name.toLowerCase() ?? id;
    const plural = (id) => `${typeName(id)}${/s$/.test(typeName(id)) ? '' : 's'}`;
    const fleetNote = fleets?.types.length ? `<div class="notice warning fleetsDiffer">The two builds have different fleets: ${fleets.types.map((item) => `${vehicleCount(item.now)} ${plural(item.type)} in run ${latest.number} against ${vehicleCount(item.then)} in run ${other.number}, on ${item.links.length} link${item.links.length === 1 ? '' : 's'}`).join('; ')}. Each build sizes the fleets you left to it from its own flows, so the same shortage is a share of a different fleet. To compare like with like, give this network run ${other.number}'s fleet of what you mean to hold the same, build and run again.
            <div class="buttons fleetButtons">${fleets.types.map((item) => `<button class="button small" type="button" data-use-fleets="${escape(item.type)}" data-run="${other.number}" title="Set run ${other.number}'s ${escape(plural(item.type))} on each link's card as yours, the other vehicles as they are; then build and run again">Use run ${other.number}'s ${escape(plural(item.type))}</button>`).join('')}</div></div>` : '';
    return `<div class="comparison">${choose}
        <p class="small muted">Run ${other.number}, ${network}: ${escape(other.describe)}${sameStart}</p>${fleetNote}
        <table class="business"><thead><tr><th></th><th class="number">Run ${latest.number}</th><th class="number">Run ${other.number}</th><th class="number">difference</th></tr></thead><tbody>${body}</tbody></table>
    </div>`;
}

// Gives the network another run's fleet of one vehicle type, link by link, as if each count were typed on its link's
// card, its other types as they are: one step to undo.
function useFleetsOf(number, type) {
    const run = state.runs.find((item) => item.number === number);
    const nameOf = (id) => state.pins.find((pin) => pin.id === id)?.name;
    const name = state.vehicles.find((item) => item.id === type)?.name.toLowerCase() ?? type;
    const given = fleetsToGive(run?.fleets, state.links, nameOf, type, linkVehicles);
    if (!given.length) { refuse(`Run ${number} kept no fleet of ${name}s for the links on the map now.`); return; }
    checkpoint(`giving the network run ${number}'s ${name}s`);
    for (const { link, vehicles } of given) {
        link.vehicles = vehicles;
        keepLink(link);
    }
    $('#selectionCard').dataset.for = '';
    networkChanged();
    $('#scenarioStatus').innerHTML = notice('ok', `${given.length} link${given.length === 1 ? '' : 's'} given run ${number}'s ${name}s, as yours on their cards; their other vehicles as they were. Build and run again to compare like with like.`);
}

// Transport, fleet and holding costs together: what running the network cost, scenario and baseline.
function runningCost(totals) {
    const sum = (side) => ['transport', 'fleet', 'holding', 'yard'].reduce((total, key) => total + (totals[key]?.[side] ?? 0), 0);
    return { scenario: sum('scenario'), baseline: sum('baseline') };
}

// Money as the results show it (shownMoney): a sum in a table, every digit, marked for hovering where it is converted;
// a sentence with its sums said and each marked (built with `say`, then escaped, then each sum put in); the note on the
// currency shown and its rate; and, converted, what the headline's cost comes to with the rate 10% either way.
const moneyFigureHtml = (value) => { const shown = shownMoney(); return shown.html(value, shown.figure(value)); };
function withSums(sentence) {
    const shown = shownMoney();
    const sums = [];
    const say = (value) => { sums.push(value); return `\u0001${sums.length - 1}\u0002`; };
    return escape(sentence(say, shown.label)).replace(/\u0001(\d+)\u0002/g, (_, index) => shown.html(sums[Number(index)]));
}
const moneyNoteHtml = () => { const shown = shownMoney(); return shown.problem ? notice('warning', shown.problem) : shown.converted ? `<p class="small muted moneyNote">${escape(shown.note)}</p>` : ''; };
function rateRangeHtml(result) {
    const shown = shownMoney();
    if (!shown.converted || result.unchanged || !result.totals) return '';
    const cost = runningCost(result.totals);
    const change = cost.scenario - cost.baseline;
    if (!result.absolute && Math.abs(change) < 0.0005 * Math.max(1e-9, cost.baseline)) return '';
    const amount = result.absolute ? cost.scenario : Math.abs(change);
    const range = shown.range(amount);
    const what = result.absolute ? 'the running costs come to' : `the ${change > 0 ? 'rise' : 'fall'} in running costs is`;
    return `<p class="small muted rateRange">${escape(`With the rate ${number(range.share * 100)}% either way (${range.rates[0]} to ${range.rates[1]}), ${what} between ${moneyWords(range.low, shown.label)} and ${moneyWords(range.high, shown.label)} ${shown.label}.`)}</p>`;
}

// One sentence on what the scenario did to the business: which stores ran out and for how long, the sales lost and
// what they were worth, and what running the network cost against the baseline. A network of towns (no stores) says
// how much of its demand was met and how long orders waited instead.
// `say` how a sum is said and `label` what money it is in (the network's, unless the window shows it in another).
function scenarioHeadline(result, { say = (sum) => moneyWords(sum, state.currency), label = state.currency } = {}) {
    if (result.unchanged) return unchangedText;
    const totals = result.totals;
    const parts = [];
    const stores = result.stores ?? [];
    if (stores.length) {
        // A closed store sold nothing with stock on its shelves: it was not short of anything.
        const closed = result.siteDown && result.siteDown.kind !== 'warehouse' ? result.siteDown.site : null;
        parts.push(...storesParts({ stores: stores.map((item) => (item.name === closed ? { ...item, shortDays: null } : item)), totals, byCategory: result.byCategory, unit: goods(), currency: label, say, assumedValue: Boolean(result.assumedValue) }));
    } else {
        const fell = totals.fill.baseline - totals.fill.scenario;
        parts.push(fell > 0.0005 ? `${number(totals.fill.scenario * 100, 1)}% of demand was met, against ${number(totals.fill.baseline * 100, 1)}% in the baseline` : 'Demand was met as in the baseline');
        if (totals.wait && totals.wait.scenario - totals.wait.baseline > 0.01) parts.push(`orders waited ${number(totals.wait.scenario, 2)} days on average (${number(totals.wait.baseline, 2)})`);
    }
    // A port whose yard filled: how long a box waited there at the longest, against the baseline.
    for (const port of result.ports ?? []) {
        if (port.yard && port.yard.scenario - port.yard.baseline > Math.max(1, 0.05 * port.yard.baseline)) parts.push(`a box waited up to ${number(port.yard.scenario, 1)} hours in ${port.name}'s yard (${number(port.yard.baseline, 1)})`);
    }
    const cost = runningCost(totals);
    // Cheaper to run because less was carried is no saving: said, where sales were lost and costs fell.
    const lostSales = totals.lost ? totals.lost.scenario - totals.lost.baseline > 0.05 : false;
    // Boxes kept waiting longer in a yard that costs nothing: a fall in cost is not a saving.
    const unpricedWait = !totals.yard && (result.ports ?? []).some((port) => port.yard && port.yard.scenario - port.yard.baseline > Math.max(1, 0.05 * port.yard.baseline));
    const costs = result.absolute ? `running costs of ${say(cost.scenario)} since day ${number(result.start)}` : runningCostWords(totals, { lostSales, unpricedWait, currency: label, say });
    return `${parts.map((part, index) => (index && !part.startsWith('and ') ? `, ${part}` : index ? ` ${part}` : part)).join('')}; ${costs}.`;
}

function renderScenarioResult() {
    const result = state.scenario;
    renderFlows();
    $('#showScenarioButton').disabled = !result;
    if (!result) { $('#scenarioResult').innerHTML = ''; return; }
    $('#stepScenario').classList.add('completed');
    updateStepSummaries();
    // A session saved before the other scenarios kept only the chokepoint disruption's summary.
    const id = result.id ?? 'chokepointDisruption';
    const describe = result.describe ?? `${result.chokepoint}: transits cut by ${result.settings.cut}% from day ${result.settings.startDay} for ${result.settings.days} days.`;
    // Worse when higher (cost, backlog, wait), or when lower (stock, fill rate).
    // Marked when it is worse by more than 1% of the baseline and more than `noise` (half a TEU, a hundredth of a day).
    const worse = (now, before, { lowerIsWorse = false, noise = 0.5 } = {}) => {
        const by = lowerIsWorse ? before - now : now - before;
        return by > Math.max(0.01 * Math.abs(before), noise) ? ' class="number worse"' : ' class="number"';
    };
    const percent = (value) => `${number(value * 100, 1)}%`;
    const drawSpark = (scenPts, basePts, { stroke = 'var(--accent)' } = {}) => {
        if (!scenPts?.length) return '';
        const all = [...scenPts, ...(basePts ?? [])];
        const min = Math.min(...all);
        const max = Math.max(...all);
        const range = max - min || 1;
        const w = 48;
        const h = 14;
        const toY = (v) => (h - 2 - ((v - min) / range) * (h - 4)).toFixed(1);
        const toPts = (pts) => pts.map((v, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${toY(v)}`).join(' ');
        const base = basePts?.length ? `<polyline points="${toPts(basePts)}" fill="none" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2 2" opacity="0.5"/>` : '';
        const scen = `<polyline points="${toPts(scenPts)}" fill="none" stroke="${stroke}" stroke-width="1.5"/>`;
        return `<svg class="sparkline" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" title="Trajectory over time">${base}${scen}</svg>`;
    };
    // As planned, there is one column: nothing to set it against.
    const totalsRow = (label, pair, format, options = {}, title = '') => `<tr><td${title ? ` title="${escape(title)}"` : ''}>${label}</td><td${worse(pair.scenario, pair.baseline, options)}>${format(pair.scenario)}</td>${result.absolute ? '' : `<td class="number">${format(pair.baseline)}</td>`}</tr>`;
    const totalsHead = `<th>Since day ${number(result.start)}</th><th class="number">${result.absolute ? 'As planned' : 'Scenario'}</th>${result.absolute ? '' : '<th class="number">baseline</th>'}`;
    const running = result.totals ? runningCost(result.totals) : null;
    // In business terms first: demand met, sales lost and what running the network cost; the rest under Details.
    const totals = result.totals ? `
        <table class="business"><thead><tr>${totalsHead}</tr></thead>
            <tbody>
                ${totalsRow('Share of demand met', result.totals.fill, percent, { lowerIsWorse: true, noise: 0.001 }, 'Of what was ordered since the scenario started, the share sold or delivered by the end of the run')}
                ${result.totals.lost ? totalsRow(`Sales lost (${goods()})`, result.totals.lost, (value) => number(value, 1), { noise: 0.05 }, 'Sales the stores could not make for want of stock, whose shoppers went elsewhere rather than wait') : ''}
                ${result.totals.lostValue ? totalsRow(costLabel('lostValue'), result.totals.lostValue, moneyFigureHtml, {}, 'The sales lost, at each store\'s value of a pallet sold') : ''}
                ${result.totals.wasted ? totalsRow(`Goods wasted (${goods()})`, result.totals.wasted, (value) => number(value, 1), { noise: 0.05 }, 'Goods past their shelf life: what a warehouse or a store held beyond what it could send out or sell in time') : ''}
                ${['transport', 'fleet', 'holding', ...(result.totals.yard ? ['yard'] : [])].map((key) => totalsRow(costLabel(key), result.totals[key], moneyFigureHtml)).join('')}
                ${totalsRow(costLabel('running'), running, moneyFigureHtml, {}, result.totals.yard ? 'Transport, fleet, holding and yard costs together' : 'Transport, fleet and holding costs together')}
            </tbody></table>` : '';
    const detailTotals = result.totals ? `
        <table><thead><tr>${totalsHead}</tr></thead>
            <tbody>
                ${result.totals.wait ? totalsRow('Days an order waited', result.totals.wait, (value) => number(value, 2), { noise: 0.01 }, `The time an order spent waiting in a ${view()?.stores ? 'store\'s or customer area\'s' : 'town\'s'} backlog, averaged over every order since the scenario started`) : ''}
                ${totalsRow(costLabel('backlog'), result.totals.backlog, moneyFigureHtml, {}, 'A charge for every order-day spent waiting: a measure of service, not money spent')}
            </tbody></table>` : '';
    const ports = id.startsWith('chokepoint') ? `
        <table><thead><tr><th>Port</th><th class="number">Kept out (${goods()})</th><th class="number">arrived later</th><th class="number">never arrived</th>${result.diversion ? '<th class="number">diverted here</th>' : ''}</tr></thead>
            <tbody>${result.ports.map((port) => {
                const affected = result.affected.find((item) => item.port === port.name);
                // A port the cut does not reach keeps nothing out; one that gains (the port cargo is diverted to) shows it received.
                const keptOut = affected?.keptOut ?? Math.max(0, port.lost);
                const never = affected ? port.lost : Math.max(0, port.lost);
                const diverted = !affected && port.lost < -0.5 ? -port.lost : 0;
                return `<tr><td>${escape(port.name)}</td><td class="number">${number(keptOut)}</td><td class="number">${number(affected?.caughtUp ?? 0)}</td><td class="number">${number(never)}</td>${result.diversion ? `<td class="number">${number(diverted)}</td>` : ''}</tr>`;
            }).join('')}</tbody></table>` : '';
    const suppliersTable = result.suppliers?.length ? `
        <table id="supplierResult"><thead><tr><th>Supplier</th><th class="number" title="The most orders it had waiting to be made at once">Most orders waiting (${goods()})</th><th class="number">baseline</th><th class="number" title="Since the scenario began">made</th><th class="number">baseline</th></tr></thead>
            <tbody>${result.suppliers.map((item) => `<tr><td>${escape(item.name)}</td><td${worse(item.waiting.scenario, item.waiting.baseline)}>${number(item.waiting.scenario, 1)}</td><td class="number">${number(item.waiting.baseline, 1)}</td><td${worse(item.made.scenario, item.made.baseline, { lowerIsWorse: true })}>${number(item.made.scenario)}</td><td class="number">${number(item.made.baseline)}</td></tr>`).join('')}</tbody></table>` : '';
    const waits = result.ports.some((port) => port.wait) ? `
        <table><thead><tr><th>Port</th><th class="number">Longest wait (days)</th><th class="number">baseline</th></tr></thead>
            <tbody>${result.ports.map((port) => `<tr><td>${escape(port.name)}</td><td${worse(port.wait.scenario, port.wait.baseline, { noise: 0.01 })}>${number(port.wait.scenario, 2)}</td><td class="number">${number(port.wait.baseline, 2)}</td></tr>`).join('')}</tbody></table>` : '';
    const lanes = result.lanes?.length ? `
        <table><thead><tr><th>Lane</th><th class="number">${goods()}/day carried</th><th class="number">baseline</th><th class="number">${state.built?.vehicles ? 'vehicles' : 'trucks'} busy, peak</th></tr></thead>
            <tbody>${result.lanes.map((lane) => `<tr><td>${escape(lane.name.replace(/^Road /, ''))}</td><td class="number">${number(lane.carried.scenario, 1)}</td><td class="number">${number(lane.carried.baseline, 1)}</td><td${worse(lane.busiest.scenario, lane.busiest.baseline, { noise: 0.01 })}>${percent(lane.busiest.scenario)}</td></tr>`).join('')}</tbody></table>` : '';
    const towns = [...result.towns].sort((a, b) => (b.peak - b.baseline) - (a.peak - a.baseline)).slice(0, 8);
    // Warehouses with a storage capacity show how full they got; stores, those that ran lowest first.
    // (A warehouse with no limit has a capacity too large to count: its space used stays near nothing.)
    const spaceShown = result.warehouses.some((item) => item.space?.scenario > 0.001);
    const storeRows = [...(result.stores ?? [])].sort((a, b) => (b.emptyDays.scenario - a.emptyDays.scenario) || (a.low / Math.max(a.baseline, 1e-9) - b.low / Math.max(b.baseline, 1e-9))).slice(0, 8);
    // Per store, how long it ran out and what it lost, the worst first (a session from before lost sales has none).
    const lostOf = (item) => item.lostValue?.scenario ?? 0;
    // Only the stores the scenario touched: the headline says when none ran out.
    const businessStores = [...(result.stores ?? [])].filter((item) => item.emptyDays.scenario - item.emptyDays.baseline > outNoise || (item.lost?.scenario ?? 0) - (item.lost?.baseline ?? 0) > 0.05).sort((a, b) => (lostOf(b) - lostOf(a)) || (b.emptyDays.scenario - a.emptyDays.scenario)).slice(0, 8);
    // Under a store's name, the categories it ran out of or lost sales of.
    const outOf = (item) => {
        const touched = (item.categories ?? []).map((each) => ({ name: each.name, days: each.emptyDays.scenario - each.emptyDays.baseline, lost: each.lost.scenario - each.lost.baseline })).filter((each) => each.days > outNoise || each.lost > 0.05);
        // A closed store has stock and sells none of it: its days out do not count that, so say it.
        const closed = result.siteDown?.site === item.name && result.siteDown.kind !== 'warehouse' ? `<div class="basis">closed for ${number(result.siteDown.days)} days: its stock stayed, its sales did not</div>` : '';
        if (closed && !touched.length) return closed;
        return touched.length ? `${closed}<div class="basis">${touched.map((each) => `${escape(each.name)}: ${each.days > outNoise ? `out ${number(each.days, 1)} days, ` : ''}${number(Math.max(0, each.lost), 1)} lost`).join('; ')}</div>` : '';
    };
    const storesTable = businessStores.length ? `
        <table class="business"><thead><tr><th>Store</th><th class="number" title="Days its shelves were all but empty since the scenario began (point at a figure for the baseline's)">days out</th><th class="number" title="Days it sold less than was asked of it for want of stock, empty or not, since the scenario began">days short</th><th class="number" title="Sales lost, in ${goods()}">lost</th><th class="number" title="What the sales lost were worth">value</th></tr></thead>
            <tbody>${businessStores.map((item) => `<tr><td>${escape(item.name)}${outOf(item)}</td><td${worse(item.emptyDays.scenario, item.emptyDays.baseline, { noise: 0.04 })} title="${number(item.emptyDays.baseline, 1)} in the baseline">${number(item.emptyDays.scenario, 1)}</td>${result.siteDown?.site === item.name && result.siteDown.kind !== 'warehouse' ? '<td class="number muted" title="Closed, not short of stock">closed</td>' : `<td${worse(item.shortDays?.scenario ?? 0, item.shortDays?.baseline ?? 0, { noise: 0.04 })}>${number(item.shortDays?.scenario ?? 0, 1)}</td>`}<td${worse(item.lost?.scenario ?? 0, item.lost?.baseline ?? 0, { noise: 0.05 })}>${number(item.lost?.scenario ?? 0, 1)}</td><td${worse(lostOf(item), item.lostValue?.baseline ?? 0)}>${number(lostOf(item))}</td></tr>`).join('')}</tbody></table>` : '';
    // By category: how many stores ran out of each, the longest, and the sales of it lost.
    const categoriesTable = result.byCategory?.length ? `
        <table class="business" id="byCategory"><thead><tr><th>Category</th><th class="number" title="Stores that ran out of it for longer than in the baseline">stores out</th><th class="number" title="Sales of it lost, in ${goods()} (point at a figure for the baseline's)">lost</th><th class="number" title="What the sales lost were worth">value</th>${result.byCategory.some((item) => item.wasted) ? `<th class="number" title="Goods past their shelf life, in ${goods()}">wasted</th>` : ''}</tr></thead>
            <tbody>${result.byCategory.map((item) => `<tr><td>${escape(item.name)}</td><td class="number${item.storesOut ? ' worse' : ''}" title="${item.storesOut ? `The longest for ${number(item.longest, 1)} days` : 'None ran out of it'}">${number(item.storesOut)}</td><td${worse(item.lost.scenario, item.lost.baseline, { noise: 0.05 })} title="${number(item.lost.baseline, 1)} in the baseline">${number(item.lost.scenario, 1)}</td><td${worse(item.lostValue.scenario, item.lostValue.baseline)}>${number(item.lostValue.scenario)}</td>${result.byCategory.some((each) => each.wasted) ? (item.wasted ? `<td${worse(item.wasted.scenario, item.wasted.baseline, { noise: 0.05 })}>${number(item.wasted.scenario, 1)}</td>` : '<td class="number muted">keeps</td>') : ''}</tr>`).join('')}</tbody></table>` : '';
    // How long a box waited in each port's yard: the longest since the scenario began, against the baseline, with its line.
    const yardPorts = (result.ports ?? []).filter((port) => port.yard);
    const yardTable = yardPorts.length ? `
        <table class="business" id="yardResult"><thead><tr><th>Port</th><th class="number" title="The longest a box waited in its yard, in hours, a day at a time since the scenario began: the yard's stock over what left it that day">in the yard (h)</th><th class="number">baseline</th></tr></thead>
            <tbody>${yardPorts.map((port) => {
                // Its normal, and the day of the longest wait when the yard rose above it (a yard that held still has none).
                const rose = port.yard.scenario - port.yard.baseline > Math.max(0.5, 0.01 * port.yard.baseline);
                return `<tr><td><div class="nameWithSpark"><span>${escape(port.name)}</span>${drawSpark(port.yard.scenPts, port.yard.basePts, { stroke: 'var(--danger)' })}</div><div class="basis">normally ${number(port.yard.normal, 1)} h${rose ? `; the longest on day ${number(port.yard.day)}` : ''}</div></td><td${worse(port.yard.scenario, port.yard.baseline, { noise: 0.5 })}>${number(port.yard.scenario, 1)}</td><td class="number">${number(port.yard.baseline, 1)}</td></tr>`;
            }).join('')}</tbody></table>` : '';
    const detailsWereOpen = $('#scenarioResult details.resultDetails')?.open ?? false;
    $('#scenarioResult').innerHTML = `
        <p class="small">${escape(describe)}</p>
        ${result.totals ? `<p class="headline">${withSums((say, label) => scenarioHeadline(result, { say, label }))}</p>${rateRangeHtml(result)}${moneyNoteHtml()}` : ''}
        ${result.clamped?.length ? notice('warning', `Some of the values this scenario supplied lie outside what the model allows, and were held to its limits, so the run differs from what was asked: ${result.clamped.join('; ')}.`) : ''}
        ${totals}${result.totals ? costPanel('result') : ''}${yardTable}${storesTable}${categoriesTable}${renderComparison(result)}
        <details class="resultDetails"${detailsWereOpen ? ' open' : ''}><summary>Details: waits, ports, lanes and stock</summary>
        ${detailTotals}${suppliersTable}${ports}${waits}${lanes}
        <table><thead><tr><th>Warehouse</th><th class="number">Lowest stock</th><th class="number">baseline</th><th class="number">day</th>${spaceShown ? '<th class="number" title="Its stock at its fullest, as a share of its storage capacity: above 100%, goods ordered before demand fell arrived with no room for them">fullest</th>' : ''}</tr></thead>
            <tbody>${result.warehouses.map((item) => `<tr><td><div class="nameWithSpark"><span>${escape(item.name)}</span>${drawSpark(item.scenPts, item.basePts, { stroke: 'var(--warn)' })}</div></td><td${worse(item.low, item.baseline, { lowerIsWorse: true })}>${number(item.low)}</td><td class="number">${number(item.baseline)}</td><td class="number">${number(item.day, 1)}</td>${spaceShown ? (item.space?.scenario > 0.001 ? `<td${item.space.scenario > 1.005 ? ' class="number worse"' : ' class="number"'}>${percent(item.space.scenario)}</td>` : '<td class="number muted">no limit</td>') : ''}</tr>`).join('')}</tbody></table>
        ${storeRows.length ? `<table><thead><tr><th>Store stock</th><th class="number">Lowest stock</th><th class="number">baseline</th><th class="number" title="Days its shelves were all but empty since the scenario began">days empty</th></tr></thead>
            <tbody>${storeRows.map((item) => `<tr><td><div class="nameWithSpark"><span>${escape(item.name)}</span>${drawSpark(item.scenPts, item.basePts, { stroke: 'var(--warn)' })}</div></td><td${worse(item.low, item.baseline, { lowerIsWorse: true, noise: 0.05 })}>${number(item.low, 1)}</td><td class="number">${number(item.baseline, 1)}</td><td${worse(item.emptyDays.scenario, item.emptyDays.baseline, { noise: 0.04 })}>${number(item.emptyDays.scenario, 1)}</td></tr>`).join('')}</tbody></table>` : ''}
        <table><thead><tr><th>${view()?.stores ? 'Shoppers waiting' : 'Town'}</th><th class="number">Highest backlog</th><th class="number">baseline</th><th class="number">day</th></tr></thead>
            <tbody>${towns.map((item) => `<tr><td><div class="nameWithSpark"><span>${escape(item.name)}</span>${drawSpark(item.scenPts, item.basePts, { stroke: 'var(--danger)' })}</div></td><td${worse(item.peak, item.baseline)}>${number(item.peak)}</td><td class="number">${number(item.baseline)}</td><td class="number">${number(item.day, 1)}</td></tr>`).join('')}</tbody></table>
        </details>
        <p class="muted small">Sales lost and goods wasted are in ${goods()}; costs and values are in ${escape(moneyIn(shownMoney().label))}, counted from the day the scenario starts.${result.assumedValue ? ' Sales lost are priced at a value of a pallet that is assumed, a placeholder: give each store, or each category, your own.' : ''} The forked run is in the canvas beside the baseline; Show in Konjugate brings it forward.</p>`;
    wireCostPanel($('#scenarioResult'));
    document.querySelectorAll('#scenarioResult [data-use-fleets]').forEach((button) => button.addEventListener('click', () => useFleetsOf(Number(button.dataset.run), button.dataset.useFleets)));
    $('#compareSelect')?.addEventListener('change', () => {
        state.compareWith = $('#compareSelect').value ? Number($('#compareSelect').value) : null;
        renderScenarioResult();
        $('#compareSelect')?.focus();
        keepSessionSoon();
    });
}

// ---- how these costs are worked out ----------------------------------------------------------------------------------
// Beside a result's costs, folded: each cost's rule in words, the inputs it used with their values and where they came
// from, a way to the card where each is set, and what the costs leave out (lib/costs.mjs). The same under the candidate
// site comparison. Opened from its own line, from the map's menu or with C.
const costPanelOpen = { result: false, sites: false };
const costLabel = (key) => reportedCosts.find((item) => item.key === key).label;
const costNumber = (value) => (value === null || value === undefined ? 'none' : Number(value).toLocaleString('en', { maximumFractionDigits: Math.abs(value) < 10 ? 2 : 1 }));
function explainedFor(kind) {
    // The inputs in the network's money, as the model was built from them.
    const given = givenInputs({ refuse: false });
    const network = { pins: given.pins, links: state.links, vehicles: given.vehicles, categories: given.categories };
    const edited = (state.edits ?? 0) !== (state.builtEdits ?? 0);
    if (kind === 'sites') return explainCosts({ built: state.built, network, sites: state.siteComparison, edited });
    const result = state.scenario;
    const latest = state.runs.find((run) => run.number === result?.run);
    const other = result ? comparedRun(result) : null;
    const differ = (a, b) => Boolean(a && b && a !== b);
    return explainCosts({
        built: state.built, network, result, edited, builtAgain: differ(latest?.builtAt, state.built?.builtAt),
        compared: other ? { number: other.number, describe: other.describe, totals: other.totals, sameBuild: !differ(latest?.builtAt, other.builtAt) } : null
    });
}
// The figures given in another currency, as the model was built: each as given, its rate and where the rate came from,
// and what it came to in the network's money.
function conversionsHtml() {
    const conversions = state.built?.conversions ?? [];
    if (!conversions.length) return '';
    const unitOf = (item) => { const field = (item.kind === 'vehicle' ? vehicleFields : item.kind === 'category' ? categoryFields : Object.values(roles).flatMap((role) => role.fields)).find((each) => each.key === item.key); return field ? shownUnit(field) : ''; };
    return `<section class="costRule conversions"><h4>Given in another currency</h4><table class="costInputs"><tbody>${conversions.map((item) => `<tr><td>${escape(`${item.owner}: ${moneyFieldLabel(item).toLowerCase()}`)}<div class="basis">${escape(conversionWords(item, unitOf(item)))}</div></td><td class="number">${escape(costNumber(item.value))} <span class="muted">${escape(item.to)}</span></td></tr>`).join('')}</tbody></table></section>`;
}
function costPanel(kind) {
    if (!state.built) return '';
    const explained = explainedFor(kind);
    if (!explained) return '';
    const keysShown = kind === 'sites' ? ['transport', 'fleet', 'holding', 'monthly', 'fixed', 'opening'] : ['transport', 'fleet', 'holding', 'running', 'lostValue', 'backlog'];
    const result = state.scenario;
    const other = kind === 'result' && result ? comparedRun(result) : null;
    const figuresOf = (cost) => {
        if (kind !== 'result' || !cost.figures) return '';
        const parts = [`${result.absolute ? 'As planned' : 'Scenario'} ${costNumber(cost.figures.scenario)}`];
        if ('baseline' in cost.figures) parts.push(`baseline ${costNumber(cost.figures.baseline)}`);
        if ('compared' in cost.figures && other) parts.push(`run ${other.number} ${costNumber(cost.figures.compared)}`);
        return `<p class="small costFigures">${escape(parts.join(' · '))}</p>`;
    };
    const target = (input) => (input.target ? ` data-jump-kind="${escape(input.target.kind)}" data-jump-id="${escape(input.target.id)}"${input.target.field ? ` data-jump-field="${escape(input.target.field)}"` : ''}` : '');
    const where = { site: 'its card', link: 'the link\'s card', vehicle: 'Vehicles, in the Network step', category: 'Categories, in the Network step' };
    const row = (input) => `<tr><td>${input.target ? `<button type="button" class="link"${target(input)} title="Show where it is set: ${escape(where[input.target.kind])}">${escape(input.name)}</button>` : escape(input.name)}${input.note ? `<div class="basis">${escape(input.note)}</div>` : ''}</td>`
        + `<td class="number">${escape(costNumber(input.value))}${input.value === null ? '' : ` <span class="muted">${escape(input.unit)}</span>`}</td><td><span class="basis ${escape(input.basis)}">${escape(input.basis)}</span></td></tr>`;
    const rules = explained.costs.filter((cost) => keysShown.includes(cost.key)).map((cost) => `
        <section class="costRule" data-cost="${cost.key}"><h4>${escape(cost.label)}</h4>${figuresOf(cost)}
            <p class="small">${escape(cost.how)}</p>
            ${cost.inputs.length ? `<table class="costInputs"><thead><tr><th>Input</th><th class="number">value</th><th>from</th></tr></thead><tbody>${cost.inputs.map(row).join('')}</tbody></table>` : ''}
        </section>`).join('');
    const notes = kind === 'sites'
        ? ['Each network compared was built on its own: a candidate\'s links are in its network alone, so their distances are not listed here. The rest are the inputs of the network as built now.', ...explained.notes]
        : explained.notes;
    return `<details class="costsExplained" data-panel="${kind}"${costPanelOpen[kind] ? ' open' : ''}><summary title="Or press C">How these costs are worked out</summary>
        ${notes.map((note) => `<p class="small muted">${escape(note)}</p>`).join('')}
        <p class="small muted">Values are in ${escape(moneyIn(state.currency))}${shownMoney().converted ? ', the network\'s money, as the model counts them (not the currency the results are shown in)' : ''} and the network's ${escape(goods())}. Each input says where it came from: yours, assumed (a default to replace with your own), routed (over the roads) or sourced. Click an input's name to see where it is set.</p>
        ${conversionsHtml()}
        ${rules}
        <section class="costRule notIncluded"><h4>What these costs leave out</h4><ul class="small">${explained.notIncluded.map((item) => `<li>${escape(item)}</li>`).join('')}</ul></section>
        ${explained.knownLimits.length ? `<section class="costRule knownLimits"><h4>Known limits</h4><ul class="small">${explained.knownLimits.map((item) => `<li>${escape(item)}</li>`).join('')}</ul></section>` : ''}
    </details>`;
}
function wireCostPanel(container) {
    const panel = container?.querySelector('details.costsExplained');
    if (!panel) return;
    panel.addEventListener('toggle', () => { costPanelOpen[panel.dataset.panel] = panel.open; });
    panel.querySelectorAll('[data-jump-kind]').forEach((button) => button.addEventListener('click', () => jumpToInput({ kind: button.dataset.jumpKind, id: button.dataset.jumpId, field: button.dataset.jumpField ?? null })));
}
// The panel in view: the site comparison's when it shows, else the result's. Opened (or folded, `open` not given) and
// brought into view; false when there is none.
function toggleCostPanel(open) {
    const sites = $('#siteComparison');
    const panel = (!sites.hidden && sites.querySelector('details.costsExplained')) || $('#scenarioResult details.costsExplained');
    if (!panel) return false;
    $('#stepScenario').classList.remove('collapsed');
    panel.open = open ?? !panel.open;
    costPanelOpen[panel.dataset.panel] = panel.open;
    panel.scrollIntoView({ block: 'nearest' });
    panel.querySelector('summary').focus();
    return true;
}
const costPanelShown = () => Boolean((!$('#siteComparison').hidden && $('#siteComparison details.costsExplained')) || $('#scenarioResult details.costsExplained'));
// Where an input is set: a site's or a link's card (the site or link selected), or its row in the Vehicles or the
// Categories list; the field itself focused.
function jumpToInput({ kind, id, field }) {
    $('#stepNetwork').classList.remove('collapsed');
    const focus = (selector, fallback) => {
        const input = (selector && document.querySelector(selector)) || document.querySelector(fallback);
        input?.scrollIntoView({ block: 'nearest' });
        input?.focus();
    };
    if (kind === 'site' || kind === 'link') {
        if (kind === 'site' ? !pinById(id) : !state.links.some((link) => link.id === id)) return;
        select({ kind: kind === 'site' ? 'pin' : 'link', id });
        focus(field ? `#selectionCard #field-${CSS.escape(field)}` : null, '#selectionCard input, #selectionCard select');
    } else if (kind === 'vehicle') {
        $('#vehicles').open = true;
        renderVehicles();
        focus(`#vehicle-${CSS.escape(id)}-${CSS.escape(field ?? 'costPerKm')}`, '#vehicles summary');
    } else if (kind === 'category') {
        $('#categories').open = true;
        renderCategories();
        focus(`#category-${CSS.escape(id)}-${CSS.escape(field ?? 'saleValue')}`, '#categories summary');
    }
}

// ---- the period of history -----------------------------------------------------------------------------------------
// When a port's PortWatch history has a break, say so beside the date, and offer the days just before it (a period
// of normal traffic to start from) or across it (a month before it, to replay the break itself).
const modelDays = 90;
function renderHistoryHint() {
    const ports = [...state.pins.filter((pin) => pin.role === 'port' && pin.candidate?.activity).map((pin) => ({ name: pin.name, activity: pin.candidate.activity })),
        ...(state.suggestions.ports?.candidates.ports ?? []).filter((port) => port.activity)];
    const input = $('#historyFromInput');
    const hint = $('#historyFromHint');
    if (ports.length) {
        input.min = ports.map((port) => port.activity.from).sort()[0];
        input.max = ports.map((port) => port.activity.to).sort().at(-1);
    }
    const shifted = ports.find((port) => port.activity.shift);
    if (!shifted) { hint.textContent = 'empty: the latest days'; return; }
    const shift = shifted.activity.shift;
    const breakDate = `${shift.month}-01`;
    // Before the break, or across it: a month of normal traffic first, so the replay shows the fall and what follows it.
    const { before: usable, across } = breakPeriods(shift, { days: modelDays, earliest: input.min || null });
    const month = new Date(`${breakDate}T00:00:00Z`).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    // Until the user chooses a period, the model starts from the days before the break: normal traffic, which a
    // disruption is then set against. The latest days, the old start, are already the disruption.
    const chosenForUser = !input.value && !state.historyChosen;
    if (chosenForUser) { input.value = usable; state.historyAuto = usable; }
    const auto = state.historyAuto && input.value === state.historyAuto ? ' The model starts before it, chosen for you, so its baseline is normal traffic: ' : ' ';
    hint.innerHTML = `${escape(shifted.name)}'s imports ${shift.change < 0 ? 'fell' : 'rose'} ${Math.round(Math.abs(shift.change) * 100)}% from ${month}.${auto}`
        + `<button class="link" type="button" data-history-from="${usable}">before it</button> · <button class="link" type="button" data-history-from="${across}">across it</button> · <button class="link" type="button" data-history-from="">the latest days</button>`;
    hint.querySelectorAll('[data-history-from]').forEach((button) => button.addEventListener('click', () => {
        input.value = button.dataset.historyFrom;
        state.historyChosen = true;
        state.historyAuto = null;
        networkChanged();
    }));
}
