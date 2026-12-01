(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", () => {
    const panel = document.getElementById("wo-dialog");
    if (!panel) return;
    const $ = id => document.getElementById(id);
    const form = $("wod-optimizer-form");
    let worker = null, sequence = 0, search = 0, catalog = null, catalogVocation = "", running = false, result = null, resultSnapshot = "";
    const requests = new Map();
    const goals = [];
    const gemPool = [];
    const qualities = ["Lesser", "Regular", "Greater"];
    const grades = ["I", "II", "III", "IV"];
    const roman = ["Not a target", "Stage I", "Stage II", "Stage III"];
    const snapshot = () => window.tibiapalWheelSnapshot?.();
    const fingerprint = () => JSON.stringify(snapshot());
    const option = (value, label) => { const node = document.createElement("option"); node.value = value; node.textContent = label; return node; };
    function status(message) {
      $("wo-status").textContent = message;
      if (running) $("wo-phase").textContent = message;
    }
    function stopWorker() {
      search++;
      worker?.terminate(); worker = null;
      for (const request of requests.values()) request.reject(new Error("Search cancelled."));
      requests.clear();
    }
    function request(type, input) {
      if (!worker) {
        worker = new Worker("/scripts/wheel-optimizer-worker.js?v=20261201-3");
        worker.onmessage = event => {
          const message = event.data, pending = requests.get(message.id);
          if (!pending) return;
          if (message.progress) { status(message.progress); return; }
          requests.delete(message.id);
          message.error ? pending.reject(new Error(message.error)) : pending.resolve(message.result);
        };
        worker.onerror = () => {
          for (const pending of requests.values()) pending.reject(new Error("The optimizer could not load. Check your connection and try again."));
          requests.clear(); worker?.terminate(); worker = null;
        };
      }
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        requests.set(id, { resolve, reject });
        worker.postMessage({ id, type, input });
      });
    }
    function showView(view, focus = false) {
      const changed = panel.dataset.view !== view;
      panel.dataset.view = view;
      form.hidden = view !== "requirements";
      $("wo-generating").hidden = view !== "generating";
      $("wo-result").hidden = view !== "result";
      $("wo-config-actions").hidden = view === "result";
      $("wo-result-actions").hidden = view !== "result";
      $("wo-review").hidden = !result || view !== "requirements";
      $("wo-subtitle").textContent = view === "result" ? "Review your generated build before applying it." : view === "generating" ? "Finding a build for your points and priorities…" : "Your points. Your priorities. Your build.";
      if (changed) $("wo-body").scrollTop = 0;
      if (focus && panel.open) $(view === "result" ? "wo-result-title" : "wo-budget").focus({ preventScroll: true });
    }
    function busy(value) {
      running = value;
      $("wo-generate").disabled = value || !catalog;
      $("wo-generate").textContent = value ? "Generating…" : "Generate wheel";
      $("wo-cancel").hidden = !value;
      form.setAttribute("aria-busy", String(value));
      if (value) showView("generating");
      else if (panel.dataset.view === "generating") showView("requirements", true);
    }
    function invalidate() {
      const hadResult = Boolean(result);
      result = null; $("wo-result").hidden = true;
      $("wo-review").hidden = true;
      if (panel.dataset.view === "result") showView("requirements", true);
      if (running) { stopWorker(); busy(false); status("Settings changed. Generate a new wheel."); }
      else if (hadResult) status("Generate a new wheel to reflect your changes.");
    }
    function button(text, label, action) {
      const node = document.createElement("button");
      node.type = "button"; node.textContent = text; node.setAttribute("aria-label", label);
      node.addEventListener("click", action);
      return node;
    }
    function renderGoals() {
      $("wo-goals").replaceChildren(...goals.map((goal, index) => {
        const perk = catalog.perks.find(perk => perk.id === goal.id);
        const row = document.createElement("li"); row.className = "wo-goal";
        const name = document.createElement("strong"); name.textContent = perk.name;
        const countLabel = document.createElement("label"); countLabel.textContent = "Unlocks ";
        const count = document.createElement("select"); count.setAttribute("aria-label", `Unlock count for ${perk.name}`);
        count.replaceChildren(...Array.from({ length: perk.max }, (_, i) => option(i + 1, String(i + 1)))); count.value = goal.target;
        count.addEventListener("change", () => { goal.target = Number(count.value); invalidate(); });
        countLabel.append(count);
        const required = document.createElement("label"); required.className = "wo-required";
        const check = document.createElement("input"); check.type = "checkbox"; check.checked = goal.required;
        check.addEventListener("change", () => { goal.required = check.checked; invalidate(); });
        required.append(check, document.createTextNode("Required"));
        const up = button("↑", `Move ${perk.name} up`, () => { [goals[index - 1], goals[index]] = [goals[index], goals[index - 1]]; invalidate(); renderGoals(); }); up.disabled = index === 0;
        const down = button("↓", `Move ${perk.name} down`, () => { [goals[index], goals[index + 1]] = [goals[index + 1], goals[index]]; invalidate(); renderGoals(); }); down.disabled = index === goals.length - 1;
        const remove = button("Remove", `Remove ${perk.name}`, () => { goals.splice(index, 1); invalidate(); renderGoals(); });
        const actions = document.createElement("div"); actions.className = "wo-goal-actions"; actions.append(up, down, remove);
        row.append(name, countLabel, required, actions);
        return row;
      }));
    }
    function gemLabel(kind, mod) {
      const grade = Number($("wo-gem-grade").value || 3);
      if (kind === "supreme") return `${mod.name} — ${mod.effects[grade]}`;
      return `${mod.name} — ${mod.effects.map(effect => `${effect.values[grade] > 0 ? "+" : ""}${effect.values[grade]}${effect.format.includes("Percent") ? "%" : ""}`).join(" / ")}`;
    }
    function syncGemControls() {
      const enabled = $("wo-use-gems").checked;
      const mode = $("wo-gem-mode").value;
      const selected = enabled && mode === "selected";
      const quality = Number($("wo-gem-quality").value);
      $("wo-gem-controls").hidden = !enabled;
      $("wo-gem-editor").hidden = !selected;
      $("wo-gem-mode").disabled = !enabled;
      $("wo-gem-grade").disabled = !enabled || mode === "current";
      for (const id of ["wo-gem-quality", "wo-gem-basic1", "wo-gem-count", "wo-gem-add"]) $(id).disabled = !selected;
      $("wo-gem-basic2").disabled = !selected || quality < 1;
      $("wo-gem-supreme").disabled = !selected || quality < 2;
      $("wo-gem-basic2-field").hidden = quality < 1;
      $("wo-gem-supreme-field").hidden = quality < 2;
      $("wo-gem-pool").querySelectorAll("input").forEach(input => { input.disabled = !selected; });
      $("wo-gem-help").textContent = mode === "current" ? "Keeps the planner's configured gems and their modifier grades." : mode === "selected" ? "Only the gems and quantities listed below are available. The selected grade applies to all of their modifiers." : "Assumes every compatible gem is available at the selected grade. The optimizer chooses modifiers and vessels to suit your targets.";
    }
    function renderGemEditor(reset = false) {
      for (const kind of ["basic1", "basic2", "supreme"]) {
        const select = $("wo-gem-" + kind);
        const options = catalog?.gemOptions?.[kind] ?? [];
        const previous = select.value;
        const preferred = kind === "basic1" ? options.find(mod => mod.effects.length === 1 && mod.effects[0].id === 10) : kind === "basic2" ? options.find(mod => mod.id === 0) : options.find(mod => mod.mastery);
        select.replaceChildren(...options.map(mod => option(mod.id, gemLabel(kind, mod))));
        select.value = !reset && options.some(mod => String(mod.id) === previous) ? previous : String((preferred ?? options[0])?.id ?? "");
      }
      syncGemControls();
    }
    function renderGemPool() {
      $("wo-gem-pool").replaceChildren(...gemPool.map((gem, index) => {
        const row = document.createElement("li"); row.className = "wo-goal wo-gem-row";
        const name = document.createElement("span");
        const parts = [["basic1", gem.basic1], ["basic2", gem.basic2], ["supreme", gem.supreme]].filter(([, id]) => id >= 0);
        name.textContent = `${qualities[gem.quality]} · Grade ${grades[Number($("wo-gem-grade").value || 3)]} — ${parts.map(([kind, id]) => catalog.gemOptions[kind].find(mod => mod.id === id)?.name).join("; ")}`;
        const label = document.createElement("label"); label.textContent = "Quantity";
        const count = document.createElement("input"); count.type = "number"; count.min = "1"; count.max = "8"; count.step = "1"; count.value = gem.count;
        count.addEventListener("input", () => { gem.count = Number(count.value); invalidate(); });
        label.append(count);
        const remove = button("Remove", `Remove ${qualities[gem.quality].toLowerCase()} gem`, () => { gemPool.splice(index, 1); invalidate(); renderGemPool(); });
        row.append(name, label, remove); return row;
      }));
      syncGemControls();
    }
    async function loadCatalog() {
      const current = snapshot();
      if (!current?.code || !window.wodPlannerRefresh?.()) { status("The wheel planner is loading. Try opening the optimizer again in a moment."); return; }
      if (catalog && catalogVocation === current.vocation) return;
      invalidate(); catalog = null; catalogVocation = current.vocation;
      $("wo-generate").disabled = true; $("wo-add").disabled = true; $("wo-perk").disabled = true;
      status("Loading vocation perks…");
      try {
        const next = await request("catalog", current);
        if (snapshot()?.vocation !== current.vocation) return;
        catalog = next; goals.length = 0; renderGoals();
        gemPool.length = 0;
        $("wo-use-gems").checked = Boolean(catalog.hasConfiguredGems);
        $("wo-gem-mode").value = catalog.hasConfiguredGems ? "current" : "all";
        renderGemEditor(true); renderGemPool();
        $("wo-perk").replaceChildren(...catalog.perks.map(perk => option(perk.id, perk.name)));
        $("wo-perk").disabled = false; $("wo-add").disabled = false; $("wo-generate").disabled = false;
        $("wo-revelations").replaceChildren(...catalog.corners.map(corner => {
          const label = document.createElement("label"); label.textContent = corner.name;
          const select = document.createElement("select"); select.dataset.quarter = corner.quarter;
          select.replaceChildren(...roman.map((text, i) => option(i, text)));
          label.append(select); return label;
        }));
        status("");
      } catch (error) { catalogVocation = ""; status(error.message); }
    }
    function cancelSearch() {
      if (!running) return;
      stopWorker(); busy(false); status("Search cancelled. Your current wheel is unchanged.");
    }
    function closeOptimizer() {
      cancelSearch();
      panel.close();
      $("wo-open").focus();
    }
    $("wo-open").addEventListener("click", () => {
      const limit = $("wod-limitpoints")?.value.trim();
      if (limit && /^\d+$/.test(limit) && Number(limit) <= 9999 && $("wo-budget").value !== String(Number(limit))) {
        $("wo-budget").value = Number(limit);
        invalidate();
      }
      if (!panel.open) panel.showModal();
      loadCatalog();
    });
    $("wo-close").addEventListener("click", closeOptimizer);
    $("wo-edit").addEventListener("click", () => { showView("requirements", true); });
    $("wo-review").addEventListener("click", () => {
      if (!result || fingerprint() !== resultSnapshot) { invalidate(); status("The planner changed. Generate a new wheel for the current build."); return; }
      showView("result", true);
    });
    panel.addEventListener("cancel", event => { event.preventDefault(); closeOptimizer(); });
    panel.addEventListener("close", cancelSearch);
    panel.addEventListener("click", event => {
      if (event.target !== panel) return;
      const bounds = panel.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeOptimizer();
    });
    form.addEventListener("change", invalidate);
    form.addEventListener("input", invalidate);
    for (const id of ["wo-use-gems", "wo-gem-mode", "wo-gem-quality"]) $(id).addEventListener("change", () => { syncGemControls(); invalidate(); });
    $("wo-gem-grade").addEventListener("change", () => { renderGemEditor(); renderGemPool(); invalidate(); });
    $("wo-gem-add").addEventListener("click", () => {
      if (!catalog?.gemOptions) return;
      const quality = Number($("wo-gem-quality").value);
      const gem = { quality, basic1: Number($("wo-gem-basic1").value), basic2: quality >= 1 ? Number($("wo-gem-basic2").value) : -1, supreme: quality === 2 ? Number($("wo-gem-supreme").value) : -1, count: Number($("wo-gem-count").value) };
      if (!Number.isInteger(gem.count) || gem.count < 1 || gem.count > 8) { status("Enter a gem quantity between 1 and 8."); return; }
      const existing = gemPool.find(item => item.quality === gem.quality && item.basic1 === gem.basic1 && item.basic2 === gem.basic2 && item.supreme === gem.supreme);
      if (existing) existing.count = Math.min(8, existing.count + gem.count); else gemPool.push(gem);
      invalidate(); renderGemPool(); status("");
    });
    syncGemControls();
    showView("requirements");
    $("wo-add").addEventListener("click", () => {
      if (!catalog) return;
      const id = Number($("wo-perk").value);
      if (!goals.some(goal => goal.id === id)) { goals.push({ id, target: 1, required: true }); invalidate(); renderGoals(); }
    });
    $("wo-cancel").addEventListener("click", cancelSearch);
    function list(target, items) {
      target.replaceChildren(...items.map(text => { const li = document.createElement("li"); li.textContent = text; return li; }));
    }
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (running) return;
      await loadCatalog();
      if (!catalog) return;
      const current = snapshot(), before = fingerprint();
      const revelation = [0, 0, 0, 0];
      $("wo-revelations").querySelectorAll("select").forEach(select => { revelation[Number(select.dataset.quarter)] = Number(select.value); });
      const input = { ...current, budget: Number($("wo-budget").value), objective: $("wo-objective").value, minVessels: Number($("wo-vessels").value), allowOtherRevelations: $("wo-allow-other").checked, revelation, goals: goals.map(goal => ({ ...goal })), gemMode: $("wo-use-gems").checked ? $("wo-gem-mode").value : "none", gemGrade: Number($("wo-gem-grade").value), gemPool: gemPool.map(gem => ({ ...gem })) };
      invalidate();
      const activeSearch = ++search;
      busy(true); status("Generating a wheel…");
      try {
        const next = await request("solve", input);
        if (fingerprint() !== before) { status("The planner changed. Generate a new wheel for the current build."); return; }
        if (!next.feasible) { status(next.reason); return; }
        result = next; resultSnapshot = before;
        $("wo-result-title").textContent = !next.optimal ? "Best wheel found" : next.targetsMet === false ? "Closest wheel to your targets" : "Optimized wheel";
        $("wo-result-summary").replaceChildren(...[
          ["Promotion points", `${next.spent.toLocaleString()} / ${next.budget.toLocaleString()}`],
          ["Damage & healing", `+${next.damageHealing}%`],
          ["Gem vessels", String(next.vesselCount)],
          ["Socketed gems", String((next.gems ?? []).length)],
        ].map(([label, value]) => {
          const metric = document.createElement("div");
          const name = document.createElement("dt"); name.textContent = label;
          const amount = document.createElement("dd"); amount.textContent = value;
          metric.append(name, amount); return metric;
        }));
        $("wo-result-stats").replaceChildren(...(next.dedication ?? []).flatMap(perk => {
          const label = document.createElement("dt"); label.textContent = perk.name;
          const value = document.createElement("dd"); value.textContent = perk.format === "PercentWithTwoFloatingpoints" ? `${(perk.value / 100).toFixed(2)}%` : `+${perk.value.toLocaleString()}`;
          return [label, value];
        }));
        list($("wo-result-domains"), next.domains.map(domain => `${domain.name}: ${domain.stage ? roman[domain.stage] : "not unlocked"}${domain.target && domain.stage < domain.target ? ` — target ${roman[domain.target]}, ${domain.progress.toLocaleString()} / ${domain.targetProgress.toLocaleString()} progress` : ""}`));
        list($("wo-result-perks"), next.perks.map(perk => `${perk.name}${perk.count > 1 ? ` ×${perk.count}` : ""}`));
        list($("wo-result-gems"), next.gems?.length ? next.gems.map(gem => `Vessel ${gem.vessel} (${qualities[gem.quality]}) — ${gem.mods.map(mod => `${mod.name} [${grades[mod.grade]}]: ${mod.effect}`).join("; ")}`) : ["No gems socketed."]);
        showView("result", true);
        const missing = next.domains.filter(domain => domain.target && domain.stage < domain.target);
        const targetStatus = missing.length ? `Targets still short: ${missing.map(domain => `${domain.name} (${domain.progress.toLocaleString()} / ${domain.targetProgress.toLocaleString()} progress)`).join(", ")}. Your required perks are included.` : "Ready to apply. Your current wheel is unchanged.";
        status(next.optimal ? targetStatus : `Search reached its time limit; a better allocation may exist. ${targetStatus}`);
      } catch (error) { if (activeSearch === search && error.message !== "Search cancelled.") status(error.message); }
      finally { if (activeSearch === search) busy(false); }
    });
    $("wo-apply").addEventListener("click", () => {
      if (!result || fingerprint() !== resultSnapshot) { invalidate(); status("The planner changed. Generate a new wheel before applying it."); return; }
      const chosen = result;
      $("wod-limitpoints").value = chosen.budget;
      $("wod-limitpoints").dispatchEvent(new Event("input", { bubbles: true }));
      $("wod-code-input").value = chosen.code;
      $("wod-code-input-mobile").value = chosen.code;
      $("wod-code-import").click();
      if (!$("wod-code-invalid").classList.contains("hide")) { status("The planner could not import this wheel. Please try again."); return; }
      window.dispatchEvent(new CustomEvent("tibiapal:wheel-grades", { detail: chosen.grades }));
      invalidate();
      status("Optimized wheel applied. You can edit it or copy its link using the planner controls.");
      $("wo-open-label").textContent = "Edit optimization";
      closeOptimizer();
    });
    const code = $("wod-code");
    if (code) new MutationObserver(() => {
      if (result && fingerprint() !== resultSnapshot) invalidate();
      if (running) { stopWorker(); busy(false); status("The planner changed. Generate a new wheel."); }
      if (panel.open && snapshot()?.vocation !== catalogVocation) loadCatalog();
    }).observe(code, { childList: true, characterData: true, subtree: true });
    window.addEventListener("tibiapal:wheel-ready", () => { if (panel.open) loadCatalog(); });
    window.addEventListener("pagehide", stopWorker);
  });
})();
