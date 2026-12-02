const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const core = require("../scripts/gem-simulator-core.js");
const html = fs.readFileSync(path.join(__dirname, "../gem-simulator.html"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "../scripts/gem-simulator.js"), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup({ fail = false, reduced = false, extraSupreme = false, supremeSequence = [0] } = {}) {
  const nodes = new Map(), ready = [], timers = [], reads = [];
  let fails = fail;
  class Element {
    constructor() { this.children = []; this.text = ""; this.value = ""; this.checked = false; this.hidden = false; this.disabled = false; this.events = {}; this.dataset = {}; this.attrs = {}; this.properties = {}; this.style = { setProperty: (name, value) => { this.properties[name] = value; } }; this.classes = new Set(); this.classList = { toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) }; }
    set textContent(value) { this.text = String(value); } get textContent() { return this.text + this.children.map(node => node.textContent).join(""); }
    addEventListener(type, cb) { (this.events[type] ??= []).push(cb); }
    setAttribute(name, value) { this.attrs[name] = value; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    fire(type) { return Promise.all((this.events[type] ?? []).map(cb => cb({ preventDefault() {} }))); }
  }
  for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) { const node = new Element(); node.hidden = /\bhidden\b/.test(match[0]); nodes.set(match[1], node); }
  const radios = [0, 1, 2].map(value => { const node = new Element(); node.value = String(value); node.checked = value === 2; return node; });
  const images = [0, 1, 2].map(value => { const node = new Element(); node.dataset.quality = String(value); return node; });
  nodes.get("gem-simulator").querySelectorAll = query => query.includes("data-quality") ? images : radios;
  nodes.get("gs-vocation").value = "knight"; nodes.get("gs-batch").value = "1";
  for (const id of ["gs-filter-vocation", "gs-filter-quality", "gs-filter-kind"]) nodes.get(id).value = "all";
  nodes.get("gs-sort").value = "count"; nodes.get("gs-auto-limit").value = "100000";
  const options = {
    basic1: [{ id: 31, name: "Hit Points", effects: [{ values: [100, 110, 120, 150], format: "PlusInteger" }] }],
    basic2: [{ id: 0, name: "Physical Resistance", effects: [{ values: [1, 1.1, 1.2, 1.5], format: "PlusPercent" }] }],
    supreme: [{ id: 5, name: "Revelation Mastery", effects: ["+150 points"], mastery: true }],
  };
  if (extraSupreme) options.supreme.push({ id: 75, name: "Revelation Mastery Twin Bursts", effects: ["+150 Twin Bursts"], mastery: true });
  let rolls = 0;
  const deterministic = {
    ...core,
    batch: (catalog, quality, count) => core.batch(catalog, quality, count, () => 0),
    roll: (catalog, quality) => {
      const value = supremeSequence[Math.min(rolls++, supremeSequence.length - 1)]; let draw = 0;
      return core.roll(catalog, quality, () => draw++ === 2 ? value : 0);
    },
  };
  vm.runInNewContext(script, {
    window: { TibiaPalGemSimulator: { ...deterministic, catalog: (engine, strings, vocation) => { reads.push(vocation); return { vocation, options, images: [0, 1, 2] }; } }, matchMedia: () => ({ matches: reduced }) },
    document: { getElementById: id => nodes.get(id), createElement: () => new Element(), addEventListener: (type, cb) => ready.push(cb) },
    createModule: async () => ({}), fetch: async () => { if (fails) throw new Error("offline"); return { ok: true, json: async () => ({}) }; },
    setTimeout: cb => timers.push(cb),
  });
  ready.forEach(cb => cb());
  return { nodes, radios, timers, reads, recover: () => { fails = false; }, changeQuality: async value => { radios.forEach((radio, i) => { radio.checked = i === value; }); await radios[value].fire("change"); } };
}

test("loading enables openings and vocation changes use an independent cached catalog", async () => {
  const page = setup(); await flush();
  assert.equal(page.nodes.get("gs-controls").disabled, false);
  assert.equal(page.nodes.get("gs-modifiers").children.length, 3);
  page.nodes.get("gs-vocation").value = "druid"; await page.nodes.get("gs-vocation").fire("change");
  assert.match(page.nodes.get("gs-result-name").textContent, /Druid/);
  page.nodes.get("gs-vocation").value = "knight"; await page.nodes.get("gs-vocation").fire("change");
  assert.deepEqual(page.reads, ["knight", "druid"]);
});

test("an animated opening disables repeated submissions, then reveals correct modifiers and counters", async () => {
  const page = setup(); await flush();
  await page.changeQuality(1);
  const opening = page.nodes.get("gs-form").fire("submit");
  assert.equal(page.nodes.get("gs-controls").disabled, true);
  assert.equal(page.nodes.get("gs-stage").attrs["aria-busy"], "true");
  await page.nodes.get("gs-form").fire("submit");
  assert.equal(page.timers.length, 1);
  page.timers.shift()(); await opening;
  assert.equal(page.nodes.get("gs-total").textContent, "1");
  assert.equal(page.nodes.get("gs-count-1").textContent, "1 opened");
  assert.equal(page.nodes.get("gs-modifiers").children.length, 2);
  assert.match(page.nodes.get("gs-modifiers").textContent, /Hit Points/);
  assert.equal(page.nodes.get("gs-controls").disabled, false);
  assert.equal(page.nodes.get("gs-stage").attrs["aria-busy"], "false");
});

