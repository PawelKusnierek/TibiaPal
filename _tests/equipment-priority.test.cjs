const test = require("node:test");
const assert = require("node:assert/strict");
const reference = require("../_data/equipment.json");
const priorities = require("../_data/equipment_priority.json");
const { plan, readState, priorityItems, splitElementText } = require("../scripts/equipment-priority.js");
const catalog = Object.fromEntries(Object.entries(reference).map(([v, items]) =>
  [v, priorityItems(items, priorities[v])]));

function list(vocation, level, skill = "Sword", owned = []) {
  return plan(catalog[vocation], priorities[vocation], level, skill, owned);
}
const names = items => items.map(item => item.name);
const slot = item => item.slot ?? (item.element ? item.type + ":" + item.element : item.type);

test("element text is split without changing descriptions or matching item-name fragments", () => {
  assert.deepEqual(splitElementText("Fire, Earth, Energy, Ice protection"),
    ["Fire", ", ", "Earth", ", ", "Energy", ", ", "Ice", " protection"]);
  assert.deepEqual(splitElementText("Attack 30 + 20 Death · Death damage"),
    ["Attack 30 + 20 ", "Death", " · ", "Death", " damage"]);
  assert.deepEqual(splitElementText("Firemind Raiment · None"), ["Firemind Raiment · None"]);
  for (const element of ["Physical", "Fire", "Ice", "Earth", "Energy", "Death", "Holy"]) {
    assert.deepEqual(splitElementText(element + " damage"), [element, " damage"]);
  }
});

test("each manual adjustment uses an exact, unambiguous reference name", () => {
  assert.deepEqual(Object.keys(priorities).sort(), Object.keys(catalog).sort());
  for (const [vocation, items] of Object.entries(catalog)) {
    const known = new Set(names(items));
    assert.equal(known.size, items.length, vocation);
    const { order, skip, alsoBuy } = priorities[vocation];
    for (const name of [...alsoBuy, ...Object.keys(priorities[vocation].alsoBuyUntil ?? {}),
      ...Object.keys(priorities[vocation].rankUntil ?? {}), ...Object.keys(priorities[vocation].rankFrom ?? {}),
      ...Object.keys(priorities[vocation].skipFrom ?? {})]) {
      assert.ok(Object.values(order).flat().includes(name), name);
    }
    const ranked = [...Object.values(order).flat(), ...skip];
    assert.equal(new Set(ranked).size, ranked.length, "Duplicate or skipped ranking in " + vocation);
    for (const band of Object.keys(order)) assert.match(band, /^\d+$/);
    for (const name of ranked) {
      assert.ok(known.has(name), vocation + " has an unknown item: " + name);
    }
    for (const [skill, weapons] of Object.entries(priorities[vocation].earlyWeapons ?? {})) {
      assert.equal(new Set(weapons).size, weapons.length);
      for (const name of weapons) {
        const item = items.find(item => item.name === name);
        assert.ok(item, name);
        assert.equal(item.type, skill + " Weapon");
        assert.ok(Number.isInteger(item.attack) && item.attack > 0, name);
      }
    }
    for (const name of priorities[vocation].alternativesOnly ?? []) assert.ok(known.has(name), name);
  }
});

test("each eligible item is a top pick or reachable from one, regardless of ownership", () => {
  for (const [vocation, items] of Object.entries(catalog)) {
    const levels = new Set(items.flatMap(item => [item.level - 1, item.level, item.level + 1]));
    for (const skill of vocation === "knight" ? ["Sword", "Axe", "Club"] : ["Sword"]) {
      for (const level of levels) {
        const { buy, alternatives, alternativesFor } = list(vocation, level, skill);
        const available = items.filter(item => item.level <= level &&
          !priorities[vocation].skip.includes(item.name) &&
          level < (priorities[vocation].skipFrom?.[item.name] ?? Infinity) &&
          (!item.skill || item.skill === skill) &&
          (vocation !== "knight" || !item.element || item.type.startsWith(skill)));
        const expected = available.filter(item => available.some(other =>
          slot(other) === slot(item) &&
          !priorities[vocation].alternativesOnly.includes(other.name)));
        const allOwned = list(vocation, level, skill, names(items));
        assert.deepEqual(allOwned.buy, []);
        assert.deepEqual(names(allOwned.owned).sort(), names(expected).sort());
        assert.deepEqual(names([...buy, ...alternatives]).sort(), names(expected).sort());
        assert.deepEqual(new Set(buy.flatMap(alternativesFor)), new Set(alternatives));
        for (const pick of buy) {
          const choices = alternatives.filter(i => slot(i) === slot(pick));
          assert.deepEqual(alternativesFor(pick), choices);
          assert.deepEqual(allOwned.alternativesFor(pick), choices);
          if (priorities[vocation].preferPhysical && !priorities[vocation].preferPhysicalExcept?.includes(slot(pick)) &&
            choices.some(i => i.protection.includes("Physical"))) {
            assert.ok(pick.protection.includes("Physical"), pick.name);
          }
        }
        const elements = items => items.filter(i => i.element).map(i => i.element);
        assert.deepEqual(elements(buy).sort(), [...new Set(elements(expected))].sort(),
          `${vocation} ${level} ${skill} needs one weapon per damage type`);
        const primary = buy.filter(item => !priorities[vocation].alsoBuy.includes(item.name)
          && !(level <= priorities[vocation].alsoBuyUntil?.[item.name]));
        assert.equal(new Set(primary.map(item => item.element || item.type)).size, primary.length);
      }
    }
  }
});

test("mage leg recommendations retain eligible alternatives", () => {
  const { buy, alternativesFor } = list("sorcerer", 400, "Sword", ["Dwarven Legs"]);
  const legs = buy.find(item => item.type === "Legs");
  assert.equal(legs.name, "Stoic Iks Faulds");
  assert.deepEqual(names(alternativesFor(legs)).sort(),
    ["Dawnfire Pantaloons", "Dwarven Legs", "Gill Legs", "Gnome Legs", "Soulful Legs", "Soulshanks"]);
  assert.ok(names(list("druid", 300).buy).includes("Demonfang Mask"));
  const endgame = list("druid", 1000);
  const pick = endgame.buy.find(item => item.type === "Legs");
  assert.equal(pick.name, "Mutant Bone Kilt");
  assert.ok(endgame.alternativesFor(pick).some(item => item.name.startsWith("Corrupted Moonsilver")));
});

