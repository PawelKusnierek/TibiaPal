const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../scripts/wheel-optimizer-core.js");
const loadHighs = require("../scripts/optimizer-assets/highs.js");
const strings = require("../data/wheel-planner/SkillwheelStringsJsonLibrary.json");
const catalogs = require("../_data/wheel_optimizer.json");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../scripts/wod-assets/skillgrid.js"), "utf8"));
const ready = Promise.all([createModule(), loadHighs()]);
const read = vector => { try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); } finally { vector.delete(); } };

test("the preloaded selectors match the native wheel catalog for all vocations", async () => {
  const [engine] = await ready;
  for (const vocation of ["knight", "paladin", "sorcerer", "druid", "monk"]) {
    const { perks, corners, gemOptions } = core.inspect(engine, strings, vocation);
    assert.deepEqual(catalogs[vocation].perks, perks.filter(perk => !/\bSkill Boost$|^(?:Mana|Life) Leech$/i.test(perk.name)), vocation);
    assert.deepEqual(catalogs[vocation].corners, corners.map(({ quarter, name }) => ({
      quarter, name, masteryGem: gemOptions.supreme.find(mod => mod.mastery?.quarter === quarter).id,
    })), vocation);
  }
});

for (const vocation of ["knight", "paladin", "sorcerer", "druid", "monk"]) {
  test(`${vocation}: exact partial-point optimization produces an official native code`, async () => {
    const [engine, highs] = await ready;
    const input = { vocation, budget: 17, objective: "health" };
    const catalog = core.inspect(engine, strings, vocation);
    const roots = catalog.tiles.filter(tile => [14, 15, 20, 21].includes(tile.id));
    const bestRate = Math.max(...roots.map(tile => [0, 2].includes(tile.small) ? tile.primary : 0));
    const result = core.solve(engine, highs, strings, input);
    assert.equal(result.feasible, true);
    assert.equal(result.optimal, true);
    assert.equal(result.spent, 17);
    assert.equal(result.dedication.find(perk => perk.name === "Hit Points").value, bestRate * 17);
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
    try {
      assert.equal(planner.updateByCode(result.code), 1);
      assert.equal(planner.getCode(), result.code);
      assert.equal(planner.getSpentSkillPoints(), 17);
      assert.equal(planner.getVocation().value, engine.EActiveVocation[vocation[0].toUpperCase() + vocation.slice(1)].value);
    } finally { planner.delete(); }
  });
}

for (const [vocation, objective] of [["knight", "damage"], ["paladin", "mana"], ["sorcerer", "mitigation"], ["druid", "health"], ["monk", "capacity"]]) {
  test(`${vocation}: ${objective} optimization fits an uneven point budget`, async () => {
    const [engine, highs] = await ready;
    const result = core.solve(engine, highs, strings, { vocation, budget: 301, objective });
    assert.equal(result.feasible, true);
    assert.equal(result.spent, 301);
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
    try {
      assert.equal(planner.updateByCode(result.code), 1);
      assert.equal(planner.getSpentSkillPoints(), 301);
      assert.equal(planner.getGridDamageAndHealingBonus() + planner.getVesselsDamageAndHealingBonus(), result.damageHealing);
    } finally { planner.delete(); }
  });
}

test("the connectivity model matches native adjacent-slice unlocks, including quarter borders", async () => {
  const [engine] = await ready;
  const catalog = core.inspect(engine, strings, "knight");
  const roots = new Set(catalog.roots);
  assert.ok(catalog.edges.some(([source, target]) => source === 18 && target === 25));
  for (const vocation of ["Knight", "Paladin", "Sorcerer", "Druid", "Monk"]) for (let seed = 0; seed < 3; seed++) {
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation[vocation]);
    try {
    for (let step = 0; step < 36; step++) {
      const tiles = read(planner.getSkillParameters());
      const full = new Set(tiles.filter(tile => tile.fillPercent === 1).map(tile => tile.id.value));
      for (const tile of tiles) {
        const id = tile.id.value;
        const adjacent = catalog.edges.some(([source, target]) => target === id && full.has(source));
        assert.equal(tile.unlocked, roots.has(id) || adjacent, `${vocation} slice ${id}`);
      }
      const available = tiles.filter(tile => tile.unlocked && tile.fillPercent !== 1);
      const next = available[(step * 7 + seed * 13) % available.length];
      if (!next) break;
      planner.fillSkill(next.id);
    }
    } finally { planner.delete(); }
  }
});

