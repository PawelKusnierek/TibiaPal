const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../scripts/gem-simulator-core.js");
const html = fs.readFileSync(path.join(__dirname, "../gem-simulator.html"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "../scripts/gem-simulator.js"), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ fail = false } = {}) {
  const nodes = new Map(), ready = [], reads = [];
  let fails = fail;
  class Element {
    constructor() {
      this.children = [];
      this.text = "";
      this.value = "";
      this.hidden = false;
      this.disabled = false;
      this.events = {};
      this.attrs = {};
      this.properties = {};
      this.style = { setProperty: (name, value) => { this.properties[name] = value; } };
    }
    set textContent(value) { this.text = String(value); }
    get textContent() { return this.text + this.children.map(node => node.textContent).join(""); }
    addEventListener(type, cb) { (this.events[type] ??= []).push(cb); }
    setAttribute(name, value) { this.attrs[name] = value; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    fire(type) { return Promise.all((this.events[type] ?? []).map(cb => cb())); }
    focus(options) { this.focused = true; this.focusOptions = options; }
  }
  for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>([^<]*)/g)) {
    const node = new Element();
    node.textContent = match[2].trim();
    node.hidden = /\bhidden\b/.test(match[0]);
    nodes.set(match[1], node);
  }
  const $ = id => nodes.get(id);
  $("gs-vocation").value = "knight";
  $("gs-filter-quality").value = "all";
  const basic = (id, name, value, format = "PlusPercent") => ({
    id, name, effects: [{ values: [value, value * 1.1, value * 1.2, value * 1.5], format }],
  });
  const options = {
    basic1: [basic(31, "Hit Points", 100, "PlusInteger"), basic(1, "Fire Resistance", 1), basic(2, "Earth Resistance", 1)],
    basic2: [basic(0, "Physical Resistance", 1), basic(3, "Ice Resistance", 1), basic(4, "Energy Resistance", 1)],
    supreme: [
      { id: 5, name: "Revelation Mastery", effects: ["+150 points", "+165 points", "+180 points", "+225 points"], mastery: true },
      { id: 6, name: "Augmented Fierce Berserk", effects: ["+5% damage", "+5.5% damage", "+6% damage", "+7.5% damage"] },
      { id: 7, name: "Augmented Groundshaker", effects: ["+5% damage", "+5.5% damage", "+6% damage", "+7.5% damage"] },
    ],
  };
  const simulator = {
    ...core,
    catalog(engine, strings, vocation) {
      reads.push(vocation);
      return { vocation, options, images: [0, 1, 2] };
    },
    roll: (catalog, tier) => core.roll(catalog, tier, () => 0),
    createSession() {
      const session = core.createSession();
      const reshape = session.reshape;
      session.reshape = (id, catalog, slot, price) => reshape(id, catalog, slot, price, () => 0);
      return session;
    },
  };
  vm.runInNewContext(script, {
    window: { TibiaPalGemSimulator: simulator },
    document: { getElementById: $, createElement: () => new Element(), addEventListener: (type, cb) => ready.push(cb) },
    createModule: async () => ({}),
    fetch: async () => {
      if (fails) throw new Error("offline");
      return { ok: true, json: async () => ({}) };
    },
  });
  ready.forEach(cb => cb());
  return {
    $, reads, recover: () => { fails = false; },
    reveal: tier => $("gs-open-" + tier).fire("click"),
    tiles: () => $("gs-collection-list").children.flatMap(slot => slot.children),
    reshape: slot => $("gs-modifiers").children[slot].children[1],
  };
}

test("loading enables all three reveals and vocation changes use a cached catalog", async () => {
  const { $, reads } = setup(); await flush();
  assert.equal($("gs-controls").disabled, false);
  assert.ok([0, 1, 2].every(tier => !$("gs-open-" + tier).disabled));
  assert.equal($("gs-modifiers").children.length, 0);
  $("gs-vocation").value = "druid"; await $("gs-vocation").fire("change");
  $("gs-vocation").value = "knight"; await $("gs-vocation").fire("change");
  assert.deepEqual(reads, ["knight", "druid"]);
});

