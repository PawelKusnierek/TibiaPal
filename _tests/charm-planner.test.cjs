const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

function loadPlanner() {
  const html = fs.readFileSync(path.join(root, 'charm_planner.html'), 'utf8');
  const elements = new Map();
  function element() {
    const classes = new Set();
    return {
      value: '', textContent: '', innerHTML: '', hidden: false,
      dataset: {}, attributes: {}, style: {}, listeners: {},
      classList: {
        toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
        contains(name) { return classes.has(name); },
      },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      getAttribute(name) { return this.attributes[name]; },
      addEventListener(name, callback) { this.listeners[name] = callback; },
    };
  }
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) elements.set(match[1], element());
  const names = [...html.matchAll(/data-charm="([^"]+)"/g)].map(match => match[1]);
  for (const name of names) {
    const card = elements.get(name);
    card.dataset.charm = name;
    card.buttons = Array.from({ length: 4 }, (_, stage) => {
      const button = element();
      button.dataset.charmStage = String(stage);
      button.closest = selector => {
        if (selector === '[data-charm]') return card;
        if (selector === '[data-charm-stage]') return button;
        return null;
      };
      return button;
    });
    card.querySelectorAll = () => card.buttons;
    card.querySelector = () => ({ src: `/images/charms/${name}.png` });
  }
  elements.get('Major Charms').style.display = 'block';
  elements.get('Minor Charms').style.display = 'none';
  const tabs = ['Major Charms', 'Minor Charms'].map(panel => {
    const button = element();
    button.setAttribute('data-panel', panel);
    return button;
  });
  const planner = element();
  let initialize;
  const document = {
    getElementById(id) { assert.ok(elements.has(id), `Missing UI element: ${id}`); return elements.get(id); },
    querySelector() { return planner; },
    querySelectorAll() { return tabs; },
    addEventListener(name, callback) { if (name === 'DOMContentLoaded') initialize = callback; },
  };
  const context = vm.createContext({ document, setTimeout: callback => callback() });
  vm.runInContext(fs.readFileSync(path.join(root, 'scripts/charm_planner.js'), 'utf8'), context);
  initialize();
  return { context, elements, planner, names, tabs };
}

function totals(context) {
  return [context.total_major_charm_points, context.total_minor_charm_points, context.total_minor_charm_points_available];
}

test('all 25 charms start unassigned with 100 minor echoes', () => {
  const { context: c, names, elements } = loadPlanner();
  assert.equal(names.length, 25);
  assert.deepEqual(totals(c), [0, 0, 100]);
  for (const name of names) {
    assert.equal(elements.get(name).dataset.stage, '0');
    assert.deepEqual(elements.get(name).buttons.map(button => button.getAttribute('aria-pressed')), ['true', 'false', 'false', 'false']);
  }
});

test('a direct major stage selection charges all stages and refunds them when lowered', () => {
  const { context: c } = loadPlanner();
  c.select_charm_stage('low_blow', 3);
  assert.deepEqual(totals(c), [6000, 0, 450]);
  c.select_charm_stage('low_blow', 1);
  assert.deepEqual(totals(c), [800, 0, 150]);
  c.select_charm_stage('low_blow', 0);
  assert.deepEqual(totals(c), [0, 0, 100]);
});

test('an unaffordable stage jump preserves the entire existing build', () => {
  const { context: c, elements } = loadPlanner();
  elements.get('max_charm_points').value = '2000';
  c.select_charm_stage('low_blow', 3);
  assert.deepEqual(totals(c), [0, 0, 100]);
  assert.equal(c.major_charm_state_dict.low_blow, 0);
  assert.equal(elements.get('error_message').hidden, false);
  c.select_charm_stage('low_blow', 2);
  assert.deepEqual(totals(c), [2000, 0, 250]);
  c.select_charm_stage('low_blow', 3);
  assert.deepEqual(totals(c), [2000, 0, 250]);
  assert.equal(elements.get('low_blow').dataset.stage, '2');
});

