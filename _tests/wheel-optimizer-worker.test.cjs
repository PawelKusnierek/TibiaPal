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
  await context.onmessage({ data: { id: 1, type: "catalog", input: { vocation: "knight" } } });
  const catalog = messages.find(message => message.id === 1);
  assert.equal(catalog.error, undefined);
  assert.ok(catalog.result.perks.length > 0);
  assert.equal(catalog.result.corners.length, 4);
  assert.ok(catalog.result.gemOptions.basic1.length > 0);
  assert.ok(catalog.result.gemOptions.supreme.some(mod => mod.mastery));
  assert.equal(fetched.some(file => file.endsWith(".wasm")), false);
  await context.onmessage({ data: { id: 2, type: "solve", input: { vocation: "knight", budget: 17, objective: "health" } } });
  const result = messages.find(message => message.id === 2 && !message.progress);
  assert.equal(result.error, undefined);
  assert.equal(result.result.feasible, true);
  assert.equal(result.result.optimal, true);
  assert.equal(result.result.spent, 17);
  assert.match(result.result.code, /^K1/);
  assert.ok(fetched.includes("/scripts/optimizer-assets/highs.wasm"));
  assert.ok(messages.some(message => message.id === 2 && message.progress));
  await context.onmessage({ data: { id: 3, type: "solve", input: { vocation: "knight", budget: 200, objective: "health", gemMode: "all", gemGrade: 3 } } });
  const withGems = messages.find(message => message.id === 3 && !message.progress);
  assert.equal(withGems.error, undefined);
  assert.equal(withGems.result.feasible, true);
  assert.ok(withGems.result.gems.length > 0);
});
