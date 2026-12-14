<!-- Copyright © 2026 Zenin Easa Panthakkalakath -->

# Interaction

How the toolbox window should feel to three kinds of user, and what that means for every action in it. Keep this current when an action is added or changed.

## Three users

- **A newcomer** reads the screen. Every action has a visible, labelled button, a field or a menu item; nothing depends on knowing a gesture or a key. The window says what to do next (the Network step's checklist), why a button is unavailable (its tooltip) and why something was refused (a message on the map and in the step). Nothing they do is lost: every change can be undone.
- **A regular user** works on the map. Click to select, drag to move or link, right-click for the menu of what is under the pointer, click twice to rename. The card in the panel and the bar beside the selection follow what they do; the bar sits where it covers no other site when it can (above and to the right, else another corner or side).
- **A power user** keeps their hands on the keyboard and works on many things at once: shortcuts for every frequent action, several sites selected at a time (Shift-click, a box, select all) and acted on together, and undo and redo for everything.

## Rules

1. **Every action three ways**: a button or menu item (newcomer), a direct gesture on the map (regular), a key (power). A key is never the only way.
2. **Shortcuts are taught where they are used**: in tooltips, beside menu items, in the hint over the map, and all of them under `?`.
3. **Act on the selection.** Delete, duplicate, move and fit act on everything selected, with one undo step.
4. **Undo everything**, not only deletions; say what was undone. Steps of one kind in quick succession (a pin nudged with the arrows, a figure typed) are one step.
5. **Refuse with a reason, where the user is looking**: on the map, and in the Network step.
6. **Escape always backs out** one level: a menu, the shortcuts, a link being drawn, placing, then the selection.
7. **The panel is narrow, and its layout allows for it.** It may be 320 pixels wide. Nothing in it is wider than it is (a test holds every table and control to that): a choice among many is one picker, not a row of tabs; a filter is chips that wrap; a table has the few columns that matter, with the rest under the name or in a tooltip; a long explanation shows two lines and the rest when asked for; a card explains the field in hand at its foot, where nothing moves.
7. **No surprises on keys**: keys act only when the user is not typing in a field.
8. **Every platform as its own users expect** (see below): Windows and Linux are not an afterthought to the Mac, nor the other way round.
9. **Tests cover each way**: the window test (`tests/window/networkWindow.mjs`) does each action by button or menu, by gesture and by key.

## Platforms

Konjugate runs on Windows, Linux and macOS, and so does the window. `lib/platform.mjs` decides, from the platform, which keys mean what and how they are written; nothing else in the window names a key of one platform.

| | Windows and Linux | macOS |
|---|---|---|
| Command key | Ctrl (the Windows key belongs to the system) | ⌘ (Control is for menus) |
| Undo, redo | Ctrl+Z; Ctrl+Y or Ctrl+Shift+Z | ⌘Z; ⇧⌘Z |
| Select all, duplicate | Ctrl+A, Ctrl+D | ⌘A, ⌘D |
| Delete | Delete or Backspace | ⌫ (the key marked delete) or ⌦ |
| Add to the selection | Shift-click or Ctrl-click | Shift-click or ⌘-click |
| Menu | Right-click | Right-click, two-finger click or Control-click |
| Rename | F2 or Enter | Enter (or F2) |

The window test runs the whole workflow as a Windows or Linux user would, then checks the keys, labels and clicks as a Mac user would (`tests/window/networkWindow.mjs`, step 14); `tests/unit/platform.test.mjs` checks the table above.

## Actions

The command key is Ctrl on Windows and Linux and ⌘ on a Mac (see Platforms).

| Action | Newcomer | Regular | Power |
|---|---|---|---|
| Place a site | Palette above the map, then click the map; map menu "Place a … here" | Right-click the map | `1` to `7` (7 a maker), then click; the same key again to stop |
| Choose what a maker makes, and from what | Recipe on the maker's card: Makes and From | | |
| Stop placing | Click the role again | | `Escape` |
| Select | Click it, or its row in the list | Click it on the map | Shift-click or command-click to add; Shift-drag a box (with the command key: add); select all |
| Rename | The name on its card, or in the bar beside it | Click it twice | `Enter` or `F2` |
| Change its role | The role on its card | Its menu, "Make it a …" | |
| Change a figure (storage capacity, stock cover, sales lost when out and the rest) | Its card | | |
| Move | | Drag it (dragging one of several selected moves them all) | Arrow keys (Shift: further) |
| Duplicate | Its card, or the selection's card | Its menu | Command+D |
| Delete | Delete on its card, or in the bar beside it | Its menu | The delete key |
| Link two sites | "Supplied from" or "Supplies" on its card: add a site | Drag from its handle, Shift-drag from it, or "Link it to another site…" in its menu then click the other | `L`, then click the other |
| Remove a link | ✕ beside it on the card, or Delete on the link's card | Click it, then Delete in the bar; its menu | Click it, then `Delete` |
| Move a link's end | | Drag the end of a selected link | |
| Make a link between warehouses a backup, or a standing link | The tick on the link's card, "A backup: nothing until a scenario orders over it" | Its menu, "Make it a backup" or "Make it a standing link" | |
| Set what a standing link between warehouses carries | The share on its card (empty: an even share) | | |
| Keep a suggested link | "Make it mine" on the link's card | Its menu | |
| Choose a link's vehicles | The vehicle on the link's card (and "+ a second type", ✕ to take it off); with several links selected, "Carry them by" on the selection's card | Its menu, "Carry it by …" (every type that may take it) | `V`: the selected links take the next type that may |
| Send a link by road, rail or water | By: Road, Rail or Water on the link's card, each with why it may not be chosen when it may not; with several links selected, "Send them by" on the selection's card | Its menu, "Carry it by rail" (and by road, by water, as the links may) | `M`: the selected links take the next mode they may |
| Set how many vehicles a link has | The number beside each type on the link's card (empty: sized to its flow) | | |
| Give a link's travel time | Its card's travel time; the Travel times list in the Network step; Load your times (CSV) | Its menu, "Type its travel time…"; paste a column from a spreadsheet into the list | `T` (the selected link's time; with none selected, the list), Enter for the next link |
| Read a link's time off a map | Google ↗ or OSM ↗ on its card or in the list | Its menu, "Check its time in Google Maps" or "on OpenStreetMap" | |
| Scale the other links by your times | The calibration's tick in the Travel times list | | |
| Change a vehicle type | Vehicles in the Network step: its name, figures, what it runs by (road, rail or water), "May deliver to stores", "Refrigerated" and the hours it runs; Add a vehicle type; ✕ to delete one | | |
| Set the hours a site keeps (open, receives, dispatches) | The hours and the days on its card (empty, every day: round the clock) | | |
| Add or change a holiday or peak | Holidays and peaks in the Network step: its name, days, effect on each category's demand, the days before and after, and whether suppliers dispatch; Add a holiday or peak; ✕ to delete one | | |
| Say what money is in | Money in the Network step: the currency, as a word or a symbol | | |
| Add, change or delete an exchange rate | Money in the Network step: + A rate of your own, its figures and date; Fetch the ECB's reference rates; ✕ to delete one, or the ECB's all at once; one step to undo | | |
| Show results in another currency | Money in the Network step: Show results in; hover over a sum for it in the network's money | | Tab to it, then the arrow keys |
| Give a money figure in another currency | The currency beside a money figure of yours (on a site's card, a vehicle type or a category), once there are rates | | Tab to it, then the arrow keys |
| Count goods in pallets or TEU | Goods in the Network step: pallets, or TEU for a network of containers; one step to undo | | Tab to it, then the arrow keys |
| Run the network as planned | The network as planned, in the Scenarios step's picker; Run it as planned | | |
| Change a category | Categories in the Network step: its name, usual share, supplier lead time, how long it keeps, the value of a pallet of it and "Needs refrigerated vehicles"; Add a category; ✕ to delete one | | |
| Give a site its own mix of categories | The share beside each category on its card (0: it does not carry it); Use the usual shares | | |
| Give a supplier its own lead time | The days beside each category on its card (empty: the category's) | | |
| Undo, redo | ↶ ↷ above the map; Undo in the message after a change | | Command+Z; Command+Shift+Z (or Ctrl+Y) |
| Fit the map | Fit above the map | Map menu | `F` (the selection, or the network), `0` (the region) |
| Zoom | + and − above the map | Wheel | `+`, `-` |
| Adopt a suggestion | Adopt in the list, or Adopt the top N | Click it on the map; its menu | |
| See the shortcuts | ? above the map | | `?` |
| Load an area again fresh | Load fresh beside Load roads, or beside the date the roads were fetched | | |
| Read the roads from a file | Read from map files beside Load roads, or Read files without keeping them under Map files: for the place chosen, the whole of a small file, or a place chosen from a large file's own cities and towns; several files chosen together are read as one map | | |
| Load an area's roads from where it is proposed | The button on the place card (Load roads, or Download and load); Change for the others | | |
| Keep a map file on this computer | Download and load on the place card; or Manage maps: Add files of yours (.osm.pbf only), or a link and Download, with each server's downloads a link away | | |
| Read roads from kept maps | Load roads on the place card when they cover the area; or tick them under Manage maps and Read roads from the maps ticked | | |
| Update or remove a kept map | Update, or Remove pressed twice, under Manage maps | | |
| Continue or give up a download that stopped | Resume, or Discard pressed twice, under Unfinished downloads in Manage maps; or the same Download or Download and load again, which continues it | | |
| Open or close Manage maps | Manage maps at the foot of the Map step; Done | | Escape closes it |
| Clear the maps kept on this computer | Clear at the foot of the Map step | | |
| Make a supplier short or late | A supplier short or late, in the Scenarios step's picker: which supplier, of which goods, how short, how late and what its warehouses do meanwhile; Run | Its menu on the map, "Make it late or short…", which opens that scenario with it chosen | |
| Take a warehouse down or close a store | A site down, in the Scenarios step's picker: which site, and what the stores it restocks do meanwhile; Run | Its menu on the map, "Take it down…" or "Close it…", which opens that scenario with it chosen | |
| Make a warehouse a candidate | The tick on its card, "A candidate: not open yet, to compare" | | |
| Compare candidate sites | A new site, in the Scenarios step's picker: under which disruption; Build and compare them | | |
| Rank the failures | The weakest link, in the Scenarios step's picker: tick what may fail, Run them all and rank; Run it beside one to run it alone | | |
| Set a run beside another | Set beside, under the scenario's result (the run before it unless chosen; nothing to hide it) | | Tab to it, then the arrow keys |
| Compare two builds on the same fleets | Give it run N's (a type), under Set beside when the two builds' fleets differ: that type's fleet on each link set as yours, its other vehicles as they were, one step to undo | | Tab to it, then Enter |
| Read a run's details | Details, under its result | | |
| Read how the costs are worked out, and go to an input | How these costs are worked out, under a result's costs and under a comparison of sites; an input's name goes to where it is set (a vehicle type, a site's or a link's card, a category) | The map's menu, "How these costs are worked out" | `C` opens or folds it |

## Not yet

- Copy and paste between sessions, and a search to jump to a site by name.
- A site's mix of categories from its menu or a key, and for several sites selected at once: today it is set on one site's card, as its other figures are.
- Keyboard focus moving through the sites on the map (Tab), for users who do not use a pointer at all.
- Touch: a long press for the menu.