test("revealing adds one gem immediately, selects it and shows its modifiers on the left", async () => {
  const { $, reveal, tiles } = setup(); await flush();
  const opening = reveal(1);
  assert.equal($("gs-spent").textContent, `${(1.1).toLocaleString()}kk`);
  assert.equal(tiles().length, 1);
  assert.equal(tiles()[0].attrs["aria-pressed"], "true");
  assert.equal($("gs-modifiers").children.length, 2);
  assert.match($("gs-modifiers").textContent, /Hit Points/);
  await opening;
  await reveal(0);
  assert.equal($("gs-modifiers").children.length, 1);
  assert.match($("gs-selected-name").textContent, /Lesser gem/);
});

test("twelve inventory slots show per page, including identical gems and empty slots", async () => {
  const { $, reveal, tiles } = setup(); await flush();
  assert.equal($("gs-collection-list").children.length, 12);
  assert.equal(tiles().length, 0);
  for (let i = 0; i < 13; i++) await reveal(2);
  assert.equal($("gs-spent").textContent, "91kk");
  assert.equal($("gs-page").textContent, "Page 2 / 2 (13 gems)");
  assert.equal($("gs-collection-list").children.length, 12);
  assert.equal(tiles().length, 1);
  assert.match(tiles()[0].attrs["aria-label"], /^Gem 13,/);
  await $("gs-previous").fire("click");
  assert.equal(tiles().length, 12);
  await $("gs-next").fire("click");
  assert.equal(tiles().length, 1);
  await $("gs-crush").fire("click");
  assert.equal($("gs-page").textContent, "Page 1 / 1 (12 gems)");
  assert.equal(tiles().length, 12);
  assert.match(tiles()[11].attrs["aria-label"], /^Gem 12,/);
  await $("gs-reset").fire("click");
  assert.equal($("gs-page").textContent, "Page 1 / 1 (0 gems)");
  assert.equal($("gs-spent").textContent, "0");
  assert.equal($("gs-modifiers").children.length, 0);
  assert.equal(tiles().length, 0);
});

test("the collection filters by search and quality and shows new gems even under conflicting filters", async () => {
  const { $, reveal, tiles } = setup(); await flush();
  await reveal(0);
  await reveal(2);
  $("gs-search").value = "hp";
  await $("gs-search").fire("input");
  assert.equal(tiles().length, 2);
  $("gs-filter-quality").value = "0";
  await $("gs-filter-quality").fire("change");
  assert.equal(tiles().length, 1);
  await reveal(0);
  assert.equal($("gs-filter-quality").value, "0");
  assert.equal(tiles().length, 2);
  await reveal(1);
  assert.equal($("gs-filter-quality").value, "all");
  assert.equal($("gs-search").value, "");
  assert.equal(tiles().length, 4);
  assert.match(tiles().find(button => button.attrs["aria-pressed"] === "true").attrs["aria-label"], /^Gem 4,/);
});

test("failed loading prevents openings and can be retried", async () => {
  const { $, reveal, recover, tiles } = setup({ fail: true }); await flush();
  assert.equal($("gs-controls").disabled, true);
  assert.equal($("gs-retry").hidden, false);
  await reveal(0);
  assert.equal(tiles().length, 0);
  recover(); await $("gs-retry").fire("click");
  assert.equal($("gs-controls").disabled, false);
  assert.equal($("gs-retry").hidden, true);
});