test("required augmentation unlocks and minimum vessels survive native decoding", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { vocation: "knight", budget: 700, objective: "health", minVessels: 2, goals: [{ id: 10, target: 2 }] });
  assert.equal(result.feasible, true);
  assert.ok(result.spent <= 700);
  assert.ok(result.vesselCount >= 2);
  assert.equal(result.perks.find(perk => perk.id === 10).count, 2);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.updateByCode(result.code);
    assert.equal(read(planner.getMediumPerksSummary()).find(perk => perk.id === 10).value, 2);
  } finally { planner.delete(); }
});

test("an unaffordable required perk returns a minimum-point wheel without modifying the source wheel", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.fillSkill(engine.EGridTile.QTL0);
    const code = planner.getCode();
    const result = core.solve(engine, highs, strings, { vocation: "knight", code, budget: 1, goals: [{ id: 10, target: 1 }] });
    assert.equal(result.feasible, true);
    assert.equal(result.requestedBudget, 1);
    assert.equal(result.budget, 50);
    assert.equal(result.spent, 50);
    assert.equal(result.perks.find(perk => perk.id === 10)?.count, 1);
    assert.equal(planner.getCode(), code);
  } finally { planner.delete(); }
});

test("the minimum-point sorcerer wheel prefers two Magic Levels over a full Life Leech slice", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "sorcerer", code: "S1JYlBDQAwDALPST30Vw3YqKZpmquObUCOEACWLTWtxCWSO_4BO2aCsWIecSqoAw",
    budget: 1849, minVessels: 8, revelation: [2, 3, 2, 2],
    goals: [{ id: 23, target: 1 }, { id: 25, target: 2 }, { id: 36, target: 2 }],
    grades: { "basic:31": 3, "basic:0": 3, "supreme:57": 3 },
    gemMode: "mastery", masteryGems: [{ id: 57, count: 2, grade: 3 }],
  });
  assert.equal(result.optimal, true);
  assert.equal(result.requestedBudget, 1849);
  assert.equal(result.budget, 1850);
  assert.equal(result.spent, 1850);
  assert.equal(result.damageHealing, 55);
  assert.equal(result.perks.find(perk => perk.name === "Magic Skill Boost")?.count, 2);
  assert.equal(result.code, "S1HYlBDQAwCAPPxl544IeG2pgmNM0Va2gvlzQF6NNIl6tEmNzhw4UXM8E4MWtMBfUB");
});

test("mastery bonuses use the configured grade and preserve gems in generated codes", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.onModChange(1, 3, 2); planner.onModChange(2, 0, 2); planner.onModChange(3, 5, 2);
    const input = { vocation: "knight", code: planner.getCode(), budget: 600, objective: "health", minVessels: 3, revelation: [1, 0, 0, 0], grades: { "supreme:5": 0 } };
    const model = core.buildModel(engine, strings, input);
    assert.deepEqual(model.bonuses[2], { quarter: 0, points: 150 });
    const maximum = core.buildModel(engine, strings, { ...input, grades: { "supreme:5": 3 } });
    assert.equal(maximum.bonuses[2].points, 225);
    const result = core.solve(engine, highs, strings, input);
    assert.equal(result.feasible, true);
    assert.ok(result.domains[0].stage >= 1);
    assert.ok(result.vesselCount >= 3);
    assert.equal(result.grades["supreme:5"], 0);
    planner.updateByCode(result.code);
    const vessels = read(planner.getVesselParameters());
    try {
      assert.equal(vessels[2].keyBasicMod1, 3);
      assert.equal(vessels[2].keyBasicMod2, 0);
      assert.equal(vessels[2].keySupremeMod, 5);
      assert.equal(vessels[2].isUnlocked, true);
    } finally { vessels.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); }
  } finally { planner.delete(); }
});

test("Revelation requirements are enforced in the returned wheel", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { vocation: "paladin", budget: 500, objective: "damage", revelation: [1, 1, 0, 0] });
  assert.equal(result.feasible, true);
  assert.ok(result.domains[0].stage >= 1); assert.ok(result.domains[1].stage >= 1);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.updateByCode(result.code);
    assert.equal(planner.getGridDamageAndHealingBonus() + planner.getVesselsDamageAndHealingBonus(), result.damageHealing);
  } finally { planner.delete(); }
});

