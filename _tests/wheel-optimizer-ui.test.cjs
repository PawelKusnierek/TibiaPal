const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "../_includes/wheel-optimizer.html"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "../scripts/wheel-optimizer.js"), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ configured = true } = {}) {
  const nodes = new Map(), ready = [], listeners = {}, workers = [], calls = [];
  let current = { vocation: "knight", code: "original-code", grades: { "supreme:5": 0 } };
  class Element {
    constructor(tag = "div") { this.tag = tag; this.children = []; this.text = ""; this._value = ""; this.dataset = {}; this.events = {}; this.attrs = {}; this.classes = new Set(); this.hidden = false; this.checked = false; }
    set value(value) { this._value = String(value); } get value() { return this._value; }
    set textContent(value) { this.text = String(value); } get textContent() { return this.text + this.children.map(node => node.textContent).join(""); }
    get options() { return this.children.filter(node => node.tag === "option"); }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    addEventListener(type, callback) { (this.events[type] ??= []).push(callback); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; if (this.tag === "select") this.value = this.options[0]?.value ?? ""; }
    querySelectorAll(tag) { return this.children.flatMap(child => [...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]); }
    fire(type, values = {}) { return Promise.all((this.events[type] ?? []).map(callback => callback({ preventDefault() {}, target: this, ...values }))); }
    dispatchEvent(event) { calls.push(event.type); this.fire(event.type, event); }
    click() { return this.fire("click"); }
    focus() { this.focused = true; }
    showModal() { this.open = true; }
    close() { this.open = false; this.fire("close"); }
    getBoundingClientRect() { return { left: 10, right: 900, top: 10, bottom: 600 }; }
    get classList() { return { contains: name => this.classes.has(name), add: name => this.classes.add(name), remove: name => this.classes.delete(name) }; }
  }
  for (const match of html.matchAll(/<([\w-]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const node = new Element(match[1]); node.hidden = /\bhidden\b/.test(match[0]); nodes.set(match[2], node);
  }
  for (const id of ["wod-limitpoints", "wod-code", "wod-code-input", "wod-code-input-mobile", "wod-code-import", "wod-code-invalid"]) nodes.set(id, new Element());
  nodes.get("wo-budget").value = "1000"; nodes.get("wo-objective").value = "damage"; nodes.get("wo-vessels").value = "0";
  nodes.get("wo-gem-mode").value = "all"; nodes.get("wo-gem-grade").value = "3"; nodes.get("wo-gem-quality").value = "2"; nodes.get("wo-gem-count").value = "1";
  nodes.get("wod-code-invalid").classes.add("hide");
  nodes.get("wod-code-import").addEventListener("click", () => { calls.push("native import"); current = { ...current, code: nodes.get("wod-code-input").value, grades: {} }; });
  const catalog = { perks: [{ id: 10, name: "Augmented Fierce Berserk", max: 2 }], corners: ["Gift of Life", "Executioner's Throw", "Combat Mastery", "Avatar of Steel"].map((name, quarter) => ({ name, quarter })) };
  catalog.hasConfiguredGems = configured;
  catalog.gemOptions = {
    basic1: [{ id: 31, name: "Hit Points", effects: [{ id: 10, name: "Hit Points", values: [300, 330, 360, 450], format: "PlusInteger" }] }],
    basic2: [{ id: 0, name: "Physical Resistance", effects: [{ id: 0, name: "Physical Resistance", values: [1, 1.1, 1.2, 1.5], format: "PlusFullPercent" }] }],
    supreme: [{ id: 5, name: "Revelation Mastery Gift of Life", effects: ["+150 Gift of Life", "+165 Gift of Life", "+180 Gift of Life", "+225 Gift of Life"], mastery: { quarter: 0, points: [150, 165, 180, 225] } }],
  };
  class Worker {
    constructor() { this.jobs = []; this.terminated = false; workers.push(this); }
    postMessage(job) { this.jobs.push(job); if (job.type === "catalog") queueMicrotask(() => this.onmessage({ data: { id: job.id, result: catalog } })); }
    terminate() { this.terminated = true; }
    reply(result) { const job = this.jobs.findLast(job => job.type === "solve"); this.onmessage({ data: { id: job.id, result } }); }
  }
  const window = {
    tibiapalWheelSnapshot: () => ({ ...current, grades: { ...current.grades } }),
    wodPlannerRefresh: () => true,
    addEventListener(type, callback) { listeners[type] = callback; },
    dispatchEvent(event) { calls.push(event.type); if (event.type === "tibiapal:wheel-grades") current.grades = event.detail; listeners[event.type]?.(event); },
  };
  class Event { constructor(type, values = {}) { this.type = type; Object.assign(this, values); } }
  vm.runInNewContext(script, { window, Worker, Event, CustomEvent: Event, MutationObserver: class { observe() {} }, document: {
    getElementById: id => nodes.get(id) ?? null,
    createElement: tag => new Element(tag), createTextNode: text => { const node = new Element("text"); node.textContent = text; return node; },
    addEventListener(type, callback) { ready.push(callback); },
  } });
  ready.forEach(callback => callback());
  const result = () => ({ feasible: true, optimal: true, code: "optimized-code", budget: 1000, spent: 1000, damageHealing: 30, vesselCount: 4, grades: { "supreme:5": 0 }, domains: [{ name: "Gift of Life", stage: 1 }], perks: [{ name: "Augmented Fierce Berserk", count: 2 }], dedication: [{ name: "Mitigation Multiplier", value: 127, format: "PercentWithTwoFloatingpoints" }] });
  async function open() { await nodes.get("wo-open").click(); await flush(); }
  return { nodes, workers, calls, open, result, current: () => current, changeCurrent: values => { current = { ...current, ...values }; } };
}

test("the optimizer loads only when opened and previews without changing the current wheel", async () => {
  const page = setup();
  assert.equal(page.workers.length, 0);
  await page.open();
  assert.equal(page.workers.length, 1);
  assert.equal(page.nodes.get("wo-generate").disabled, false);
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  assert.equal(page.nodes.get("wo-cancel").hidden, false);
  assert.equal(page.nodes.get("wo-dialog").open, true);
  assert.equal(page.nodes.get("wo-generating").hidden, false);
  assert.equal(page.nodes.get("wod-optimizer-form").hidden, true);
  assert.equal(page.nodes.get("wod-optimizer-form").attrs["aria-busy"], "true");
  const job = page.workers[0].jobs.findLast(job => job.type === "solve");
  page.workers[0].onmessage({ data: { id: job.id, progress: "Choosing and socketing gems…" } });
  assert.equal(page.nodes.get("wo-phase").textContent, "Choosing and socketing gems…");
  page.workers[0].reply(page.result()); await generated;
  assert.equal(page.nodes.get("wo-generating").hidden, true);
  assert.equal(page.nodes.get("wod-optimizer-form").attrs["aria-busy"], "false");
  assert.equal(page.nodes.get("wo-result").hidden, false);
  assert.equal(page.nodes.get("wo-result-title").textContent, "Optimized wheel");
  assert.match(page.nodes.get("wo-result-stats").textContent, /1.27%/);
  assert.equal(page.current().code, "original-code");
});

test("applying a generated wheel uses native import and restores the original gem grades", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply(page.result()); await generated;
  await page.nodes.get("wo-apply").click();
  assert.equal(page.current().code, "optimized-code");
  assert.equal(page.current().grades["supreme:5"], 0);
  assert.ok(page.calls.indexOf("native import") < page.calls.indexOf("tibiapal:wheel-grades"));
  assert.equal(page.nodes.get("wod-limitpoints").value, "1000");
  assert.equal(page.nodes.get("wo-result").hidden, true);
  assert.equal(page.nodes.get("wo-dialog").open, false);
  assert.equal(page.nodes.get("wo-open").focused, true);
  assert.equal(page.nodes.get("wo-open-label").textContent, "Edit optimization");
});

test("cancelling terminates the worker and keeps the original build", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  await page.nodes.get("wo-cancel").click(); await generated;
  assert.equal(page.workers[0].terminated, true);
  assert.equal(page.current().code, "original-code");
  assert.equal(page.nodes.get("wo-result").hidden, true);
  assert.equal(page.nodes.get("wo-generate").disabled, false);
  assert.equal(page.nodes.get("wo-generating").hidden, true);
  assert.equal(page.nodes.get("wo-dialog").open, true);
});