test('minor stage jumps and major refunds respect echoes already in use', () => {
  const { context: c } = loadPlanner();
  c.select_charm_stage('low_blow', 3);
  c.select_charm_stage('fatal_hold', 3);
  assert.deepEqual(totals(c), [6000, 0, 450]);
  c.select_charm_stage('parry', 1);
  c.select_charm_stage('fatal_hold', 3);
  assert.deepEqual(totals(c), [6400, 475, 25]);
  c.select_charm_stage('parry', 0);
  assert.deepEqual(totals(c), [6400, 475, 25]);
  c.select_charm_stage('fatal_hold', 2);
  c.select_charm_stage('parry', 0);
  assert.deepEqual(totals(c), [6000, 250, 200]);
  c.select_charm_stage('low_blow', 0);
  assert.deepEqual(totals(c), [6000, 250, 200]);
  c.select_charm_stage('fatal_hold', 0);
  c.select_charm_stage('low_blow', 0);
  assert.deepEqual(totals(c), [0, 0, 100]);
});

test('reselecting a stage and invalid stage values never charge more points', () => {
  const { context: c } = loadPlanner();
  c.select_charm_stage('freeze', 2);
  for (const stage of [2, -1, 4, 1.5, NaN]) c.select_charm_stage('freeze', stage);
  assert.deepEqual(totals(c), [800, 0, 250]);
});

test('clicking the stage buttons updates the selection, counters and assignments', () => {
  const { context: c, planner, elements } = loadPlanner();
  const card = elements.get('low_blow');
  planner.listeners.click({ target: card.buttons[3] });
  assert.deepEqual(totals(c), [6000, 0, 450]);
  assert.equal(card.buttons[3].getAttribute('aria-pressed'), 'true');
  assert.equal(card.buttons[0].getAttribute('aria-pressed'), 'false');
  assert.equal(elements.get('charm_planner_summary_total').textContent, '6,000');
  assert.match(elements.get('assigned_majors').innerHTML, /Low Blow.*Stage 3/);
  assert.equal(elements.get('cp-selected-count').textContent, '1 selected');
  planner.listeners.click({ target: card.buttons[0] });
  assert.deepEqual(totals(c), [0, 0, 100]);
  assert.equal(card.buttons[0].getAttribute('aria-pressed'), 'true');
});

test('left- and right-clicking a charm card adjust it one stage at a time', () => {
  const { context: c, planner, elements } = loadPlanner();
  const card = elements.get('low_blow');
  const target = { closest: selector => selector === '[data-charm]' ? card : null };
  const leftClick = () => planner.listeners.click({ target });
  const rightClick = () => {
    let menuPrevented = false;
    planner.listeners.contextmenu({ target, preventDefault() { menuPrevented = true; } });
    assert.equal(menuPrevented, true);
  };

  leftClick();
  assert.equal(card.dataset.stage, '1');
  assert.deepEqual(totals(c), [800, 0, 150]);
  leftClick();
  assert.equal(card.dataset.stage, '2');
  assert.deepEqual(totals(c), [2000, 0, 250]);
  leftClick();
  leftClick();
  assert.equal(card.dataset.stage, '3');
  assert.deepEqual(totals(c), [6000, 0, 450]);
  rightClick();
  assert.equal(card.dataset.stage, '2');
  assert.deepEqual(totals(c), [2000, 0, 250]);
  rightClick();
  rightClick();
  rightClick();
  assert.equal(card.dataset.stage, '0');
  assert.deepEqual(totals(c), [0, 0, 100]);
});

test('budget edits show the remaining balance without altering assigned charms', () => {
  const { context: c, elements } = loadPlanner();
  c.select_charm_stage('low_blow', 1);
  const budget = elements.get('max_charm_points');
  budget.value = '100';
  budget.listeners.input();
  assert.equal(elements.get('charm_planner_summary_remaining').textContent, '-700');
  assert.equal(elements.get('charm_planner_summary_remaining').classList.contains('is-over-budget'), true);
  budget.value = '';
  budget.listeners.input();
  assert.equal(elements.get('charm_planner_summary_remaining').textContent, 'No limit');
  assert.deepEqual(totals(c), [800, 0, 150]);
});

test('reset clears both charm types, stage highlights, descriptions and errors', () => {
  const { context: c, elements } = loadPlanner();
  c.select_charm_stage('low_blow', 3);
  c.select_charm_stage('gut', 2);
  c.description_on_hover('gut');
  c.charm_error('Insufficient points');
  elements.get('reset_charms').listeners.click();
  assert.deepEqual(totals(c), [0, 0, 100]);
  assert.equal(elements.get('gut').dataset.stage, '0');
  assert.equal(elements.get('low_blow').dataset.stage, '0');
  assert.equal(elements.get('charm_description_icon').hidden, true);
  assert.equal(elements.get('error_message').hidden, true);
  assert.equal(elements.get('cp-selected-count').textContent, '0 selected');
});
