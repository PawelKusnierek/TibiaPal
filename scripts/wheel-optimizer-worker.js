/* Run native wheel validation and the integer solver away from the UI thread. */
importScripts("wod-assets/skillgrid.js?v=20261130-1", "wheel-optimizer-gems.js?v=20261201-1", "wheel-optimizer-core.js?v=20261201-3");
const engineReady = createModule();
const stringsReady = fetch(new URL("../data/wheel-planner/SkillwheelStringsJsonLibrary.json?v=20261130-1", self.location.href)).then(response => {
  if (!response.ok) throw new Error("Wheel data could not be loaded. Please try again.");
  return response.json();
});
let solverReady;
function solver() {
  if (!solverReady) {
    importScripts("optimizer-assets/highs.js");
    solverReady = Module({ locateFile: name => new URL("optimizer-assets/" + name, self.location.href).href });
  }
  return solverReady;
}
self.onmessage = async event => {
  const { id, type, input } = event.data;
  try {
    const [engine, strings] = await Promise.all([engineReady, stringsReady]);
    let result;
    if (type === "catalog") {
      const { perks, corners, gemOptions, gems } = TibiaPalWheelOptimizer.inspect(engine, strings, input.vocation, input.code);
      result = { perks, corners, gemOptions, hasConfiguredGems: gems.some(gem => gem.hasGem) };
    } else if (type === "solve") {
      result = TibiaPalWheelOptimizer.solve(engine, await solver(), strings, input, phase => {
        const label = phase.startsWith("perk ") ? "Checking perk priorities" : phase.startsWith("Revelation: ") ? "Prioritizing " + phase.slice(12) : phase === "unselected Revelation perks" ? "Avoiding unselected Revelation perks" : phase === "gem placement" ? "Choosing and socketing gems" : phase === "points used" ? "Allocating remaining points" : "Optimizing " + phase;
        self.postMessage({ id, progress: label + "…" });
      });
    } else throw new Error("Unsupported optimizer request.");
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message || "The optimizer could not finish. Please try again." });
  }
};
