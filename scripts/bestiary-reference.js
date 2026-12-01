function apply_bestiary_filters() {
    const query = document.getElementById('bestiary_search').value.trim().toLowerCase();
    const difficulty = document.getElementById('bestiary_difficulty').value;
    const points = document.getElementById('bestiary_points').value;
    for (const section of ['normal', 'rapid', 'events']) {
        const rows = Array.from(document.getElementById('bestiary_table_' + section).rows).slice(1);
        let count = 0;
        for (const row of rows) {
            const text = (row.cells[0].textContent + ' ' + row.cells[3].textContent).toLowerCase();
            const matches = (!query || text.includes(query)) &&
                (difficulty === 'All' || row.cells[2].textContent.trim() === difficulty) &&
                (points === 'All' || row.cells[1].textContent.trim() === points);
            row.style.display = matches ? 'table-row' : 'none';
            if (matches) count++;
        }
        document.getElementById('bestiary_count_' + section).textContent = count + ' of ' + rows.length + ' entries';
        document.getElementById('bestiary_tab_count_' + section).textContent = String(count);
        document.getElementById('bestiary_wrap_' + section).hidden = count === 0;
        document.getElementById('bestiary_empty_' + section).hidden = count !== 0;
    }
}

function reset_bestiary_filters() {
    document.getElementById('bestiary_search').value = '';
    document.getElementById('bestiary_difficulty').value = 'All';
    document.getElementById('bestiary_points').value = 'All';
    apply_bestiary_filters();
}

function refresh_bestiary_tabs() {
    document.querySelectorAll('.bestiary-reference .tablinks').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const reference = document.querySelector('.bestiary-reference');
    if (!reference) return;
    document.getElementById('bestiary_search').addEventListener('input', apply_bestiary_filters);
    document.getElementById('bestiary_difficulty').addEventListener('change', apply_bestiary_filters);
    document.getElementById('bestiary_points').addEventListener('change', apply_bestiary_filters);
    document.getElementById('bestiary_reset').addEventListener('click', reset_bestiary_filters);
    reference.querySelector('.br-tabs').addEventListener('click', refresh_bestiary_tabs);
    apply_bestiary_filters();
    // Shared site code restores any hash-selected section in its load listener.
    setTimeout(refresh_bestiary_tabs, 0);
});
