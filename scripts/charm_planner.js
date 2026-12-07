var major_charm_state_dict = {
    "low_blow": 0,
    "savage_blow": 0,
    "overpower": 0,
    "overflux": 0,
    "carnage": 0,
    "parry": 0,
    "dodge": 0,
    "wound": 0,
    "poison": 0,
    "freeze": 0,
    "zap": 0,
    "curse": 0,
    "enflame": 0,
    "divine_wrath": 0,
}

var charm_description_dict = {
    "low_blow": 'Adds 4/8/9% critical hit chance to attacks with Critical Hit weapons.',
    "savage_blow": 'Adds 20/40/44% critical extra damage to attacks with Critical Hit weapons.',
    "overpower": 'Your attacks have a 5/10/11% chance to deal damage equal to 5% of your maximum health.',
    "overflux": 'Your attacks have a 5/10/11% chance to deal damage equal to 2.5% of your maximum mana.',
    "carnage": 'Killing a monster has 10/20/22% chance to deal 15% of its max health as Physical Damage to nearby monsters.',
    "parry": 'Any damage taken is reflected to the aggressor with a certain chance (5/10/11%).',
    "dodge": 'Dodges an attack with a certain chance (5/10/11%) without taking any damage at all.',
    "wound": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Physical Damage.',
    "poison": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Earth Damage.',
    "freeze": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Ice Damage.',
    "zap": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Energy Damage.',
    "curse": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Death Damage.',
    "enflame": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Fire Damage.',
    "divine_wrath": 'Chance (5/10/11%) to deal 5% of the creatures maximum hit points as Holy Damage.',
    "fatal_hold": 'Your attacks have a 30/45/60% chance to prevent creatures from fleeing for 30 seconds.',
    "void_inversion": '20/30/40% chance to gain mana instead of losing it when taking mana drain damage.',
    "vampiric_embrace": 'Adds 1.6/2.4/3.2% Life Leech to attacks if wearing equipment that provides life leech.',
    "voids_call": 'Adds 0.8/1.2/1.6% Mana Leech to attacks if wearing equipment that provides mana leech.',
    "gut": 'The creature yields 6/9/12% more creature products.',
    "scavenge": 'Enhances your chances (+60/90/120%) to successfully skin/dust a skinnable/dustable creature.',
    "adrenaline_burst": 'After you get hit, has a certain chance (6/9/12%) to move faster for 10 seconds.',
    "cleanse": 'Removes one negative status effect when hit (6/9/12% chance) and makes you temporarily immune to it.',
    "cripple": 'Cripples the creature with a certain chance (6/9/12%) and paralyses it for 10 seconds.',
    "numb": 'Numbs the creature with a certain chance (6/9/12%) after its attack and paralyses it for 10 seconds.',
    "bless": 'Blesses you and reduces skill and xp loss by 6/9/12% when killed by the chosen creature.',
}

var minor_charm_state_dict = {
    "fatal_hold": 0,
    "void_inversion": 0,
    "vampiric_embrace": 0,
    "voids_call": 0,
    "gut": 0,
    "scavenge": 0,
    "adrenaline_burst": 0,
    "cleanse": 0,
    "cripple": 0,
    "numb": 0,
    "bless": 0,
}

var major_charms_costs = {
    "low_blow": [800, 1200, 4000],
    "savage_blow": [800, 1200, 4000],
    "overpower": [600, 900, 3000],
    "overflux": [600, 900, 3000],
    "carnage": [600, 900, 3000],
    "parry": [400, 600, 2000],
    "dodge": [240, 360, 1200],
    "wound": [240, 360, 1200],
    "poison": [240, 360, 1200],
    "freeze": [320, 480, 1600],
    "zap": [320, 480, 1600],
    "curse": [360, 540, 1800],
    "enflame": [400, 600, 2000],
    "divine_wrath": [600, 900, 3000],
}

var minor_charms_costs = {
    1: 100,
    2: 150,
    3: 225
}

var minor_echoes_gain = {
    1: 50,
    2: 100,
    3: 200
}

var total_major_charm_points = 0
var total_minor_charm_points = 0
var total_minor_charm_points_available = 100

function charm_budget() {
    var value = document.getElementById('max_charm_points').value.trim()
    var points = Number(value)
    return value !== '' && Number.isFinite(points) && points >= 0 ? Math.floor(points) : null
}

function charm_error(message) {
    var element = document.getElementById('error_message')
    element.textContent = message
    element.hidden = !message
}

function select_charm_stage(charm_name, target) {
    var major = charm_name in major_charm_state_dict
    var state = major ? major_charm_state_dict : minor_charm_state_dict
    if (!(charm_name in state) || !Number.isInteger(target) || target < 0 || target > 3) return
    var current = state[charm_name]
    if (target === current) { charm_error(''); return }
    var direction = target > current ? 1 : -1
    var cost_delta = 0
    var echoes_delta = 0
    for (var stage = Math.min(current, target) + 1; stage <= Math.max(current, target); stage++) {
        cost_delta += direction * (major ? major_charms_costs[charm_name][stage - 1] : minor_charms_costs[stage])
        if (major) echoes_delta += direction * minor_echoes_gain[stage]
    }
    if (major) {
        var budget = charm_budget()
        if (cost_delta > 0 && budget !== null && total_major_charm_points + cost_delta > budget) {
            charm_error('Not enough major charm points. You need ' + (total_major_charm_points + cost_delta - budget).toLocaleString('en-US') + ' more points for this stage.')
            return
        }
        if (total_minor_charm_points_available + echoes_delta < 0) {
            charm_error('Lower a minor charm stage first. Its echoes are still in use.')
            return
        }
        total_major_charm_points += cost_delta
        total_minor_charm_points_available += echoes_delta
    } else {
        if (cost_delta > total_minor_charm_points_available) {
            charm_error('Not enough minor echoes. You need ' + (cost_delta - total_minor_charm_points_available).toLocaleString('en-US') + ' more echoes for this stage.')
            return
        }
        total_minor_charm_points += cost_delta
        total_minor_charm_points_available -= cost_delta
    }
    state[charm_name] = target
    update_html_after_change(charm_name)
}

