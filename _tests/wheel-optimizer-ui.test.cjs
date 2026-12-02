const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const html = fs.readFileSync(path.join(__dirname, "../_includes/wheel-optimizer.html"), "utf8");
const script = fs.readFileSync(path.join(__dirname, "../scripts/wheel-optimizer.js"), "utf8");
const catalogs = require("../_data/wheel_optimizer.json");
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ hash = "", plannerReady = true } = {}) {
  const nodes = new Map(), ready = [], listeners = {}, workers = [], calls = [];
  let current = { initialized: plannerReady, vocation: "knight", code: plannerReady ? "original-code" : "", grades: { "supreme:5": 0 } };
  let onCodeChange;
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
    const node = new Element(match[1]);
    node.hidden = /\bhidden\b/.test(match[0]);
    node.disabled = /\bdisabled\b/.test(match[0]);
    nodes.set(match[2], node);
  }
  nodes.get("wo-catalog").textContent = JSON.stringify(catalogs);
  for (const id of ["wod-limitpoints", "wod-code", "wod-code-input", "wod-code-input-mobile", "wod-code-import", "wod-code-invalid"]) nodes.set(id, new Element());
  nodes.get("wo-budget").value = "1000"; nodes.get("wo-vessels").value = "0";
  nodes.get("wod-code-invalid").classes.add("hide");
  nodes.get("wod-code-import").addEventListener("click", () => {
    calls.push("native import");
    const code = nodes.get("wod-code-input").value;
    current = { ...current, vocation: code === "druid-code" ? "druid" : current.vocation, code, grades: {} };
  });
  class Worker {
    constructor() { this.jobs = []; this.terminated = false; workers.push(this); }
    postMessage(job) { this.jobs.push(job); }
    terminate() { this.terminated = true; }
    reply(result) { const job = this.jobs.findLast(job => job.type === "solve"); this.onmessage({ data: { id: job.id, result } }); }
  }
  const window = {
    location: new URL(`https://tibiapal.com/wheel-planner?code=original-code${hash}`),
    history: { replaceState(state, title, url) { window.location = url; } },
    tibiapalWheelSnapshot: () => ({ ...current, grades: { ...current.grades } }),
    addEventListener(type, callback) { listeners[type] = callback; },
    dispatchEvent(event) { calls.push(event.type); if (event.type === "tibiapal:wheel-grades") current.grades = event.detail; listeners[event.type]?.(event); },
  };
  class Event { constructor(type, values = {}) { this.type = type; Object.assign(this, values); } }
  class MutationObserver {
    constructor(callback) { onCodeChange = callback; }
    observe() {}
  }
  vm.runInNewContext(script, { window, URL, Worker, Event, CustomEvent: Event, MutationObserver, document: {
    getElementById: id => nodes.get(id) ?? null,
    createElement: tag => new Element(tag), createTextNode: text => { const node = new Element("text"); node.textContent = text; return node; },
    addEventListener(type, callback) { ready.push(callback); },
  } });
  ready.forEach(callback => callback());
  const result = () => ({ feasible: true, optimal: true, code: "optimized-code", budget: 1000, spent: 1000, damageHealing: 30, vesselCount: 4, grades: { "supreme:5": 0 }, domains: [{ name: "Gift of Life", stage: 1 }], perks: [{ name: "Augmented Fierce Berserk", count: 2 }], dedication: [{ name: "Mitigation Multiplier", value: 127, format: "PercentWithTwoFloatingpoints" }] });
  async function open() { await nodes.get("wo-open").click(); await flush(); }
  function choosePerk(id = 10) {
    const picker = nodes.get("wo-perk");
    picker.value = id;
    return picker.fire("change");
  }
  return { nodes, workers, calls, open, choosePerk, result, window, onCodeChange, current: () => current, changeCurrent: values => { current = { ...current, ...values }; } };
}

