/* Gem reveal simulation. Modifier pools come from the native wheel engine. */
(function (root, factory) {
  const tools = typeof module === "object" && module.exports ? require("./wheel-optimizer-gems.js") : root.TibiaPalWheelOptimizerGems;
  const api = factory(tools);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TibiaPalGemSimulator = api;
})(typeof self === "undefined" ? globalThis : self, function (gemTools) {
  "use strict";
  const VOCATIONS = ["knight", "paladin", "sorcerer", "druid", "monk"];
  const QUALITIES = ["Lesser", "Regular", "Greater"];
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
    return {
      kind, id: option.id, name: option.name, mastery: Boolean(option.mastery),
      effect: kind === "supreme" ? option.effects[0] : option.effects.map(effect => {
        const value = effect.values[0];
        return `${value > 0 ? "+" : ""}${value}${effect.format.includes("Percent") ? "%" : ""}${option.effects.length > 1 ? " " + effect.name : ""}`;
      }).join(" / "),
    };
  }
  function roll(catalog, quality, random = Math.random) {
    if (!Number.isInteger(quality) || quality < 0 || quality > 2) throw new Error("Choose Lesser, Regular, or Greater gems.");
    const kinds = ["basic1", ...(quality >= 1 ? ["basic2"] : []), ...(quality === 2 ? ["supreme"] : [])];
    return { vocation: catalog.vocation, quality, image: catalog.images[quality], mods: kinds.map(kind => describe(kind, pick(catalog.options[kind], random))) };
  }
  function batch(catalog, quality, count = 1, random = Math.random) {
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Open between 1 and 100 gems at a time.");
    return Array.from({ length: count }, () => roll(catalog, quality, random));
  }
  function signature(gem) {
    return [gem.vocation, gem.quality, ...gem.mods.map(mod => `${mod.kind}:${mod.id}`)].join("/");
  }
  const GOLD_PER_OPENING = 6000000;
  const kinds = quality => ["basic1", ...(quality >= 1 ? ["basic2"] : []), ...(quality === 2 ? ["supreme"] : [])];
  function createSession() {
    const entries = new Map(), recent = [], counts = [0, 0, 0];
    let total = 0;
    return {
      entries, recent, counts, get total() { return total; },
      add(raw) {
        const gem = { ...raw, number: ++total };
        counts[gem.quality]++;
        const key = signature(gem);
        const entry = entries.get(key) ?? { key, gem, count: 0, firstOpening: total, lastOpening: total };
        entry.count++; entry.lastOpening = total; entries.set(key, entry);
        recent.unshift(gem); if (recent.length > 500) recent.pop();
        return gem;
      },
      reset() { total = 0; counts.fill(0); entries.clear(); recent.length = 0; },
    };
  }
  function searchText(value) {
    return String(value).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\b(hp|health)\b/g, "hit points").replace(/\bcap\b/g, "capacity").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function matchesSearch(text, query = "") {
    const haystack = searchText(text);
    return searchText(query).split(/\s+/).every(word => haystack.includes(word));
  }
  function hasTarget(target) {
    return Boolean(target && kinds(target.quality).some(kind => Number.isInteger(target.mods[kind])));
  }
  function matchesTarget(gem, target) {
    return hasTarget(target) && gem.vocation === target.vocation && gem.quality === target.quality
      && kinds(target.quality).every(kind => !Number.isInteger(target.mods[kind]) || gem.mods.some(mod => mod.kind === kind && mod.id === target.mods[kind]));
  }
  function targetStats(session, target) {
    let count = 0, firstOpening = null, lastOpening = null;
    for (const entry of session.entries.values()) if (matchesTarget(entry.gem, target)) {
      count += entry.count;
      firstOpening = Math.min(firstOpening ?? Infinity, entry.firstOpening);
      lastOpening = Math.max(lastOpening ?? 0, entry.lastOpening);
    }
    return { count, firstOpening, lastOpening };
  }
  function collection(session, { view = "perks", vocation = "all", quality = "all", kind = "all", search = "", sort = "count" } = {}) {
    const inScope = gem => (vocation === "all" || gem.vocation === vocation) && (quality === "all" || gem.quality === Number(quality));
    const modKind = mod => kind === "all" || (kind === "basic" && mod.kind !== "supreme") || (kind === "supreme" && mod.kind === "supreme") || (kind === "mastery" && mod.mastery);
    const gemText = gem => `${QUALITIES[gem.quality]} gem ${gem.vocation} ${gem.mods.map(mod => mod.name + " " + mod.effect).join(" ")}`;
    const scoped = [...session.entries.values()].filter(entry => inScope(entry.gem));
    const scopeTotal = scoped.reduce((sum, entry) => sum + entry.count, 0);
    let rows;
    if (view === "perks") {
      const groups = new Map();
      for (const entry of scoped) {
        const seen = new Set();
        for (const mod of entry.gem.mods.filter(modKind)) {
          const family = mod.kind === "supreme" ? "supreme" : "basic", key = `${family}:${mod.id}`;
          const row = groups.get(key) ?? { key, name: mod.name, kind: family, mastery: mod.mastery, effects: new Set(), count: 0, occurrences: 0, firstOpening: entry.firstOpening, lastOpening: entry.lastOpening };
          if (!seen.has(key)) row.count += entry.count;
          row.occurrences += entry.count;
          row.effects.add(mod.effect); seen.add(key);
          row.firstOpening = Math.min(row.firstOpening, entry.firstOpening); row.lastOpening = Math.max(row.lastOpening, entry.lastOpening);
          groups.set(key, row);
        }
      }
      rows = [...groups.values()].map(row => ({ ...row, effects: [...row.effects] })).filter(row => matchesSearch(row.name + " " + row.effects.join(" "), search));
    } else {
      rows = (view === "recent" ? session.recent.filter(inScope).map(gem => ({ key: String(gem.number), gem, count: 1, firstOpening: gem.number, lastOpening: gem.number })) : scoped)
        .filter(entry => entry.gem.mods.some(modKind) && matchesSearch(gemText(entry.gem), search))
        .map(entry => ({ ...entry, name: `${QUALITIES[entry.gem.quality]} ${entry.gem.vocation}` }));
    }
    rows.sort((a, b) => view === "recent" || sort === "recent" ? b.lastOpening - a.lastOpening : sort === "name" ? a.name.localeCompare(b.name) : b.count - a.count || a.name.localeCompare(b.name));
    return { rows, scopeTotal };
  }
  return { VOCATIONS, QUALITIES, GOLD_PER_OPENING, catalog, roll, batch, signature, createSession, matchesSearch, hasTarget, matchesTarget, targetStats, collection };
});
