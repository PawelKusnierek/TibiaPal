(() => {
  "use strict";

  function priorityItems(items, rules) {
    return items.filter(item => item.level >= (rules.minItemLevel ?? 0) &&
      !item.name.startsWith("Amber ") && !item.name.includes("Orange Plasma"))
      .map(item => {
        const sprite = rules.rending?.[item.name];
        return sprite ? { ...item, name: "Rending " + item.name, sprite } : item;
      });
  }

  function plan(items, rules, level, skill, owned) {
    // The rank can change the purchase order, never the level requirement.
    const ranks = new Map();
    for (const [band, names] of Object.entries(rules.order)) {
      names.forEach((name, index) => ranks.set(name, { band: Number(band), index }));
    }
    const eligible = items.filter(item =>
      item.level <= level && !rules.skip.includes(item.name) &&
      (!item.type.endsWith(" Weapon") || item.type === skill + " Weapon")
    );
    eligible.sort((a, b) => {
      const first = ranks.get(a.name);
      const second = ranks.get(b.name);
      return (second?.band ?? b.level) - (first?.band ?? a.level)
        || (first?.index ?? ranks.size) - (second?.index ?? ranks.size)
        || b.level - a.level;
    });

    const lists = { buy: [], alternatives: [], owned: [] };
    const covered = new Set();
    for (const item of eligible) {
      // Claim the slot even when owned, so checking an upgrade never promotes a downgrade.
      const slot = item.element || item.type;
      const extra = rules.alsoBuy?.includes(item.name) || level <= (rules.alsoBuyUntil?.[item.name] ?? -1);
      if (owned.includes(item.name)) lists.owned.push(item);
      else if (covered.has(slot) && !extra) lists.alternatives.push(item);
      else lists.buy.push(item);
      covered.add(slot);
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
    return lists;
  }

  const storageKey = "tibiapal.equipmentPriority.v1";
  const skills = ["Sword", "Club", "Axe"];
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
    module.exports = { plan, readState, priorityItems };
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
  const vocations = document.querySelectorAll(".ep-vocations button");
  const views = document.querySelectorAll(".ep-views button");
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    byId("storage").textContent = "Could not load saved choices";
  }
  const state = readState(saved, catalog);
  level.value = state.level;
  skill.value = state.skill;
  let view = "buy";

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      byId("storage").textContent = "Saved on this device";
    } catch {
      byId("storage").textContent = "Storage unavailable. Changes last only on this page.";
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

  function row(item, index) {
    const li = element("li", "ep-row");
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
    const details = ["Level " + item.level, item.type];
    if (item.element) details.push(item.element + " damage");
    if (item.protection !== "None") details.push("Protection · " + item.protection);
    info.append(link, element("div", "ep-meta", details.join(" · ")));
    const note = priorities[state.vocation].notes[item.name];
    if (note && view !== "owned") info.append(element("p", "ep-note", note));

    const label = element("label", "ep-check");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = view === "owned";
    check.setAttribute("aria-label", "Own " + item.name);
    check.addEventListener("change", () => {
      const owned = state.owned[state.vocation];
      if (check.checked) owned.push(item.name);
      else state.owned[state.vocation] = owned.filter(name => name !== item.name);
      save();
      render();
      const next = items.children[Math.min(index, items.children.length - 1)];
      const target = next ? next.querySelector("input") : document.querySelector(".ep-views .active");
      target.focus({ preventScroll: true });
    });
    label.append(check, element("span", "", "Owned"));
    if (view === "buy") li.append(element("span", "ep-rank", String(index + 1)));
    li.append(sprite, info, label);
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
    byId("reference").href = "/equipment#" + vocation[0].toUpperCase() + vocation.slice(1);
    for (const button of views) {
      button.querySelector("span").textContent = "(" + lists[button.value].length + ")";
    }

    let summary;
    if (!valid) summary = "Enter a whole level of 1 or higher.";
    else if (!lists.buy.length && !lists.owned.length) {
      const first = Math.min(...catalog[vocation].map(item => item.level));
      summary = "Recommendations for this vocation start at level " + first + ".";
    } else if (view === "owned") {
      summary = lists.owned.length ? "Untick an item to restore it to its list." : "You haven’t marked any of this gear as owned yet.";
    } else if (view === "alternatives") {
      summary = lists.alternatives.length ? "Other options for your budget or a specific hunt." : "No other options at this level.";
    } else if (!lists.buy.length) summary = "You own every recommended item at this level.";
    else summary = "Prioritize the weapon and amulet that suit your main hunt. Check prices on your world.";
    byId("summary").textContent = summary;
    items.dataset.view = view;
    items.replaceChildren(...lists[view].map(row));
  }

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
