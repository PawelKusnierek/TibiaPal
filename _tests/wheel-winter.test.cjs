// node --test _tests/wheel-winter.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { upgradePreview, QUALITIES, VOCATIONS } = require("../scripts/wheel-planner.js");
const root = path.join(__dirname, "..");
const strings = JSON.parse(fs.readFileSync(path.join(root, "data/wheel-planner/SkillwheelStringsJsonLibrary.json")));
vm.runInThisContext(fs.readFileSync(path.join(root, "scripts/wod-assets/skillgrid.js"), "utf8"));
const engineReady = createModule();
function read(vector) {
  try { return Array.from({ length: vector.size() }, (_, index) => vector.get(index)); }
  finally { vector.delete?.(); }
}
function planner(t, module, vocation = "Knight") {
  const result = new module.SkillwheelPlanner(module.EActiveVocation[vocation]);
  t.after(() => result.delete());
  return result;
}
function fill(p) {
  for (let round = 0; round < 5; round++) read(p.getSkillParameters()).filter(tile => tile.unlocked).forEach(tile => p.fillSkill(tile.id));
}
function vessels(p) {
  return read(p.getVesselParameters()).map(vessel => {
    vessel.valueBasicMod1.delete(); vessel.valueBasicMod2.delete(); return vessel;
  });
}
function preview(data = {}) {
  return "TPW26_" + Buffer.from(JSON.stringify({ version: 1, vocation: "knight", points: "K0Y2AAgWkp3mDaiAEb-I8EAA", budget: null, gems: Array(8).fill(null), grades: {}, ...data })).toString("base64url");
}
test("the supplied official winter code imports and exports unchanged", async t => {
  const p = planner(t, await engineReady);
  assert.equal(p.updateByCode("K1Y2AgDP7jAAA"), 1);
  assert.equal(p.getCode(), "K1Y2AgDP7jAAA");
  assert.equal(p.getSpentSkillPoints(), 0);
  assert.equal(vessels(p).length, 8);
});
for (const vocation of VOCATIONS) {
  test(`${vocation}: native vessels, mastery slices and official code round trip`, async t => {
    const engine = await engineReady;
    const p = planner(t, engine, vocation[0].toUpperCase() + vocation.slice(1));
    const tiles = read(p.getSkillParameters());
    assert.equal(tiles.length, 36);
    assert.equal(tiles.filter(tile => tile.mediumPerkCategory === engine.EMediumPerkCategory.GemVessel).length, 8);
    assert.equal(tiles.filter(tile => tile.mediumPerkCategory === engine.EMediumPerkCategory.RevelationMastery).length, 4);
    assert.deepEqual(vessels(p).map(vessel => vessel.vesselLevel), QUALITIES);
    fill(p);
    assert.equal(p.getSpentSkillPoints(), 4000);
    assert.equal(p.getVesselsDamageAndHealingBonus(), 8);
    assert.equal(p.getGridDamageAndHealingBonus(), 80);
    assert.equal(vessels(p).every(vessel => vessel.isUnlocked), true);
    const code = p.getCode(), copy = planner(t, engine);
    assert.equal(copy.updateByCode(code), 1);
    assert.equal(copy.getCode(), code);
    assert.equal(copy.getVocation(), p.getVocation());
  });
}
test("released knight layout includes the 75-point vessel and 150-point leech", async t => {
  const engine = await engineReady;
  const p = planner(t, engine), tiles = read(p.getSkillParameters());
  const tile = key => tiles.find(tile => tile.id === engine.EGridTile[key]);
  assert.equal(tile("QTR3").mediumPerkCategory, engine.EMediumPerkCategory.GemVessel);
  assert.equal(tile("QTR3").maxSkillPoints, 75);
  assert.equal(tile("QTL7").mediumPerkId, 5);
  assert.equal(tile("QTL7").maxSkillPoints, 150);
  p.fillSkill(engine.EGridTile.QTL0);
  p.addToSkill(engine.EGridTile.QTL3, 74);
  assert.equal(read(p.getCornerParameters())[0].level, 0);
  p.addToSkill(engine.EGridTile.QTL3, 1);
  assert.equal(p.getSpentSkillPoints(), 125);
  assert.equal(read(p.getCornerParameters())[0].currentSkillPoints, 250);
  assert.equal(read(p.getCornerParameters())[0].level, 1);
});
test("all eight gems persist in official codes; locked gems have no effects", async t => {
  const engine = await engineReady;
  const p = planner(t, engine);
  for (let vessel = 0; vessel < 8; vessel++) {
    p.onModChange(1, 3, vessel);
    if (QUALITIES[vessel] >= 1) p.onModChange(2, 0, vessel);
    if (QUALITIES[vessel] === 2) p.onModChange(3, 94, vessel);
  }
  assert.equal(read(p.getGemsSupremeModSummary()).length, 0);
  fill(p);
  const code = p.getCode(), copy = planner(t, engine);
  assert.equal(copy.updateByCode(code), 1);
  assert.equal(vessels(copy).filter(vessel => vessel.hasGem).length, 8);
  assert.equal(vessels(copy).filter(vessel => vessel.keySupremeMod === 94).length, 4);
  assert.ok(Math.abs(read(copy.getGemsSupremeModSummary()).find(mod => mod.id === 94).value - .6) < 1e-8);
});
test("old official codes use native migration; malformed codes preserve the build", async t => {
  const engine = await engineReady;
  const p = planner(t, engine);
  assert.equal(p.updateByCode("D0Y2AAgWkp3mDaiAEb-I8EAA"), 0);
  assert.equal(p.getVocation(), engine.EActiveVocation.Druid);
  assert.equal(p.getSpentSkillPoints(), 375);
  const code = p.getCode();
  assert.equal(p.updateByCode("broken code"), -1);
  assert.equal(p.getCode(), code);
});
test("preview migration preserves points, gems, mapped mod IDs, grades and budget", async t => {
  const engine = await engineReady;
  const p = planner(t, engine), gems = Array(8).fill(null);
  gems[2] = { mods: [3, 0, "new:0:1"] };
  gems[4] = { mods: [3, 0, "chain:chivalrous-challenge"] };
  const preferences = upgradePreview(engine, p, preview({ gems, grades: { "basic:3": 0, "supreme:new:0:1": 2, "supreme:chain:chivalrous-challenge": 3 }, budget: 800 }));
  assert.equal(p.getSpentSkillPoints(), 375);
  assert.equal(vessels(p)[2].keySupremeMod, 94);
  assert.equal(vessels(p)[4].keySupremeMod, 97);
  assert.deepEqual(preferences, { grades: { "basic:3": 0, "supreme:94": 2, "supreme:97": 3 }, budget: 800 });
  assert.match(p.getCode(), /^K1/);
  const code = p.getCode();
  for (const data of [{ budget: -1 }, { points: "broken" }, { grades: { "supreme:nope": 3 } }, { gems: [{ mods: [9999] }, ...Array(7).fill(null)] }]) {
    assert.throws(() => upgradePreview(engine, p, preview(data)));
    assert.equal(p.getCode(), code);
  }
});

