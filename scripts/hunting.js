let huntingRestoring = false;

function apply_level_filter() {
	let vocation = get_active_vocation()
	apply_combined_filters(vocation);
}

function apply_weapon_type_filter() {
	let vocation = get_active_vocation()
	apply_combined_filters(vocation);
}

function huntingMinimum(id) {
	const input = document.getElementById(id);
	if (!input || input.value.trim() === '') return null;
	const value = Number(input.value);
	return Number.isFinite(value) && value >= 0 ? value : null;
}

function apply_combined_filters(vocation) {
	const levelFilter = document.getElementById("levelFilter_" + vocation);
	const weaponTypeFilter = document.getElementById("weaponTypeFilter_" + vocation);
	
	const playerLevel = levelFilter && levelFilter.value ? parseInt(levelFilter.value) : null;
	const weaponType = weaponTypeFilter ? weaponTypeFilter.value : "All";
	
	// Raw exp is compared in thousands; loot is compared in gold pieces.
	const minimumExp = huntingMinimum('rawExpFilter_' + vocation);
	const minimumLoot = huntingMinimum('lootFilter_' + vocation);
	filter_hunting_table_combined(playerLevel, weaponType, vocation, minimumExp, minimumLoot);
	updateHuntingResults(vocation);
	if (!huntingRestoring && vocation === get_active_vocation()) syncHuntingUrl();
	
	// Reapply color coding after filtering
	setTimeout(() => {
		applyColorCoding();
	}, 10);
}

function filter_hunting_table_combined(level_filter, weapon_type, vocation, minimum_exp = null, minimum_loot = null) {
	let hunting_table = document.getElementById("hunting_table_" + vocation);
	let number_of_rows = hunting_table.rows.length;
	unfilter_hunting_table(vocation);
	
	// If no filters are set, show all rows
	const bothForksCheckbox = document.getElementById("bothForksFilter_druid");
	const bothForksActive = vocation === 'druid' && bothForksCheckbox && bothForksCheckbox.checked;
	if ((level_filter === null || level_filter === 0) && weapon_type === "All" && !bothForksActive && minimum_exp === null && minimum_loot === null) {
		return;
	}
	
	for (let i = number_of_rows - 1; i > 0; i--) {
		let should_hide = false;
		
		// Check level filter
		if (level_filter !== null && level_filter !== 0) {
			let level_value = hunting_table.rows[i].cells[0].childNodes[0].data;
			level_value = level_value.replace("+", "")
			if (parseInt(level_value) > level_filter) {
				should_hide = true;
			}
		}
		
		// Check weapon type filter
		if (weapon_type !== "All") {
			let weapon_type_value = hunting_table.rows[i].cells[4].textContent.trim();
			// Check if the weapon type value contains the selected filter
			// This handles both single values and multiple values separated by commas
			if (!weapon_type_value.includes(weapon_type)) {
				should_hide = true;
			}
		}

		// Check Both Forks filter (druid only)
		if (bothForksActive) {
			const playstyleValue = hunting_table.rows[i].cells[4].textContent.trim();
			if (!playstyleValue.includes("Forked Thorns") || !playstyleValue.includes("Forked Glacier")) {
				should_hide = true;
			}
		}

		const expText = hunting_table.rows[i].cells[2].textContent.trim();
		const lootText = hunting_table.rows[i].cells[3].textContent.trim();
		if (minimum_exp !== null && (!/\d/.test(expText) || extractExpValue(expText) < minimum_exp)) {
			should_hide = true;
		}
		if (minimum_loot !== null && (!/\d/.test(lootText) || extractLootValue(lootText) < minimum_loot)) {
			should_hide = true;
		}

		if (should_hide) {
			hunting_table.rows[i].style.display = 'none'
		}
	}
	
	// When level filter is active, sort by Raw exp descending (highest at top)
	if (level_filter !== null && level_filter !== 0) {
		sortTable(2, vocation, "desc");
	}
}