test("Druid 1,300 points returns the 1,325-point minimum for Twin Bursts III and Healing Link", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "druid", budget: 1300, objective: "damage", revelation: [0, 0, 3, 0],
    goals: [{ id: 28, target: 1, required: true }],
  });
  assert.equal(result.feasible, true);
  assert.equal(result.optimal, true);
  assert.equal(result.requestedBudget, 1300);
  assert.equal(result.budget, 1325);
  assert.equal(result.spent, 1325);
  assert.equal(result.perks.find(perk => perk.name === "Healing Link")?.count, 1);
  const twin = result.domains.find(domain => domain.name === "Twin Bursts");
  assert.equal(twin.target, 3); assert.equal(twin.stage, 3);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    planner.updateByCode(result.code);
    assert.equal(planner.getSpentSkillPoints(), 1325);
    assert.equal(read(planner.getCornerParameters()).find(corner => corner.id.value === 2).level, 3);
  } finally { planner.delete(); }
});

test("Druid 1,325 points reaches Twin Bursts III with Healing Link within budget", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "druid", budget: 1325, objective: "damage", revelation: [0, 0, 3, 0],
    goals: [{ id: 28, target: 1, required: true }],
  });
  assert.equal(result.feasible, true);
  assert.equal(result.requestedBudget, undefined);
  assert.equal(result.perks.find(perk => perk.name === "Healing Link")?.count, 1);
  assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
});

test("all Revelation stages contribute to damage even when only some stages are required", async () => {
  const [engine] = await ready;
  const model = core.buildModel(engine, strings, { vocation: "druid", budget: 1300, revelation: [0, 0, 3, 0] });
  const [objective] = model.phases;
  assert.equal(objective.name, "damage");
  assert.match(model.lp(objective.terms), /r2_2 = 1/);
  for (const quarter of [0, 1, 2, 3]) {
    assert.deepEqual(objective.terms.filter(([, name]) => name.startsWith(`r${quarter}_`)).map(([weight]) => weight), [4, 5, 11]);
  }
});

test("the minimum wheel fits every selected perk regardless of selection order", async () => {
  const [engine, highs] = await ready;
  for (const order of [[10, 12], [12, 10]]) {
    const result = core.solve(engine, highs, strings, { vocation: "knight", budget: 50, objective: "health", goals: order.map(id => ({ id, target: 1 })) });
    assert.equal(result.feasible, true);
    assert.equal(result.perks.find(perk => perk.id === order[0])?.count, 1);
    assert.equal(result.perks.find(perk => perk.id === order[1])?.count, 1);
    assert.equal(result.requestedBudget, 50);
    assert.equal(result.spent, 100);
  }
});

test("the final tie-break consolidates leftover points while preserving earlier priorities", async () => {
  const [engine, highs] = await ready;
  const input = {
    vocation: "knight", code: "K1Y2AwTJl2goGBwZuBkYHByMgbyDIyYgALwID8___yDEAkBmQgAwA",
    budget: 1000, minVessels: 5, revelation: [0, 3, 0, 0], goals: [{ id: 10, target: 1 }, { id: 12, target: 2 }],
    gemMode: "mastery", masteryGems: [{ id: 22, count: 1 }],
  };
  const { spendingWithTieBreaks } = core.buildModel(engine, strings, input);
  const score = columns => spendingWithTieBreaks(1).reduce((total, [weight, variable]) => total + weight * (columns[variable] ?? 0), 0);
  assert.ok(score({ p2: 50, a2: 1 }) > score({ p2: 49, a2: 1, p11: 1, a11: 1 }));
  const result = core.solve(engine, highs, strings, input);
  assert.equal(result.optimal, true);
  assert.equal(result.spent, 1000);
  assert.equal(result.vesselCount, 5);
  assert.equal(result.damageHealing, 29);
  assert.equal(result.dedication.find(perk => perk.name === "Hit Points").value, 3300);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.updateByCode(result.code);
    const partials = read(planner.getSkillParameters()).filter(tile => tile.currentSkillPoints > 0 && tile.currentSkillPoints < tile.maxSkillPoints);
    assert.deepEqual(partials.map(tile => tile.currentSkillPoints), [25]);
  } finally { planner.delete(); }
});

