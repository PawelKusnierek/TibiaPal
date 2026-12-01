function updateCalculatorResults() {
  document.querySelectorAll('.calculator-page .calc-result-panel').forEach(panel => {
    const result = panel.querySelector('.calc-results');
    const empty = panel.querySelector('.calc-empty');
    const hasResult = result && getComputedStyle(result).display !== 'none' && result.textContent.trim() !== '';
    if (empty) empty.hidden = Boolean(hasResult);
  });
}
document.addEventListener('DOMContentLoaded', () => {
  const calculator = document.querySelector('.calculator-page');
  if (!calculator) return;
  function updateTabs() {
    calculator.querySelectorAll('.tablinks').forEach(button => {
      button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
  }
  calculator.querySelector('.calc-tabs')?.addEventListener('click', updateTabs);
  updateCalculatorResults();
  setTimeout(updateTabs, 0);
});
