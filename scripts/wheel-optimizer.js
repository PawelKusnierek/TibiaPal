(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", () => {
    const panel = document.getElementById("wo-dialog");
    if (!panel) return;
    const $ = id => document.getElementById(id);
    const form = $("wod-optimizer-form");
    const vocation = $("wo-vocation");
    const perkPicker = $("wo-perk");
    const catalogs = JSON.parse($("wo-catalog").textContent);
    let worker = null, sequence = 0, search = 0, catalog = null, catalogVocation = "", running = false, result = null, resultSnapshot = "";
    let plannerVocation = "";
    const requests = new Map();
    const goals = [];
    const allowMastery = $("wo-allow-mastery");
    const masteryCounts = $("wo-mastery-counts");
    const qualities = ["Lesser", "Regular", "Greater"];
    const grades = ["I", "II", "III", "IV"];
    const roman = ["Not a target", "Stage I", "Stage II", "Stage III"];
    const revelationOrder = [1, 2, 0, 3]; // Native quarter IDs in display order: TR, BL, TL, BR.
    const snapshot = () => window.tibiapalWheelSnapshot?.();
    const optimizerSnapshot = ({ vocation: activeVocation, code, grades }) => activeVocation === vocation.value ? { vocation: activeVocation, code, grades } : { vocation: vocation.value };
    const fingerprint = () => JSON.stringify([vocation.value, snapshot()]);
    const hasOptimizerHash = () => window.location.hash.toLowerCase() === "#optimizer";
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
    function requestSolve(input) {
      if (!worker) {
        worker = new Worker("/scripts/wheel-optimizer-worker.js?v=20261202-11");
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
        worker.postMessage({ id, type: "solve", input });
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
      const subtitle = $("wo-subtitle");
      subtitle.textContent = view === "result" ? "Review your generated build before applying it." : view === "generating" ? "Finding a build for your points and priorities…" : "";
      subtitle.hidden = !subtitle.textContent;
      if (changed) $("wo-body").scrollTop = 0;
      if (focus && panel.open) $(view === "result" ? "wo-result-title" : "wo-budget").focus({ preventScroll: true });
    }
    function busy(value) {
      running = value;
      $("wo-generate").disabled = value || !catalog;
      $("wo-generate").textContent = value ? "Generating…" : "Optimize Wheel!";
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
    function renderGoals() {
      $("wo-goals").replaceChildren(...goals.map((goal, index) => {
        const perk = catalog.perks.find(perk => perk.id === goal.id);
        const row = document.createElement("li"); row.className = "wo-goal";
        const name = document.createElement("strong"); name.textContent = perk.name;
        const actions = document.createElement("div"); actions.className = "wo-goal-actions";
        if (perk.max > 1) {
          const field = document.createElement("div"); field.className = "wo-perk-field"; field.textContent = "Tier";
          const tier = document.createElement("select"); tier.setAttribute("aria-label", `Tier for ${perk.name}`);
          tier.replaceChildren(...Array.from({ length: perk.max }, (_, i) => option(i + 1, String(i + 1))));
          tier.value = goal.target;
          tier.addEventListener("change", () => { goal.target = Number(tier.value); invalidate(); });
          field.append(tier);
          actions.append(field);
        }
        const remove = document.createElement("button");
        remove.type = "button"; remove.textContent = "Remove"; remove.setAttribute("aria-label", `Remove ${perk.name}`);
        remove.addEventListener("click", () => { goals.splice(index, 1); invalidate(); renderGoals(); });
        actions.append(remove);
        row.append(name, actions);
        return row;
      }));
      for (const item of perkPicker.options) {
        if (item.value) item.disabled = goals.some(goal => goal.id === Number(item.value));
      }
    }
    function syncMasteryInventory() {
      const enabled = allowMastery.checked && !allowMastery.disabled;
      $("wo-mastery-inventory").hidden = !enabled;
      masteryCounts.querySelectorAll("select").forEach(control => { control.disabled = !enabled; });
    }
    function renderMasteryInventory(corners) {
      const fields = corners.flatMap(corner => {
        if (corner.masteryGem == null) return [];
        const field = document.createElement("div");
        field.className = "wo-mastery-field";
        field.dataset.modId = corner.masteryGem;
        const name = document.createElement("strong");
        name.textContent = corner.name;
        const countLabel = document.createElement("label");
        countLabel.textContent = "Quantity";
        const count = document.createElement("select");
        count.replaceChildren(...[0, 1, 2, 3, 4].map(quantity => option(quantity, String(quantity))));
        count.setAttribute("aria-label", `Quantity for ${corner.name} mastery gem`);
        count.addEventListener("wheel", event => {
          if (count.disabled || !event.deltaY || event.ctrlKey) return;
          event.preventDefault();
          const previous = Number(count.value);
          const step = event.deltaY < 0 ? 1 : -1;
          const next = Math.max(0, Math.min(count.options.length - 1, previous + step));
          if (next === previous) return;
          count.value = String(next);
          count.dispatchEvent(new Event("input", { bubbles: true }));
        }, { passive: false });
        countLabel.append(count);
        const gradeLabel = document.createElement("label");
        gradeLabel.textContent = "Grade";
        const grade = document.createElement("select");
        grade.setAttribute("aria-label", `Grade for ${corner.name} mastery gem`);
        grade.replaceChildren(...grades.map((text, index) => option(index, text)));
        grade.value = "3";
        gradeLabel.append(grade);
        field.append(name, countLabel, gradeLabel);
        return [field];
      });
      masteryCounts.replaceChildren(...fields);
      allowMastery.disabled = !fields.length;
      syncMasteryInventory();
    }
    function loadCatalog() {
      const current = snapshot();
      if (!current?.initialized || !current.code) { status("Waiting for the wheel planner to load…"); return; }
      if (plannerVocation !== current.vocation) {
        plannerVocation = current.vocation;
        vocation.value = plannerVocation;
      }
      vocation.disabled = false;
      const selectedVocation = vocation.value;
      if (catalog && catalogVocation === selectedVocation) return;
      invalidate();
      catalog = catalogs[selectedVocation];
      catalogVocation = selectedVocation;
      goals.length = 0;
      $("wo-goals").replaceChildren();
      const prompt = option("", "Choose a perk to add");
      prompt.disabled = true;
      perkPicker.replaceChildren(prompt, ...catalog.perks.map(perk => option(perk.id, perk.name)));
      perkPicker.value = "";
      const orderedCorners = [...catalog.corners].sort((a, b) => revelationOrder.indexOf(a.quarter) - revelationOrder.indexOf(b.quarter));
      renderMasteryInventory(orderedCorners);
      $("wo-revelations").replaceChildren(...orderedCorners.map(corner => {
        const field = document.createElement("div"); field.className = "wo-perk-field"; field.textContent = corner.name;
        const select = document.createElement("select"); select.dataset.quarter = corner.quarter;
        select.setAttribute("aria-label", corner.name);
        select.replaceChildren(...roman.map((text, i) => option(i, text)));
        field.append(select); return field;
      }));
      perkPicker.disabled = false; $("wo-vessels").disabled = false; $("wo-generate").disabled = false;
      status("");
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
    function openOptimizer() {
      if (panel.open) return;
      const limit = $("wod-limitpoints")?.value.trim();
      if (limit && /^\d+$/.test(limit) && Number(limit) <= 9999 && $("wo-budget").value !== String(Number(limit))) {
        $("wo-budget").value = Number(limit);
        invalidate();
      }
      panel.showModal();
      loadCatalog();
    }
    function openFromHash() {
      if (hasOptimizerHash()) openOptimizer();
    }
    $("wo-open").addEventListener("click", openOptimizer);
    $("wo-close").addEventListener("click", closeOptimizer);
    $("wo-edit").addEventListener("click", () => { showView("requirements", true); });
    $("wo-review").addEventListener("click", () => {
      if (!result || fingerprint() !== resultSnapshot) { invalidate(); status("The planner changed. Generate a new wheel for the current build."); return; }
      showView("result", true);
    });
    panel.addEventListener("cancel", event => { event.preventDefault(); closeOptimizer(); });
    panel.addEventListener("close", () => {
      cancelSearch();
      if (!hasOptimizerHash()) return;
      const url = new URL(window.location.href);
      url.hash = "";
      window.history.replaceState(window.history.state, "", url);
    });
    panel.addEventListener("click", event => {
      if (event.target !== panel) return;
      const bounds = panel.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeOptimizer();
    });
    form.addEventListener("change", invalidate);
    form.addEventListener("input", invalidate);
    vocation.addEventListener("change", loadCatalog);
    allowMastery.addEventListener("change", syncMasteryInventory);
    syncMasteryInventory();
    showView("requirements");
    perkPicker.addEventListener("change", () => {
      if (!catalog || !perkPicker.value) return;
      const id = Number(perkPicker.value);
      perkPicker.value = "";
      if (goals.some(goal => goal.id === id)) return;
      goals.push({ id, target: 1 });
      invalidate();
      renderGoals();
    });
    $("wo-cancel").addEventListener("click", cancelSearch);
    function list(target, items) {
      target.replaceChildren(...items.map(text => { const li = document.createElement("li"); li.textContent = text; return li; }));
    }
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!panel.open || running) return;
      loadCatalog();
      const currentWheel = snapshot();
      if (!catalog || !currentWheel?.code) return;
      const current = optimizerSnapshot(currentWheel), before = fingerprint();
      const revelation = [0, 0, 0, 0];
      $("wo-revelations").querySelectorAll("select").forEach(select => { revelation[Number(select.dataset.quarter)] = Number(select.value); });
      const masteryGems = allowMastery.checked ? Array.from(masteryCounts.children, field => {
        const [count, grade] = field.querySelectorAll("select");
        return { id: Number(field.dataset.modId), count: Number(count.value), grade: Number(grade.value) };
      }).filter(gem => gem.count !== 0) : [];
      const input = {
        ...current,
        budget: Number($("wo-budget").value),
        minVessels: Number($("wo-vessels").value),
        revelation,
        goals: goals.map(goal => ({ ...goal })),
        gemMode: "mastery",
        masteryGems,
      };
      invalidate();
      const activeSearch = ++search;
      busy(true); status("Generating a wheel…");
      try {
        const next = await requestSolve(input);
        if (fingerprint() !== before) { status("The planner changed. Generate a new wheel for the current build."); return; }
        if (!next.feasible) { status(next.reason); return; }
        result = next; resultSnapshot = before;
        const needsMorePoints = next.requestedBudget !== undefined;
        const warning = $("wo-budget-warning");
        warning.textContent = needsMorePoints ? `Insufficient promotion points. You entered ${next.requestedBudget.toLocaleString()}. This wheel meets all requirements and needs at least ${next.budget.toLocaleString()} points (${(next.budget - next.requestedBudget).toLocaleString()} more). Applying it raises the planner’s point limit to that minimum.` : "";
        warning.hidden = !needsMorePoints;
        $("wo-result-title").textContent = needsMorePoints ? "Minimum-point wheel" : next.optimal ? "Optimized wheel" : "Best wheel found";
        $("wo-result-summary").replaceChildren(...[
          needsMorePoints ? ["Minimum promotion points", next.budget.toLocaleString()] : ["Promotion points", `${next.spent.toLocaleString()} / ${next.budget.toLocaleString()}`],
          ["Damage & healing", `+${next.damageHealing}`],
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
        list($("wo-result-domains"), next.domains.map(domain => `${domain.name}: ${domain.stage ? roman[domain.stage] : "not unlocked"}`));
        list($("wo-result-perks"), next.perks.map(perk => `${perk.name}${perk.count > 1 ? ` ×${perk.count}` : ""}`));
        const gemDetails = (next.gems ?? []).map(gem => ({
          vessel: gem.vessel,
          text: `Vessel ${gem.vessel} (${qualities[gem.quality]}) — ${gem.mods.map(mod => `${mod.name} [${grades[mod.grade]}]: ${mod.effect}`).join("; ")}`,
        }));
        for (const gem of next.pendingGems ?? []) gemDetails.push({
          vessel: gem.id + 1,
          text: `Vessel ${gem.id + 1} (Greater) — Hit Points and Physical Resistance prefilled. Choose a special modifier to activate them.`,
        });
        list($("wo-result-gems"), gemDetails.length ? gemDetails.sort((a, b) => a.vessel - b.vessel).map(gem => gem.text) : ["No gems socketed."]);
        showView("result", true);
        status(next.optimal ? "Ready to apply. Your current wheel is unchanged." : "Search reached its time limit. A better allocation may exist. Your current wheel is unchanged.");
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
      if (chosen.pendingGems?.length) window.dispatchEvent(new CustomEvent("tibiapal:wheel-prefill-gems", { detail: chosen.pendingGems }));
      invalidate();
      status("Optimized wheel applied. You can edit it or copy its link using the planner controls.");
      $("wo-open-label").textContent = "Edit optimization";
      closeOptimizer();
    });
    const code = $("wod-code");
    if (code) new MutationObserver(() => {
      if (result && fingerprint() !== resultSnapshot) invalidate();
      if (running) { stopWorker(); busy(false); status("The planner changed. Generate a new wheel."); }
      if (panel.open && snapshot()?.vocation !== plannerVocation) loadCatalog();
    }).observe(code, { childList: true, characterData: true, subtree: true });
    window.addEventListener("tibiapal:wheel-initialized", () => { if (panel.open) loadCatalog(); });
    window.addEventListener("hashchange", openFromHash);
    window.addEventListener("pagehide", stopWorker);
    openFromHash();
  });
})();
