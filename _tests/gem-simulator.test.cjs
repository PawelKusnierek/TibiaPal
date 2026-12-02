const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const simulator = require("../scripts/gem-simulator-core.js");
const strings = require("../data/wheel-planner/SkillwheelStringsJsonLibrary.json");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../scripts/wod-assets/skillgrid.js"), "utf8"));
const ready = createModule();
const read = vector => { try { return Array.from({ length: vector.size() }, (_, i) => vector.get(i)); } finally { vector.delete(); } };
function seeded() { let state = 173; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; }; }

for (const vocation of simulator.VOCATIONS) {
  test(`${vocation}: every tier rolls complete, native-compatible gems at Grade I`, async () => {
    const engine = await ready;
    const catalog = simulator.catalog(engine, strings, vocation);
    const planner = new engine.SkillwheelPlanner(engine.EActiveVocation[vocation[0].toUpperCase() + vocation.slice(1)]);
    const vessels = read(planner.getVesselParameters());
    try {
      for (let quality = 0; quality < 3; quality++) {
        const vessel = vessels.find(vessel => vessel.vesselLevel === quality);
        for (const gem of simulator.batch(catalog, quality, 30, seeded())) {
          assert.equal(gem.vocation, vocation);
          assert.equal(gem.mods.length, quality + 1);
          assert.equal(gem.image, catalog.images[quality]);
          for (const [index, mod] of gem.mods.entries()) {
            const option = catalog.options[mod.kind].find(option => option.id === mod.id);
            assert.ok(option, `incompatible ${mod.kind}: ${mod.id}`);
            if (mod.kind === "supreme") assert.equal(mod.effect, option.effects[0]);
            else assert.ok(mod.effect.includes(String(option.effects[0].values[0])));
            planner.onModChange(index + 1, mod.id, vessel.id);
          }
          const assigned = read(planner.getVesselParameters());
          try {
            const native = assigned.find(candidate => candidate.id === vessel.id);
            assert.equal(native.hasGem, true);
            assert.equal(native.gemImgId, gem.image);
            assert.equal(native.keyBasicMod1, gem.mods[0].id);
            if (quality >= 1) assert.equal(native.keyBasicMod2, gem.mods[1].id);
            if (quality === 2) assert.equal(native.keySupremeMod, gem.mods[2].id);
          } finally { assigned.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); }
        }
      }
    } finally { vessels.forEach(vessel => { vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); }); planner.delete(); }
  });
}

test("uniform slot selection can reach every available modifier, including the first and last", async () => {
  const catalog = simulator.catalog(await ready, strings, "druid");
  for (const [index, kind] of ["basic1", "basic2", "supreme"].entries()) {
    const options = catalog.options[kind];
    const reached = new Set();
    for (let option = 0; option < options.length; option++) {
      const gem = simulator.roll(catalog, 2, () => (option + .5) / options.length);
      reached.add(gem.mods[index].id);
    }
    assert.deepEqual(reached, new Set(options.map(option => option.id)));
    assert.equal(simulator.roll(catalog, 2, () => 0).mods[index].id, options[0].id);
    assert.equal(simulator.roll(catalog, 2, () => .999999999).mods[index].id, options.at(-1).id);
  }
});

test("each slot is rolled independently, so valid duplicate basic modifiers remain possible", async () => {
  const catalog = simulator.catalog(await ready, strings, "knight");
  const id = catalog.options.basic1.find(option => catalog.options.basic2.some(other => other.id === option.id)).id;
  const values = [catalog.options.basic1.findIndex(option => option.id === id) / catalog.options.basic1.length, catalog.options.basic2.findIndex(option => option.id === id) / catalog.options.basic2.length, 0];
  let draws = 0;
  const gem = simulator.roll(catalog, 2, () => values[draws++]);
  assert.equal(draws, 3);
  assert.equal(gem.mods[0].id, gem.mods[1].id);
});

test("invalid vocations, tiers, batch sizes and random draws fail instead of creating partial gems", async () => {
  const engine = await ready;
  assert.throws(() => simulator.catalog(engine, strings, "unknown"), /vocation/);
  const catalog = simulator.catalog(engine, strings, "knight");
  for (const quality of [-1, 3, 1.5, "2"]) assert.throws(() => simulator.roll(catalog, quality), /Lesser/);
  for (const count of [0, -1, 101, 2.5, Infinity, "10"]) assert.throws(() => simulator.batch(catalog, 2, count), /1 and 100/);
  for (const value of [-.01, 1, NaN, Infinity]) assert.throws(() => simulator.roll(catalog, 0, () => value), /could not be rolled/);
  assert.equal(simulator.batch(catalog, 2, 100).length, 100);
});

test("collection signatures distinguish vocations and gem tiers while recognizing repeat rolls", async () => {
  const engine = await ready;
  const knight = simulator.catalog(engine, strings, "knight"), druid = simulator.catalog(engine, strings, "druid");
  assert.equal(simulator.signature(simulator.roll(knight, 2, () => 0)), simulator.signature(simulator.roll(knight, 2, () => 0)));
  assert.notEqual(simulator.signature(simulator.roll(knight, 0, () => 0)), simulator.signature(simulator.roll(knight, 1, () => 0)));
  assert.notEqual(simulator.signature(simulator.roll(knight, 0, () => 0)), simulator.signature(simulator.roll(druid, 0, () => 0)));
});