test("the final tie-break moves equivalent points toward an uncapped Revelation perk", async () => {
  const [engine, highs] = await ready;
  const input = {
    vocation: "knight", code: "K1Y2BgSJl2goGBwZvBiIHByMgbyDICskACMCD__788AxCJgxli_2EAAA",
    budget: 1000, minVessels: 5, revelation: [0, 3, 2, 0], goals: [{ id: 10, target: 1 }, { id: 12, target: 2 }],
    gemMode: "mastery", masteryGems: [{ id: 22, count: 1 }, { id: 23, count: 1 }],
  };
  const { spendingWithTieBreaks } = core.buildModel(engine, strings, input);
  const score = columns => spendingWithTieBreaks(1).reduce((total, [weight, variable]) => total + weight * (columns[variable] ?? 0), 0);
  assert.ok(score({ p2: 50, a2: 1 }) > score({ p11: 50, a11: 1, excess1: 50 }));

  const result = core.solve(engine, highs, strings, input);
  assert.equal(result.optimal, true);
  assert.equal(result.spent, 1000);
  assert.equal(result.damageHealing, 34);
  assert.equal(result.dedication.find(perk => perk.name === "Hit Points").value, 4050);
  assert.equal(result.domains.find(domain => domain.name === "Gift of Life").progress, 100);
  assert.equal(result.domains.find(domain => domain.name === "Executioner's Throw").progress, 1000);
});

test("the Druid's spare 50 points favor Strong Ice Wave's HP and mana over Mass Healing's HP", async () => {
  const [engine, highs] = await ready;
  const code = "D1Y2AAAyNvbzDFAKS8jYxAbLDAtBQgIf__vzwDEHmDGd7_YQAA";
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    assert.equal(planner.updateByCode(code), 1);
    const tiles = read(planner.getSkillParameters());
    const originalStats = read(planner.getSmallPerksSummary());
    const originalDamage = planner.getGridDamageAndHealingBonus() + planner.getVesselsDamageAndHealingBonus();
    assert.equal(tiles.find(tile => tile.id.value === 7).currentSkillPoints, 50);
    assert.equal(tiles.find(tile => tile.id.value === 30).currentSkillPoints, 0);
    assert.equal(tiles.find(tile => tile.id.value === 30).unlocked, true);
    // Keep the rest of the reported wheel fixed to isolate the two choices.
    const locks = tiles.filter(tile => ![7, 30].includes(tile.id.value))
      .map(tile => ` lock${tile.id.value}: p${tile.id.value} = ${tile.currentSkillPoints}`)
      .concat(" lockpair: p7 + p30 = 50").join("\n");
    const result = core.solve(engine, { solve(lp, options) {
      return highs.solve(lp.replace("\nBounds\n", `\n${locks}\nBounds\n`), options);
    } }, strings, { vocation: "druid", code, budget: 825, grades: { "basic:31": 3, "basic:0": 3, "supreme:75": 3 } });
    assert.equal(result.feasible, true);
    assert.equal(result.optimal, true);
    assert.equal(result.damageHealing, originalDamage);
    assert.equal(planner.updateByCode(result.code), 1);
    const optimized = read(planner.getSkillParameters());
    assert.equal(optimized.find(tile => tile.id.value === 7).currentSkillPoints, 0);
    assert.equal(optimized.find(tile => tile.id.value === 30).currentSkillPoints, 50);
    const stats = read(planner.getSmallPerksSummary());
    assert.equal(stats.find(perk => perk.id === 0).value, originalStats.find(perk => perk.id === 0).value);
    assert.equal(stats.find(perk => perk.id === 1).value, originalStats.find(perk => perk.id === 1).value + 300);
  } finally { planner.delete(); }
});

test("the 730-point paladin wheel puts the spare Avatar points into mitigation", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "paladin", code: "P1O8EAAtPAZIq3EZhmAFOs3mC2JAOD_P__8gxApP4fFQAA",
    budget: 730, minVessels: 3, revelation: [2, 0, 0, 1],
    goals: [{ id: 17, target: 1 }, { id: 19, target: 1 }],
    gemMode: "mastery", masteryGems: [{ id: 39, count: 1, grade: 3 }],
  });
  assert.equal(result.optimal, true);
  assert.equal(result.spent, 730);
  assert.equal(result.domains.find(domain => domain.name === "Avatar of Light").progress, 500);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Paladin);
  try {
    planner.updateByCode(result.code);
    const tiles = read(planner.getSkillParameters());
    assert.equal(tiles.find(tile => tile.id.value === 22).currentSkillPoints, 25);
    assert.equal(tiles.find(tile => tile.id.value === 33).currentSkillPoints, 0);
  } finally { planner.delete(); }
});