test("changes to gem grades while solving prevent a stale result from being applied", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.changeCurrent({ grades: { "supreme:5": 3 } });
  page.workers[0].reply(page.result()); await generated;
  assert.equal(page.nodes.get("wo-result").hidden, true);
  assert.match(page.nodes.get("wo-status").textContent, /planner changed/i);
  assert.equal(page.current().code, "original-code");
});

test("time-limited results are labeled separately from proven optima", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ ...page.result(), optimal: false }); await generated;
  assert.equal(page.nodes.get("wo-result-title").textContent, "Best wheel found");
  assert.match(page.nodes.get("wo-status").textContent, /time limit/);
});

test("infeasible requirements produce an explanation and no Apply action", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ feasible: false, reason: "Required perks do not fit." }); await generated;
  assert.equal(page.nodes.get("wo-result").hidden, true);
  assert.match(page.nodes.get("wo-status").textContent, /do not fit/);
  assert.equal(page.current().code, "original-code");
});

test("unaffordable Revelation targets show their missing progress instead of claiming success", async () => {
  const page = setup(); await page.open();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ ...page.result(), targetsMet: false, domains: [{ name: "Twin Bursts", stage: 2, target: 3, progress: 975, targetProgress: 1000 }] });
  await generated;
  assert.equal(page.nodes.get("wo-result").hidden, false);
  assert.equal(page.nodes.get("wo-result-title").textContent, "Closest wheel to your targets");
  assert.match(page.nodes.get("wo-status").textContent, /Twin Bursts/);
  assert.match(page.nodes.get("wo-status").textContent, /975 \/ 1,000/);
  assert.match(page.nodes.get("wo-result-domains").textContent, /target Stage III/);
  assert.equal(page.current().code, "original-code");
});

