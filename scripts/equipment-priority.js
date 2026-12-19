(() => {
  "use strict";

  function priorityItems(items, rules) {
    return items.filter(item => (item.level >= (rules.minItemLevel ?? 0) || rules.includeBelowMin?.includes(item.name)) &&
      !item.name.startsWith("Amber "))
      .map(item => {
        const sprite = rules.rending?.[item.name];
        return sprite ? { ...item, name: "Rending " + item.name, sprite } : item;
      });
  }

  const slot = item => item.slot ?? (item.element ? item.type + ":" + item.element : item.type);

  function plan(items, rules, level, skill, owned) {
    const earlyRanks = new Map((rules.earlyWeapons?.[skill] ?? []).map((name, index) => [name, index]));
    const earlyActive = level <= (rules.earlyWeaponUntil?.[skill] ?? -1);
    // The rank can change the purchase order, never the level requirement.
    const ranks = new Map();
    for (const [band, names] of Object.entries(rules.order)) {
      names.forEach((name, index) => {
        // After the promotion expires, use the item's required level as its rank.
        if (level <= (rules.rankUntil?.[name] ?? Infinity)) {
          ranks.set(name, { band: Number(band), index, first: level >= (rules.rankFrom?.[name] ?? Infinity) });
        }
      });
    }
    const eligible = items.filter(item =>
      item.level <= level && !rules.skip.includes(item.name) &&
      level < (rules.skipFrom?.[item.name] ?? Infinity) &&
      (!item.skill || item.skill === skill) &&
      (!item.type.endsWith(" Weapon") || item.type === skill + " Weapon")
    );
    eligible.sort((a, b) => {
      if (earlyActive) {
        const earlyA = earlyRanks.has(a.name);
        const earlyB = earlyRanks.has(b.name);
        if (earlyA !== earlyB) return earlyA ? -1 : 1;
        if (earlyA) return b.level - a.level || earlyRanks.get(a.name) - earlyRanks.get(b.name);
      }
      const first = ranks.get(a.name);
      const second = ranks.get(b.name);
      return Number(second?.first ?? false) - Number(first?.first ?? false)
        || (second?.band ?? b.level) - (first?.band ?? a.level)
        || (first?.index ?? ranks.size) - (second?.index ?? ranks.size)
        || b.level - a.level;
    });

    // Choose recommendations before applying ownership. A shared slot can have
    // several top picks, but none of them should be another pick's alternative.
    const physicalSlots = new Set(rules.preferPhysical
      ? eligible.filter(item => item.protection.includes("Physical") &&
        !rules.preferPhysicalExcept?.includes(slot(item))).map(slot) : []);
    const covered = new Set();
    const best = new Set();
    const alternatives = [];
    for (const item of eligible) {
      const key = slot(item);
      const extra = rules.alsoBuy?.includes(item.name) || level <= (rules.alsoBuyUntil?.[item.name] ?? -1);
      const preferred = !rules.alternativesOnly?.includes(item.name) &&
        (!physicalSlots.has(key) || item.protection.includes("Physical"));
      if (extra || (preferred && !covered.has(key))) {
        best.add(item);
        covered.add(key);
      } else alternatives.push(item);
    }
    // An alternative can unlock before the first recommendation for its slot.
    const lists = {
      buy: [...best],
      owned: eligible.filter(item => owned.includes(item.name) && covered.has(slot(item))),
      alternatives: alternatives.filter(item => covered.has(slot(item))),
      alternativesFor: item => best.has(item) ? alternatives.filter(other => slot(other) === slot(item)) : []
    };
    // Reorder purchases without changing which item wins its slot.
    for (const rule of rules.buyBefore ?? []) {
      if (level < rule.from || level > rule.until) continue;
      const target = lists.buy.findIndex(item => item.name === rule.target);
      if (target < 0) continue;
      const move = lists.buy.slice(target + 1).filter(item => rule.items.includes(item.name));
      if (!move.length) continue;
      lists.buy = lists.buy.filter(item => !move.includes(item));
      lists.buy.splice(lists.buy.findIndex(item => item.name === rule.target), 0, ...move);
    }
    for (const rule of rules.buyAfter ?? []) {
      if (level < rule.from || level > (rule.until ?? Infinity)) continue;
      if (!lists.buy.some(item => item.name === rule.target)) continue;
      const move = lists.buy.filter(item => item.name !== rule.target && rule.items.includes(item.name));
      lists.buy = lists.buy.filter(item => !move.includes(item));
      lists.buy.splice(lists.buy.findIndex(item => item.name === rule.target) + 1, 0, ...move);
    }
    // Delay only the Flamingo amulet, leaving the other amulets near the weapons.
    const flamingo = lists.buy.findIndex(item => item.name.startsWith("Flamingo Amulet"));
    if (flamingo >= 0 && rules.flamingoAfter) {
      const last = lists.buy.findLastIndex(item => rules.flamingoAfter === "physical"
        ? item.protection.includes("Physical") && item.type !== "Amulet"
        : rules.flamingoAfter.includes(item.type));
      if (last > flamingo) {
        const [amulet] = lists.buy.splice(flamingo, 1);
        lists.buy.splice(last, 0, amulet);
      }
    }
    // Group the displayed purchases after choosing each slot's recommendation.
    const matchesGroup = (item, group) => {
      const weapon = item.type === "Weapon" || item.type.endsWith(" Weapon");
      if (group === "Weapon") return weapon;
      if (group === "Rending Weapon") return weapon && item.name.startsWith("Rending ");
      if (group === "Elemental Weapon") return weapon && item.element && item.element !== "Physical"
        && !item.name.startsWith("Rending ");
      return item.type === group || item.name === group;
    };
    for (const rule of rules.buyGroups ?? []) {
      if (level < rule.from || level > (rule.until ?? Infinity)) continue;
      if (rule.groups) {
        const groupIndex = item => {
          const index = rule.groups.findIndex(group => group.some(name => matchesGroup(item, name)));
          return index < 0 ? rule.groups.length : index;
        };
        lists.buy.sort((a, b) => groupIndex(a) - groupIndex(b));
      }
      if (rule.last) {
        const last = rule.last.flatMap(name => lists.buy.filter(item => item.name === name));
        lists.buy = [...lists.buy.filter(item => !rule.last.includes(item.name)), ...last];
      }
    }
    // Keep owned recommendations as ordering anchors until all purchase rules have run.
    lists.buy = lists.buy.filter(item => !owned.includes(item.name));
    return lists;
  }

  const storageKey = "tibiapal.equipmentPriority.v1";
  const skills = ["Sword", "Club", "Axe"];
  const elementNames = new Set(["Physical", "Fire", "Ice", "Earth", "Energy", "Death", "Holy"]);
  const elementPattern = new RegExp("\\b(" + [...elementNames].join("|") + ")\\b", "g");
  const splitElementText = text => text.split(elementPattern).filter(Boolean);
  const validLevel = level => Number.isSafeInteger(level) && level > 0;

  function readState(saved, catalog) {
    const owned = {};
    for (const vocation of Object.keys(catalog)) {
      const names = saved?.owned?.[vocation];
      owned[vocation] = Array.isArray(names) ? names.filter(name => typeof name === "string") : [];
    }
    return {
      vocation: typeof saved?.vocation === "string" && Object.hasOwn(catalog, saved.vocation)
        ? saved.vocation : "paladin",
      level: validLevel(saved?.level) ? saved.level : 500,
      skill: skills.includes(saved?.skill) ? saved.skill : "Sword",
      owned
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { plan, readState, priorityItems, splitElementText };
    return;
  }

  const byId = id => document.getElementById("ep-" + id);
  const catalog = JSON.parse(byId("catalog").textContent);
  const priorities = JSON.parse(byId("priority").textContent);
  for (const vocation of Object.keys(catalog)) {
    catalog[vocation] = priorityItems(catalog[vocation], priorities[vocation]);
  }
  const level = byId("level");
  const skill = byId("skill");
  const items = byId("items");
  const dialog = byId("dialog");
  const options = byId("options");
  const protection = byId("protection");
  const vocations = document.querySelectorAll(".ep-vocations button");
  const views = document.querySelectorAll(".ep-views button");
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    // Start with defaults if storage is unavailable or invalid.
  }
  const state = readState(saved, catalog);
  level.value = state.level;
  skill.value = state.skill;
  let view = "buy";

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Keep choices in memory when storage is unavailable.
    }
  }

  function select(buttons, value) {
    for (const button of buttons) {
      const active = button.value === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function appendElementText(node, text) {
    for (const part of splitElementText(text)) {
      node.append(elementNames.has(part)
        ? element("span", "ep-element ep-element-" + part.toLowerCase(), part) : part);
    }
  }

  function showItem(container, item) {
    const wiki = item.wiki || item.name.replaceAll(" ", "_");
    const sprite = element("img", "ep-icon");
    sprite.src = item.sprite || "/images/equipment/" + (item.image || wiki + ".gif");
    sprite.width = sprite.height = 32;
    sprite.alt = "";

    const info = element("div", "ep-info");
    const link = element("a", "ep-name", item.name);
    link.href = "https://tibia.fandom.com/wiki/" + wiki;
    link.target = "_blank";
    link.rel = "noopener";
    const details = [item.level ? "Level " + item.level : "Any level", item.type];
    if (item.skillBonus) details.push(item.skill + " Fighting +" + item.skillBonus);
    if (item.bonus) details.push(item.bonus);
    if (item.attack !== undefined) details.push("Attack " + item.attack +
      (item.elementalAttack ? " + " + item.elementalAttack + " " + item.element : ""));
    if (item.defense !== undefined) details.push("Defense " + item.defense);
    if (item.imbuements !== undefined) details.push(item.imbuements + " imbuement slot" + (item.imbuements === 1 ? "" : "s"));
    if (item.hands === 2) details.push("Two-handed");
    if (item.element) details.push(item.element + " damage");
    const meta = element("div", "ep-meta");
    appendElementText(meta, details.join(" · "));
    if (item.protection !== "None") {
      const protection = element("span", "ep-protection");
      appendElementText(protection, item.protection + " protection");
      meta.append(" · ", protection);
    }
    info.append(link, meta);
    container.append(sprite, info);
  }

  function ownership(item, onChange) {
    const label = element("label", "ep-check");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = state.owned[state.vocation].includes(item.name);
    check.setAttribute("aria-label", "Own " + item.name);
    check.addEventListener("change", () => {
      const owned = state.owned[state.vocation];
      if (check.checked) owned.push(item.name);
      else state.owned[state.vocation] = owned.filter(name => name !== item.name);
      save();
      onChange();
    });
    label.append(check, element("span", "", "Owned"));
    return label;
  }

  function openAlternatives(item, choices) {
    let changed = false;
    const pick = byId("pick");
    pick.replaceChildren();
    showItem(pick, item);
    options.replaceChildren();
    const starters = element("ul", "ep-starters");
    const protections = new Set();
    for (const choice of choices) {
      const li = element("li", "ep-row");
      showItem(li, choice);
      li.append(ownership(choice, () => { changed = true; }));
      if (choice.protection !== "None") {
        li.dataset.protection = choice.protection;
        for (const type of choice.protection.split(", ")) protections.add(type);
      }
      const starter = item.type.endsWith(" Weapon") && item.element === "Physical" &&
        item.level >= 200 && choice.level < 200;
      (starter ? starters : options).append(li);
    }
    if (starters.children.length) {
      const more = element("details", "ep-more");
      more.append(element("summary", "", "Starter weapons (" + starters.children.length + ")"), starters);
      const li = element("li", "");
      li.append(more);
      options.append(li);
    }
    protection.hidden = !!item.element || choices.length < 5 || protections.size < 2;
    if (!protection.hidden) {
      const filters = [...protections].sort().map(type => new Option(type, type));
      protection.replaceChildren(new Option("All protections", ""), ...filters);
    }
    // Keep the list and scroll position stable while checking several alternatives.
    dialog.onclose = () => {
      if (!changed) return;
      render();
      const trigger = Array.from(items.querySelectorAll(".ep-compare")).find(button => button.value === item.name);
      trigger?.focus({ preventScroll: true });
    };
    dialog.showModal();
    options.scrollTop = 0;
  }

  function row(item, index, choices) {
    const li = element("li", "ep-row");
    if (view === "buy") li.append(element("span", "ep-rank", String(index + 1)));
    showItem(li, item);
    if (choices.length) {
      const button = element("button", "ep-compare", "Alternatives (" + choices.length + ")");
      button.type = "button";
      button.value = item.name;
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-label", "Alternatives for " + item.name + " (" + choices.length + ")");
      button.addEventListener("click", () => openAlternatives(item, choices));
      li.append(button);
    }
    li.append(ownership(item, () => {
      render();
      const next = items.children[Math.min(index, items.children.length - 1)];
      const target = next ? next.querySelector("input") : document.querySelector(".ep-views .active");
      target.focus({ preventScroll: true });
    }));
    return li;
  }

  function render() {
    const { vocation, owned } = state;
    const valid = validLevel(level.valueAsNumber);
    const lists = plan(catalog[vocation], priorities[vocation], valid ? state.level : -1,
      state.skill, owned[vocation]);
    select(vocations, vocation);
    select(views, view);
    byId("skill-field").hidden = vocation !== "knight";
    for (const button of views) {
      button.querySelector("span").textContent = "(" + lists[button.value].length + ")";
    }

    let summary = "";
    if (!valid) summary = "Enter a whole level of 1 or higher.";
    else if (!lists.buy.length && !lists.owned.length) {
      const first = Math.min(...catalog[vocation].map(item => item.level));
      summary = "Recommendations for this vocation start at level " + first + ".";
    } else if (view === "owned") {
      if (!lists.owned.length) summary = "You haven’t marked any of this gear as owned yet.";
    } else if (!lists.buy.length) summary = "You own every recommended item at this level.";
    byId("summary").textContent = summary;
    byId("summary").hidden = !summary;
    items.dataset.view = view;
    items.replaceChildren(...lists[view].map((item, index) => row(item, index, lists.alternativesFor(item))));
  }

  protection.addEventListener("change", () => {
    for (const row of options.children) {
      row.hidden = !!protection.value && !row.dataset.protection?.includes(protection.value);
    }
    options.scrollTop = 0;
  });
  byId("close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
  for (const button of vocations) {
    button.addEventListener("click", () => {
      state.vocation = button.value;
      view = "buy";
      save();
      render();
    });
  }
  for (const button of views) {
    button.addEventListener("click", () => {
      view = button.value;
      render();
    });
  }
  level.addEventListener("input", () => {
    if (validLevel(level.valueAsNumber)) {
      state.level = level.valueAsNumber;
      save();
    }
    render();
  });
  skill.addEventListener("change", () => {
    state.skill = skill.value;
    save();
    render();
  });
  render();
})();