function charm_pressed(charm_name) {
    var state = charm_name in major_charm_state_dict ? major_charm_state_dict : minor_charm_state_dict
    select_charm_stage(charm_name, state[charm_name] + 1)
}

function charm_unpressed(charm_name) {
    var state = charm_name in major_charm_state_dict ? major_charm_state_dict : minor_charm_state_dict
    select_charm_stage(charm_name, state[charm_name] - 1)
}

function render_charm(charm_name) {
    var state = charm_name in major_charm_state_dict ? major_charm_state_dict : minor_charm_state_dict
    var stage = state[charm_name]
    var card = document.getElementById(charm_name)
    card.dataset.stage = String(stage)
    document.getElementById(charm_name + '_stage').textContent = 'Stage ' + stage + ' / 3'
    card.querySelectorAll('[data-charm-stage]').forEach(function (button) {
        var selected = Number(button.dataset.charmStage) === stage
        button.classList.toggle('selected', selected)
        button.setAttribute('aria-pressed', String(selected))
    })
}

function render_assignments(element_id, state) {
    var selected = Object.keys(state).filter(function (name) { return state[name] > 0 })
    document.getElementById(element_id).innerHTML = selected.length ? selected.map(function (name) {
        return '<div class="cp-assigned"><span>' + humanize(name) + '</span><strong>Stage ' + state[name] + '</strong></div>'
    }).join('') : '<p class="cp-empty">None assigned</p>'
    return selected.length
}

function render_charm_summary() {
    document.getElementById('charm_planner_summary_total').textContent = total_major_charm_points.toLocaleString('en-US')
    document.getElementById('charm_planner_summary_total_echoes').textContent = total_minor_charm_points.toLocaleString('en-US')
    document.getElementById('charm_planner_summary_total_echoes_leftover').textContent = total_minor_charm_points_available.toLocaleString('en-US')
    var budget = charm_budget()
    var remaining = document.getElementById('charm_planner_summary_remaining')
    remaining.textContent = budget === null ? 'No limit' : (budget - total_major_charm_points).toLocaleString('en-US')
    remaining.classList.toggle('is-over-budget', budget !== null && total_major_charm_points > budget)
    var selected = render_assignments('assigned_majors', major_charm_state_dict) + render_assignments('assigned_minors', minor_charm_state_dict)
    document.getElementById('cp-selected-count').textContent = selected + ' selected'
}

function update_html_after_change(charm_name) {
    render_charm(charm_name)
    render_charm_summary()
    charm_error('')
}

function humanize(name) {
    if (name === 'voids_call') return "Void's Call"
    return name.split('_').map(function (word) { return word[0].toUpperCase() + word.slice(1) }).join(' ')
}

function reset_charms() {
    Object.keys(major_charm_state_dict).forEach(function (name) { major_charm_state_dict[name] = 0; render_charm(name) })
    Object.keys(minor_charm_state_dict).forEach(function (name) { minor_charm_state_dict[name] = 0; render_charm(name) })
    total_major_charm_points = 0
    total_minor_charm_points = 0
    total_minor_charm_points_available = 100
    render_charm_summary()
    charm_error('')
    document.getElementById('charm_description_name').textContent = 'Select a charm'
    document.getElementById('charm_description').textContent = 'Move the cursor over a charm or focus a control to see its effect.'
    document.getElementById('charm_description_icon').hidden = true
}

function description_on_hover(charm_name) {
    document.getElementById('charm_description_name').textContent = humanize(charm_name)
    document.getElementById('charm_description').textContent = charm_description_dict[charm_name]
    var icon = document.getElementById('charm_description_icon')
    icon.src = document.getElementById(charm_name).querySelector('img').src
    icon.hidden = false
}

function update_charm_tabs() {
    document.querySelectorAll('.charm-planner .tablinks').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')))
    })
}

document.addEventListener('DOMContentLoaded', function () {
    var planner = document.querySelector('.charm-planner')
    if (!planner) return
    reset_charms()
    document.getElementById('max_charm_points').addEventListener('input', function () {
        render_charm_summary()
        charm_error('')
    })
    document.getElementById('reset_charms').addEventListener('click', reset_charms)
    planner.addEventListener('click', function (event) {
        var card = event.target.closest('[data-charm]')
        if (card) {
            var charm_name = card.dataset.charm
            var button = event.target.closest('[data-charm-stage]')
            description_on_hover(charm_name)
            if (button) select_charm_stage(charm_name, Number(button.dataset.charmStage))
            else charm_pressed(charm_name)
        }
        if (event.target.closest('.tablinks')) update_charm_tabs()
    })
    planner.addEventListener('contextmenu', function (event) {
        var card = event.target.closest('[data-charm]')
        if (!card) return
        event.preventDefault()
        description_on_hover(card.dataset.charm)
        charm_unpressed(card.dataset.charm)
    })
    function inspect(event) {
        var card = event.target.closest('[data-charm]')
        if (card) description_on_hover(card.dataset.charm)
    }
    planner.addEventListener('mouseover', inspect)
    planner.addEventListener('focusin', inspect)
    // Shared site code initializes hash-selected tabs in its DOMContentLoaded listener.
    setTimeout(update_charm_tabs, 0)
})