test("Druid Inferniarch Rod is Cobra Rod's first alternative from level 300", () => {
  const before = list("druid", 299);
  assert.ok(!names([...before.buy, ...before.alternatives]).includes("Rending Inferniarch Rod"));
  for (const level of [300, 350, 399]) {
    const { buy, alternativesFor } = list("druid", level);
    const cobra = buy.find(item => item.type === "Rod");
    assert.equal(cobra.name, "Cobra Rod");
    assert.equal(alternativesFor(cobra)[0].name, "Rending Inferniarch Rod");
  }
  assert.equal(list("druid", 400).buy.find(item => item.type === "Rod").name, "Soulhexer");
});

test("Dream Blossom Staff leaves mage alternatives at level 300", () => {
  for (const vocation of ["druid", "sorcerer"]) {
    const before = list(vocation, 299);
    assert.ok(names(before.alternatives).includes("Dream Blossom Staff"));
    for (const level of [300, 400, 600, 1000]) {
      const { buy, alternatives, owned } = list(vocation, level, "Sword", ["Dream Blossom Staff"]);
      assert.ok(!names([...buy, ...alternatives, ...owned]).includes("Dream Blossom Staff"), `${vocation} ${level}`);
    }
  }
});

test("mage weapons and off-hands progress from the starter pair through endgame", () => {
  for (const [vocation, cobra, soul, sanguine, moonsilver, destruction] of [
    ["druid", "Cobra Rod", "Soulhexer", "Sanguine Rod", "Moonsilver Sceptre", "Rod of Destruction"],
    ["sorcerer", "Lion Wand", "Soultainter", "Sanguine Coil", "Moonsilver Channeler", "Wand of Destruction"]
  ]) {
    const weaponSlot = vocation === "druid" ? "Rod" : "Wand";
    for (const [level, expected] of [
      [1, "Spike Sword"], [79, "Spike Sword"], [80, "Dream Blossom Staff"],
      [150, "Dream Blossom Staff"], [200, "Dream Blossom Staff"], [219, "Dream Blossom Staff"],
      [220, cobra], [270, cobra], [399, cobra], [400, soul], [599, soul],
      [600, sanguine], [999, sanguine], [1000, moonsilver], [1100, moonsilver]
    ]) {
      const { buy, alternativesFor } = list(vocation, level);
      const weapon = buy.find(item => slot(item) === weaponSlot);
      assert.equal(weapon?.name, expected, `${vocation} ${level}`);
      assert.equal(buy.filter(item => slot(item) === weaponSlot).length, 1);
      if (level >= 200) assert.ok(names(alternativesFor(weapon)).includes(destruction));
      if (level < 150) {
        const offhand = buy.find(item => slot(item) === "Spellbook");
        assert.equal(offhand?.name, level < 80 ? "Demon Shield" : "Wooden Spellbook");
        if (level >= 80) assert.ok(names(alternativesFor(offhand)).includes("Demon Shield"));
      }
    }
    const owned = list(vocation, 80, "Sword", ["Dream Blossom Staff", "Wooden Spellbook"]);
    assert.deepEqual(names(owned.owned).sort(), ["Dream Blossom Staff", "Wooden Spellbook"]);
    assert.ok(!names(owned.buy).includes("Spike Sword"));
  }
});

test("mage Dreamwalkers beat Nightmare Boots and level 400 rings precede Flamingo", () => {
  for (const [vocation, ring, flamingo] of [
    ["druid", "Arboreal Ring", "Flamingo Amulet of Nature"],
    ["sorcerer", "Arcanomancer Sigil", "Flamingo Amulet of Destruction"]
  ]) {
    assert.equal(list(vocation, 179).buy.find(item => item.type === "Boots").name, "Nightmare Boots");
    for (const level of [180, 199, 220]) {
      const { buy, alternativesFor } = list(vocation, level);
      const boots = buy.find(item => item.type === "Boots");
      assert.equal(boots.name, "Pair of Dreamwalkers");
      assert.ok(names(alternativesFor(boots)).includes("Nightmare Boots"));
    }
    for (const level of [400, 450, 600, 1000]) {
      const buy = names(list(vocation, level).buy);
      assert.ok(buy.includes(ring) && buy.includes(flamingo));
      assert.ok(buy.indexOf(ring) < buy.indexOf(flamingo), `${vocation} ${level}`);
      assert.deepEqual(names(list(vocation, level, "Sword", [ring]).buy), buy.filter(name => name !== ring));
    }
  }
});

test("Sorcerers buy Soultainter directly after Stoic Iks Faulds at levels 400–599", () => {
  for (const level of [400, 499, 500, 599]) {
    const rank = level < 500 ? 6 : 7;
    assert.deepEqual(names(list("sorcerer", level).buy).slice(rank - 2, rank), ["Stoic Iks Faulds", "Soultainter"]);
  }
  assert.equal(list("sorcerer", 600).buy[0].name, "Sanguine Coil");
});

test("Sorcerer helmets and armor retain the requested purchase priorities", () => {
  for (const level of [300, 350, 399, 400, 499, 500, 700]) {
    const { buy, alternativesFor } = list("sorcerer", level);
    const helmet = buy.find(item => item.type === "Helmet");
    assert.equal(helmet.name, "Dreadfire Headpiece", `level ${level}`);
    if (level >= 400) assert.ok(names(alternativesFor(helmet)).includes("Arcanomancer Regalia"));
    if (level >= 500) {
      const purchases = names(buy);
      assert.ok(purchases.indexOf("Soulmantle") < purchases.indexOf("Sanguine Boots"), `level ${level}`);
    }
  }
});

