const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");

test("the browser worker loads local assets lazily and runs the real native engine and WASM solver", async () => {
  const messages = [], fetched = [];
  const workerUrl = "https://tibiapal.test/scripts/wheel-optimizer-worker.js";
  const context = vm.createContext({
    console, URL, TextDecoder, TextEncoder, performance, setTimeout, clearTimeout,
    WorkerGlobalScope: class WorkerGlobalScope {}, location: { href: workerUrl },
    postMessage: message => messages.push(JSON.parse(JSON.stringify(message))),
    fetch: async address => {
      const url = new URL(address);
      assert.equal(url.origin, "https://tibiapal.test");
      fetched.push(url.pathname);
      const file = path.join(root, url.pathname);
      return new Response(fs.readFileSync(file), { headers: { "Content-Type": file.endsWith(".wasm") ? "application/wasm" : "application/json" } });
    },
  });
  context.self = context;
  context.importScripts = (...addresses) => addresses.forEach(address => {
    const url = new URL(address, workerUrl);
    const file = path.join(root, url.pathname);
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  });
  vm.runInContext(fs.readFileSync(path.join(root, "scripts/wheel-optimizer-worker.js"), "utf8"), context);
  assert.equal(fetched.some(file => file.endsWith(".wasm")), false);
  await context.onmessage({ data: { id: 2, type: "solve", input: { vocation: "knight", budget: 17 } } });
  const result = messages.find(message => message.id === 2 && !message.progress);
  assert.equal(result.error, undefined);
  assert.equal(result.result.feasible, true);
  assert.equal(result.result.optimal, true);
  assert.equal(result.result.spent, 17);
  assert.match(result.result.code, /^K1/);
  assert.ok(fetched.includes("/scripts/optimizer-assets/highs.wasm"));
  assert.ok(messages.some(message => message.id === 2 && message.progress === "Optimizing damage…"));
  await context.onmessage({ data: { id: 3, type: "solve", input: {
    vocation: "druid", budget: 1300, minVessels: 3, revelation: [0, 0, 3, 0], goals: [{ id: 28, target: 1, required: true }],
    gemMode: "mastery", masteryGems: [{ id: 75, count: 1, grade: 1 }],
  } } });
  const withGems = messages.find(message => message.id === 3 && !message.progress);
  assert.equal(withGems.error, undefined);
  assert.equal(withGems.result.feasible, true);
  assert.equal(withGems.result.requestedBudget, undefined);
  assert.equal(withGems.result.domains.find(domain => domain.name === "Twin Bursts").stage, 3);
  assert.ok(withGems.result.vesselCount >= 3);
  const greater = withGems.result.gems.filter(gem => gem.quality === 2);
  assert.equal(greater.length, 1);
  assert.deepEqual(greater[0].mods.map(mod => mod.id), [31, 0, 75]);
  assert.deepEqual(withGems.result.pendingGems, [2, 4, 6, 7]
    .filter(id => id < withGems.result.vesselCount && id + 1 !== greater[0].vessel)
    .map(id => ({ id, basic1: 31, basic2: 0 })));
  assert.ok(withGems.result.gems.some(gem => gem.quality === 0));
  assert.ok(withGems.result.gems.some(gem => gem.quality === 1));
  assert.ok(withGems.result.gems.every(gem => gem.mods.every(mod => mod.grade === (mod.kind === "supreme" ? 1 : 3))));
  assert.match(greater[0].mods.find(mod => mod.kind === "supreme").effect, /165 Twin Bursts/);
});
