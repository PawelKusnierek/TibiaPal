/* Gem reveal, reshape, upgrade and crush simulation. Modifier pools come from the native wheel engine. */
(function (root, factory) {
  const tools = typeof module === "object" && module.exports ? require("./wheel-optimizer-gems.js") : root.TibiaPalWheelOptimizerGems;
  const api = factory(tools);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TibiaPalGemSimulator = api;
})(typeof self === "undefined" ? globalThis : self, function (gemTools) {
  "use strict";
  const VOCATIONS = ["knight", "paladin", "sorcerer", "druid", "monk"];
  const QUALITIES = ["Lesser", "Regular", "Greater"];
  const DEFAULT_GEM_PRICES = [200000, 100000, 1000000];
  const OPENING_FEES = [125000, 1000000, 6000000];
  const DEFAULT_FRAGMENT_PRICES = { lesser: 50000, greater: 500000 };
  const RESHAPE_FEES = [
    { gold: 125000, fragment: "lesser", count: 1 },
    { gold: 1000000, fragment: "lesser", count: 2 },
    { gold: 5000000, fragment: "greater", count: 1 },
  ];
  const UPGRADE_FEES = {
    basic: { gold: 37000000, fragment: "lesser", count: 50 },
    supreme: { gold: 92500000, fragment: "greater", count: 50 },
  };
  // Midpoints of the published dismantling ranges for revealed gems.
  const CRUSH_YIELDS = [
    { fragment: "lesser", count: 3 },
    { fragment: "lesser", count: 6 },
    { fragment: "greater", count: 3 },
  ];
  const clean = value => String(value ?? "").split("|")[0].trim();
  function read(vector, map = value => value) {
    try { return Array.from({ length: vector.size() }, (_, i) => map(vector.get(i))); }
    finally { vector.delete(); }
  }
  function catalog(engine, strings, vocation) {
    if (!VOCATIONS.includes(vocation)) throw new Error("Choose a supported vocation.");
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation[vocation[0].toUpperCase() + vocation.slice(1)]);
    function vessels() {
      return read(planner.getVesselParameters(), vessel => {
        vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete();
        return { id: vessel.id, quality: vessel.vesselLevel, image: vessel.gemImgId };
      });
    }
    try {
      const corners = read(planner.getCornerParameters(), corner => ({ quarter: corner.id.value, name: clean(strings.LargePerkInfos[corner.largePerkId]?.Name) }));
      const options = gemTools.catalog(planner, strings, vocation, corners);
      const slots = vessels();
      const ids = QUALITIES.map((_, quality) => {
        const vessel = slots.find(slot => slot.quality === quality);
        if (!vessel) throw new Error("A gem quality is missing from the wheel data.");
        planner.onModChange(1, options.basic1[0].id, vessel.id);
        if (quality >= 1) planner.onModChange(2, options.basic2[0].id, vessel.id);
        if (quality === 2) planner.onModChange(3, options.supreme[0].id, vessel.id);
        return vessel.id;
      });
      const filled = vessels();
      return { vocation, options, images: ids.map(id => filled.find(vessel => vessel.id === id).image) };
    } finally { planner.delete(); }
  }
  function pick(options, random) {
    const value = random();
    if (!options.length || !Number.isFinite(value) || value < 0 || value >= 1) throw new Error("The gem could not be rolled. Try again.");
    return options[Math.floor(value * options.length)];
  }
  function describe(kind, option) {
    function effectAt(grade) {
      if (kind === "supreme") return option.effects[grade];
      return option.effects.map(effect => {
        const value = effect.values[grade];
        return `${value > 0 ? "+" : ""}${value}${effect.format.includes("Percent") ? "%" : ""}${option.effects.length > 1 ? " " + effect.name : ""}`;
      }).join(" / ");
    }
    return { kind, id: option.id, name: option.name, mastery: Boolean(option.mastery), effect: effectAt(0), gradeFourEffect: effectAt(3) };
  }
  function roll(catalog, quality, random = Math.random) {
    if (!Number.isInteger(quality) || quality < 0 || quality > 2) throw new Error("Choose Lesser, Regular, or Greater gems.");
    const kinds = ["basic1", ...(quality >= 1 ? ["basic2"] : []), ...(quality === 2 ? ["supreme"] : [])];
    return { vocation: catalog.vocation, quality, image: catalog.images[quality], mods: kinds.map(kind => describe(kind, pick(catalog.options[kind], random))) };
  }
  function openingCost(quality, price) {
    if (!Number.isSafeInteger(price) || price < 0) return null;
    const cost = price + OPENING_FEES[quality];
    return Number.isSafeInteger(cost) ? cost : null;
  }
  function valueWithFragments(terms, price) {
    if (!terms || !Number.isSafeInteger(price) || price < 0) return null;
    const value = (terms.gold ?? 0) + terms.count * price;
    return Number.isSafeInteger(value) ? value : null;
  }
  const reshapeCost = (slot, price) => valueWithFragments(RESHAPE_FEES[slot], price);
  const modifierFamily = mod => mod.kind === "supreme" ? "supreme" : "basic";
  const modifierKey = mod => `${modifierFamily(mod)}:${mod.id}`;
  const upgradeFee = mod => UPGRADE_FEES[modifierFamily(mod)];
  const upgradeCost = (mod, price) => valueWithFragments(upgradeFee(mod), price);
  const crushValue = (quality, price) => valueWithFragments(CRUSH_YIELDS[quality], price);
  function reshapeOptions(catalog, mod) {
    return catalog.options[mod.kind].filter(option => option.id !== mod.id);
  }
  function createSession() {
    const gems = new Map();
    const upgraded = new Set();
    const isUpgraded = mod => upgraded.has(modifierKey(mod));
    let nextGemId = 1;
    let totalSpent = 0;
    return {
      gems,
      get total() { return gems.size; },
      get hasActivity() { return nextGemId > 1; },
      get totalSpent() { return totalSpent; },
      isUpgraded,
      modifierEffect(mod) { return isUpgraded(mod) ? mod.gradeFourEffect : mod.effect; },
      add(roll, price = DEFAULT_GEM_PRICES[roll.quality]) {
        const cost = openingCost(roll.quality, price);
        if (cost === null || !Number.isSafeInteger(totalSpent + cost)) throw new Error("The gem price is out of range.");
        const gem = { ...roll, id: nextGemId++ };
        gems.set(gem.id, gem);
        totalSpent += cost;
        return gem;
      },
      reshape(id, catalog, slot, price, random = Math.random) {
        const gem = gems.get(id);
        const mod = gem?.mods[slot];
        if (!mod || catalog.vocation !== gem.vocation) throw new Error("Choose a modifier on a gem in your collection.");
        const cost = reshapeCost(slot, price);
        if (cost === null || !Number.isSafeInteger(totalSpent + cost)) throw new Error("The fragment price is out of range.");
        const options = reshapeOptions(catalog, mod);
        if (!options.length) throw new Error("This slot has no alternative modifiers.");
        const mods = [...gem.mods];
        mods[slot] = describe(mod.kind, pick(options, random));
        const reshaped = { ...gem, mods };
        gems.set(id, reshaped);
        totalSpent += cost;
        return reshaped;
      },
      upgrade(id, slot, price) {
        const mod = gems.get(id)?.mods[slot];
        if (!mod) throw new Error("Choose a modifier on a gem in your collection.");
        if (isUpgraded(mod)) return false;
        const cost = upgradeCost(mod, price);
        if (cost === null || !Number.isSafeInteger(totalSpent + cost)) throw new Error("The upgrade cost is out of range.");
        upgraded.add(modifierKey(mod));
        totalSpent += cost;
        return true;
      },
      crush(id, price) {
        const gem = gems.get(id);
        if (!gem) throw new Error("Choose a gem in your collection to crush.");
        const credit = crushValue(gem.quality, price);
        if (credit === null || !Number.isSafeInteger(totalSpent - credit)) throw new Error("The fragment value is out of range.");
        gems.delete(id);
        totalSpent -= credit;
        return credit;
      },
      reset() { gems.clear(); upgraded.clear(); nextGemId = 1; totalSpent = 0; },
    };
  }
  function searchText(value) {
    return String(value).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\b(hp|health)\b/g, "hit points").replace(/\bcap\b/g, "capacity").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function collection(session, { quality = "all", search = "" } = {}) {
    const words = searchText(search).split(/\s+/).filter(Boolean);
    return [...session.gems.values()].filter(gem => {
      if (quality !== "all" && gem.quality !== Number(quality)) return false;
      if (!words.length) return true;
      const effects = gem.mods.map(mod => `${mod.name} ${session.modifierEffect(mod)}`).join(" ");
      const text = searchText(`${QUALITIES[gem.quality]} gem ${gem.vocation} ${effects}`);
      return words.every(word => text.includes(word));
    });
  }
  return {
    VOCATIONS, QUALITIES, DEFAULT_GEM_PRICES, OPENING_FEES, DEFAULT_FRAGMENT_PRICES, RESHAPE_FEES, CRUSH_YIELDS,
    catalog, roll, openingCost, reshapeCost, reshapeOptions, upgradeFee, upgradeCost, crushValue, createSession, collection,
  };
});
