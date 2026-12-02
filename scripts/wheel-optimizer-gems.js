/* Compatible gem inventory and goal-aware automatic gem candidates. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TibiaPalWheelOptimizerGems = api;
})(typeof self === "undefined" ? globalThis : self, function () {
  "use strict";
  const HIT_POINTS_MOD = 31;
  const PHYSICAL_RESISTANCE_MOD = 0;
  const validGrade = grade => Number.isInteger(grade) && grade >= 0 && grade <= 3;
  const clean = text => String(text ?? "").split("|")[0].trim();
  const number = text => Number(String(text).replace(",", ".").match(/[-+]?\d+(?:\.\d+)?/)?.[0]);
  const read = vector => { try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); } finally { vector.delete(); } };
  function catalog(planner, strings, vocation, corners) {
    function basics(method) {
      return read(planner[method]()).map(mod => {
        const native = read(mod.effects);
        const effects = (strings.BasicModConfig[mod.id] ?? []).map(effect => ({
          id: Number(effect.EffectId), name: clean(strings.BasicModEffectInfos[effect.EffectId]?.Name),
          values: [0, 1, 2, 3].map(grade => number(effect[vocation]?.[grade])),
          format: strings.BasicModEffectInfos[effect.EffectId]?.FormatType,
        }));
        if (!effects.length || effects.some(effect => effect.values.some(value => !Number.isFinite(value))) || native.some(effect => !effects.some(record => record.id === effect.id) || Math.abs(effect.value - effects.find(record => record.id === effect.id).values[3]) > 0.00001)) throw new Error("Some gem effects could not be read from the native planner.");
        return { id: mod.id, name: effects.map(effect => effect.name).join(" / "), effects };
      });
    }
    return {
      basic1: basics("getAvailableBasicModsPos1"), basic2: basics("getAvailableBasicModsPos2"),
      supreme: read(planner.getAvailableSupremeMods()).map(id => {
        const info = strings.SupremeModInfos[id];
        const name = clean(info.NameSummary || info.Name);
        const mastery = clean(info.Name) === "Revelation Mastery" ? corners.find(corner => corner.name === name.replace(/^Revelation Mastery\s+/, "")) : null;
        if (clean(info.Name) === "Revelation Mastery" && !mastery) throw new Error("A mastery gem could not be matched to its Revelation perk.");
        return { id, name, effects: [0, 1, 2, 3].map(grade => String(info.EffectInfo[grade])), mastery: mastery ? { quarter: mastery.quarter, points: [0, 1, 2, 3].map(grade => number(info.EffectInfo[grade])) } : null };
      }),
    };
  }
  function stats(options, gem, grades) {
    const result = { health: 0, mana: 0, capacity: 0, mitigation: 0 };
    if (!gem.hasGem) return result;
    for (const [kind, id] of [["basic1", gem.basic1], ["basic2", gem.quality >= 1 ? gem.basic2 : -1]]) {
      if (id < 0) continue;
      const option = options[kind].find(option => option.id === id);
      if (!option) throw new Error("A gem contains an incompatible basic modifier.");
      const selected = Number(grades?.[`basic:${id}`]);
      const grade = validGrade(selected) ? selected : 3;
      for (const effect of option.effects) {
        const key = { 10: "health", 11: "mana", 12: "capacity", 9: "mitigation" }[effect.id];
        if (key) result[key] += effect.values[grade] * (key === "mitigation" ? 100 : 1);
      }
    }
    return result;
  }
  function mastery(options, gem, grades) {
    if (!gem.hasGem || gem.quality !== 2 || gem.supreme < 0) return null;
    const info = options.supreme.find(option => option.id === gem.supreme);
    if (!info) throw new Error("A gem contains an incompatible special modifier.");
    if (!info.mastery) return null;
    const selected = Number(grades?.[`supreme:${gem.supreme}`]);
    const grade = validGrade(selected) ? selected : 3;
    return { quarter: info.mastery.quarter, points: info.mastery.points[grade] };
  }
  function gradeMap(gems, grade) {
    const result = {};
    gems.forEach(gem => {
      if (!gem.hasGem) return;
      for (const id of [gem.basic1, gem.quality >= 1 ? gem.basic2 : -1]) if (id >= 0) result[`basic:${id}`] = grade;
      if (gem.quality === 2 && gem.supreme >= 0) result[`supreme:${gem.supreme}`] = gem.supremeGrade ?? grade;
    });
    return result;
  }
  function utility(options, gem, input, catalog) {
    const special = options.supreme.find(option => option.id === gem.supreme);
    if (!special || special.mastery) return 1;
    let score = 2;
    const generic = input.objective === "damage" || !input.objective ? 1 : input.objective === "mana" ? 3 : 0;
    if (special.id === generic) score += 10;
    const preferred = [
      ...catalog.corners.filter(corner => input.revelation?.[corner.quarter] > 0).sort((a, b) => input.revelation[b.quarter] - input.revelation[a.quarter]).map(corner => corner.name),
      ...(input.goals ?? []).map(goal => catalog.perks.find(perk => perk.id === goal.id)?.name ?? ""),
    ];
    preferred.forEach((name, rank) => {
      const words = name.replace(/^Augmented\s+/, "").split(/\W+/).filter(word => word.length > 2 && !["Spell", "Spells", "Boost"].includes(word));
      const specialWords = new Set(special.name.split(/\W+/));
      const matches = name.startsWith("Augmented ") ? special.name.startsWith("Augmented ") && words.length && words.every(word => specialWords.has(word)) : special.name.replace(/^Augmented\s+/, "") === name;
      if (matches) score += 100 / (rank + 1);
    });
    return score;
  }
  function prepare(catalog, input) {
    const mode = input.gemMode ?? "current";
    if (!["current", "none", "all", "selected", "mastery"].includes(mode)) throw new Error("Choose a supported gem mode.");
    const empty = gem => ({ ...gem, basic1: -1, basic2: -1, supreme: -1, hasGem: false });
    if (mode === "current" || mode === "none") return { mode, fixed: catalog.gems.map(gem => mode === "none" ? empty(gem) : { ...gem }), candidates: [], grades: mode === "current" ? { ...(input.grades ?? {}) } : {} };
    const grade = mode === "mastery" ? 3 : Number(input.gemGrade ?? 3);
    if (!validGrade(grade)) throw new Error("Choose a gem mod grade from I to IV.");
    const options = catalog.gemOptions;
    const allowed = (kind, id) => Number.isInteger(id) && options[kind].some(option => option.id === id);
    let candidates;
    if (mode === "all" || mode === "mastery") {
      const masteryOptions = options.supreme.filter(option => option.mastery);
      const inventory = input.masteryGems ?? [];
      if (mode === "mastery") {
        const allowedMastery = new Set(masteryOptions.map(option => option.id));
        if (!Array.isArray(inventory)
          || inventory.some(gem => !allowedMastery.has(gem?.id) || !Number.isSafeInteger(gem.count) || gem.count < 1)
          || new Set(inventory.map(gem => gem.id)).size !== inventory.length) {
          throw new Error("Enter a whole quantity for each available Revelation Mastery gem.");
        }
        if (inventory.some(({ grade = 3 }) => !validGrade(grade))) throw new Error("Choose a Revelation Mastery grade from I to IV.");
      }
      const goal = input.objective === "damage" || !input.objective ? "health" : input.objective;
      function best(kind) {
        return [...options[kind]].sort((a, b) => {
          const value = option => {
            const gem = { quality: kind === "basic1" ? 0 : 1, hasGem: true, basic1: kind === "basic1" ? option.id : -1, basic2: kind === "basic2" ? option.id : -1 };
            const effects = stats(options, gem, { [`basic:${option.id}`]: grade });
            const physical = option.effects.find(effect => effect.id === 0)?.values[grade] ?? 0;
            return effects[goal] * 10000 + physical * 100 + option.effects.reduce((sum, effect) => sum + effect.values[grade], 0);
          };
          return value(b) - value(a) || a.id - b.id;
        })[0].id;
      }
      const basic1 = mode === "mastery" ? HIT_POINTS_MOD : best("basic1");
      const basic2 = mode === "mastery" ? PHYSICAL_RESISTANCE_MOD : best("basic2");
      const basicGems = [
        { quality: 0, basic1, basic2: -1, supreme: -1, count: 8 },
        { quality: 1, basic1, basic2, supreme: -1, count: 8 },
      ];
      if (mode === "mastery") {
        const greaterVessels = catalog.gems.filter(gem => gem.quality === 2).length;
        candidates = [...basicGems, ...inventory.map(({ id, count, grade: supremeGrade }) => ({
          quality: 2, basic1, basic2, supreme: id, supremeGrade, count: Math.min(count, greaterVessels),
        }))];
      } else {
        const nonMastery = options.supreme.filter(option => !option.mastery).sort((a, b) => utility(options, { supreme: b.id }, input, catalog) - utility(options, { supreme: a.id }, input, catalog) || a.id - b.id)[0];
        const specials = [...masteryOptions, ...(nonMastery ? [nonMastery] : [])];
        candidates = [
          ...basicGems,
          ...specials.map(special => ({ quality: 2, basic1, basic2, supreme: special.id, count: 8 })),
        ];
      }
    } else {
      if (!Array.isArray(input.gemPool) || !input.gemPool.length) throw new Error("Add at least one gem to your available-gem list.");
      candidates = input.gemPool.map(gem => {
        const { quality, basic1, count = 1 } = gem;
        const basic2 = quality >= 1 ? gem.basic2 : -1, supreme = quality === 2 ? gem.supreme : -1;
        if (![0, 1, 2].includes(quality) || !allowed("basic1", basic1) || (quality >= 1 && !allowed("basic2", basic2)) || (quality === 2 && !allowed("supreme", supreme)) || !Number.isInteger(count) || count < 1 || count > 8) throw new Error("Choose compatible gem modifiers and a quantity between 1 and 8.");
        return { quality, basic1, basic2, supreme, count };
      });
    }
    candidates = candidates.map((gem, index) => {
      const complete = { ...gem, hasGem: true };
      const grades = gradeMap([complete], grade);
      return { ...complete, index, stats: stats(options, complete, grades), mastery: mastery(options, complete, grades), utility: utility(options, complete, input, catalog) };
    });
    return { mode, fixed: catalog.gems.map(empty), candidates, grade };
  }
  function assigned(choice, columns, vesselCount) {
    if (!choice.candidates.length) return { gems: choice.fixed, grades: choice.grades };
    const gems = choice.fixed.map(gem => ({ ...gem }));
    const usage = new Map();
    for (const assignment of choice.assignments) if ((columns[assignment.variable]?.Primal ?? 0) > .5) {
      if (gems[assignment.slot].hasGem) throw new Error("More than one gem was assigned to a vessel.");
      const candidate = assignment.candidate;
      usage.set(candidate.index, (usage.get(candidate.index) ?? 0) + 1);
      if (usage.get(candidate.index) > candidate.count) throw new Error("The allocation uses more gems than are available.");
      const { basic1, basic2, supreme, supremeGrade } = candidate;
      gems[assignment.slot] = { ...gems[assignment.slot], basic1, basic2, supreme, supremeGrade, hasGem: true };
    }
    if (choice.mode === "mastery") gems.slice(0, vesselCount).forEach(gem => {
      if (gem.quality === 2 && !gem.hasGem) {
        gem.basic1 = HIT_POINTS_MOD;
        gem.basic2 = PHYSICAL_RESISTANCE_MOD;
      }
    });
    return { gems, grades: gradeMap(gems, choice.grade) };
  }
  function describe(options, gems, grades, vesselCount) {
    return gems.filter(gem => gem.hasGem && gem.id < vesselCount).map(gem => ({
      vessel: gem.id + 1, quality: gem.quality,
      mods: [["basic1", gem.basic1], ["basic2", gem.quality >= 1 ? gem.basic2 : -1], ["supreme", gem.quality === 2 ? gem.supreme : -1]].filter(([, id]) => id >= 0).map(([kind, id]) => {
        const option = options[kind].find(option => option.id === id);
        const requested = Number(grades?.[`${kind === "supreme" ? "supreme" : "basic"}:${id}`]);
        const grade = validGrade(requested) ? requested : 3;
        return { kind, id, name: option.name, grade, effect: kind === "supreme" ? option.effects[grade] : option.effects.map(effect => `${effect.values[grade] > 0 ? "+" : ""}${effect.values[grade]}${effect.format.includes("Percent") ? "%" : ""} ${effect.name}`).join(", ") };
      }),
    }));
  }
  return { catalog, stats, mastery, prepare, assigned, describe };
});