test("Sorcerer legs follow Moonsilver, Faulds, Soulshanks, Pantaloons", () => {
  for (const [level, expected] of [
    [249, "Dwarven Legs"], [250, "Stoic Iks Faulds"], [300, "Stoic Iks Faulds"],
    [400, "Stoic Iks Faulds"], [699, "Stoic Iks Faulds"],
    [700, "Corrupted Moonsilver Flamestrider"], [1000, "Corrupted Moonsilver Flamestrider"]
  ]) {
    const { buy, alternativesFor } = list("sorcerer", level);
    const legs = buy.find(item => item.type === "Legs");
    assert.equal(legs.name, expected, `level ${level}`);
    const order = [legs.name, ...names(alternativesFor(legs))].filter(name => [
      "Corrupted Moonsilver Flamestrider", "Stoic Iks Faulds", "Soulshanks", "Dawnfire Pantaloons"
    ].includes(name));
    const wanted = level >= 700 ? ["Corrupted Moonsilver Flamestrider", "Stoic Iks Faulds", "Soulshanks", "Dawnfire Pantaloons"]
      : level >= 400 ? ["Stoic Iks Faulds", "Soulshanks", "Dawnfire Pantaloons"]
      : level >= 300 ? ["Stoic Iks Faulds", "Dawnfire Pantaloons"]
      : level >= 250 ? ["Stoic Iks Faulds"] : [];
    assert.deepEqual(order, wanted, `level ${level}`);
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
    assert.equal(buy.find(item => item.type === "Bow").name, "Bow of Destruction");
    assert.deepEqual(names([...buy, ...alternatives].filter(item => item.type === "Bow")).sort(),
      ["Bow of Destruction", "Jungle Bow", "Rift Bow"]);
  }
  assert.equal(list("paladin", 400).buy[0].name, "Sleep Shawl");
  assert.equal(list("paladin", 500).buy[0].name, "Sleep Shawl");
  assert.ok(names(list("paladin", 500).buy).includes("Sanguine Greaves"));
  assert.equal(list("paladin", 600).buy.find(item => item.type === "Bow").name, "Sanguine Bow");
});

test("first purchases reflect weapon choice and vocation", () => {
  for (const [skill, weapon] of Object.entries({ Sword: "Soulshredder", Axe: "Souleater", Club: "Soulmaimer" })) {
    assert.equal(list("knight", 400, skill).buy[0].name, weapon);
  }
  assert.equal(list("sorcerer", 250).buy[0].name, "Lion Wand");
  assert.equal(list("druid", 250).buy[0].name, "Cobra Rod");
  assert.equal(list("monk", 299).buy[0].name, "Lion Claws");
  assert.deepEqual(names(list("monk", 300).buy).slice(0, 5),
    ["Lion Claws", "Cobra Bo", "Nunchaku of Destruction", "Merudri Brooch", "Demon Mengu"]);
  for (const level of [400, 449, 450, 499, 500, 599]) {
    const first = ["Cobra Bo", "Merudri Brooch", "Soulkamas"];
    if (level >= 450) first.unshift("Crypt Strike");
    if (level >= 500) first.unshift("Sanguine Trousers");
    assert.deepEqual(names(list("monk", level).buy).slice(0, first.length), first);
  }
});

test("Druids buy Midnight Tunic third before the tome and galoshes", () => {
  for (const level of [400, 499, 500, 599]) {
    const buy = names(list("druid", level).buy);
    assert.equal(buy[2], "Midnight Tunic");
    assert.ok(buy.indexOf("Arboreal Tome") > 2);
    if (level >= 500) assert.ok(buy.indexOf("Sanguine Galoshes") > 2);
  }
});

test("plasma accessories and skill rings stay in their matching popups", () => {
  for (const [vocation, color, ring, firstAmulet] of [
    ["knight", "Red", "Spiritthorn Ring", 200],
    ["paladin", "Blue", "Alicorn Ring", 180],
    ["monk", "Orange", "Ethereal Ring", 220],
    ["druid", "Green", "Arboreal Ring", 220],
    ["sorcerer", "Green", "Arcanomancer Sigil", 220]
  ]) {
    const collar = "Collar of " + color + " Plasma";
    for (const skill of vocation === "knight" ? ["Sword", "Axe", "Club"] : ["Sword"]) {
      const rings = ["Ring of " + color + " Plasma"];
      if (vocation === "knight") rings.push(skill + " Ring");
      if (vocation === "monk") rings.push("Power Ring");
      for (const level of [150, firstAmulet - 1, firstAmulet, 270, 399, 400, 1000]) {
        const { buy, alternativesFor } = list(vocation, level, skill);
        const amulets = buy.filter(i => i.type === "Amulet");
        assert.equal(amulets.length > 0, level >= firstAmulet);
        for (const item of amulets) assert.deepEqual(names(alternativesFor(item)), [collar], item.name);
        const picks = buy.filter(i => i.type === "Ring");
        assert.deepEqual(names(picks), level >= 400 ? [ring] : []);
        if (picks.length) assert.deepEqual(names(alternativesFor(picks[0])).sort(), [...rings].sort());
        const checked = list(vocation, level, skill, [collar, ...rings]);
        assert.deepEqual(checked.buy, buy);
        assert.equal(checked.owned.length, Number(level >= firstAmulet) + (level >= 400 ? rings.length : 0));
      }
    }
  }
});

