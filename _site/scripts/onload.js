document.addEventListener('DOMContentLoaded', () => {
  enable_expandable_div_buttons();
  enable_default_tabs();
  enable_tablinks();
  //comment out below to disable kick embed - without the check it will never be visible/active
  check_livestream();

  initialize_mobile_navigation();
  // Follow the header while the top ad scrolls away or the viewport changes.
  window.addEventListener('scroll', sync_sidebar_position, { passive: true });
  window.addEventListener('resize', sync_sidebar_position);
});



function enable_expandable_div_buttons() {
  var coll = document.getElementsByClassName("expandable-div");
  var i;

  for (i = 0; i < coll.length; i++) {
    coll[i].addEventListener("click", function () {
      this.classList.toggle("active-expanded-div");
      var content = this.nextElementSibling;
      if (content.style.display === "block") {
        content.style.display = "none";
      } else {
        content.style.display = "block";
      }
    });
  }
}

function enable_default_tabs() {
  const hash = location.hash.slice(1);
  if (hash && document.getElementById(hash) && document.getElementById(hash).classList.contains('tabcontent')) {
    initial_show_tab(hash);
    setTimeout(function() { window.scrollTo(0, 0); }, 0);
    return;
  }

  if (location.href.split("/").slice(-1).includes('charm_planner')) {
    initial_show_tab("Major Charms")
  }
  else if (location.href.split("/").slice(-1).includes('equipment')) {
    initial_show_tab("Druid")
  }
  else if (location.href.includes('/hunting')) {
    initial_show_tab("Knight")
  }
  else if (location.href.includes('/monkcontest')) {
    initial_show_tab("Bounties")
  }
  else if (location.href.includes('/wheels')) {
    initial_show_tab("Druid")
  }
  else if (location.href.includes('/proficiency')) {
    initial_show_tab("Druid")
  }
  else if (location.href.includes('/exercise')) {
    initial_show_tab("TargetSkill")
  }
  else if (location.href.includes('/offlinetraining')) {
    initial_show_tab("TargetSkill")
  }
  else if (location.href.includes('/deliveries')) {
    initial_show_tab("Everything")
  }
  else if (location.href.includes('bosstiary')) {
    initial_show_tab("SoloBossesLow")
  }
  else if (location.href.split("/").slice(-1).includes('tasks')) {
    initial_show_tab("EasyTab")
  }
  else if (location.href.includes('/damage-calculator')) {
    initial_show_tab("build-a")
    setTimeout(function() { window.scrollTo(0, 0); }, 0);
  }


}
function show_tab(evt, tab_name) {
  // Declare all variables
  var i, tabcontent, tablinks;

  // Get all elements with class="tabcontent" and hide them
  tabcontent = document.getElementsByClassName("tabcontent");
  for (i = 0; i < tabcontent.length; i++) {
    tabcontent[i].style.display = "none";
  }

  // Get all elements with class="tablinks" and remove the class "active"
  tablinks = document.getElementsByClassName("tablinks");
  for (i = 0; i < tablinks.length; i++) {
    tablinks[i].className = tablinks[i].className.replace(" active", "");
  }

  // Show the current tab, and add an "active" class to the button that opened the tab
  document.getElementById(tab_name).style.display = "block";
  evt.currentTarget.className += " active";
  history.replaceState(null, '', '#' + tab_name);
}

function initial_show_tab(tab_name) {
  // Declare all variables
  var i, tabcontent, tablinks;

  // Get all elements with class="tabcontent" and hide them
  tabcontent = document.getElementsByClassName("tabcontent");
  for (i = 0; i < tabcontent.length; i++) {
    tabcontent[i].style.display = "none";
  }

  // Show the current tab
  document.getElementById(tab_name).style.display = "block";

  // Activate the corresponding tab button (handles hash-based overrides where HTML default differs)
  tablinks = document.getElementsByClassName("tablinks");
  for (i = 0; i < tablinks.length; i++) {
    tablinks[i].className = tablinks[i].className.replace(" active", "");
    var onclick = tablinks[i].getAttribute('onclick');
    if (onclick && onclick.includes("'" + tab_name + "'")) {
      tablinks[i].className += " active";
    }
  }
}

function enable_tablinks() {
  // Enable all tablinks after page is fully loaded
  var tablinks = document.getElementsByClassName("tablinks");
  for (var i = 0; i < tablinks.length; i++) {
    tablinks[i].classList.add("enabled");
  }
}

function sync_sidebar_position() {
  var sidebar = document.getElementById('left-sidebar');
  var header = document.querySelector('.mobile-header');
  if (!sidebar || !header) return;

  // Desktop layout positions these elements itself - don't fight it with inline styles
  if (window.innerWidth > 768) {
    closeNavigation();
    sidebar.style.top = '';
    sidebar.style.height = '';
    sidebar.inert = false;
    return;
  }

  var top = Math.max(0, header.getBoundingClientRect().bottom) + 8;
  sidebar.style.top = top + 'px';
  sidebar.style.height = 'max(0px, calc(100dvh - ' + (top + 12) + 'px))';
  sidebar.inert = !sidebar.classList.contains('expanded');
}