test("gem use can be disabled or switched to automatic all-gem mode", async () => {
  const page = setup({ configured: false }); await page.open();
  assert.equal(page.nodes.get("wo-use-gems").checked, false);
  assert.equal(page.nodes.get("wo-gem-controls").hidden, true);
  page.nodes.get("wo-use-gems").checked = true; await page.nodes.get("wo-use-gems").fire("change");
  assert.equal(page.nodes.get("wo-gem-controls").hidden, false);
  assert.equal(page.nodes.get("wo-gem-mode").value, "all");
  page.nodes.get("wo-gem-grade").value = "0";
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const input = page.workers[0].jobs.findLast(job => job.type === "solve").input;
  assert.equal(input.gemMode, "all"); assert.equal(input.gemGrade, 0);
  page.workers[0].reply({ ...page.result(), gems: [{ vessel: 3, quality: 2, mods: [{ kind: "supreme", id: 5, grade: 0, name: "Revelation Mastery Gift of Life", effect: "+150 Gift of Life" }] }], grades: { "basic:31": 0, "basic:0": 0, "supreme:5": 0 } });
  await generated;
  assert.match(page.nodes.get("wo-result-gems").textContent, /Revelation Mastery Gift of Life \[I\]/);
  await page.nodes.get("wo-apply").click();
  assert.equal(page.current().grades["basic:31"], 0);
  assert.equal(page.current().code, "optimized-code");
});

test("the owned-gem editor sends full modifiers and ownership quantities", async () => {
  const page = setup({ configured: false }); await page.open();
  page.nodes.get("wo-use-gems").checked = true;
  page.nodes.get("wo-gem-mode").value = "selected"; await page.nodes.get("wo-gem-mode").fire("change");
  assert.equal(page.nodes.get("wo-gem-editor").hidden, false);
  await page.nodes.get("wo-gem-add").click(); await page.nodes.get("wo-gem-add").click();
  assert.equal(page.nodes.get("wo-gem-pool").children.length, 1);
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const input = page.workers[0].jobs.findLast(job => job.type === "solve").input;
  assert.equal(input.gemMode, "selected"); assert.equal(input.gemPool.length, 1);
  const gem = input.gemPool[0];
  assert.equal(gem.quality, 2); assert.equal(gem.basic1, 31); assert.equal(gem.basic2, 0); assert.equal(gem.supreme, 5); assert.equal(gem.count, 2);
  page.workers[0].reply(page.result()); await generated;
});