test("batch openings retain every roll, paginate history and reset the session", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-fast").checked = true; page.nodes.get("gs-batch").value = "100";
  await page.nodes.get("gs-form").fire("submit");
  assert.equal(page.nodes.get("gs-total").textContent, "100");
  assert.equal(page.nodes.get("gs-greater").textContent, "100");
  assert.equal(page.nodes.get("gs-spent").textContent, "600kk gp");
  assert.equal(page.nodes.get("gs-unique").textContent, "1");
  await page.nodes.get("gs-view-recent").fire("click");
  assert.equal(page.nodes.get("gs-history-list").children.length, 20);
  assert.match(page.nodes.get("gs-history-page").textContent, /1–20 of 100/);
  assert.match(page.nodes.get("gs-history-list").children[0].textContent, /#100/);
  await page.nodes.get("gs-next").fire("click");
  assert.match(page.nodes.get("gs-history-page").textContent, /21–40 of 100/);
  await page.nodes.get("gs-reset").fire("click");
  assert.equal(page.nodes.get("gs-total").textContent, "0");
  assert.equal(page.nodes.get("gs-history-list").children.length, 0);
  assert.equal(page.nodes.get("gs-empty").hidden, false);
  assert.equal(page.nodes.get("gs-reset").disabled, true);
});

test("bounded history keeps recent gems while statistics count the whole session", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-fast").checked = true; page.nodes.get("gs-batch").value = "100";
  for (let i = 0; i < 6; i++) await page.nodes.get("gs-form").fire("submit");
  assert.equal(page.nodes.get("gs-total").textContent, "600");
  assert.match(page.nodes.get("gs-history-list").textContent, /600gems/);
  await page.nodes.get("gs-view-recent").fire("click");
  assert.equal(page.nodes.get("gs-history-note").hidden, false);
  assert.match(page.nodes.get("gs-history-page").textContent, /of 500/);
  assert.match(page.nodes.get("gs-history-list").children[0].textContent, /#600/);
});

test("reduced motion skips waiting, and Lesser gems never reveal extra modifier slots", async () => {
  const page = setup({ reduced: true }); await flush();
  await page.changeQuality(0); await page.nodes.get("gs-form").fire("submit");
  assert.equal(page.timers.length, 0);
  assert.equal(page.nodes.get("gs-modifiers").children.length, 1);
  assert.equal(page.nodes.get("gs-greater").textContent, "0");
});

test("failed loading prevents openings and can be retried", async () => {
  const page = setup({ fail: true }); await flush();
  assert.equal(page.nodes.get("gs-controls").disabled, true);
  assert.equal(page.nodes.get("gs-retry").hidden, false);
  await page.nodes.get("gs-form").fire("submit");
  assert.equal(page.nodes.get("gs-history-list").children.length, 0);
  page.recover(); await page.nodes.get("gs-retry").fire("click");
  assert.equal(page.nodes.get("gs-controls").disabled, false);
  assert.equal(page.nodes.get("gs-retry").hidden, true);
});

test("searchable modifier totals and grouped gems retain counts beyond recent history", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-fast").checked = true; page.nodes.get("gs-batch").value = "100";
  for (let i = 0; i < 6; i++) await page.nodes.get("gs-form").fire("submit");
  page.nodes.get("gs-search").value = "HP"; await page.nodes.get("gs-search").fire("input");
  assert.equal(page.nodes.get("gs-history-list").children.length, 1);
  assert.match(page.nodes.get("gs-history-list").textContent, /Hit Points/);
  assert.match(page.nodes.get("gs-history-list").textContent, /600gems/);
  page.nodes.get("gs-filter-quality").value = "0"; await page.nodes.get("gs-filter-quality").fire("change");
  assert.equal(page.nodes.get("gs-history-list").children.length, 0);
  await page.nodes.get("gs-clear-filters").fire("click");
  await page.nodes.get("gs-view-gems").fire("click");
  assert.equal(page.nodes.get("gs-history-list").children.length, 1);
  assert.match(page.nodes.get("gs-history-list").textContent, /×600/);
});

test("a searched modifier becomes a tracked target with correct historical first-hit cost", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-fast").checked = true; page.nodes.get("gs-batch").value = "10";
  await page.nodes.get("gs-form").fire("submit");
  page.nodes.get("gs-target-search").value = "hp"; await page.nodes.get("gs-target-search").fire("input");
  assert.equal(page.nodes.get("gs-target-suggestions").children.length, 1);
  await page.nodes.get("gs-target-suggestions").children[0].children[0].fire("click");
  assert.equal(page.nodes.get("gs-target-basic1").value, "31");
  assert.equal(page.nodes.get("gs-target-count").textContent, "10");
  assert.equal(page.nodes.get("gs-target-first").textContent, "#1");
  assert.equal(page.nodes.get("gs-target-cost").textContent, "6kk gp");
  assert.equal(page.nodes.get("gs-auto-open").disabled, false);
});