function unfilter_hunting_table(vocation) {
	let hunting_table = document.getElementById("hunting_table_" + vocation);
	let number_of_rows = hunting_table.rows.length;
	for (let i = number_of_rows - 1; i > 0; i--) {
		hunting_table.rows[i].style.display = 'table-row'
	}
}



function get_active_vocation() {
	let vocation_buttons = document.getElementsByClassName("tablinks");
	for (let i = 0; i < vocation_buttons.length; i++) {
		if (vocation_buttons[i].classList.contains("active")) {
			return vocation_buttons[i].id
		}
	}
}

// Tab switching functionality
function show_tab(event, tabName) {
	// Hide all tab content
	const tabcontent = document.getElementsByClassName("tabcontent");
	for (let i = 0; i < tabcontent.length; i++) {
		tabcontent[i].style.display = "none";
	}

	// Remove active class from all tab buttons
	const tablinks = document.getElementsByClassName("tablinks");
	for (let i = 0; i < tablinks.length; i++) {
		tablinks[i].classList.remove("active");
	}

	// Show the selected tab content and mark button as active
	document.getElementById(tabName).style.display = "block";
	event.currentTarget.classList.add("active");
	
	// Reinitialize sorting headers for the newly shown tab
	setTimeout(() => {
		const vocation = event.currentTarget.id;
		setupSortingHeaders(vocation);
		
		// Reapply color coding for the newly shown tab
		applyColorCoding();
	}, 100);
}

// Table sorting functionality
// forceDirection: optional 'asc' or 'desc' to use that direction instead of toggling (e.g. when level filter is applied)
function sortTable(columnIndex, vocation, forceDirection) {
	const table = document.getElementById("hunting_table_" + vocation);
	const tbody = table.querySelector("tbody") || table;
	const rows = Array.from(tbody.querySelectorAll("tr")).slice(1); // Skip header row
	
	// Get current sort direction (or use forced direction)
	const header = table.querySelector("tr").cells[columnIndex];
	const currentDirection = header.getAttribute("data-sort-direction") || "asc";
	const newDirection = (forceDirection === "asc" || forceDirection === "desc") ? forceDirection : (currentDirection === "asc" ? "desc" : "asc");
	
	// Update sort direction on all headers
	const headers = table.querySelector("tr").cells;
	for (let i = 0; i < headers.length; i++) {
		headers[i].setAttribute("data-sort-direction", "");
		headers[i].setAttribute('aria-sort', 'none');
		headers[i].classList.remove("sort-asc", "sort-desc");
	}
	header.setAttribute("data-sort-direction", newDirection);
	header.setAttribute('aria-sort', newDirection === 'asc' ? 'ascending' : 'descending');
	header.classList.add("sort-" + newDirection);
	
	// Sort rows - get text content before any innerHTML modifications
	rows.sort((a, b) => {
		// Get the original text content from cells
		// For cells with innerHTML modifications (spans), we need to get the combined text
		let aValue = a.cells[columnIndex].textContent.trim();
		let bValue = b.cells[columnIndex].textContent.trim();
		
		// Handle numeric values (remove + and parse)
		if (columnIndex === 0) { // Level column
			aValue = parseInt(aValue.replace("+", "")) || 0;
			bValue = parseInt(bValue.replace("+", "")) || 0;
		} else if (columnIndex === 2) { // Raw exp column
			aValue = extractExpValue(aValue);
			bValue = extractExpValue(bValue);
		} else if (columnIndex === 3) { // Loot column - extract numeric part
			aValue = extractLootValue(aValue);
			bValue = extractLootValue(bValue);
		}
		
		if (newDirection === "asc") {
			return aValue > bValue ? 1 : -1;
		} else {
			return aValue < bValue ? 1 : -1;
		}
	});
	
	// Reorder rows in the table
	rows.forEach(row => tbody.appendChild(row));
	
	// Reapply color coding after sorting to restore any color formatting
	setTimeout(() => {
		applyColorCoding();
	}, 10);
}