test("reveal buttons show fixed fees and gem price changes only affect future spending", async () => {
  const { $, reveal } = setup(); await flush();
  const lesser = $("gs-gem-price-0");
  assert.equal(lesser.value, "200k");
  assert.equal($("gs-gem-price-1").value, "100k");
  assert.equal($("gs-gem-price-2").value, "1kk");
  assert.equal($("gs-lesser-fragment-price").value, "50k");
  assert.equal($("gs-greater-fragment-price").value, "500k");
  assert.match($("gs-open-0").textContent, /125k gp/);
  assert.match($("gs-open-1").textContent, /1kk gp/);
  assert.match($("gs-open-2").textContent, /6kk gp/);
  lesser.value = "250k";
  await lesser.fire("input");
  assert.match($("gs-open-0").textContent, /125k gp/);
  await reveal(0);
  lesser.value = "1,5kk";
  await lesser.fire("input");
  assert.equal($("gs-spent").textContent, "375k");
  await reveal(1); await reveal(2); await reveal(0);
  assert.equal($("gs-spent").textContent, `${(10.1).toLocaleString()}kk`);

  await $("gs-reset").fire("click");
  const greater = $("gs-gem-price-2");
  greater.value = "160.625kk";
  await greater.fire("input");
  await reveal(2);
  assert.equal($("gs-spent").textContent, `${(166.6).toLocaleString()}kk`);
  assert.equal($("gs-spent").title, (166625000).toLocaleString());
});

test("invalid inputs disable only the reveal or reshape actions that need that price", async () => {
  const { $, reveal, reshape, tiles } = setup(); await flush();
  const price = $("gs-gem-price-2");
  for (const invalid of ["", "-1", "unknown", "0.5", "1.0001k"]) {
    price.value = invalid;
    await price.fire("input");
    assert.equal($("gs-open-2").disabled, true);
    assert.equal($("gs-open-0").disabled, false);
    assert.equal(price.attrs["aria-invalid"], "true");
    await reveal(2);
  }
  assert.equal(tiles().length, 0);
  assert.equal($("gs-spent").textContent, "0");
  price.value = "0";
  await price.fire("input");
  await reveal(2);
  const lesser = $("gs-lesser-fragment-price");
  lesser.value = "-1";
  await lesser.fire("input");
  assert.equal($("gs-price-error").hidden, false);
  assert.equal(reshape(0).disabled, true);
  assert.equal(reshape(1).disabled, true);
  assert.equal(reshape(2).disabled, false);
  await reshape(0).fire("click");
  assert.equal($("gs-spent").textContent, "6kk");
});

test("selecting a gem shows its own icon indices and reshaping updates that slot in place", async () => {
  const { $, reveal, reshape, tiles } = setup(); await flush();
  await reveal(2); await reveal(2);
  $("gs-vocation").value = "druid";
  await $("gs-vocation").fire("change");
  await tiles()[0].fire("click");
  assert.match($("gs-selected-name").textContent, /Greater gem · Knight/);
  assert.equal(tiles()[0].attrs["aria-pressed"], "true");
  assert.equal(tiles()[1].attrs["aria-pressed"], "false");
  assert.equal(tiles()[0].children.length, 1);
  const [modifierStrip] = tiles()[0].children;
  const icons = modifierStrip.children;
  assert.equal(modifierStrip.properties["--gs-mod-count"], 3);
  assert.deepEqual(icons.map(emblem => emblem.children[0].properties["--mod-index"]), [31, 0, 5]);
  assert.match(icons[2].className, /gs-emblem-supreme/);
  assert.match($("gs-modifiers").children[2].textContent, /1 in 2 odds/);
  assert.equal(reshape(0).textContent, "Reshape · 125k + 1 lesser fragment");
  assert.equal(reshape(1).textContent, "Reshape · 1kk + 2 lesser fragments");
  assert.equal(reshape(2).textContent, "Reshape · 5kk + 1 greater fragment");
  const lesser = $("gs-lesser-fragment-price");
  lesser.value = "55k";
  await lesser.fire("input");
  assert.equal(reshape(1).textContent, "Reshape · 1kk + 2 lesser fragments");
  await reshape(1).fire("click");
  assert.equal(reshape(1).focused, true);
  assert.equal(reshape(1).focusOptions.preventScroll, true);
  await reshape(2).fire("click");
  assert.match(tiles()[0].attrs["aria-label"], /Gem 1,.*Ice Resistance.*Augmented Fierce Berserk/);
  assert.match(tiles()[1].attrs["aria-label"], /Gem 2,.*Physical Resistance.*Revelation Mastery/);
  assert.equal($("gs-page").textContent, "Page 1 / 1 (2 gems)");
  assert.equal($("gs-spent").textContent, `${(20.6).toLocaleString()}kk`);
});

