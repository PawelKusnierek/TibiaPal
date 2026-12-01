const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const readData = key => JSON.parse(fs.readFileSync(path.join(root, '_data/deliveries', key + '.json'), 'utf8'));
const items = readData('everything');
const groups = [['everything', 'Everything'], ['rashid', 'RashidTab'], ['djinn', 'Djinn'], ['yasir', 'Yasir'], ['telas', 'Telas'], ['gladys', 'Gladys'], ['esrik', 'Esrik'], ['flint', 'Flint'], ['others', 'Others']];

function loadDeliveries() {
  const nodes = new Map(), timers = [];
  class Element {
    constructor(text = '') { this.textContent = text; this.value = ''; this.checked = false; this.style = {}; this.attrs = {}; this.classes = new Set(); this.listeners = {}; }
    get classList() { return { add: (...names) => names.forEach(name => this.classes.add(name)), remove: (...names) => names.forEach(name => this.classes.delete(name)), contains: name => this.classes.has(name) }; }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name]; }
    addEventListener(event, callback) { this.listeners[event] = callback; }
    querySelector() { return null; }
  }
  function put(id, element = new Element()) { element.id = id; nodes.set(id, element); return element; }
  const contents = [], tabs = [];
  for (const [key, panel] of groups) {
    const content = put(panel); content.style.display = key === 'everything' ? 'block' : 'none'; contents.push(content);
    const tab = put(key); if (key === 'everything') tab.classes.add('active'); tabs.push(tab);
    const data = key === 'everything' ? items : readData(key).map(name => items.find(item => item.name === name)).filter(Boolean);
    const body = {
      rows: data.map(item => {
        const name = new Element(item.name);
        name.querySelector = () => item.link && item.link !== 'https://youtu.be/' ? { textContent: item.name } : null;
        return { style: {}, cells: [new Element(), name, new Element(item.price), new Element(item.value)] };
      }),
      querySelectorAll() { return this.rows; },
      appendChild(row) { this.rows = this.rows.filter(existing => existing !== row); this.rows.push(row); },
    };
    const header = { cells: Array.from({ length: 4 }, () => new Element()) };
    const table = put('deliveries_table_' + key);
    table.body = body; table.header = header;
    table.querySelector = selector => selector === 'tbody' ? body : header;
    table.querySelectorAll = () => [header, ...body.rows];
    put('delivery_count_' + key); put('delivery_wrap_' + key); put('delivery_empty_' + key);
  }
  put('nameFilter');
  for (const [id, value] of [['veryhigh', 'Very High'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]) {
    const checkbox = put('filter_' + id); checkbox.value = value; checkbox.checked = true;
  }
  let initialize;
  const context = vm.createContext({ document: {
    getElementById: id => nodes.get(id), getElementsByClassName: () => contents,
    querySelectorAll: () => tabs,
    addEventListener: (event, callback) => { if (event === 'DOMContentLoaded') initialize = callback; },
  }, setTimeout: callback => timers.push(callback) });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/deliveries.js'), 'utf8'), context);
  initialize(); timers.splice(0).forEach(callback => callback());
  function choose(key) {
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].classes.clear(); if (groups[i][0] === key) tabs[i].classes.add('active');
      contents[i].style.display = groups[i][0] === key ? 'block' : 'none';
    }
    nodes.get(key).listeners.click();
  }
  const visible = key => nodes.get('deliveries_table_' + key).body.rows.filter(row => row.style.display !== 'none');
  return { context, nodes, choose, visible };
}

test('all 478 items survive initial sorting with separate table headers', () => {
  const { nodes, visible } = loadDeliveries();
  const rows = visible('everything');
  assert.equal(rows.length, 478);
  assert.equal(nodes.get('delivery_count_everything').textContent, '478 of 478 items');
  const valueOrder = { 'Very High': 0, High: 1, Medium: 2, Low: 3 };
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    assert.ok(valueOrder[a.cells[3].textContent] <= valueOrder[b.cells[3].textContent]);
    if (a.cells[3].textContent === b.cells[3].textContent) {
      const aPrice = Number(a.cells[2].textContent.replace(/\s/g, '')), bPrice = Number(b.cells[2].textContent.replace(/\s/g, ''));
      assert.ok(aPrice >= bPrice);
    }
  }
  assert.deepEqual(rows.map(row => row.cells[1].textContent).sort(), items.map(item => item.name).sort());
});

test('name and market filters compose and update counts', () => {
  const { nodes, visible } = loadDeliveries();
  nodes.get('nameFilter').value = '  NIGHTHUNTER  ';
  nodes.get('nameFilter').listeners.input();
  assert.ok(visible('everything').some(row => row.cells[1].textContent === 'Nighthunter Wing'));
  assert.ok(visible('everything').every(row => row.cells[1].textContent.toLowerCase().includes('nighthunter')));
  nodes.get('filter_high').checked = false;
  nodes.get('filter_high').listeners.change();
  assert.ok(visible('everything').every(row => row.cells[3].textContent !== 'High'));
});

test('filters persist while switching between NPC lists', () => {
  const { context: c, nodes, choose, visible } = loadDeliveries();
  nodes.get('nameFilter').value = 'sword'; c.apply_all_filters();
  choose('rashid');
  assert.ok(visible('rashid').length > 0);
  assert.ok(visible('rashid').every(row => row.cells[1].textContent.toLowerCase().includes('sword')));
  assert.equal(nodes.get('rashid').attrs['aria-pressed'], 'true');
  assert.equal(nodes.get('everything').attrs['aria-pressed'], 'false');
  choose('yasir');
  assert.ok(visible('yasir').every(row => row.cells[1].textContent.toLowerCase().includes('sword')));
});

test('no selected values displays an empty state and reset keeps the chosen NPC', () => {
  const { context: c, nodes, choose, visible } = loadDeliveries();
  choose('flint');
  for (const id of ['veryhigh', 'high', 'medium', 'low']) nodes.get('filter_' + id).checked = false;
  c.apply_all_filters();
  assert.equal(visible('flint').length, 0);
  assert.equal(nodes.get('delivery_empty_flint').hidden, false);
  assert.equal(nodes.get('delivery_wrap_flint').hidden, true);
  c.reset_delivery_filters();
  assert.equal(visible('flint').length, 10);
  assert.equal(nodes.get('delivery_empty_flint').hidden, true);
  assert.equal(c.get_active_delivery_tab(), 'Flint');
});

test('column sorting includes every row, compares prices numerically and announces direction', () => {
  const { nodes } = loadDeliveries();
  const table = nodes.get('deliveries_table_everything');
  const price = table.header.cells[2];
  price.listeners.click();
  let values = table.body.rows.map(row => Number(row.cells[2].textContent.replace(/\s/g, '')));
  assert.deepEqual(values, [...values].sort((a, b) => b - a));
  assert.equal(price.attrs['aria-sort'], 'descending');
  price.listeners.click();
  values = table.body.rows.map(row => Number(row.cells[2].textContent.replace(/\s/g, '')));
  assert.deepEqual(values, [...values].sort((a, b) => a - b));
  assert.equal(price.attrs['aria-sort'], 'ascending');
  assert.equal(table.body.rows.length, 478);
});