function huntingMetric(text, plainMultiplier) {
	const match = String(text).replace(/−/g, '-').match(/(-?\d+(?:[.,]\d+)?)\s*(kk|k|m|b)?/i);
	if (!match) return null;
	const multiplier = { k: 1000, kk: 1000000, m: 1000000, b: 1000000000 }[match[2]?.toLowerCase()] ?? plainMultiplier;
	const value = Number(match[1].replace(',', '.')) * multiplier;
	return Number.isFinite(value) ? Math.round(value) : null;
}

function extractExpValue(text) {
	// Sorting and filtering compare raw exp in thousands.
	const value = huntingMetric(text, 1000);
	return value === null ? 0 : value / 1000;
}

function extractLootValue(text) {
	// Bare loot values use thousands: 250 = 250k; 1,5kk = 1,500,000 gp.
	return huntingMetric(text, 1000) ?? 0;
}

function formatHuntingAmount(value) {
	if (value >= 1000000000) return `${Number((value / 1000000000).toFixed(3))}b`;
	if (value >= 1000000) return `${Number((value / 1000000).toFixed(3))}kk`;
	if (value >= 1000) return `${Number((value / 1000).toFixed(3))}k`;
	return String(value);
}

function huntingOption(value, label) {
	const option = document.createElement('option');
	option.value = String(value);
	option.textContent = label;
	return option;
}

function setupHuntingThresholds(vocation) {
	const table = document.getElementById('hunting_table_' + vocation);
	if (!table) return;
	const rows = Array.from(table.rows).slice(1);
	for (const [prefix, column, label, unit] of [['rawExpFilter_', 2, 'raw exp', 'exp'], ['lootFilter_', 3, 'loot', 'loot']]) {
		const select = document.getElementById(prefix + vocation);
		if (!select) continue;
		const amounts = rows.map(row => huntingMetric(row.cells[column].textContent, 1000)).filter(value => value !== null && value >= 0);
		const values = [...new Set(amounts.length && unit === 'loot' ? [0, ...amounts] : amounts)].sort((a, b) => a - b);
		select.replaceChildren(huntingOption('', 'Any ' + label), ...values.map(value => huntingOption(
			unit === 'exp' ? value / 1000 : value,
			unit === 'loot' && value === 0 ? 'No losses (0 gp/h or higher)' : `${formatHuntingAmount(value)} ${unit === 'exp' ? 'exp' : 'gp'}/h or higher`,
		)));
		select.disabled = values.length === 0;
		const hint = document.getElementById('hunting_' + (unit === 'exp' ? 'exp' : 'loot') + '_hint_' + vocation);
		if (!values.length && hint) hint.textContent = 'No ' + label + ' values have been recorded yet.';
	}
}

const huntingVocations = ['knight', 'paladin', 'monk', 'sorcerer', 'druid', 'teamhunt'];

function syncHuntingUrl() {
	const vocation = get_active_vocation();
	if (!huntingVocations.includes(vocation)) return;
	const url = new URL(window.location.href);
	for (const key of ['vocation', 'level', 'exp', 'loot', 'weapon', 'forks']) url.searchParams.delete(key);
	url.searchParams.set('vocation', vocation);
	const level = document.getElementById('levelFilter_' + vocation).value;
	if (level !== '' && Number.isFinite(Number(level)) && Number(level) > 0) url.searchParams.set('level', String(Math.floor(Number(level))));
	const exp = huntingMinimum('rawExpFilter_' + vocation);
	const loot = huntingMinimum('lootFilter_' + vocation);
	if (exp !== null) url.searchParams.set('exp', formatHuntingAmount(exp * 1000));
	if (loot !== null) url.searchParams.set('loot', loot === 0 ? '0k' : formatHuntingAmount(loot));
	const weapon = document.getElementById('weaponTypeFilter_' + vocation);
	if (weapon && weapon.value !== 'All') url.searchParams.set('weapon', weapon.value);
	if (vocation === 'druid' && document.getElementById('bothForksFilter_druid').checked) url.searchParams.set('forks', '1');
	url.hash = vocation[0].toUpperCase() + vocation.slice(1);
	if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
	const status = document.getElementById('hunting_share_status');
	if (status) status.textContent = '';
}