test("auto opening stops on the first new matching gem and charges every opening including the winner", async () => {
  const page = setup({ extraSupreme: true, supremeSequence: [.75, .75, .75, 0] }); await flush();
  page.nodes.get("gs-target-supreme").value = "5"; await page.nodes.get("gs-target-supreme").fire("change");
  await page.nodes.get("gs-auto-open").fire("click");
  assert.equal(page.nodes.get("gs-total").textContent, "4");
  assert.equal(page.nodes.get("gs-spent").textContent, "24kk gp");
  assert.equal(page.nodes.get("gs-target-count").textContent, "1");
  assert.equal(page.nodes.get("gs-target-first").textContent, "#4");
  assert.equal(page.nodes.get("gs-target-cost").textContent, "24kk gp");
  assert.match(page.nodes.get("gs-hunt-status").textContent, /Found your target/);
  assert.equal(page.nodes.get("gs-controls").disabled, false);
  assert.equal(page.nodes.get("gs-auto-stop").hidden, true);
});

test("an unsuccessful automatic hunt can be stopped between chunks without losing rolls or money totals", async () => {
  const page = setup({ extraSupreme: true }); await flush();
  page.nodes.get("gs-target-supreme").value = "75"; await page.nodes.get("gs-target-supreme").fire("change");
  const hunt = page.nodes.get("gs-auto-open").fire("click");
  assert.equal(page.nodes.get("gs-total").textContent, "100");
  assert.equal(page.nodes.get("gs-controls").disabled, true);
  assert.equal(page.nodes.get("gs-target-controls").disabled, true);
  assert.equal(page.nodes.get("gs-auto-stop").hidden, false);
  await page.nodes.get("gs-auto-stop").fire("click");
  page.timers.shift()(); await hunt;
  assert.equal(page.nodes.get("gs-spent").textContent, "600kk gp");
  assert.equal(page.nodes.get("gs-target-first").textContent, "Not found yet");
  assert.match(page.nodes.get("gs-hunt-status").textContent, /Hunt stopped/);
  assert.equal(page.nodes.get("gs-controls").disabled, false);
});

test("auto opening respects its cap and requires a selected modifier", async () => {
  const page = setup({ extraSupreme: true }); await flush();
  assert.equal(page.nodes.get("gs-auto-open").disabled, true);
  await page.nodes.get("gs-auto-open").fire("click");
  assert.equal(page.nodes.get("gs-history-list").children.length, 0);
  page.nodes.get("gs-target-supreme").value = "75"; await page.nodes.get("gs-target-supreme").fire("change");
  page.nodes.get("gs-auto-limit").value = "5";
  await page.nodes.get("gs-auto-open").fire("click");
  assert.equal(page.nodes.get("gs-total").textContent, "5");
  assert.equal(page.nodes.get("gs-spent").textContent, "30kk gp");
  assert.match(page.nodes.get("gs-hunt-status").textContent, /limit reached/);
});

test("a stored gem combination can be selected as an exact target", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-fast").checked = true; page.nodes.get("gs-batch").value = "10";
  await page.nodes.get("gs-form").fire("submit");
  await page.nodes.get("gs-view-gems").fire("click");
  const actions = page.nodes.get("gs-history-list").children[0].children[2];
  await actions.children[1].fire("click");
  assert.equal(page.nodes.get("gs-target-basic1").value, "31");
  assert.equal(page.nodes.get("gs-target-basic2").value, "0");
  assert.equal(page.nodes.get("gs-target-supreme").value, "5");
  assert.equal(page.nodes.get("gs-target-count").textContent, "10");
  assert.equal(page.nodes.get("gs-target-cost").textContent, "6kk gp");
});

test("another auto hunt seeks a new match while retaining the original first-hit cost", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-target-supreme").value = "5"; await page.nodes.get("gs-target-supreme").fire("change");
  await page.nodes.get("gs-auto-open").fire("click");
  await page.nodes.get("gs-auto-open").fire("click");
  assert.equal(page.nodes.get("gs-total").textContent, "2");
  assert.equal(page.nodes.get("gs-spent").textContent, "12kk gp");
  assert.equal(page.nodes.get("gs-target-count").textContent, "2");
  assert.equal(page.nodes.get("gs-target-cost").textContent, "6kk gp");
  assert.match(page.nodes.get("gs-hunt-status").textContent, /1 new gems · 6kk gp/);
});

test("invalid auto limits do not generate or charge openings", async () => {
  const page = setup(); await flush();
  page.nodes.get("gs-target-supreme").value = "5"; await page.nodes.get("gs-target-supreme").fire("change");
  for (const limit of ["0", "1000001", "1.5"]) {
    page.nodes.get("gs-auto-limit").value = limit;
    await page.nodes.get("gs-auto-open").fire("click");
    assert.match(page.nodes.get("gs-hunt-status").textContent, /limit between/);
  }
  assert.equal(page.nodes.get("gs-history-list").children.length, 0);
});