function closeNavigation(restoreFocus = false) {
  var sidebar = document.getElementById('left-sidebar');
  var toggle = document.querySelector('.nav-toggle');
  var backdrop = document.querySelector('.nav-backdrop');
  if (!sidebar || !toggle || !backdrop) return;

  sidebar.classList.remove('expanded');
  sidebar.inert = window.innerWidth <= 768;
  document.body.classList.remove('mobile-nav-open');
  backdrop.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
  toggle.querySelector('.nav-toggle__label').textContent = 'Menu';
  toggle.querySelector('.nav-toggle__icon').textContent = '☰';
  if (restoreFocus) toggle.focus({ preventScroll: true });
}

function toggleNavigation() {
  var sidebar = document.getElementById('left-sidebar');
  var toggle = document.querySelector('.nav-toggle');
  if (!sidebar || !toggle || window.innerWidth > 768) return;
  if (sidebar.classList.contains('expanded')) {
    closeNavigation(true);
    return;
  }

  // Bring the compact header to the top before locking the page underneath.
  document.querySelector('.mobile-header').scrollIntoView({ block: 'start' });
  sidebar.classList.add('expanded');
  sidebar.inert = false;
  document.querySelector('.nav-backdrop').hidden = false;
  document.body.classList.add('mobile-nav-open');
  toggle.setAttribute('aria-expanded', 'true');
  toggle.querySelector('.nav-toggle__label').textContent = 'Close';
  toggle.querySelector('.nav-toggle__icon').textContent = '×';
  sync_sidebar_position();
  var currentLink = sidebar.querySelector('.active a') || sidebar.querySelector('a');
  if (currentLink) {
    currentLink.focus({ preventScroll: true });
    currentLink.scrollIntoView({ block: 'nearest' });
  }
}

function initialize_mobile_navigation() {
  var sidebar = document.getElementById('left-sidebar');
  var toggle = document.querySelector('.nav-toggle');
  var backdrop = document.querySelector('.nav-backdrop');
  if (!sidebar || !toggle || !backdrop) return;

  backdrop.addEventListener('click', () => closeNavigation(true));
  sidebar.addEventListener('click', event => {
    if (window.innerWidth <= 768 && event.target.closest('a')) closeNavigation(true);
  });
  document.addEventListener('keydown', event => {
    if (window.innerWidth > 768 || !sidebar.classList.contains('expanded')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeNavigation(true);
    } else if (event.key === 'Tab') {
      var links = Array.from(sidebar.querySelectorAll('a[href]'));
      var first = links[0] || toggle;
      var last = links[links.length - 1] || toggle;
      // Keep keyboard focus in the drawer and its close button while open.
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        toggle.focus();
      } else if (event.shiftKey && document.activeElement === toggle) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        toggle.focus();
      } else if (!event.shiftKey && document.activeElement === toggle) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  sync_sidebar_position();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', sync_sidebar_position);
  }
}

async function check_livestream() {
  try {
    const live_element = document.getElementById("stream-status");
    const yt_element = document.getElementById("kick-offline");

    // If the advert cards are missing, nothing to do
    if (!live_element || !yt_element) {
      return null;
    }

    // On smaller viewports the right sidebar is hidden; avoid loading the embed and keep layout clean
    if (window.innerWidth < 1401) {
      console.log(`Mobile / narrow viewport detected, disabling Kick embed.`);
      remove_embed(live_element);
      live_element.style.display = "none";
      yt_element.style.display = "";
      return null;
    }

    // Kick’s public API endpoint for channel data
    const response = await fetch(`https://kick.com/api/v2/channels/Kusnier`);
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

    const data = await response.json();

    // Kick API includes a "livestream" object when the channel is live
    const isLive = data.livestream !== null;
    const embed_iframe = live_element.querySelector('iframe');

    // Only advertise the stream when the category being played is Tibia
    const isTibia = isLive && is_tibia_category(data.livestream);
    if (isLive && !isTibia) {
      console.log(`Stream is LIVE but the category is not Tibia, hiding the embed.`);
    }

    if (isTibia && data.livestream.viewer_count <= 400) {
      console.log(`Stream is LIVE!`);
      // Show the live advert card and hide the IgłaOTS card
      live_element.style.display = "block";
      yt_element.style.display = "none";

      if (embed_iframe) {
        embed_iframe.src = 'https://player.kick.com/Kusnier?autoplay=true&muted=true';
      }
      return true;
    }

    // Not live – fall back to offline advert card
    remove_embed(live_element);
    live_element.style.display = "none";
    yt_element.style.display = "";
    return false;
  } catch (err) {
    console.error(`Failed to check Kick live status: ${err.message}`);

    const live_element = document.getElementById("stream-status");
    const yt_element = document.getElementById("iglaots-display");

    if (live_element && yt_element) {
      remove_embed(live_element);
      live_element.style.display = "none";
      yt_element.style.display = "";
    }
    return null;
  }
}

// Only advertise the embed when the streamed game category is Tibia.
// Kick exposes the category on `livestream.categories[]` (and sometimes a
// singular `category`), so check every shape it may arrive in.
function is_tibia_category(livestream) {
  if (!livestream) {
    return false;
  }

  const candidates = []
    .concat(livestream.categories || [])
    .concat(livestream.category ? [livestream.category] : []);

  return candidates.some(entry => {
    if (!entry) {
      return false;
    }
    const names = [entry.name, entry.slug, entry.category && entry.category.name];
    return names.some(name => typeof name === 'string' && name.toLowerCase().includes('tibia'));
  });
}

function remove_embed(live_element) {
  if (live_element) {
    const iframe = live_element.querySelector('iframe');
    if (iframe) {
      iframe.src = '';
    }
  }
}