test("disabled gem controls do not block generation and lower qualities hide inapplicable modifiers", async () => {
  const page = setup({ configured: false }); await page.open();
  page.nodes.get("wo-use-gems").checked = true; page.nodes.get("wo-gem-mode").value = "selected";
  page.nodes.get("wo-gem-quality").value = "0"; await page.nodes.get("wo-gem-quality").fire("change");
  assert.equal(page.nodes.get("wo-gem-basic2").disabled, true);
  assert.equal(page.nodes.get("wo-gem-supreme").disabled, true);
  page.nodes.get("wo-gem-count").value = "0";
  page.nodes.get("wo-use-gems").checked = false; await page.nodes.get("wo-use-gems").fire("change");
  assert.equal(page.nodes.get("wo-gem-count").disabled, true);
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  assert.equal(page.workers[0].jobs.findLast(job => job.type === "solve").input.gemMode, "none");
  page.workers[0].reply(page.result()); await generated;
});

test("existing configured gems default to preservation with their current grades", async () => {
  const page = setup({ configured: true }); await page.open();
  assert.equal(page.nodes.get("wo-use-gems").checked, true);
  assert.equal(page.nodes.get("wo-gem-mode").value, "current");
  assert.equal(page.nodes.get("wo-gem-grade").disabled, true);
});

test("each opening takes the planner's promotion-point limit, including after editing the budget", async () => {
  const page = setup();
  page.nodes.get("wod-limitpoints").value = "1300";
  await page.open();
  assert.equal(page.nodes.get("wo-budget").value, "1300");
  page.nodes.get("wo-budget").value = "1200";
  await page.nodes.get("wo-budget").fire("input");
  await page.nodes.get("wo-close").click();
  page.nodes.get("wod-limitpoints").value = "1600";
  await page.open();
  assert.equal(page.nodes.get("wo-budget").value, "1600");
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  assert.equal(page.workers[0].jobs.findLast(job => job.type === "solve").input.budget, 1600);
  page.workers[0].reply({ ...page.result(), budget: 1600 }); await generated;
  await page.nodes.get("wo-close").click();
  page.nodes.get("wod-limitpoints").value = "0";
  await page.open();
  assert.equal(page.nodes.get("wo-budget").value, "0");
  assert.equal(page.nodes.get("wo-result").hidden, true);
});

test("an empty planner limit leaves the editable optimizer budget in place", async () => {
  const page = setup(); await page.open();
  page.nodes.get("wo-budget").value = "1350";
  await page.nodes.get("wo-close").click();
  await page.open();
  assert.equal(page.nodes.get("wo-budget").value, "1350");
});

test("Apply closes the modal and reopening preserves perks, targets, goals, and selected gems", async () => {
  const page = setup({ configured: false }); await page.open();
  await page.nodes.get("wo-add").click();
  page.nodes.get("wo-objective").value = "health";
  page.nodes.get("wo-revelations").querySelectorAll("select")[1].value = "3";
  page.nodes.get("wo-use-gems").checked = true;
  page.nodes.get("wo-gem-mode").value = "selected";
  await page.nodes.get("wo-gem-mode").fire("change");
  await page.nodes.get("wo-gem-add").click();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply(page.result()); await generated;
  await page.nodes.get("wo-apply").click();
  assert.equal(page.nodes.get("wo-dialog").open, false);
  await page.open();
  assert.equal(page.nodes.get("wo-dialog").open, true);
  assert.equal(page.nodes.get("wo-objective").value, "health");
  assert.equal(page.nodes.get("wo-revelations").querySelectorAll("select")[1].value, "3");
  assert.equal(page.nodes.get("wo-goals").children.length, 1);
  assert.equal(page.nodes.get("wo-gem-pool").children.length, 1);
  assert.equal(page.nodes.get("wo-gem-mode").value, "selected");
  assert.equal(page.workers[0].jobs.filter(job => job.type === "catalog").length, 1);
});

