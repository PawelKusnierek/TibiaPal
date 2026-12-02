const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const core = require("../scripts/wheel-optimizer-core.js");
const gems = require("../scripts/wheel-optimizer-gems.js");
const strings = require("../data/wheel-planner/SkillwheelStringsJsonLibrary.json");
const loadHighs = require("../scripts/optimizer-assets/highs.js");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../scripts/wod-assets/skillgrid.js"), "utf8"));
const ready = Promise.all([createModule(), loadHighs()]);
const read = vector => { try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); } finally { vector.delete(); } };
const druid = { vocation: "druid", budget: 1300, objective: "damage", revelation: [0, 0, 3, 0], goals: [{ id: 28, target: 1, required: true }] };
const twinGem = { quality: 2, basic1: 31, basic2: 0, supreme: 75, count: 1 };

test("all-gem mode sockets a mastery gem to reach Twin Bursts III with Healing Link at 1,300 points", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { ...druid, gemMode: "all", gemGrade: 3 });
  assert.equal(result.feasible, true); assert.equal(result.requestedBudget, undefined);
  assert.ok(result.spent <= 1300);
  assert.equal(result.perks.find(perk => perk.name === "Healing Link")?.count, 1);
  assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
  assert.ok(result.gems.some(gem => gem.mods.some(mod => mod.kind === "supreme" && mod.id === 75)));
  assert.equal(result.gems.length, result.vesselCount);
  assert.equal(result.grades["supreme:75"], 3);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    assert.equal(planner.updateByCode(result.code), 1);
    const vessels = read(planner.getVesselParameters());
    try { assert.equal(vessels.filter(vessel => vessel.isUnlocked && vessel.hasGem).length, result.gems.length); }
    finally { vessels.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); }
  } finally { planner.delete(); }
});

test("selected gems respect quantities, quality, and grade I mastery values", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { ...druid, gemMode: "selected", gemGrade: 0, gemPool: [twinGem] });
  assert.equal(result.feasible, true); assert.equal(result.requestedBudget, undefined);
  assert.equal(result.gems.length, 1);
  assert.equal(result.gems[0].quality, 2);
  assert.deepEqual(result.gems[0].mods.map(mod => mod.id), [31, 0, 75]);
  assert.ok(result.gems[0].mods.every(mod => mod.grade === 0));
  assert.equal(result.grades["supreme:75"], 0);
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    planner.updateByCode(result.code);
    const tiles = read(planner.getSkillParameters());
    const progress = tiles.filter(tile => tile.quarter.value === 2).reduce((sum, tile) => sum + tile.currentSkillPoints + (tile.fillPercent === 1 && tile.mediumPerkCategory === engine.EMediumPerkCategory.RevelationMastery ? tile.mediumPerkValue : 0), 0);
    assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").progress, progress + 150);
  } finally { planner.delete(); }
});

test("an unavailable mastery gem is never invented for a selected inventory", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { ...druid, gemMode: "selected", gemGrade: 3, gemPool: [{ quality: 0, basic1: 31, count: 1 }] });
  assert.equal(result.feasible, true); assert.equal(result.requestedBudget, 1300);
  assert.equal(result.spent, 1325);
  assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
  assert.ok(result.gems.every(gem => gem.quality === 0));
});

test("gems are removed from generated codes when gem use is disabled", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    planner.onModChange(1, 31, 2); planner.onModChange(2, 0, 2); planner.onModChange(3, 75, 2);
    const source = planner.getCode();
    const result = core.solve(engine, highs, strings, { ...druid, code: source, gemMode: "none" });
    assert.equal(result.feasible, true); assert.equal(result.requestedBudget, 1300);
    assert.equal(result.gems.length, 0); assert.deepEqual(result.grades, {});
    assert.equal(planner.getCode(), source);
    planner.updateByCode(result.code);
    const vessels = read(planner.getVesselParameters());
    try { assert.ok(vessels.every(vessel => !vessel.hasGem && vessel.keyBasicMod1 === -1 && vessel.keySupremeMod === -1)); }
    finally { vessels.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); }
  } finally { planner.delete(); }
});