test("complementary amulets can be checked independently", () => {
  for (const [vocation, items] of Object.entries(catalog)) {
    const amulets = items.filter(item => item.type === "Amulet" && !priorities[vocation].alternativesOnly.includes(item.name));
    for (const level of [270, 300, 400, 600, 1000]) {
      const { buy } = list(vocation, level);
      for (const item of amulets) {
        assert.ok(buy.includes(item), item.name);
        if (vocation === "knight" && item.name === "Turtle Amulet") {
          if (level < 400) assert.equal(buy.at(-1), item);
          else assert.equal(buy.at(-1).name, "Soulbastion");
        } else if (item.name.startsWith("Flamingo")) {
          const later = buy.slice(buy.indexOf(item) + 1);
          const mage = ["druid", "sorcerer"].includes(vocation);
          assert.ok(!later.some(other => mage ? other.protection.includes("Physical")
            : ["Helmet", "Armor", "Legs"].includes(other.type)));
        } else assert.ok(buy.slice(0, buy.indexOf(item)).every(other =>
          other.type.includes("Weapon") || ["Amulet", "Bow", "Wand", "Rod"].includes(other.type)
          || ["Alicorn Headguard", "Moonsilver Trail Hood"].includes(other.name)
          || vocation === "paladin" && ["Zaoan Helmet", "Prismatic Legs"].includes(other.name)
          || vocation === "monk" && ["Armor", "Ring", "Boots", "Legs", "Helmet"].includes(other.type)));
        const remaining = list(vocation, level, "Sword", [item.name]).buy;
        assert.deepEqual(remaining, buy.filter(other => other !== item));
      }
    }
  }
});

test("budget mage armor and early legs remain the defaults until their upgrades", () => {
  for (const vocation of ["druid", "sorcerer"]) {
    for (const level of [1, 150, 200, 250, 299]) {
      const { buy, alternatives } = list(vocation, level);
      const defaults = ["Dwarven Armor"];
      if (vocation === "druid" || level < 250) defaults.push("Dwarven Legs");
      for (const name of defaults) {
        assert.ok(names(buy).includes(name), `${vocation} ${level}: ${name}`);
        assert.ok(!names(alternatives).includes(name));
      }
    }
  }
  assert.ok(names(list("druid", 300).buy).includes("Midnight Tunic"));
  assert.ok(names(list("druid", 300).buy).includes("Mutant Bone Kilt"));
  assert.ok(names(list("sorcerer", 300).buy).includes("Dwarven Armor"));
  assert.ok(names(list("sorcerer", 300).buy).includes("Stoic Iks Faulds"));
  assert.ok(names(list("sorcerer", 400).buy).includes("Soulmantle"));
});

test("Paladin budget gear comes first until later upgrades take over", () => {
  for (const level of [150, 180, 200, 224]) {
    const { buy, alternatives } = list("paladin", level);
    assert.deepEqual(names(buy).slice(0, 2), ["Zaoan Helmet", "Prismatic Legs"]);
    if (level >= 180) assert.ok(names(alternatives).includes("Dark Whispers"));
    const owned = list("paladin", level, "Sword", ["Zaoan Helmet", "Prismatic Legs"]);
    assert.deepEqual(names(owned.buy), names(buy).slice(2));
  }
  for (const level of [225, 229]) {
    const { buy, alternatives } = list("paladin", level);
    assert.ok(names(buy).includes("Fabulous Legs"));
    assert.ok(names(alternatives).includes("Prismatic Legs"));
  }
  for (const level of [230, 299]) {
    const { buy, alternatives } = list("paladin", level);
    assert.ok(names(buy).includes("Fabulous Legs"));
    assert.ok(names(buy).includes("Lion Spangenhelm"));
    assert.ok(names(alternatives).includes("Zaoan Helmet"));
    assert.ok(names(alternatives).includes("Dark Whispers"));
  }
  assert.ok(names(list("paladin", 300).buy).includes("Falcon Greaves"));
  assert.ok(names(list("paladin", 300).alternatives).includes("Prismatic Legs"));
  assert.equal(list("paladin", 400).buy[0].name, "Sleep Shawl");
});

test("Paladin can buy both endgame helmets independently from level 800", () => {
  const helmets = ["Alicorn Headguard", "Moonsilver Trail Hood"];
  assert.ok(!names(list("paladin", 399).buy).includes(helmets[0]));
  assert.ok(names(list("paladin", 799).buy).includes(helmets[0]));
  const beforeUnlock = list("paladin", 799);
  assert.ok(!names([...beforeUnlock.buy, ...beforeUnlock.alternatives]).includes(helmets[1]));
  for (const level of [800, 1000]) {
    const picks = list("paladin", level);
    const buy = names(picks.buy);
    assert.ok(buy.includes(helmets[0]) && buy.includes(helmets[1]));
    assert.equal(buy.indexOf(helmets[1]), buy.indexOf(helmets[0]) + 1);
    for (const helmet of helmets) {
      const options = names(picks.alternativesFor(picks.buy.find(item => item.name === helmet)));
      assert.deepEqual(options.slice(0, 2), ["Falcon Coif", "Lion Spangenhelm"]);
      assert.ok(!options.some(name => helmets.includes(name)));
      assert.deepEqual(names(list("paladin", level, "Sword", [helmet]).buy), buy.filter(name => name !== helmet));
    }
    assert.deepEqual(names(list("paladin", level, "Sword", helmets).buy), buy.filter(name => !helmets.includes(name)));
  }
});

test("Paladin boots and level 400 purchases follow the requested order", () => {
  for (const level of [70, 120, 150, 219]) {
    assert.equal(list("paladin", level).buy.find(item => item.type === "Boots").name, "Guardian Boots");
  }
  for (const level of [200, 219]) {
    const buy = names(list("paladin", level).buy);
    assert.ok(buy.indexOf("Guardian Boots") < buy.indexOf("Bow of Destruction"));
  }
  for (const level of [220, 270, 349]) {
    const { buy, alternatives } = list("paladin", level);
    assert.equal(buy.find(item => item.type === "Boots").name, "Winged Boots");
    assert.ok(names(alternatives).includes("Guardian Boots"));
  }
  assert.equal(list("paladin", 350).buy.find(item => item.type === "Boots").name, "Stag Shinguards");
  for (const level of [400, 500, 600]) {
    const buy = names(list("paladin", level).buy);
    assert.deepEqual(buy.slice(0, 2), ["Sleep Shawl", "Pendulet"]);
    assert.ok(buy.indexOf("Soulstalkers") < buy.indexOf("Soulshell"));
    assert.ok(buy.includes("Flamingo Amulet of Precision"));
  }
});