test("spare points unlock skill boosts after maximizing total damage and healing", async () => {
  const [engine, highs] = await ready;
  const code = "K1Y2BISZl2gkGSwZsBCIyMgIQ3mIQIgIH8___yDEAkBmaI_YcBAA";
  const result = core.solve(engine, highs, strings, {
    vocation: "knight", code, budget: 1000, minVessels: 5, revelation: [0, 3, 1, 0],
    goals: [{ id: 10, target: 1 }, { id: 12, target: 2 }], gemMode: "mastery", masteryGems: [{ id: 22, count: 2 }],
  });
  assert.equal(result.optimal, true);
  assert.equal(result.spent, 1000);
  assert.equal(result.vesselCount, 5);
  assert.equal(result.damageHealing, 33);
  assert.equal(result.domains.find(domain => domain.name === "Executioner's Throw").stage, 3);
  assert.equal(result.domains.find(domain => domain.name === "Combat Mastery").stage, 1);
  assert.deepEqual(result.domains.filter(domain => domain.target === 0).map(domain => domain.stage).sort((a, b) => a - b), [0, 1]);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.updateByCode(code);
    assert.equal(read(planner.getMediumPerksSummary()).find(perk => perk.id === 7).value, 1);
    planner.updateByCode(result.code);
    assert.equal(read(planner.getMediumPerksSummary()).find(perk => perk.id === 7).value, 2);
  } finally { planner.delete(); }
});

test("an unproven minimum is reported as a search limit", async () => {
  const [engine, highs] = await ready;
  const input = { vocation: "knight", budget: 1, goals: [{ id: 10, target: 1 }] };
  let call = 0;
  const result = core.solve(engine, { solve(lp, options) {
    const solution = highs.solve(lp, options);
    return ++call === 1 ? solution : { ...solution, Status: "Time limit reached" };
  } }, strings, input);
  assert.equal(call, 2);
  assert.equal(result.feasible, false);
  assert.match(result.reason, /before confirming the minimum/);
});

test("a proven minimum wheel remains usable when further optimization times out without an allocation", async () => {
  const [engine, highs] = await ready;
  const input = { vocation: "knight", budget: 1, goals: [{ id: 10, target: 1 }] };
  let call = 0;
  const result = core.solve(engine, { solve(lp, options) {
    return ++call === 3 ? { Status: "Time limit reached" } : highs.solve(lp, options);
  } }, strings, input);
  assert.equal(call, 3);
  assert.equal(result.feasible, true);
  assert.equal(result.optimal, false);
  assert.equal(result.requestedBudget, 1);
  assert.equal(result.budget, 50);
  assert.equal(result.spent, 50);
  assert.equal(result.perks.find(perk => perk.id === 10)?.count, 1);
});

test("zero and excess promotion-point budgets remain valid", async () => {
  const [engine, highs] = await ready;
  const empty = core.solve(engine, highs, strings, { vocation: "knight", budget: 0, objective: "health" });
  assert.equal(empty.feasible, true); assert.equal(empty.spent, 0);
  const full = core.solve(engine, highs, strings, { vocation: "knight", budget: 4500, objective: "health" });
  assert.equal(full.feasible, true); assert.equal(full.spent, 4000);
});

test("mitigation uses untruncated rates and native summary rounding", async () => {
  const [engine, highs] = await ready;
  const model = core.buildModel(engine, strings, { vocation: "knight", budget: 17, objective: "mitigation" });
  assert.ok(model.catalog.tiles.filter(tile => tile.small === 4).every(tile => tile.primary === 7.5));
  const result = core.solve(engine, highs, strings, { vocation: "knight", budget: 17, objective: "mitigation" });
  assert.equal(result.feasible, true);
  assert.equal(result.dedication.find(perk => perk.name === "Mitigation Multiplier").value, 127);
});

test("invalid inputs and disconnected candidate allocations are rejected", async () => {
  const [engine] = await ready;
  for (const extra of [{ budget: -1 }, { budget: 1.5 }, { budget: 10000 }, { minVessels: 9 }, { revelation: [4, 0, 0, 0] }, { goals: [{ id: 9999, target: 1 }] }, { objective: "unknown" }]) {
    assert.throws(() => core.buildModel(engine, strings, { vocation: "knight", budget: 500, ...extra }));
  }
  const input = { vocation: "knight", budget: 500 };
  const model = core.buildModel(engine, strings, input);
  assert.throws(() => core.validateAllocation(engine, strings, input, model, { p0: { Primal: 200 } }), /connected/);
});

test("a valid time-limited incumbent is distinguished from a proven optimum", async () => {
  const [engine, highs] = await ready;
  const input = { vocation: "knight", budget: 25, objective: "health" };
  const model = core.buildModel(engine, strings, input);
  const incumbent = highs.solve(model.lp(model.phases[0].terms), { output_flag: false });
  const result = core.solve(engine, { solve: () => ({ ...incumbent, Status: "Time limit reached" }) }, strings, input);
  assert.equal(result.feasible, true);
  assert.equal(result.optimal, false);
  assert.equal(result.spent, 25);
});
