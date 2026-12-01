const BOSSTIARY_SECTIONS = ['SoloBossesLow', 'SoloBossesHigh', 'TeamBosses', 'EventBosses', 'RaidBosses'];
function apply_bosstiary_filters() {
    const query = document.getElementById('bosstiary_search').value.trim().toLowerCase();
    const level = Number(document.getElementById('bosstiary_level').value);
    for (const section of BOSSTIARY_SECTIONS) {
        const rows = Array.from(document.getElementById('boss_table_' + section).rows).slice(1);
        let count = 0;
        for (const row of rows) {
            const text = (row.cells[0].textContent + ' ' + row.cells[2].textContent).toLowerCase();
            const matches = (!query || text.includes(query)) &&
                (!(Number.isFinite(level) && level > 0) || Number(row.cells[1].textContent.trim()) <= level);
            row.style.display = matches ? 'table-row' : 'none';
            if (matches) count++;
        }
        document.getElementById('boss_count_' + section).textContent = count + ' of ' + rows.length + ' bosses';
        document.getElementById('boss_tab_count_' + section).textContent = String(count);
        document.getElementById('boss_wrap_' + section).hidden = count === 0;
        document.getElementById('boss_empty_' + section).hidden = count !== 0;
    }
}
function reset_bosstiary_filters() {
    document.getElementById('bosstiary_search').value = '';
    document.getElementById('bosstiary_level').value = '';
    apply_bosstiary_filters();
}
function refresh_bosstiary_tabs() {
    document.querySelectorAll('.bosstiary-reference .tablinks').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
}
document.addEventListener('DOMContentLoaded', () => {
    const reference = document.querySelector('.bosstiary-reference');
    if (!reference) return;
    document.getElementById('bosstiary_search').addEventListener('input', apply_bosstiary_filters);
    document.getElementById('bosstiary_level').addEventListener('input', apply_bosstiary_filters);
    document.getElementById('bosstiary_reset').addEventListener('click', reset_bosstiary_filters);
    reference.querySelector('.br-tabs').addEventListener('click', refresh_bosstiary_tabs);
    apply_bosstiary_filters();
    setTimeout(refresh_bosstiary_tabs, 0);
});
