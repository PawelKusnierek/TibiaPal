const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(root, 'scripts/tibialootsplit.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'tibialootsplit.html'), 'utf8');
const fixture = `Session data: From 2026-12-01, 10:00:00 to 2026-12-01, 11:00:00
Session: 01:00h
Loot Type: Market
Loot: 1,000,000
Supplies: 400,000
Balance: 600,000
Alice Knight (Leader)
    Loot: 900,000
    Supplies: 100,000
    Balance: 800,000
    Damage: 600,000
    Healing: 100,000
Bob Druid
    Loot: 100,000
    Supplies: 300,000
    Balance: -200,000
    Damage: 400,000
    Healing: 200,000
`;
function setup() {
  const nodes = new Map(), saved = new Map(), alerts = [];
  class Node {
    constructor(tag = 'div') { this.tag = tag; this.children = []; this.style = {}; this.value = ''; this.checked = false; this.hidden = true; this._html = ''; }
    set id(id) { this._id = String(id); nodes.set(this._id, this); }
    get id() { return this._id; }
    setAttribute(name, value) { if (name === 'id') this.id = value; else this[name] = value; }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    get firstChild() { return this.children[0]; }
    get childNodes() { return this.children.length ? this.children : this._html ? [{}] : []; }
    set innerHTML(value) { this._html = value; this.children = []; }
    get innerHTML() { return this._html + this.children.map(child => child._text || '').join(''); }
    set textContent(value) { this.innerHTML = String(value); }
    get textContent() { return this.innerHTML; }
    get cells() { return this.children; }
    get rows() { return this.body.children; }
    insertRow() { return this.appendChild(new Node('tr')); }
    insertCell(index) { const cell = new Node('td'); cell.parentNode = this; this.children.splice(index ?? this.children.length, 0, cell); return cell; }
    deleteRow(index) { this.body.children.splice(index, 1); }
    getElementsByTagName(tag) { return tag === 'tbody' ? [this.body] : []; }
    focus() { this.focused = true; }
    select() { this.selected = true; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(child => child !== this); }
  }
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) { const node = new Node(); node.id = match[1]; }
  const page = new Node(); page.id = 'page-container';
  for (const id of ['extra-expense-table', 'tibialootsplit-history-table']) {
    const table = nodes.get(id); table.body = new Node('tbody'); table.body.appendChild(new Node('tr'));
  }
  const form = nodes.get('tibialootsplitform');
  form.analyserData = nodes.get('analyserData');
  form.reset = () => { form.analyserData.value = ''; mode('regularlootsplit'); };
  function mode(name) { for (const id of ['regularlootsplit', 'extraexpenseslootsplit', 'removeplayerslootsplit']) nodes.get(id).checked = name === id; }
  const context = vm.createContext({
    console, document: { forms: [form], getElementById: id => { assert.ok(nodes.has(String(id)), `Missing element ${id}`); return nodes.get(String(id)); }, querySelector: selector => nodes.get(selector.slice(1)), execCommand: () => true, createElement: tag => new Node(tag), createTextNode: value => ({ _text: String(value) }) },
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    window: { alert: text => alerts.push(text) }, confirm: () => true,
  });
  vm.runInContext(source, context);
  function submit(name = 'regularlootsplit') { mode(name); form.analyserData.value = fixture; context.initial_submit(); }
  return { context, nodes, saved, alerts, submit };
}
test('multiline log produces correct transfers, damage and reusable saved history', () => {
  const { context: c, nodes, saved, submit } = setup();
  submit();
  assert.equal(c.total_profit, 600000); assert.equal(c.profit_per_person, 300000);
  assert.equal(c.who_to_pay_and_how_much[0].name, 'Alice Knight');
  assert.equal(c.who_to_pay_and_how_much[0].to_who, 'Bob Druid');
  assert.equal(c.who_to_pay_and_how_much[0].amount, 500000);
  assert.equal(nodes.get('tls-results-panel').hidden, false);
  assert.match(nodes.get('results').innerHTML, /tls-transfer.*transfer 500000 to Bob Druid/);
  assert.match(nodes.get('results').innerHTML, /60%.*40%/);
  assert.equal(JSON.parse(saved.get('tibialootsplitresults'))[6], fixture);
  c.copy_analyser_log('log_6');
  assert.equal(nodes.get('temp_analyser_log').tag, 'textarea');
  assert.equal(nodes.get('temp_analyser_log').value, fixture);
  assert.equal(nodes.get('temp_analyser_log').selected, true);
  c.view_tibialootsplit_history();
  assert.equal(nodes.get('tls-history-panel').hidden, false);
  assert.equal(nodes.get('tibialootsplit-history-table').rows.length, 2);
  c.view_tibialootsplit_history();
  assert.equal(nodes.get('tibialootsplit-history-table').rows.length, 2);
  c.results_from_history('0');
  assert.equal(nodes.get('tls-results-panel').hidden, false);
  assert.equal(nodes.get('tls-history-panel').hidden, true);
  assert.equal((nodes.get('results').innerHTML.match(/tls-transfer/g) || []).length, 1);
  c.reset_tibialootsplit();
  assert.equal(nodes.get('analyserData').focused, true);
  assert.equal(JSON.parse(saved.get('tibialootsplitresults')).length, 7);
  submit();
  assert.equal(JSON.parse(saved.get('tibialootsplitresults')).length, 14);
});
test('extra expense controls preserve conversion, settlement and repeat use', () => {
  const { context: c, nodes, submit } = setup();
  submit('extraexpenseslootsplit');
  assert.equal(nodes.get('tls-expenses-panel').hidden, false);
  assert.equal(nodes.get('extra-expense-table').rows.length, 3);
  nodes.get('TCexpense0').value = '2'; nodes.get('goldExpense0').value = '10'; nodes.get('TCvalue').value = '40000';
  c.calculate_extra_expenses_click();
  assert.equal(c.total_profit, 510000); assert.equal(c.profit_per_person, 255000);
  assert.equal(c.who_to_pay_and_how_much[0].amount, 455000);
  assert.equal(nodes.get('tls-expenses-panel').hidden, true);
  assert.equal(nodes.get('tls-results-panel').hidden, false);
  c.reset_tibialootsplit(); submit('extraexpenseslootsplit');
  assert.equal(nodes.get('extra-expense-table').rows.length, 3);
});
test('excluded player is removed from the split and balanced results need no transfers', () => {
  const { context: c, nodes, submit } = setup();
  submit('removeplayerslootsplit');
  assert.equal(nodes.get('tls-players-panel').hidden, false);
  nodes.get('Bob Druid').checked = false;
  c.calculate_remove_players_click();
  assert.equal(c.number_of_players, 1); assert.equal(c.total_profit, 800000);
  assert.equal(c.who_to_pay_and_how_much.length, 0);
  assert.equal(nodes.get('tls-players-panel').hidden, true);
  assert.match(nodes.get('results').innerHTML, /No transfers needed/);
});
test('empty history displays its empty state', () => {
  const { context: c, nodes } = setup();
  c.view_tibialootsplit_history();
  assert.equal(nodes.get('tls-history-empty').hidden, false);
  assert.equal(nodes.get('tls-history-panel').hidden, false);
});

test('player names are bold with distinct consistent colors in transfers, damage and history', () => {
  const { context: c, nodes, submit } = setup();
  submit();
  const alice = c.loot_split_player_color('Alice Knight');
  const bob = c.loot_split_player_color('Bob Druid');
  assert.notEqual(alice, bob);
  const result = nodes.get('results').innerHTML;
  for (const [name, color] of [['Alice Knight', alice], ['Bob Druid', bob]]) {
    const markup = `<strong class="tls-player-name" style="--tls-player-color: ${color}">${name}</strong>`;
    assert.ok(result.split(markup).length - 1 >= 2, `${name} is consistently styled in transfers and damage`);
  }
  c.view_tibialootsplit_history();
  assert.match(nodes.get('tibialootsplit-history-table').rows[1].cells[2].innerHTML, /tls-player-name.*Alice Knight/);
  assert.match(c.loot_split_player_markup("Bob's Druid"), /Bob&#39;s Druid<\/strong>/);
});
