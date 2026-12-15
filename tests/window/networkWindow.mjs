/* Copyright © 2026 Zenin Easa Panthakkalakath */

// The map-first workflow in the toolbox window, in a plain browser with a stand-in for Konjugate's host
// (tests/window/host.mjs): the importer runs as the host runs it, the network is answered from the synthetic
// region, and no engine runs. Through the window:
//   - the sample region loads its roads and place names, and nothing else is suggested
//   - pins of every role placed from the palette snap to the roads, and links are suggested and routed
//   - a pin's card changes its name and figures; moving a pin re-routes only its own links, quickly
//   - a link drawn from a selected pin's handle, a link refused with its reason, a link deleted and not suggested again
//   - a warehouse given its storage capacity; the vehicle catalogue edited; a link's vehicles chosen on its card, from
//     its menu and with V, and a type kept off stores refused on a link to one
//   - travel times of the user's own: typed in the list and on a link's card (T), when they hold, read off Google Maps
//     and OpenStreetMap opened through the host, a column pasted, a wrong time refused or flagged, a calibration from
//     them, a CSV saved and loaded; the model built with them
//   - the model is built from the pins and links, its stores holding stock; with an engine, a store whose road closes
//     runs out
//   - suggestions appear only when asked for, as hollow pins, and are adopted by a click or from the list
//   - the network saves as a CSV and loads back from one
//   - the session is kept, and restored on reopening; a session of the earlier workflow is migrated
//   - a searched region loads its roads and place names alone, and fetches ports only when they are asked for
//
// Usage: node tests/window/networkWindow.mjs   (Playwright from the Konjugate checkout beside this one)

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSites } from '../../packages/toolbox/lib/sites.mjs';
import { createHost, loadPlaywright, openWindow } from './host.mjs';

const { chromium } = loadPlaywright();
const scratch = await mkdtemp(join(tmpdir(), 'konjugate-logistics-window-'));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const log = [];

