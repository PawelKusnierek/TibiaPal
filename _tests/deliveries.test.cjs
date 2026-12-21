const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('deliveries.html');
const data = key => JSON.parse(read('_data/deliveries/' + key + '.json'));
const items = data('everything');
const tabs = [...page.matchAll(/for item_name in site\.data\.deliveries\.(\w+)/g)].map(m => m[1]);

test('each delivery has a unique name, a local icon and a matching NPC tab or Others', () => {
    const names = new Set(items.map(item => item.name));
    assert.equal(names.size, items.length);
    assert.ok(names.size >= 504, 'Tibia 15.40 has 504 delivery items');
    const icons = new Set(fs.readdirSync(path.join(root, 'images/deliveries')));
    const listed = new Set();
    for (const tab of tabs) {
        const entries = data(tab);
        assert.equal(entries.length, new Set(entries).size, tab);
        for (const name of entries) {
            assert.ok(names.has(name), tab + ' refers to an unknown item: ' + name);
            listed.add(name);
        }
    }
    assert.deepEqual(listed, names);
    for (const item of items) {
        assert.ok(icons.has(item.icon), item.icon);
        assert.match(item.price, /^\d{1,3}( \d{3})*$/, item.name);
    }
});

test('a delivery can have multiple buyers and the two heads stay distinct', () => {
    assert.ok(data('yasir').includes('Bone Shoulderplate'));
    assert.ok(data('esrik').includes('Bone Shoulderplate'));
    assert.ok(data('others').includes('Poisoned Fang'));
    assert.ok(data('others').includes('Cloud Familiar'));
    assert.equal(items.find(item => item.name === 'Cloud Familiar').price, '0');
    assert.ok(!data('telas').includes('Battle Stone'));
    assert.ok(!data('yasir').includes('Poisoned Fang'));
    for (const name of ['Head (Many Faces)', 'Head (Brachiodemon)', 'Blood Onyx Core']) {
        assert.ok(data('yasir').includes(name), name);
    }
    assert.equal(items.find(item => item.name === 'Cookbook').link,
        'https://tibia.fandom.com/wiki/Cookbook_(Creature_Product)');
});

test('all ratings are filterable and High works together with the name search', () => {
    const filters = [...page.matchAll(/<input type="checkbox"[^>]*value="([^"]+)"[^>]*>/g)]
        .map(([tag, value]) => ({ value, checked: tag.includes('checked') }));
    const rows = items.map(item => ({
        style: {},
        cells: [null, { textContent: item.name, querySelector: () => null }, null, { textContent: item.value }]
    }));
    const document = {
        addEventListener() {},
        querySelectorAll: selector => selector === '#filter_selection input[type="checkbox"]' ? filters : [],
        getElementsByClassName: () => [],
        getElementById: id => id === 'deliveries_table_everything' ? { querySelectorAll: () => [{}, ...rows] } : null
    };
    const context = vm.createContext({ document });
    vm.runInContext(read('scripts/deliveries.js'), context);
    function visible(search) {
        context.filter_delivery_table_by_name(search);
        return rows.filter(row => row.style.display === 'table-row').map(row => row.cells[1].textContent);
    }
    assert.equal(visible('').length, items.length);
    assert.deepEqual(filters.map(filter => filter.value), ['Very High', 'High', 'Medium', 'Low']);
    assert.ok(context.getMarketValueOrder('High') < context.getMarketValueOrder('Medium'));
    const high = filters.find(filter => filter.value === 'High');
    high.checked = false;
    assert.deepEqual(visible('Blood Onyx'), []);
    filters.forEach(filter => { filter.checked = filter === high; });
    assert.deepEqual(visible('  BLOOD ONYX  ').sort(), ['Blood Onyx', 'Blood Onyx Core']);
    high.checked = false;
    assert.deepEqual(visible(''), []);
});