test("an empty mastery inventory exports active basics and prefill instructions for unlocked greater vessels", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    planner.onModChange(1, 31, 2); planner.onModChange(2, 0, 2); planner.onModChange(3, 75, 2);
    const result = core.solve(engine, highs, strings, { ...druid, code: planner.getCode(), minVessels: 3, gemMode: "mastery", masteryGems: [] });
    assert.equal(result.feasible, true);
    assert.equal(result.requestedBudget, 1300);
    assert.ok(result.vesselCount >= 3);
    assert.deepEqual(result.grades, { "basic:31": 3, "basic:0": 3 });
    planner.updateByCode(result.code);
    const vessels = read(planner.getVesselParameters());
    try {
      assert.deepEqual(result.pendingGems, vessels.filter(vessel => vessel.isUnlocked && vessel.vesselLevel === 2)
        .map(vessel => ({ id: vessel.id, basic1: 31, basic2: 0 })));
      for (const vessel of vessels) {
        const filled = vessel.isUnlocked && vessel.vesselLevel < 2;
        assert.equal(vessel.hasGem, filled);
        assert.equal(vessel.keyBasicMod1, filled ? 31 : -1);
        assert.equal(vessel.keyBasicMod2, filled && vessel.vesselLevel === 1 ? 0 : -1);
        assert.equal(vessel.keySupremeMod, -1);
      }
      const hp = result.dedication.find(perk => perk.name === "Hit Points");
      const nativeHp = read(planner.getGemsBasicModEffectSummary()).find(mod => mod.id === 10);
      assert.equal(hp.value - hp.baseValue, nativeHp.value);
    } finally { vessels.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); }
  } finally { planner.delete(); }
});

test("mastery inventory accepts only compatible modifiers, whole quantities, and grades I to IV", async () => {
  const [engine] = await ready;
  const catalog = core.inspect(engine, strings, "druid");
  const input = { ...druid, gemMode: "mastery", gemGrade: 0 };
  const pool = gems.prepare(catalog, { ...input, masteryGems: [
    { id: 75, count: 2, grade: 0 }, { id: 5, count: 1, grade: 1 }, { id: 74, count: 1, grade: 2 }, { id: 73, count: 1 },
  ] });
  assert.deepEqual(pool.candidates.filter(gem => gem.quality === 2).map(gem => [gem.supreme, gem.count, gem.mastery.points]), [[75, 2, 150], [5, 1, 165], [74, 1, 180], [73, 1, 225]]);
  for (const masteryGems of [[{ id: 1, count: 1 }], [{ id: 21, count: 1 }], [{ id: 75, count: 1.5 }], [{ id: 75, count: 1 }, { id: 75, count: 2 }]]) {
    assert.throws(() => gems.prepare(catalog, { ...input, masteryGems }), /whole quantity/);
  }
  assert.throws(() => gems.prepare(catalog, { ...input, masteryGems: [{ id: 75, count: 1, grade: 4 }] }), /grade from I to IV/);
});

test("mastery grade changes the minimum budget and preserves the Grade IV basic modifiers", async () => {
  const [engine, highs] = await ready;
  for (const [grade, budget] of [[0, 1175], [1, 1160], [2, 1145], [3, 1100]]) {
    const result = core.solve(engine, highs, strings, { ...druid, budget: 0, minVessels: 3, gemMode: "mastery", masteryGems: [{ id: 75, count: 1, grade }] });
    assert.equal(result.feasible, true);
    assert.equal(result.spent, budget);
    assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
    assert.deepEqual(result.grades, { "basic:31": 3, "basic:0": 3, "supreme:75": grade });
  }
});

test("a mixed inventory never exceeds ownership counts or places gems in the wrong vessels", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, { ...druid, gemMode: "selected", gemGrade: 3, gemPool: [twinGem, { quality: 0, basic1: 31, count: 1 }] });
  assert.equal(result.feasible, true);
  assert.ok(result.gems.filter(gem => gem.quality === 2).length <= 1);
  assert.ok(result.gems.filter(gem => gem.quality === 0).length <= 1);
  assert.equal(result.gems.filter(gem => gem.quality === 1).length, 0);
  const quality = [0, 1, 2, 0, 2, 1, 2, 2];
  assert.ok(result.gems.every(gem => gem.quality === quality[gem.vessel - 1] && gem.vessel <= result.vesselCount));
});