try {
    const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
    const page = await context.newPage();
    // The main pass is a Windows or Linux user's, whatever this machine is (step 14 is a Mac user's): Chromium on a Mac
    // reports MacIntel, and the window would then take ⌘, not Ctrl.
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'Linux x86_64' }));
    page.on('console', (message) => log.push(`${message.type()}: ${message.text().slice(0, 300)}`));
    page.on('pageerror', (error) => log.push(`pageerror: ${error.message}`));
    const host = await createHost();
    const fail = (error) => { throw new Error(`${error.message}\nWindow log:\n${log.join('\n')}`); };
    const noErrors = () => assert.deepEqual(log.filter((line) => /^(pageerror|error)/.test(line)), [], log.join('\n'));
    const stateOf = (pick) => page.evaluate(pick);
    // Nothing in the panel is wider than the panel, at its usual width or at its narrowest: or the whole of it scrolls
    // sideways, its left edge out of sight and its last columns cut off.
    const fitsPanel = async (what) => {
        for (const width of ['320px', '420px']) {
            const sizes = await page.evaluate((panelWidth) => {
                document.documentElement.style.setProperty('--panel-width', panelWidth);
                const panel = document.querySelector('.panel');
                // On failure, which elements reach furthest right: the culprits.
                const widest = [...panel.querySelectorAll('*')].filter((item) => item.offsetParent).map((item) => [Math.round(item.getBoundingClientRect().right - panel.getBoundingClientRect().left), `${item.tagName.toLowerCase()}${item.id ? `#${item.id}` : ''}${typeof item.className === 'string' && item.className ? `.${item.className.split(' ')[0]}` : ''}`]).filter(([right]) => right > panel.clientWidth).slice(0, 6);
                return { scroll: panel.scrollWidth, client: panel.clientWidth, widest };
            }, width);
            assert.ok(sizes.scroll <= sizes.client + 1, `${what} fits a panel ${width} wide (${JSON.stringify(sizes)})`);
        }
        await page.evaluate(() => document.documentElement.style.setProperty('--panel-width', '420px'));
    };
    // A point on the map, on screen: the map's own projection, then the SVG's transform.
    const screenOf = (point) => page.evaluate(({ lat, lon }) => {
        const bbox = window.logisticsToolboxState.roads.map.bbox;
        const origin = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 };
        const svg = document.querySelector('#map');
        const p = svg.createSVGPoint();
        p.x = (lon - origin.lon) * Math.cos(origin.lat * Math.PI / 180) * 111.32;
        p.y = -(lat - origin.lat) * 111.32;
        const s = p.matrixTransform(svg.getScreenCTM());
        return { x: s.x, y: s.y };
    }, point);
    const clickAt = async (point, modifiers = []) => {
        const { x, y } = await screenOf(point);
        for (const key of modifiers) await page.keyboard.down(key);
        await page.mouse.click(x, y);
        for (const key of modifiers) await page.keyboard.up(key);
    };
    const dragBetween = async (from, to, { shift = false } = {}) => {
        if (shift) await page.keyboard.down('Shift');
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await page.mouse.up();
        if (shift) await page.keyboard.up('Shift');
    };
    const pins = () => stateOf(() => window.logisticsToolboxState.pins.map((pin) => ({ id: pin.id, role: pin.role, name: pin.name, lat: pin.lat, lon: pin.lon })));
    const links = () => stateOf(() => window.logisticsToolboxState.links.map((link) => ({ id: link.id, from: link.from, to: link.to, basis: link.basis, routed: Boolean(link.leg) })));
    const linkPaths = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#map path.link')].map((path) => [path.dataset.link, path.getAttribute('d')])));
    // With WINDOW_SCREENSHOTS set to a folder, a picture of a panel, whole: the window made tall enough for it, then put back.
    const picture = async (selector, name) => {
        if (!process.env.WINDOW_SCREENSHOTS) return;
        const height = await page.evaluate((what) => Math.ceil(document.querySelector(what).getBoundingClientRect().height), selector);
        await page.setViewportSize({ width: 1500, height: Math.max(950, height + 200) });
        await page.locator(selector).scrollIntoViewIfNeeded();
        await page.locator(selector).screenshot({ path: join(process.env.WINDOW_SCREENSHOTS, name) });
        await page.setViewportSize({ width: 1500, height: 950 });
    };
    const settled = () => page.waitForFunction(() => !window.logisticsToolboxState.busy, null, { timeout: 30000 });

    // 1. The sample region: its roads and place names, and no suggestions until asked for.
    await openWindow(page, host);
    // A file of sites is loaded onto a map: its buttons are in the Network step, which shows once there are roads.
    assert.equal(await page.isVisible('#sitesButton'), false);
    await page.click('#sampleButton');
    await page.waitForSelector('#stepNetwork:not([hidden])', { timeout: 30000 }).catch(fail);
    await settled();
    assert.ok(await page.locator('#map path.road').count() >= 7, 'the roads are drawn');
    assert.deepEqual(await page.evaluate(() => ['#sitesButton', '#saveSitesButton'].map((id) => Boolean(document.querySelector(`#stepNetwork ${id}`)))), [true, true]);
    assert.equal(await page.isVisible('#sitesButton'), true);
    assert.deepEqual((await page.locator('#map text.place').allTextContents()).sort(), ['Cedarton', 'Dunmore', 'Elmwick']);
    assert.equal(await page.locator('#map .site').count(), 0, 'nothing is suggested until asked for');
    assert.match(await page.textContent('#coverageSummary'), /Roads.*km/);
    assert.equal(await page.isDisabled('#buildButton'), true);
    // A newcomer sees the steps to take, not errors for what they have not had the chance to do yet.
    assert.equal(await page.locator('#networkStatus .checklist li').count(), 3);
    assert.equal(await page.locator('#networkStatus .notice.error').count(), 0);
    assert.match(await page.getAttribute('#buildButton', 'title'), /^Not yet: Place a supplier or a port/);

    // 2. A network placed from the palette: two suppliers, two warehouses, four stores, a dark store and a customer area.
    const placements = [
        ['supplier', { lat: -29.72, lon: -19.88 }], ['supplier', { lat: -29.72, lon: -19.52 }],
        ['warehouse', { lat: -29.9, lon: -19.7 }], ['warehouse', { lat: -29.76, lon: -19.5 }],
        ['store', { lat: -29.95, lon: -19.72 }], ['store', { lat: -29.85, lon: -19.69 }], ['store', { lat: -29.82, lon: -19.88 }], ['store', { lat: -29.9, lon: -19.53 }],
        ['darkStore', { lat: -29.8, lon: -19.56 }], ['customerArea', { lat: -29.75, lon: -19.62 }]
    ];
    for (const [role, point] of placements) {
        if (!(await page.locator(`[data-add="${role}"].active`).count())) await page.click(`[data-add="${role}"]`);
        await clickAt(point);
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.isHidden('#mapHint'), true, 'Escape leaves add mode');
    const placed = await pins();
    assert.deepEqual(placed.map((pin) => pin.role), placements.map(([role]) => role));
    assert.deepEqual(placed.map((pin) => pin.name).slice(0, 5), ['Supplier 1', 'Supplier 2', 'Warehouse 1', 'Warehouse 2', 'Store 1']);
    for (const [index, pin] of placed.entries()) assert.ok(Math.abs(pin.lat - placements[index][1].lat) < 0.002 && Math.abs(pin.lon - placements[index][1].lon) < 0.002, `${pin.name} is where it was placed`);
    assert.equal(await page.locator('#map .site.pin').count(), placements.length);
    let suggested = await links();
    const demand = placed.filter((pin) => ['store', 'darkStore', 'customerArea'].includes(pin.role));
    for (const pin of demand) assert.equal(suggested.filter((link) => link.to === pin.id).length, 1, `${pin.name} has one warehouse`);
    assert.equal(suggested.length, demand.length + 4, 'every supplier to every warehouse in a small network');
    assert.ok(suggested.every((link) => link.basis === 'suggested' && link.routed));
    assert.equal(await page.locator('#map path.link.suggested').count(), suggested.length);
    assert.equal(await page.textContent('#networkStatus'), '', 'nothing stops a build');
    assert.equal(await page.isDisabled('#buildButton'), false);
    assert.match(await page.textContent('#stepNetworkSummary'), /2 sources · 2 warehouses · 6 demand · 10 links/);
    // Kept with the project already, though nothing is built: closing the window now would lose nothing.
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert.equal(host.session?.version, 2);
    assert.equal(host.session.pins.length, placements.length, 'the network placed, kept before any build');
    assert.equal(host.session.built, null);
    noErrors();

    // 3. A pin's card: a store renamed and given its own demand.
    await clickAt(placements[4][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) #pinName');
    await page.fill('#pinName', 'Harbour shop');
    await page.dispatchEvent('#pinName', 'change');
    await page.fill('#field-demand', '20');
    await page.dispatchEvent('#field-demand', 'change');
    assert.equal((await pins())[4].name, 'Harbour shop');
    assert.equal(await page.textContent('#selectionCard .field .basis'), 'yours');
    assert.match(await page.textContent('#pinList'), /Harbour shop.*20 pallets a day/s);
    assert.match(await page.textContent('#selectionCard .road'), /On the roads/);

    // 3b. Beside the selected site on the map: its name, to rename it there, and Delete, which can be undone.
    await clickAt(placements[9][1]);
    await page.waitForSelector('#pinPopover:not([hidden])');
    // Beside the site, not somewhere else on the map.
    const popoverBox = await page.locator('#pinPopover').boundingBox();
    const sitePoint = await screenOf(placements[9][1]);
    // Within 40 pixels of the site, not over it.
    const gap = (box, point) => Math.hypot(Math.max(box.x - point.x, 0, point.x - box.x - box.width), Math.max(box.y - point.y, 0, point.y - box.y - box.height));
    assert.ok(gap(popoverBox, sitePoint) > 5 && gap(popoverBox, sitePoint) < 40, `the popover at ${JSON.stringify(popoverBox)} is beside the site at ${JSON.stringify(sitePoint)}`);
    // Nor over another site: beside each pin in turn, it covers none of the others.
    for (const [index, [, point]] of placements.entries()) {
        await clickAt(point);
        await page.waitForSelector('#pinPopover:not([hidden])');
        const box = await page.locator('#pinPopover').boundingBox();
        for (const [other, [, otherPoint]] of placements.entries()) {
            if (other === index) continue;
            const at = await screenOf(otherPoint);
            assert.ok(gap(box, at) > 0, `beside pin ${index + 1}, the popover at ${JSON.stringify(box)} covers pin ${other + 1} at ${JSON.stringify(at)}`);
        }
    }
    await clickAt(placements[9][1]);
    await page.waitForSelector('#pinPopover:not([hidden])');
    assert.equal(await page.inputValue('#popoverName'), 'Customer area 1');
    assert.equal(await page.textContent('#popoverRole'), 'Customer area');
    await page.fill('#popoverName', 'Hill suburbs');
    await page.press('#popoverName', 'Enter');
    assert.equal((await pins())[9].name, 'Hill suburbs');
    assert.equal(await page.inputValue('#pinName'), 'Hill suburbs', 'the card follows');
    const linksBefore = await links();
    await page.click('#popoverDelete');
    assert.equal((await pins()).length, placements.length - 1);
    assert.equal(await page.isHidden('#pinPopover'), true);
    assert.match(await page.textContent('#undoText'), /^Deleted Hill suburbs\.$/);
    await page.click('#undoButton');
    assert.deepEqual((await pins()).map((pin) => pin.name), placed.map((pin, index) => (index === 4 ? 'Harbour shop' : index === 9 ? 'Hill suburbs' : pin.name)));
    assert.deepEqual(await links(), linksBefore, 'its links come back too');
    // A double click on a site puts its name up for renaming; the Delete key deletes it too.
    const { x: dx, y: dy } = await screenOf(placements[8][1]);
    await page.mouse.dblclick(dx, dy);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'popoverName');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    assert.equal((await pins()).length, placements.length - 1);
    await page.click('#undoButton');
    assert.equal((await pins()).length, placements.length);
    noErrors();

    // 3c. The same things three ways: a button or menu for a newcomer, a drag or a right click, and the keyboard.
    const count = async () => (await pins()).length;
    // Keys 1 to 6 choose a role to place, as the palette's buttons do, and say so.
    await page.keyboard.press('4');
    assert.equal(await page.locator('[data-add="store"].active').count(), 1);
    assert.match(await page.textContent('#mapHint'), /place a store, as many as you like/);
    await clickAt({ lat: -29.93, lon: -19.6 });
    await page.keyboard.press('4');
    assert.equal(await page.locator('[data-add].active').count(), 0, 'the same key again stops');
    assert.equal(await count(), placements.length + 1);
    // Undo and redo from the keyboard and from the buttons above the map, each saying what it undid.
    await page.keyboard.press('Control+z');
    assert.equal(await count(), placements.length);
    assert.match(await page.textContent('#undoText'), /^Undone: placing a store\.$/);
    assert.equal(await page.isDisabled('#redoButtonTool'), false);
    await page.click('#redoButtonTool');
    assert.equal(await count(), placements.length + 1);
    await page.click('#undoButtonTool');
    assert.equal(await count(), placements.length);
    // Shift-click to select several sites, then Delete removes them all, as one step to undo.
    const before3c = await pins();
    await clickAt(placements[6][1]);
    await clickAt(placements[7][1], ['Shift']);
    assert.match(await page.textContent('#selectionCard h3'), /^2 sites selected$/);
    await page.keyboard.press('Delete');
    assert.equal(await count(), placements.length - 2);
    assert.match(await page.textContent('#undoText'), /^Deleted 2 sites\.$/);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await pins(), before3c);
    // A box drawn with Shift selects the sites in it; the arrow keys move them together, as one step.
    const corner = await screenOf({ lat: -29.80, lon: -19.92 });
    const opposite = await screenOf({ lat: -29.97, lon: -19.695 });
    await dragBetween(corner, opposite, { shift: true });
    const boxed = await stateOf(() => window.logisticsToolboxState.selection.map((item) => item.id));
    const inBox = before3c.filter((pin) => pin.lat <= -29.80 && pin.lat >= -29.97 && pin.lon >= -19.92 && pin.lon <= -19.695).map((pin) => pin.id);
    assert.ok(inBox.length >= 3 && inBox.includes(placed[2].id) && inBox.includes(placed[6].id));
    assert.deepEqual(boxed.sort(), inBox.sort(), 'the sites in the box, and no others');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    const nudged = await pins();
    for (const id of boxed) assert.ok(nudged.find((pin) => pin.id === id).lat > before3c.find((pin) => pin.id === id).lat, 'moved north');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await pins(), before3c, 'two nudges, one step');
    // Duplicate: copies with the user's own figures, named apart, selected to be moved.
    await clickAt(placements[4][1]);
    await page.keyboard.press('Control+d');
    const copy = (await pins()).at(-1);
    assert.equal(copy.name, 'Harbour shop (2)');
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins.at(-1).fields.demand.value), 20);
    await page.keyboard.press('Control+z');
    // The right-click menu: on the map, place a site there; on a site, change what it is, link it, delete it.
    await page.keyboard.press('Escape');
    const spot = { lat: -29.93, lon: -19.6 };
    const at = await screenOf(spot);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await page.waitForSelector('#contextMenu:not([hidden])');
    assert.match(await page.textContent('#contextMenu'), /Place a supplier here1.*Place a customer area here6.*Fit the map to the networkF/s);
    await page.click('#contextMenu button:has-text("Place a dark store here")');
    const placedByMenu = (await pins()).at(-1);
    assert.equal(placedByMenu.role, 'darkStore');
    assert.ok(Math.abs(placedByMenu.lat - spot.lat) < 0.002);
    const menuAt = await screenOf(placedByMenu);
    await page.mouse.click(menuAt.x, menuAt.y, { button: 'right' });
    assert.match(await page.textContent('#contextMenu'), /RenameEnter.*Link it to another site…L.*Make it a store.*Duplicate.*DeleteDelete/s);
    await page.click('#contextMenu button:has-text("Make it a store")');
    assert.equal((await pins()).at(-1).role, 'store');
    // Link it to another site...: the next site clicked. (Warehouse 2 to this store, from the warehouse's menu.)
    const w2 = await screenOf(placements[3][1]);
    await page.mouse.click(w2.x, w2.y, { button: 'right' });
    await page.click('#contextMenu button:has-text("Link it to another site")');
    assert.match(await page.textContent('#mapHint'), /Click the site to link Warehouse 2 to/);
    await page.mouse.click(menuAt.x, menuAt.y);
    assert.ok((await links()).some((link) => link.from === placed[3].id && link.to === placedByMenu.id && link.basis === 'user'));
    // A link that cannot be is refused on the map, where the user is looking.
    await page.mouse.click(menuAt.x, menuAt.y);
    await page.keyboard.press('l');
    await page.mouse.click(w2.x, w2.y);
    assert.match(await page.textContent('#undoText'), /supplies nothing: a store is at the end of the network/);
    // The card: what supplies a site, to add to and take from, for those who prefer a list to a drag.
    await page.mouse.click(menuAt.x, menuAt.y);
    assert.match(await page.textContent('#selectionCard .links'), /Supplied from.*Warehouse 2/s);
    await page.click(`#selectionCard [data-remove-link="${placed[3].id}>${placedByMenu.id}"]`);
    assert.ok(!(await links()).some((link) => link.from === placed[3].id && link.to === placedByMenu.id));
    await page.selectOption('#selectionCard [data-add-link="in"]', placed[3].id);
    assert.ok((await links()).some((link) => link.from === placed[3].id && link.to === placedByMenu.id && link.basis === 'user'));
    // Delete from the menu; then everything since the menu's first placing undone, step by step.
    await page.mouse.click(menuAt.x, menuAt.y, { button: 'right' });
    await page.click('#contextMenu button.danger');
    // Placed, made a store, linked, a link removed and added, deleted: six steps.
    for (let step = 0; step < 6; step += 1) await page.keyboard.press('Control+z');
    assert.deepEqual(await pins(), before3c);
    // The shortcuts, listed under ?, and closed with Escape.
    await page.keyboard.press('?');
    assert.equal(await page.isVisible('#shortcuts'), true);
    assert.match(await page.textContent('#shortcutList'), /Delete or Backspace.*Delete what is selected/s);
    // On Windows and Linux (this browser), Ctrl, and no Mac symbols anywhere.
    assert.match(await page.textContent('#shortcutList'), /Ctrl\+Z.*Ctrl\+Y or Ctrl\+Shift\+Z/s);
    assert.ok(!/[⌘⌫⇧]/.test(await page.textContent('#shortcutList')));
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#shortcuts'), false);
    await page.keyboard.press('Escape');
    noErrors();

    // 4. Moving a store re-routes its own link and no other, in well under a second.
    const before = await linkPaths();
    const store = await screenOf(placements[5][1]);
    await dragBetween(store, { x: store.x + 25, y: store.y - 20 });
    const after = await linkPaths();
    const moved = (await pins())[5];
    const changed = Object.keys(after).filter((id) => after[id] !== before[id]);
    assert.deepEqual(changed, suggested.filter((link) => link.to === moved.id).map((link) => link.id), 'only the moved store\'s link');
    const routing = await stateOf(() => window.logisticsToolboxState.lastRouted);
    assert.equal(routing.legs, 1);
    assert.ok(routing.milliseconds < 1000, `re-routing took ${routing.milliseconds} ms`);

    // 5. A link drawn from the second warehouse's handle to Store 1 (served from the first): both are the user's now.
    const [warehouse1, warehouse2] = placed.filter((pin) => pin.role === 'warehouse');
    const store1 = placed[6];
    await clickAt(placements[3][1]);
    await page.waitForSelector('#map .linkHandle');
    const handle = await page.locator('#map .linkHandle').boundingBox();
    await dragBetween({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, await screenOf(placements[6][1]));
    const into = (await links()).filter((link) => link.to === store1.id);
    assert.deepEqual(into.map((link) => link.from).sort(), [warehouse1.id, warehouse2.id].sort());
    assert.ok(into.every((link) => link.basis === 'user'));
    assert.equal(await page.locator('#map path.link.drawn').count(), 2);
    // A store cannot supply a warehouse: the link is refused, and the window says why.
    await dragBetween(await screenOf(placements[7][1]), await screenOf(placements[2][1]), { shift: true });
    assert.match(await page.textContent('#networkStatus'), /supplies nothing: a store is at the end of the network/);
    assert.ok(!(await links()).some((link) => link.from === placed[7].id), 'no link from a store');

    // 6. A suggested link deleted: not suggested again, and the store it served says it has no warehouse.
    const darkStore = placed[8];
    const darkLink = (await links()).find((link) => link.to === darkStore.id);
    await page.evaluate((id) => {
        const hit = document.querySelector(`#map path.linkHit[data-link="${CSS.escape(id)}"]`);
        const box = hit.getBBox();
        const point = document.querySelector('#map').createSVGPoint();
        // The middle of the link, on screen.
        const length = hit.getTotalLength();
        const middle = hit.getPointAtLength(length / 2);
        point.x = middle.x;
        point.y = middle.y;
        const screen = point.matrixTransform(document.querySelector('#map').getScreenCTM());
        window.linkMiddle = { x: screen.x, y: screen.y, box };
    }, darkLink.id);
    const middle = await page.evaluate(() => window.linkMiddle);
    await page.mouse.click(middle.x, middle.y);
    await page.waitForSelector('#selectionCard:not([hidden]) #deleteLink');
    assert.match(await page.textContent('#selectionCard h3'), /→ Dark store 1/);
    await page.click('#deleteLink');
    assert.ok(!(await links()).some((link) => link.to === darkStore.id), 'not suggested again');
    assert.match(await page.textContent('#networkStatus'), /Dark store 1 has no warehouse linked to it/);
    assert.equal(await page.isDisabled('#buildButton'), true);
    // Drawn again by the user, from the second warehouse.
    await clickAt(placements[3][1]);
    const handle2 = await page.locator('#map .linkHandle').boundingBox();
    await dragBetween({ x: handle2.x + handle2.width / 2, y: handle2.y + handle2.height / 2 }, await screenOf(placements[8][1]));
    assert.equal(await page.textContent('#networkStatus'), '');
    noErrors();

    // 6b. Stock and vehicles: a warehouse's room on its card; the vehicle catalogue; a link's vehicles chosen on its card,
    // from its menu and with V, each undone as one step; a type kept off stores refused on a link to one.
    await clickAt(placements[2][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) #field-capacity');
    assert.equal(await page.getAttribute('#field-capacity', 'placeholder'), 'no limit');
    await page.fill('#field-capacity', '400');
    await page.dispatchEvent('#field-capacity', 'change');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins[2].fields.capacity), { value: 400, basis: 'user' });
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins[2].fields.cover), { value: 3, basis: 'assumed' });
    await page.click('#vehicles summary');
    assert.deepEqual(await page.$$eval('#vehicleList [data-vehicle-name]', (inputs) => inputs.map((input) => input.value)), ['Heavy truck', 'Medium truck', 'Small truck', 'Mini-van', 'Refrigerated truck']);
    const vanCapacity = '#vehicleList [data-type="miniVan"] [data-vehicle-field="capacity"]';
    await page.fill(vanCapacity, '2.5');
    await page.dispatchEvent(vanCapacity, 'change');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.vehicles.find((type) => type.id === 'miniVan').fields.capacity), { value: 2.5, basis: 'user' });
    assert.equal(await page.textContent('#vehicleList [data-type="miniVan"] .field .basis'), 'yours');
    await page.click('#addVehicleButton');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.vehicles.map((type) => type.name)), ['Heavy truck', 'Medium truck', 'Small truck', 'Mini-van', 'Refrigerated truck', 'Vehicle 1']);
    await page.click('#undoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.vehicles.length), 5, 'adding a type undone');
    // Harbour shop's link, from its card: medium trucks until another is chosen; heavy trucks may not go to a store.
    const harbourLink = (await links()).find((link) => link.to === placed[4].id);
    await clickAt(placements[4][1]);
    await page.click(`#selectionCard [data-select-link="${harbourLink.id}"]`);
    await page.waitForSelector('#selectionCard [data-link-vehicle="0"]');
    assert.equal(await page.inputValue('#selectionCard [data-link-vehicle="0"]'), 'mediumTruck');
    assert.equal(await page.isDisabled('#selectionCard [data-link-vehicle="0"] option[value="heavyTruck"]'), true);
    await page.selectOption('#selectionCard [data-link-vehicle="0"]', 'smallTruck');
    const harbourVehicles = () => page.evaluate((id) => window.logisticsToolboxState.links.find((link) => link.id === id).vehicles, harbourLink.id);
    assert.deepEqual(await harbourVehicles(), [{ type: 'smallTruck', fleet: null }]);
    await page.click('#selectionCard #addLinkVehicle');
    await page.fill('#selectionCard [data-link-fleet="1"]', '3');
    await page.dispatchEvent('#selectionCard [data-link-fleet="1"]', 'change');
    assert.deepEqual(await harbourVehicles(), [{ type: 'smallTruck', fleet: null }, { type: 'mediumTruck', fleet: 3 }]);
    await page.click('#selectionCard [data-link-vehicle-remove]');
    assert.deepEqual(await harbourVehicles(), [{ type: 'smallTruck', fleet: null }]);
    // From its menu on the map: every type that may deliver to a store, and not the one it has.
    const linkPoint = (id) => page.evaluate((linkId) => {
        const path = document.querySelector(`#map path.link[data-link="${CSS.escape(linkId)}"]`);
        const point = path.getPointAtLength(path.getTotalLength() * 0.4).matrixTransform(path.getScreenCTM());
        return { x: point.x, y: point.y };
    }, id);
    // (Nothing selected first, so the popover beside the selection is not over the link.)
    await page.keyboard.press('Escape');
    const onLink = await linkPoint(harbourLink.id);
    await page.mouse.click(onLink.x, onLink.y, { button: 'right' });
    await page.waitForSelector('#contextMenu:not([hidden])');
    const linkMenu = await page.textContent('#contextMenu');
    assert.match(linkMenu, /Carry it by medium truckV.*Carry it by mini-vanV/s);
    assert.ok(!/heavy truck|small truck/.test(linkMenu), linkMenu);
    await page.click('#contextMenu button:has-text("Carry it by mini-van")');
    assert.deepEqual(await harbourVehicles(), [{ type: 'miniVan', fleet: null }]);
    // With V: the next type that may take it, round the catalogue.
    await page.keyboard.press('v');
    assert.deepEqual(await harbourVehicles(), [{ type: 'refrigeratedTruck', fleet: null }]);
    assert.match(await page.textContent('#undoText'), /carried by refrigerated trucks/);
    await page.keyboard.press('v');
    assert.deepEqual(await harbourVehicles(), [{ type: 'mediumTruck', fleet: null }]);
    assert.match(await page.textContent('#undoText'), /carried by medium trucks/);
    // Medium trucks kept off stores: the link to Harbour shop cannot be built, and says why.
    await page.uncheck('#vehicleList [data-type="mediumTruck"] [data-vehicle-stores]');
    assert.match(await page.textContent('#networkStatus'), /Medium truck may not deliver to stores: choose another vehicle for Warehouse 1 → Harbour shop\./);
    assert.equal(await page.isDisabled('#buildButton'), true);
    await page.click('#undoButtonTool');
    assert.ok(!/may not deliver/.test(await page.textContent('#networkStatus')));
    // Undo, step by step: V twice, the menu, the type taken off, the fleet, the type added, the type chosen.
    for (let step = 0; step < 7; step += 1) await page.click('#undoButtonTool');
    assert.equal(await harbourVehicles(), undefined, 'back to its kind\'s vehicles');
    await page.click('#redoButtonTool');
    assert.deepEqual(await harbourVehicles(), [{ type: 'smallTruck', fleet: null }]);
    await page.keyboard.press('Escape');
    noErrors();

    // 6b2. Product categories: the three a network starts with, in the list and on a site's card. A store given a mix of
    // its own and back to the usual shares, a supplier a lead time for one category, a category's figure changed and a
    // category added, each undone as a step; and with no refrigerated vehicle type, the chilled goods cannot go, said so.
    await page.click('#categories summary');
    assert.deepEqual(await page.$$eval('#categoryList [data-category-name]', (inputs) => inputs.map((input) => input.value)), ['Ambient', 'Chilled', 'Frozen']);
    assert.equal(await page.textContent('#categoriesSummary'), 'Ambient, Chilled, Frozen');
    assert.deepEqual(await page.$$eval('#categoryList [data-category-chilled]', (boxes) => boxes.map((box) => box.checked)), [false, true, true]);
    const change = async (selector, value) => { await page.fill(selector, value); await page.dispatchEvent(selector, 'change'); };
    const mixOfPin = (index) => page.evaluate((at) => window.logisticsToolboxState.pins[at].mix ?? null, index);
    await clickAt(placements[4][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) .mix');
    assert.match(await page.textContent('#selectionCard .mix'), /Of what it sells\s+usual shares, assumed/);
    assert.deepEqual([await page.inputValue('#mix-ambient'), await page.inputValue('#mix-chilled'), await page.inputValue('#mix-frozen')], ['60', '25', '15']);
    assert.equal(await page.locator('#selectionCard [data-lead]').count(), 0, 'a store has no lead times');
    await change('#mix-frozen', '0');
    assert.deepEqual(await mixOfPin(4), { ambient: 60, chilled: 25, frozen: 0 });
    assert.match(await page.textContent('#selectionCard .mix'), /your mix/);
    await page.click('#selectionCard #clearMix');
    assert.equal(await mixOfPin(4), null, 'back to the usual shares');
    await page.click('#undoButtonTool');
    assert.deepEqual(await mixOfPin(4), { ambient: 60, chilled: 25, frozen: 0 }, 'the usual shares undone');
    await page.click('#undoButtonTool');
    assert.equal(await mixOfPin(4), null, 'the mix undone');
    // A site carries at least one category: the last one cannot be taken off.
    await clickAt(placements[4][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) #mix-ambient');
    await change('#mix-ambient', '0');
    await change('#mix-chilled', '0');
    await change('#mix-frozen', '0');
    assert.deepEqual(await mixOfPin(4), { ambient: 0, chilled: 0, frozen: 15 }, 'the last category stays');
    for (let step = 0; step < 3 && await mixOfPin(4); step += 1) await page.click('#undoButtonTool');
    assert.equal(await mixOfPin(4), null);
    // A supplier's lead time for one category: its own; the others take their category's.
    await clickAt(placements[0][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) [data-lead="chilled"]');
    assert.equal(await page.getAttribute('#selectionCard [data-lead="chilled"]', 'placeholder'), '1');
    await change('#selectionCard [data-lead="chilled"]', '0.5');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins[0].leadDays), { chilled: 0.5 });
    await page.click('#undoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins[0].leadDays ?? null), null, 'the lead time undone');
    await page.keyboard.press('Escape');
    // In the list: a figure changed is yours; a category added, and undone.
    await change('#categoryList [data-category="frozen"] [data-category-field="leadDays"]', '7');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.categories[2].fields.leadDays), { value: 7, basis: 'user' });
    // How long its goods keep: ten days for chilled goods, assumed; the others keep until a figure is given, and undone.
    const shelf = (id) => `#categoryList [data-category="${id}"] [data-category-field="shelfDays"]`;
    assert.deepEqual([await page.inputValue(shelf('ambient')), await page.inputValue(shelf('chilled')), await page.getAttribute(shelf('ambient'), 'placeholder')], ['', '10', 'they keep']);
    await change(shelf('frozen'), '90');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.categories[2].fields.shelfDays), { value: 90, basis: 'user' });
    await page.click('#undoButtonTool');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.categories[2].fields.shelfDays), { value: null, basis: null }, 'the shelf life undone');
    // What a pallet of it is worth: chilled goods 2,500, kept for the build; the others each store's own.
    const worth = (id) => `#categoryList [data-category="${id}"] [data-category-field="saleValue"]`;
    assert.equal(await page.inputValue(worth('chilled')), '');
    await change(worth('chilled'), '2500');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.categories[1].fields.saleValue), { value: 2500, basis: 'user' });
    // What money is in: the user's word, written beside every sum, undone as any change is, and kept with the session.
    assert.equal(await page.textContent('#moneySummary'), 'no currency given');
    await page.evaluate(() => { document.querySelector('#money').open = true; });
    await change('#currencyInput', ' INR ');
    assert.deepEqual([await stateOf(() => window.logisticsToolboxState.currency), await page.textContent('#moneySummary')], ['INR', 'in INR']);
    await page.click('#undoButtonTool');
    assert.deepEqual([await stateOf(() => window.logisticsToolboxState.currency), await page.inputValue('#currencyInput'), await page.textContent('#moneySummary')], ['', '', 'no currency given']);
    await page.click('#redoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.currency), 'INR');
    for (let waited = 0; waited < 50 && host.session?.currency !== 'INR'; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(host.session.currency, 'INR');
    // Exchange rates: the ECB's reference rates fetched when asked (that one request, set aside so the sample region still
    // fetches nothing), one line for them all; the results may then be shown in any currency they reach, the rate said
    // once; undone as any change is, and kept with the session.
    const ratesAskedFrom = host.requests.length;
    await page.click('#fetchRatesButton');
    await page.waitForSelector('#ratesStatus .notice.ok', { timeout: 10000 }).catch(async (error) => fail(new Error(`${error.message}\n${await page.textContent('#ratesStatus')}`)));
    assert.deepEqual(host.requests.splice(ratesAskedFrom), ['https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml']);
    assert.match(await page.textContent('#rateList'), /The ECB's reference rates of 11 Dec 2026: one euro in 29 currencies/);
    assert.equal(await page.locator('#showInSelect option').count(), 30, 'the network\'s money and the 29 others the rates reach');
    await page.selectOption('#showInSelect', 'USD');
    assert.equal(await page.textContent('#moneyNote'), 'Money is shown in USD, converted from INR at 92.43 INR a USD (the ECB\'s reference rates of 11 Dec 2026, through EUR): hover over a sum for it in INR.');
    assert.equal(await page.textContent('#moneySummary'), 'in INR, shown in USD');
    await page.click('#undoButtonTool');
    assert.deepEqual([await stateOf(() => window.logisticsToolboxState.showIn), await page.inputValue('#showInSelect'), await page.textContent('#moneyNote')], ['', '', '']);
    await page.click('#redoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.showIn), 'USD');
    // A rate of the user's: a row to fill in, preferred to the ECB's chain.
    await page.click('#addRateButton');
    await change('#rateList li[data-rate] [data-rate-field="rate"]', '90');
    assert.match(await page.textContent('#moneyNote'), /at 90 INR a USD \(your rate of /);
    await page.click('#rateList li[data-rate] [data-rate-delete]');
    assert.match(await page.textContent('#moneyNote'), /at 92\.43 INR a USD/);
    for (let waited = 0; waited < 50 && host.session?.rates?.length !== 29; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual([host.session.rates.length, host.session.showIn], [29, 'USD']);
    await fitsPanel('the exchange rates');
    // Back in the network's money for what follows; the rates stay.
    await page.selectOption('#showInSelect', '');
    await page.click('#addCategoryButton');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.categories.map((category) => category.name)), ['Ambient', 'Chilled', 'Frozen', 'Category 1']);
    await page.click('#undoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.categories.length), 3, 'adding a category undone');
    // No refrigerated vehicle: the chilled and frozen goods have nothing to go by.
    await page.uncheck('#vehicleList [data-type="refrigeratedTruck"] [data-vehicle-cold]');
    assert.match(await page.textContent('#networkStatus'), /Chilled and Frozen need a refrigerated vehicle, and no vehicle type is one\. Tick Refrigerated on a vehicle type, or add one\./);
    assert.equal(await page.isDisabled('#buildButton'), true);
    await page.click('#undoButtonTool');
    assert.ok(!/refrigerated/.test(await page.textContent('#networkStatus')));
    noErrors();

    // 6b3. A link between two warehouses, from the first's card: a standing link at first, with a share to give; a
    // backup from its card or its menu; kept with the session; and undone, the network is as it was.
    const linksBeforeTransfer = (await links()).length;
    await clickAt(placements[2][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) [data-add-link="out"]');
    await page.selectOption('#selectionCard [data-add-link="out"]', placed[3].id);
    const between = (await links()).find((link) => link.from === placed[2].id && link.to === placed[3].id);
    assert.ok(between && between.basis === 'user', 'one warehouse may restock another');
    assert.ok(!/later version/.test(await page.textContent('#networkStatus')));
    await page.click(`#selectionCard [data-select-link="${between.id}"]`);
    await page.waitForSelector('#selectionCard #linkBackup');
    assert.equal(await page.isChecked('#linkBackup'), false);
    assert.equal(await page.getAttribute('#linkShare', 'placeholder'), 'an even share');
    assert.equal(await page.inputValue('#selectionCard [data-link-vehicle="0"]'), 'heavyTruck', 'between warehouses, heavy trucks');
    const betweenNow = () => page.evaluate((id) => { const link = window.logisticsToolboxState.links.find((item) => item.id === id); return link ? { backup: link.backup ?? false, share: link.share ?? null } : null; }, between.id);
    await change('#linkShare', '40');
    assert.deepEqual(await betweenNow(), { backup: false, share: 40 });
    await page.check('#linkBackup');
    assert.deepEqual(await betweenNow(), { backup: true, share: null }, 'a backup has no share: it carries nothing');
    assert.equal(await page.locator('#linkShare').count(), 0);
    // From its menu: a standing link again, and back. In this small region it shares every road it runs along with
    // other links, drawn over it: selected (as it is, from the card), the menu under the pointer is still its own.
    const onBetween = await linkPoint(between.id);
    await page.mouse.click(onBetween.x, onBetween.y, { button: 'right' });
    await page.waitForSelector('#contextMenu:not([hidden])');
    await page.click('#contextMenu button:has-text("Make it a standing link")');
    assert.deepEqual(await betweenNow(), { backup: false, share: null });
    await page.click('#undoButtonTool');
    assert.deepEqual(await betweenNow(), { backup: true, share: null });
    for (let waited = 0; waited < 50 && !host.session?.links?.some((link) => link.id === between.id && link.backup); waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(host.session.links.some((link) => link.id === between.id && link.backup), 'the backup is kept with the session');
    // Undone, step by step: the backup, the share, the link.
    for (let step = 0; step < 3; step += 1) await page.click('#undoButtonTool');
    assert.equal((await links()).length, linksBeforeTransfer, 'the link undone');
    await page.keyboard.press('Escape');
    noErrors();

    // 6b4. The hours a site keeps, on its card: a store's opening hours and the hours it receives (it dispatches
    // nothing), a figure and a day at a time; hours that cannot be kept stop the build with the reason; and undone.
    await clickAt(placements[4][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) .hours');
    assert.deepEqual(await page.$$eval('#selectionCard .hours .hoursKind', (items) => items.map((item) => item.textContent)), ['Open', 'Receives']);
    assert.deepEqual(await page.$$eval('#selectionCard .hours .basis', (items) => items.map((item) => item.textContent)), ['round the clock', 'round the clock']);
    const hoursOf = () => stateOf(() => window.logisticsToolboxState.pins[4].hours ?? null);
    await change('#selectionCard [data-hours="open"][data-end="from"]', '8');
    await change('#selectionCard [data-hours="open"][data-end="to"]', '22');
    await page.uncheck('#selectionCard [data-hours-day="open"][data-day="6"]');
    assert.deepEqual(await hoursOf(), { open: { from: 8, to: 22, days: [true, true, true, true, true, true, false] } });
    assert.equal(await page.textContent('#selectionCard .hours .basis'), '8:00 to 22:00, Monday to Saturday');
    await change('#selectionCard [data-hours="receive"][data-end="to"]', '9');
    assert.deepEqual((await hoursOf()).receive, { from: 0, to: 9, days: Array(7).fill(true) });
    assert.ok(!/second hour/.test(await page.textContent('#networkStatus')));
    // Past midnight is a night's hours; the same hour twice is none, and stops the build with the reason.
    await change('#selectionCard [data-hours="open"][data-end="to"]', '6');
    assert.equal(await page.textContent('#selectionCard .hours .basis'), '8:00 to 6:00 the next morning, Monday to Saturday');
    assert.ok(!/two different hours/.test(await page.textContent('#networkStatus')));
    await change('#selectionCard [data-hours="open"][data-end="to"]', '8');
    assert.match(await page.textContent('#networkStatus'), /Harbour shop is open from 8:00 to 8:00: give two different hours/);
    assert.equal(await page.isDisabled('#buildButton'), true);
    for (let step = 0; step < 8 && await hoursOf(); step += 1) await page.click('#undoButtonTool');
    assert.equal(await hoursOf(), null, 'the hours undone');
    assert.ok(!/two different hours/.test(await page.textContent('#networkStatus')));
    // A vehicle type keeps hours too, in the Vehicles list: mini-vans by day, undone.
    const vanHours = () => stateOf(() => window.logisticsToolboxState.vehicles.find((type) => type.id === 'miniVan').hours ?? null);
    assert.equal(await page.textContent('#vehicleList [data-type="miniVan"] .vehicleHours .basis'), 'round the clock');
    await change('#vehicleList [data-type="miniVan"] [data-vehicle-hours="from"]', '8');
    await change('#vehicleList [data-type="miniVan"] [data-vehicle-hours="to"]', '20');
    await page.uncheck('#vehicleList [data-type="miniVan"] [data-vehicle-day="6"]');
    assert.deepEqual(await vanHours(), { from: 8, to: 20, days: [true, true, true, true, true, true, false] });
    assert.equal(await page.textContent('#vehicleList [data-type="miniVan"] .vehicleHours .basis'), '8:00 to 20:00, Monday to Saturday');
    for (let step = 0; step < 6 && await vanHours(); step += 1) await page.click('#undoButtonTool');
    assert.equal(await vanHours(), null, 'the vehicle\'s hours undone');
    // A warehouse receives and dispatches; a supplier dispatches; a customer area keeps no hours.
    await clickAt(placements[2][1]);
    await page.waitForSelector('#selectionCard:not([hidden]) .hours');
    assert.deepEqual(await page.$$eval('#selectionCard .hours .hoursKind', (items) => items.map((item) => item.textContent)), ['Receives', 'Dispatches']);
    await page.keyboard.press('Escape');
    noErrors();

    // 6b5. Holidays and peaks, in their list: an event added, named, dated and given its effect on a category's demand,
    // its suppliers closed; one that cannot be stops the build with the reason; and undone, the calendar is empty.
    await page.click('#holidays summary');
    assert.equal(await page.textContent('#holidaysSummary'), 'none');
    await page.click('#addHolidayButton');
    const event = () => stateOf(() => window.logisticsToolboxState.holidays[0] ?? null);
    assert.deepEqual([(await event()).name, (await event()).day, (await event()).days], ['Holiday 1', 14, 1]);
    await change('#holidayList [data-holiday-field="day"]', '20');
    await change('#holidayList [data-holiday-field="days"]', '3');
    await change('#holidayList [data-holiday-demand="chilled"]', '100');
    await change('#holidayList [data-holiday-field="beforeDays"]', '2');
    await change('#holidayList [data-holiday-field="beforePercent"]', '30');
    await page.check('#holidayList [data-holiday-suppliers]');
    const made = await event();
    assert.deepEqual([made.day, made.days, made.demand, made.beforeDays, made.beforePercent, made.suppliersClosed], [20, 3, { chilled: 100 }, 2, 30, true]);
    assert.equal(await page.textContent('#holidayList .detail'), 'Holiday 1 (day 20 for 3 days): Chilled demand +100%; the 2 days before +30%; suppliers do not dispatch');
    assert.equal(await page.textContent('#holidaysSummary'), 'Holiday 1');
    await change('#holidayList [data-holiday-field="days"]', '0');
    assert.match(await page.textContent('#networkStatus'), /Holiday 1: it lasts a day or more\./);
    assert.match(await page.textContent('#holidayList .notice.error'), /it lasts a day or more/);
    assert.equal(await page.isDisabled('#buildButton'), true);
    for (let step = 0; step < 10 && await event(); step += 1) await page.click('#undoButtonTool');
    assert.equal(await event(), null, 'the holiday undone');
    assert.ok(!/Holiday/.test(await page.textContent('#networkStatus')));
    noErrors();

    // 6c. Travel times of the user's own: typed in the list (Enter to the next row), when it holds, read off Google Maps
    // (opened in the browser through the host), on the link's card with T, from its menu, a column pasted from a
    // spreadsheet, a time that looks wrong flagged, a calibration from them, and a file saved and loaded.
    await page.click('#travelTimes summary');
    const timeOf = (id) => page.evaluate((linkId) => window.logisticsToolboxState.links.find((link) => link.id === linkId).time ?? null, id);
    const rowIds = () => page.$$eval('#travelTable [data-time-input]', (inputs) => inputs.map((input) => input.dataset.timeInput));
    const timedIds = await rowIds();
    const vehicleLinks = await stateOf(() => window.logisticsToolboxState.links.filter((link) => {
        const role = (id) => window.logisticsToolboxState.pins.find((pin) => pin.id === id).role;
        return role(link.from) === 'warehouse' ? role(link.to) !== 'customerArea' : true;
    }).length);
    assert.equal(timedIds.length, vehicleLinks, 'a row for every link that runs on vehicles, none for a customer area');
    const timeInput = (id) => `#travelTable [data-time-input="${id}"]`;
    await page.fill(timeInput(harbourLink.id), '2:00');
    await page.press(timeInput(harbourLink.id), 'Enter');
    assert.deepEqual(await timeOf(harbourLink.id), { hours: 2, when: 'any', how: 'yours' });
    const nextRow = timedIds[timedIds.indexOf(harbourLink.id) + 1];
    if (nextRow) assert.equal(await page.evaluate(() => document.activeElement?.dataset.timeInput), nextRow, 'Enter goes to the next row');
    await page.selectOption(`#travelTable [data-time-when="${harbourLink.id}"]`, 'peak');
    assert.equal((await timeOf(harbourLink.id)).when, 'peak');
    assert.match(await page.textContent('#travelSummary'), /^1 of \d+ yours$/);
    // Read off Google Maps: the host opens its directions, checked against the hosts the add-on declares.
    const supplyLink = (await links()).find((link) => link.from === placed[0].id);
    await page.click(`#travelTable [data-directions="google"][data-for="${supplyLink.id}"]`);
    const google = new URL(host.opened.at(-1));
    assert.equal(google.hostname, 'www.google.com');
    assert.equal(google.searchParams.get('origin'), `${placed[0].lat.toFixed(6)},${placed[0].lon.toFixed(6)}`);
    assert.equal(google.searchParams.get('travelmode'), 'driving');
    await page.fill(timeInput(supplyLink.id), '1 hr 40 min');
    await page.dispatchEvent(timeInput(supplyLink.id), 'change');
    const read = await timeOf(supplyLink.id);
    assert.deepEqual([Number(read.hours.toFixed(4)), read.how, read.checkedOn], [1.6667, 'google', new Date().toISOString().slice(0, 10)], 'read off Google Maps today');
    // A time that cannot be is refused; one that looks wrong is flagged, with why.
    await page.fill(timeInput(supplyLink.id), 'soon');
    await page.dispatchEvent(timeInput(supplyLink.id), 'change');
    assert.match(await page.textContent('#undoText'), /"soon" is not a time/);
    assert.equal(Number((await timeOf(supplyLink.id)).hours.toFixed(4)), 1.6667, 'kept as it was');
    const other = timedIds.find((id) => id !== harbourLink.id && id !== supplyLink.id);
    await page.fill(timeInput(other), '0:01');
    await page.dispatchEvent(timeInput(other), 'change');
    assert.match(await page.getAttribute(`#travelTable li[data-link="${other}"] .flag`, 'title'), /too fast for a road|under 40% of/);
    await page.click('#undoButtonTool');
    assert.equal(await timeOf(other), null);
    // A column of times pasted from a spreadsheet fills the row and those below it, as one step.
    const pasteAt = timedIds.indexOf(other);
    await page.evaluate(({ id, text }) => {
        const data = new DataTransfer();
        data.setData('text/plain', text);
        document.querySelector(`#travelTable [data-time-input="${id}"]`).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, { id: other, text: '1:30\n45 min\n' });
    assert.equal((await timeOf(other)).hours, 1.5);
    const below = timedIds[pasteAt + 1];
    if (below) assert.equal((await timeOf(below)).hours, 0.75);
    assert.match(await page.textContent('#undoText'), /^2 travel times pasted\.$|^\d travel times? pasted/);
    // From the card: T on a selected link puts the cursor in its time, and its menu offers the maps.
    await page.click(`#travelTable [data-select-link="${harbourLink.id}"]`);
    await page.keyboard.press('Escape');
    await page.click(`#travelTable [data-select-link="${harbourLink.id}"]`);
    await page.locator('#map').focus().catch(() => {});
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('t');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'linkTime', 'T puts the cursor in the link\'s time');
    assert.equal(await page.inputValue("#linkTime"), "2:00");
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Escape');
    const onHarbour = await linkPoint(harbourLink.id);
    await page.mouse.click(onHarbour.x, onHarbour.y, { button: 'right' });
    assert.match(await page.textContent('#contextMenu'), /Type its travel time…T.*Check its time in Google Maps.*Check its time on OpenStreetMap/s);
    await page.click('#contextMenu button:has-text("Check its time on OpenStreetMap")');
    assert.equal(new URL(host.opened.at(-1)).hostname, 'www.openstreetmap.org');
    await page.keyboard.press('Escape');
    // The calibration: from the times given, offered for the links without one, and sent with the build.
    assert.match(await page.textContent('#calibrationRow'), /Your \d+ times take [\d.]+ × the route's estimate/);
    await page.check('#useCalibration');
    assert.equal(await stateOf(() => window.logisticsToolboxState.useCalibration), true);
    // Saved as a CSV, cleared, and loaded back.
    const timesDownload = page.waitForEvent('download');
    await page.click('#saveTimesButton');
    const timesCsv = await readFile(await (await timesDownload).path(), 'utf8');
    assert.match(timesCsv, /^from,to,time,kilometres,when,note$/m);
    assert.match(timesCsv, /^Warehouse 1,Harbour shop,2:00,,peak,$/m);
    await page.fill(timeInput(harbourLink.id), '');
    await page.dispatchEvent(timeInput(harbourLink.id), 'change');
    assert.equal(await timeOf(harbourLink.id), null);
    host.chosen.times = timesCsv;
    await page.click('#loadTimesButton');
    await page.waitForFunction(() => /times? from your file/.test(document.querySelector('#travelStatus').textContent), null, { timeout: 10000 }).catch(fail);
    assert.deepEqual(await timeOf(harbourLink.id), { hours: 2, when: 'peak', how: 'yours' });
    noErrors();

    // 7. The model, built from the pins and links.
    await page.click('#buildButton');
    await page.waitForSelector('#buildStatus .notice.ok, #buildStatus .notice.error', { timeout: 60000 }).catch(fail);
    const built = await page.textContent('#buildStatus');
    assert.match(built, /^2 suppliers, \d+ road lanes?, 6 stores and customer areas served, each in 3 categories \(Ambient, Chilled, Frozen\): \d+ nodes and \d+ relationships, now in the canvas\./, built);
    const lanes = await page.evaluate(() => document.querySelector('#buildResult table').tBodies[0].rows.length);
    // A link is a lane in the model for each category it carries, and one row in the table.
    const linksOf = (kind) => page.evaluate((wanted) => [...new Set(window.logisticsToolboxState.built.lanes.filter((lane) => lane.kind === wanted).map((lane) => lane.link))].length, kind);
    const supplyLanes = await linksOf('supply');
    const unusedLinks = await stateOf(() => window.logisticsToolboxState.built.unusedLinks.length);
    assert.equal(supplyLanes + unusedLinks, 4, 'a lane for each supply link, or the link said to be left out');
    // And one to each store and dark store from each of its warehouses: they hold stock, restocked by road.
    const stocked = placements.filter(([role]) => role === 'store' || role === 'darkStore').length;
    const storeLanes = await stateOf(() => window.logisticsToolboxState.built.lanes.filter((lane) => lane.kind === 'store'));
    assert.equal(new Set(storeLanes.map((lane) => lane.site)).size, stocked, 'a lane to every store and dark store');
    assert.equal(lanes, supplyLanes + await linksOf('store'), 'every link in the table');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.built.categories.map((category) => category.name)), ['Ambient', 'Chilled', 'Frozen']);
    assert.equal(storeLanes.filter((lane) => lane.site === 'Harbour shop').length, 3, 'Harbour shop\'s link is a lane for each category');
    assert.match(await page.textContent('#buildResult'), /Harbour shop/);
    assert.ok(host.session?.version === 2 && host.session.pins.length === placements.length, 'the session went with the model');
    assert.match(await page.textContent('#buildResult'), /pallets\/day.*medium truck/s, 'each lane says the vehicles it runs on, under its name');
    await fitsPanel('the built model\'s tables');
    // The panel and the lists in it scroll with thin scroll bars in the theme's colours, not the system's light ones.
    assert.deepEqual(await page.evaluate(() => [document.querySelector('.panel'), document.querySelector('#pinList')].map((item) => [getComputedStyle(item).scrollbarWidth, getComputedStyle(item).scrollbarColor])), [['thin', 'rgb(46, 85, 114) rgba(0, 0, 0, 0)'], ['thin', 'rgb(46, 85, 114) rgba(0, 0, 0, 0)']]);
    // Vehicles are counted to a tenth: a fleet shared among categories and added up again is not written to its last digit.
    assert.doesNotMatch(await page.textContent('#buildResult table'), /\d\.\d{2,} (heavy|medium|refrigerated|mini)/);
    assert.ok(storeLanes.some((lane) => lane.site === 'Harbour shop' && lane.category === 'ambient' && lane.vehicles[0].type === 'smallTruck'), 'Harbour shop restocked by small trucks');
    assert.ok(storeLanes.some((lane) => lane.site === 'Harbour shop' && lane.category === 'chilled' && lane.vehicles[0].type === 'refrigeratedTruck'), 'and its chilled goods by refrigerated trucks');
    // Its time is yours, door to door; a lane without one is the route's estimate scaled by your times.
    const harbourBuilt = storeLanes.find((lane) => lane.site === 'Harbour shop');
    assert.equal(harbourBuilt.timeBasis, 'user');
    assert.ok(Math.abs(harbourBuilt.leadTime * 24 - 2) < 0.01, `2 h door to door (${harbourBuilt.leadTime * 24})`);
    assert.ok(storeLanes.some((lane) => lane.timeBasis === 'estimated'), 'the others scaled by your times');
    const provenanceOf = await stateOf(() => window.logisticsToolboxState.built.provenance.find((entry) => entry.entity === 'Road Warehouse 1 → Harbour shop: Ambient' && entry.parameter === 'Travel time'));
    assert.match(provenanceOf.detail, /^Your time at the morning or evening peak, door to door: 2 h\./);
    assert.deepEqual(host.session.links.find((link) => link.id === harbourLink.id).time, { hours: 2, when: 'peak', how: 'yours' });
    assert.deepEqual(host.session.vehicles.find((type) => type.id === 'miniVan').fields.capacity, { value: 2.5, basis: 'user' });
    assert.deepEqual(host.session.categories.find((category) => category.id === 'frozen').fields.leadDays, { value: 7, basis: 'user' });
    assert.equal(await stateOf(() => window.logisticsToolboxState.built.ports.find((port) => port.name === 'Supplier 1: Frozen').leadDays), 7, 'the frozen goods\' suppliers take the lead time given');
    assert.deepEqual(host.session.links.find((link) => link.id === harbourLink.id).vehicles, [{ type: 'smallTruck', fleet: null }]);
    noErrors();

    // 7a. A road chosen to close in the Road closure tab is marked with a faint red X on the map, half way along it;
    // none on a detour, which keeps the road open.
    const marks = (kind) => page.locator(`#map .roadMark.${kind}`).count();
    assert.equal(await marks('planned'), 0, 'no X before a road is chosen to close');
    await page.selectOption('#scenarioSelect', 'roadClosure');
    const harbourLane = storeLanes.find((lane) => lane.site === 'Harbour shop');
    await page.selectOption('#closureLaneSelect', harbourLane.link);
    assert.equal(await marks('planned'), 1);
    assert.match(await page.textContent('#map .roadMark.planned title'), /^Warehouse 1 → Harbour shop: to be closed when the scenario runs$/);
    // The tab speaks of this network: vehicles, a store ordering from its other warehouses, a warehouse from its other
    // suppliers, which ship what they can make. No trucks, ports or towns.
    assert.equal(await page.textContent('#closureVehiclesLabel'), 'Its vehicles');
    assert.equal(await page.textContent('#closureModeSelect option[value="otherPorts"]'), 'Harbour shop orders from its other warehouses');
    const fromSupplier = await stateOf(() => window.logisticsToolboxState.built.lanes.find((lane) => lane.kind === 'supply' && lane.fromSite === 'Supplier 1').link);
    await page.selectOption('#closureLaneSelect', fromSupplier);
    await page.selectOption('#closureModeSelect', 'otherPorts');
    assert.match(await page.textContent('#closureModeSelect option[value="otherPorts"]'), /^Warehouse \d orders from its other suppliers$/);
    assert.match(await page.textContent('#closureHint'), /^Warehouse \d also orders over Supplier 2 \([\d,.]+ pallets\/day\), which ships only what its supplier can make\.$/);
    assert.ok(!/truck|port|town|TEU/i.test(await page.evaluate(() => document.querySelector('.scenarioPanel[data-panel="roadClosure"]').innerText)), 'the road closure tab speaks of this network');
    await page.selectOption('#closureModeSelect', 'wait');
    await page.selectOption('#closureLaneSelect', harbourLane.link);
    assert.equal(await page.isVisible('#legendClosed'), true);
    assert.equal(await page.textContent('#legendClosedText'), 'Road to close');
    // On the road: the X's centre is on the link's own path.
    const onPath = await page.evaluate((id) => {
        const cross = document.querySelector('#map .roadMark .markCross').getBBox();
        const centre = { x: cross.x + cross.width / 2, y: cross.y + cross.height / 2 };
        const path = document.querySelector(`#map path.link[data-link="${CSS.escape(id)}"]`);
        let nearest = Infinity;
        for (let at = 0; at <= path.getTotalLength(); at += path.getTotalLength() / 200) {
            const point = path.getPointAtLength(at);
            nearest = Math.min(nearest, Math.hypot(point.x - centre.x, point.y - centre.y));
        }
        return nearest / cross.width;
    }, harbourLink.id);
    assert.ok(onPath < 0.1, `the X sits on the link's road (${onPath})`);
    await page.selectOption('#closureModeSelect', 'detour');
    assert.equal(await marks('planned'), 0, 'a detour closes nothing');
    await page.selectOption('#closureModeSelect', 'wait');
    assert.equal(await marks('planned'), 1);
    noErrors();

    // 7a2. A supplier short or late: its tab is there because the network has suppliers; from a supplier's menu on the
    // map the tab opens with that supplier chosen, and the hint says what the choice comes to.
    assert.equal(await page.evaluate(() => !document.querySelector('#scenarioSelect option[value=\"supplierTrouble\"]').hidden), true);
    assert.equal(await page.evaluate(() => !document.querySelector('#scenarioSelect option[value=\"chokepointDisruption\"]').hidden), false, 'no port, no chokepoint');
    // Where a site is now (some were moved since they were placed), and its menu there. The map is drawn again after
    // Escape clears the selection: a right click sent before it has been would land on a site about to be replaced, so
    // the menu is asked for once the window has drawn (twice over, a frame each).
    const whereIs = (name) => page.evaluate((wanted) => { const pin = window.logisticsToolboxState.pins.find((item) => item.name === wanted); return { lat: pin.lat, lon: pin.lon }; }, name);
    const openMenuOn = async (name) => {
        await page.keyboard.press('Escape');
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const at = await screenOf(await whereIs(name));
        await page.mouse.click(at.x, at.y, { button: 'right' });
        await page.waitForSelector('#contextMenu:not([hidden])');
    };
    const menuOn = async (name, label) => {
        await openMenuOn(name);
        await page.click(`#contextMenu button:has-text("${label}")`);
    };
    await menuOn('Supplier 2', 'Make it late or short');
    assert.equal(await page.evaluate(() => document.querySelector('#scenarioSelect').value), 'supplierTrouble');
    assert.equal(await page.isVisible('.scenarioPanel[data-panel="supplierTrouble"]'), true);
    assert.equal(await page.inputValue('#supplierSelect'), 'supplier:Supplier 2');
    assert.deepEqual(await page.$$eval('#supplierGoodsSelect option', (options) => options.map((option) => option.textContent)), ['everything it supplies', 'Ambient', 'Chilled', 'Frozen']);
    assert.match(await page.textContent('#supplierHint'), /^Supplier 2 makes [\d.]+ of the [\d.]+ pallets a day ordered from it\. Every warehouse it supplies has another supplier of the same goods\.$/);
    // Late as well, of chilled goods alone, its warehouses ordering elsewhere; a store has no such menu item.
    await page.selectOption('#supplierGoodsSelect', 'chilled');
    await page.fill('#supplierLateInput', '2');
    await page.selectOption('#supplierModeSelect', 'otherSuppliers');
    assert.match(await page.textContent('#supplierHint'), /^Supplier 2 makes [\d.]+ of the [\d.]+ pallets a day ordered from it and its orders take 3 days in place of 1\./);
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.built && { ...JSON.parse(JSON.stringify({ tab: window.logisticsToolboxState.scenarioTab })) }), { tab: 'supplierTrouble' });
    await openMenuOn('Harbour shop');
    assert.ok(!/late or short/.test(await page.textContent('#contextMenu')));
    await page.keyboard.press('Escape');
    await page.selectOption('#scenarioSelect', 'roadClosure');
    noErrors();

    // 7a3. A site down: from a warehouse's menu on the map ("Take it down…") or a store's ("Close it…"), the tab opens
    // with that site chosen; a warehouse says whom it restocks and offers them their other warehouses, a store what it
    // sells and loses.
    assert.equal(await page.evaluate(() => !document.querySelector('#scenarioSelect option[value=\"siteDown\"]').hidden), true);
    await menuOn('Warehouse 1', 'Take it down');
    assert.equal(await page.evaluate(() => document.querySelector('#scenarioSelect').value), 'siteDown');
    assert.equal(await page.inputValue('#downSiteSelect'), 'site:Warehouse 1');
    assert.deepEqual(await page.$$eval('#downSiteSelect optgroup', (groups) => groups.map((group) => [group.label, group.children.length])), [['Warehouses', 2], ['Stores and dark stores', 5]]);
    assert.equal(await page.isVisible('#downModeRow'), true);
    assert.match(await page.textContent('#downHint'), /^Warehouse 1 restocks \d sites? with [\d.]+ pallets a day/);
    await menuOn('Harbour shop', 'Close it');
    assert.equal(await page.inputValue('#downSiteSelect'), 'site:Harbour shop');
    assert.equal(await page.isVisible('#downModeRow'), false, 'a store restocks no one');
    assert.match(await page.textContent('#downHint'), /^Harbour shop sells [\d.]+ pallets a day: closed, 80% of that is lost and the rest waits for it to open\. It keeps its stock, and receives nothing\.$/);
    // A supplier and a customer area cannot go down here: no such item in their menus.
    for (const name of ['Supplier 1', await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'customerArea').name)]) {
        await openMenuOn(name);
        assert.ok(!/Take it down|Close it/.test(await page.textContent('#contextMenu')));
    }
    await page.keyboard.press('Escape');
    await page.selectOption('#scenarioSelect', 'roadClosure');
    noErrors();

    // 7a4. The weakest link: its tab says how many failures it would run, as ticked, and the button says it runs them all.
    await page.selectOption('#scenarioSelect', 'weakestLink');
    assert.equal(await page.textContent('#runScenarioButton'), 'Run them all and rank');
    const supplyRoads = await linksOf('supply');
    assert.equal(await page.textContent('#rankHint'), `${4 + supplyRoads} failures to run, one after another: 2 suppliers, 2 warehouses, ${supplyRoads} roads.`);
    await page.check('#rankStoreRoads');
    assert.match(await page.textContent('#rankHint'), new RegExp(`^${4 + supplyRoads + await linksOf('store')} failures to run`));
    await page.uncheck('#rankStoreRoads');
    await page.uncheck('#rankRoads');
    assert.equal(await page.textContent('#rankHint'), '4 failures to run, one after another: 2 suppliers, 2 warehouses.');
    await page.selectOption('#scenarioSelect', 'roadClosure');
    assert.equal(await page.textContent('#runScenarioButton'), 'Run the scenario');
    noErrors();

    // 7a5. A new site: a warehouse placed and ticked a candidate is drawn as an outline, takes a fixed cost and a cost to
    // open, is linked from its card, stops nothing and is not built: the New site tab says what it would compare.
    await page.selectOption('#scenarioSelect', 'newSite');
    assert.equal(await page.textContent('#runScenarioButton'), 'Build and compare them');
    assert.equal(await page.textContent('#siteHint'), 'No candidate yet: place a warehouse, tick A candidate on its card, and link it.');
    await page.click('[data-add="warehouse"]');
    await clickAt({ lat: -29.88, lon: -19.6 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#selectionCard:not([hidden]) #pinCandidate');
    assert.equal(await page.inputValue('#pinName'), 'Warehouse 3');
    await page.check('#pinCandidate');
    assert.deepEqual(await stateOf(() => { const pin = window.logisticsToolboxState.pins.at(-1); return [pin.proposed, 'candidate' in pin]; }), [true, false]);
    assert.doesNotMatch(await page.textContent('#selectionCard'), /Adopted from OpenStreetMap/, 'a site placed by hand is not said to be adopted');
    // The legend names what is on the map: links of the user's and suggested ones are, no suggestion of a site is.
    assert.deepEqual(await page.evaluate(() => ['#legendYourLink', '#legendSuggestion'].map((id) => document.querySelector(id).hidden)), [false, true]);
    // Days are told apart by two letters, where one made Tuesday and Thursday the same.
    assert.deepEqual(await page.$$eval('#selectionCard .hours li:first-child .days label', (labels) => labels.map((label) => label.textContent)), ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
    // A card is short: a field's explanation is written at its foot while the field is being changed, where it stays
    // put (nothing moves under the pointer), and every explanation is shown beside its field when asked for.
    const explanations = () => page.locator('#selectionCard .detail.help:visible').count();
    assert.equal(await explanations(), 0);
    assert.equal(await page.textContent('#fieldHelp'), 'Click a field for what it means.');
    const footBefore = await page.evaluate(() => document.querySelector('#explainFields').getBoundingClientRect().top);
    await page.focus('#field-fixedCost');
    assert.match(await page.textContent('#fieldHelp'), /^Rent, staff/);
    assert.equal(await page.evaluate(() => document.querySelector('#explainFields').getBoundingClientRect().top), footBefore, 'the card does not move when a field takes the focus');
    await page.click('#explainFields');
    assert.ok(await explanations() >= 4, 'every field is explained');
    assert.equal(await page.textContent('#explainFields'), 'Hide the explanations');
    await page.click('#explainFields');
    assert.equal(await explanations(), 0);
    assert.equal(await page.locator('#map .site.candidate').count(), 1, 'drawn as an outline');
    await change('#field-fixedCost', '2000');
    await change('#field-openingCost', '50000');
    // Its suppliers are suggested, as any warehouse's are; the store it would take is the user's to choose.
    const candidateId = await stateOf(() => window.logisticsToolboxState.pins.at(-1).id);
    assert.deepEqual((await links()).filter((link) => link.to === candidateId).map((link) => link.from).sort(), [placed[0].id, placed[1].id].sort());
    assert.equal((await links()).filter((link) => link.from === candidateId).length, 0, 'no store is suggested to a candidate');
    await page.selectOption('#selectionCard [data-add-link="out"]', placed[4].id, { timeout: 5000 });
    assert.equal(await page.textContent('#siteHint'), '1 candidate to compare with the network as it is: Warehouse 3. 2 networks are built and run, one after another.');
    assert.ok(!/Warehouse 3/.test(await page.textContent('#networkStatus')), await page.textContent('#networkStatus'));
    assert.deepEqual(await page.$$eval('#siteStressSelect option', (options) => options.map((option) => option.value)), ['none', 'roadClosure', 'supplierTrouble', 'siteDown', 'demandSurge', 'fleetChange']);
    // Built again (the canvas is kept in step), the model is as it was: the candidate is not in it.
    await page.click('#buildButton');
    await page.waitForFunction(() => document.querySelector('#buildStatus .notice.ok') && !window.logisticsToolboxState.busy, null, { timeout: 60000 }).catch(fail);
    assert.ok(!(await stateOf(() => window.logisticsToolboxState.built.lanes.some((lane) => lane.fromSite === 'Warehouse 3' || lane.site === 'Warehouse 3'))), 'a candidate is left out of the model');
    await page.keyboard.press('Escape');
    await page.selectOption('#scenarioSelect', 'roadClosure');
    await page.selectOption('#closureLaneSelect', harbourLane.link);
    noErrors();

    // 7b. With an engine (KONJUGATE_ENGINE=export runs the model as Konjugate's code export writes it): Harbour shop's
    // only lane closed for ten days, and the summary shows its shelves empty and its shoppers waiting.
    if (process.env.KONJUGATE_ENGINE === 'export') {
        assert.equal(await page.isVisible('#scenarioSelect'), true, 'the scenarios show once the model is built');
        assert.match(await page.textContent('#closureHint'), /Harbour shop's orders over it queue until it reopens/);
        await page.fill('#startInput', '5');
        await page.fill('#durationInput', '10');
        await page.click('#runScenarioButton');
        // A run that is refused says why at once, instead of the test waiting two minutes for a result that will not come.
        await page.waitForSelector('#scenarioResult table, #scenarioStatus .notice.error', { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        const result = await page.textContent('#scenarioResult');
        assert.match(result.trim(), /^Warehouse 1 → Harbour shop closed from day 5 for 10 days: [\d.]+ pallets a day it no longer carries, its orders waiting for the road to reopen\./, result);
        const row = await page.evaluate(() => [...document.querySelectorAll('#scenarioResult table')].find((table) => /Store/.test(table.tHead.textContent))
            ?.querySelector('tbody tr')?.textContent);
        assert.match(row ?? '', /^Harbour shop/, 'the store that ran lowest comes first');
        const empty = await stateOf(() => window.logisticsToolboxState.scenario.stores.find((item) => item.name === 'Harbour shop').emptyDays);
        assert.ok(empty.scenario > 5 && empty.baseline === 0, `its shelves were empty for most of the closure (${empty.scenario} days)`);
        assert.match(result, /fullest/, 'a warehouse with room for 400 pallets says how full it got');
        // In business terms first: one sentence, then demand met, sales lost and running costs; the rest under Details.
        const headline = await page.textContent('#scenarioResult .headline');
        assert.match(headline, /^Harbour shop ran out of Ambient, Chilled and Frozen for [\d.]+ days( and was short for [\d.]+)?, losing [\d,.]+ pallets of sales, worth [\d,.]+( lakh| crore)? INR at an assumed value of a pallet; running costs ((up|down) [\d,.]+( lakh| crore)? \([\d.]+%\) against|as in) the baseline(, as less was carried)?(, ([a-z ]+ (up|down) [\d.,]+%)(( and |, )[a-z ]+ (up|down) [\d.,]+%)*)?\.$/, headline);
        // By category: the closed road carried all three, so one store ran out of each, and the sales lost add up.
        const byCategory = await stateOf(() => window.logisticsToolboxState.scenario.byCategory);
        assert.deepEqual(byCategory.map((item) => [item.name, item.storesOut]), [['Ambient', 1], ['Chilled', 1], ['Frozen', 1]]);
        const allLost = await stateOf(() => window.logisticsToolboxState.scenario.totals.lost.scenario);
        assert.ok(Math.abs(byCategory.reduce((sum, item) => sum + item.lost.scenario, 0) - allLost) < 1e-6, 'the categories\' lost sales are the total\'s');
        assert.match(await page.textContent('#scenarioResult #byCategory'), /Category.*Ambient.*Chilled.*Frozen/s);
        // Chilled goods keep ten days: what is wasted of them is counted, in all and by category; the others keep.
        const wasted = await stateOf(() => window.logisticsToolboxState.scenario.totals.wasted);
        assert.ok(wasted && wasted.scenario >= 0 && wasted.baseline < 1e-6, `nothing is wasted in the baseline (${JSON.stringify(wasted)})`);
        assert.match(result, /Goods wasted \(pallets\)/);
        assert.deepEqual(byCategory.map((item) => Boolean(item.wasted)), [false, true, false]);
        assert.match(await page.textContent('#scenarioResult #byCategory'), /wasted.*Ambient.*keeps/s);
        assert.match(await page.textContent('#scenarioResult table.business:not(#byCategory) .basis'), /^Ambient: out [\d.]+ days, [\d.]+ lost; Chilled: out/);
        const lost = await stateOf(() => window.logisticsToolboxState.scenario.stores.find((item) => item.name === 'Harbour shop'));
        // Priced by category: chilled goods at the 2,500 a pallet given in the list, the others at the store's 1,000.
        const pricedAt = lost.categories.reduce((sum, item) => sum + item.lost.scenario * (item.name === 'Chilled' ? 2500 : 1000), 0);
        assert.ok(lost.lost.scenario > 0 && lost.lost.baseline === 0 && Math.abs(lost.lostValue.scenario - pricedAt) < 1e-6 && lost.lostValue.scenario > 1000 * lost.lost.scenario, `four in five of the sales it could not make are lost, each category at its own value (${JSON.stringify([lost.lost, lost.lostValue])})`);
        assert.equal(await page.isVisible('#scenarioResult details.resultDetails table'), false, 'the details start folded');
        assert.match(await page.textContent('#scenarioResult details.resultDetails'), /Backlog cost/);
        // How these costs are worked out: beside the costs, folded; each cost's rule and its inputs, with their values,
        // where they came from and a way to where each is set; what the costs leave out. By its line, the map's menu and C.
        const costs = '#scenarioResult details.costsExplained';
        assert.equal(await page.locator(costs).count(), 1);
        assert.equal(await page.textContent(`${costs} > summary`), 'How these costs are worked out');
        assert.ok(await page.evaluate(() => document.querySelector('#scenarioResult details.costsExplained').previousElementSibling.matches('table.business')), 'right under the costs');
        assert.equal(await page.isVisible(`${costs} .costRule`), false, 'folded to begin with');
        await page.click(`${costs} > summary`);
        assert.deepEqual(await page.$$eval(`${costs} .costRule[data-cost]`, (rules) => rules.map((rule) => rule.dataset.cost)), ['transport', 'fleet', 'holding', 'running', 'lostValue', 'backlog']);
        // The figures are the result's own, and the inputs the network's: the 2,500 given to Chilled, the stores' 80% assumed.
        const shownTotals = await stateOf(() => window.logisticsToolboxState.scenario.totals);
        const figureOf = async (key) => (await page.textContent(`${costs} .costRule[data-cost="${key}"] .costFigures`)).split(' · ').map((part) => Number(part.replace(/^[A-Za-z ]+ /, '').replace(/,/g, '')));
        for (const key of ['transport', 'fleet', 'holding', 'backlog', 'lostValue']) {
            const [scenarioFigure, baselineFigure] = await figureOf(key);
            assert.ok(Math.abs(scenarioFigure - shownTotals[key].scenario) <= 0.051 && Math.abs(baselineFigure - shownTotals[key].baseline) <= 0.051, `${key}: ${scenarioFigure}, ${baselineFigure} against ${JSON.stringify(shownTotals[key])}`);
        }
        const inputRow = (key, name) => page.evaluate(({ key, name }) => [...document.querySelectorAll(`#scenarioResult details.costsExplained .costRule[data-cost="${key}"] tbody tr`)].map((row) => [...row.cells].map((cell) => cell.firstChild?.textContent ?? '')).find((cells) => cells[0] === name), { key, name });
        assert.deepEqual(await inputRow('lostValue', 'Harbour shop, Chilled: value of a pallet sold'), ['Harbour shop, Chilled: value of a pallet sold', '2,500 ', 'yours']);
        assert.deepEqual(await inputRow('lostValue', 'Harbour shop: sales lost when out'), ['Harbour shop: sales lost when out', '80 ', 'assumed']);
        assert.match(await page.textContent(`${costs} .notIncluded`), /Congestion.*Drivers as people.*Changes in prices/s);
        // Known limits: a store has no holding cost of its own, and its stock room is shown at the figure the model links it to.
        assert.match(await page.textContent(`${costs} .knownLimits`), /A store or a dark store has no holding cost of its own/);
        const linked = await stateOf(() => window.logisticsToolboxState.built.holding.find((item) => item.store));
        assert.match(await page.textContent(`${costs} .costRule[data-cost="holding"]`), new RegExp(`Stock rooms? of [^]*?${linked.site}[^]*?${String(linked.value).replace('.', '\\.')}`));
        assert.match(await page.textContent(costs), /Counted from day 5 to the end of the run/);
        await fitsPanel('the explanation of the costs');
        await picture(costs, 'costsExplained.png');
        // To where an input is set: a category's value in the Categories list, a store's figure on its card, a vehicle
        // type's cost in the Vehicles list; the field itself focused.
        await page.click(`${costs} button.link:text-is("Harbour shop, Chilled: value of a pallet sold")`);
        assert.equal(await page.evaluate(() => [document.querySelector('#categories').open, document.activeElement.id]).then((both) => both.join()), 'true,category-chilled-saleValue');
        await page.click(`${costs} button.link:text-is("Harbour shop: sales lost when out")`);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'field-lostSales');
        assert.equal(await stateOf(() => { const shown = window.logisticsToolboxState; return shown.selected.kind === 'pin' ? shown.pins.find((pin) => pin.id === shown.selected.id).name : null; }), 'Harbour shop');
        const typeButton = page.locator(`${costs} .costRule[data-cost="fleet"] button.link`).first();
        const typeName = (await typeButton.textContent()).replace(/: cost per day$/, '');
        await typeButton.click();
        const typeId = await page.evaluate((name) => window.logisticsToolboxState.vehicles.find((type) => type.name === name).id, typeName);
        assert.equal(await page.evaluate(() => document.activeElement.id), `vehicle-${typeId}-costPerDay`);
        await page.click(`${costs} .costRule[data-cost="transport"] button.link:text-matches(": distance$")`);
        assert.equal(await stateOf(() => window.logisticsToolboxState.selected.kind), 'link');
        // By the key: C folds it and opens it again, its line in focus; not while typing in a field.
        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.press('c');
        assert.equal(await page.evaluate(() => document.querySelector('#scenarioResult details.costsExplained').open), false);
        await page.keyboard.press('c');
        assert.deepEqual(await page.evaluate(() => [document.querySelector('#scenarioResult details.costsExplained').open, document.activeElement.matches('details.costsExplained > summary')]), [true, true]);
        await page.focus('#durationInput');
        await page.keyboard.press('c');
        assert.equal(await page.evaluate(() => document.querySelector('#scenarioResult details.costsExplained').open), true, 'a key typed in a field is the field\'s');
        // By the map's menu, with its key shown beside it.
        await page.click(`${costs} > summary`);
        await page.keyboard.press('Escape');
        let mapMenu = '';
        for (const spot of [{ lat: -29.62, lon: -19.98 }, { lat: -29.98, lon: -19.98 }, { lat: -29.62, lon: -19.42 }]) {
            const point = await screenOf(spot);
            await page.mouse.click(point.x, point.y, { button: 'right' });
            await page.waitForSelector('#contextMenu:not([hidden])');
            mapMenu = await page.textContent('#contextMenu');
            if (/Place a supplier here/.test(mapMenu)) break;
            await page.keyboard.press('Escape');
        }
        assert.match(mapMenu, /How these costs are worked outC/);
        await page.click('#contextMenu button:has-text("How these costs are worked out")');
        assert.equal(await page.evaluate(() => document.querySelector('#scenarioResult details.costsExplained').open), true);
        // The closed road's X, solid now, and gone from the map's baseline view.
        assert.equal(await marks('closed'), 1);
        assert.equal(await marks('planned'), 0, 'one X for the road, not two');
        assert.match(await page.textContent('#map .roadMark.closed title'), /^Warehouse 1 → Harbour shop: closed from day 5 for 10 days$/);
        assert.equal(await page.textContent('#legendClosedText'), 'Road closed');
        // The same closure for half as long, set beside the first run: fewer sales lost, on the same build.
        await page.fill('#durationInput', '5');
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => /for 5 days/.test(document.querySelector('#scenarioResult p')?.textContent ?? ''), null, { timeout: 120000 }).catch(fail);
        const compared = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#scenarioResult .comparison tbody tr')].map((row) => [row.cells[0].textContent, [...row.cells].slice(1).map((cell) => [cell.textContent, cell.className])])));
        const side = await compared();
        assert.match(await page.textContent('#scenarioResult .comparison'), /Run 1, on the same build of the network: Warehouse 1 → Harbour shop closed from day 5 for 10 days/);
        assert.equal(await page.inputValue('#compareSelect'), '1', 'set beside the run before it');
        const [now, then, difference] = side['Value of sales lost'];
        // In rupees, a sum in the comparison may be in lakh or crore, as the headline says it.
        const amount = (text) => Number(text.replace(/,/g, '').replace(/ (lakh|crore)$/, '')) * ({ lakh: 1e5, crore: 1e7 }[text.match(/(lakh|crore)$/)?.[1]] ?? 1);
        assert.ok(amount(now[0]) < amount(then[0]) && /better/.test(difference[1]) && /^−/.test(difference[0]), `a shorter closure loses less (${JSON.stringify(side['Value of sales lost'])})`);
        assert.ok(/better/.test(side['Longest a store was out (days)'][2][1]));
        // Still open for the new run, with run 1's figures beside it, said to be on the same build.
        assert.equal(await page.evaluate(() => document.querySelector('#scenarioResult details.costsExplained').open), true);
        assert.match(await page.textContent('#scenarioResult details.costsExplained .costRule[data-cost="running"] .costFigures'), /^Scenario [\d,.]+ · baseline [\d,.]+ · run 1 [\d,.]+$/);
        assert.match(await page.textContent('#scenarioResult details.costsExplained'), /Run 1 ran on the same build, so on these inputs/);
        // Set beside nothing, then the first run again; the choice is kept with the session.
        await page.selectOption('#compareSelect', '');
        assert.equal(await page.locator('#scenarioResult .comparison table').count(), 0);
        await page.selectOption('#compareSelect', '1');
        assert.equal(await page.locator('#scenarioResult .comparison table').count(), 1);
        assert.deepEqual(await stateOf(() => window.logisticsToolboxState.runs.map((run) => run.number)), [1, 2]);
        await page.fill('#durationInput', '10');
        // A supplier short of chilled goods and two days late with them, its warehouses ordering from the other supplier:
        // the run says so, the supplier is ringed on the map, and the details give what it made and what waited.
        await page.selectOption('#scenarioSelect', 'supplierTrouble');
        await page.fill('#supplierShortInput', '80');
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => /^Supplier 2 /.test(document.querySelector('#scenarioResult p')?.textContent ?? '') || document.querySelector('#scenarioStatus .notice.error'), null, { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        assert.match(await page.textContent('#scenarioResult p'), /^Supplier 2 makes 80% less Chilled than is ordered \([\d.]+ pallets a day\) and takes 2 days longer over Chilled orders from day 5 for 10 days; its warehouses order what it cannot make from Supplier 1\.$/);
        const trouble = await stateOf(() => window.logisticsToolboxState.scenario.suppliers);
        assert.equal(trouble.length, 1);
        assert.ok(trouble[0].name === 'Supplier 2' && trouble[0].made.scenario < trouble[0].made.baseline && trouble[0].waiting.scenario > trouble[0].waiting.baseline, JSON.stringify(trouble));
        assert.match(await page.textContent('#scenarioResult #supplierResult'), /Supplier 2/);
        assert.equal(await page.locator('#map .siteMark.supplier').count(), 1);
        assert.match(await page.textContent('#map .siteMark.supplier title'), /^Supplier 2: makes 80% less and takes 2 days longer from day 5 for 10 days$/);
        assert.equal(await page.isVisible('#legendSupplier'), true);
        // A long legend wraps: the map's credit keeps a line's width and the legend stays a few rows high, the map its height.
        await page.setViewportSize({ width: 1000, height: 950 });
        const legend = await page.evaluate(() => ({
            credit: document.querySelector('.legend .attribution').getBoundingClientRect().width,
            height: document.querySelector('.legend').getBoundingClientRect().height,
            map: document.querySelector('#map').getBoundingClientRect().height
        }));
        await page.setViewportSize({ width: 1500, height: 950 });
        assert.ok(legend.credit >= 260 && legend.height < 60 && legend.map > 680, `the legend takes two rows and the credit a line's width (${JSON.stringify(legend)})`);
        assert.equal(await marks('closed'), 0, 'the closed road\'s X goes with its scenario');
        await page.click('#flowView [data-flows="baseline"]');
        assert.equal(await page.locator('#map .siteMark.supplier').count(), 0, 'no ring on the baseline');
        await page.click('#flowView [data-flows="scenario"]');
        assert.deepEqual(await stateOf(() => window.logisticsToolboxState.runs.map((run) => run.number)), [1, 2, 3]);
        // Harbour shop closed for the ten days: it keeps its stock, so it is not out of anything, and loses its sales;
        // the summary says it was closed, and the map rings it.
        await page.selectOption('#scenarioSelect', 'siteDown');
        assert.equal(await page.inputValue('#downSiteSelect'), 'site:Harbour shop');
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => /^Harbour shop closed/.test(document.querySelector('#scenarioResult p')?.textContent ?? '') || document.querySelector('#scenarioStatus .notice.error'), null, { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        assert.equal(await page.textContent('#scenarioResult p'), 'Harbour shop closed from day 5 for 10 days: nothing goes into it or out of it, and it sells nothing.');
        const shut = await stateOf(() => window.logisticsToolboxState.scenario.stores.find((item) => item.name === 'Harbour shop'));
        assert.ok(shut.lost.scenario > 1 && shut.emptyDays.scenario - shut.emptyDays.baseline < 0.05, `closed, it loses sales with stock on its shelves (${JSON.stringify([shut.lost, shut.emptyDays])})`);
        const shutRow = await page.evaluate(() => [...document.querySelectorAll('#scenarioResult table')].find((table) => /^Store/.test(table.tHead.textContent))?.querySelector('tbody tr')?.textContent);
        assert.match(shutRow ?? '', /^Harbour shopclosed for 10 days: its stock stayed, its sales did not/);
        await fitsPanel('a scenario\'s result');
        assert.equal(await page.locator('#map .siteMark.down').count(), 1);
        assert.match(await page.textContent('#map .siteMark.down title'), /^Harbour shop: closed from day 5 for 10 days$/);
        assert.equal(await page.locator('#map .siteMark.supplier').count(), 0, 'the supplier\'s ring goes with its scenario');
        // Closed, it sold nothing with stock on its shelves: that is not a store running short, and the headline does not call it one.
        const closedHeadline = await page.textContent('#scenarioResult .headline');
        assert.match(closedHeadline, /^No store ran out, but [\d,.]+ pallets of sales were lost, worth [\d,.]+( lakh| crore)? INR at an assumed value of a pallet;/, closedHeadline);
        assert.equal(await page.isVisible('#legendDown'), true);
        // The weakest link: each supplier starting nothing new and each warehouse down, run in turn for the ten days and
        // ranked by the sales they lose, worst first, none of them kept as a run of its own; then the worst run alone.
        await page.selectOption('#scenarioSelect', 'weakestLink');
        await page.click('#runScenarioButton');
        await page.waitForSelector('#rankingTable, #scenarioStatus .notice.error', { timeout: 300000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        const ranking = await stateOf(() => window.logisticsToolboxState.ranking);
        assert.deepEqual(ranking.rows.map((row) => row.name).sort(), ['Supplier 1', 'Supplier 2', 'Warehouse 1', 'Warehouse 2']);
        assert.ok(ranking.rows.every((row, index) => !index || ranking.rows[index - 1].lostValue >= row.lostValue), `worst first (${ranking.rows.map((row) => Math.round(row.lostValue))})`);
        assert.ok(ranking.rows[0].lostValue > 0 && ranking.rows[0].storesOut > 0, 'the worst failure empties stores and loses sales');
        assert.deepEqual([ranking.start, ranking.days], [5, 10]);
        const worst = ranking.rows[0];
        assert.match(await page.textContent('#rankingResult .headline'), new RegExp(`^The weakest link: ${worst.name}\\. If ${worst.what} for 10 days, it costs most, losing sales worth [\\d,.]+( lakh| crore)? INR\\.`));
        assert.equal(await page.locator('#rankingTable tbody tr').count(), 4);
        assert.match(await page.textContent('#rankingTable tbody tr'), new RegExp(`^1${worst.what}`));
        await fitsPanel('the ranking');
        // A supplier's failure is named for what it is: it starts nothing new, and what it was making still ships.
        assert.ok((await stateOf(() => window.logisticsToolboxState.ranking.rows.map((row) => row.what))).some((what) => /^Supplier \d+ starts nothing new$/.test(what)));
        assert.match(await page.textContent('#rankingResult'), /A supplier that starts nothing new still ships what it was already making/);
        assert.deepEqual(await stateOf(() => window.logisticsToolboxState.runs.map((run) => run.number)), [1, 2, 3, 4], 'the failures ranked are not runs of their own');
        // (Kept a moment after it is shown, as every change is.)
        for (let waited = 0; waited < 50 && !host.session?.ranking; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
        assert.deepEqual(host.session.ranking.rows.map((row) => row.name), ranking.rows.map((row) => row.name), 'the ranking is kept with the session');
        // Run it: the worst failure alone, from its own tab, with its map and details.
        await page.click('#rankingTable [data-run-failure="0"]');
        await page.waitForFunction((what) => (document.querySelector('#scenarioResult p')?.textContent ?? '').startsWith(what) || document.querySelector('#scenarioStatus .notice.error'), `${worst.name} `, { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        assert.equal(await page.evaluate(() => document.querySelector('#scenarioSelect').value), worst.kind === 'supplier' ? 'supplierTrouble' : 'siteDown');
        assert.equal(await page.isVisible('#rankingResult'), false, 'the ranking shows under its own tab');
        const alone = await stateOf(() => window.logisticsToolboxState.scenario.totals.lostValue);
        assert.ok(Math.abs(alone.scenario - alone.baseline - worst.lostValue) < 0.01 * worst.lostValue + 1, `run alone, it loses what it lost in the ranking (${alone.scenario - alone.baseline} against ${worst.lostValue})`);
        assert.deepEqual(await stateOf(() => window.logisticsToolboxState.runs.map((run) => run.number)), [1, 2, 3, 4, 5]);
        // As planned, with a festival in the calendar: three days from day 20 on which twice the chilled goods are wanted.
        // There is no disruption and nothing to set it against: one column, and what the plan itself loses.
        await page.evaluate(() => { document.querySelector('#holidays').open = true; });
        await page.click('#addHolidayButton');
        await change('#holidayList [data-holiday-field="day"]', '20');
        await change('#holidayList [data-holiday-field="days"]', '3');
        await change('#holidayList [data-holiday-demand="chilled"]', '100');
        await page.click('#buildButton');
        await page.waitForFunction(() => document.querySelector('#buildStatus .notice.ok') && !window.logisticsToolboxState.busy, null, { timeout: 60000 }).catch(fail);
        assert.ok(await stateOf(() => window.logisticsToolboxState.built.provenance.some((entry) => entry.entity === 'Holidays and peaks: Chilled')), 'the festival is in the model');
        await page.selectOption('#scenarioSelect', 'asPlanned');
        assert.equal(await page.textContent('#runScenarioButton'), 'Run it as planned');
        assert.match(await page.textContent('#plannedHint'), /^1 holiday or peak in the calendar: Holiday 1 \(day 20\); no site keeps hours\.$/);
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => /^The network as planned/.test(document.querySelector('#scenarioResult p')?.textContent ?? '') || document.querySelector('#scenarioStatus .notice.error'), null, { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        const planned = await stateOf(() => window.logisticsToolboxState.scenario);
        assert.equal(planned.absolute, true);
        assert.equal(planned.id, 'asPlanned');
        assert.match(planned.describe, /^The network as planned, counted from day 5: Holiday 1 \(day 20 for 3 days\): Chilled demand \+100%; no disruption\.$/);
        assert.equal(planned.totals.lost.baseline, 0, 'what the plan loses is its own: set against nothing');
        const chilledLost = planned.byCategory.find((item) => item.name === 'Chilled').lost.scenario;
        assert.ok(chilledLost > 0.1 && planned.byCategory.find((item) => item.name === 'Ambient').lost.scenario < 1e-6, `the festival loses sales of chilled goods alone (${chilledLost})`);
        assert.match(await page.textContent('#scenarioResult .headline'), /running costs of [\d,.]+( lakh| crore)? since day 5\.$/);
        assert.deepEqual(await page.$$eval('#scenarioResult table.business thead', (heads) => [...heads[0].querySelectorAll('th')].map((cell) => cell.textContent)), ['Since day 5', 'As planned']);
        // A new site: the network as it is and the network with Warehouse 3 open, each built and run with the road to
        // Harbour shop closed for the ten days. With the candidate, which also restocks Harbour shop, the closure costs
        // less; it is dearer to run by its fixed cost, and the verdict says how often such a closure must come to pay.
        await page.selectOption('#scenarioSelect', 'newSite');
        await page.selectOption('#siteStressSelect', 'roadClosure');
        await page.click('#runScenarioButton');
        await page.waitForSelector('#siteTable, #scenarioStatus .notice.error', { timeout: 400000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        const sites = await stateOf(() => window.logisticsToolboxState.siteComparison);
        assert.deepEqual(sites.rows.map((row) => [row.name, row.candidate, row.fixedMonthly, row.error ?? null]), [['As it is', null, 0, null], ['With Warehouse 3', 'Warehouse 3', 2000, null]]);
        assert.match(sites.described, /^Warehouse 1 → Harbour shop closed from day 5 for 10 days/);
        const [asIs, withSite] = sites.rows;
        assert.ok(asIs.stress.lostValue > 0 && withSite.stress.lostValue < 0.8 * asIs.stress.lostValue, `the closure costs less with the candidate open (${withSite.stress.lostValue} against ${asIs.stress.lostValue})`);
        assert.ok(withSite.extraMonthly > 1500, `dearer to run by its fixed cost and its own running (${withSite.extraMonthly} a month)`);
        assert.match(withSite.verdict, /^Dearer to run by [\d,]+ a month, and one such disruption costs [\d,]+ less with it: it pays for its running if one comes more often than once every [\d.,]+ months\. Its cost to open, 50,000, is back after [\d.,]+ such disruptions\.$/);
        assert.equal(await page.locator('#siteTable tbody tr').count(), 2);
        await fitsPanel('the comparison of sites');
        // Under the comparison too: how a month's cost, the fixed costs and the cost to open are worked out, and C opens it.
        assert.equal(await page.locator('#siteComparison details.costsExplained').count(), 1);
        await page.evaluate(() => document.activeElement.blur());
        await page.keyboard.press('c');
        assert.equal(await page.evaluate(() => document.querySelector('#siteComparison details.costsExplained').open), true);
        assert.deepEqual(await page.$$eval('#siteComparison details.costsExplained .costRule[data-cost]', (rules) => rules.map((rule) => rule.dataset.cost)), ['transport', 'fleet', 'holding', 'monthly', 'fixed', 'opening']);
        assert.match(await page.textContent('#siteComparison .costRule[data-cost="opening"]'), /Warehouse 3.*50,000.*yours/s);
        await fitsPanel('the explanation of the costs of sites');
        await picture('#siteComparison details.costsExplained', 'siteCostsExplained.png');
        assert.match(await page.textContent('#siteTable tbody tr:nth-child(2)'), /^With Warehouse 3Dearer to run by/);
        // The network on the map is the one built again: the candidate is out of the model, and the runs are as they were.
        assert.ok(!(await stateOf(() => window.logisticsToolboxState.built.lanes.some((lane) => lane.fromSite === 'Warehouse 3'))));
        assert.deepEqual(await stateOf(() => window.logisticsToolboxState.runs.map((run) => run.number)), [1, 2, 3, 4, 5, 6]);
        await page.selectOption('#scenarioSelect', 'roadClosure');
        // A host that applies none of a scenario's changes (Konjugate up to 1.1.10, on a model its engine partitioned)
        // answers with the baseline twice: the window says the run is the baseline's, and not that nothing was lost.
        host.dropChanges = true;
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => /^This run is the baseline's in every figure/.test(document.querySelector('#scenarioResult .headline')?.textContent ?? '') || document.querySelector('#scenarioStatus .notice.error'), null, { timeout: 120000 }).catch(fail);
        assert.match(await page.textContent('#scenarioResult .headline'), /^This run is the baseline's in every figure, to the last digit: .* Do not read this as "nothing was lost"\.$/);
        assert.equal(await stateOf(() => window.logisticsToolboxState.scenario.unchanged), true);
        host.dropChanges = false;
        // Two builds that sized their fleets differently, set side by side: the comparison says so, and gives this network
        // the other run's fleets, as the user's own on each link's card, in one step.
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => window.logisticsToolboxState.scenario && !window.logisticsToolboxState.scenario.unchanged && !window.logisticsToolboxState.busy, null, { timeout: 120000 }).catch(fail);
        const before = await stateOf(() => window.logisticsToolboxState.runs.at(-1).number);
        // Supplier 1 supplying ten times as much: the build sizes larger fleets on its links and their warehouses'.
        await clickAt(placements[0][1]);
        await page.waitForSelector('#selectionCard:not([hidden]) #field-supply');
        await page.fill('#field-supply', '500');
        await page.dispatchEvent('#field-supply', 'change');
        // Build model, in the Model step (hidden while the Scenarios step is shown).
        await page.evaluate(() => document.querySelector('#buildButton').click());
        await page.waitForFunction((at) => window.logisticsToolboxState.built?.builtAt > at && !window.logisticsToolboxState.busy, await stateOf(() => window.logisticsToolboxState.built.builtAt), { timeout: 120000 }).catch(fail);
        await page.click('#runScenarioButton');
        await page.waitForFunction((number) => window.logisticsToolboxState.runs.at(-1)?.number === number + 1 && !window.logisticsToolboxState.busy, before, { timeout: 120000 }).catch(fail);
        await page.waitForSelector('#scenarioResult .fleetsDiffer', { timeout: 10000 }).catch(async (error) => fail(new Error(`${error.message}\nRuns: ${await page.evaluate(() => JSON.stringify(window.logisticsToolboxState.runs.slice(-3).map((run) => ({ number: run.number, builtAt: run.builtAt, fleets: run.fleets }))))}\nComparison: ${await page.evaluate(() => document.querySelector('#scenarioResult .comparison')?.textContent ?? 'none')}\nCompared with: ${await stateOf(() => String(window.logisticsToolboxState.compareWith))}, the result's run ${await stateOf(() => String(window.logisticsToolboxState.scenario?.run))}\nResult: ${(await page.textContent('#scenarioResult')).slice(0, 600)}`)));
        assert.match(await page.textContent('#scenarioResult .fleetsDiffer'), new RegExp(`^The two builds have different fleets: [\\d.,]+ heavy trucks in run ${before + 1} against [\\d.,]+ in run ${before}, on \\d+ links?`));
        const kept = await page.evaluate((number) => window.logisticsToolboxState.runs.find((run) => run.number === number).fleets, before);
        const vehiclesBefore = await stateOf(() => JSON.stringify(window.logisticsToolboxState.links.map((link) => link.vehicles ?? null)));
        // The toolbox's own small buttons, worded as what they do.
        assert.deepEqual(await page.$eval('#scenarioResult [data-use-fleets="heavyTruck"]', (button) => [button.className, button.textContent]), ['button small', `Use run ${before}'s heavy trucks`]);
        await page.click('#scenarioResult [data-use-fleets="heavyTruck"]');
        assert.match(await page.textContent('#scenarioStatus'), new RegExp(`^\\d+ links? given run ${before}'s heavy trucks, as yours on their cards; their other vehicles as they were`));
        const earlier = JSON.parse(vehiclesBefore);
        const given = (await stateOf(() => window.logisticsToolboxState.links.map((link) => {
            const name = (id) => window.logisticsToolboxState.pins.find((pin) => pin.id === id).name;
            return [`${name(link.from)} → ${name(link.to)}`, link.vehicles ?? null, link.basis];
        }))).map((entry, index) => [...entry, earlier[index]]).filter(([key, vehicles]) => kept[key]?.heavyTruck !== undefined && vehicles?.some((item) => item.type === 'heavyTruck'));
        const otherFleet = (vehicles, type) => (vehicles ?? []).find((item) => item.type === type)?.fleet ?? null;
        assert.ok(given.length > 0 && given.every(([key, vehicles, basis, was]) => basis === 'user' && vehicles.every((item) => (item.type === 'heavyTruck' ? item.fleet === Math.round(kept[key].heavyTruck) : item.fleet === otherFleet(was, item.type)))), `each link given run ${before}'s heavy trucks, its other vehicles as they were: ${JSON.stringify(given)}`);
        await page.click('#undoButtonTool');
        assert.equal(await stateOf(() => JSON.stringify(window.logisticsToolboxState.links.map((link) => link.vehicles ?? null))), vehiclesBefore, 'one step undoes it');
        // A network with a port: its result says how long a box waited in the yard, with the yard's normal, in a table
        // that fits the panel.
        // (A network with a port offers the chokepoint scenario, whose form shows the chokepoints' recent traffic from IMF
        // PortWatch: that one fetch is this step's, checked and set aside, so the sample region's own steps still fetch
        // nothing.)
        const requestsBefore = host.requests.length;
        await page.click('[data-add="port"]');
        await clickAt({ lat: -29.97, lon: -19.86 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#selectionCard:not([hidden]) #field-teuPerDay');
        await page.fill('#field-teuPerDay', '12');
        await page.dispatchEvent('#field-teuPerDay', 'change');
        // A port is not linked by itself (one with no links is kept for cargo diverted to it): linked from its card.
        for (const warehouse of ['Warehouse 1', 'Warehouse 2']) {
            const id = await page.evaluate((name) => window.logisticsToolboxState.pins.find((pin) => pin.name === name).id, warehouse);
            await page.selectOption('#selectionCard [data-add-link="out"]', id);
            await settled();
        }
        const builtBefore = await stateOf(() => window.logisticsToolboxState.built.builtAt);
        await page.evaluate(() => document.querySelector('#buildButton').click());
        await page.waitForFunction((at) => window.logisticsToolboxState.built?.builtAt > at && !window.logisticsToolboxState.busy, builtBefore, { timeout: 120000 }).catch(async (error) => fail(new Error(`${error.message}\nBuild: ${await page.textContent('#buildStatus')}\nNetwork: ${await page.textContent('#networkStatus')}\nPorts: ${await stateOf(() => JSON.stringify(window.logisticsToolboxState.pins.filter((pin) => pin.role === 'port').map((pin) => [pin.name, pin.lat, pin.lon])))}`)));
        await page.selectOption('#scenarioSelect', 'fleetChange');
        await page.selectOption('#fleetLanesSelect', 'all');
        await page.fill('#fleetChangeInput', '-50');
        await page.fill('#startInput', '5');
        await page.fill('#durationInput', '10');
        await page.click('#runScenarioButton');
        await page.waitForSelector('#scenarioResult #yardResult', { timeout: 120000 }).catch(fail);
        assert.match(await page.textContent('#yardResult tbody'), /normally 72\.0 h; the longest on day \d+/, await page.evaluate(() => document.querySelector('#yardResult').outerHTML.slice(0, 1500)));
        await fitsPanel('the time in a port\'s yard');
        // On the map, the port's yard: what piles up there does not show on the lanes, so after the run the port has a disc
        // whose area is its time in the yard, red with the longest wait in the scenario's view, teal at its normal in the
        // baseline's, with the hours beside it.
        await page.waitForSelector('#map [data-mark="yard"]', { timeout: 10000 }).catch(fail);
        const yardMark = () => page.evaluate(() => { const group = document.querySelector('#map [data-mark="yard"]'); return { worse: group.classList.contains('worse'), label: group.querySelector('text').textContent, r: Number(group.querySelector('circle').getAttribute('r')) }; });
        const yardDuring = await yardMark();
        assert.ok(yardDuring.worse, JSON.stringify(yardDuring));
        assert.match(yardDuring.label, /^[\d,.]+ h in the yard, normally 72\.0$/);
        assert.equal(await page.isVisible('#legendYard'), true);
        await page.click('#flowView [data-flows="baseline"]');
        const yardNormal = await yardMark();
        assert.deepEqual([yardNormal.worse, yardNormal.label], [false, '72.0 h in the yard']);
        assert.ok(yardDuring.r > 1.2 * yardNormal.r, `the disc grows with the hours: ${yardDuring.r} against ${yardNormal.r}`);
        await page.click('#flowView [data-flows="scenario"]');
        // The yard costs nothing yet: fewer vehicles ran, so running costs fell, and the headline says that is no saving.
        assert.match(await page.textContent('#scenarioResult .headline'), /running costs down .*, while the boxes waiting longer in the yard cost nothing: give the port a yard cost to count them\.$/);
        assert.equal(await page.locator('#scenarioResult .business td:text-is("Yard cost")').count(), 0);
        // Given a yard cost on the port's card, the boxes in the yard are charged it, in the running cost.
        await clickAt(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'port')));
        await page.waitForSelector('#selectionCard:not([hidden]) #field-yardCost');
        assert.equal(await page.evaluate(() => document.querySelector('#field-yardCost').parentElement.querySelector('span.muted').textContent), 'a pallet a day');
        // (A yard cost large enough to put the running cost in crore: money is in INR since step 5.)
        await page.fill('#field-yardCost', '2000000');
        await page.dispatchEvent('#field-yardCost', 'change');
        await page.keyboard.press('Escape');
        const yardPricedAt = await stateOf(() => window.logisticsToolboxState.built.builtAt);
        await page.evaluate(() => document.querySelector('#buildButton').click());
        await page.waitForFunction((at) => window.logisticsToolboxState.built?.builtAt > at && !window.logisticsToolboxState.busy, yardPricedAt, { timeout: 120000 }).catch(fail);
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => [...document.querySelectorAll('#scenarioResult .business td')].some((cell) => cell.textContent === 'Yard cost') && !window.logisticsToolboxState.busy, null, { timeout: 120000 }).catch(fail);
        assert.doesNotMatch(await page.textContent('#scenarioResult .headline'), /cost nothing/);
        assert.match(await page.textContent('#scenarioResult .headline'), /the yard up \d+%/);
        assert.ok(await stateOf(() => window.logisticsToolboxState.scenario.totals.yard.scenario > window.logisticsToolboxState.scenario.totals.yard.baseline));
        // Set beside the run before, three columns of figures share the panel: in rupees the comparison says large sums
        // in crore or lakh, as the headline does, so its labels keep their words whole instead of breaking letter by letter.
        const inRupees = await page.evaluate(() => [...document.querySelectorAll('#scenarioResult .comparison tbody tr')].map((row) => {
            const label = row.cells[0];
            const longest = label.textContent.split(/\s+/).sort((a, b) => b.length - a.length)[0];
            const probe = Object.assign(document.createElement('span'), { textContent: longest });
            probe.style.whiteSpace = 'nowrap';
            label.append(probe);
            const fits = probe.getBoundingClientRect().width <= label.getBoundingClientRect().width;
            probe.remove();
            return { label: label.textContent, fits, figures: [...row.cells].slice(1).map((cell) => cell.textContent) };
        }));
        const runningRow = inRupees.find((row) => row.label === 'Running cost');
        assert.ok(runningRow && runningRow.figures.every((figure) => /^[+−]?[\d,.]+ (crore|lakh)$/.test(figure)), JSON.stringify(runningRow));
        assert.ok(inRupees.every((row) => row.fits), JSON.stringify(inRupees));
        // Each sum said in crore or lakh shows its exact figure on hover, in the comparison and in the headline.
        assert.match(await page.getAttribute('#scenarioResult .comparison tbody tr:last-child td:nth-child(2) .exact', 'title'), /^[\d,]+ INR$/);
        assert.match(await page.getAttribute('#scenarioResult .headline .exact', 'title'), /^[\d,]+ INR$/);
        await fitsPanel('the comparison in rupees');
        // Shown in dollars, for someone who thinks in them: the headline's sums converted and marked, the rupees on hover;
        // the rate said once; what the rise comes to with the rate 10% either way; the comparison in dollars too.
        await page.evaluate(() => { document.querySelector('#money').open = true; });
        const shownAt = await stateOf(() => window.logisticsToolboxState.built.builtAt);
        await page.selectOption('#showInSelect', 'USD');
        await page.waitForFunction(() => /Money is shown in USD/.test(document.querySelector('#scenarioResult')?.textContent ?? ''), null, { timeout: 10000 }).catch(fail);
        // For the eye only: no change to the network, so a model kept in step is not rebuilt and the result stays.
        await page.waitForTimeout(1500);
        assert.deepEqual([await stateOf(() => window.logisticsToolboxState.built.builtAt), await stateOf(() => Boolean(window.logisticsToolboxState.scenario)), await page.locator('#buildStatus .notice.warning').count()], [shownAt, true, 0]);
        assert.match(await page.getAttribute('#scenarioResult .headline .exact', 'title'), /^[\d,]+ USD; [\d,]+ INR at 92\.43 INR a USD$/);
        assert.match(await page.textContent('#scenarioResult .rateRange'), /^With the rate 10% either way \(83\.18 INR a USD to 101\.7 INR a USD\), the (rise|fall) in running costs is between [\d,.]+( million| billion)? and [\d,.]+( million| billion)? USD\.$/);
        assert.match(await page.getAttribute('#scenarioResult .comparison tbody tr:last-child td:nth-child(2) .exact', 'title'), /^[\d,]+ USD; [\d,]+ INR at 92\.43 INR a USD$/);
        assert.match(await page.textContent('#scenarioResult .business'), /Running cost/);
        await fitsPanel('the results in dollars');
        // A figure given in dollars: the port's yard cost. With no rate to the network's money the build is refused, and
        // says why; with the ECB's rates back, it is converted when built, and said where the costs are explained.
        await clickAt(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'port')));
        await page.waitForSelector('#selectionCard:not([hidden]) [data-field-currency="yardCost"]');
        await page.selectOption('#selectionCard [data-field-currency="yardCost"]', 'USD');
        assert.equal(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'port').fields.yardCost.currency), 'USD');
        await page.keyboard.press('Escape');
        await page.click('#rateList [data-rate-delete-ecb]');
        await page.evaluate(() => document.querySelector('#buildButton').click());
        await page.waitForSelector('#buildStatus .notice.error', { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#buildStatus'), /'s yard cost is in USD, and no rate joins USD and INR: add one under Money, or fetch the ECB's\./);
        await page.click('#undoButtonTool');
        assert.equal(await stateOf(() => window.logisticsToolboxState.rates.length), 29, 'deleting the rates undone');
        const dollarsAt = await stateOf(() => window.logisticsToolboxState.built.builtAt);
        await page.evaluate(() => document.querySelector('#buildButton').click());
        await page.waitForFunction((at) => window.logisticsToolboxState.built?.builtAt > at && !window.logisticsToolboxState.busy, dollarsAt, { timeout: 120000 }).catch(fail);
        assert.equal(await stateOf(() => window.logisticsToolboxState.built.conversions.length), 1);
        await page.click('#runScenarioButton');
        await page.waitForFunction(() => document.querySelector('#scenarioResult .costsExplained .conversions') && !window.logisticsToolboxState.busy, null, { timeout: 120000 }).catch(fail);
        assert.match(await page.textContent('#scenarioResult .costsExplained .conversions'), /^Given in another currency.*: yard cost2,000,000 USD a pallet a day at 92\.43 INR a USD \(the ECB's reference rates of 11 Dec 2026, through EUR\)184,850,277\.3 INR$/);
        assert.match(await page.textContent('#scenarioResult .costsExplained'), /Values are in INR, the network's money, as the model counts them/);
        await fitsPanel('a figure given in dollars');
        // Back to the network's money.
        await clickAt(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'port')));
        await page.selectOption('#selectionCard [data-field-currency="yardCost"]', '');
        await page.keyboard.press('Escape');
        await page.selectOption('#showInSelect', '');
        const ours = host.requests.splice(requestsBefore);
        assert.ok(ours.every((url) => /arcgis\.com\/.*Chokepoints/.test(url)), `only the chokepoints' traffic was fetched: ${ours.join(', ')}`);
        noErrors();
    }

    // The candidate undone, step by step, the network is the ten sites it was.
    for (let step = 0; step < 20 && await stateOf(() => window.logisticsToolboxState.pins.length) > placements.length; step += 1) await page.click('#undoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins.length), placements.length);
    assert.equal(await page.locator('#map .site.candidate').count(), 0);

    // 8. Suggestions, only when asked for: ports from the sample's data (nothing fetched), shown hollow, adopted by a click.
    assert.deepEqual(host.requests, [], 'the sample region fetches nothing');
    await page.click('#suggestions summary');
    await page.click('[data-fetch-source="ports"]');
    await page.waitForFunction(() => document.querySelectorAll('#map .site.dropped').length === 2, null, { timeout: 30000 }).catch(fail);
    assert.match(await page.textContent('[data-source-state="ports"]'), /2 found/);
    assert.match(await page.textContent('#candidateList'), /Port Alder/);
    const alder = await stateOf(() => window.logisticsToolboxState.suggestions.ports.candidates.ports[0]);
    await clickAt(alder);
    await page.waitForFunction(() => window.logisticsToolboxState.pins.some((pin) => pin.name === 'Port Alder' && pin.role === 'port'), null, { timeout: 10000 }).catch(fail);
    assert.equal(await page.locator('#map .site.dropped').count(), 1, 'Birch Harbour is still a suggestion');
    assert.equal(await page.isVisible('#portSettings'), true, 'the port settings show once there is a port');
    // A port's time in the yard: 72 hours, assumed, on its card until the port's own figure is given.
    await clickAt(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.name === 'Port Alder')));
    await page.waitForSelector('#selectionCard:not([hidden]) #field-yardHours');
    assert.equal(await page.inputValue('#field-yardHours'), '72');
    assert.equal(await page.evaluate(() => document.querySelector('#field-yardHours').closest('.field').querySelector('.basis').textContent), 'assumed');
    await page.fill('#field-yardHours', '22.7');
    await page.dispatchEvent('#field-yardHours', 'change');
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.name === 'Port Alder').fields.yardHours), { value: 22.7, basis: 'user' });
    // Goods counted in TEU: an assumed figure is said in TEU (a store's 5 pallets a day, 0.5 TEU; a heavy truck's 30, 3),
    // one the user gave as given, and the whole is one step to undo.
    const unitOf = (selector) => page.evaluate((field) => document.querySelector(field).parentElement.querySelector('span.muted').textContent, selector);
    await clickAt(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.name === 'Store 2')));
    await page.waitForSelector('#selectionCard:not([hidden]) #field-demand');
    assert.deepEqual([await page.inputValue('#field-demand'), await unitOf('#field-demand')], ['5', 'pallets a day']);
    await page.click('#goods summary');
    await page.selectOption('#goodsUnitSelect', 'TEU');
    await page.waitForFunction(() => document.querySelector('#field-demand')?.value === '0.5', null, { timeout: 10000 }).catch(fail);
    assert.equal(await unitOf('#field-demand'), 'TEU a day');
    assert.equal(await page.textContent('#goodsSummary'), 'in TEU');
    const heavyCapacity = '#vehicleList [data-type="heavyTruck"] [data-vehicle-field="capacity"]';
    assert.deepEqual([await page.inputValue(heavyCapacity), await unitOf(heavyCapacity)], ['3', 'TEU']);
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.name === 'Store 2').fields.demand.value), 5, 'the assumed figure is kept in pallets, and said in TEU');
    await page.click('#undoButtonTool');
    assert.equal(await stateOf(() => window.logisticsToolboxState.goodsUnit), 'pallets');
    await page.waitForFunction(() => document.querySelector('#field-demand')?.value === '5', null, { timeout: 10000 }).catch(fail);
    assert.equal(await page.inputValue(heavyCapacity), '30');
    // Towns: the top two adopted from the list.
    await page.click('[data-fetch-source="towns"]');
    await page.waitForFunction(() => window.logisticsToolboxState.suggestions.towns, null, { timeout: 30000 }).catch(fail);
    await page.fill('#topN', '2');
    await page.click('#applyTop');
    assert.equal((await pins()).filter((pin) => pin.role === 'customerArea').length, 3);
    assert.equal(await page.locator('#candidateList li.adopted').count(), 2);
    assert.deepEqual(host.requests, [], 'still nothing fetched');
    noErrors();

    // 9. The network saved as a CSV reads back as the same sites and links.
    const download = page.waitForEvent('download');
    await page.click('#saveSitesButton');
    const csv = await readFile(await (await download).path(), 'utf8');
    const parsed = parseSites(csv);
    assert.deepEqual(parsed.errors, []);
    const all = await pins();
    assert.deepEqual([...parsed.sites.ports, ...parsed.sites.zones, ...parsed.sites.towns].map((site) => site.name).sort(), all.map((pin) => pin.name).sort());
    assert.match(csv, /^Harbour shop,store,[-\d.]+,[-\d.]+,20,,,,,Warehouse 1,,,,,$/m);

    // 10. The session, kept with the project, restores the network on reopening.
    const kept = { pins: await pins(), links: (await links()).map((link) => [link.from, link.to, link.basis]) };
    await page.click('#showButton');
    await openWindow(page, host);
    await page.waitForFunction(() => /Restored the session kept with this project/.test(document.querySelector('#regionStatus').textContent), null, { timeout: 30000 }).catch(fail);
    assert.deepEqual(await pins(), kept.pins);
    assert.deepEqual((await links()).map((link) => [link.from, link.to, link.basis]), kept.links);
    assert.ok((await links()).every((link) => link.routed), 'routed again');
    assert.deepEqual(await harbourVehicles(), [{ type: 'smallTruck', fleet: null }], 'a link keeps its vehicles');
    assert.deepEqual(await timeOf(harbourLink.id), { hours: 2, when: 'peak', how: 'yours' }, 'and its travel time');
    assert.equal(await stateOf(() => window.logisticsToolboxState.useCalibration), true, 'and the calibration chosen');
    assert.equal(await stateOf(() => window.logisticsToolboxState.vehicles.find((type) => type.id === 'miniVan').fields.capacity.value), 2.5, 'the catalogue is kept');
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins[2].fields.capacity.value), 400, 'a warehouse keeps its room');
    assert.match(await page.textContent('#buildResult'), /Harbour shop/);
    assert.equal(await page.locator('#map .site.dropped').count(), 2, 'the suggestions asked for are shown again (Birch Harbour and the third town)');
    noErrors();

    // 11. A file of sites loads as pins with their links.
    host.chosen.sites = 'name,kind,latitude,longitude,teuPerDay,from\nNorth mill,supplier,-29.65,-19.7,30,\nHill shop,store,-29.74,-19.7,,Warehouse 1\nNorth depot,warehouse,-29.7,-19.7,,North mill\n';
    await page.click('#sitesButton');
    await page.waitForFunction(() => /3 sites and 2 links from your file/.test(document.querySelector('#sitesStatus').textContent), null, { timeout: 30000 }).catch(fail);
    const fromFile = (await pins()).filter((pin) => ['North mill', 'Hill shop', 'North depot'].includes(pin.name));
    assert.equal(fromFile.length, 3);
    assert.ok((await links()).some((link) => link.to === fromFile.find((pin) => pin.name === 'Hill shop').id && link.basis === 'user'));
    noErrors();

    // 12. A session of the earlier workflow: its kept sites become pins, linked as suggested, and the window says so.
    host.session = { version: 1, place: null, bbox: null, kept: { ports: ['port:way/1008'], zones: ['zone:way/1016'], towns: ['town:node/5004', 'town:node/5005'] }, changes: [['port:way/1008', { teuPerDay: 150 }]], added: [{ id: 'added:1', kind: 'town', name: 'Harbour customers', lat: -29.93, lon: -19.8 }], built: null };
    await openWindow(page, host);
    await page.waitForFunction(() => /kept by the earlier workflow/.test(document.querySelector('#regionStatus').textContent), null, { timeout: 30000 }).catch(fail);
    const migrated = await pins();
    assert.deepEqual(migrated.map((pin) => [pin.name, pin.role]), [['Port Alder', 'port'], ['Alder Industrial Park', 'warehouse'], ['Cedarton', 'customerArea'], ['Dunmore', 'customerArea'], ['Harbour customers', 'customerArea']]);
    assert.equal(await stateOf(() => window.logisticsToolboxState.pins[0].fields.teuPerDay.value), 150);
    assert.equal(await page.textContent('#networkStatus'), '', 'linked as suggested, ready to build');
    noErrors();

    // 12b. Links by rail and by water. The sample region has a railway along its coast and a river barges may take from
    // the coast north to the primary road: a quarry on the coast and a river port up the river, a store by road. The map
    // draws the region's own lakes and rivers; a link is carried by water from its card, by rail from its menu and back
    // by road with M, each undone; one that cannot reach the line says why; the model names its lanes by their mode and
    // offers low water on them; the session keeps how each link goes.
    host.session = null;
    await openWindow(page, host);
    await page.click('#sampleButton');
    await page.waitForSelector('#stepNetwork:not([hidden])', { timeout: 30000 }).catch(fail);
    await settled();
    assert.equal(await page.locator('#map path.water.lake.osm').count(), 2, 'Lake Wren (a relation of two ways, with its island) and Elm Pond');
    assert.equal(await page.locator('#map path.water.river.osm.navigable').count(), 1, 'Alder River, which barges may take; not Mill Brook');
    assert.match(await page.textContent('#coverageSummary'), /Railways\s*\d+ km/);
    assert.match(await page.textContent('#coverageSummary'), /Waterways for barges\s*\d+ km \(by their class or as marked for ships\)/);
    for (const [role, point] of [['supplier', { lat: -29.982, lon: -19.8 }], ['warehouse', { lat: -29.752, lon: -19.8 }], ['store', { lat: -29.74, lon: -19.7 }]]) {
        if (!(await page.locator(`[data-add="${role}"].active`).count())) await page.click(`[data-add="${role}"]`);
        await clickAt(point);
    }
    await page.keyboard.press('Escape');
    await settled();
    const [quarry, riverPort] = await pins();
    const supply = (await links()).find((link) => link.from === quarry.id && link.to === riverPort.id);
    const modeOf = (id) => page.evaluate((linkId) => window.logisticsToolboxState.links.find((link) => link.id === linkId).mode ?? 'road', id);
    await clickAt(quarry);
    await page.click(`#selectionCard [data-select-link="${supply.id}"]`);
    // By water, from its card: a barge is added to the catalogue, its figures assumed, and the link runs along the river.
    assert.equal(await page.isChecked('#selectionCard [data-link-mode][value="road"]'), true);
    await page.check('#selectionCard [data-link-mode][value="water"]');
    await settled();
    assert.equal(await modeOf(supply.id), 'water');
    assert.match(await page.textContent('#undoText'), /^The link goes by water, on a barge added under Vehicles with assumed figures\.$/);
    // Timed at the barge's 12 km/h, as the model takes it, not at the waterway's own; no driving directions offered.
    const riverLeg = await page.evaluate((id) => window.logisticsToolboxState.links.find((link) => link.id === id).leg, supply.id);
    assert.match(await page.textContent('#selectionCard'), new RegExp(`${riverLeg.kilometres.toFixed(1)} km, ${(riverLeg.kilometres / 12).toFixed(1)} h along the navigable waterway at the barge's speed\\. Your link\\.`));
    assert.equal(await page.locator('#selectionCard [data-directions]').count(), 0);
    // Its time, empty, said as the line's and the gates' (a short ride with two hours at the gates reads oddly otherwise).
    assert.match(await page.textContent('#selectionCard .travelTime'), /Empty: [\d\w ]+ on the navigable waterway and 2 h at the gates \(loading and unloading, assumed\), [\d\w ]+ in all\./);
    assert.match(await page.textContent('#selectionCard .vehicleChoice'), /Barge/);
    assert.equal(await page.locator(`#map path.link.by-water[data-link="${supply.id}"]`).count(), 1);
    assert.deepEqual([await page.isVisible('#legendWater'), await page.isVisible('#legendRail')], [true, false], 'the legend says what blue is');
    const barge = await stateOf(() => window.logisticsToolboxState.vehicles.find((type) => type.mode === 'water'));
    assert.deepEqual([barge.name, barge.fields.capacity], ['Barge', { value: 2000, basis: 'assumed' }]);
    // A store's link goes by road: rail and water are offered on its card, but not to be chosen, and say why.
    const storeLink = (await links()).find((link) => link.from === riverPort.id);
    await clickAt(riverPort);
    await page.click(`#selectionCard [data-select-link="${storeLink.id}"]`);
    assert.equal(await page.isDisabled('#selectionCard [data-link-mode][value="water"]'), true);
    assert.match(await page.getAttribute('#selectionCard label:has([data-link-mode][value="rail"])', 'title'), /^A link to a store goes by road/);
    // By rail, from the link's menu: the river port is far from the railway on the coast, so the link says so, in red,
    // and the network cannot be built until it goes otherwise.
    await clickAt(quarry);
    await page.click(`#selectionCard [data-select-link="${supply.id}"]`);
    await page.keyboard.press('m');
    await settled();
    assert.equal(await modeOf(supply.id), 'road', 'M from water wraps round to road');
    await page.keyboard.press('Control+z');
    await settled();
    assert.equal(await modeOf(supply.id), 'water', 'and is undone');
    const onRiverLink = await linkPoint(supply.id);
    await page.mouse.click(onRiverLink.x, onRiverLink.y, { button: 'right' });
    await page.click('#contextMenu button:has-text("Carry it by rail")');
    await settled();
    assert.equal(await modeOf(supply.id), 'rail');
    assert.match(await page.textContent('#selectionCard .problemText'), /^Warehouse 1 is more than 15 km from any railway loaded, so Supplier 1 → Warehouse 1 cannot go by rail\./);
    assert.equal(await page.locator(`#map path.link.problem[data-link="${supply.id}"]`).count(), 1);
    assert.match(await page.textContent('#networkStatus'), /km from any railway loaded/);
    assert.equal(await page.isDisabled('#buildButton'), true);
    await page.check('#selectionCard [data-link-mode][value="water"]');
    await settled();
    // Chilled goods go by refrigerated vehicles of the link's own mode: a barge must be one, or the link goes by road.
    assert.match(await page.textContent('#networkStatus'), /Supplier 1 → Warehouse 1 goes by water and carries Chilled and Frozen, which need a refrigerated vehicle, and no vehicle type that runs by water is one\. Tick Refrigerated on one under Vehicles, or carry the link by road\./);
    await page.click('#vehicles summary');
    assert.equal(await page.inputValue(`#vehicleList [data-type="${barge.id}"] [data-vehicle-mode]`), 'water');
    await page.check(`#vehicleList [data-type="${barge.id}"] [data-vehicle-cold]`);
    await settled();
    assert.doesNotMatch(await page.textContent('#networkStatus'), /refrigerated/);
    // Built: its lane by water, on barges, low water offered on it.
    await page.click('#buildButton');
    await page.waitForSelector('#buildStatus .notice.ok, #buildStatus .notice.error', { timeout: 60000 }).catch(fail);
    assert.match(await page.textContent('#buildStatus'), /^1 supplier, 1 road lane, 1 lane by water, 1 store and customer area served/);
    assert.ok(await stateOf(() => window.logisticsToolboxState.built.lanes.some((lane) => /^Water Supplier 1 → Warehouse 1/.test(lane.name) && lane.mode === 'water' && lane.vehicles[0].name === 'Barge')));
    // Offered as low water, a lane going by water.
    assert.equal(await page.textContent('#scenarioSelect option[value="lowWater"]'), 'Low water');
    await page.selectOption('#scenarioSelect', 'lowWater');
    assert.match(await page.textContent('#lowWaterIntro'), /^A river runs low/);
    assert.equal(await page.isVisible('#lowWaterShareInput'), true);
    assert.match(await page.textContent('#lowWaterHint'), /^Supplier 1 → Warehouse 1: [\d.]+ pallets a day on \d+ vehicles?\. Each carries what its vehicles can at that share/);
    await page.selectOption('#lowWaterModeSelect', 'moreVehicles');
    assert.match(await page.textContent('#lowWaterHint'), /They would need \d+ vehicles to carry what they do/);
    // With an engine: run, it says what it changed.
    if (process.env.KONJUGATE_ENGINE === 'export') {
        await page.selectOption('#lowWaterModeSelect', 'wait');
        await page.fill('#startInput', '5');
        await page.fill('#durationInput', '10');
        await page.click('#runScenarioButton');
        await page.waitForSelector('#scenarioResult table, #scenarioStatus .notice.error', { timeout: 120000 }).catch(fail);
        assert.equal(await page.locator('#scenarioStatus .notice.error').count(), 0, await page.textContent('#scenarioStatus'));
        assert.match((await page.textContent('#scenarioResult')).trim(), /^Low water on Supplier 1 → Warehouse 1 from day 5 for 10 days: vehicles load 40% of what they can carry, orders waiting for room\./);
    }
    // The session keeps how the link goes, and the barge.
    await page.click('#showButton');
    await openWindow(page, host);
    await page.waitForFunction(() => /Restored the session kept with this project/.test(document.querySelector('#regionStatus').textContent), null, { timeout: 30000 }).catch(fail);
    await settled();
    assert.equal(await modeOf(supply.id), 'water');
    assert.ok(await page.evaluate((id) => window.logisticsToolboxState.links.find((link) => link.id === id).leg?.kilometres > 20, supply.id), 'routed along the river again');
    assert.ok(await stateOf(() => window.logisticsToolboxState.vehicles.some((type) => type.mode === 'water')));
    noErrors();

    // 12c. A maker: placed with 7, its recipe on its card (the first category made from the second, assumed, then
    // chosen and undone), what it lacks said in the Network step, then linked and built into a model that makes one
    // category from another.
    host.session = null;
    await openWindow(page, host);
    await page.click('#sampleButton');
    await page.waitForSelector('#stepNetwork:not([hidden])', { timeout: 30000 }).catch(fail);
    await settled();
    for (const [key, point] of [['1', { lat: -29.72, lon: -19.88 }], ['7', { lat: -29.9, lon: -19.7 }], ['3', { lat: -29.76, lon: -19.5 }], ['4', { lat: -29.85, lon: -19.69 }]]) {
        await page.keyboard.press(key);
        await clickAt(point);
    }
    await page.keyboard.press('Escape');
    await settled();
    const [mill, maker] = await pins();
    assert.equal(maker.role, 'maker');
    assert.equal(await page.locator('#map .site.maker').count(), 1, 'drawn as a maker');
    await clickAt(maker);
    assert.equal(await page.inputValue('#recipeMakes'), 'ambient');
    assert.equal(await page.inputValue('#recipeUses'), 'chilled');
    assert.match(await page.textContent('#selectionCard .recipe'), /Recipe assumed.*Chilled keeps 10 days and Ambient keeps\./s);
    assert.match(await page.textContent('#networkStatus'), /Maker 1 makes from Chilled, and nothing brings it any: link a supplier of Chilled, or a warehouse, to it\./);
    await page.selectOption('#recipeUses', 'frozen');
    await settled();
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'maker').recipe), { makes: 'ambient', uses: 'frozen', basis: 'user' });
    await page.keyboard.press('Control+z');
    await settled();
    assert.deepEqual(await stateOf(() => window.logisticsToolboxState.pins.find((pin) => pin.role === 'maker').recipe), { makes: 'ambient', uses: 'chilled', basis: 'assumed' }, 'and undone');
    // Linked from the supplier, from the maker's card: built, the maker's lanes in the model.
    await clickAt(maker);
    await page.selectOption('#selectionCard [data-add-link="in"]', mill.id);
    await settled();
    assert.doesNotMatch(await page.textContent('#networkStatus'), /nothing brings it any/);
    await page.click('#buildButton');
    await page.waitForSelector('#buildStatus .notice.ok, #buildStatus .notice.error', { timeout: 60000 }).catch(fail);
    assert.equal(await page.locator('#buildStatus .notice.error').count(), 0, await page.textContent('#buildStatus'));
    const makerLanes = await stateOf(() => window.logisticsToolboxState.built.lanes.map((lane) => lane.name).filter((name) => /Maker 1/.test(name)));
    assert.ok(makerLanes.includes('Road Supplier 1 → Maker 1: Chilled') && makerLanes.includes('Road Maker 1 → Warehouse 1: Ambient'), makerLanes.join(', '));
    noErrors();

    // 13. A searched region: the roads and place names alone; ports fetched only when asked for, with their activity.
    host.requests.length = 0;
    host.session = null;
    await openWindow(page, host);
    await page.fill('#searchInput', 'Port Alder');
    await page.click('#searchButton');
    await page.click('#searchResults button[data-index="0"]');
    await page.selectOption('#roadLevelSelect', 'city');
    // 25 km around the place is too large an area to fetch city streets for from the public server (a file would do);
    // 10 km is not.
    assert.match(await page.textContent('#areaSize'), /too large to fetch from the public map server \(40 km across for city streets\): read it from a file instead/);
    assert.equal(await page.isDisabled('#fetchButton'), true);
    await page.fill('#marginInput', '10');
    await page.dispatchEvent("#marginInput", "change");
    assert.match(await page.textContent('#areaSize'), /^\d+ × \d+ km(\. A large area: loading from the map server may take a minute\.)?$/);
    await page.click('#fetchButton');
    await page.waitForSelector('#stepNetwork:not([hidden])', { timeout: 60000 }).catch(fail);
    await settled();
    const queries = () => host.requests.filter((url) => url.includes('/api/interpreter')).map((url) => new URL(url).searchParams.get('data'));
    assert.ok(queries().length >= 4 && queries().every((query) => query.includes('"highway"') || query.includes('"place"') || query.includes('"natural"="water"') || query.includes('"railway"="rail"')), 'roads, place names, water and railways only');
    assert.ok(queries().some((query) => query.includes('"natural"="water"')) && queries().some((query) => query.includes('"railway"="rail"')), 'water and railways with the roads');
    assert.ok(queries().filter((query) => query.includes('"highway"')).every((query) => /secondary\|tertiary/.test(query)), 'city streets asked for');
    assert.equal(host.requests.filter((url) => url.includes('arcgis')).length, 0, 'no port activity yet');
    assert.equal(await page.locator('#map .site').count(), 0);
    await page.click('#suggestions summary');
    await page.click('[data-fetch-source="ports"]');
    await page.waitForFunction(() => window.logisticsToolboxState.suggestions.ports, null, { timeout: 60000 }).catch(fail);
    assert.ok(queries().some((query) => query.includes('"landuse"="port"')), 'ports fetched when asked for');
    assert.ok(!queries().some((query) => query.includes('"building"="warehouse"')), 'warehouses not fetched');
    assert.equal(host.requests.filter((url) => url.includes('arcgis')).length, 2, 'the PortWatch ports and Alder\'s history');
    assert.match(await page.textContent('#candidateList'), /IMF PortWatch \(Alder\)/);
    assert.match(await page.textContent('#attribution'), /IMF PortWatch/);
    noErrors();

    // 13b. What was fetched is kept on this computer: the same area loads again with nothing fetched, and says when it
    // was fetched; Load fresh fetches it again; Clear empties the cache.
    const interpreter = () => host.requests.filter((url) => url.includes('/api/interpreter')).length;
    assert.match(await page.textContent('#cacheSummary'), /Roads fetched from map servers, kept on this computer: [\d,.]+ (KB|MB|GB), fetched from \d+ [A-Z][a-z]+ \d{4}/);
    assert.match(await page.textContent('#dataAgeText'), /^Roads fetched on .+\.$/);
    assert.ok(!/from the cache/.test(await page.textContent('#dataAgeText')), 'fetched from the servers the first time');
    const fetchedBefore = interpreter();
    const statusBefore = host.requests.filter((url) => url.endsWith('/api/status')).length;
    await page.click('#fetchButton');
    await page.waitForFunction(() => document.querySelectorAll('#fetchProgress li.done').length === 4, null, { timeout: 30000 }).catch(fail);
    await settled();
    assert.equal(interpreter(), fetchedBefore, 'nothing fetched: the roads, place names, water and railways came from the cache');
    assert.equal(host.requests.filter((url) => url.endsWith('/api/status')).length, statusBefore, 'and the server was not even asked whether it is busy');
    assert.match(await page.textContent('#fetchProgress'), /from the cache, fetched/);
    assert.match(await page.textContent('#dataAgeText'), /from the cache\.$/);
    // Ports asked for again: their answers, and PortWatch's, come from the cache too.
    const arcgisBefore = host.requests.filter((url) => url.includes('arcgis')).length;
    await page.click('[data-fetch-source="ports"]');
    await page.waitForFunction(() => window.logisticsToolboxState.suggestions.ports, null, { timeout: 30000 }).catch(fail);
    assert.equal(interpreter(), fetchedBefore);
    assert.equal(host.requests.filter((url) => url.includes('arcgis')).length, arcgisBefore);
    assert.match(await page.textContent('[data-source-state="ports"]'), /found, fetched .+ \(kept\)/);
    // Load fresh: everything fetched again from the servers, and kept again.
    await page.click('#dataAgeFresh');
    await page.waitForFunction(() => document.querySelectorAll('#fetchProgress li.done').length === 4, null, { timeout: 30000 }).catch(fail);
    await settled();
    assert.ok(interpreter() > fetchedBefore, 'fetched again');
    assert.ok(!/from the cache/.test(await page.textContent('#dataAgeText')));
    // Clear: the cache is emptied, and says so.
    // What is kept from the map servers is under Manage maps, a sheet over the steps.
    await page.click('#manageMapsButton');
    await page.click('#clearCacheButton');
    await page.waitForFunction(() => /No roads fetched from map servers kept on this computer yet/.test(document.querySelector('#cacheSummary').textContent), null, { timeout: 10000 }).catch(fail);
    assert.match(await page.textContent('#undoText'), /^Cleared [\d.]+ MB of kept maps\./);
    assert.equal((await host.cache.info()).entries, 0);
    // Done (or Escape) closes the sheet, and the steps are as they were beneath it.
    await page.click('#manageMapsDone');
    assert.equal(await page.isVisible('#manageMaps'), false);
    noErrors();

    // 14. On a Mac: ⌘ and ⌫ in every label, ⌘Z to undo (Control+Z does nothing), ⌘-click to add to the selection, and
    // Control-click opens the menu without selecting.
    const macPage = await context.newPage();
    macPage.on('pageerror', (error) => log.push(`pageerror: ${error.message}`));
    await macPage.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }));
    const macHost = await createHost();
    await openWindow(macPage, macHost);
    await macPage.click('#sampleButton');
    await macPage.waitForSelector('#stepNetwork:not([hidden])', { timeout: 30000 }).catch(fail);
    const macScreen = (point) => macPage.evaluate(({ lat, lon }) => {
        const bbox = window.logisticsToolboxState.roads.map.bbox;
        const origin = { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 };
        const svg = document.querySelector('#map');
        const p = svg.createSVGPoint();
        p.x = (lon - origin.lon) * Math.cos(origin.lat * Math.PI / 180) * 111.32;
        p.y = -(lat - origin.lat) * 111.32;
        const s = p.matrixTransform(svg.getScreenCTM());
        return { x: s.x, y: s.y };
    }, point);
    const macPins = () => macPage.evaluate(() => window.logisticsToolboxState.pins.length);
    await macPage.keyboard.press('4');
    const one = await macScreen({ lat: -29.95, lon: -19.72 });
    const two = await macScreen({ lat: -29.85, lon: -19.69 });
    await macPage.mouse.click(one.x, one.y);
    await macPage.mouse.click(two.x, two.y);
    await macPage.keyboard.press('Escape');
    assert.equal(await macPins(), 2);
    await macPage.keyboard.press('?');
    const macList = await macPage.textContent('#shortcutList');
    assert.match(macList, /⌘Z.*⇧⌘Z.*⌘A.*⌘D/s);
    assert.match(macList, /⌫ \(delete\) or ⌦.*Delete what is selected/s);
    assert.match(macList, /Right-click or Control-click/);
    assert.ok(!/Ctrl/.test(macList), 'no Ctrl on a Mac');
    await macPage.keyboard.press('Escape');
    await macPage.keyboard.press('Control+z');
    assert.equal(await macPins(), 2, 'Control+Z is not undo on a Mac');
    await macPage.keyboard.press('Meta+z');
    assert.equal(await macPins(), 1, '⌘Z undoes');
    await macPage.keyboard.press('Meta+Shift+z');
    assert.equal(await macPins(), 2, '⇧⌘Z redoes');
    // ⌘-click adds to the selection; Control-click opens the menu and selects only what it was opened on.
    await macPage.mouse.click(one.x, one.y);
    await macPage.keyboard.down('Meta');
    await macPage.mouse.click(two.x, two.y);
    await macPage.keyboard.up('Meta');
    assert.equal(await macPage.evaluate(() => window.logisticsToolboxState.selection.length), 2);
    await macPage.keyboard.press('Escape');
    await macPage.keyboard.down('Control');
    await macPage.mouse.click(one.x, one.y);
    await macPage.keyboard.up('Control');
    await macPage.waitForSelector('#contextMenu:not([hidden])', { timeout: 5000 }).catch(fail);
    assert.equal(await macPage.evaluate(() => window.logisticsToolboxState.selection.length), 1);
    assert.match(await macPage.textContent('#contextMenu'), /Duplicate⌘D.*Delete⌫/s);
    await macPage.close();
    noErrors();

    // 8. Map files: roads read from OpenStreetMap extracts kept on this computer, with no map server. A small invented
    // town: a grid of streets, primary ones around it, and its name.
    {
        const { writeOsmPbf } = await import('../fixtures/osmPbfFixture.mjs');
        const { mkdtemp, writeFile } = await import('node:fs/promises');
        const disk = await mkdtemp(join(tmpdir(), 'konjugate-window-maps-'));
        const onDisk = async (name, bytes) => { const path = join(disk, name); await writeFile(path, bytes); return path; };
        const side = 6;
        const at = (row, column) => ({ id: 1 + row * side + column, lat: 40 + row * 0.01, lon: 10 + column * 0.01 });
        const nodes = Array.from({ length: side * side }, (_unused, index) => at(Math.floor(index / side), index % side));
        nodes.push({ id: 900, lat: 40.025, lon: 10.025, tags: { place: 'town', name: 'Gridtown' } });
        const ways = [];
        for (let line = 0; line < side; line += 1) {
            const edge = line === 0 || line === side - 1;
            ways.push({ id: 1000 + line, nodes: Array.from({ length: side }, (_unused, column) => at(line, column).id), tags: { highway: edge ? 'primary' : 'tertiary', name: `Row ${line}` } });
            ways.push({ id: 2000 + line, nodes: Array.from({ length: side }, (_unused, row) => at(row, line).id), tags: { highway: edge ? 'primary' : 'tertiary', name: `Column ${line}` } });
        }
        // A pond in the middle of the town and a railway along its south edge, read with the roads.
        nodes.push({ id: 950, lat: 40.012, lon: 10.012 }, { id: 951, lat: 40.012, lon: 10.018 }, { id: 952, lat: 40.018, lon: 10.018 }, { id: 953, lat: 40.018, lon: 10.012 });
        nodes.push({ id: 960, lat: 39.998, lon: 10.0 }, { id: 961, lat: 39.998, lon: 10.05 });
        ways.push({ id: 3000, nodes: [950, 951, 952, 953, 950], tags: { natural: 'water', name: 'Town Pond' } }, { id: 3001, nodes: [960, 961], tags: { railway: 'rail', usage: 'main' } });
        const town = { south: 39.99, west: 9.99, north: 40.06, east: 10.06 };
        const requestsBefore = host.requests.length;
        await page.click('#sampleButton');
        await page.waitForFunction(() => !document.querySelector('#fetchButton').disabled);
        // Manage maps, a sheet over the steps: nothing kept yet, and each server's downloads to browse, no server to choose
        // first (which one a link is from is read from the link).
        await page.click('#manageMapsButton');
        assert.equal(await page.isVisible('#manageMaps'), true);
        assert.match(await page.textContent('#manageMapsUsage'), /^No map files kept yet/);
        assert.equal(await page.$('#mapServerSelect'), null);
        assert.equal(await page.textContent('#mapServerLinks'), 'Geofabrik ↗, OpenStreetMap France ↗ or BBBike ↗');
        await page.click('#mapServerLinks [data-server="bbbike"]');
        await page.waitForFunction(() => /BBBike/.test(document.querySelector('#undoToast')?.textContent ?? ''));
        assert.equal(host.opened.at(-1), 'https://download.bbbike.org/osm/bbbike/');
        await page.click('#mapServerLinks [data-server="geofabrik"]');
        for (let tries = 0; host.opened.at(-1) !== 'https://download.geofabrik.de/' && tries < 50; tries += 1) await page.waitForTimeout(100);
        assert.equal(host.opened.at(-1), 'https://download.geofabrik.de/');
        // Files of the user's: the dialog offers .osm.pbf files only, and another chosen all the same is refused with
        // nothing kept, a good one beside it included.
        host.chosen.store = [await onDisk('switzerland-latest-free.shp.zip', Buffer.from('not a map')), await onDisk('gridtown.osm.pbf', writeOsmPbf({ nodes, ways }))];
        await page.click('#addMapButton');
        await page.waitForFunction(() => /was not kept/.test(document.querySelector('#mapLibraryStatus').textContent));
        assert.match(await page.textContent('#mapLibraryStatus'), /^switzerland-latest-free\.shp\.zip was not kept: only \.osm\.pbf files are kept here\.$/);
        assert.deepEqual(host.storeDialog, { title: 'OpenStreetMap extracts (.osm.pbf) to keep', filters: [{ name: '.osm.pbf', extensions: ['pbf'] }] });
        assert.match(await page.textContent('#manageMapsUsage'), /^No map files kept yet/);
        // A country's file added with no place chosen: copied in, marked as the user's, and its cities and towns offered to
        // choose the place from, since it covers more than is read whole.
        const continent = writeOsmPbf({ nodes: [...nodes, { id: 901, lat: 45, lon: 15, tags: { place: 'city', name: 'Fernstadt', 'name:en': 'Far City', population: '2400000' } }, { id: 902, lat: 44, lon: 14, tags: { place: 'suburb', name: 'A suburb' } }], ways, bounds: { south: 30, west: 0, north: 50, east: 20 } });
        host.chosen.store = [await onDisk('continent.osm.pbf', continent)];
        await page.click('#addMapButton');
        await page.waitForSelector('#filePlaceFilter');
        assert.equal(await page.isVisible('#manageMaps'), false, 'the sheet gives way to the places');
        assert.match(await page.textContent('#regionStatus'), /^continent\.osm\.pbf covers an area that is [\d,]+ km across: more than is read whole \(250 km\)\. Choose the place to read from it, below: its 2 cities and towns, the largest first\. No map server is asked\.$/);
        const offered = () => page.$$eval('#searchResults li[data-name]:not([hidden]) button', (buttons) => buttons.map((button) => button.textContent.replace(/\s+/g, ' ').trim()));
        assert.deepEqual(await offered(), ['Far City Fernstadt city · 2.4 million people', 'Gridtown town']);
        await page.fill('#filePlaceFilter', 'grid');
        assert.deepEqual(await offered(), ['Gridtown town']);
        await page.click('#searchResults li[data-name]:not([hidden]) button');
        assert.equal(await page.textContent('#chosenName'), 'Gridtown, from continent.osm.pbf');
        // The place card says where the roads come from: the file in hand.
        await page.waitForFunction(() => /^From continent\.osm\.pbf$/.test(document.querySelector('#sourceText').textContent));
        assert.deepEqual(await page.evaluate(() => ['#fetchButton', '#extractHereButton', '#downloadLoadButton'].map((id) => !document.querySelector(id).hidden)), [false, true, false]);
        // How far around it: a slider and a figure in step, from 1 km (a point has no extent of its own) to 500.
        const area = async (kilometres, level) => {
            await page.selectOption('#roadLevelSelect', level);
            await page.fill('#marginInput', String(kilometres));
            await page.dispatchEvent('#marginInput', 'change');
            return page.evaluate(() => [document.querySelector('#marginRange').value, document.querySelector('#areaSize').textContent, document.querySelector('#fetchButton').disabled, document.querySelector('#extractHereButton').disabled]);
        };
        const [range, size, noServer, noFile] = await area(300, 'major');
        assert.deepEqual([range, noServer, noFile], ['300', true, false]);
        assert.match(size, /^\d+ × \d+ km: read from continent\.osm\.pbf, in hand\.$/);
        assert.equal(await page.textContent('#stepRegionSummary'), 'Gridtown · 300 km', 'the step says the area chosen, as it is chosen');
        assert.deepEqual((await area(900, 'major')).slice(0, 1), ['500'], 'at most 500 km around it');
        const [, citySize, , cityNoFile] = await area(60, 'city');
        assert.match(citySize, /too large for city streets, which are read for areas up to 100 km across/);
        assert.equal(cityNoFile, true);
        assert.deepEqual((await area(0, 'major')).slice(0, 1), ['10'], 'a place of a file is given some area around it');
        await page.evaluate(() => { const slider = document.querySelector('#marginRange'); slider.value = '40'; slider.dispatchEvent(new Event('input')); });
        assert.equal(await page.inputValue('#marginInput'), '40', 'the slider sets the figure');
        await area(10, 'city');
        // Load roads: while the file is read, a bar says how far it has got (held open here to look at it).
        let release;
        host.holdImport = new Promise((resolve) => { release = resolve; });
        await page.click('#extractHereButton');
        await page.waitForSelector('#readingBar');
        await page.evaluate(() => window.logisticsProgress({ stage: 'import', importerId: 'region', done: 500, total: 1000, message: 'Reading the roads of continent.osm.pbf' }));
        assert.equal(await page.evaluate(() => document.querySelector('#readingBar').value), 500);
        assert.match(await page.textContent('#readingText'), /^Reading the roads of continent\.osm\.pbf: 50%, \d+ s/);
        host.holdImport = null;
        release();
        await page.waitForSelector('#fetchProgress li.done');
        assert.equal(await page.locator('#readingBar').count(), 0, 'the bar goes when the reading is done');
        assert.ok(host.progress.some((item) => /^Reading the roads of continent\.osm\.pbf$/.test(item.message)), 'the importer said how far it had got');
        assert.equal(await page.textContent('#fetchProgress li.done'), 'Roads and city streets12 roads and 1 place names, from continent.osm.pbf');
        await page.waitForFunction((name) => document.querySelector('#dataAgeText').textContent.startsWith(`Roads read from ${name} `), 'continent.osm.pbf', { timeout: 30000 }).catch(fail);
        assert.equal(await page.textContent('#dataAgeText'), 'Roads read from continent.osm.pbf (yours): as fresh as the file.');
        // More around it is read again from the file in hand, with no dialog, whatever the public server would take.
        await area(300, 'major');
        await page.click('#extractHereButton');
        await page.waitForFunction(() => /^Roads4 roads and 1 place names, from continent\.osm\.pbf$/.test(document.querySelector('#fetchProgress li.done')?.textContent ?? ''));
        assert.deepEqual(host.requests.slice(requestsBefore).filter((url) => /overpass|nominatim/.test(url)), []);
        // Two files at a border added together, no place chosen: read whole, as one map, a street in both once; the one
        // whose data is two months old is kept in red.
        await page.click('#sampleButton');
        await page.waitForFunction(() => !document.querySelector('#fetchButton').disabled);
        const westNodes = nodes.filter((node) => node.lon <= 10.025 || node.tags);
        const eastNodes = nodes.filter((node) => node.lon >= 10.025);
        const crossing = (list) => ways.filter((way) => way.nodes.every((id) => list.some((node) => node.id === id)));
        host.chosen.store = [
            await onDisk('west.osm.pbf', writeOsmPbf({ nodes: westNodes, ways: crossing(westNodes), bounds: { ...town, east: 10.03 }, dataDate: new Date(Date.now() - 2 * 86400000).toISOString() })),
            await onDisk('east.osm.pbf', writeOsmPbf({ nodes: eastNodes, ways: crossing(eastNodes), bounds: { ...town, west: 10.02 }, dataDate: new Date(Date.now() - 60 * 86400000).toISOString() }))
        ];
        await page.click('#manageMapsButton');
        await page.click('#addMapButton');
        await page.waitForFunction(() => /from west\.osm\.pbf and east\.osm\.pbf$/.test(document.querySelector('#fetchProgress li.done')?.textContent ?? ''), null, { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#fetchProgress li.done'), /^Roads and city streets\d+ roads and 1 place names, from west\.osm\.pbf and east\.osm\.pbf$/);
        await page.waitForFunction((name) => document.querySelector('#dataAgeText').textContent.startsWith(`Roads read from ${name} `), 'west.osm.pbf and east.osm.pbf', { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#dataAgeText'), /^Roads read from west\.osm\.pbf and east\.osm\.pbf \(yours\): OpenStreetMap as of \d+ \w+ \d{4}\.$/);
        assert.ok(!(await host.call('restoreSession', {})).inputs.some((input) => input.role === 'extract'), 'the files are not kept with the session, only what was read from them');
        // The step says what is kept, and that one may be out of date.
        assert.match(await page.textContent('#mapLibrarySummary'), /^3 kept, \d+ KB · 1 may be out of date$/);
        await page.click('#manageMapsButton');
        const rows = () => page.$$eval('#mapList li[data-map]', (items) => items.map((item) => [item.className, item.querySelector('.what').textContent, item.querySelector('.about').textContent.replace(/\s+/g, ' ').trim()]));
        const east = (await rows()).find((row) => row[1] === 'east.osm.pbf');
        assert.equal(east[0], 'old');
        assert.match(east[2], /^roads as of \d+ \w+ \d{4} · may be out of date: its data is 60 days old · \d+ KB · yours, added \d+ \w+ \d{4}$/);
        // A link from another server: kept with where it came from, its checksum checked.
        host.downloads['https://download.openstreetmap.fr/extracts/europe/gridtown.osm.pbf'] = writeOsmPbf({ nodes, ways, bounds: town, dataDate: new Date(Date.now() - 86400000).toISOString() });
        await page.fill('#mapLinkInput', 'https://example.com/gridtown.osm.pbf');
        await page.click('#mapLinkButton');
        assert.match(await page.textContent('#mapLibraryStatus'), /not from example\.com/);
        await page.fill('#mapLinkInput', 'https://download.openstreetmap.fr/extracts/europe/gridtown.osm.pbf');
        await page.click('#mapLinkButton');
        await page.waitForFunction(() => document.querySelectorAll('#mapList li[data-map]').length === 4);
        assert.match(await page.textContent('#mapLibraryStatus'), /^gridtown\.osm\.pbf is downloaded from OpenStreetMap France and kept on this computer, its checksum matched\.$/);
        assert.ok(host.progress.some((item) => item.stage === 'download' && item.done > 0), 'the download said how far it had got');
        assert.ok((await rows()).some((row) => row[1] === 'gridtown.osm.pbf' && /from OpenStreetMap France/.test(row[2])));
        // Update: downloaded again from the same address, the copy replaced.
        const gridtownId = await page.evaluate(() => window.logisticsToolboxState.library.find((file) => file.name === 'gridtown.osm.pbf').id);
        await page.click(`#mapList [data-update-map="${gridtownId}"]`);
        await page.waitForFunction((id) => /is updated/.test(document.querySelector('#mapLibraryStatus').textContent) && !document.querySelector(`#mapList [data-map="${id}"]`), gridtownId);
        assert.equal((await rows()).filter((row) => row[1] === 'gridtown.osm.pbf').length, 1, 'one copy, the new one');
        // A download that drops keeps what arrived: listed under Manage maps, resumed from the byte where it stopped (only the
        // rest asked for), or discarded on a second press.
        const droppedUrl = 'https://download.openstreetmap.fr/extracts/europe/dropped.osm.pbf';
        host.downloads[droppedUrl] = host.downloads['https://download.openstreetmap.fr/extracts/europe/gridtown.osm.pbf'];
        const half = Math.floor(host.downloads[droppedUrl].length / 2);
        host.dropAt[droppedUrl] = half;
        await page.fill('#mapLinkInput', droppedUrl);
        await page.click('#mapLinkButton');
        await page.waitForSelector('#partialList li[data-partial]');
        assert.match(await page.textContent('#mapLibraryStatus'), /connection reset\. What arrived is kept: downloading it again continues from there, or Manage maps can resume or discard it\.$/);
        assert.match(await page.textContent('#mapLibrarySummary'), /1 download unfinished$/);
        assert.match(await page.textContent('#partialList .about'), /^.+ of .+ · from OpenStreetMap France, stopped \d+ \w+ \d{4}$/);
        assert.equal((await rows()).filter((row) => row[1] === 'dropped.osm.pbf').length, 0, 'half a file is not a map');
        host.rangesAsked.length = 0;
        await page.click('#partialList [data-resume-download]');
        await page.waitForFunction(() => document.querySelector('#partialBox').hidden && /dropped\.osm\.pbf is downloaded/.test(document.querySelector('#mapLibraryStatus').textContent));
        assert.deepEqual(host.rangesAsked, [half], 'only the rest was asked for');
        assert.ok(host.progress.some((item) => item.stage === 'download' && item.resumedFrom === half), 'the window was told where it continued from');
        assert.match(await page.textContent('#mapLibraryStatus'), /its checksum matched/);
        const droppedRemove = `#mapList [data-remove-map="${await page.evaluate(() => window.logisticsToolboxState.library.find((file) => file.name === 'dropped.osm.pbf').id)}"]`;
        await page.click(droppedRemove);
        await page.click(droppedRemove);
        await page.waitForFunction(() => !window.logisticsToolboxState.library.some((file) => file.name === 'dropped.osm.pbf'));
        host.dropAt[droppedUrl] = half;
        await page.fill('#mapLinkInput', droppedUrl);
        await page.click('#mapLinkButton');
        await page.waitForSelector('#partialList li[data-partial]');
        const discard = '#partialList [data-discard-download]';
        await page.click(discard);
        assert.equal(await page.textContent(discard), 'Discard for good?');
        assert.equal(await page.locator('#partialList li[data-partial]').count(), 1, 'not on the first press');
        await page.click(discard);
        await page.waitForFunction(() => document.querySelector('#partialBox').hidden);
        assert.deepEqual((await host.call('partialDownloads', {})).partials, []);
        assert.doesNotMatch(await page.textContent('#mapLibrarySummary'), /unfinished/);
        // Removed on a second press, not the first.
        const removeEast = `#mapList [data-remove-map="${await page.evaluate(() => window.logisticsToolboxState.library.find((file) => file.name === 'east.osm.pbf').id)}"]`;
        await page.click(removeEast);
        assert.equal(await page.textContent(removeEast), 'Remove for good?');
        assert.equal((await rows()).length, 4);
        await page.click(removeEast);
        await page.waitForFunction(() => document.querySelectorAll('#mapList li[data-map]').length === 3);
        // Ticked maps are read from the sheet: the town's own file, a city's, so its streets.
        await page.check(`#mapList [data-tick-map="${await page.evaluate(() => window.logisticsToolboxState.library.find((file) => file.name === 'gridtown.osm.pbf').id)}"]`);
        assert.equal(await page.textContent('#useMapsButton'), 'Read roads from the map ticked');
        await page.click('#useMapsButton');
        await page.waitForFunction(() => document.querySelector('#fetchProgress li.done')?.textContent === 'Roads and city streets12 roads and 1 place names, from gridtown.osm.pbf');
        assert.equal(await page.isVisible('#manageMaps'), false);
        await page.waitForFunction((name) => document.querySelector('#dataAgeText').textContent.startsWith(`Roads read from ${name} `), 'gridtown.osm.pbf', { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#dataAgeText'), /^Roads read from gridtown\.osm\.pbf \(from OpenStreetMap France\): OpenStreetMap as of \d+ \w+ \d{4}\.$/);
        assert.equal(await page.isVisible('#dataAgeFresh'), false);
        assert.ok(await page.locator('#map path.road').count() >= 12);
        // Its water and railways are read with its roads and kept: the pond drawn (the sample's lakes gone with the sample),
        // and the railway there for links by rail.
        assert.equal(await page.locator('#map path.water.lake.osm').count(), 1);
        assert.match(await page.textContent('#coverageSummary'), /Railways\s*\d+ km of line/);
        assert.ok(await stateOf(() => Boolean(window.logisticsToolboxState.lines.rail)));
        // Water was read too, and the town has none a barge may take: known as none here, not as not loaded.
        assert.deepEqual(await stateOf(() => ['water' in window.logisticsToolboxState.lines, window.logisticsToolboxState.lines.water]), [true, null]);
        assert.match(await page.textContent('#coverageSummary'), /Waterways for barges\s*none marked as navigable for freight here/);
        assert.deepEqual(host.requests.slice(requestsBefore).filter((url) => /overpass/.test(url)), []);
        // Two sites placed on it are linked by its streets.
        await page.click('[data-add="warehouse"]');
        await clickAt({ lat: 40.0, lon: 10.0 });
        await page.keyboard.press('Escape');
        await page.click('[data-add="store"]');
        await clickAt({ lat: 40.03, lon: 10.03 });
        await page.keyboard.press('Escape');
        const leg = await stateOf(() => { const [link] = window.logisticsToolboxState.links; return link ? [link.basis, Math.round(link.kilometres ?? link.leg?.kilometres ?? 0)] : null; });
        assert.ok(leg, 'the store is linked to the warehouse over the roads read');
        noErrors();

        // 9. Where a searched place's roads come from, proposed (Port Alder): a small area from the public server, with its
        // map offered under Change; a busy server offering the map instead, downloaded and read; then the kept map.
        const alderBox = { south: -30.6, west: -20.6, north: -29.2, east: -18.9 };
        const alderSide = 8;
        const alderAt = (row, column) => ({ id: 5000 + row * alderSide + column, lat: alderBox.south + 0.1 + row * 0.15, lon: alderBox.west + 0.1 + column * 0.2 });
        const alderNodes = Array.from({ length: alderSide * alderSide }, (_unused, index) => alderAt(Math.floor(index / alderSide), index % alderSide));
        const alderWays = [];
        for (let line = 0; line < alderSide; line += 1) {
            alderWays.push({ id: 6000 + line, nodes: Array.from({ length: alderSide }, (_unused, column) => alderAt(line, column).id), tags: { highway: 'primary' } });
            alderWays.push({ id: 7000 + line, nodes: Array.from({ length: alderSide }, (_unused, row) => alderAt(row, line).id), tags: { highway: 'primary' } });
        }
        const alderUrl = 'https://download.geofabrik.de/africa/alderland-latest.osm.pbf';
        host.downloads[alderUrl] = writeOsmPbf({ nodes: alderNodes, ways: alderWays, bounds: alderBox, dataDate: new Date(Date.now() - 86400000).toISOString() });
        host.mapIndex = { type: 'FeatureCollection', features: [
            { type: 'Feature', properties: { id: 'africa', name: 'Africa', urls: { pbf: 'https://download.geofabrik.de/africa-latest.osm.pbf' } }, geometry: null },
            { type: 'Feature', properties: { id: 'alderland', parent: 'africa', name: 'Alderland', urls: { pbf: alderUrl } }, geometry: { type: 'Polygon', coordinates: [[[alderBox.west, alderBox.south], [alderBox.east, alderBox.south], [alderBox.east, alderBox.north], [alderBox.west, alderBox.north], [alderBox.west, alderBox.south]]] } }
        ] };
        await page.fill('#searchInput', 'Port Alder');
        await page.click('#searchButton');
        await page.click('#searchResults button[data-index="0"]');
        await page.selectOption('#roadLevelSelect', 'major');
        await page.fill('#marginInput', '25');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => document.querySelector('#sourceText').textContent === 'From OpenStreetMap\'s server');
        assert.match(await page.textContent('#sourceWhy'), /^A small area/);
        assert.deepEqual(await page.evaluate(() => ['#fetchButton', '#extractHereButton', '#downloadLoadButton'].map((id) => !document.querySelector(id).hidden)), [true, false, false]);
        await page.click('#changeSourceButton');
        assert.match(await page.textContent('#sourceChoices'), /Download from Geofabrik: Alderland, Africa\d+ KB, kept on this computer\.A file of yours…/);
        await page.click('#changeSourceButton');
        // Large (some 175 km across), the map is proposed: its size said, downloaded once and kept.
        await page.fill('#marginInput', '80');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => /^From Geofabrik: Alderland, Africa/.test(document.querySelector('#sourceText').textContent));
        assert.match(await page.textContent('#sourceText'), /^From Geofabrik: Alderland, Africa\d+ KB, downloaded once and kept$/);
        assert.match(await page.textContent('#sourceWhy'), /^A large area: slow to load from the public server\./);
        assert.deepEqual(await page.evaluate(() => ['#fetchButton', '#extractHereButton', '#downloadLoadButton'].map((id) => !document.querySelector(id).hidden)), [false, false, true]);
        // Back to a small area, from the server: the server busy, the map offered instead, and taken.
        await page.fill('#marginInput', '25');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => document.querySelector('#sourceText').textContent === 'From OpenStreetMap\'s server');
        host.busy = 1;
        await page.click('#fetchButton');
        await page.waitForSelector('#downloadInstead', { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#regionStatus'), /^The public map server is busy\. Download Alderland, Africa \(\d+ KB\) instead, keep it, and read the roads from it\.$/);
        await page.click('#downloadInstead');
        await page.waitForFunction(() => /from alderland-latest\.osm\.pbf$/.test(document.querySelector('#fetchProgress li.done')?.textContent ?? ''), null, { timeout: 30000 }).catch(fail);
        // The line under the map says so once the roads are loaded, a moment after the reading is done: waited for, as
        // under load it may still say the file read before.
        await page.waitForFunction(() => /^Roads read from alderland-latest/.test(document.querySelector('#dataAgeText').textContent), null, { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#dataAgeText'), /^Roads read from alderland-latest\.osm\.pbf \(from Geofabrik\): OpenStreetMap as of \d+ \w+ \d{4}\.$/);
        // Searched again, the map kept is proposed: read in seconds, with no server, whatever the area's size.
        await page.click('#searchButton');
        await page.click('#searchResults button[data-index="0"]');
        await page.fill('#marginInput', '120');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => /^From your map: Alderland, Africa \(OpenStreetMap as of \d+ \w+ \d{4}\)$/.test(document.querySelector('#sourceText').textContent));
        assert.match(await page.textContent('#sourceWhy'), /^Your maps cover this area/);
        assert.deepEqual(await page.evaluate(() => ['#fetchButton', '#extractHereButton', '#downloadLoadButton'].map((id) => !document.querySelector(id).hidden)), [false, true, false]);
        const requestsNow = host.requests.length;
        await page.click('#extractHereButton');
        await page.waitForFunction(() => /from alderland-latest\.osm\.pbf$/.test(document.querySelector('#fetchProgress li.done')?.textContent ?? ''));
        assert.deepEqual(host.requests.slice(requestsNow).filter((url) => /overpass|alderland/.test(url)), [], 'neither the server nor a download');
        noErrors();
        // A project reopened puts the kept map it was read from back in hand: no dialog, and no download.
        for (let waited = 0; waited < 50 && !host.session?.extractStored?.length; waited += 1) await new Promise((resolve) => setTimeout(resolve, 100));
        await openWindow(page, host);
        await page.waitForFunction(() => window.logisticsToolboxState.extractFile?.stored?.length === 1, null, { timeout: 30000 }).catch(fail);
        assert.equal(await stateOf(() => window.logisticsToolboxState.extractFile.name), 'alderland-latest.osm.pbf');
        noErrors();
        // The same extract downloaded by hand (Geofabrik's dated name) and added as a file of yours is known for what it
        // is: read from, not downloaded again. With a second of Geofabrik's extracts reaching the area and not kept, the
        // download is proposed, and choosing your map instead names it.
        await page.click('#manageMapsButton');
        const removeAlder = `#mapList [data-remove-map="${await page.evaluate(() => window.logisticsToolboxState.library.find((file) => file.name === 'alderland-latest.osm.pbf').id)}"]`;
        await page.click(removeAlder);
        await page.click(removeAlder);
        await page.waitForFunction(() => !window.logisticsToolboxState.library.some((file) => file.name === 'alderland-latest.osm.pbf'));
        host.chosen.store = [await onDisk('alderland-261013.osm.pbf', host.downloads[alderUrl])];
        await page.click('#addMapButton');
        await page.waitForFunction(() => window.logisticsToolboxState.library.some((file) => file.name === 'alderland-261013.osm.pbf' && file.details?.bounds));
        await page.click('#manageMapsDone');
        await page.fill('#marginInput', '110');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => /^From your map: .+\(OpenStreetMap as of \d+ \w+ \d{4}\)$/.test(document.querySelector('#sourceText').textContent), null, { timeout: 30000 }).catch(fail);
        assert.match(await page.textContent('#sourceWhy'), /^Your maps cover this area/);
        assert.equal(await page.isVisible('#downloadLoadButton'), false, 'not downloaded again');
        // A neighbour's extract reaching into the area, not kept: its download proposed, your map an alternative that
        // says what it lacks; chosen, the card names it.
        const eastUrl = 'https://download.geofabrik.de/africa/east-alderland-latest.osm.pbf';
        host.mapIndex.features.push({ type: 'Feature', properties: { id: 'east-alderland', parent: 'africa', name: 'East Alderland', urls: { pbf: eastUrl } }, geometry: { type: 'Polygon', coordinates: [[[-18.9, -30.6], [-17.5, -30.6], [-17.5, -29.2], [-18.9, -29.2], [-18.9, -30.6]]] } });
        host.downloads[eastUrl] = writeOsmPbf({ nodes: alderNodes.slice(0, 2), ways: [], bounds: { south: -30.6, west: -18.9, north: -29.2, east: -17.5 } });
        // The index is kept a week: the one fetched before this extract was added is let go, as a week later it would be.
        await host.cache.clear();
        await page.evaluate(() => { window.logisticsToolboxState.covering = null; });
        await page.fill('#marginInput', '130');
        await page.dispatchEvent('#marginInput', 'change');
        await page.waitForFunction(() => /^From Geofabrik: East Alderland, Africa, with your /.test(document.querySelector('#sourceText').textContent), null, { timeout: 30000 }).catch(fail);
        await page.click('#changeSourceButton');
        assert.match(await page.textContent('#sourceChoices li:has([data-source="kept"])'), /^From your map: .+Part of this area only: East Alderland, Africa is not kept\.$/);
        await page.click('#sourceChoices [data-source="kept"]');
        assert.match(await page.textContent('#sourceText'), /^From your map: .+\S/, 'named, not left empty after the colon');
        assert.doesNotMatch(await page.textContent('#sourceText'), /: $/);
        noErrors();
    }

    console.log(`✓ logistics network window: the sample region loads its roads alone; ${placements.length} pins placed from the palette are linked and routed as suggested; every action works from a button or menu, a drag or a right click, and the keyboard, and undoes; a moved store re-routes its one link in ${routing.milliseconds < 1 ? 'under a millisecond' : `${routing.milliseconds.toFixed(0)} ms`}; links are drawn, refused with a reason, deleted and not suggested again; the model is built from the pins and links, a copy for each of its three categories (${built.match(/\d+ nodes/)[0]}), its stores holding stock and its links on the vehicles chosen on their cards, from their menus and with V;${process.env.KONJUGATE_ENGINE === 'export' ? ' a store whose road closes runs out of stock a supplier short and late is ringed on the map, a closed store keeps its stock and loses its sales and the failures of suppliers and warehouses are ranked by what they cost;' : ''} ports and towns are suggested only when asked for and adopted; the network saves as a CSV and loads back; the session restores it, and an earlier session is migrated; shortcuts behave and read as Windows and Linux users and Mac users expect; a network is kept with the project before any build; an area loaded is kept on the computer and loads again with nothing fetched, fresh on request, and the cache clears; a searched region fetches its roads and place names alone, and ports only when asked for.`);
} finally {
    await browser.close();
    await rm(scratch, { recursive: true, force: true });
}