function restoreHuntingFilters() {
	const url = new URL(window.location.href);
	const requested = url.searchParams.get('vocation') || url.hash.slice(1).toLowerCase();
	const vocation = huntingVocations.includes(requested) ? requested : 'knight';
	const panel = vocation[0].toUpperCase() + vocation.slice(1);
	huntingRestoring = true;
	document.querySelectorAll('.hp-tabs .tablinks').forEach(button => button.classList.toggle('active', button.id === vocation));
	for (const name of huntingVocations) {
		const content = document.getElementById(name[0].toUpperCase() + name.slice(1));
		content.style.display = name === vocation ? 'block' : 'none';
	}
	const level = url.searchParams.get('level');
	if (level !== null && Number.isFinite(Number(level)) && Number(level) >= 0) document.getElementById('levelFilter_' + vocation).value = String(Math.floor(Number(level)));
	const weapon = document.getElementById('weaponTypeFilter_' + vocation);
	if (weapon && Array.from(weapon.options).some(option => option.value === url.searchParams.get('weapon'))) weapon.value = url.searchParams.get('weapon');
	if (vocation === 'druid') document.getElementById('bothForksFilter_druid').checked = url.searchParams.get('forks') === '1';
	for (const [key, prefix] of [['exp', 'rawExpFilter_'], ['loot', 'lootFilter_']]) {
		const text = url.searchParams.get(key);
		const amount = text === null ? null : huntingMetric(text, 1000);
		if (amount === null || amount < 0) continue;
		const select = document.getElementById(prefix + vocation);
		const value = String(key === 'exp' ? amount / 1000 : amount);
		if (!Array.from(select.options).some(option => option.value === value)) {
			select.appendChild(huntingOption(value, `${formatHuntingAmount(amount)} ${key === 'exp' ? 'exp' : 'gp'}/h or higher`));
		}
		select.value = value;
		select.disabled = false;
	}
	apply_combined_filters(vocation);
	updateHuntingTabs();
	huntingRestoring = false;
	syncHuntingUrl();
}

async function copy_hunting_link() {
	syncHuntingUrl();
	const status = document.getElementById('hunting_share_status');
	try {
		await window.navigator.clipboard.writeText(window.location.href);
		status.textContent = 'Link copied';
	} catch {
		status.textContent = 'Copy the link from your address bar.';
	}
}

// Setup sorting headers for a specific vocation
function setupSortingHeaders(vocation) {
	const table = document.getElementById("hunting_table_" + vocation);
	if (table) {
		const headerRow = table.querySelector("tr");
		const headers = headerRow.cells;
		
		// Make Level, Raw exp, and Loot headers clickable
		[0, 2, 3].forEach(columnIndex => { // Level, Raw exp, Loot columns
			const header = headers[columnIndex];
			if (header) {
				header.style.cursor = "pointer";
				header.classList.add("sortable-header");
				
				// Remove existing listener if it exists to prevent duplicates
				if (header._sortHandler) {
					header.removeEventListener("click", header._sortHandler);
				}
				
				// Create and store the sort handler function
				header._sortHandler = function() {
					sortTable(columnIndex, vocation);
				};
				
				// Add the event listener
				header.addEventListener("click", header._sortHandler);
			}
		});
	}
}

