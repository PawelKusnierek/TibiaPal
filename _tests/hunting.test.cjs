const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const profiles = { knight: ['soloknight', 'weapon_type'], paladin: ['solopaladin', 'runes'], monk: ['solomonk', 'weapon_type'], sorcerer: ['solosorcerer', 'mastery'], druid: ['solodruid', 'playstyle'], teamhunt: ['teamhunt'] };

function loadHunting(initialUrl = 'https://tibiapal.com/hunting') {
  const nodes = new Map(), callbacks = [];
  class Element {
    constructor(text = '') { this.text = text; this.value = ''; this.style = {}; this.attrs = {}; this.checked = false; this.classes = new Set(); this.listeners = {}; this.options = []; }
    get textContent() { return this.text; }
    set textContent(value) { this.text = String(value); }
    set innerHTML(value) { this.text = value.replace(/<[^>]*>/g, ''); }
    get childNodes() { return [{ data: this.text }]; }
    setAttribute(name, value) { this.attrs[name] = value; }
    getAttribute(name) { return this.attrs[name]; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    removeEventListener(name) { delete this.listeners[name]; }
    replaceChildren(...options) { this.options = options; this.value = options[0]?.value || ''; }
    appendChild(option) { this.options.push(option); }
    get classList() { return { toggle: (name, force) => force ? this.classes.add(name) : this.classes.delete(name), add: (...names) => names.forEach(name => this.classes.add(name)), remove: (...names) => names.forEach(name => this.classes.delete(name)), contains: name => this.classes.has(name) }; }
  }
  const tabs = [];
  for (const [vocation, [key, field]] of Object.entries(profiles)) {
    const data = JSON.parse(fs.readFileSync(path.join(root, '_data/hunting', key + '.json'), 'utf8').replace(/^\uFEFF/, ''));
    const table = new Element();
    table.rows = [{ cells: Array.from({ length: field ? 5 : 4 }, () => new Element()) }, ...data.map(hunt => ({ style: {}, cells: [hunt.level, hunt.place, hunt.raw_exp, hunt.loot, ...(field ? [hunt[field]] : [])].map(text => new Element(text)) }))];
    table.querySelector = query => query === 'tbody' ? table : table.rows[0];
    table.querySelectorAll = () => table.rows;
    table.appendChild = row => { table.rows.splice(table.rows.indexOf(row), 1); table.rows.push(row); };
    nodes.set('hunting_table_' + vocation, table);
    for (const prefix of ['levelFilter_', 'rawExpFilter_', 'lootFilter_', 'hunting_count_', 'hunting_wrap_', 'hunting_empty_']) nodes.set(prefix + vocation, new Element());
    if (['knight', 'monk', 'sorcerer'].includes(vocation)) { const select = new Element(); select.value = 'All'; select.options = ['All', 'Physical', 'Ice', 'Energy', 'Fire', 'Earth', 'Death'].map(value => ({ value })); nodes.set('weaponTypeFilter_' + vocation, select); }
    const button = new Element(); button.id = vocation; tabs.push(button);
    const title = vocation[0].toUpperCase() + vocation.slice(1);
    nodes.set(title, new Element());
  }
  tabs[0].classes.add('active');
  nodes.set('bothForksFilter_druid', new Element());
  nodes.set('hunting_share_status', new Element());
  const navigation = new Element();
  const window = { location: { href: initialUrl }, history: { state: null, replaceState(state, title, href) { this.state = state; window.location.href = String(href); } }, navigator: { clipboard: { async writeText(text) { window.copied = text; } } } };
  const context = vm.createContext({ window, URL, document: {
    getElementById: id => nodes.get(id) || null, createElement: () => new Element(),
    getElementsByClassName: name => name === 'tablinks' ? tabs : Object.keys(profiles).map(vocation => nodes.get(vocation[0].toUpperCase() + vocation.slice(1))),
    querySelector: () => navigation, querySelectorAll: () => tabs,
    addEventListener: (event, callback) => callbacks.push(callback),
  }, setTimeout: callback => callback() });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/hunting.js'), 'utf8'), context);
  callbacks.forEach(callback => callback());
  const visible = vocation => nodes.get('hunting_table_' + vocation).rows.slice(1).filter(row => row.style.display !== 'none');
  return { context, nodes, tabs, visible, window, navigation };
}

test('all 887 hunting entries survive initialization and appear in result counts', () => {
  const { nodes, visible } = loadHunting();
  const totals = { knight: 142, paladin: 182, monk: 168, sorcerer: 170, druid: 169, teamhunt: 56 };
  for (const [vocation, total] of Object.entries(totals)) {
    assert.equal(visible(vocation).length, total);
    assert.equal(nodes.get('hunting_count_' + vocation).textContent, `${total} of ${total} places`);
  }
});

test('character level and setup filters compose, with suitable hunts sorted by raw exp', () => {
  const { context: c, nodes, visible } = loadHunting();
  nodes.get('levelFilter_knight').value = '300';
  nodes.get('weaponTypeFilter_knight').value = 'Ice';
  c.apply_combined_filters('knight');
  const rows = visible('knight');
  assert.ok(rows.length > 0);
  for (const row of rows) { assert.ok(parseInt(row.cells[0].textContent) <= 300); assert.match(row.cells[4].textContent, /Ice/); }
  const exp = rows.map(row => c.extractExpValue(row.cells[2].textContent));
  assert.deepEqual(exp, [...exp].sort((a, b) => b - a));
});

test('Druid both-forks selection never filters another vocation or breaks teamhunts', () => {
  const { context: c, nodes, visible } = loadHunting();
  nodes.get('bothForksFilter_druid').checked = true;
  c.apply_combined_filters('druid');
  assert.ok(visible('druid').length > 0);
  assert.ok(visible('druid').every(row => /Forked Thorns/.test(row.cells[4].textContent) && /Forked Glacier/.test(row.cells[4].textContent)));
  c.apply_combined_filters('knight'); c.apply_combined_filters('teamhunt');
  assert.equal(visible('knight').length, 142);
  assert.equal(visible('teamhunt').length, 56);
});

test('empty states and clearing filters restore every row and ascending level order', () => {
  const { context: c, nodes, visible } = loadHunting();
  nodes.get('levelFilter_monk').value = '1'; c.apply_combined_filters('monk');
  assert.equal(visible('monk').length, 0);
  assert.equal(nodes.get('hunting_empty_monk').hidden, false);
  assert.equal(nodes.get('hunting_wrap_monk').hidden, true);
  c.reset_hunting_filters('monk');
  assert.equal(visible('monk').length, 168);
  assert.equal(nodes.get('hunting_empty_monk').hidden, true);
  assert.equal(nodes.get('hunting_wrap_monk').hidden, false);
  const levels = visible('monk').map(row => parseInt(row.cells[0].textContent));
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
});

test('sorting via header controls preserves all entries and announces its direction', () => {
  const { nodes, visible } = loadHunting();
  const table = nodes.get('hunting_table_paladin');
  table.rows[0].cells[3].listeners.click();
  assert.equal(visible('paladin').length, 182);
  assert.equal(table.rows[0].cells[3].attrs['aria-sort'], 'descending');
  table.rows[0].cells[3].listeners.click();
  assert.equal(table.rows[0].cells[3].attrs['aria-sort'], 'ascending');
});

test('raw exp and loot thresholds filter every vocation and clearing restores its entries', () => {
  const { context: c, nodes, visible } = loadHunting();
  const html = fs.readFileSync(path.join(root, 'hunting.html'), 'utf8');
  for (const vocation of Object.keys(profiles)) {
    const original = visible(vocation);
    for (const prefix of ['rawExpFilter_', 'lootFilter_']) assert.ok(html.includes(`id="${prefix}${vocation}"`));
    nodes.get('rawExpFilter_' + vocation).value = '1000';
    nodes.get('lootFilter_' + vocation).value = '100000';
    nodes.get('rawExpFilter_' + vocation).listeners.change();
    const expected = original.filter(row => /\d/.test(row.cells[2].textContent) && c.extractExpValue(row.cells[2].textContent) >= 1000 && /\d/.test(row.cells[3].textContent) && c.extractLootValue(row.cells[3].textContent) >= 100000);
    assert.deepEqual(visible(vocation), expected);
    c.reset_hunting_filters(vocation);
    assert.equal(nodes.get('rawExpFilter_' + vocation).value, '');
    assert.equal(nodes.get('lootFilter_' + vocation).value, '');
    assert.equal(visible(vocation).length, original.length);
  }
});

test('decimal raw exp and money thresholds compose with character level and weapon type', () => {
  const { context: c, nodes, visible } = loadHunting();
  nodes.get('levelFilter_knight').value = '300';
  nodes.get('weaponTypeFilter_knight').value = 'Ice';
  nodes.get('rawExpFilter_knight').value = '500';
  nodes.get('lootFilter_knight').value = '10000';
  nodes.get('lootFilter_knight').listeners.change();
  assert.ok(visible('knight').length > 0);
  for (const row of visible('knight')) {
    assert.ok(parseInt(row.cells[0].textContent) <= 300);
    assert.match(row.cells[4].textContent, /Ice/);
    assert.ok(c.extractExpValue(row.cells[2].textContent) >= 500);
    assert.ok(c.extractLootValue(row.cells[3].textContent) >= 10000);
  }
  assert.equal(visible('paladin').length, 182);
});

test('minimum values include their boundary and treat unknown data separately from zero', () => {
  const { context: c, nodes, visible } = loadHunting();
  const [a, b, unknown] = visible('monk');
  a.cells[2].textContent = '1.0kk'; a.cells[3].textContent = '-50k';
  b.cells[2].textContent = '1000k'; b.cells[3].textContent = '500k';
  unknown.cells[2].textContent = '-'; unknown.cells[3].textContent = '-';
  nodes.get('rawExpFilter_monk').value = '1000'; c.apply_combined_filters('monk');
  assert.ok(visible('monk').includes(a)); assert.ok(visible('monk').includes(b));
  assert.ok(!visible('monk').includes(unknown));
  nodes.get('lootFilter_monk').value = '500000'; c.apply_combined_filters('monk');
  assert.ok(visible('monk').includes(b)); assert.ok(!visible('monk').includes(a));
  nodes.get('rawExpFilter_monk').value = '';
  nodes.get('lootFilter_monk').value = '0'; c.apply_combined_filters('monk');
  assert.ok(!visible('monk').includes(a)); assert.ok(!visible('monk').includes(unknown));
  nodes.get('lootFilter_monk').value = ''; c.apply_combined_filters('monk');
  assert.equal(visible('monk').length, 168);
});

test('raw exp and money filters combine with Druid both-forks selection', () => {
  const { context: c, nodes, visible } = loadHunting();
  nodes.get('bothForksFilter_druid').checked = true;
  c.apply_combined_filters('druid');
  const recorded = visible('druid')[0];
  recorded.cells[2].textContent = '2.0kk'; recorded.cells[3].textContent = '500k';
  c.setupHuntingThresholds('druid');
  nodes.get('rawExpFilter_druid').value = '2000';
  nodes.get('lootFilter_druid').value = '500000';
  c.apply_combined_filters('druid');
  assert.ok(visible('druid').length > 0);
  for (const row of visible('druid')) {
    assert.match(row.cells[4].textContent, /Forked Thorns/); assert.match(row.cells[4].textContent, /Forked Glacier/);
    assert.ok(/\d/.test(row.cells[2].textContent)); assert.ok(/\d/.test(row.cells[3].textContent));
    assert.ok(c.extractLootValue(row.cells[3].textContent) >= 0);
  }
});

test('loot notation supports decimal commas, suffixes, and bare thousands', () => {
  const { context: c } = loadHunting();
  for (const [text, expected] of [['1,5kk', 1500000], ['1.5kk', 1500000], ['250', 250000], ['250k', 250000], ['1,5m', 1500000], ['-50', -50000], ['−50k', -50000], ['0', 0]]) {
    assert.equal(c.extractLootValue(text), expected, text);
  }
  assert.equal(c.huntingMetric('-', 1000), null);
});

test('dropdowns contain normalized, unique, numerically ordered values from the data', () => {
  const { nodes } = loadHunting();
  const options = nodes.get('lootFilter_knight').options;
  const amounts = options.slice(1).map(option => Number(option.value));
  assert.deepEqual(amounts, [...new Set(amounts)].sort((a, b) => a - b));
  assert.ok(options.some(option => option.value === '1500000' && option.textContent === '1.5kk gp/h or higher'));
  assert.ok(options.some(option => option.value === '250000' && option.textContent === '250k gp/h or higher'));
  assert.equal(nodes.get('lootFilter_teamhunt').disabled, true);
});

test('changing filters updates a shareable URL and opening it restores identical results', () => {
  const { context: c, nodes, visible, window } = loadHunting();
  window.history.state = { existing: 'state' };
  nodes.get('levelFilter_knight').value = '400';
  nodes.get('weaponTypeFilter_knight').value = 'Ice';
  nodes.get('rawExpFilter_knight').value = '1000';
  nodes.get('lootFilter_knight').value = '250000';
  nodes.get('lootFilter_knight').listeners.change();
  const url = new URL(window.location.href);
  assert.equal(url.searchParams.get('level'), '400');
  assert.equal(url.searchParams.get('weapon'), 'Ice');
  assert.equal(url.searchParams.get('exp'), '1kk');
  assert.equal(url.searchParams.get('loot'), '250k');
  assert.equal(window.history.state.existing, 'state');
  const restored = loadHunting(url.href);
  assert.equal(restored.nodes.get('rawExpFilter_knight').value, '1000');
  assert.equal(restored.nodes.get('lootFilter_knight').value, '250000');
  assert.deepEqual(restored.visible('knight').map(row => row.cells.map(cell => cell.textContent)), visible('knight').map(row => row.cells.map(cell => cell.textContent)));
});

test('shared URLs restore vocation, decimal-comma loot values, and thresholds absent from the data', () => {
  const { nodes, tabs, window } = loadHunting('https://tibiapal.com/hunting?vocation=paladin&loot=1%2C5kk&exp=2450k');
  assert.equal(tabs.find(tab => tab.classes.has('active')).id, 'paladin');
  assert.equal(nodes.get('Paladin').style.display, 'block');
  assert.equal(nodes.get('Knight').style.display, 'none');
  assert.equal(nodes.get('lootFilter_paladin').value, '1500000');
  assert.equal(nodes.get('rawExpFilter_paladin').value, '2450');
  assert.ok(nodes.get('rawExpFilter_paladin').options.some(option => option.value === '2450'));
  assert.equal(new URL(window.location.href).searchParams.get('loot'), '1.5kk');
});

test('vocation switching, Druid forks, and clearing filters keep URL parameters current', () => {
  const { context: c, nodes, tabs, navigation, window } = loadHunting('https://tibiapal.com/hunting?vocation=druid&forks=1&level=1000&utm_source=guild');
  assert.equal(nodes.get('bothForksFilter_druid').checked, true);
  const knight = tabs.find(tab => tab.id === 'knight');
  c.show_tab({ currentTarget: knight }, 'Knight'); navigation.listeners.click();
  let url = new URL(window.location.href);
  assert.equal(url.searchParams.get('vocation'), 'knight');
  assert.equal(url.searchParams.has('forks'), false);
  assert.equal(url.searchParams.has('level'), false);
  assert.equal(url.searchParams.get('utm_source'), 'guild');
  nodes.get('lootFilter_knight').value = '0'; c.apply_combined_filters('knight');
  assert.equal(new URL(window.location.href).searchParams.get('loot'), '0k');
  c.reset_hunting_filters('knight');
  url = new URL(window.location.href);
  assert.equal(url.searchParams.has('loot'), false);
  assert.equal(url.searchParams.has('exp'), false);
  assert.equal(url.searchParams.get('utm_source'), 'guild');
});

test('Copy link copies the current filters and reports success', async () => {
  const { context: c, nodes, window } = loadHunting('https://tibiapal.com/hunting?vocation=monk&loot=250');
  await c.copy_hunting_link();
  assert.equal(window.copied, window.location.href);
  assert.equal(new URL(window.copied).searchParams.get('loot'), '250k');
  assert.equal(nodes.get('hunting_share_status').textContent, 'Link copied');
});
