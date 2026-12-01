document.addEventListener('DOMContentLoaded', () => {
  const news = document.getElementById('home-news');
  if (!news) return;

  const items = Array.from(news.querySelectorAll('.home-news-item'));
  const pageSize = Number(news.dataset.pageSize);
  const pageCount = Math.ceil(items.length / pageSize);
  const pagination = document.getElementById('news-pagination');
  const previous = document.getElementById('news-previous');
  const next = document.getElementById('news-next');
  const status = document.getElementById('news-page-status');
  const heading = document.getElementById('latest-news');
  let page = 1;

  function showPage(requestedPage, scroll = false) {
    page = Math.max(1, Math.min(requestedPage, pageCount));
    items.forEach((item, index) => {
      item.hidden = index < (page - 1) * pageSize || index >= page * pageSize;
    });
    previous.disabled = page === 1;
    next.disabled = page === pageCount;
    status.textContent = `Page ${page} of ${pageCount}`;
    if (scroll) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    }
  }

  pagination.hidden = pageCount <= 1;
  if (pageCount) showPage(1);
  previous.addEventListener('click', () => showPage(page - 1, true));
  next.addEventListener('click', () => showPage(page + 1, true));
});
