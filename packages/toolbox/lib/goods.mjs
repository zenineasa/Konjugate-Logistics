/* Copyright © 2026 Zenin Easa Panthakkalakath */

// The unit a network counts its goods in: pallets, or TEU for a network of containers. The model counts in it too; the
// figures the toolbox assumes are sized in pallets, and are said in TEU (a tenth as many, a price ten times as much) in
// a network of TEU.
export const goodsUnits = { pallets: 'Pallets', TEU: 'TEU (containers)' };
export const palletsPerTeu = 10;
// A field's words in the network's unit: "pallets a day" is "TEU a day" in a network of TEU. Only the fields that count
// goods or price them (`goods` on the field) are said so, so a sentence about pallets as such is left as it is.
export const inGoods = (text, goodsUnit = 'pallets') => (goodsUnit === 'TEU' ? String(text).replace(/\bpallets\b/g, 'TEU').replace(/\bpallet\b/g, 'TEU') : text);
// A figure the toolbox assumes, in the network's unit: an amount of goods (`goods: 'amount'`) is a tenth as many TEU as
// pallets, a price for a unit of goods (`goods: 'per'`) ten times as much. A figure the user gave is as they gave it.
export function assumedInGoods(field, value, goodsUnit = 'pallets') {
    if (goodsUnit !== 'TEU' || value === null || value === undefined || !field?.goods) return value;
    return field.goods === 'amount' ? value / palletsPerTeu : field.goods === 'per' ? value * palletsPerTeu : value;
}
