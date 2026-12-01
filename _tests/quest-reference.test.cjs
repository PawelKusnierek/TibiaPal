const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const quests = JSON.parse(fs.readFileSync(path.join(root, '_data/quests/allquests.json'), 'utf8'));

function loadReference() {
  const nodes = new Map();
  const html = fs.readFileSync(path.join(root, 'quest-reference.html'), 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(match[1], { value: '', textContent: '', hidden: false });
  for (const [id, value] of Object.entries({ level_filter: '0', team_filter: 'All', boss_filter: 'All', hunt_filter: 'All' })) nodes.get(id).value = value;
  const body = {
    rows: quests.map(quest => ({ style: {}, cells: [
      { textContent: String(quest.rec_level) }, { textContent: quest.name },
      ...['doable_solo', 'boss_access', 'hunt_access'].map(key => ({ textContent: quest[key], dataset: { value: quest[key] } })),
      { textContent: quest.other },
    ] })),
    querySelectorAll() { return this.rows; },
    appendChild(row) { this.rows = this.rows.filter(existing => existing !== row); this.rows.push(row); },
  };
  Object.defineProperty(nodes.get('quest_table'), 'rows', { get: () => [{ cells: [] }, ...body.rows] });
  let initialize;
  const context = vm.createContext({ document: {
    getElementById: id => nodes.get(id),
    querySelector: () => body,
    addEventListener: (event, callback) => { if (event === 'DOMContentLoaded') initialize = callback; },
  } });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/quest_reference.js'), 'utf8'), context);
  initialize();
  const visible = () => body.rows.filter(row => row.style.display !== 'none');
  return { context, nodes, body, visible };
}

test('all 63 quests are initially visible in level and name order', () => {
  const { visible, nodes } = loadReference();
  const rows = visible();
  assert.equal(rows.length, 63);
  assert.equal(nodes.get('quest_count').textContent, '63 of 63 quests');
  for (let i = 1; i < rows.length; i++) {
    const previous = Number(rows[i - 1].cells[0].textContent), current = Number(rows[i].cells[0].textContent);
    assert.ok(previous <= current);
    if (previous === current) assert.ok(rows[i - 1].cells[1].textContent.toLowerCase().localeCompare(rows[i].cells[1].textContent.toLowerCase()) <= 0);
  }
});

test('search matches names and rewards regardless of case', () => {
  const { context: c, nodes, visible } = loadReference();
  nodes.get('quest_search').value = "  LION'S ROCK  ";
  c.apply_filters();
  assert.equal(visible().length, 1);
  assert.equal(visible()[0].cells[1].textContent, "Lion's Rock Quest");
  nodes.get('quest_search').value = 'boat shortcuts';
  c.apply_filters();
  assert.ok(visible().some(row => row.cells[1].textContent === 'Killing in the Name of... Quest'));
  assert.ok(visible().every(row => (row.cells[1].textContent + ' ' + row.cells[5].textContent).toLowerCase().includes('boat shortcuts')));
});

test('level, solo, boss and hunting filters compose with the search field', () => {
  const { context: c, nodes, visible } = loadReference();
  nodes.get('level_filter').value = '200+';
  nodes.get('team_filter').value = 'No';
  nodes.get('boss_filter').value = 'Yes';
  nodes.get('hunt_filter').value = 'Yes';
  c.apply_filters();
  const expected = quests.filter(quest => quest.rec_level >= 200 && quest.doable_solo === 'No' && quest.boss_access === 'Yes' && quest.hunt_access === 'Yes');
  assert.ok(expected.length > 0);
  assert.deepEqual(visible().map(row => row.cells[1].textContent).sort(), expected.map(quest => quest.name).sort());
  nodes.get('quest_search').value = expected[0].name;
  c.apply_filters();
  assert.ok(visible().length > 0);
  assert.ok(visible().every(row => row.cells[1].textContent.includes(expected[0].name)));
});

test('no matches show an empty state and clearing filters restores all quests', () => {
  const { context: c, nodes, visible } = loadReference();
  nodes.get('quest_search').value = 'not-a-quest-name';
  c.apply_filters();
  assert.equal(visible().length, 0);
  assert.equal(nodes.get('quest_count').textContent, '0 of 63 quests');
  assert.equal(nodes.get('quest_empty').hidden, false);
  assert.equal(nodes.get('quest_table_wrap').hidden, true);
  c.reset_quest_filters();
  assert.equal(visible().length, 63);
  assert.equal(nodes.get('quest_empty').hidden, true);
  assert.equal(nodes.get('quest_table_wrap').hidden, false);
  assert.equal(nodes.get('quest_search').value, '');
});