for (const vocation of ["knight", "paladin", "sorcerer", "druid", "monk"]) {
  test(`${vocation}: all-gem builds use native compatible modifiers`, async () => {
    const [engine, highs] = await ready;
    const catalog = core.inspect(engine, strings, vocation);
    const result = core.solve(engine, highs, strings, { vocation, budget: 300, objective: "health", gemMode: "all", gemGrade: 3 });
    assert.equal(result.feasible, true);
    assert.ok(result.gems.length > 0);
    assert.equal(result.gems.length, result.vesselCount);
    for (const gem of result.gems) for (const mod of gem.mods) assert.ok(catalog.gemOptions[mod.kind].some(option => option.id === mod.id));
    const hp = result.dedication.find(perk => perk.name === "Hit Points");
    assert.ok(hp.value > hp.baseValue);
  });
}

test("mana, capacity, and mitigation goals choose the relevant primary gem modifier", async () => {
  const [engine, highs] = await ready;
  const catalog = core.inspect(engine, strings, "druid");
  for (const [objective, effectId] of [["mana", 11], ["capacity", 12], ["mitigation", 9]]) {
    const result = core.solve(engine, highs, strings, { vocation: "druid", budget: 150, objective, gemMode: "all", gemGrade: 2 });
    assert.equal(result.feasible, true);
    assert.ok(result.gems.length > 0);
    for (const gem of result.gems) {
      const primary = gem.mods.find(mod => mod.kind === "basic1");
      assert.ok(catalog.gemOptions.basic1.find(mod => mod.id === primary.id).effects.some(effect => effect.id === effectId));
    }
  }
});

test("configured-gem mode preserves independent modifier grades", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Druid);
  try {
    planner.onModChange(1, 31, 2); planner.onModChange(2, 0, 2); planner.onModChange(3, 75, 2);
    const grades = { "basic:31": 0, "basic:0": 1, "supreme:75": 2 };
    const result = core.solve(engine, highs, strings, { vocation: "druid", code: planner.getCode(), budget: 600, objective: "health", minVessels: 3, gemMode: "current", grades });
    assert.equal(result.feasible, true);
    assert.deepEqual(result.grades, grades);
    assert.ok(result.gems.some(gem => gem.mods.some(mod => mod.id === 75 && mod.grade === 2)));
  } finally { planner.delete(); }
});

test("invalid and empty gem inventories are rejected before solving", async () => {
  const [engine] = await ready;
  for (const extra of [{ gemPool: [] }, { gemGrade: 4 }, { gemPool: [{ ...twinGem, quality: 3 }] }, { gemPool: [{ ...twinGem, basic1: 9999 }] }, { gemPool: [{ ...twinGem, basic2: 48 }] }, { gemPool: [{ ...twinGem, supreme: 21 }] }, { gemPool: [{ ...twinGem, count: 0 }] }, { gemPool: [{ ...twinGem, count: 9 }] }]) {
    assert.throws(() => core.buildModel(engine, strings, { ...druid, gemMode: "selected", gemGrade: 3, gemPool: [twinGem], ...extra }));
  }
});

test("automatic special modifiers match the requested perk instead of unrelated names", async () => {
  const [engine] = await ready;
  const catalog = core.inspect(engine, strings, "druid");
  const pool = gems.prepare(catalog, { ...druid, gemMode: "all", gemGrade: 3 });
  assert.ok(pool.candidates.some(gem => gem.supreme === 1));
  assert.ok(!pool.candidates.some(gem => gem.supreme === 4));
  const avatar = gems.prepare(catalog, { vocation: "druid", objective: "damage", revelation: [0, 0, 0, 3], gemMode: "all" });
  assert.ok(avatar.candidates.some(gem => gem.supreme === 59));
});
