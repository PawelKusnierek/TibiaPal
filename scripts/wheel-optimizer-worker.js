/* Run native wheel validation and the integer solver away from the UI thread. */
importScripts("wod-assets/skillgrid.js?v=20261130-1", "wheel-optimizer-gems.js?v=20261202-4", "wheel-optimizer-core.js?v=20261219-1");
const engineReady = createModule();
const stringsReady = fetch(new URL("../data/wheel-planner/SkillwheelStringsJsonLibrary.json?v=20261130-1", self.location.href)).then(response => {
  if (!response.ok) throw new Error("Wheel data could not be loaded. Please try again.");
  return response.json();
});
let solverReady;
const phaseLabels = {
  "minimum points": "Finding the minimum promotion points",
  "skill boosts": "Unlocking skill boosts",
  "gem placement": "Choosing and socketing gems",
  "points used": "Allocating remaining points",
  "slice arrangement": "Refining slice allocation",
};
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
    if (type !== "solve") throw new Error("Unsupported optimizer request.");
    const [engine, strings] = await Promise.all([engineReady, stringsReady]);
    const result = TibiaPalWheelOptimizer.solve(engine, await solver(), strings, input, phase => {
      const label = phaseLabels[phase] ?? `Optimizing ${phase}`;
      self.postMessage({ id, progress: label + "…" });
    });
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message || "The optimizer could not finish. Please try again." });
  }
};
