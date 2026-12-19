/* Wheel allocation model. All exported builds are checked by CipSoft's engine. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TibiaPalWheelOptimizer = api;
})(typeof self === "undefined" ? globalThis : self, function () {
  "use strict";
  const gemTools = typeof module === "object" && module.exports ? require("./wheel-optimizer-gems.js") : (typeof self === "undefined" ? globalThis : self).TibiaPalWheelOptimizerGems;
  const VOCATIONS = ["knight", "paladin", "sorcerer", "druid", "monk"];
  const STAGES = [250, 500, 1000];
  const DAMAGE = [0, 4, 9, 20];
  const connectionCache = new WeakMap();
  const read = vector => {
    try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); }
    finally { vector.delete(); }
  };
  const clean = text => String(text ?? "").split("|")[0].trim();
  function vessels(planner) {
    return read(planner.getVesselParameters()).map(vessel => {
      vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete();
      return { id: vessel.id, quality: vessel.vesselLevel, basic1: vessel.keyBasicMod1, basic2: vessel.keyBasicMod2, supreme: vessel.keySupremeMod, hasGem: vessel.hasGem };
    });
  }
  function createPlanner(engine, vocation, code) {
    if (!VOCATIONS.includes(vocation)) throw new Error("Choose a supported vocation.");
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation[vocation[0].toUpperCase() + vocation.slice(1)]);
    if (code && (planner.updateByCode(code) < 0 || planner.getVocation().value !== engine.EActiveVocation[vocation[0].toUpperCase() + vocation.slice(1)].value)) {
      planner.delete();
      throw new Error("The wheel changed. Please run the optimizer again.");
    }
    return planner;
  }
  function connections(engine) {
    if (connectionCache.has(engine)) return connectionCache.get(engine);
    const planner = createPlanner(engine, "knight");
    try {
      const empty = planner.getCode();
      const tiles = read(planner.getSkillParameters());
      const roots = tiles.filter(tile => tile.unlocked).map(tile => tile.id.value);
      const ids = tiles.map(tile => tile.id.value);
      const nativeIds = new Map(tiles.map(tile => [tile.id.value, tile.id]));
      const edges = new Map(ids.map(id => [id, new Set()]));
      function path(target, blocked) {
        const queue = roots.filter(root => !blocked.has(root)).map(root => [root]);
        const visited = new Set(queue.map(route => route[0]));
        for (let index = 0; index < queue.length; index++) {
          const route = queue[index], last = route[route.length - 1];
          if (last === target) return route;
          for (const next of edges.get(last)) if (!visited.has(next) && !blocked.has(next)) {
            visited.add(next); queue.push([...route, next]);
          }
        }
        return null;
      }
      // Probe the engine instead of assuming rectangular visual neighbours.
      // For each possible edge, reach its source without filling a known parent
      // of the destination. If that path is impossible, the edge is redundant.
      // Repeat until no new unlock is observed; every newly reachable slice is
      // then represented by a directly observed native-engine edge.
      let changed = true;
      while (changed) {
        changed = false;
        for (const source of ids) for (const target of ids) {
          if (source === target || roots.includes(target) || edges.get(source).has(target)) continue;
          const blocked = new Set([target, ...ids.filter(id => edges.get(id).has(target))]);
          const route = path(source, blocked);
          if (!route) continue;
          planner.updateByCode(empty);
          let unlocked = new Set(roots);
          for (const id of route) {
            planner.fillSkill(nativeIds.get(id));
            const next = new Set(read(planner.getSkillParameters()).filter(tile => tile.unlocked).map(tile => tile.id.value));
            for (const reached of next) if (!unlocked.has(reached) && !edges.get(id).has(reached)) {
              edges.get(id).add(reached); changed = true;
            }
            unlocked = next;
          }
        }
      }
      const result = { roots, edges: [...edges].flatMap(([source, targets]) => [...targets].map(target => [source, target])) };
      if (ids.some(id => !path(id, new Set()))) throw new Error("Some wheel paths could not be discovered.");
      connectionCache.set(engine, result);
      return result;
    } finally { planner.delete(); }
  }
  function inspect(engine, strings, vocation, code = "") {
    const planner = createPlanner(engine, vocation, code);
    try {
      const gems = vessels(planner);
      for (let pass = 0; pass < 8; pass++) read(planner.getSkillParameters()).filter(tile => tile.unlocked).forEach(tile => planner.fillSkill(tile.id));
      const tiles = read(planner.getSkillParameters()).map(tile => ({
        id: tile.id.value, quarter: tile.quarter.value, cost: tile.maxSkillPoints,
        perk: tile.mediumPerkId, category: tile.mediumPerkCategory.value,
        mastery: tile.mediumPerkCategory === engine.EMediumPerkCategory.RevelationMastery ? tile.mediumPerkValue : 0,
        small: tile.smallPerkId,
        primary: tile.smallPerkPrimaryEffectValue / tile.maxSkillPoints,
        secondary: tile.smallPerkSecondaryEffectValue / tile.maxSkillPoints,
      }));
      // The native API truncates each displayed slice bonus to an integer.
      // Recover the common per-point rate from the dedication type's largest
      // ratio (e.g. 562/75 and 750/100 both represent 7.5 mitigation per point).
      const rates = new Map();
      tiles.forEach(tile => {
        const primary = tile.small === 2 ? 0 : tile.small;
        rates.set(primary, Math.max(rates.get(primary) ?? 0, tile.primary));
        if (tile.small === 2) rates.set(1, Math.max(rates.get(1) ?? 0, tile.secondary));
      });
      tiles.forEach(tile => {
        tile.primary = rates.get(tile.small === 2 ? 0 : tile.small);
        if (tile.small === 2) tile.secondary = rates.get(1);
      });
      if (tiles.length !== 36 || tiles.some(tile => !Number.isInteger(tile.id) || tile.id < 0 || tile.id >= 36)) throw new Error("This wheel layout is not supported by the optimizer.");
      const corners = read(planner.getCornerParameters()).map(corner => ({ quarter: corner.id.value, perk: corner.largePerkId, name: clean(strings.LargePerkInfos[corner.largePerkId]?.Name) }));
      const groups = new Map();
      tiles.forEach(tile => {
        if ([engine.EMediumPerkCategory.GemVessel.value, engine.EMediumPerkCategory.RevelationMastery.value].includes(tile.category)) return;
        const group = groups.get(tile.perk) ?? { id: tile.perk, name: clean(strings.MediumPerkInfos[tile.perk]?.Name), max: 0 };
        group.max++;
        groups.set(tile.perk, group);
      });
      return { vocation, tiles, gems, corners, gemOptions: gemTools.catalog(planner, strings, vocation, corners), perks: [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)), vesselCategory: engine.EMediumPerkCategory.GemVessel.value, ...connections(engine) };
    } finally { planner.delete(); }
  }
  function masteryBonuses(catalog, strings, grades) {
    return catalog.gems.map(gem => {
      const record = strings.SupremeModInfos[gem.supreme];
      if (!gem.hasGem || gem.quality !== 2 || clean(record?.Name) !== "Revelation Mastery") return null;
      const name = clean(record.NameSummary).replace(/^Revelation Mastery\s+/, "");
      const corner = catalog.corners.find(corner => corner.name === name);
      if (!corner) throw new Error("A configured mastery gem could not be matched to its Revelation perk.");
      const requested = Number(grades?.[`supreme:${gem.supreme}`]);
      const grade = Number.isInteger(requested) && requested >= 0 && requested <= 3 ? requested : 3;
      const points = Number(String(record.EffectInfo[grade]).match(/[+]?\d+(?:\.\d+)?/)?.[0]);
      if (!Number.isFinite(points)) throw new Error("A mastery gem has an unsupported effect.");
      return { quarter: corner.quarter, points };
    });
  }
  function expression(terms) {
    const active = terms.filter(([coefficient]) => coefficient !== 0);
    return active.length ? active.map(([coefficient, variable], i) => `${coefficient < 0 ? "- " : i ? "+ " : ""}${Math.abs(coefficient)} ${variable}`).join(" ") : "0 p0";
  }
  function buildModel(engine, strings, input) {
    const budget = Number(input.budget);
    if (!Number.isInteger(budget) || budget < 0 || budget > 9999) throw new Error("Enter a whole promotion-point budget between 0 and 9,999.");
    const catalog = inspect(engine, strings, input.vocation, input.code);
    const minVessels = Number(input.minVessels ?? 0);
    if (!Number.isInteger(minVessels) || minVessels < 0 || minVessels > 8) throw new Error("Choose between 0 and 8 gem vessels.");
    const revelation = input.revelation ?? [0, 0, 0, 0];
    if (!Array.isArray(revelation) || revelation.length !== 4 || revelation.some(stage => !Number.isInteger(stage) || stage < 0 || stage > 3)) throw new Error("Choose a valid Revelation stage for every domain.");
    const goals = input.goals ?? [];
    const seen = new Set();
    goals.forEach(goal => {
      const perk = catalog.perks.find(perk => perk.id === goal.id);
      if (!perk || seen.has(goal.id) || !Number.isInteger(goal.target) || goal.target < 1 || goal.target > perk.max) throw new Error("Choose valid, distinct perk targets.");
      seen.add(goal.id);
    });
    const objective = input.objective ?? "damage";
    if (!["damage", "health", "mana", "capacity", "mitigation"].includes(objective)) throw new Error("Choose a supported optimization goal.");
    const rows = [], bounds = [], binaries = [], generals = [];
    const add = (terms, sign, rhs) => rows.push(`${expression(terms)} ${sign} ${rhs}`);
    const byId = new Map(catalog.tiles.map(tile => [tile.id, tile]));
    const outgoing = id => catalog.edges.filter(edge => edge[0] === id).map(edge => edge[1]);
    const incoming = id => catalog.edges.filter(edge => edge[1] === id).map(edge => edge[0]);
    const roots = new Set(catalog.roots);
    catalog.tiles.forEach(tile => {
      const i = tile.id;
      binaries.push(`f${i}`, `a${i}`); generals.push(`p${i}`);
      bounds.push(`0 <= p${i} <= ${tile.cost}`);
      // A slice is reached if it has points, and complete iff it reaches its cap.
      add([[1, `p${i}`], [-tile.cost, `a${i}`]], "<=", 0);
      add([[1, `p${i}`], [-1, `a${i}`]], ">=", 0);
      add([[1, `p${i}`], [-tile.cost, `f${i}`]], ">=", 0);
      add([[1, `p${i}`], [-(tile.cost - 1), `a${i}`], [-1, `f${i}`]], "<=", 0);
      // Unit flow gives every allocated slice a path from the four centre slices.
      // Flow may leave a slice only after that slice is complete.
      const flow = [[-1, `a${i}`]];
      incoming(i).forEach(j => flow.push([1, `e${j}_${i}`]));
      outgoing(i).forEach(j => {
        flow.push([-1, `e${i}_${j}`]);
        add([[1, `e${i}_${j}`], [-36, `f${i}`]], "<=", 0);
        bounds.push(`0 <= e${i}_${j} <= 36`);
      });
      if (roots.has(i)) {
        flow.push([1, `s${i}`]);
        add([[1, `s${i}`], [-36, `a${i}`]], "<=", 0);
        bounds.push(`0 <= s${i} <= 36`);
      }
      add(flow, "=", 0);
    });
    const spending = catalog.tiles.map(tile => [1, `p${tile.id}`]);
    const vesselTerms = catalog.tiles.filter(tile => tile.category === catalog.vesselCategory).map(tile => [1, `f${tile.id}`]);
    add(vesselTerms, ">=", minVessels);
    for (let slot = 0; slot < 8; slot++) {
      binaries.push(`g${slot}`);
      add([...vesselTerms, [-(slot + 1), `g${slot}`]], ">=", 0);
      add([...vesselTerms, [-8, `g${slot}`]], "<=", slot);
    }
    const gemChoice = gemTools.prepare(catalog, input);
    gemChoice.assignments = [];
    catalog.gems.forEach((vessel, slot) => {
      const compatible = gemChoice.candidates.filter(gem => gem.quality === vessel.quality);
      compatible.forEach(candidate => {
        const variable = `j${slot}_${candidate.index}`;
        binaries.push(variable);
        gemChoice.assignments.push({ variable, slot, candidate });
      });
      const fillUnlocked = gemChoice.mode === "all" || (gemChoice.mode === "mastery" && vessel.quality < 2);
      if (compatible.length) add([...compatible.map(gem => [1, `j${slot}_${gem.index}`]), [-1, `g${slot}`]], fillUnlocked ? "=" : "<=", 0);
    });
    gemChoice.candidates.forEach(candidate => add(gemChoice.assignments.filter(assignment => assignment.candidate.index === candidate.index).map(assignment => [1, assignment.variable]), "<=", candidate.count));
    const bonuses = gemChoice.fixed.map(gem => gemTools.mastery(catalog.gemOptions, gem, gemChoice.grades));
    const fixedStats = gemChoice.fixed.map(gem => gemTools.stats(catalog.gemOptions, gem, gemChoice.grades));
    const gemStatsTerms = goal => [
      ...fixedStats.map((stats, slot) => [stats[goal], `g${slot}`]),
      ...gemChoice.assignments.map(assignment => [assignment.candidate.stats[goal], assignment.variable]),
    ];
    const domainTerms = quarter => [
      ...catalog.tiles.filter(tile => tile.quarter === quarter).flatMap(tile => [[1, `p${tile.id}`], [tile.mastery, `f${tile.id}`]]),
      ...bonuses.flatMap((bonus, slot) => bonus?.quarter === quarter ? [[bonus.points, `g${slot}`]] : []),
      ...gemChoice.assignments.flatMap(assignment => assignment.candidate.mastery?.quarter === quarter ? [[assignment.candidate.mastery.points, assignment.variable]] : []),
    ];
    const damage = catalog.gems.map((_, slot) => [1, `g${slot}`]);
    const revelationCap = STAGES[STAGES.length - 1];
    const overflowTerms = [];
    let maxOverflow = 0;
    catalog.corners.forEach(corner => {
      const q = corner.quarter;
      const progressTerms = domainTerms(q);
      const maximum = catalog.tiles.filter(tile => tile.quarter === q).reduce((sum, tile) => sum + tile.cost + tile.mastery, 0)
        + bonuses.reduce((sum, bonus) => sum + (bonus?.quarter === q ? bonus.points : 0), 0)
        + catalog.gems.reduce((sum, _, slot) => sum + Math.max(0, ...gemChoice.assignments.filter(assignment => assignment.slot === slot && assignment.candidate.mastery?.quarter === q).map(assignment => assignment.candidate.mastery.points)), 0);
      const overflow = `excess${q}`;
      const overflowLimit = Math.max(0, maximum - revelationCap);
      bounds.push(`0 <= ${overflow} <= ${overflowLimit}`);
      add([...progressTerms, [-1, overflow]], "<=", revelationCap);
      overflowTerms.push([-1, overflow]);
      maxOverflow += overflowLimit;
      for (let stage = 0; stage < 3; stage++) {
        binaries.push(`r${q}_${stage}`);
        add([...progressTerms, [-STAGES[stage], `r${q}_${stage}`]], ">=", 0);
        // A stage is active exactly when the allocation reaches its threshold.
        add([...progressTerms, [-maximum, `r${q}_${stage}`]], "<=", STAGES[stage] - 1);
        if (stage) add([[1, `r${q}_${stage}`], [-1, `r${q}_${stage - 1}`]], "<=", 0);
        if (revelation[q] === stage + 1) add([[1, `r${q}_${stage}`]], "=", 1);
        damage.push([DAMAGE[stage + 1] - DAMAGE[stage], `r${q}_${stage}`]);
      }
    });
    goals.forEach(goal => {
      const terms = catalog.tiles.filter(tile => tile.perk === goal.id).map(tile => [1, `f${tile.id}`]);
      add(terms, ">=", goal.target);
    });
    const sliceTerms = goal => catalog.tiles.map(tile => {
      const rate = goal === "health" ? ([0, 2].includes(tile.small) ? tile.primary : 0)
        : goal === "mana" ? (tile.small === 1 ? tile.primary : tile.small === 2 ? tile.secondary : 0)
        : goal === "capacity" ? (tile.small === 3 ? tile.primary : 0)
        : (tile.small === 4 ? tile.primary : 0);
      return [rate, `p${tile.id}`];
    });
    const smallTerms = goal => [...sliceTerms(goal), ...gemStatsTerms(goal)];
    const phases = [{ name: objective, terms: objective === "damage" ? damage : smallTerms(objective) }];
    if (objective === "damage") {
      const skillBoosts = catalog.tiles.filter(tile => tile.category === engine.EMediumPerkCategory.SkillBonus.value);
      phases.push({ name: "skill boosts", terms: skillBoosts.map(tile => [1, `f${tile.id}`]) });
      phases.push({ name: "remaining health", terms: smallTerms("health") });
    }
    if (gemChoice.assignments.length) phases.push({ name: "gem placement", terms: gemChoice.assignments.map(assignment => [assignment.candidate.utility, assignment.variable]) });
    // Break spending ties by minimizing partial slices, then progress past Stage III.
    const consolidationWeight = maxOverflow + 1;
    const spendingWeight = (catalog.tiles.length + 1) * consolidationWeight;
    const partialSlices = catalog.tiles.flatMap(({ id }) => [[1, `f${id}`], [-1, `a${id}`]]);
    const spendingWithTieBreaks = direction => [
      ...spending.map(([, variable]) => [direction * spendingWeight, variable]),
      ...partialSlices.map(([weight, variable]) => [weight * consolidationWeight, variable]),
      ...overflowTerms,
    ];
    if (objective === "damage") {
      // Spend the available points before comparing secondary stats. Keep
      // slice consolidation and Revelation overflow as the final tie-breaks
      // so they cannot discard a free secondary bonus.
      phases.push({ name: "points used", terms: spending });
      for (const goal of ["mitigation", "mana", "capacity"]) {
        phases.push({ name: goal, terms: sliceTerms(goal) });
      }
      phases.push({ name: "slice arrangement", terms: spendingWithTieBreaks(1) });
    } else phases.push({ name: "points used", terms: spendingWithTieBreaks(1) });
    const pointTotal = expression(spending);
    const lp = (terms, pins = [], limit = budget) => `Maximize\n obj: ${expression(terms)}\nSubject To\n${[`${pointTotal} <= ${limit}`, ...rows, ...pins].map((row, i) => ` c${i}: ${row}`).join("\n")}\nBounds\n ${bounds.join("\n ")}\nGenerals\n ${generals.join(" ")}\nBinaries\n ${binaries.join(" ")}\nEnd`;
    return { catalog, lp, phases, expression, spendingWithTieBreaks, budget, byId, bonuses, revelation, goals, gemChoice };
  }
  function validateAllocation(engine, strings, input, model, columns) {
    const allocation = model.catalog.tiles.map(tile => ({ ...tile, points: Math.round(columns[`p${tile.id}`]?.Primal ?? 0) }));
    if (allocation.some(tile => tile.points < 0 || tile.points > tile.cost) || allocation.reduce((sum, tile) => sum + tile.points, 0) > model.budget) throw new Error("The solver returned an invalid point allocation.");
    const filled = allocation.filter(tile => tile.points === tile.cost);
    const vesselCount = filled.filter(tile => tile.category === model.catalog.vesselCategory).length;
    const planner = createPlanner(engine, input.vocation);
    try {
      const chosen = gemTools.assigned(model.gemChoice, columns, vesselCount);
      chosen.gems.forEach(gem => {
        if (gem.basic1 >= 0) planner.onModChange(1, gem.basic1, gem.id);
        if (gem.quality >= 1 && gem.basic2 >= 0) planner.onModChange(2, gem.basic2, gem.id);
        if (gem.quality === 2 && gem.supreme >= 0) planner.onModChange(3, gem.supreme, gem.id);
      });
      const pending = new Map(allocation.filter(tile => tile.points > 0).map(tile => [tile.id, tile]));
      for (let pass = 0; pending.size && pass < 36; pass++) {
        const available = read(planner.getSkillParameters()).filter(tile => tile.unlocked && pending.has(tile.id.value));
        if (!available.length) throw new Error("The solver could not produce a connected wheel.");
        available.forEach(tile => { planner.addToSkill(tile.id, pending.get(tile.id.value).points); pending.delete(tile.id.value); });
      }
      const actual = read(planner.getSkillParameters());
      if (actual.some(tile => tile.currentSkillPoints !== allocation.find(wanted => wanted.id === tile.id.value).points)) throw new Error("The native planner rejected part of the generated wheel.");
      const nativeGems = vessels(planner);
      chosen.gems.forEach(gem => {
        const native = nativeGems[gem.id];
        if (native.basic1 !== gem.basic1 || native.basic2 !== gem.basic2 || native.supreme !== gem.supreme || native.hasGem !== gem.hasGem || (model.gemChoice.candidates.length && gem.hasGem && gem.id >= vesselCount)) throw new Error("The native planner rejected a generated gem assignment.");
      });
      const gemBonuses = chosen.gems.map(gem => gemTools.mastery(model.catalog.gemOptions, gem, chosen.grades));
      const gemStats = { health: 0, mana: 0, capacity: 0, mitigation: 0 };
      chosen.gems.filter(gem => gem.hasGem && gem.id < vesselCount).forEach(gem => {
        const stats = gemTools.stats(model.catalog.gemOptions, gem, chosen.grades);
        Object.keys(gemStats).forEach(key => { gemStats[key] += stats[key]; });
      });
      const domains = model.catalog.corners.map(corner => {
        const progress = allocation.filter(tile => tile.quarter === corner.quarter).reduce((total, tile) => total + tile.points + (tile.points === tile.cost ? tile.mastery : 0), 0)
          + gemBonuses.reduce((total, bonus, slot) => total + (slot < vesselCount && bonus?.quarter === corner.quarter ? bonus.points : 0), 0);
        const stage = STAGES.filter(threshold => progress >= threshold).length;
        const target = model.revelation[corner.quarter];
        if (stage < target) throw new Error(`The required Revelation stage for ${corner.name} was not reached.`);
        return { name: corner.name, stage, progress, target };
      });
      const perks = model.catalog.perks.map(perk => ({ ...perk, count: filled.filter(tile => tile.perk === perk.id).length })).filter(perk => perk.count);
      model.goals.forEach(goal => {
        if ((perks.find(perk => perk.id === goal.id)?.count ?? 0) < goal.target) throw new Error("A required perk was not reached.");
      });
      if (vesselCount < Number(input.minVessels ?? 0)) throw new Error("The required gem vessels were not unlocked.");
      const dedication = read(planner.getSmallPerksSummary());
      dedication.forEach(perk => {
        const predicted = allocation.reduce((sum, tile) => sum + tile.points * (tile.small === perk.id || (tile.small === 2 && perk.id === 0) ? tile.primary : tile.small === 2 && perk.id === 1 ? tile.secondary : 0), 0);
        if (Math.floor(predicted + 0.000001) !== perk.value) throw new Error("The native dedication bonuses did not match the generated allocation.");
      });
      // Native wheel codes omit unfinished gems. Apply their basic modifiers separately.
      const pendingGems = chosen.gems.slice(0, vesselCount)
        .filter(gem => gem.quality === 2 && !gem.hasGem && gem.basic1 >= 0 && gem.basic2 >= 0)
        .map(({ id, basic1, basic2 }) => ({ id, basic1, basic2 }));
      return {
        code: planner.getCode(), vocation: input.vocation, grades: chosen.grades, budget: model.budget,
        spent: planner.getSpentSkillPoints(), vesselCount, domains, perks,
        gemMode: model.gemChoice.mode, gems: gemTools.describe(model.catalog.gemOptions, chosen.gems, chosen.grades, vesselCount), pendingGems,
        damageHealing: domains.reduce((sum, domain) => sum + DAMAGE[domain.stage], vesselCount),
        dedication: dedication.map(perk => ({ name: clean(strings.SmallPerkInfos[perk.id]?.Name), value: perk.value + gemStats[{ 0: "health", 1: "mana", 3: "capacity", 4: "mitigation" }[perk.id]], baseValue: perk.value, format: strings.SmallPerkInfos[perk.id]?.FormatType })),
      };
    } finally { planner.delete(); }
  }
  const solverOptions = { output_flag: false, mip_rel_gap: 0, random_seed: 0 };
  const hasAllocation = solution => solution.Columns && Object.values(solution.Columns).every(column => Number.isFinite(column.Primal));
  function minimumWheel(engine, highs, strings, input, model, progress) {
    const fullWheelPoints = model.catalog.tiles.reduce((sum, tile) => sum + tile.cost, 0);
    progress("minimum points");
    const solution = highs.solve(model.lp(model.spendingWithTieBreaks(-1), [], fullWheelPoints), { ...solverOptions, time_limit: 20 });
    if (solution.Status === "Infeasible") return { feasible: false, reason: "No wheel can meet all your requirements with the available gems. Edit your requirements and try again." };
    if (solution.Status !== "Optimal" || !hasAllocation(solution)) return { feasible: false, reason: "Your point budget is too low. The search reached its limit before confirming the minimum required points." };
    const budget = model.catalog.tiles.reduce((sum, { id }) => sum + Math.round(solution.Columns[`p${id}`].Primal), 0);
    const minimumModel = { ...model, budget };
    const { columns, optimal } = optimize(highs, minimumModel, progress, solution.Columns);
    return { feasible: true, optimal, ...validateAllocation(engine, strings, input, minimumModel, columns), requestedBudget: model.budget };
  }
  function optimize(highs, model, progress, columns = null) {
    const pins = [];
    const deadline = Date.now() + 20000;
    for (const phase of model.phases) {
      const remaining = (deadline - Date.now()) / 1000;
      if (remaining <= 0) return { columns, optimal: false };
      progress(phase.name);
      const solution = highs.solve(model.lp(phase.terms, pins, model.budget), { ...solverOptions, time_limit: remaining });
      if (solution.Status === "Infeasible" || !hasAllocation(solution)) {
        return { columns, optimal: false, infeasible: solution.Status === "Infeasible" };
      }
      columns = solution.Columns;
      if (solution.Status !== "Optimal") return { columns, optimal: false };
      const achieved = phase.terms.reduce((sum, [coefficient, name]) => sum + coefficient * (columns[name]?.Primal ?? 0), 0);
      pins.push(`${expression(phase.terms)} >= ${achieved - 0.000001}`);
    }
    return { columns, optimal: true };
  }
  function solve(engine, highs, strings, input, progress = () => {}) {
    const model = buildModel(engine, strings, input);
    const { columns, optimal, infeasible } = optimize(highs, model, progress);
    if (!columns) {
      if (infeasible) return minimumWheel(engine, highs, strings, input, model, progress);
      return { feasible: false, reason: "No valid build was found before the search limit. Try fewer requirements or a higher point budget." };
    }
    return { feasible: true, optimal, ...validateAllocation(engine, strings, input, model, columns) };
  }
  return { inspect, buildModel, solve, validateAllocation, masteryBonuses };
});