function fixture({ vocation = "knight", quality = 2, first = 31, second = 0, supreme = 5 } = {}) {
  const basic = (kind, id) => ({ kind, id, name: id === 31 ? "Hit Points" : id === 0 ? "Physical Resistance" : "Fire Resistance", effect: id === 31 ? "+300" : "+1%", mastery: false });
  return { vocation, quality, image: quality, mods: [basic("basic1", first), ...(quality >= 1 ? [basic("basic2", second)] : []), ...(quality === 2 ? [{ kind: "supreme", id: supreme, name: supreme === 5 ? "Revelation Mastery Gift of Life" : "Revelation Mastery Twin Bursts", effect: "+150 points", mastery: true }] : [])] };
}

test("session accounting retains whole-session combination counts and first hits beyond the recent-history limit", () => {
  const session = simulator.createSession();
  session.add(fixture());
  for (let i = 0; i < 600; i++) session.add(fixture({ supreme: 75 }));
  const target = { vocation: "knight", quality: 2, mods: { supreme: 5 } };
  assert.equal(session.total, 601);
  assert.equal(session.recent.length, 500);
  assert.equal(session.entries.size, 2);
  assert.equal(session.counts[2], 601);
  const stats = simulator.targetStats(session, target);
  assert.deepEqual(stats, { count: 1, firstOpening: 1, lastOpening: 1 });
  assert.equal(stats.firstOpening * simulator.GOLD_PER_OPENING, 6000000);
  assert.equal(session.total * simulator.GOLD_PER_OPENING, 3606000000);
  assert.equal(simulator.collection(session, { view: "gems", search: "Twin Bursts" }).rows[0].count, 600);
});

test("duplicate basic modifiers count as one matching gem and two modifier rolls", () => {
  const session = simulator.createSession();
  session.add(fixture({ second: 31 })); session.add(fixture({ second: 31 }));
  const result = simulator.collection(session, { search: "HP" });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].name, "Hit Points");
  assert.equal(result.rows[0].count, 2);
  assert.equal(result.rows[0].occurrences, 4);
});

test("search, vocation, tier and modifier-type filters use full-session counts", () => {
  const session = simulator.createSession();
  for (let i = 0; i < 3; i++) session.add(fixture());
  session.add(fixture({ quality: 0 })); session.add(fixture({ vocation: "druid", supreme: 75 }));
  const filtered = simulator.collection(session, { vocation: "knight", quality: "2", kind: "mastery", search: "GIFT life" });
  assert.equal(filtered.scopeTotal, 3);
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0].count, 3);
  assert.equal(simulator.collection(session, { vocation: "knight", search: "health" }).rows[0].count, 4);
  assert.equal(simulator.collection(session, { view: "gems", search: "druid Twin" }).rows[0].count, 1);
  assert.equal(simulator.collection(session, { view: "recent", search: "Lesser" }).rows.length, 1);
  assert.equal(simulator.collection(session, { kind: "basic", search: "Gift" }).rows.length, 0);
});

test("target matching respects the selected vocation, quality and modifier positions", () => {
  const target = { vocation: "knight", quality: 2, mods: { basic1: 31, basic2: null, supreme: 5 } };
  assert.equal(simulator.matchesTarget(fixture(), target), true);
  assert.equal(simulator.matchesTarget(fixture({ vocation: "druid" }), target), false);
  assert.equal(simulator.matchesTarget(fixture({ quality: 1 }), target), false);
  assert.equal(simulator.matchesTarget(fixture({ first: 3, second: 31 }), target), false);
  assert.equal(simulator.matchesTarget(fixture({ supreme: 75 }), target), false);
  assert.equal(simulator.matchesTarget(fixture({ second: 3 }), target), true);
});

test("unselected targets cannot start a hunt, while modifier ID zero is a valid target", () => {
  const blank = { vocation: "knight", quality: 2, mods: { basic1: null, basic2: null, supreme: null } };
  assert.equal(simulator.hasTarget(blank), false);
  assert.equal(simulator.matchesTarget(fixture(), blank), false);
  const dodge = { ...blank, mods: { supreme: 0 } };
  assert.equal(simulator.hasTarget(dodge), true);
  assert.equal(simulator.matchesTarget(fixture({ supreme: 0 }), dodge), true);
});

test("first-hit gold includes previous nonmatching gems and the winning opening", () => {
  const session = simulator.createSession();
  session.add(fixture({ quality: 0 }));
  session.add(fixture({ vocation: "druid" }));
  session.add(fixture({ first: 3 }));
  session.add(fixture()); session.add(fixture());
  const stats = simulator.targetStats(session, { vocation: "knight", quality: 2, mods: { basic1: 31, supreme: 5 } });
  assert.deepEqual(stats, { count: 2, firstOpening: 4, lastOpening: 5 });
  assert.equal(stats.firstOpening * simulator.GOLD_PER_OPENING, 24000000);
});

test("reset clears all totals, stored combinations and target accounting", () => {
  const session = simulator.createSession(); session.add(fixture()); session.reset();
  assert.equal(session.total, 0); assert.equal(session.entries.size, 0); assert.equal(session.recent.length, 0);
  assert.deepEqual(session.counts, [0, 0, 0]);
  assert.deepEqual(simulator.targetStats(session, { vocation: "knight", quality: 2, mods: { supreme: 5 } }), { count: 0, firstOpening: null, lastOpening: null });
});
