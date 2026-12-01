const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function loadReference() {
  const html = fs.readFileSync(path.join(root, 'equipment.html'), 'utf8');
  const nodes = new Map(), vocations = ['druid', 'knight', 'paladin', 'sorcerer', 'monk'];
  class Element {
    constructor(text = '', inner = '') { this.text = text; this.raw = inner; this.children = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.value = ''; this.listeners = {}; this.classes = new Set(); }
    get textContent() { return this.text + this.children.map(node => node.textContent).join(''); }
    set textContent(text) { this.text = String(text); this.raw = ''; this.children = []; }
    get innerHTML() { return this.raw; }
    appendChild(child) { this.children.push(child); }
    setAttribute(name, value) { this.attrs[name] = value; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    get classList() { return { contains: name => this.classes.has(name) }; }
  }
  function strip(text) { return text.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(match[1], new Element());
  for (const match of html.matchAll(/<select id="([^"]+)"[^>]*>\s*<option value="([^"]+)"/g)) nodes.get(match[1]).value = match[2];
  for (const match of html.matchAll(/<table class="equipment_table" id="([^"]+)"[^>]*>([\s\S]*?)<\/table>/g)) {
    nodes.get(match[1]).rows = [...match[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(row => ({
      style: {}, cells: [...row[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/g)].map(cell => new Element(strip(cell[1]), cell[1])),
    }));
  }
  const tabs = vocations.map(vocation => { const tab = nodes.get(vocation); tab.id = vocation; return tab; });
  tabs[0].classes.add('active');
  const navigation = new Element();
  const reference = { querySelector: () => navigation };
  let initialize;
  const context = vm.createContext({ document: {
    getElementById: id => nodes.get(id) || null,
    getElementsByClassName: () => tabs,
    querySelectorAll: () => tabs,
    querySelector: () => reference,
    createElement: () => new Element(),
    createTextNode: text => new Element(text),
    addEventListener: (name, callback) => { if (name === 'DOMContentLoaded') initialize = callback; },
  }, setTimeout: callback => callback() });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/equipment.js'), 'utf8'), context);
  initialize();
  function choose(vocation) {
    tabs.forEach(tab => { tab.classes.clear(); if (tab.id === vocation) tab.classes.add('active'); });
    navigation.listeners.click();
  }
  function visible(vocation) { return nodes.get('equipment_table_' + vocation).rows.slice(1).filter(row => row.style.display !== 'none'); }
  return { context, nodes, choose, visible };
}

test('all 413 items remain available and protection badges preserve filterable text', () => {
  const { nodes, visible } = loadReference();
  const totals = { druid: 67, knight: 129, paladin: 72, sorcerer: 68, monk: 77 };
  for (const [vocation, count] of Object.entries(totals)) {
    assert.equal(visible(vocation).length, count);
    assert.equal(nodes.get('equipment_count_' + vocation).textContent, `${count} of ${count} items`);
    for (const row of visible(vocation)) assert.ok(row.cells[4].children.some(node => node.className === 'eq-protection'));
  }
});

test('case-insensitive item search composes with the existing level, slot and protection filters', () => {
  const { context: c, nodes, visible } = loadReference();
  nodes.get('name_filter_druid').value = '  nightmare  ';
  nodes.get('type_filter_druid').value = 'Boots';
  nodes.get('protection_filter_druid').value = 'Energy';
  nodes.get('level_filter_druid').value = '<200';
  c.apply_filters();
  assert.equal(visible('druid').length, 1);
  assert.match(visible('druid')[0].cells[2].textContent, /Nightmare Boots/);
  assert.equal(nodes.get('equipment_count_druid').textContent, '1 of 67 items');
});

test('knight weapon filters still select the requested weapon family and element', () => {
  const { context: c, nodes, choose, visible } = loadReference();
  choose('knight');
  nodes.get('type_filter_knight').value = 'Weapon';
  nodes.get('weapon_filter_knight').value = 'Sword';
  nodes.get('weapon_damage_type_filter_knight').value = 'Fire';
  c.apply_filters();
  assert.ok(visible('knight').length > 0);
  for (const row of visible('knight')) { assert.match(row.cells[3].textContent, /Sword/); assert.match(row.cells[2].textContent, /Fire/); }
});

test('monk damage filters remain independent of other vocation choices', () => {
  const { context: c, nodes, choose, visible } = loadReference();
  nodes.get('name_filter_druid').value = 'Cobra'; c.apply_filters();
  choose('monk');
  nodes.get('weapon_damage_type_filter_monk').value = 'Energy';
  c.apply_filters();
  assert.ok(visible('monk').length > 0);
  for (const row of visible('monk')) { assert.match(row.cells[3].textContent, /Weapon/); assert.match(row.cells[2].textContent, /Energy/); }
  choose('druid');
  assert.ok(visible('druid').length > 0);
  assert.ok(visible('druid').every(row => row.cells[2].textContent.toLowerCase().includes('cobra')));
});

test('empty results provide a clear state and resetting restores every item', () => {
  const { context: c, nodes, visible } = loadReference();
  nodes.get('name_filter_druid').value = 'not-an-equipment-name';
  c.apply_filters();
  assert.equal(visible('druid').length, 0);
  assert.equal(nodes.get('equipment_empty_druid').hidden, false);
  assert.equal(nodes.get('equipment_table_wrap_druid').hidden, true);
  c.reset_equipment_filters();
  assert.equal(visible('druid').length, 67);
  assert.equal(nodes.get('equipment_empty_druid').hidden, true);
  assert.equal(nodes.get('equipment_table_wrap_druid').hidden, false);
});

test('vocation switching keeps the selected-button state accessible', () => {
  const { nodes, choose } = loadReference();
  choose('paladin');
  for (const vocation of ['druid', 'knight', 'paladin', 'sorcerer', 'monk']) {
    assert.equal(nodes.get(vocation).attrs['aria-pressed'], String(vocation === 'paladin'));
  }
});
