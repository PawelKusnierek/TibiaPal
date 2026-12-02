(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", () => {
    const root = document.getElementById("gem-simulator");
    if (!root) return;
    const $ = id => document.getElementById(id);
    const simulator = window.TibiaPalGemSimulator;
    const radios = [...root.querySelectorAll('input[name="gs-quality"]')];
    const catalogs = new Map(), session = simulator.createSession(), pickButtons = new Set(), PAGE_SIZE = 20;
    let engine, strings, current, page = 0, running = false, view = "perks", visibleRows = [], target = null, targetResult = { count: 0, firstOpening: null }, hunt = null;
    const title = value => value[0].toUpperCase() + value.slice(1);
    const quality = () => Number(radios.find(radio => radio.checked).value);
    const status = text => { $("gs-status").textContent = text; };
    function element(tag, text, className) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    }
    function art(node, image) { node.style.backgroundPosition = `${-32 * image}px 0`; }
    function gemName(gem) { return `${simulator.QUALITIES[gem.quality]} gem · ${title(gem.vocation)}`; }
    function gold(openings) { return openings ? `${(openings * simulator.GOLD_PER_OPENING / 1000000).toLocaleString()}kk gp` : "0 gp"; }
    const slotName = kind => ({ basic1: "First basic", basic2: "Second basic", supreme: "Supreme" })[kind];
    const targetKinds = () => ["basic1", ...(quality() >= 1 ? ["basic2"] : []), ...(quality() === 2 ? ["supreme"] : [])];
    function setBusy(value) {
      running = value;
      $("gs-controls").disabled = value || !current;
      $("gs-open").disabled = value || !current;
      $("gs-stage").classList.toggle("is-opening", value);
      $("gs-stage").setAttribute("aria-busy", String(value));
      $("gs-open-label").textContent = value ? "Opening…" : Number($("gs-batch").value) === 1 ? "Open a gem" : `Open ${$("gs-batch").value} gems`;
      $("gs-target-controls").disabled = value || !current;
      $("gs-auto-open").disabled = value || !simulator.hasTarget(target);
      $("gs-reset").disabled = value || !session.total;
      $("gs-previous").disabled = value || page === 0;
      $("gs-next").disabled = value || (page + 1) * PAGE_SIZE >= visibleRows.length;
      pickButtons.forEach(button => { button.disabled = value; });
    }
    function modifiers(gem = null) {
      const kinds = ["basic1", ...(quality() >= 1 ? ["basic2"] : []), ...(quality() === 2 ? ["supreme"] : [])];
      $("gs-modifiers").style.setProperty("--slots", kinds.length);
      $("gs-modifiers").replaceChildren(...kinds.map((kind, index) => {
        const mod = gem?.mods[index];
        const card = element("div", undefined, `gs-mod${kind === "supreme" ? " gs-mod-supreme" : ""}${mod ? " gs-revealed" : " gs-mod-placeholder"}`);
        card.style.animationDelay = `${index * .12}s`;
        card.append(element("p", kind === "supreme" ? "Supreme modifier" : `Basic modifier ${index + 1}`, "gs-mod-type"));
        card.append(element("h3", mod?.name ?? "?"));
        card.append(element("p", mod?.effect ?? (running ? "Revealing…" : "Reveal to discover"), "gs-mod-effect"));
        return card;
      }));
    }
    function preview() {
      if (!current) return;
      $("gs-stage").dataset.state = "idle";
      $("gs-stage-label").textContent = "Ready to reveal";
      $("gs-result-name").textContent = gemName({ quality: quality(), vocation: current.vocation });
      $("gs-result-caption").textContent = ["One hidden modifier. One new roll.", "Two hidden modifiers. One new roll.", "Three hidden modifiers. One new roll."][quality()];
      art($("gs-stage-gem"), current.images[quality()]);
      modifiers();
    }
    function selectVocation() {
      const vocation = $("gs-vocation").value;
      if (!catalogs.has(vocation)) catalogs.set(vocation, simulator.catalog(engine, strings, vocation));
      current = catalogs.get(vocation);
      root.querySelectorAll("[data-quality]").forEach(node => { art(node, current.images[Number(node.dataset.quality)]); });
      const options = current.options;
      $("gs-pool-info").textContent = `${options.basic1.length} first-slot · ${options.basic2.length} second-slot · ${options.supreme.length} supreme modifiers`;
      preview();
      populateTarget(true);
    }
    function renderHistory() {
      const result = simulator.collection(session, {
        view, search: $("gs-search").value, vocation: $("gs-filter-vocation").value,
        quality: $("gs-filter-quality").value, kind: $("gs-filter-kind").value, sort: $("gs-sort").value,
      });
      visibleRows = result.rows;
      page = Math.min(page, Math.max(0, Math.ceil(visibleRows.length / PAGE_SIZE) - 1));
      $("gs-empty").hidden = visibleRows.length > 0;
      $("gs-empty").textContent = session.total ? "No matching results. Try another search or clear your filters." : "Your revealed gems will appear here. Start with one, or try a batch.";
      $("gs-pagination").hidden = visibleRows.length === 0;
      $("gs-history-note").hidden = view !== "recent" || session.total <= 500;
      const noun = view === "perks" ? "modifiers" : view === "gems" ? "gem combinations" : "recent openings";
      $("gs-collection-summary").textContent = `${visibleRows.length.toLocaleString()} ${noun} · ${result.scopeTotal.toLocaleString()} gems in scope`;
      $("gs-sort").disabled = view === "recent";
      for (const name of ["perks", "gems", "recent"]) $("gs-view-" + name).setAttribute("aria-pressed", String(view === name));
      const start = page * PAGE_SIZE;
      const max = visibleRows.reduce((highest, row) => Math.max(highest, row.count), 1);
      pickButtons.clear();
      $("gs-history-list").replaceChildren(...visibleRows.slice(start, start + PAGE_SIZE).map(entry => {
        if (view === "perks") {
          const row = element("li", undefined, `gs-perk-row${entry.kind === "supreme" ? " gs-perk-supreme" : ""}`);
          const copy = element("div");
          copy.append(element("span", entry.mastery ? "Revelation Mastery" : entry.kind === "supreme" ? "Supreme modifier" : "Basic modifier", "gs-mod-type"));
          copy.append(element("h3", entry.name), element("p", entry.effects.length === 1 ? entry.effects[0] : "Values vary by vocation", "gs-perk-effect"));
          const bar = element("div", undefined, "gs-count-bar"), fill = element("span"); fill.style.width = `${100 * entry.count / max}%`; bar.append(fill); bar.setAttribute("aria-hidden", "true"); copy.append(bar);
          const count = element("div", undefined, "gs-found-count"); count.append(element("strong", entry.count.toLocaleString()), element("span", "gems"));
          if (entry.occurrences > entry.count) count.append(element("small", `${entry.occurrences.toLocaleString()} modifier rolls`));
          row.append(copy, count); return row;
        }
        const gem = entry.gem;
        const row = element("li", undefined, "gs-history-row");
        const image = element("span", undefined, "gs-gem-art"); image.setAttribute("aria-hidden", "true"); art(image, gem.image);
        const copy = element("div"); copy.append(element("strong", gemName(gem)));
        const mods = element("div", undefined, "gs-history-mods");
        gem.mods.forEach(mod => {
          const label = element("span", `${mod.name} (${mod.effect})`, mod.kind === "supreme" ? "gs-special" : "");
          mods.append(label);
        });
        copy.append(mods);
        if (view === "gems") {
          const actions = element("div", undefined, "gs-gem-actions");
          actions.append(element("strong", `×${entry.count.toLocaleString()}`, "gs-combo-count"));
          const pick = element("button", "Hunt this gem"); pick.type = "button"; pick.disabled = running;
          pickButtons.add(pick);
          pick.addEventListener("click", () => { selectGemTarget(gem); }); actions.append(pick);
          row.append(image, copy, actions);
        } else row.append(image, copy, element("span", `#${gem.number.toLocaleString()}`, "gs-roll-number"));
        return row;
      }));
      $("gs-history-page").textContent = visibleRows.length ? `${start + 1}–${Math.min(start + PAGE_SIZE, visibleRows.length)} of ${visibleRows.length.toLocaleString()}` : "";
      setBusy(running);
    }
    function renderStats() {
      $("gs-total").textContent = session.total.toLocaleString();
      $("gs-spent").textContent = gold(session.total);
      $("gs-spent").title = `${(session.total * simulator.GOLD_PER_OPENING).toLocaleString()} gp`;
      $("gs-unique").textContent = session.entries.size.toLocaleString();
      $("gs-greater").textContent = session.counts[2].toLocaleString();
      session.counts.forEach((count, i) => { $("gs-count-" + i).textContent = `${count.toLocaleString()} opened`; });
      renderTarget();
    }
    function populateTarget(reset = false) {
      for (const kind of ["basic1", "basic2", "supreme"]) {
        const select = $("gs-target-" + kind), previous = reset ? "" : select.value;
        const any = element("option", "Any " + slotName(kind).toLowerCase() + " modifier"); any.value = "";
        select.replaceChildren(any, ...current.options[kind].map(mod => {
          const option = element("option", mod.name); option.value = String(mod.id); return option;
        }));
        select.value = current.options[kind].some(mod => String(mod.id) === previous) ? previous : "";
      }
      $("gs-target-basic2-field").hidden = quality() < 1;
      $("gs-target-supreme-field").hidden = quality() < 2;
      $("gs-target-basic2").disabled = quality() < 1;
      $("gs-target-supreme").disabled = quality() < 2;
      $("gs-target-search").value = "";
      $("gs-target-suggestions").hidden = true;
      updateTarget();
    }
    function updateTarget() {
      target = { vocation: current.vocation, quality: quality(), mods: {} };
      for (const kind of targetKinds()) {
        const value = $("gs-target-" + kind).value;
        target.mods[kind] = value === "" ? null : Number(value);
      }
      targetResult = simulator.targetStats(session, target);
      $("gs-hunt-status").textContent = "";
      renderTarget(); setBusy(running);
    }
    function renderTarget() {
      const active = simulator.hasTarget(target);
      const names = active ? targetKinds().filter(kind => Number.isInteger(target.mods[kind])).map(kind => `${slotName(kind)}: ${current.options[kind].find(mod => mod.id === target.mods[kind])?.name}`) : [];
      $("gs-target-name").textContent = active ? `${simulator.QUALITIES[target.quality]} · ${title(target.vocation)} — ${names.join(" · ")}` : "Choose at least one modifier to start tracking a target.";
      $("gs-target-count").textContent = targetResult.count.toLocaleString();
      $("gs-target-first").textContent = targetResult.firstOpening ? `#${targetResult.firstOpening.toLocaleString()}` : active ? "Not found yet" : "—";
      $("gs-target-cost-label").textContent = targetResult.firstOpening ? "Spent to first hit" : "Spent so far";
      $("gs-target-cost").textContent = gold(targetResult.firstOpening ?? session.total);
      $("gs-target-cost").title = `${((targetResult.firstOpening ?? session.total) * simulator.GOLD_PER_OPENING).toLocaleString()} gp`;
    }
    function targetSuggestions() {
      const query = $("gs-target-search").value.trim();
      $("gs-target-suggestions").hidden = !query;
      const matches = query && current ? targetKinds().flatMap(kind => current.options[kind].filter(mod => simulator.matchesSearch(mod.name, query)).map(mod => ({ kind, mod }))).slice(0, 12) : [];
      $("gs-target-suggestions").replaceChildren(...matches.map(({ kind, mod }) => {
        const row = element("li"), pick = element("button", `${slotName(kind)} · ${mod.name}`); pick.type = "button";
        pick.addEventListener("click", () => {
          $("gs-target-" + kind).value = String(mod.id); $("gs-target-search").value = "";
          $("gs-target-suggestions").hidden = true; updateTarget();
        }); row.append(pick); return row;
      }));
      if (query && !matches.length) $("gs-target-suggestions").append(element("li", "No matching modifiers for this gem tier. Greater gems include supreme perks.", "gs-no-suggestion"));
    }
    function selectGemTarget(gem) {
      if (running) return;
      $("gs-vocation").value = gem.vocation;
      radios.forEach(radio => { radio.checked = Number(radio.value) === gem.quality; });
      selectVocation();
      gem.mods.forEach(mod => { $("gs-target-" + mod.kind).value = String(mod.id); });
      updateTarget();
      $("gs-target").scrollIntoView?.({ block: "start", behavior: "smooth" });
    }
    function record(raw) {
      const gem = session.add(raw);
      if (simulator.matchesTarget(gem, target)) {
        targetResult.count++; targetResult.firstOpening ??= gem.number; targetResult.lastOpening = gem.number;
      }
      return gem;
    }
    function reveal(gem, caption) {
      $("gs-stage").dataset.state = "revealed";
      $("gs-stage-label").textContent = "Gem revealed";
      $("gs-result-name").textContent = gemName(gem);
      $("gs-result-caption").textContent = caption;
      modifiers(gem);
    }
    async function initialize() {
      $("gs-retry").hidden = true;
      status("Loading gem data…");
      try {
        const response = await fetch("/data/wheel-planner/SkillwheelStringsJsonLibrary.json?v=20261130-1");
        if (!response.ok) throw new Error("Gem data could not be downloaded.");
        [engine, strings] = await Promise.all([createModule(), response.json()]);
        selectVocation(); setBusy(false); renderHistory();
        status("Choose a gem and reveal its modifiers. Values are shown at Grade I.");
      } catch (error) {
        current = null; setBusy(false);
        status("The gem simulator could not load. Check your connection and try again.");
        $("gs-retry").hidden = false;
      }
    }
    $("gs-retry").addEventListener("click", initialize);
    $("gs-vocation").addEventListener("change", () => {
      if (running) return;
      try { selectVocation(); status("Ready for a new roll."); }
      catch (error) { current = null; setBusy(false); status(error.message); $("gs-retry").hidden = false; }
    });
    radios.forEach(radio => radio.addEventListener("change", () => { if (!running && current) { preview(); populateTarget(); } }));
    $("gs-batch").addEventListener("change", () => { setBusy(running); });
    $("gs-target-search").addEventListener("input", targetSuggestions);
    for (const kind of ["basic1", "basic2", "supreme"]) $("gs-target-" + kind).addEventListener("change", () => { if (!running && current) updateTarget(); });
    for (const id of ["gs-search", "gs-filter-vocation", "gs-filter-quality", "gs-filter-kind", "gs-sort"]) {
      $(id).addEventListener(id === "gs-search" ? "input" : "change", () => { page = 0; renderHistory(); });
    }
    for (const name of ["perks", "gems", "recent"]) $("gs-view-" + name).addEventListener("click", () => { view = name; page = 0; renderHistory(); });
    $("gs-clear-filters").addEventListener("click", () => {
      $("gs-search").value = "";
      for (const id of ["gs-filter-vocation", "gs-filter-quality", "gs-filter-kind"]) $(id).value = "all";
      $("gs-sort").value = "count"; page = 0; renderHistory();
    });
    $("gs-form").addEventListener("submit", async event => {
      event.preventDefault();
      if (running || !current) return;
      try {
        const gems = simulator.batch(current, quality(), Number($("gs-batch").value));
        setBusy(true); modifiers();
        $("gs-stage").dataset.state = "opening";
        $("gs-stage-label").textContent = "Revealing modifiers";
        status(`Opening ${gems.length === 1 ? "a gem" : gems.length + " gems"}…`);
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (!$("gs-fast").checked && !reduceMotion) await new Promise(resolve => setTimeout(resolve, 900));
        gems.forEach(gem => { record(gem); });
        page = 0;
        const last = gems[gems.length - 1];
        reveal(last, gems.length === 1 ? `${last.mods.length} ${last.mods.length === 1 ? "modifier" : "modifiers"} · Grade I` : `Batch of ${gems.length} · Last gem shown here. Every roll is counted in your collection.`);
        renderStats();
        status(`Opened ${gems.length} ${simulator.QUALITIES[last.quality].toLowerCase()} ${gems.length === 1 ? "gem" : "gems"}. ${last.mods.map(mod => mod.name + ": " + mod.effect).join(". ")}`);
      } catch (error) { status(error.message || "The gem could not be opened. Try again."); }
      finally { setBusy(false); renderHistory(); }
    });
    $("gs-auto-open").addEventListener("click", async () => {
      if (running || !current || !simulator.hasTarget(target)) return;
      const limit = Number($("gs-auto-limit").value);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000000) { $("gs-hunt-status").textContent = "Choose a limit between 1 and 1,000,000 openings."; return; }
      const run = { stopped: false, opened: 0 }, selected = target, catalog = current;
      hunt = run; setBusy(true); modifiers();
      $("gs-auto-stop").hidden = false; $("gs-auto-stop").disabled = false;
      $("gs-stage").dataset.state = "opening";
      $("gs-stage-label").textContent = "Hunting your target";
      let found = false, last;
      try {
        while (!run.stopped && run.opened < limit && !found) {
          const end = Math.min(run.opened + 100, limit);
          while (run.opened < end && !found) {
            last = record(simulator.roll(catalog, selected.quality)); run.opened++;
            found = simulator.matchesTarget(last, selected);
          }
          renderStats();
          const progress = `${run.opened.toLocaleString()} opened · ${gold(run.opened)} burnt this run`;
          $("gs-result-caption").textContent = progress;
          $("gs-hunt-status").textContent = progress;
          if (!found && run.opened < limit) await new Promise(resolve => setTimeout(resolve, 16));
        }
        if (last) reveal(last, found ? `Target found after ${run.opened.toLocaleString()} openings · ${gold(run.opened)} this run` : `${run.opened.toLocaleString()} openings · ${gold(run.opened)} this run`);
        const ending = found ? "Found your target!" : run.stopped ? "Hunt stopped." : "Opening limit reached. Target not found in this run.";
        $("gs-hunt-status").textContent = `${ending} ${run.opened.toLocaleString()} new gems · ${gold(run.opened)} burnt this run.`;
        status(ending);
      } catch (error) { $("gs-hunt-status").textContent = error.message || "The hunt could not finish."; }
      finally {
        hunt = null; $("gs-auto-stop").hidden = true; page = 0;
        setBusy(false); renderStats(); renderHistory();
      }
    });
    $("gs-auto-stop").addEventListener("click", () => { if (hunt) { hunt.stopped = true; $("gs-auto-stop").disabled = true; $("gs-hunt-status").textContent = "Stopping…"; } });
    $("gs-previous").addEventListener("click", () => { if (!running && page > 0) { page--; renderHistory(); } });
    $("gs-next").addEventListener("click", () => { if (!running && (page + 1) * PAGE_SIZE < visibleRows.length) { page++; renderHistory(); } });
    $("gs-reset").addEventListener("click", () => {
      if (running) return;
      session.reset(); page = 0;
      targetResult = simulator.targetStats(session, target);
      $("gs-hunt-status").textContent = "";
      renderStats(); renderHistory(); preview(); status("Session reset. Ready for a fresh start.");
    });
    initialize();
  });
})();
