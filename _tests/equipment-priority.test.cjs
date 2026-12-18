const test = require("node:test");
const assert = require("node:assert/strict");
const reference = require("../_data/equipment.json");
const priorities = require("../_data/equipment_priority.json");
const { plan, readState, priorityItems } = require("../scripts/equipment-priority.js");
const catalog = Object.fromEntries(Object.entries(reference).map(([v, items]) =>
  [v, priorityItems(items, priorities[v])]));

function list(vocation, level, skill = "Sword", owned = []) {
  return plan(catalog[vocation], priorities[vocation], level, skill, owned);
}
const names = items => items.map(item => item.name);

test("each manual adjustment uses an exact, unambiguous reference name", () => {
  assert.deepEqual(Object.keys(priorities).sort(), Object.keys(catalog).sort());
  for (const [vocation, items] of Object.entries(catalog)) {
    const known = new Set(names(items));
    assert.equal(known.size, items.length, vocation);
    const { order, skip, notes, alsoBuy } = priorities[vocation];
    for (const name of [...alsoBuy, ...Object.keys(priorities[vocation].alsoBuyUntil ?? {})]) {
      assert.ok(Object.values(order).flat().includes(name), name);
    }
    const ranked = [...Object.values(order).flat(), ...skip];
    assert.equal(new Set(ranked).size, ranked.length, "Duplicate or skipped ranking in " + vocation);
    for (const band of Object.keys(order)) assert.match(band, /^\d+$/);
    for (const name of [...ranked, ...Object.keys(notes)]) {
      assert.ok(known.has(name), vocation + " has an unknown item: " + name);
    }
  }
});

test("every level boundary respects requirements and Knight skill across all three views", () => {
  for (const [vocation, items] of Object.entries(catalog)) {
    const levels = new Set(items.flatMap(item => [item.level, item.level - 1]));
    for (const skill of vocation === "knight" ? ["Sword", "Axe", "Club"] : ["Sword"]) {
      for (const level of levels) {
        const { buy, alternatives, owned } = list(vocation, level, skill, names(items.slice(0, 3)));
        const expected = items.filter(item => item.level <= level &&
          !priorities[vocation].skip.includes(item.name) &&
          (vocation !== "knight" || !item.element || item.type.startsWith(skill)));
        assert.deepEqual(names([...buy, ...alternatives, ...owned]).sort(), names(expected).sort());
        const primary = buy.filter(item => !priorities[vocation].alsoBuy.includes(item.name)
          && !(level <= priorities[vocation].alsoBuyUntil?.[item.name]));
        assert.equal(new Set(primary.map(item => item.element || item.type)).size, primary.length);
      }
    }
  }
});

test("level is the fallback order and manual ranking never unlocks an item early", () => {
  const rules = { order: {}, skip: [] };
  const items = catalog.paladin;
  const levels = plan(items, rules, 600, "Sword", []).buy.map(item => item.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => b - a));
  assert.equal(list("paladin", 199).buy.some(item => item.name === "Bow of Destruction"), false);
  for (const level of [200, 250, 300, 350, 399]) {
    const { buy, alternatives } = list("paladin", level);
    assert.equal(buy[0].name, "Bow of Destruction");
    assert.deepEqual(names([...buy, ...alternatives].filter(item => item.type === "Bow")).sort(),
      ["Bow of Destruction", "Jungle Bow", "Rift Bow"]);
  }
  assert.equal(list("paladin", 400).buy[0].name, "Alicorn Headguard");
  assert.equal(list("paladin", 500).buy[0].name, "Alicorn Headguard");
  assert.ok(names(list("paladin", 500).buy).includes("Sanguine Greaves"));
  assert.equal(list("paladin", 600).buy[0].name, "Sanguine Bow");
});

test("first purchases reflect weapon choice and vocation", () => {
  for (const [skill, weapon] of Object.entries({ Sword: "Soulshredder", Axe: "Souleater", Club: "Soulmaimer" })) {
    assert.equal(list("knight", 400, skill).buy[0].name, weapon);
  }
  assert.equal(list("sorcerer", 250).buy[0].name, "Lion Wand");
  assert.equal(list("druid", 250).buy[0].name, "Cobra Rod");
  assert.equal(list("monk", 299).buy[0].name, "Lion Claws");
  assert.deepEqual(names(list("monk", 300).buy).slice(0, 2), ["Mutant Hide Trousers", "Demon Mengu"]);
  assert.equal(list("monk", 400).buy[0].name, "Soulkamas");
});

test("complementary amulets stay high and can be checked independently", () => {
  for (const [vocation, items] of Object.entries(catalog)) {
    const amulets = items.filter(item => item.type === "Amulet" && item.protection !== "None");
    for (const level of [270, 300, 400, 600, 1000]) {
      const { buy } = list(vocation, level);
      for (const item of amulets) {
        assert.ok(buy.includes(item), item.name);
        if (item.name.startsWith("Flamingo")) {
          const later = buy.slice(buy.indexOf(item) + 1);
          const mage = ["druid", "sorcerer"].includes(vocation);
          assert.ok(!later.some(other => mage ? other.protection.includes("Physical")
            : ["Helmet", "Armor", "Legs"].includes(other.type)));
        } else assert.ok(buy.slice(0, buy.indexOf(item)).every(other =>
          other.type.includes("Weapon") || ["Amulet", "Bow", "Wand", "Rod"].includes(other.type)
          || other.name === "Alicorn Headguard" || vocation === "monk" && ["Helmet", "Legs"].includes(other.type)));
        const remaining = list(vocation, level, "Sword", [item.name]).buy;
        assert.deepEqual(remaining, buy.filter(other => other !== item));
      }
    }
  }
});