test("the workshop shows the selected modifiers and applies paid upgrades to every matching gem", async () => {
  const { $, reveal, tiles } = setup(); await flush();
  const workshop = $("gs-upgrades");
  const cards = $("gs-upgrade-list");
  const upgrade = slot => cards.children[slot].children[1];
  assert.equal(workshop.hidden, true);
  await reveal(2); await reveal(2);
  assert.equal(workshop.hidden, false);
  assert.equal(cards.children.length, 3);
  assert.match(cards.children[0].textContent, /Grade I · \+100.*Grade IV · \+150/);
  assert.equal(upgrade(0).textContent, "Upgrade to Grade IV · 37kk + 50 fragments");
  assert.match(upgrade(0).title, /37kk \+ 50 lesser fragments/);
  assert.match(upgrade(2).title, /50 greater fragments/);
  assert.equal(upgrade(2).textContent, `Upgrade to Grade IV · ${(92.5).toLocaleString()}kk + 50 fragments`);

  const lesser = $("gs-lesser-fragment-price");
  lesser.value = "60k";
  await lesser.fire("input");
  assert.equal(upgrade(0).textContent, "Upgrade to Grade IV · 37kk + 50 fragments");
  assert.match(upgrade(0).title, /40kk gp total/);
  const greater = $("gs-greater-fragment-price");
  greater.value = "-1";
  await greater.fire("input");
  assert.equal(upgrade(2).disabled, true);
  assert.equal($("gs-spent").textContent, "14kk");
  await upgrade(0).fire("click");
  assert.equal($("gs-spent").textContent, "54kk");
  assert.equal(upgrade(0), undefined);
  assert.match($("gs-modifiers").children[0].textContent, /Grade IV.*\+150/);
  assert.ok(tiles().every(tile => tile.attrs["aria-label"].includes("Hit Points (Grade IV · +150)")));
  assert.match(tiles()[0].children[0].children[0].className, /gs-emblem-upgraded/);
  await tiles()[0].fire("click");
  assert.equal(upgrade(0), undefined);

  await reveal(0);
  assert.equal(cards.children.length, 1);
  assert.equal(upgrade(0), undefined);
  assert.match(tiles().at(-1).attrs["aria-label"], /Hit Points \(Grade IV · \+150\)/);
  await $("gs-reset").fire("click");
  assert.equal(workshop.hidden, true);
  await reveal(0);
  assert.equal(upgrade(0).disabled, false);
  assert.match(tiles()[0].attrs["aria-label"], /Hit Points \(\+100\)/);
});

test("crushing a selected gem credits the current fragment price and clears the selection", async () => {
  const { $, reveal, tiles } = setup(); await flush();
  const crush = $("gs-crush");
  assert.equal(crush.hidden, true);
  await reveal(2);
  assert.equal(crush.hidden, false);
  assert.match(crush.title, /3 greater fragments/);
  const greater = $("gs-greater-fragment-price");
  greater.value = "-1";
  await greater.fire("input");
  assert.equal(crush.disabled, true);
  await crush.fire("click");
  assert.equal($("gs-spent").textContent, "7kk");
  assert.equal(tiles().length, 1);

  greater.value = "3kk";
  await greater.fire("input");
  assert.equal(crush.textContent, "Crush · Recover 9kk");
  await crush.fire("click");
  assert.equal($("gs-spent").textContent, "-2kk");
  assert.equal(tiles().length, 0);
  assert.equal(crush.hidden, true);
  assert.equal($("gs-upgrades").hidden, true);
  assert.equal($("gs-reset").disabled, false);
  await $("gs-reset").fire("click");
  assert.equal($("gs-spent").textContent, "0");
  assert.equal($("gs-reset").disabled, true);
});
