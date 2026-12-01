function apply_filters() {
	let vocation = get_active_vocation()

	// Get level filter value from dropdown
	let level_selection = document.getElementById('level_filter_' + vocation).value

	// Get type filter value from dropdown
	let type_selection = document.getElementById('type_filter_' + vocation).value

	// Get protection filter value from dropdown
	let protection_selection = document.getElementById('protection_filter_' + vocation).value

	// Get weapon filter values (only for knight)
	let weapon_type_selection = "All"
	let weapon_damage_type_selection = "All"
	if (vocation === "knight") {
		weapon_type_selection = document.getElementById('weapon_filter_knight').value
		weapon_damage_type_selection = document.getElementById('weapon_damage_type_filter_knight').value
	}
	
	// Get weapon damage type filter value (for monk)
	if (vocation === "monk") {
		weapon_damage_type_selection = document.getElementById('weapon_damage_type_filter_monk').value
	}

	filter_equipment_table(level_selection, type_selection, protection_selection, weapon_type_selection, weapon_damage_type_selection, vocation)

    let query = document.getElementById('name_filter_' + vocation).value.trim().toLowerCase()
    let rows = document.getElementById('equipment_table_' + vocation).rows
    if (query) {
        for (let i = 1; i < rows.length; i++) {
            if (!rows[i].cells[2].textContent.toLowerCase().includes(query)) rows[i].style.display = 'none'
        }
    }
    update_equipment_results(vocation)
}

function handle_type_filter_change() {
	let vocation = get_active_vocation()
	
	// Reset weapon damage type filter to 'All' for Knight and Monk
	if (vocation === "knight") {
		document.getElementById('weapon_damage_type_filter_knight').value = 'All'
	} else if (vocation === "monk") {
		document.getElementById('weapon_damage_type_filter_monk').value = 'All'
	}
	
	// Apply the filters
	apply_filters()
}

function filter_equipment_table(level_selection, type_selection, protection_selection, weapon_type_selection, weapon_damage_type_selection, vocation) {
	let apply_level_filter = false
	if (level_selection != "0") {
		apply_level_filter = true
	}
	let level_over = true
	if (level_selection.includes("<")) {
		level_over = false
	}
	level_selection = parseInt(level_selection.replace("<", "").replace("+", ""))

	let equipment_table = document.getElementById("equipment_table_" + vocation);
	let number_of_rows = equipment_table.rows.length;
	unfilter_equipment_table(vocation);
	for (let i = number_of_rows - 1; i > 0; i--) {
		let level_value = equipment_table.rows[i].cells[0].textContent;
		if (apply_level_filter) {
			if (level_over) {
				if (parseInt(level_value) < level_selection) {
					equipment_table.rows[i].style.display = 'none'
				}
			}
			else {
				if (parseInt(level_value) > level_selection) {
					equipment_table.rows[i].style.display = 'none'
				}
			}
		}

		let type_value = equipment_table.rows[i].cells[3].textContent;
		if (type_selection != "All") {
			if (!type_value.includes(type_selection)) {
				equipment_table.rows[i].style.display = 'none'
			}
		}

		let protection_value = equipment_table.rows[i].cells[4].textContent;
		if (protection_selection != "All") {
			if (protection_value.includes('All')) {
				continue
			}
			else if (!protection_value.includes(protection_selection)) {
				equipment_table.rows[i].style.display = 'none'
			}
		}

		if (vocation == "knight") {
			if (weapon_type_selection != "All") {
				let weapon_type_value = equipment_table.rows[i].cells[3].textContent;
				if (weapon_type_value.includes("Weapon")) {
					if (!weapon_type_value.includes(weapon_type_selection)) {
						equipment_table.rows[i].style.display = 'none'
					}
				}
			}
			if (weapon_damage_type_selection != "All") {
				let weapon_type_value = equipment_table.rows[i].cells[3].textContent;
				if (!weapon_type_value.includes("Weapon")) {
					equipment_table.rows[i].style.display = 'none'
				}
				else {
					let weapon_damage_type_value = equipment_table.rows[i].cells[2].innerHTML;
					if (!weapon_damage_type_value.includes(weapon_damage_type_selection)) {
						equipment_table.rows[i].style.display = 'none'
					}
				}
			}
		}
		
		if (vocation == "monk") {
			if (weapon_damage_type_selection != "All") {
				let weapon_type_value = equipment_table.rows[i].cells[3].textContent;
				if (!weapon_type_value.includes("Weapon")) {
					equipment_table.rows[i].style.display = 'none'
				}
				else {
					let weapon_damage_type_value = equipment_table.rows[i].cells[2].innerHTML;
					if (!weapon_damage_type_value.includes(weapon_damage_type_selection)) {
						equipment_table.rows[i].style.display = 'none'
					}
				}
			}
		}
	}
}

function unfilter_equipment_table(vocation) {
	let equipment_table = document.getElementById("equipment_table_" + vocation);
	let number_of_rows = equipment_table.rows.length;
	for (let i = number_of_rows - 1; i > 0; i--) {
		equipment_table.rows[i].style.display = 'table-row'
	}
}

function get_active_vocation() {
	let vocation_buttons = document.getElementsByClassName("tablinks");
	for (i = 0; i < vocation_buttons.length; i++) {
		if (vocation_buttons[i].classList.contains("active")) {
			return vocation_buttons[i].id
		}
	}
}

function update_equipment_results(vocation) {
    let rows = Array.from(document.getElementById('equipment_table_' + vocation).rows).slice(1)
    let count = rows.filter(row => row.style.display !== 'none').length
    document.getElementById('equipment_count_' + vocation).textContent = count + ' of ' + rows.length + ' items'
    document.getElementById('equipment_table_wrap_' + vocation).hidden = count === 0
    document.getElementById('equipment_empty_' + vocation).hidden = count !== 0
}

function reset_equipment_filters() {
    let vocation = get_active_vocation()
    for (let prefix of ['type_filter_', 'protection_filter_', 'weapon_filter_', 'weapon_damage_type_filter_']) {
        let input = document.getElementById(prefix + vocation)
        if (input) input.value = 'All'
    }
    document.getElementById('level_filter_' + vocation).value = '0'
    document.getElementById('name_filter_' + vocation).value = ''
    apply_filters()
}

function refresh_equipment_tabs() {
    document.querySelectorAll('.equipment-reference .tablinks').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')))
    })
}

document.addEventListener('DOMContentLoaded', () => {
    let reference = document.querySelector('.equipment-reference')
    if (!reference) return
    for (let vocation of ['druid', 'knight', 'paladin', 'sorcerer', 'monk']) {
        let rows = document.getElementById('equipment_table_' + vocation).rows
        for (let i = 1; i < rows.length; i++) {
            let cell = rows[i].cells[4]
            let elements = cell.textContent.split(',').map(value => value.trim()).filter(Boolean)
            cell.textContent = ''
            elements.forEach((element, index) => {
                if (index) cell.appendChild(document.createTextNode(' '))
                let badge = document.createElement('span')
                badge.className = 'eq-protection'
                badge.dataset.element = element.toLowerCase()
                badge.textContent = element
                cell.appendChild(badge)
            })
        }
        update_equipment_results(vocation)
    }
    reference.querySelector('.equipment_tab').addEventListener('click', () => {
        refresh_equipment_tabs()
        apply_filters()
    })
    // Run after the shared site script restores the hash-selected vocation.
    setTimeout(() => { refresh_equipment_tabs(); apply_filters() }, 0)
})