test("paired helmets retire at 400 while Gnome Armor remains useful with Soulshell", () => {
  for (const [v, pair] of [["paladin", ["Lion Spangenhelm", "Falcon Coif"]], ["knight", ["Cobra Hood", "Falcon Coif"]]]) {
    for (const level of [300, 399, 400, 600]) {
      const { buy } = list(v, level);
      for (const name of pair) assert.equal(names(buy).includes(name), level < 400);
      if (v === "paladin") {
        assert.ok(names(buy).includes("Gnome Armor"));
        assert.equal(names(buy).includes("Soulshell"), level >= 400);
      }
    }
  }
  assert.ok(names(list("paladin", 500, "Sword", ["Soulshell"]).buy).includes("Gnome Armor"));
});

test("the shopping catalog excludes Amber, Orange Plasma and low-level Monk gear", () => {
  assert.ok(!Object.values(catalog).flat().some(item => /^(Amber )|Orange Plasma/.test(item.name)));
  assert.equal(list("monk", 99).buy.length, 0);
  assert.ok(list("monk", 100).buy.length);
  assert.ok(names(list("monk", 300).buy).includes("Stoic Iks Robe"));
  assert.ok(names(list("monk", 300).alternatives).includes("Naga Tanko"));
});

test("only Rending variants appear and Knights prioritize two-handed elemental weapons", () => {
  const weapons = require("../data/proficiency/weapon-proficiencies.json").weapons;
  for (const item of Object.values(catalog).flat().filter(item => item.name.includes("Inferniarch"))) {
    assert.match(item.name, /^Rending /);
    const profile = weapons.find(w => w.name === item.name.toLowerCase());
    assert.equal(item.sprite, "/" + profile.weapon.sprite);
  }
  for (const skill of ["Sword", "Axe", "Club"]) {
    const { buy } = list("knight", 300, skill);
    assert.equal(weapons.find(w => w.name === buy[0].name.toLowerCase()).handedness, "2H");
  }
  for (const level of [300, 399, 400, 599]) {
    const { buy, alternatives } = list("knight", level);
    assert.ok(names(buy).includes("Rending Inferniarch Slayer"));
    assert.ok(names(alternatives).includes("Gnome Sword"));
  }
});

test("Knight elemental weapons come before amulets and armor, even at 600", () => {
  for (const skill of ["Sword", "Axe", "Club"]) {
    for (const level of [200, 270, 300, 400, 600, 1000]) {
      const { buy } = list("knight", level, skill);
      const firstAmulet = buy.findIndex(item => item.type === "Amulet");
      for (const item of buy.filter(item => item.element && item.element !== "Physical")) {
        assert.ok(buy.indexOf(item) < firstAmulet, item.name);
      }
    }
  }
  const swords = names(list("knight", 600).buy);
  for (const item of ["Tagralt Blade", "Lion Longsword"]) assert.ok(swords.slice(0, 7).includes(item));
});

test("Monk level 300 priorities still give way to later upgrades", () => {
  assert.ok(names(list("monk", 400).buy).includes("Ethereal Coned Hat"));
  assert.ok(names(list("monk", 500).buy).includes("Sanguine Trousers"));
  assert.ok(names(list("monk", 800).buy).includes("Moonsilver Strike Helm"));
});

test("saved choices survive a round trip, including owned alternatives and gear outside the current filter", () => {
  const state = readState({ vocation: "knight", level: 400, skill: "Club" }, catalog);
  state.owned.knight.push("Soulmaimer", "Spiritthorn Armor", "Lion Plate");
  const restored = readState(JSON.parse(JSON.stringify(state)), catalog);
  assert.deepEqual(restored, state);
  assert.deepEqual(restored.owned.paladin, []);
  const { owned, buy, alternatives } = list("knight", 400, "Club", restored.owned.knight);
  assert.deepEqual(names(owned), restored.owned.knight);
  assert.ok(!buy.some(item => item.type === "Armor" || item.element === "Energy"));
  assert.ok(!names(alternatives).includes("Lion Plate"));
  assert.deepEqual(names(list("knight", 300, "Sword", restored.owned.knight).owned), ["Lion Plate"]);
  assert.deepEqual(names(list("knight", 400, "Sword", restored.owned.knight).owned), ["Spiritthorn Armor", "Lion Plate"]);
  assert.ok(names(list("knight", 400, "Club", ["Lion Plate"]).buy).includes("Spiritthorn Armor"));
  assert.deepEqual(list("knight", 400, "Club", names(catalog.knight)).buy, []);
});

test("malformed saved choices fall back to usable defaults", () => {
  const bad = { vocation: "wizard", skill: "Bow", level: -1, owned: { monk: null, knight: {} } };
  assert.deepEqual(readState(bad, catalog), readState(null, catalog));
});