function sortTableInitial(vocation) {
	const table = document.getElementById("hunting_table_" + vocation);
	if (!table) return;
	const tbody = table.querySelector("tbody") || table;
	const rows = Array.from(tbody.querySelectorAll("tr")).slice(1);

	rows.sort((a, b) => {
		const aLevel = parseInt(a.cells[0].textContent.trim().replace("+", "")) || 0;
		const bLevel = parseInt(b.cells[0].textContent.trim().replace("+", "")) || 0;
		if (aLevel !== bLevel) return aLevel - bLevel;

		const aRawText = a.cells[2].textContent.trim();
		const bRawText = b.cells[2].textContent.trim();
		const aLootText = a.cells[3].textContent.trim();
		const bLootText = b.cells[3].textContent.trim();

		const aNoData = (aRawText === "-" || aRawText === "") && (aLootText === "-" || aLootText === "");
		const bNoData = (bRawText === "-" || bRawText === "") && (bLootText === "-" || bLootText === "");

		if (aNoData && !bNoData) return 1;
		if (!aNoData && bNoData) return -1;

		const aExp = extractExpValue(aRawText);
		const bExp = extractExpValue(bRawText);
		if (aExp !== bExp) return bExp - aExp;

		return extractLootValue(bLootText) - extractLootValue(aLootText);
	});

	rows.forEach(row => tbody.appendChild(row));
}

function updateHuntingResults(vocation) {
	const table = document.getElementById('hunting_table_' + vocation);
	const count = document.getElementById('hunting_count_' + vocation);
	if (!table || !count) return;
	const rows = Array.from(table.rows).slice(1);
	const visible = rows.filter(row => row.style.display !== 'none').length;
	count.textContent = `${visible} of ${rows.length} places`;
	document.getElementById('hunting_wrap_' + vocation).hidden = visible === 0;
	document.getElementById('hunting_empty_' + vocation).hidden = visible !== 0;
}

function reset_hunting_filters(vocation) {
	document.getElementById('levelFilter_' + vocation).value = '';
	for (const prefix of ['rawExpFilter_', 'lootFilter_']) {
		const input = document.getElementById(prefix + vocation);
		if (input) input.value = '';
	}
	const weapon = document.getElementById('weaponTypeFilter_' + vocation);
	if (weapon) weapon.value = 'All';
	if (vocation === 'druid') document.getElementById('bothForksFilter_druid').checked = false;
	sortTableInitial(vocation);
	const headers = document.getElementById('hunting_table_' + vocation).rows[0].cells;
	Array.from(headers).forEach(header => {
		header.classList.remove('sort-asc', 'sort-desc');
		header.setAttribute('data-sort-direction', '');
		header.setAttribute('aria-sort', 'none');
	});
	headers[0].classList.add('sort-asc');
	headers[0].setAttribute('data-sort-direction', 'asc');
	headers[0].setAttribute('aria-sort', 'ascending');
	apply_combined_filters(vocation);
}

function updateHuntingTabs() {
	document.querySelectorAll('.hp-tabs .tablinks').forEach(button => {
		button.setAttribute('aria-pressed', String(button.classList.contains('active')));
	});
}

// Initialize sorting headers when page loads
function initializeSortingHeaders() {
	const vocations = ['knight', 'paladin', 'sorcerer', 'druid', 'monk', 'teamhunt'];

	// Show the first tab by default
	const firstTab = document.getElementById('Knight');
	if (firstTab) {
		firstTab.style.display = "block";
	}

	vocations.forEach(vocation => {
		sortTableInitial(vocation);
		setupSortingHeaders(vocation);
		setupHuntingThresholds(vocation);

		// Set up level filter event listeners
		const levelFilter = document.getElementById("levelFilter_" + vocation);
		if (levelFilter) {
			levelFilter.addEventListener("input", function() {
				apply_level_filter();
			});
		}
		for (const prefix of ['rawExpFilter_', 'lootFilter_']) {
			const input = document.getElementById(prefix + vocation);
			if (input) input.addEventListener('change', () => apply_combined_filters(vocation));
		}
	});
}