for (const method of ["close button", "Escape", "backdrop"]) {
  test(`closing via ${method} cancels generation and retains settings for the next opening`, async () => {
    const page = setup(); await page.open();
    page.nodes.get("wo-objective").value = "mana";
    const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
    if (method === "close button") await page.nodes.get("wo-close").click();
    else if (method === "Escape") await page.nodes.get("wo-dialog").fire("cancel");
    else await page.nodes.get("wo-dialog").fire("click", { clientX: 0, clientY: 0 });
    await generated;
    assert.equal(page.nodes.get("wo-dialog").open, false);
    assert.equal(page.workers[0].terminated, true);
    assert.equal(page.nodes.get("wo-generating").hidden, true);
    assert.equal(page.current().code, "original-code");
    await page.open();
    assert.equal(page.nodes.get("wo-objective").value, "mana");
    assert.equal(page.nodes.get("wo-generate").disabled, false);
    assert.equal(page.nodes.get("wo-open").focused, true);
  });
}

test("clicking the dialog surface keeps it open", async () => {
  const page = setup(); await page.open();
  await page.nodes.get("wo-dialog").fire("click", { clientX: 200, clientY: 200 });
  assert.equal(page.nodes.get("wo-dialog").open, true);
});

test("generation replaces the form with a summary at the top and keeps result actions separate", async () => {
  const page = setup(); await page.open();
  page.nodes.get("wo-body").scrollTop = 850;
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  assert.equal(page.nodes.get("wo-body").scrollTop, 0);
  page.nodes.get("wo-body").scrollTop = 120;
  page.workers[0].reply(page.result()); await generated;
  assert.equal(page.nodes.get("wo-body").scrollTop, 0);
  assert.equal(page.nodes.get("wo-dialog").dataset.view, "result");
  assert.equal(page.nodes.get("wod-optimizer-form").hidden, true);
  assert.equal(page.nodes.get("wo-generating").hidden, true);
  assert.equal(page.nodes.get("wo-result").hidden, false);
  assert.equal(page.nodes.get("wo-config-actions").hidden, true);
  assert.equal(page.nodes.get("wo-result-actions").hidden, false);
  assert.equal(page.nodes.get("wo-result-title").focused, true);
  assert.equal(page.nodes.get("wo-result-summary").children.length, 4);
  assert.match(page.nodes.get("wo-result-summary").textContent, /1,000 \/ 1,000/);
  assert.match(page.nodes.get("wo-status").textContent, /Ready to apply/);
});

test("requirements and the current summary can be revisited without losing choices or regenerating", async () => {
  const page = setup(); await page.open();
  await page.nodes.get("wo-add").click();
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply(page.result()); await generated;
  page.nodes.get("wo-body").scrollTop = 300;
  await page.nodes.get("wo-edit").click();
  assert.equal(page.nodes.get("wo-body").scrollTop, 0);
  assert.equal(page.nodes.get("wo-dialog").dataset.view, "requirements");
  assert.equal(page.nodes.get("wod-optimizer-form").hidden, false);
  assert.equal(page.nodes.get("wo-review").hidden, false);
  assert.equal(page.nodes.get("wo-result-actions").hidden, true);
  assert.equal(page.nodes.get("wo-goals").children.length, 1);
  await page.nodes.get("wo-review").click();
  assert.equal(page.nodes.get("wo-dialog").dataset.view, "result");
  assert.equal(page.workers[0].jobs.filter(job => job.type === "solve").length, 1);
  assert.equal(page.current().code, "original-code");
});

test("editing requirements invalidates the previous summary and failed generation returns to the form", async () => {
  const page = setup(); await page.open();
  let generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply(page.result()); await generated;
  await page.nodes.get("wo-edit").click();
  page.nodes.get("wo-objective").value = "mana";
  await page.nodes.get("wod-optimizer-form").fire("change");
  assert.equal(page.nodes.get("wo-review").hidden, true);
  await page.nodes.get("wo-review").click();
  assert.equal(page.nodes.get("wo-dialog").dataset.view, "requirements");
  generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ feasible: false, reason: "Required perks do not fit." }); await generated;
  assert.equal(page.nodes.get("wo-dialog").dataset.view, "requirements");
  assert.equal(page.nodes.get("wod-optimizer-form").hidden, false);
  assert.equal(page.nodes.get("wo-config-actions").hidden, false);
  assert.equal(page.nodes.get("wo-result-actions").hidden, true);
  assert.match(page.nodes.get("wo-status").textContent, /do not fit/);
  assert.equal(page.nodes.get("wo-objective").value, "mana");
});
