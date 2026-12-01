const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../scripts/wheel-optimizer-core.js");
const loadHighs = require("../scripts/optimizer-assets/highs.js");
const strings = require("../data/wheel-planner/SkillwheelStringsJsonLibrary.json");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../scripts/wod-assets/skillgrid.js"), "utf8"));
const ready = Promise.all([createModule(), loadHighs()]);
const read = vector => { try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); } finally { vector.delete(); } };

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
  const result = core.solve(engine, highs, strings, { vocation: "knight", budget: 700, objective: "health", minVessels: 2, goals: [{ id: 10, target: 2, required: true }] });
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

test("impossible required perks return an explanation without modifying the source wheel", async () => {
  const [engine, highs] = await ready;
  const planner = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
  try {
    planner.fillSkill(engine.EGridTile.QTL0);
    const code = planner.getCode();
    const result = core.solve(engine, highs, strings, { vocation: "knight", code, budget: 1, goals: [{ id: 10, target: 1, required: true }] });
    assert.equal(result.feasible, false);
    assert.match(result.reason, /do not fit/);
    assert.equal(planner.getCode(), code);
  } finally { planner.delete(); }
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

test("Druid 1,300 points prioritizes Twin Bursts and Healing Link without taking Avatar", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "druid", budget: 1300, objective: "damage", revelation: [0, 0, 3, 0],
    goals: [{ id: 28, target: 1, required: true }],
  });
  assert.equal(result.feasible, true);
  assert.equal(result.optimal, true);
  assert.equal(result.targetsMet, false);
  assert.equal(result.perks.find(perk => perk.name === "Healing Link")?.count, 1);
  const twin = result.domains.find(domain => domain.name === "Twin Bursts");
  assert.equal(twin.target, 3); assert.equal(twin.stage, 2);
  assert.equal(twin.progress, 975); assert.equal(twin.targetProgress, 1000);
  assert.equal(result.domains.find(domain => domain.name === "Avatar of Nature").stage, 0);
});

test("Druid 1,325 points reaches Twin Bursts III with Healing Link and no Avatar", async () => {
  const [engine, highs] = await ready;
  const result = core.solve(engine, highs, strings, {
    vocation: "druid", budget: 1325, objective: "damage", revelation: [0, 0, 3, 0],
    goals: [{ id: 28, target: 1, required: true }],
  });
  assert.equal(result.feasible, true);
  assert.equal(result.targetsMet, true);
  assert.equal(result.perks.find(perk => perk.name === "Healing Link")?.count, 1);
  assert.equal(result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
  assert.equal(result.domains.find(domain => domain.name === "Avatar of Nature").stage, 0);
});

test("selected Revelation targets are optimized before the main damage goal", async () => {
  const [engine] = await ready;
  const focused = core.buildModel(engine, strings, { vocation: "druid", budget: 1300, objective: "damage", revelation: [0, 0, 3, 0] });
  assert.equal(focused.phases[0].name, "Revelation: Twin Bursts");
  assert.ok(focused.phases.some(phase => phase.name === "unselected Revelation perks"));
  const objective = focused.phases.find(phase => phase.name === "damage");
  assert.ok(objective.terms.some(([, name]) => name === "r2_2"));
  assert.ok(!objective.terms.some(([, name]) => name.startsWith("r3_")));
  const broader = core.buildModel(engine, strings, { vocation: "druid", budget: 1300, objective: "damage", revelation: [0, 0, 3, 0], allowOtherRevelations: true });
  assert.ok(broader.phases.find(phase => phase.name === "damage").terms.some(([, name]) => name.startsWith("r3_")));
});

test("optional perks are optimized in their specified priority order", async () => {
  const [engine, highs] = await ready;
  for (const order of [[10, 12], [12, 10]]) {
    const result = core.solve(engine, highs, strings, { vocation: "knight", budget: 50, objective: "health", goals: order.map(id => ({ id, target: 1, required: false })) });
    assert.equal(result.feasible, true);
    assert.equal(result.perks.find(perk => perk.id === order[0])?.count, 1);
    assert.equal(result.perks.find(perk => perk.id === order[1]), undefined);
    assert.equal(result.spent, 50);
  }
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