// Color coding for runes and weapon types
function applyColorCoding() {
	const colorMap = {
		// Fire/GFB - Red
		'GFB': 'rune-fire',
		'Fire': 'rune-fire',
		'Firestorm Arrows': 'rune-fire',
		// Ice/Avalanche - Light blue
		'Avalanche': 'rune-ice',
		'Ice': 'rune-ice',
		'Froststorm Arrows': 'rune-ice',
		'Strong Ice Wave': 'rune-ice',
		'Forked Glacier': 'rune-ice',
		// Energy/Thunderstorm - Purple
		'Thunderstorm': 'rune-energy',
		'Energy': 'rune-energy',
		// Earth/Stoneshower - Green
		'Stoneshower': 'rune-earth',
		'Earth': 'rune-earth',
		'Forked Thorns': 'rune-earth',
		// Death - Darker shade of white
		'Death': 'rune-death',
		// Physical stays white (default)
		'Physical': 'rune-physical',
		// Ethereal - pale light blue
		'Ethereal': 'rune-ethereal',
		// Divine - Holy/Gold
		'Divine': 'rune-divine'
	};
	
	// Function to apply colors to a cell with multiple values
	function colorizeCell(cell) {
		const text = cell.textContent.trim();
		if (!text) return;

		// Split by comma, slash, or plus, preserving which separator was used
		const tokens = text.split(/([,\/+])/);
		const parts = [];
		const separators = [];
		for (let i = 0; i < tokens.length; i++) {
			if (i % 2 === 0) {
				const part = tokens[i].trim();
				if (part.length > 0) parts.push(part);
			} else {
				separators.push(tokens[i]);
			}
		}

		if (parts.length === 0) return;

		if (parts.length === 1) {
			// Single value - apply color class to the cell
			const value = parts[0];
			if (colorMap[value]) {
				cell.classList.remove('rune-fire', 'rune-ice', 'rune-energy', 'rune-earth', 'rune-death', 'rune-physical');
				cell.classList.add(colorMap[value]);
			}
		} else {
			// Multiple values - create colored spans, preserving original separator (/ or ,)
			let newHTML = '';
			parts.forEach((part, index) => {
				const colorClass = colorMap[part] || 'rune-physical';
				newHTML += `<span class="${colorClass}">${part}</span>`;
				if (index < parts.length - 1) {
					newHTML += separators[index] === '/' ? '/' : separators[index] === '+' ? ' + ' : ', ';
				}
			});
			cell.innerHTML = newHTML;
		}
	}
	
	// Apply colors to all hunting tables
	const vocations = ['knight', 'paladin', 'sorcerer', 'druid', 'monk', 'teamhunt'];
	
	vocations.forEach(vocation => {
		const table = document.getElementById("hunting_table_" + vocation);
		if (table) {
			const rows = table.querySelectorAll("tr");
			
			// Skip the first row (header row) and process data rows only
			for (let i = 1; i < rows.length; i++) {
				const row = rows[i];
				// Check weapon type column (index 4 for knight and monk)
				const weaponCell = row.cells[4];
				if (weaponCell) {
					colorizeCell(weaponCell);
				}
				
				// Check runes column (index 4 for paladin and mage)
				const runesCell = row.cells[4];
				if (runesCell) {
					colorizeCell(runesCell);
				}
			}
		}
	});
}

// Call initialization when page loads
document.addEventListener('DOMContentLoaded', function() {
	initializeSortingHeaders();
	applyColorCoding();
	['knight', 'paladin', 'monk', 'sorcerer', 'druid', 'teamhunt'].forEach(updateHuntingResults);
	const tabs = document.querySelector('.hp-tabs');
	if (tabs) tabs.addEventListener('click', () => setTimeout(() => { updateHuntingTabs(); syncHuntingUrl(); }, 0));
	restoreHuntingFilters();
	setTimeout(updateHuntingTabs, 0);
});