test("the optimizer opens with usable selectors and starts the worker only on Generate", async () => {
  const page = setup();
  assert.equal(page.workers.length, 0);
  await page.open();
  assert.equal(page.workers.length, 0);
  assert.equal(page.nodes.get("wo-generate").disabled, false);
  assert.equal(page.nodes.get("wo-perk").disabled, false);
  assert.equal(page.nodes.get("wo-allow-mastery").disabled, false);
  assert.equal(page.nodes.get("wo-revelations").querySelectorAll("select").length, 4);
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  assert.equal(page.workers.length, 1);
  assert.equal(page.nodes.get("wo-cancel").hidden, false);
  assert.equal(page.nodes.get("wo-dialog").open, true);
  assert.equal(page.nodes.get("wo-generating").hidden, false);
  assert.equal(page.nodes.get("wod-optimizer-form").hidden, true);
  assert.equal(page.nodes.get("wod-optimizer-form").attrs["aria-busy"], "true");
  const job = page.workers[0].jobs.findLast(job => job.type === "solve");
  assert.equal(job.input.objective, undefined);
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

test("the priority picker excludes skill boosts and leeches", async () => {
  const page = setup(); await page.open();
  const names = page.nodes.get("wo-perk").options.filter(option => option.value).map(option => option.textContent);
  assert.ok(names.includes("Augmented Fierce Berserk"));
  assert.ok(names.includes("Battle Instinct"));
  assert.ok(names.every(name => !/Skill Boost|Mana Leech|Life Leech/.test(name)));
});

test("choosing a perk adds it immediately and removing it restores the option", async () => {
  const page = setup(); await page.open();
  const picker = page.nodes.get("wo-perk");
  const goals = page.nodes.get("wo-goals");
  assert.equal(picker.value, "");
  await page.choosePerk(8);
  assert.equal(picker.value, "");
  const chosen = picker.options.find(option => option.value === "8");
  assert.equal(chosen.disabled, true);
  assert.equal(goals.children.length, 1);
  assert.match(goals.textContent, /Battle Instinct/);
  await goals.querySelectorAll("button")[0].click();
  assert.equal(chosen.disabled, false);
  assert.equal(goals.children.length, 0);
});

test("selected perks are implicitly required and only multi-tier perks show a Tier selector", async () => {
  const page = setup(); await page.open();
  const { nodes, workers } = page;
  await page.choosePerk();
  await page.choosePerk(8);

  const [augmented, single] = nodes.get("wo-goals").children;
  const [tier] = augmented.querySelectorAll("select");
  assert.equal(tier.attrs["aria-label"], "Tier for Augmented Fierce Berserk");
  assert.equal(augmented.querySelectorAll("label").length, 0);
  assert.deepEqual(tier.options.map(option => option.value), ["1", "2"]);
  assert.equal(single.querySelectorAll("select").length, 0);
  assert.equal(nodes.get("wo-goals").querySelectorAll("input").length, 0);
  assert.deepEqual(nodes.get("wo-goals").querySelectorAll("button").map(button => button.textContent), ["Remove", "Remove"]);
  tier.value = "2"; await tier.fire("change");

  const generated = nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const input = workers[0].jobs.findLast(job => job.type === "solve").input;
  assert.deepEqual(Array.from(input.goals, goal => ({ ...goal })), [{ id: 10, target: 2 }, { id: 8, target: 1 }]);
  workers[0].reply(page.result()); await generated;
});

test("Revelation targets are displayed in wheel order and submitted by native quadrant", async () => {
  const page = setup(); await page.open();
  const section = page.nodes.get("wo-revelations");
  const targets = section.querySelectorAll("select");
  assert.equal(section.querySelectorAll("label").length, 0);
  assert.deepEqual(targets.map(select => select.attrs["aria-label"]), ["Executioner's Throw", "Combat Mastery", "Gift of Life", "Avatar of Steel"]);
  assert.deepEqual(targets.map(select => select.dataset.quarter), [1, 2, 0, 3]);
  targets[0].value = "1";
  targets[1].value = "2";
  targets[2].value = "3";
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const [worker] = page.workers;
  assert.deepEqual(Array.from(worker.jobs.find(job => job.type === "solve").input.revelation), [3, 1, 2, 0]);
  worker.reply(page.result()); await generated;
});

test("switching vocation refreshes the requirements and changes the planner only on Apply", async () => {
  const page = setup(); await page.open();
  const { nodes, workers } = page;
  const vocation = nodes.get("wo-vocation");
  assert.equal(vocation.value, "knight");
  await page.choosePerk();
  nodes.get("wo-revelations").querySelectorAll("select")[0].value = "3";
  nodes.get("wo-budget").value = "1250";
  vocation.value = "druid";
  await vocation.fire("change");
  assert.equal(nodes.get("wo-goals").children.length, 0);
  assert.match(nodes.get("wo-revelations").textContent, /Avatar of Nature/);
  assert.match(nodes.get("wo-perk").textContent, /Augmented Strong Ice Wave/);
  assert.match(nodes.get("wo-mastery-counts").textContent, /Twin Bursts/);
  assert.doesNotMatch(nodes.get("wo-mastery-counts").textContent, /Combat Mastery/);
  assert.equal(page.current().vocation, "knight");

  const generated = nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const job = workers[0].jobs.findLast(job => job.type === "solve");
  assert.equal(job.input.vocation, "druid");
  assert.equal(job.input.code, undefined);
  assert.equal(job.input.grades, undefined);
  assert.equal(job.input.budget, 1250);
  assert.deepEqual(Array.from(job.input.revelation), [0, 0, 0, 0]);
  workers[0].reply({ ...page.result(), code: "druid-code", vocation: "druid", budget: 1250 }); await generated;
  assert.equal(page.current().code, "original-code");
  await nodes.get("wo-apply").click();
  assert.equal(page.current().vocation, "druid");
  await page.open();
  assert.equal(vocation.value, "druid");
  assert.equal(nodes.get("wo-allow-mastery").disabled, false);
});

test("switching vocations replaces the selectors immediately without starting a worker", async () => {
  const page = setup(); await page.open();
  const vocation = page.nodes.get("wo-vocation");
  vocation.value = "monk";
  await vocation.fire("change");
  assert.match(page.nodes.get("wo-perk").textContent, /Augmented Chained Penance/);
  vocation.value = "druid";
  await vocation.fire("change");
  assert.match(page.nodes.get("wo-perk").textContent, /Augmented Strong Ice Wave/);
  assert.equal(page.workers.length, 0);
  assert.equal(page.nodes.get("wo-generate").disabled, false);
});

test("the Optimizer link opens immediately but waits for the initial vocation before enabling selectors", async () => {
  const page = setup({ hash: "#Optimizer", plannerReady: false });
  assert.equal(page.nodes.get("wo-dialog").open, true);
  assert.equal(page.workers.length, 0);
  page.changeCurrent({ code: "initial-knight-code" });
  page.onCodeChange();
  page.window.dispatchEvent({ type: "tibiapal:wheel-ready" });
  assert.equal(page.nodes.get("wo-vocation").disabled, true);
  assert.equal(page.nodes.get("wo-perk").disabled, true);
  assert.equal(page.nodes.get("wo-vessels").disabled, true);
  assert.equal(page.nodes.get("wo-revelations").querySelectorAll("select").length, 0);
  page.changeCurrent({ initialized: true, vocation: "druid", code: "original-code" });
  page.window.dispatchEvent({ type: "tibiapal:wheel-initialized" });
  await flush();
  assert.equal(page.nodes.get("wo-vocation").value, "druid");
  assert.equal(page.nodes.get("wo-vessels").disabled, false);
  assert.match(page.nodes.get("wo-revelations").textContent, /Blessing of the Grove/);
  assert.equal(page.nodes.get("wo-generate").disabled, false);
  await page.nodes.get("wo-close").click();
  assert.equal(page.window.location.search, "?code=original-code");
  assert.equal(page.window.location.hash, "");
  page.window.location.hash = "#optimizer";
  page.window.dispatchEvent({ type: "hashchange" });
  assert.equal(page.nodes.get("wo-dialog").open, true);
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

test("applying a wheel prefills unfinished greater gems after import", async () => {
  const page = setup(); await page.open();
  const pendingGems = [{ id: 2, basic1: 31, basic2: 0 }];
  let prefilled;
  page.window.addEventListener("tibiapal:wheel-prefill-gems", event => { prefilled = event.detail; });
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ ...page.result(), pendingGems }); await generated;
  assert.match(page.nodes.get("wo-result-gems").textContent, /Vessel 3 \(Greater\).*Hit Points and Physical Resistance prefilled/);
  assert.equal(prefilled, undefined);
  await page.nodes.get("wo-apply").click();
  assert.deepEqual(prefilled, pendingGems);
  assert.ok(page.calls.indexOf("native import") < page.calls.indexOf("tibiapal:wheel-prefill-gems"));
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

test("an insufficient budget highlights the required minimum and raises the planner limit only on Apply", async () => {
  const page = setup(); await page.open();
  page.nodes.get("wo-budget").value = "1300";
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply({ ...page.result(), requestedBudget: 1300, budget: 1325, spent: 1325, domains: [{ name: "Twin Bursts", stage: 3, target: 3, progress: 1000 }] });
  await generated;
  assert.equal(page.nodes.get("wo-result").hidden, false);
  assert.equal(page.nodes.get("wo-result-title").textContent, "Minimum-point wheel");
  const warning = page.nodes.get("wo-budget-warning");
  assert.equal(warning.hidden, false);
  assert.match(warning.textContent, /Insufficient promotion points. You entered 1,300/);
  assert.match(warning.textContent, /at least 1,325 points \(25 more\)/);
  assert.match(page.nodes.get("wo-result-summary").textContent, /Minimum promotion points1,325/);
  assert.match(page.nodes.get("wo-result-domains").textContent, /Twin Bursts: Stage III/);
  assert.equal(page.current().code, "original-code");
  assert.equal(page.nodes.get("wod-limitpoints").value, "");
  await page.nodes.get("wo-apply").click();
  assert.equal(page.nodes.get("wod-limitpoints").value, "1325");
});

test("Revelation Mastery sends the chosen grade and quantity for each entered gem", async () => {
  const page = setup(); await page.open();
  const { nodes, workers } = page;
  const checkbox = nodes.get("wo-allow-mastery");
  const selections = nodes.get("wo-mastery-counts").children.map(field => field.querySelectorAll("select"));
  const counts = selections.map(([count]) => count);
  const grades = selections.map(([, grade]) => grade);
  assert.equal(checkbox.checked, false);
  assert.equal(nodes.get("wo-mastery-inventory").hidden, true);
  assert.ok(counts.every(count => count.value === "0" && count.disabled));
  assert.deepEqual(counts[0].options.map(option => option.value), ["0", "1", "2", "3", "4"]);
  assert.ok(grades.every(grade => grade.value === "3" && grade.disabled));
  assert.deepEqual(grades[0].options.map(option => option.textContent), ["I", "II", "III", "IV"]);
  checkbox.checked = true; await checkbox.fire("change");
  assert.equal(nodes.get("wo-mastery-inventory").hidden, false);
  assert.ok(counts.every(count => !count.disabled));
  assert.ok(grades.every(grade => !grade.disabled));
  counts[0].value = "2";
  grades[0].value = "0";
  counts[2].value = "1";
  nodes.get("wo-vessels").value = "3";
  const generated = nodes.get("wod-optimizer-form").fire("submit"); await flush();
  const input = workers[0].jobs.findLast(job => job.type === "solve").input;
  assert.equal(input.gemMode, "mastery");
  assert.equal(input.minVessels, 3);
  assert.deepEqual(Array.from(input.masteryGems, gem => [gem.id, gem.count, gem.grade]), [[22, 2, 0], [5, 1, 3]]);
  assert.equal(input.gemGrade, undefined);
  workers[0].reply({ ...page.result(), gems: [{ vessel: 3, quality: 2, mods: [{ kind: "supreme", id: 22, grade: 0, name: "Revelation Mastery Executioner's Throw", effect: "+150 Executioner's Throw" }] }], grades: { "supreme:22": 0 } });
  await generated;
  assert.match(nodes.get("wo-result-gems").textContent, /Revelation Mastery Executioner's Throw \[I\]/);
  await nodes.get("wo-apply").click();
  assert.equal(page.current().grades["supreme:22"], 0);
});

test("an empty or disabled mastery inventory sends no mastery gems", async () => {
  const page = setup(); await page.open();
  const checkbox = page.nodes.get("wo-allow-mastery");
  checkbox.checked = true; await checkbox.fire("change");
  const form = page.nodes.get("wod-optimizer-form");
  let generated = form.fire("submit"); await flush();
  const [worker] = page.workers;
  assert.equal(worker.jobs.findLast(job => job.type === "solve").input.masteryGems.length, 0);
  worker.reply(page.result()); await generated;
  await page.nodes.get("wo-edit").click();
  const [count] = page.nodes.get("wo-mastery-counts").children[0].querySelectorAll("select");
  count.value = "2";
  checkbox.checked = false; await checkbox.fire("change");
  assert.equal(count.disabled, true);
  generated = form.fire("submit"); await flush();
  assert.equal(worker.jobs.findLast(job => job.type === "solve").input.masteryGems.length, 0);
  worker.reply(page.result()); await generated;
});

test("the mouse wheel adjusts an enabled mastery quantity between zero and four", async () => {
  const page = setup(); await page.open();
  const [count] = page.nodes.get("wo-mastery-counts").children[0].querySelectorAll("select");
  let prevented = 0;
  const scroll = (deltaY, ctrlKey = false) => count.fire("wheel", { deltaY, ctrlKey, preventDefault: () => { prevented++; } });
  await scroll(-100);
  assert.equal(count.value, "0");
  assert.equal(prevented, 0);

  const checkbox = page.nodes.get("wo-allow-mastery");
  checkbox.checked = true; await checkbox.fire("change");
  await scroll(-100);
  assert.equal(count.value, "1");
  await scroll(-100, true);
  assert.equal(count.value, "1");
  for (let i = 0; i < 4; i++) await scroll(-100);
  assert.equal(count.value, "4");
  for (let i = 0; i < 5; i++) await scroll(100);
  assert.equal(count.value, "0");
  assert.equal(prevented, 10);
  assert.deepEqual(page.calls, Array(8).fill("input"));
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

test("Apply closes the modal and reopening preserves perks, targets, vessel minimum, and selected gems", async () => {
  const page = setup(); await page.open();
  await page.choosePerk();
  page.nodes.get("wo-vessels").value = "2";
  page.nodes.get("wo-revelations").querySelectorAll("select")[1].value = "3";
  page.nodes.get("wo-allow-mastery").checked = true;
  await page.nodes.get("wo-allow-mastery").fire("change");
  const [count, grade] = page.nodes.get("wo-mastery-counts").children[0].querySelectorAll("select");
  count.value = "1";
  grade.value = "2";
  const generated = page.nodes.get("wod-optimizer-form").fire("submit"); await flush();
  page.workers[0].reply(page.result()); await generated;
  await page.nodes.get("wo-apply").click();
  assert.equal(page.nodes.get("wo-dialog").open, false);
  await page.open();
  assert.equal(page.nodes.get("wo-dialog").open, true);
  assert.equal(page.nodes.get("wo-vessels").value, "2");
  assert.equal(page.nodes.get("wo-revelations").querySelectorAll("select")[1].value, "3");
  assert.equal(page.nodes.get("wo-goals").children.length, 1);
  assert.deepEqual(page.nodes.get("wo-mastery-counts").children[0].querySelectorAll("select").map(select => select.value), ["1", "2"]);
  assert.equal(page.nodes.get("wo-mastery-inventory").hidden, false);
  assert.equal(page.workers[0].jobs.length, 1);
});

for (const method of ["close button", "Escape", "backdrop"]) {
  test(`closing via ${method} cancels generation and retains settings for the next opening`, async () => {
    const page = setup(); await page.open();
    page.nodes.get("wo-vessels").value = "3";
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
    assert.equal(page.nodes.get("wo-vessels").value, "3");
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
  assert.equal(page.nodes.get("wo-budget-warning").hidden, true);
  assert.equal(page.nodes.get("wo-result-summary").children.length, 4);
  assert.equal(page.nodes.get("wo-result-summary").children[1].children[1].textContent, "+30");
  assert.match(page.nodes.get("wo-result-summary").textContent, /1,000 \/ 1,000/);
  assert.match(page.nodes.get("wo-status").textContent, /Ready to apply/);
});

test("requirements and the current summary can be revisited without losing choices or regenerating", async () => {
  const page = setup(); await page.open();
  await page.choosePerk();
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
  page.nodes.get("wo-vessels").value = "3";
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
  assert.equal(page.nodes.get("wo-vessels").value, "3");
});