test("Paladin defensive upgrades retain their purchase order at each unlock", () => {
  for (const level of [400, 499, 500, 699, 700, 800, 1000]) {
    const buy = names(list("paladin", level).buy);
    const before = (first, second) => {
      assert.ok(buy.includes(first) && buy.includes(second), `${level}: ${first}, ${second}`);
      assert.ok(buy.indexOf(first) < buy.indexOf(second), `${level}: ${first} before ${second}`);
    };
    before("Gnome Armor", "Soulshell");
    before("Alicorn Ring", "Flamingo Amulet of Precision");
    if (level < 500) {
      before("Falcon Greaves", "Soulstalkers");
      before("Soulstalkers", "Soulbleeder");
    }
    if (level < 700) before("Soulstalkers", "Soulshell");
    if (level >= 500) before("Soulshell", "Sanguine Greaves");
    if (level >= 700) before("Soulshell", "Corrupted Moonsilver Scorchsteps");
  }
  assert.ok(names(list("paladin", 400, "Sword", ["Gnome Armor"]).buy).includes("Soulshell"));
});

test("Paladins exclude Stellar Moonsilver weapons from purchases and alternatives", () => {
  const excluded = ["Stellar Moonsilver Bow", "Stellar Moonsilver Crossbow"];
  for (const level of [999, 1000, 1100]) {
    const { buy, alternatives, owned } = list("paladin", level, "Sword", excluded);
    const visible = names([...buy, ...alternatives, ...owned]);
    for (const name of excluded) assert.ok(!visible.includes(name), name);
    if (level >= 1000) {
      assert.ok(visible.includes("Moonsilver Bow"));
      assert.ok(visible.includes("Moonsilver Crossbow"));
    }
  }
});

test("Paladin leg alternatives put Falcon Greaves first when Sanguine Greaves unlock", () => {
  for (const level of [500, 600, 1000]) {
    const { buy, alternativesFor } = list("paladin", level);
    const legs = buy.find(item => item.type === "Legs");
    assert.equal(legs.name, "Sanguine Greaves");
    assert.deepEqual(names(alternativesFor(legs)).slice(0, 2), ["Falcon Greaves", "Fabulous Legs"]);
  }
});

