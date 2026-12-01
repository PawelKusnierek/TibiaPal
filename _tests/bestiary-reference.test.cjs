const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function loadReference() {
  const html = fs.readFileSync(path.join(root, 'bestiary.html'), 'utf8');
  const nodes = new Map(), sections = ['normal', 'rapid', 'events'];
  class Element {
    constructor(textContent = '') { this.textContent = textContent; this.value = ''; this.style = {}; this.listeners = {}; this.classes = new Set(); this.attrs = {}; }
    addEventListener(event, callback) { this.listeners[event] = callback; }
    setAttribute(name, value) { this.attrs[name] = value; }
    get classList() { return { contains: name => this.classes.has(name) }; }
  }
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(match[1], new Element());
  for (const match of html.matchAll(/<table class="bestiary_table" id="([^"]+)"[^>]*>([\s\S]*?)<\/table>/g)) {
    nodes.get(match[1]).rows = [{ cells: [] }, ...[...match[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(row => {
      const cells = [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(cell => new Element(cell[1].replace(/<[^>]+>/g, '').trim()));
      return { cells, style: {} };
    }).filter(row => row.cells.length)];
  }
  nodes.get('bestiary_difficulty').value = 'All';
  nodes.get('bestiary_points').value = 'All';
  const tabs = sections.map(section => { const tab = new Element(); tab.section = section; return tab; });
  tabs[0].classes.add('active');
  const nav = new Element(), reference = { querySelector: () => nav };
  let initialize;
  const context = vm.createContext({ document: {
    getElementById: id => nodes.get(id), querySelector: () => reference, querySelectorAll: () => tabs,
    addEventListener: (event, callback) => { if (event === 'DOMContentLoaded') initialize = callback; },
  }, setTimeout: callback => callback() });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/bestiary-reference.js'), 'utf8'), context);
  initialize();
  const visible = section => nodes.get('bestiary_table_' + section).rows.slice(1).filter(row => row.style.display !== 'none');
  function choose(section) { tabs.forEach(tab => { tab.classes.clear(); if (tab.section === section) tab.classes.add('active'); }); nav.listeners.click(); }
  return { context, nodes, visible, tabs, choose };
}

test('all 474 entries start visible across the original three sections', () => {
  const { nodes, visible } = loadReference();
  for (const [section, count] of [['normal', 193], ['rapid', 231], ['events', 50]]) {
    assert.equal(visible(section).length, count);
    assert.equal(nodes.get('bestiary_count_' + section).textContent, `${count} of ${count} entries`);
    assert.equal(nodes.get('bestiary_tab_count_' + section).textContent, String(count));
  }
});

test('search exposes rare-event matches through the category counts', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bestiary_search').value = '  YETI  ';
  nodes.get('bestiary_search').listeners.input();
  assert.equal(visible('normal').length, 0);
  assert.equal(visible('rapid').length, 0);
  assert.equal(visible('events').length, 1);
  assert.equal(visible('events')[0].cells[0].textContent, 'Yeti');
  assert.equal(nodes.get('bestiary_tab_count_events').textContent, '1');
  assert.equal(nodes.get('bestiary_empty_normal').hidden, false);
  assert.equal(nodes.get('bestiary_wrap_normal').hidden, true);
});

test('search includes hunting locations and event names', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bestiary_search').value = 'peninsula';
  nodes.get('bestiary_search').listeners.input();
  assert.ok(visible('normal').length > 0);
  assert.ok(visible('normal').every(row => row.cells[3].textContent.toLowerCase().includes('peninsula')));
  nodes.get('bestiary_search').value = 'lightbearer';
  nodes.get('bestiary_search').listeners.input();
  assert.ok(visible('events').length > 0);
  assert.ok(visible('events').every(row => row.cells[3].textContent.toLowerCase().includes('lightbearer')));
});

test('difficulty and charm point filters compose across all sections', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bestiary_difficulty').value = 'Hard';
  nodes.get('bestiary_points').value = '50';
  nodes.get('bestiary_points').listeners.change();
  assert.ok(visible('events').length > 0);
  for (const section of ['normal', 'rapid', 'events']) {
    for (const row of visible(section)) {
      assert.equal(row.cells[1].textContent, '50');
      assert.equal(row.cells[2].textContent, 'Hard');
    }
  }
});

test('reset restores all entries without changing the selected section', () => {
  const { nodes, visible, choose, tabs } = loadReference();
  choose('events');
  nodes.get('bestiary_search').value = 'not-a-monster';
  nodes.get('bestiary_search').listeners.input();
  assert.equal(visible('events').length, 0);
  nodes.get('bestiary_reset').listeners.click();
  assert.equal(visible('normal').length, 193);
  assert.equal(visible('rapid').length, 231);
  assert.equal(visible('events').length, 50);
  assert.equal(nodes.get('bestiary_empty_events').hidden, true);
  assert.equal(nodes.get('bestiary_wrap_events').hidden, false);
  assert.equal(tabs[2].attrs['aria-pressed'], 'true');
});
