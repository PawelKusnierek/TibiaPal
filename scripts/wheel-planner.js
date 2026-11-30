/* Host integration for CipSoft's Winter Update 2026 planner. */
(function (root) {
  "use strict";
  const PREVIEW_PREFIX = "TPW26_";
  const VOCATIONS = ["knight", "paladin", "sorcerer", "druid", "monk"];
  const QUALITIES = [0, 1, 2, 0, 2, 1, 2, 2];
  const PREVIEW_MODS = {
    knight: [94, 95, 96, null], paladin: [98, 99, 100, 101],
    sorcerer: [102, 103, 104, 105], druid: [106, 107, 108, 109], monk: [110, 111, 112, 113],
  };
  function modId(vocation, value) {
    if (Number.isInteger(value)) return value;
    if (value === "chain:chivalrous-challenge" && vocation === "knight") return 97;
    const match = String(value).match(/^new:([01]):([12])$/);
    return match ? PREVIEW_MODS[vocation][Number(match[1]) * 2 + Number(match[2]) - 1] : null;
  }
  function read(vector) {
    try { return Array.from({ length: vector.size() }, (_, index) => vector.get(index)); }
    finally { vector.delete?.(); }
  }
  // Convert old TibiaPal preview links through the official engine's K0 migration.
  // Validation happens on a separate planner so rejected links cannot damage a build.
  function upgradePreview(engine, planner, code) {
    const raw = code.slice(PREVIEW_PREFIX.length).replaceAll("-", "+").replaceAll("_", "/");
    const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(raw), char => char.charCodeAt(0))));
    if (data.version !== 1 || !VOCATIONS.includes(data.vocation) || typeof data.points !== "string" || !Array.isArray(data.gems) || data.gems.length !== 8 || !data.grades || typeof data.grades !== "object" || Array.isArray(data.grades)) throw new Error("Invalid preview build.");
    if (data.budget !== null && (!Number.isInteger(data.budget) || data.budget < 0 || data.budget > 99999)) throw new Error("Invalid point limit.");
    const candidate = new engine.SkillwheelPlanner(engine.EActiveVocation.Knight);
    try {
      if (candidate.updateByCode(data.points) < 0 || candidate.getVocation() !== engine.EActiveVocation[data.vocation[0].toUpperCase() + data.vocation.slice(1)]) throw new Error("Invalid preview points.");
      const basic = method => read(candidate[method]()).map(mod => { mod.effects?.delete(); return mod.id; });
      const allowed = [basic("getAvailableBasicModsPos1"), basic("getAvailableBasicModsPos2"), read(candidate.getAvailableSupremeMods())];
      data.gems.forEach((gem, vessel) => {
        if (gem === null) return;
        if (!gem || !Array.isArray(gem.mods) || gem.mods.length !== QUALITIES[vessel] + 1) throw new Error("Invalid preview gem.");
        gem.mods.forEach((value, slot) => {
          if (value === null) return;
          const id = slot === 2 ? modId(data.vocation, value) : value;
          // The preview offered a critical mod for a healing spell; it did not ship.
          if (slot === 2 && data.vocation === "knight" && value === "new:1:2") return;
          if (!allowed[slot].includes(id)) throw new Error("Invalid preview mod.");
          candidate.onModChange(slot + 1, id, vessel);
        });
      });
      const grades = {};
      for (const [key, grade] of Object.entries(data.grades)) {
        const match = key.match(/^(basic|supreme):(.+)$/);
        if (!match || !Number.isInteger(grade) || grade < 0 || grade > 3) throw new Error("Invalid preview grade.");
        const value = /^\d+$/.test(match[2]) ? Number(match[2]) : match[2];
        const id = match[1] === "supreme" ? modId(data.vocation, value) : value;
        if (data.vocation === "knight" && value === "new:1:2") continue;
        if (!(match[1] === "supreme" ? allowed[2] : [...allowed[0], ...allowed[1]]).includes(id)) throw new Error("Invalid preview grade.");
        grades[`${match[1]}:${id}`] = grade;
      }
      planner.updateByCode(candidate.getCode());
      return { grades, budget: data.budget };
    } finally { candidate.delete(); }
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { upgradePreview, QUALITIES, VOCATIONS };
    return;
  }
  root.wodPlannerInitialCode = () => {
    const query = new URLSearchParams(location.search);
    return query.get("winter") || query.get("code");
  };
  root.wodPlannerSyncUrl = code => {
    const url = new URL(location.href);
    url.searchParams.delete("subtopic");
    url.searchParams.delete("winter");
    url.searchParams.set("code", code);
    history.replaceState(null, "", url);
  };
  const create = root.createModule;
  root.createModule = async (...args) => {
    const engine = await create(...args);
    const prototype = engine.SkillwheelPlanner.prototype;
    const update = prototype.updateByCode;
    prototype.updateByCode = function (code) {
      if (!String(code).startsWith(PREVIEW_PREFIX)) return update.call(this, code);
      try {
        // Avoid recursively invoking this compatibility wrapper for the candidate.
        const result = upgradePreview(engine, this, code);
        root.dispatchEvent(new CustomEvent("tibiapal:wheel-grades", { detail: result.grades }));
        const input = document.getElementById("wod-limitpoints");
        if (input) { input.value = result.budget ?? ""; input.dispatchEvent(new Event("input", { bubbles: true })); }
        return 0; // Let the native planner show its older-configuration notice.
      } catch { return -1; }
    };
    return engine;
  };
})(typeof window === "undefined" ? globalThis : window);
