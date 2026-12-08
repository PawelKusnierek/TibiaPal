(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);
    if (!$("gem-simulator")) return;
    const simulator = window.TibiaPalGemSimulator;
    const session = simulator.createSession();
    const catalogs = new Map();
    const gemButtons = new Map();
    const PAGE_SIZE = 12;
    const revealControls = simulator.QUALITIES.map((_, tier) => ({
      input: $("gs-gem-price-" + tier),
      button: $("gs-open-" + tier),
      art: $("gs-reveal-art-" + tier),
    }));
    const fragmentInputs = { lesser: $("gs-lesser-fragment-price"), greater: $("gs-greater-fragment-price") };
    const crushButton = $("gs-crush");
    const search = $("gs-search");
    const quality = $("gs-filter-quality");
    let engine, strings, current, selectedId, page = 0, pageCount = 1;

    const title = value => value[0].toUpperCase() + value.slice(1);
    const status = text => { $("gs-status").textContent = text; };
    const gemName = gem => `${simulator.QUALITIES[gem.quality]} gem · ${title(gem.vocation)}`;
    const slotName = slot => slot === 2 ? "Supreme modifier" : `Basic modifier ${slot + 1}`;
    const feeLabel = fee => `${compactGold(fee.gold)} + ${fee.count} ${fee.fragment} fragment${fee.count === 1 ? "" : "s"}`;

    function element(tag, text, className) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    }

    function setGemArt(node, image) {
      node.style.backgroundPosition = `${-32 * image}px 0`;
    }

    function modifierIcon(mod) {
      const familyClass = mod.kind === "supreme" ? " gs-emblem-supreme" : "";
      const gradeClass = session.isUpgraded(mod) ? " gs-emblem-upgraded" : "";
      const emblem = element("span", undefined, `gs-emblem${familyClass}${gradeClass}`);
      const icon = element("span", undefined, "gs-mod-icon");
      icon.style.setProperty("--mod-index", mod.id);
      emblem.setAttribute("aria-hidden", "true");
      emblem.append(icon);
      return emblem;
    }

    function compactGold(amount, locale) {
      if (amount >= 1000000) return `${(amount / 1000000).toLocaleString(locale, { maximumFractionDigits: 6 })}kk`;
      if (amount >= 1000) return `${(amount / 1000).toLocaleString(locale)}k`;
      return amount.toLocaleString(locale);
    }

    function enteredPrice(input) {
      const match = /^(\d+(?:[.,]\d+)?)\s*(k{1,2})?$/i.exec(input.value.trim());
      return match ? Number(`${match[1].replace(",", ".")}e${3 * (match[2]?.length ?? 0)}`) : NaN;
    }

    function renderSpending() {
      const amount = session.totalSpent;
      const magnitude = Math.abs(amount);
      const spending = $("gs-spent");
      const formatted = magnitude > 1000000
        ? `${(magnitude / 1000000).toLocaleString(undefined, { maximumFractionDigits: 1 })}kk`
        : compactGold(magnitude);
      spending.textContent = amount < 0 ? "-" + formatted : formatted;
      spending.title = amount.toLocaleString();
    }

    function renderPrices() {
      let haveInvalidPrice = false;
      $("gs-controls").disabled = !current;
      revealControls.forEach(({ input, button }, tier) => {
        const cost = simulator.openingCost(tier, enteredPrice(input));
        input.setAttribute("aria-invalid", String(cost === null));
        button.disabled = !current || cost === null;
        haveInvalidPrice ||= cost === null;
      });
      for (const [type, input] of Object.entries(fragmentInputs)) {
        const price = enteredPrice(input);
        const invalid = simulator.RESHAPE_FEES.some((fee, slot) => fee.fragment === type && simulator.reshapeCost(slot, price) === null);
        input.setAttribute("aria-invalid", String(invalid));
        haveInvalidPrice ||= invalid;
      }
      $("gs-price-error").hidden = !haveInvalidPrice;
      renderSelection();
    }

    function renderCollection(revealedId) {
      let gems = simulator.collection(session, { search: search.value, quality: quality.value });
      if (revealedId !== undefined) {
        if (!gems.some(gem => gem.id === revealedId)) {
          search.value = "";
          quality.value = "all";
          gems = simulator.collection(session);
        }
        page = Math.floor((gems.length - 1) / PAGE_SIZE);
      }
      pageCount = Math.max(1, Math.ceil(gems.length / PAGE_SIZE));
      page = Math.min(page, pageCount - 1);
      const visible = gems.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
      gemButtons.clear();
      const slots = Array.from({ length: PAGE_SIZE }, (_, index) => {
        const item = element("li");
        const gem = visible[index];
        if (!gem) {
          item.className = "gs-empty-slot";
          item.setAttribute("aria-hidden", "true");
          return item;
        }
        const button = element("button", undefined, `gs-gem-slot gs-${simulator.QUALITIES[gem.quality].toLowerCase()}`);
        button.type = "button";
        const effects = gem.mods.map(mod => {
          const grade = session.isUpgraded(mod) ? "Grade IV · " : "";
          return `${mod.name} (${grade}${session.modifierEffect(mod)})`;
        }).join(", ");
        button.title = `${gemName(gem)}\n${effects}`;
        button.setAttribute("aria-label", `Gem ${gem.id}, ${gemName(gem)}, ${effects}`);
        button.setAttribute("aria-pressed", String(gem.id === selectedId));
        button.setAttribute("aria-controls", "gs-modifiers");
        const icons = element("span", undefined, "gs-slot-icons");
        icons.style.setProperty("--gs-mod-count", gem.mods.length);
        icons.append(...gem.mods.map(modifierIcon));
        button.append(icons);
        button.addEventListener("click", () => selectGem(gem.id));
        gemButtons.set(gem.id, button);
        item.append(button);
        return item;
      });
      $("gs-collection-list").replaceChildren(...slots);
      $("gs-page").textContent = `Page ${page + 1} / ${pageCount} (${gems.length.toLocaleString()} ${gems.length === 1 ? "gem" : "gems"})`;
      $("gs-previous").disabled = page === 0;
      $("gs-next").disabled = page + 1 >= pageCount;
      $("gs-reset").disabled = !session.hasActivity;
    }

    function selectGem(id) {
      gemButtons.get(selectedId)?.setAttribute("aria-pressed", "false");
      selectedId = id;
      gemButtons.get(id)?.setAttribute("aria-pressed", "true");
      renderSelection();
    }

    function renderSelection({ reshapeSlot, upgradedSlot } = {}) {
      const gem = session.gems.get(selectedId);
      const list = $("gs-modifiers");
      $("gs-selected-name").textContent = gem ? gemName(gem) : "Select a gem.";
      crushButton.hidden = !gem;
      renderUpgrades(gem, upgradedSlot);
      if (!gem) {
        list.replaceChildren();
        return;
      }
      const yieldInfo = simulator.CRUSH_YIELDS[gem.quality];
      const credit = simulator.crushValue(gem.quality, enteredPrice(fragmentInputs[yieldInfo.fragment]));
      crushButton.disabled = credit === null;
      crushButton.textContent = credit === null ? "Crush" : `Crush · Recover ${compactGold(credit)}`;
      crushButton.title = `Estimated return of ${yieldInfo.count} ${yieldInfo.fragment} fragments`;
      const catalog = catalogs.get(gem.vocation);
      const buttons = [];
      list.replaceChildren(...gem.mods.map((mod, slot) => {
        const fee = simulator.RESHAPE_FEES[slot];
        const input = fragmentInputs[fee.fragment];
        const validPrice = simulator.reshapeCost(slot, enteredPrice(input)) !== null;
        const alternatives = simulator.reshapeOptions(catalog, mod).length;
        const card = element("div", undefined, slot === 2 ? "gs-mod gs-supreme-mod" : "gs-mod");
        const copy = element("div");
        const grade = session.isUpgraded(mod) ? " · Grade IV" : "";
        copy.append(
          element("p", slotName(slot) + grade, "gs-mod-type"),
          element("h3", mod.name),
          element("p", session.modifierEffect(mod), "gs-mod-effect"),
        );
        const heading = element("div", undefined, "gs-mod-heading");
        heading.append(modifierIcon(mod), copy);
        const priceLabel = feeLabel(fee);
        const button = element("button", `Reshape · ${priceLabel}`, "gs-reshape-button");
        button.type = "button";
        button.disabled = !validPrice || !alternatives;
        button.setAttribute("aria-label", `Reshape ${slotName(slot).toLowerCase()} · ${priceLabel}`);
        button.addEventListener("click", () => {
          if (button.disabled || gem.id !== selectedId) return;
          try {
            const reshaped = session.reshape(gem.id, catalog, slot, enteredPrice(input));
            renderSpending();
            renderCollection();
            renderSelection({ reshapeSlot: slot });
            status(`${slotName(slot)} reshaped to ${reshaped.mods[slot].name}.`);
          } catch (error) {
            status(error.message || "The modifier could not be reshaped. Try again.");
          }
        });
        buttons.push(button);
        card.append(heading, button, element("p", alternatives ? `1 in ${alternatives} odds` : "No alternative modifiers", "gs-reshape-odds"));
        return card;
      }));
      if (reshapeSlot !== undefined) buttons[reshapeSlot].focus({ preventScroll: true });
    }

    function renderUpgrades(gem, focusSlot) {
      const list = $("gs-upgrade-list");
      $("gs-upgrades").hidden = !gem;
      if (!gem) {
        list.replaceChildren();
        return;
      }
      let focusTarget;
      list.replaceChildren(...gem.mods.map((mod, slot) => {
        const upgraded = session.isUpgraded(mod);
        const card = element("div", undefined, slot === 2 ? "gs-mod gs-supreme-mod" : "gs-mod");
        const heading = element("div", undefined, "gs-mod-heading");
        const copy = element("div");
        const name = element("h3", mod.name);
        copy.append(element("p", slotName(slot), "gs-mod-type"), name);
        if (!upgraded) copy.append(element("p", `Grade I · ${mod.effect}`, "gs-mod-effect"));
        copy.append(element("p", `Grade IV · ${mod.gradeFourEffect}`, "gs-upgrade-effect"));
        heading.append(modifierIcon(mod), copy);
        card.append(heading);
        if (slot === focusSlot) {
          name.tabIndex = -1;
          focusTarget = name;
        }
        if (upgraded) return card;

        const fee = simulator.upgradeFee(mod);
        const input = fragmentInputs[fee.fragment];
        const cost = simulator.upgradeCost(mod, enteredPrice(input));
        const priceLabel = `${compactGold(fee.gold)} + ${fee.count} fragments`;
        const button = element("button", `Upgrade to Grade IV · ${priceLabel}`, "gs-upgrade-button");
        button.type = "button";
        button.disabled = cost === null;
        button.setAttribute("aria-label", `Upgrade ${mod.name} to Grade IV · ${feeLabel(fee)}`);
        button.title = cost === null ? "Upgrade cost unavailable" : `${feeLabel(fee)} · ${compactGold(cost)} gp total`;
        button.addEventListener("click", () => {
          if (button.disabled || gem.id !== selectedId) return;
          try {
            if (!session.upgrade(gem.id, slot, enteredPrice(input))) return;
            renderSpending();
            renderCollection();
            renderSelection({ upgradedSlot: slot });
            status(`${mod.name} upgraded to Grade IV.`);
          } catch (error) {
            status(error.message || "The modifier could not be upgraded. Try again.");
          }
        });
        card.append(button);
        return card;
      }));
      focusTarget?.focus();
    }

    function selectVocation() {
      const vocation = $("gs-vocation").value;
      if (!catalogs.has(vocation)) catalogs.set(vocation, simulator.catalog(engine, strings, vocation));
      current = catalogs.get(vocation);
      revealControls.forEach(({ art }, tier) => setGemArt(art, current.images[tier]));
      renderPrices();
    }

    function loadFailed(message) {
      current = null;
      renderPrices();
      status(message);
      $("gs-retry").hidden = false;
    }

    async function initialize() {
      $("gs-retry").hidden = true;
      status("Loading gem data…");
      try {
        const response = await fetch("/data/wheel-planner/SkillwheelStringsJsonLibrary.json?v=20261130-1");
        if (!response.ok) throw new Error("Gem data could not be downloaded.");
        [engine, strings] = await Promise.all([createModule(), response.json()]);
        selectVocation();
        status("");
      } catch {
        loadFailed("The gem simulator could not load. Check your connection and try again.");
      }
    }

    $("gs-retry").addEventListener("click", initialize);
    $("gs-vocation").addEventListener("change", () => {
      try { selectVocation(); }
      catch (error) { loadFailed(error.message); }
    });
    revealControls.forEach(({ input, button }, tier) => {
      input.value = compactGold(simulator.DEFAULT_GEM_PRICES[tier], "en-US");
      button.textContent = `Reveal · ${compactGold(simulator.OPENING_FEES[tier])} gp`;
      input.addEventListener("input", renderPrices);
      button.addEventListener("click", () => {
        const price = enteredPrice(input);
        if (!current || simulator.openingCost(tier, price) === null) return;
        try {
          const gem = session.add(simulator.roll(current, tier), price);
          selectedId = gem.id;
          renderSpending();
          renderCollection(gem.id);
          renderSelection();
          status(`Revealed ${gemName(gem)}.`);
        } catch (error) {
          status(error.message || "The gem could not be opened. Try again.");
        }
      });
    });
    for (const [type, input] of Object.entries(fragmentInputs)) {
      input.value = compactGold(simulator.DEFAULT_FRAGMENT_PRICES[type], "en-US");
      input.addEventListener("input", renderPrices);
    }
    function filterCollection() {
      page = 0;
      renderCollection();
    }
    search.addEventListener("input", filterCollection);
    quality.addEventListener("change", filterCollection);
    $("gs-previous").addEventListener("click", () => {
      if (page === 0) return;
      page--;
      renderCollection();
    });
    $("gs-next").addEventListener("click", () => {
      if (page + 1 >= pageCount) return;
      page++;
      renderCollection();
    });
    crushButton.addEventListener("click", () => {
      const gem = session.gems.get(selectedId);
      if (!gem || crushButton.disabled) return;
      const { fragment, count } = simulator.CRUSH_YIELDS[gem.quality];
      try {
        const credit = session.crush(gem.id, enteredPrice(fragmentInputs[fragment]));
        selectedId = undefined;
        renderSpending();
        renderCollection();
        renderSelection();
        status(`Crushed ${gemName(gem)}. Credited ${compactGold(credit)} for ${count} estimated ${fragment} fragments.`);
        (gemButtons.values().next().value ?? search).focus();
      } catch (error) {
        status(error.message || "The gem could not be crushed. Try again.");
      }
    });
    $("gs-reset").addEventListener("click", () => {
      session.reset();
      selectedId = undefined;
      page = 0;
      renderSpending();
      renderCollection();
      renderSelection();
      status("Session reset.");
    });
    renderCollection();
    renderPrices();
    initialize();
  });
})();