test("Paladin cheap boots and helmet precede Falcon Greaves from level 300", () => {
  for (const level of [300, 301, 349]) {
    const buy = names(list("paladin", level).buy);
    for (const name of ["Winged Boots", "Lion Spangenhelm", "Falcon Greaves"]) assert.ok(buy.includes(name));
    assert.ok(buy.indexOf("Winged Boots") < buy.indexOf("Falcon Greaves"));
    assert.ok(buy.indexOf("Lion Spangenhelm") < buy.indexOf("Falcon Greaves"));
  }
  const at400 = names(list("paladin", 400).buy);
  assert.ok(at400.indexOf("Falcon Greaves") < at400.indexOf("Soulshell"));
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

test("the shopping catalog excludes Amber and unselected low-level Monk gear", () => {
  assert.ok(!Object.values(catalog).flat().some(item => item.name.startsWith("Amber ")));
  assert.deepEqual(names(list("monk", 1).buy), ["Dwarven Armor", "Dwarven Legs"]);
  assert.ok(!names(catalog.monk).includes("Pair of Monk Fists"));
  assert.ok(!names([...list("monk", 100).buy, ...list("monk", 100).alternatives]).includes("Merudri Scale Mail"));
  assert.ok(list("monk", 100).buy.length);
  assert.ok(names(list("monk", 300).buy).includes("Stoic Iks Robe"));
  assert.ok(names(list("monk", 300).alternatives).includes("Naga Tanko"));
});

test("Monk defaults unlock at their requirements and give way to upgrades", () => {
  for (const [name, level, last] of [
    ["Dwarven Armor", 0, 249], ["Dwarven Legs", 0, 229],
    ["Pair of Iron Fists", 80, 199], ["Drachaku", 90, 149],
    ["Rat Claws", 150, 249], ["Dark Vision Bandana", 180, 229], ["Norcferatu Bonehood", 230, 299],
    ["Norcferatu Fleshguards", 230, 299], ["Demon Mengu", 300, 399], ["Mutant Hide Trousers", 300, 499]
  ]) {
    if (level > 0) {
      const before = list("monk", level - 1);
      assert.ok(!names([...before.buy, ...before.alternatives]).includes(name));
    }
    for (const current of [Math.max(1, level), last]) {
      assert.ok(names(list("monk", current).buy).includes(name), `${name} at ${current}`);
    }
    const upgraded = list("monk", last + 1);
    assert.ok(!names(upgraded.buy).includes(name));
    assert.ok(names(upgraded.alternatives).includes(name));
  }
});

test("Monk early armor and helmet alternatives respect their cutoffs", () => {
  for (const level of [1, 150, 230, 249]) {
    const { buy, alternatives } = list("monk", level);
    assert.ok(names(buy).includes("Dwarven Armor"));
    assert.ok(names(alternatives).includes("Demon Armor"));
    assert.equal(alternatives.find(item => item.type === "Armor").name, "Demon Armor");
  }
  assert.ok(names(list("monk", 179).buy).includes("Coned Hat of Enlightenment"));
  for (const level of [180, 229, 230, 299, 300, 399, 400, 450]) {
    const { buy, alternatives, owned } = list("monk", level, "Sword", ["Coned Hat of Enlightenment"]);
    assert.ok(!names([...buy, ...alternatives, ...owned]).includes("Coned Hat of Enlightenment"));
  }
});

test("Monk purchases follow the requested order", () => {
  const buyAt = level => names(list("monk", level).buy);
  const before = (buy, first, second) => {
    assert.ok(buy.includes(first) && buy.includes(second), `${first} and ${second}`);
    assert.ok(buy.indexOf(first) < buy.indexOf(second), `${first} before ${second}`);
  };
  for (const level of [110, 150, 180, 200, 300]) {
    const { buy, alternatives, owned } = list("monk", level, "Sword", ["Jade Conical Hat"]);
    assert.ok(!names([...buy, ...alternatives, ...owned]).includes("Jade Conical Hat"));
  }
  for (const level of [150, 180, 200, 249]) {
    const { buy: items, alternatives } = list("monk", level);
    const buy = names(items);
    assert.equal(buy[0], "Rat Claws");
    before(buy, "Dwarven Armor", "Gnomish Footwraps");
    assert.ok(names(alternatives).includes("Gnomish Cuirass"));
    before(buy, "Gnomish Footwraps", level < 230 ? "Dwarven Legs" : "Norcferatu Fleshguards");
  }
  for (const level of [250, 270, 300, 399]) {
    const { buy: items, alternatives } = list("monk", level);
    const buy = names(items);
    assert.equal(buy[0], level < 270 ? "Eldritch Moon Spade" : "Lion Claws");
    if (level < 270) before(buy, "Eldritch Moon Spade", "Cobra Bo");
    else {
      assert.ok(!buy.includes("Eldritch Moon Spade"));
      assert.ok(names(alternatives).includes("Eldritch Moon Spade"));
      before(buy, "Lion Claws", "Cobra Bo");
    }
    if (level >= 300) {
      assert.deepEqual(buy.slice(1, 7), ["Cobra Bo", "Nunchaku of Destruction", "Merudri Brooch", "Demon Mengu",
        level < 350 ? "Stoic Iks Robe" : "Stag Robe", "Mutant Hide Trousers"]);
      assert.ok(names(alternatives).includes("Norcferatu Fleshguards"));
      assert.ok(names(alternatives).includes("Norcferatu Bonehood"));
    }
  }
  assert.equal(buyAt(269)[0], "Eldritch Moon Spade");
  for (const level of [350, 399, 400, 450, 500, 600]) {
    const { buy: items, alternatives } = list("monk", level);
    const buy = names(items);
    before(buy, "Stag Robe", "Stag Footwraps");
    assert.ok(!buy.includes("Soulgarb") && !buy.includes("Soulsoles"));
    if (level >= 400) {
      assert.ok(names(alternatives).includes("Soulgarb"));
      assert.ok(names(alternatives).includes("Soulsoles"));
      before(buy, "Ethereal Ring", "Stag Footwraps");
      before(buy, "Ethereal Coned Hat", "Stag Footwraps");
      before(buy, "Ethereal Coned Hat", "Stag Robe");
      before(buy, "Ethereal Coned Hat", "Enchanted Swan Amulet of Balance");
    }
  }
  for (const level of [450, 500, 600]) {
    const buy = buyAt(level);
    assert.equal(buy[0], level >= 600 ? "Sanguine Claws" : level >= 500 ? "Sanguine Trousers" : "Crypt Strike");
    before(buy, "Ethereal Coned Hat", "Stag Robe");
    if (level >= 500) before(buy, "Sanguine Trousers", "Stag Robe");
    if (level === 600) {
      assert.equal(buy[1], "Sanguine Trousers");
      assert.ok(buy.includes("Soulkamas"));
    }
  }
  for (const level of [150, 180, 249, 270, 300, 400, 450, 500, 600, 1000]) {
    const buy = list("monk", level).buy;
    for (const item of buy) {
      assert.deepEqual(list("monk", level, "Sword", [item.name]).buy, buy.filter(other => other !== item));
    }
  }
});

test("Monk brooch follows weapons and Sanguine priorities at each unlock", () => {
  for (const level of [220, 229, 230, 249, 250, 269, 270, 299, 300, 399, 400, 449, 450, 499, 500, 599, 600, 1000]) {
    const buy = list("monk", level).buy;
    const brooch = buy.findIndex(item => item.name === "Merudri Brooch");
    assert.ok(brooch >= 0, `Brooch at ${level}`);
    assert.ok(buy.slice(0, brooch).every(item => item.type === "Weapon" || item.name === "Sanguine Trousers"),
      `Only weapons and Sanguine Trousers precede the brooch at ${level}`);
    if (level >= 500) assert.equal(buy[level >= 600 ? 1 : 0].name, "Sanguine Trousers");
    if (level >= 600) assert.equal(buy[0].name, "Sanguine Claws");
  }
});

test("Knight swords and clubs restore Rending variants while axes remain excluded", () => {
  const weapons = require("../data/proficiency/weapon-proficiencies.json").weapons;
  for (const [vocation, items] of Object.entries(catalog)) {
    for (const item of items.filter(item => item.name.includes("Inferniarch"))) {
      if (priorities[vocation].skip.includes(item.name)) continue;
      assert.match(item.name, /^Rending /);
      const profile = weapons.find(w => w.name === item.name.toLowerCase());
      assert.equal(item.sprite, "/" + profile.weapon.sprite);
    }
  }
  for (const skill of ["Sword", "Axe", "Club"]) {
    const { buy } = list("knight", 300, skill);
    assert.equal(weapons.find(w => w.name === buy[0].name.toLowerCase()).handedness, "2H");
  }
  for (const [skill, variants] of [
    ["Sword", ["Rending Inferniarch Blade", "Rending Inferniarch Slayer"]],
    ["Club", ["Rending Inferniarch Flail", "Rending Inferniarch Warhammer"]],
    ["Axe", []]
  ]) {
    for (const level of [299, 300, 399, 400, 599, 600, 1000]) {
      const { buy, alternatives, owned } = list("knight", level, skill);
      const visible = names([...buy, ...alternatives, ...owned]).filter(name => name.includes("Inferniarch"));
      assert.deepEqual(visible.sort(), (level >= 300 ? [...variants] : []).sort());
      if (level >= 300 && variants.length) {
        assert.deepEqual(names(list("knight", level, skill, variants).owned).sort(), [...variants].sort());
      }
    }
  }
  for (const level of [300, 399, 400, 599]) {
    const { buy, alternatives } = list("knight", level);
    assert.ok(names(buy).includes("Rending Inferniarch Slayer"));
    assert.ok(names(alternatives).includes("Gnome Sword"));
  }
  const clubs = names(list("knight", 300, "Club").buy);
  assert.ok(clubs.includes("Rending Inferniarch Warhammer"));
  assert.ok(clubs.includes("Rending Inferniarch Flail"));
  assert.ok(names(list("knight", 300, "Sword").alternatives).includes("Rending Inferniarch Blade"));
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
  assert.ok(swords.includes("Tagralt Blade"));
  assert.ok(names(list("knight", 600).alternatives).includes("Lion Longsword"));
});

test("Knight equipment follows the requested level priorities", () => {
  for (const skill of ["Sword", "Club", "Axe"]) {
    for (const level of [1, 199, 200, 229]) {
      assert.ok(names(list("knight", level, skill).buy).includes("Zaoan Helmet"));
    }
    for (const level of [200, 229, 230, 269]) {
      const buy = names(list("knight", level, skill).buy);
      assert.deepEqual(buy.slice(-2), ["Ornate Chestplate", "Turtle Amulet"]);
    }
    const at230 = list("knight", 230, skill);
    const terra = at230.buy.findIndex(item => item.name === "Terra Helmet");
    assert.ok(terra > 0);
    assert.ok(at230.buy.slice(0, terra).every(item => item.type.endsWith(" Weapon")));
    assert.ok(names(at230.alternatives).includes("Zaoan Helmet"));
    for (const level of [300, 399, 400, 600]) {
      const { buy } = list("knight", level, skill);
      const elemental = buy.filter(item => item.element && item.element !== "Physical");
      const firstRending = elemental.findIndex(item => item.name.startsWith("Rending "));
      if (firstRending >= 0) assert.ok(elemental.slice(firstRending).every(item => item.name.startsWith("Rending ")));
      if (level < 400) {
        assert.ok(names(buy).indexOf("Lion Plate") < names(buy).indexOf("Falcon Coif"));
        assert.ok(names(buy).indexOf("Falcon Greaves") < names(buy).indexOf("Falcon Coif"));
      }
      if (level === 400) {
        const order = ["Spiritthorn Armor", "Spiritthorn Helmet", "Pair of Soulwalkers", "Spiritthorn Ring", "Soulbastion"];
        const positions = order.map(name => names(buy).indexOf(name));
        assert.ok(positions.every(index => index >= 0));
        assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
        assert.ok(buy.filter(item => item.type.endsWith(" Weapon")).every(item => buy.indexOf(item) < positions[0]));
        assert.equal(buy.at(-1).name, "Soulbastion");
      }
    }
  }
  const owned = list("knight", 300, "Sword", ["Tagralt Blade"]);
  assert.ok(names(owned.alternatives).includes("Lion Longsword"));
});

test("Knight physical weapons stay on Destruction until the Crypt upgrade", () => {
  for (const [skill, destruction, crypt] of [
    ["Sword", "Slayer of Destruction", "Crypt Slicer"],
    ["Axe", "Chopper of Destruction", "Crypt Splitter"],
    ["Club", "Hammer of Destruction", "Crypt Breaker"]
  ]) {
    for (const level of [200, 250, 270, 300, 400, 449, 450, 600, 1000]) {
      const { buy, alternatives, owned } = list("knight", level, skill);
      assert.deepEqual(names(buy.filter(item => item.element === "Physical")), [level < 450 ? destruction : crypt]);
      assert.ok(!names([...buy, ...alternatives, ...owned]).includes("Eldritch Greataxe"));
      if (level >= 400) assert.equal(buy.at(-1).name, "Soulbastion");
    }
  }
});

test("Knight starters retire separately for each damage type and ties use the manual order", () => {
  const progressions = {
    Sword: [[1, "Spike Sword"], [15, "Ratana"], [20, "Crimson Sword"], [25, "Cowtana"],
      [30, "Epee"], [35, "Djinn Blade"], [40, "Assassin Dagger"], [45, "Pharaoh Sword"],
      [50, "Relic Sword"], [55, "Zaoan Sword"], [60, "Mystic Blade"], [62, "Crystalline Sword"],
      [70, "Nightmare Blade"], [80, "Magic Sword"], [100, "Emerald Sword"]],
    Club: [[1, "Morning Star"], [15, "Life Preserver"], [20, "Furry Club"], [25, "Diamond Sceptre"],
      [30, "Sapphire Hammer"], [35, "Shadow Sceptre"], [48, "Deepling Squelcher"], [55, "Metal Bat"],
      [60, "Cranial Basher"], [65, "Onyx Flail"], [70, "Jade Hammer"], [75, "Blessed Sceptre"],
      [80, "Demonbone"], [82, "Snake God's Sceptre"], [85, "Thunder Hammer"], [90, "Ornate Mace"]],
    Axe: [[1, "Orcish Axe"], [20, "Dwarven Axe"], [25, "Knight Axe"], [30, "Beastslayer Axe"],
      [35, "Noble Axe"], [40, "Warrior's Axe"], [55, "Vile Axe"], [60, "Heroic Axe"],
      [70, "Hive Scythe"], [75, "Royal Axe"], [80, "Mythril Axe"], [85, "Impaler"]]
  };
  for (const [skill, steps] of Object.entries(progressions)) {
    for (const [level, name] of steps) {
      assert.equal(list("knight", level, skill).buy.find(item => item.type === skill + " Weapon").name, name, `${skill} ${level}`);
      assert.ok(names(list("knight", level, skill, [name]).owned).includes(name));
    }
    const until = priorities.knight.earlyWeaponUntil[skill];
    const last = steps.at(-1)[1];
    assert.equal(list("knight", until, skill).buy.find(item => item.type === skill + " Weapon").name, last);
    assert.ok(names(list("knight", 199, skill).buy).includes(last));
    assert.ok(names(list("knight", 200, skill).alternatives).includes(last));
  }
  assert.ok(names(list("knight", 180, "Axe").buy).includes("Phantasmal Axe"));
  assert.ok(names(list("knight", 200, "Sword").buy).includes("Winterblade"));
  assert.ok(names(list("knight", 220, "Club").buy).includes("Cobra Club"));
  for (const level of [35, 40, 179]) {
    assert.ok(names(list("knight", level, "Axe").buy).includes("Fire Axe"));
  }
  for (const [skill, level, first, second] of [["Sword", 70, "Nightmare Blade", "Havoc Blade"],
    ["Club", 70, "Jade Hammer", "Heavy Mace"],
    ["Axe", 70, "Hive Scythe", "Rift Lance"]]) {
    const picks = list("knight", level, skill, [second]);
    const weapon = picks.buy.find(item => item.element === "Physical");
    assert.equal(weapon.name, first);
    assert.equal(picks.alternativesFor(weapon)[0].name, second);
    assert.ok(!names(list("knight", level, skill, [first]).buy).includes(second));
  }
});

test("Knight budget armor leads purchases until its replacement", () => {
  for (const skill of ["Sword", "Axe", "Club"]) {
    for (const level of [1, 119, 120, 150, 199, 200, 229]) {
      const { buy, alternatives } = list("knight", level, skill);
      assert.equal(buy[0].name, "Zaoan Helmet", `${skill} ${level}`);
      if (level >= 120 && level < 200) assert.equal(buy[1].name, "Prismatic Armor");
      if (level >= 200) {
        assert.ok(names(buy).includes("Ornate Chestplate"));
        assert.ok(names(alternatives).includes("Prismatic Armor"));
      }
    }
    const at230 = list("knight", 230, skill);
    assert.ok(names(at230.buy).includes("Terra Helmet"));
    assert.ok(names(at230.alternatives).includes("Zaoan Helmet"));
  }
});

test("Shield of Corruption is only an alternative for Sword Knight shields", () => {
  const name = "Shield of Corruption";
  for (const level of [80, 129, 130, 200, 250, 300, 400, 1000]) {
    const picks = list("knight", level, "Sword");
    assert.ok(!names(picks.buy).includes(name));
    const shields = picks.buy.filter(item => item.type === "Shield");
    assert.equal(shields.length > 0, level >= 130);
    for (const shield of shields) {
      assert.ok(names(picks.alternativesFor(shield)).includes(name), shield.name);
    }
    for (const skill of ["Club", "Axe"]) {
      const { buy, alternatives, owned } = list("knight", level, skill, [name]);
      assert.ok(!names([...buy, ...alternatives, ...owned]).includes(name));
    }
  }
});

test("Knight shields remain purchases until Soulbastion, and Falcon Plate is a leading alternative", () => {
  for (const skill of ["Sword", "Axe", "Club"]) {
    for (const level of [200, 249, 250, 299, 300, 399]) {
      const { buy, alternatives } = list("knight", level, skill);
      assert.ok(names(buy).includes("Gnome Shield"));
      if (level >= 250) assert.ok(names(buy).includes("Lion Shield"));
      if (level >= 300) {
        assert.ok(names(alternatives).includes("Falcon Escutcheon"));
        assert.ok(names(alternatives).includes("Falcon Plate"));
        assert.equal(alternatives.find(item => item.type === "Armor").name, "Falcon Plate");
        assert.ok(names(list("knight", level, skill, ["Lion Plate"]).alternatives).includes("Falcon Plate"));
      }
      const owned = list("knight", level, skill, ["Gnome Shield", "Lion Shield"]);
      assert.deepEqual(names(owned.buy), names(buy).filter(name => !["Gnome Shield", "Lion Shield"].includes(name)));
    }
    for (const level of [400, 450, 600]) {
      const { buy, alternatives } = list("knight", level, skill);
      assert.ok(names(buy).includes("Soulbastion"));
      for (const shield of ["Gnome Shield", "Lion Shield"]) assert.ok(names(alternatives).includes(shield));
      if (level === 400) {
        const greaves = names(buy).indexOf("Falcon Greaves");
        assert.ok(greaves >= 0);
        for (const name of ["Spiritthorn Armor", "Spiritthorn Helmet", "Spiritthorn Ring"]) {
          assert.ok(names(buy).indexOf(name) > greaves, name);
        }
      }
      assert.ok(names(alternatives).includes("Falcon Plate"));
    }
  }
});

test("Knight Sanguine and Crypt weapons precede other weapons from level 600", () => {
  for (const [skill, crypt] of [["Sword", "Crypt Slicer"], ["Axe", "Crypt Splitter"], ["Club", "Crypt Breaker"]]) {
    for (const level of [600, 999, 1000, 1100]) {
      const { buy, alternatives, owned } = list("knight", level, skill);
      const weapons = buy.filter(item => item.type === skill + " Weapon");
      const cryptIndex = weapons.findIndex(item => item.name === crypt);
      assert.ok(cryptIndex > 0);
      assert.ok(weapons.slice(0, cryptIndex).every(item => item.name.startsWith("Sanguine ")));
      assert.ok(weapons.slice(cryptIndex + 1).every(item => !item.name.startsWith("Sanguine ")));
      for (const item of weapons.filter(item => item.name.includes("Moonsilver"))) {
        assert.ok(weapons.indexOf(item) > cryptIndex);
      }
      assert.ok(!names([...buy, ...alternatives, ...owned]).some(name => /Inferniarch (Battleaxe|Greataxe)/.test(name)));
      if (level >= 1000) {
        assert.ok(names([...buy, ...alternatives]).some(name => name.startsWith("Stellar Moonsilver")));
      }
    }
  }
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
  assert.ok(names(alternatives).includes("Lion Plate"));
  assert.deepEqual(names(list("knight", 300, "Sword", restored.owned.knight).owned), ["Lion Plate"]);
  assert.deepEqual(names(list("knight", 400, "Sword", restored.owned.knight).owned), ["Spiritthorn Armor", "Lion Plate"]);
  assert.ok(names(list("knight", 400, "Club", ["Lion Plate"]).buy).includes("Spiritthorn Armor"));
  assert.deepEqual(list("knight", 400, "Club", names(catalog.knight)).buy, []);
});

test("malformed saved choices fall back to usable defaults", () => {
  const bad = { vocation: "wizard", skill: "Bow", level: -1, owned: { monk: null, knight: {} } };
  assert.deepEqual(readState(bad, catalog), readState(null, catalog));
});
