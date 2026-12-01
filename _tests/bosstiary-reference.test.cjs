const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const sections = ['SoloBossesLow', 'SoloBossesHigh', 'TeamBosses', 'EventBosses', 'RaidBosses'];
function loadReference() {
  const html = fs.readFileSync(path.join(root, 'bosstiary.html'), 'utf8'), nodes = new Map();
  class Element {
    constructor(textContent = '') { this.textContent = textContent; this.value = ''; this.style = {}; this.listeners = {}; this.classes = new Set(); this.attrs = {}; }
    addEventListener(event, callback) { this.listeners[event] = callback; }
    setAttribute(name, value) { this.attrs[name] = value; }
    get classList() { return { contains: name => this.classes.has(name) }; }
  }
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(match[1], new Element());
  for (const match of html.matchAll(/<table class="bestiary_table" id="([^"]+)"[^>]*>([\s\S]*?)<\/table>/g)) {
    nodes.get(match[1]).rows = [{ cells: [] }, ...[...match[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(row => ({ style: {}, cells: [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(cell => new Element(cell[1].replace(/<[^>]+>/g, '').trim())) })).filter(row => row.cells.length)];
  }
  const tabs = sections.map(section => { const tab = new Element(); tab.section = section; return tab; }); tabs[0].classes.add('active');
  const nav = new Element(); let initialize;
  const context = vm.createContext({ document: { getElementById: id => nodes.get(id), querySelector: () => ({ querySelector: () => nav }), querySelectorAll: () => tabs, addEventListener: (event, callback) => { if (event === 'DOMContentLoaded') initialize = callback; } }, setTimeout: callback => callback() });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/bosstiary-reference.js'), 'utf8'), context); initialize();
  const visible = section => nodes.get('boss_table_' + section).rows.slice(1).filter(row => row.style.display !== 'none');
  return { context, nodes, tabs, visible };
}
test('all 116 bosses remain visible in their five original categories', () => {
  const { visible } = loadReference();
  assert.deepEqual(sections.map(section => visible(section).length), [21, 12, 60, 11, 12]);
});
test('boss and access search includes every category', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bosstiary_search').value = '  GRIMVALE  '; nodes.get('bosstiary_search').listeners.input();
  assert.ok(visible('SoloBossesLow').length > 0);
  assert.ok(visible('EventBosses').some(row => row.cells[0].textContent === 'Feroxa'));
  for (const section of sections) assert.ok(visible(section).every(row => (row.cells[0].textContent + row.cells[2].textContent).toLowerCase().includes('grimvale')));
});
test('optional level limit composes with search and exposes empty categories', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bosstiary_level').value = '200'; nodes.get('bosstiary_level').listeners.input();
  assert.equal(visible('SoloBossesHigh').length, 0);
  assert.equal(nodes.get('boss_empty_SoloBossesHigh').hidden, false);
  for (const section of sections) assert.ok(visible(section).every(row => Number(row.cells[1].textContent) <= 200));
});
test('clearing filters restores every category', () => {
  const { nodes, visible } = loadReference();
  nodes.get('bosstiary_search').value = 'not-a-boss'; nodes.get('bosstiary_search').listeners.input();
  assert.equal(visible('RaidBosses').length, 0);
  nodes.get('bosstiary_reset').listeners.click();
  assert.deepEqual(sections.map(section => visible(section).length), [21, 12, 60, 11, 12]);
  assert.equal(nodes.get('boss_wrap_RaidBosses').hidden, false);
});
