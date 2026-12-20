(() => {
  "use strict";

  const page = document.querySelector(".hotkeys");
  const tabs = Array.from(page.querySelectorAll(".calc-tabs button"));
  const setups = page.querySelectorAll("[data-vocation]");

  function showSetup(vocation) {
    for (const tab of tabs) {
      tab.classList.toggle("active", tab.value === vocation);
      tab.setAttribute("aria-pressed", tab.value === vocation);
    }
    for (const setup of setups) {
      setup.hidden = setup.dataset.vocation !== vocation;
    }
    if (location.hash !== "#" + vocation) history.replaceState(null, "", "#" + vocation);
  }

  function loadLink() {
    const hash = location.hash.slice(1);
    // Older links may include custom actions. Only use their vocation.
    const selected = new URLSearchParams(hash).get("vocation") || hash;
    showSetup(tabs.some(tab => tab.value === selected) ? selected : tabs[0].value);
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => showSetup(tab.value));
  }

  window.addEventListener("hashchange", loadLink);
  loadLink();
})();
