const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const config = {
  expshare: { script: 'expshare', results: ['expresults'] }, stamina: { script: 'stamina', results: ['staminaresults'] },
  bless: { script: 'bless', results: ['deathblessresults'] }, expcalculator: { script: 'expcalculator', results: ['expcalculatorresults'] },
  leech: { script: 'leech', results: ['leechresults'] }, weekly_tasks: { script: 'weekly_task_calculator', results: ['weekly_task_results'] },
  offlinetraining: { script: 'offlinetraining', results: ['offlinetrainingformresults', 'offlinetrainingformresults_time'] },
  imbue: { script: 'imbue', results: ['imbue_results'] }, charm_calculator: { script: 'charm_calculator', results: ['charm_results'] },
};
function loadCalculator(name) {
  const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8'), nodes = new Map(), all = [], callbacks = [], submits = new Map();
  const attrs = raw => Object.fromEntries([...raw.matchAll(/([\w-]+)(?:="([^"]*)"|='([^']*)')?/g)].map(match => [match[1], match[2] ?? match[3] ?? '']));
  class Element {
    constructor(attributes = {}) { this.attributes = attributes; this.value = attributes.value ?? ''; this.checked = 'checked' in attributes; this.style = {}; this._html = ''; this.listeners = {}; this.classes = new Set((attributes.class ?? '').split(/\s+/)); }
    get innerHTML() { return this._html; } set innerHTML(value) { this._html = String(value); }
    get textContent() { return this.aggregate ? this.aggregate() : this._html.replace(/<[^>]*>/g, ''); }
    set textContent(value) { this._html = String(value); }
    get classList() { return { contains: name => this.classes.has(name) }; }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    focus() { this.focused = true; }
  }
  for (const match of html.matchAll(/<(?:input|select|div|p|label|td|table|button|form)\b([^>]*)>/g)) {
    const attributes = attrs(match[1]), node = new Element(attributes); all.push(node);
    if (attributes.id) nodes.set(attributes.id, node);
    if (attributes.onsubmit) submits.set(attributes.id, attributes.onsubmit);
  }
  for (const match of html.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const node = nodes.get(match[1]);
    node.options = [...match[2].matchAll(/<option\b([^>]*)>([^<]*)<\/option>/g)].map(option => ({ ...attrs(option[1]), text: option[2] }));
    node.selectedIndex = Math.max(0, node.options.findIndex(option => 'selected' in option));
    Object.defineProperty(node, 'value', { get() { return this.options[this.selectedIndex].value; }, set(value) { this.selectedIndex = this.options.findIndex(option => option.value === value); assert.ok(this.selectedIndex >= 0, 'Unknown choice: ' + value); } });
  }
  if (name === 'imbue') nodes.get('imbue_results').aggregate = () => ['powerful_imbue_label', 'powerful_imbue_cost_paragraph', 'intricate_imbue_label', 'basic_imbue_label'].map(id => nodes.get(id).textContent).join(' ');
  if (name === 'imbue') nodes.get('imbue_results').style.display = 'none';
  if (name === 'charm_calculator') nodes.get('charm_results').style.display = 'none';
  const panels = config[name].results.map(id => ({ result: nodes.get(id), empty: { hidden: false }, querySelector(selector) { return selector === '.calc-results' ? this.result : this.empty; } }));
  const tabs = all.filter(node => node.classes.has('tablinks')), navigation = { addEventListener() {} };
  const calculator = { querySelector: () => tabs.length ? navigation : null, querySelectorAll: () => tabs };
  class FixedDate extends Date { constructor(value) { super(value ?? '2026-12-01T12:00:00Z'); } static now() { return new Date('2026-12-01T12:00:00Z').valueOf(); } }
  const context = vm.createContext({ Date: FixedDate, document: {
    getElementById(id) { assert.ok(nodes.has(id), 'Missing field: ' + id); return nodes.get(id); },
    getElementsByClassName: name => all.filter(node => node.classes.has(name)),
    querySelectorAll: () => panels, querySelector: () => calculator,
    addEventListener: (event, callback) => callbacks.push(callback),
  }, setTimeout: callback => callback(), getComputedStyle: node => ({ display: node.style.display ?? 'block' }), alert: message => { throw new Error(message); } });
  if (name === 'weekly_tasks') vm.runInContext(fs.readFileSync(path.join(root, 'scripts/experience.js'), 'utf8'), context);
  for (const script of [config[name].script, 'calculator-ui']) vm.runInContext(fs.readFileSync(path.join(root, 'scripts', script + '.js'), 'utf8'), context);
  callbacks.forEach(callback => callback());
  function values(entries) { for (const [id, value] of Object.entries(entries)) { const node = nodes.get(id); assert.ok(node, id); if (typeof value === 'boolean') node.checked = value; else node.value = String(value); } }
  function submit(id) { context.event = { preventDefault() {} }; vm.runInContext(submits.get(id), context); }
  function result(index = 0) { const text = panels[index].result.textContent; assert.ok(text.trim()); assert.doesNotMatch(text, /NaN|Infinity|undefined/); assert.equal(panels[index].empty.hidden, true); return text; }
  return { context, nodes, panels, values, submit, result };
}

test('all nine calculators start with a visible empty-results state', () => {
  for (const name of Object.keys(config)) { const page = loadCalculator(name); assert.ok(page.panels.every(panel => panel.empty.hidden === false), name); }
});
test('experience share and leech submit through their redesigned forms', () => {
  const share = loadCalculator('expshare'); share.values({ level: 303 }); share.submit('expshareform'); assert.match(share.result(), /202.*455/);
  const leech = loadCalculator('leech'); leech.values({ damagedealt: 300, leechpercent: 15, mobshit: 6 }); leech.submit('leechform'); assert.match(leech.result(), /68/);
});
test('stamina and blessing options produce estimates and replace empty states', () => {
  const stamina = loadCalculator('stamina'); stamina.values({ staminalevel: '39:00', targetstamina: '42:00' }); stamina.submit('staminaform'); assert.match(stamina.result(), /39:00.*42:00/);
  const bless = loadCalculator('bless'); bless.values({ level: 100, henricus: true, enhanced: true, twist: false }); bless.submit('blessform'); assert.match(bless.result(), /total bless cost: 130k/);
  bless.values({ henricus: false }); bless.submit('blessform'); assert.match(bless.result(), /total bless cost: 122k/);
});
test('levelling retains its experience calculation and optional hunting-time fields', () => {
  const page = loadCalculator('expcalculator'); page.values({ startinglevel: 150, targetlevel: 151, exp: 4.5, hunt_day: 2.5 }); page.submit('expcalculatorform'); assert.match(page.result(), /1 102 700/); assert.match(page.result(), /2.5 hours per day/);
});
test('weekly task rewards retain level boundaries and all difficulty tiers', () => {
  const page = loadCalculator('weekly_tasks');
  for (const level of [1, 500, 3499]) { page.values({ level }); page.submit('weekly_task_form'); assert.match(page.result(), /Beginner.*Adept.*Expert.*Master/); }
  page.values({ level: 3500 }); page.submit('weekly_task_form'); assert.match(page.result(), /between 1 and 3499/);
});
test('both offline training modes work for all four vocation choices and training types', () => {
  const page = loadCalculator('offlinetraining');
  for (const vocation of ['Knight', 'Paladin', 'Mage', 'Monk']) for (const training of ['Offline', 'Online']) {
    page.values({ vocation, type_of_training: training, currentskill: 100, currentskillpercentage: 50, targetskill: 101, loyalty: 10 }); page.submit('offlinetrainingform'); page.result();
    page.values({ vocation_time: vocation, type_of_training_time: training, currentskill_time: 100, currentskillpercentage_time: 50, trainingtime_time: 100, loyalty_time: 10 }); page.submit('offlinetrainingform_time'); page.result(1);
  }
});
test('imbue choices still populate item labels and show all three recommendation tiers', () => {
  const page = loadCalculator('imbue');
  for (const imbue of ['Vampirism', 'Strike', 'Void']) {
    page.values({ imbue, goldtokenvalue: 50000, firstitemvalue: 100, seconditemvalue: 200, thirditemvalue: 300 }); page.context.submit_imbue_type(); page.submit('imbueitemsform'); assert.match(page.result(), /POWERFUL.*INTRICATE.*BASIC/);
    assert.ok(page.nodes.get('firstitemvalue_label').textContent.length > 0);
  }
});
test('both charm choices preserve damage calculations and dynamic health or mana labels', () => {
  const page = loadCalculator('charm_calculator');
  for (const [charms, expected] of [['Overpower', 340], ['Overflux', 170]]) {
    page.values({ charms, health_mana_value: 6800, monster_health_value: 12600, monster_resistance: '110%' }); page.context.submit_charms_type(); page.submit('charm_form_values'); const text = page.result(); assert.match(text, new RegExp(String(expected))); assert.match(text, /693/);
  }
});