// Exercise the bridge and native WASM together without a browser or DOM renderer.
async function bridge(t, { ready = true } = {}) {
  const module = await createModule(), listeners = {}, docListeners = {}, messages = [];
  let p;
  const parent = { postMessage: message => messages.push(message) };
  const location = { origin: "https://tibiapal.com", search: "?embed=damage", href: "https://tibiapal.com/wheel-planner?embed=damage" };
  const window = { parent, location, createModule: async () => module, addEventListener: (name, callback) => { listeners[name] = callback; }, dispatchEvent: event => listeners[event.type]?.(event), setTimeout: () => 1 };
  const document = {
    documentElement: { classList: { add() {} } },
    addEventListener: (name, callback) => { docListeners[name] = callback; },
    querySelectorAll: () => [],
    querySelector: selector => {
      if (selector === 'input[name="wod-vocation"]:checked') return { value: "knight" };
      if (selector === "#wod-code") return { textContent: p?.getCode() ?? "" };
      if (selector === "#wod-reqpoints") return { textContent: String(p?.getSpentSkillPoints() ?? 0) };
      return null;
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, "scripts/wheel-damage-bridge.js"), "utf8"), {
    window, document, Event, URLSearchParams, URL, clearTimeout() {}, fetch: async () => ({ ok: true, json: async () => strings }),
  });
  await window.createModule();
  p = planner(t, module);
  window.wodPlannerRefresh = () => { read(p.getCornerParameters()); vessels(p); return true; };
  const domReady = listeners.DOMContentLoaded();
  function signalReady() {
    listeners["tibiapal:wheel-ready"]();
    return domReady;
  }
  if (ready) await signalReady();
  async function message(type, data = {}) {
    listeners.message({ origin: location.origin, source: parent, data: { type, ...data } });
    await new Promise(resolve => setImmediate(resolve));
  }
  return { p, module, message, messages, signalReady, window };
}
test("the live planner prefills an unlocked greater vessel and leaves its special modifier empty", async t => {
  const { p, module, window } = await bridge(t);
  for (const key of ["QTL0", "QTL3", "QBR0", "QTR0", "QTR3"]) p.fillSkill(module.EGridTile[key]);
  p.onModChange(3, 5, 2);
  const code = p.getCode();
  assert.equal(vessels(p)[2].isUnlocked, true);
  assert.equal(vessels(p)[4].isUnlocked, false);
  window.dispatchEvent({ type: "tibiapal:wheel-prefill-gems", detail: [{ id: 2, basic1: 31, basic2: 0 }, { id: 4, basic1: 31, basic2: 0 }] });
  const [, , greater, , locked] = vessels(p);
  assert.equal(greater.keyBasicMod1, 31);
  assert.equal(greater.keyBasicMod2, 0);
  assert.equal(greater.keySupremeMod, -1);
  assert.equal(greater.hasGem, false);
  assert.equal(locked.keyBasicMod1, -1);
  assert.equal(p.getCode(), code);
  assert.deepEqual(read(p.getGemsBasicModEffectSummary()), []);
  p.onModChange(3, 5, 2);
  assert.equal(vessels(p)[2].hasGem, true);
  assert.notEqual(p.getCode(), code);
});
test("embedded build replies and the optimizer wait for native initialization", async t => {
  const { p, message, messages, signalReady, window } = await bridge(t, { ready: false });
  assert.match(p.getCode(), /^K1/);
  let initialized = false;
  window.addEventListener("tibiapal:wheel-initialized", () => { initialized = window.tibiapalWheelSnapshot().initialized; });
  assert.equal(window.tibiapalWheelSnapshot().initialized, false);
  await message("tibiapal:request-wheel-build");
  assert.equal(messages.length, 0);
  await signalReady();
  assert.equal(initialized, true);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].payload.code, p.getCode());
});
test("bridge grades are independent; mastery includes the filled slice's bonus", async t => {
  const { p, module: m, message, messages } = await bridge(t);
  for (const key of ["QTL0", "QTL3", "QBR0", "QTR0", "QTR3"]) p.fillSkill(m.EGridTile[key]);
  p.addToSkill(m.EGridTile.QTL4, 25);
  p.onModChange(1, 3, 2); p.onModChange(2, 0, 2); p.onModChange(3, 5, 2);
  await message("tibiapal:set-wheel-grades", { grades: { "basic:3": 0, "supreme:5": 3 } });
  assert.equal(read(p.getCornerParameters())[0].level, 2, "grade I basic must not cap grade IV supreme");
  assert.equal(p.getGridDamageAndHealingBonus(), 9);
  await message("tibiapal:set-wheel-grades", { grades: { "basic:3": 0, "supreme:5": 0 } });
  const corner = read(p.getCornerParameters())[0];
  assert.equal(corner.level, 1);
  assert.equal(corner.currentSkillPoints, 425);
  assert.equal(p.getGridDamageAndHealingBonus(), 4);
  await message("tibiapal:request-wheel-build");
  const payload = messages.at(-1).payload;
  assert.match(payload.code, /^K1/);
  assert.equal(payload.effects.find(row => row.name === "Revelation Mastery Gift of Life").value, "+150");
});
test("bridge reports every active winter gem with released Shield Slam values", async t => {
  const { p, message, messages } = await bridge(t);
  fill(p);
  for (const vessel of [2, 4, 6, 7]) {
    p.onModChange(1, 3, vessel); p.onModChange(2, 0, vessel); p.onModChange(3, 94, vessel);
  }
  await message("tibiapal:set-wheel-grades", { grades: { "basic:3": 0, "supreme:94": 3 } });
  await message("tibiapal:request-wheel-build");
  const effect = messages.at(-1).payload.effects.find(row => row.name === "Augmented Shield Slam");
  assert.equal(effect.value, "+60%");
  assert.deepEqual(Array.from(effect.details), ["+60% Base Damage"]);
});
test("bridge reports cooldown seconds, Momentum, chain targets and range separately", async t => {
  const { p, message, messages } = await bridge(t);
  fill(p);
  for (const vessel of [2, 4, 6, 7]) {
    p.onModChange(1, 3, vessel);
    p.onModChange(2, 0, vessel);
    p.onModChange(3, vessel < 6 ? 7 : 97, vessel);
  }
  await message("tibiapal:set-wheel-grades", { grades: { "supreme:7": 3, "supreme:97": 2 } });
  await message("tibiapal:request-wheel-build");
  const effects = messages.at(-1).payload.effects;
  const row = name => effects.find(effect => effect.name === name);
  assert.equal(row("Augmented Executioner's Throw").value, "-4s");
  assert.equal(row("Momentum").value, "+2%");
  assert.equal(row("Augmented Chivalrous Challenge Chain Targets").value, "+2");
  assert.equal(row("Augmented Chivalrous Challenge Range").value, "+4");
  assert.equal(row("Augmented Chivalrous Challenge Chain Targets").details.length, 0);
});
test("the native hit test selects the same slices when the canvas is resized", () => {
  const source = fs.readFileSync(path.join(root, "scripts/wod-assets/wheelofdestinyplanner.min.js"), "utf8");
  const instrumented = source.replace("function Tn(e){", "return (canvas, event) => { g = canvas; return vn(Tn(event)); };function Tn(e){");
  const sliceAt = vm.runInNewContext(`${instrumented}\nrunWodPlanner()`);
  for (const [width, height] of [[522, 522], [320, 320], [640, 640], [640, 420]]) {
    const rect = { left: 360, top: -30, width, height };
    const canvas = { width: 522, height: 522, getBoundingClientRect: () => rect };
    for (const [x, y, slice] of [[240, 240, "QTL0"], [328, 185, "QTR3"], [180, 365, "QBL4"], [415, 410, "QBR8"]]) {
      assert.equal(sliceAt(canvas, { clientX: rect.left + x * width / 522, clientY: rect.top + y * height / 522 }), slice);
    }
  }
});
test("default and former preview URLs load the same released planner and matching atlas", () => {
  for (const name of ["wheel-planner.html", "wheel-planner-winter.html"]) {
    const page = fs.readFileSync(path.join(root, name), "utf8");
    assert.match(page, /include wheel-planner\.html/);
    assert.doesNotMatch(page, /Preview|wheel-version-tabs|winter_wheel/);
  }
  const shared = fs.readFileSync(path.join(root, "_includes/wheel-planner.html"), "utf8");
  assert.match(shared, /vesselsBox.*wod-vessels/);
  assert.doesNotMatch(shared, /wheel-winter|provisional|winter preview|\/wheel-planner-winter\/images/);
  assert.equal((shared.match(/id="wod-canvas"/g) ?? []).length, 1);
  assert.equal((shared.match(/id="wod-vessels"/g) ?? []).length, 1);
  const atlas = fs.readFileSync(path.join(root, "images/wod-planner/global/common/skillwheel/icons-skillwheel-suprememods.png"));
  assert.ok(atlas.readUInt32BE(16) / atlas.readUInt32BE(20) >= 114);
});
test("native code updates preserve embed, vocation and grade URL preferences", () => {
  const location = new URL("https://tibiapal.com/wheel-planner-winter?embed=damage&vocation=druid&winter=TPW26_saved&grades=%7B%7D#selection");
  let saved;
  const window = { createModule() {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "scripts/wheel-planner.js"), "utf8"), {
    window, location, URL, URLSearchParams, history: { replaceState: (_state, _title, url) => { saved = url; } },
  });
  assert.equal(window.wodPlannerInitialCode(), "TPW26_saved");
  window.wodPlannerSyncUrl("K1Y2AgDP7jAAA");
  assert.equal(saved.searchParams.get("code"), "K1Y2AgDP7jAAA");
  assert.equal(saved.searchParams.get("embed"), "damage");
  assert.equal(saved.searchParams.get("vocation"), "druid");
  assert.equal(saved.searchParams.get("grades"), "{}");
  assert.equal(saved.searchParams.has("winter"), false);
  assert.equal(saved.hash, "#selection");
});
test("damage calculator accepts longer winter codes and old preview links", () => {
  const source = fs.readFileSync(path.join(root, "damage-calculator/app.js"), "utf8");
  const pattern = vm.runInNewContext(source.match(/const WHEEL_CODE_PATTERN = ([^;]+);/)[1]);
  assert.equal(pattern.test("K1" + "a".repeat(100)), true);
  assert.equal(pattern.test(preview()), true);
  assert.equal(pattern.test("K1" + "a".repeat(200)), false);
  const start = source.indexOf("function parseWheelCode("), end = source.indexOf("function setWheelImportError(", start);
  const parse = vm.runInNewContext(source.slice(start, end) + "parseWheelCode", { URL });
  const code = preview();
  assert.equal(parse(`https://tibiapal.com/wheel-planner-winter?winter=${code}`), code);
  assert.equal(parse("https://www.tibia.com/community/?subtopic=wheelofdestinyplanner&code=K1Y2AgDP7jAAA"), "K1Y2AgDP7jAAA");
});
test("damage requests include both Augmented Focus Spells bonuses", async t => {
  const source = fs.readFileSync(path.join(root, "damage-calculator/app.js"), "utf8");
  const spells = [
    { id: 23, scope: "hells-core", name: "Hell's Core", spellType: "spell" },
    { id: 24, scope: "rage-of-the-skies", name: "Rage of the Skies", spellType: "spell" },
  ];
  const perks = spells.map((spell, index) => ({
    id: index === 0 ? 90 : 93, name: `${spell.name} base damage`, scopes: [spell.scope], bonusType: "base-damage", valueType: "percent",
  }));
  let request;
  const build = vm.runInNewContext(source.slice(0, source.indexOf("const builds = ")) + `
    Object.assign(metadata, testMetadata);
    createBuild("a");
  `, {
    document: { querySelector: () => null }, AbortController, testMetadata: { spells, perks },
    fetch: async (_url, options) => {
      request = JSON.parse(options.body);
      return { ok: true, json: async () => ({}) };
    },
  });
  build.state.stats.vocation = "sorcerer";
  build.state.rotation = [{ id: 23, targets: 13.7, ratio: 1 }];
  const p = planner(t, await engineReady, "Sorcerer");
  const augment = strings.MediumPerkInfos[27];
  const name = augment.Name.split("|")[0];
  const bonusPerks = [{ id: 90, value: 5 }, { id: 93, value: 5 }];
  const codeWithAugment = "S1Y2BgYJh2AkgwpEgwMBgZeacAmUYMIBIOWP7_ZxH9ry5p-R8VAAA";
  const codeWithoutAugment = "S1Y2BgYJjWDyQYUnwZGIyMvFOATCMGEAkHLP__s4j-V5e0_I8KAA";
  for (const [code, expected] of [[codeWithAugment, bonusPerks], [codeWithoutAugment, []]]) {
    assert.equal(p.updateByCode(code), 1);
    const active = read(p.getMediumPerksSummary()).some(({ id }) => id === 27);
    build.state.wheelPlanner.effects = active ? [{ name, value: "I", details: [augment.Aug1Info] }] : [];
    build.state.wheelPerks = build.mappedPlannerPerks("wheel");
    await build.calculate();
    assert.deepEqual(request.perks, expected);
  }
  build.state.wheelPlanner.effects = [{ name, value: "II", details: [augment.Aug1Info, augment.Aug2Info] }];
  build.state.wheelPerks = build.mappedPlannerPerks("wheel");
  await build.calculate();
  assert.deepEqual(request.perks, bonusPerks);
});
test("damage calculator lets preview migration restore its embedded grades", () => {
  const source = fs.readFileSync(path.join(root, "damage-calculator/app.js"), "utf8");
  const start = source.indexOf("function syncWheelGrades("), end = source.indexOf("function syncPlannerVocation(", start);
  const messages = [];
  const sync = vm.runInNewContext(source.slice(start, end) + "syncWheelGrades", {
    document: { querySelector: () => ({ contentWindow: { postMessage: message => messages.push(message) } }) },
    window: { location: { origin: "https://tibiapal.com" } },
  });
  const gemGrades = { "supreme:94": 1 };
  sync({ state: { wheelPlanner: { code: preview(), gemGrades: {} } } });
  assert.equal(messages.length, 0);
  sync({ state: { wheelPlanner: { code: "K1Y2AgDP7jAAA", gemGrades } } });
  assert.equal(messages[0].grades, gemGrades);
});
