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
        const random = seeded();
        for (let i = 0; i < 30; i++) {
          const gem = simulator.roll(catalog, quality, random);
          assert.equal(gem.vocation, vocation);
          assert.equal(gem.mods.length, quality + 1);
          assert.equal(gem.image, catalog.images[quality]);
          for (const [index, mod] of gem.mods.entries()) {
            const option = catalog.options[mod.kind].find(option => option.id === mod.id);
            assert.ok(option, `incompatible ${mod.kind}: ${mod.id}`);
            if (mod.kind === "supreme") {
              assert.equal(mod.effect, option.effects[0]);
              assert.equal(mod.gradeFourEffect, option.effects[3]);
            } else {
              assert.ok(mod.effect.includes(String(option.effects[0].values[0])));
              assert.ok(mod.gradeFourEffect.includes(String(option.effects[0].values[3])));
            }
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

test("invalid vocations, tiers and random draws fail instead of creating partial gems", async () => {
  const engine = await ready;
  assert.throws(() => simulator.catalog(engine, strings, "unknown"), /vocation/);
  const catalog = simulator.catalog(engine, strings, "knight");
  for (const quality of [-1, 3, 1.5, "2"]) assert.throws(() => simulator.roll(catalog, quality), /Lesser/);
  for (const value of [-.01, 1, NaN, Infinity]) assert.throws(() => simulator.roll(catalog, 0, () => value), /could not be rolled/);
});

function fixture({ vocation = "knight", quality = 2, first = 31, second = 0, supreme = 5 } = {}) {
  const basic = (kind, id) => ({
    kind, id,
    name: id === 31 ? "Hit Points" : id === 0 ? "Physical Resistance" : "Fire Resistance",
    effect: id === 31 ? "+300" : "+1%",
    gradeFourEffect: id === 31 ? "+450" : "+1.5%",
    mastery: false,
  });
  const mods = [basic("basic1", first)];
  if (quality >= 1) mods.push(basic("basic2", second));
  if (quality === 2) mods.push({
    kind: "supreme", id: supreme,
    name: supreme === 5 ? "Revelation Mastery Gift of Life" : "Revelation Mastery Twin Bursts",
    effect: "+150 points", gradeFourEffect: "+225 points", mastery: true,
  });
  return { vocation, quality, image: quality, mods };
}

test("the collection keeps identical gems in individual slots and charges for each opening", () => {
  const session = simulator.createSession();
  session.add(fixture());
  for (let i = 0; i < 600; i++) session.add(fixture({ supreme: 75 }));
  assert.equal(session.total, 601);
  assert.equal(session.totalSpent, 4207000000);
  const twins = simulator.collection(session, { search: "Twin Bursts" });
  assert.equal(twins.length, 600);
  assert.equal(twins[0].id, 2);
  assert.equal(twins.at(-1).id, 601);
});

test("search matches vocation and modifiers, and quality filters keep opening order", () => {
  const session = simulator.createSession();
  for (let i = 0; i < 3; i++) session.add(fixture());
  session.add(fixture({ quality: 0 })); session.add(fixture({ vocation: "druid", supreme: 75 }));
  assert.deepEqual(simulator.collection(session, { quality: "2", search: "GIFT life" }).map(gem => gem.id), [1, 2, 3]);
  assert.equal(simulator.collection(session, { search: "knight health" }).length, 4);
  assert.equal(simulator.collection(session, { search: "druid Twin" })[0].id, 5);
  assert.equal(simulator.collection(session, { quality: "0" })[0].id, 4);
  assert.equal(simulator.collection(session, { quality: "0", search: "Gift" }).length, 0);
});

test("reset clears spending and the collection", () => {
  const session = simulator.createSession(); session.add(fixture()); session.reset();
  assert.equal(session.total, 0); assert.equal(session.gems.size, 0);
  assert.equal(session.totalSpent, 0);
});

test("reshape can reach every alternate native modifier and only changes the selected slot", async () => {
  const catalog = simulator.catalog(await ready, strings, "druid");
  const gem = simulator.roll(catalog, 2, () => 0);
  for (const [slot, current] of gem.mods.entries()) {
    const options = simulator.reshapeOptions(catalog, current);
    assert.equal(options.length, catalog.options[current.kind].length - 1);
    for (const [index, option] of options.entries()) {
      const session = simulator.createSession();
      const { id } = session.add(gem);
      const reshaped = session.reshape(id, catalog, slot, 0, () => (index + .5) / options.length);
      assert.notEqual(reshaped.mods[slot].id, current.id);
      assert.equal(reshaped.mods[slot].id, option.id);
      assert.equal(reshaped.mods[slot].kind, current.kind);
      assert.deepEqual(reshaped.mods.filter((_, i) => i !== slot), gem.mods.filter((_, i) => i !== slot));
    }
  }
});

test("reshape updates the selected gem in place when identical gems are present", async () => {
  const catalog = simulator.catalog(await ready, strings, "knight");
  const gem = simulator.roll(catalog, 2, () => 0);
  const session = simulator.createSession();
  const first = session.add(gem);
  const second = session.add(gem);
  const alternate = session.reshape(first.id, catalog, 0, 50000, () => 0);
  assert.equal(alternate.id, first.id);
  assert.notEqual(alternate.mods[0].id, first.mods[0].id);
  assert.deepEqual(simulator.collection(session), [alternate, second]);
  assert.equal(session.totalSpent, 14175000);

  session.reshape(first.id, catalog, 0, 55000, () => 0);
  assert.deepEqual(simulator.collection(session), [first, second]);
  assert.equal(session.total, 2);
  assert.equal(session.totalSpent, 14355000);
});

test("reshape charges the selected slot fee and leaves the collection intact on failure", async () => {
  const catalog = simulator.catalog(await ready, strings, "knight");
  const gem = simulator.roll(catalog, 2, () => 0);
  const session = simulator.createSession();
  const stored = session.add(gem);
  assert.equal(simulator.reshapeCost(0, 50000), 175000);
  assert.equal(simulator.reshapeCost(1, 50000), 1100000);
  assert.equal(simulator.reshapeCost(2, 500000), 5500000);
  assert.throws(() => session.reshape(stored.id, catalog, 2, -1), /price/);
  assert.throws(() => session.reshape(stored.id, catalog, 3, 50000), /Choose a modifier/);
  assert.throws(() => session.reshape(stored.id, catalog, 1, 50000, () => 1), /could not be rolled/);
  const noAlternatives = { ...catalog, options: { ...catalog.options, basic1: catalog.options.basic1.slice(0, 1) } };
  assert.throws(() => session.reshape(stored.id, noAlternatives, 0, 50000), /no alternative/);
  assert.deepEqual(simulator.collection(session), [stored]);
  assert.equal(session.totalSpent, 7000000);
});

test("upgrading a shared basic modifier charges once across slots, vocations and new gems", () => {
  const session = simulator.createSession();
  const first = session.add(fixture());
  const second = session.add(fixture({ vocation: "druid", second: 31, supreme: 31 }));
  assert.equal(simulator.upgradeCost(first.mods[0], 50000), 39500000);
  assert.equal(session.upgrade(first.id, 0, 50000), true);
  assert.equal(session.modifierEffect(first.mods[0]), "+450");
  assert.equal(session.modifierEffect(second.mods[1]), "+450");
  assert.equal(session.isUpgraded(second.mods[2]), false);
  assert.equal(session.upgrade(second.id, 1, 90000), false);
  assert.equal(session.totalSpent, 53500000);
  assert.deepEqual(simulator.collection(session, { search: "hit points 450" }), [first, second]);

  const revealed = session.add(fixture({ quality: 0 }));
  assert.equal(session.modifierEffect(revealed.mods[0]), "+450");
  session.reset();
  assert.equal(session.isUpgraded(revealed.mods[0]), false);
  assert.equal(session.totalSpent, 0);
});

test("a reshaped modifier inherits its upgrade even after leaving the collection", async () => {
  const catalog = simulator.catalog(await ready, strings, "knight");
  const session = simulator.createSession();
  const original = session.add(simulator.roll(catalog, 0, () => 0));
  session.upgrade(original.id, 0, 50000);
  const different = session.reshape(original.id, catalog, 0, 50000, () => 0);
  assert.equal(session.isUpgraded(different.mods[0]), false);
  const restored = session.reshape(original.id, catalog, 0, 50000, () => 0);
  assert.equal(restored.mods[0].id, original.mods[0].id);
  assert.equal(session.modifierEffect(restored.mods[0]), original.mods[0].gradeFourEffect);
});

test("supreme upgrades use greater fragments and reject invalid costs without changing grades", () => {
  const session = simulator.createSession();
  const gem = session.add(fixture());
  const supreme = gem.mods[2];
  assert.equal(simulator.upgradeCost(supreme, 500000), 117500000);
  assert.throws(() => session.upgrade(gem.id, 2, -1), /upgrade cost/);
  assert.throws(() => session.upgrade(gem.id, 2, Number.MAX_SAFE_INTEGER), /upgrade cost/);
  assert.equal(session.isUpgraded(supreme), false);
  assert.equal(session.totalSpent, 7000000);
  assert.equal(session.upgrade(gem.id, 2, 600000), true);
  assert.equal(session.modifierEffect(supreme), "+225 points");
  assert.equal(session.isUpgraded(gem.mods[0]), false);
  assert.equal(session.totalSpent, 129500000);
});

test("crushing credits each revealed tier's expected fragment value", () => {
  const session = simulator.createSession();
  const lesser = session.add(fixture({ quality: 0 }));
  const regular = session.add(fixture({ quality: 1 }));
  const greater = session.add(fixture());
  assert.equal(session.crush(lesser.id, 50000), 150000);
  assert.equal(session.crush(regular.id, 50000), 300000);
  assert.equal(session.crush(greater.id, 500000), 1500000);
  assert.equal(session.total, 0);
  assert.equal(session.totalSpent, 6475000);
  assert.equal(session.hasActivity, true);
});

test("crushing leaves other gems and upgrades intact and keeps later IDs unique", () => {
  const session = simulator.createSession();
  const first = session.add(fixture());
  const second = session.add(fixture());
  session.upgrade(first.id, 0, 50000);
  assert.throws(() => session.crush(first.id, -1), /fragment value/);
  assert.equal(session.totalSpent, 53500000);
  assert.equal(session.crush(first.id, 600000), 1800000);
  assert.throws(() => session.crush(first.id, 500000), /Choose a gem/);
  const third = session.add(fixture());
  assert.deepEqual(simulator.collection(session).map(gem => gem.id), [second.id, 3]);
  assert.equal(session.isUpgraded(second.mods[0]), true);
  assert.equal(session.isUpgraded(third.mods[0]), true);
  assert.equal(session.totalSpent, 58700000);
});
