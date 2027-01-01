// Runs before the first paint. Someone new on the front page sees it straight away, without waiting for the rest of the site.
// Everyone else (players, and people who open an invite) keeps the opening screen, and doesn't download the big picture.
(() => {
  let player = null;
  try { player = localStorage.getItem('me'); } catch { /* storage is off */ }
  if (player || !['', '#', '#/'].includes(location.hash)) return;
  document.getElementById('page').replaceChildren(document.getElementById('first-page').content.cloneNode(true));
})();
