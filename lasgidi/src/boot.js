/* Lasgidi: the loading screen's safety net (website only; not in the single-file build).
   The game replaces the loading screen when it starts. If the page has finished loading and the loading screen is still
   there, something stopped the game (a very old browser, a blocked or broken download), so say so and offer a reload
   instead of leaving the player looking at "Loading Lagos..." forever. */
(function () {
  var firstError = '';
  window.addEventListener('error', function (e) { if (!firstError && e && e.message) firstError = String(e.message).slice(0, 160); });
  function check() {
    var boot = document.querySelector('#app .boot');
    if (!boot) return; // the game started
    var online = navigator.onLine !== false;
    boot.setAttribute('data-failed', '1');
    var msg = boot.querySelector('.boot-msg'), tip = boot.querySelector('.boot-tip'), road = boot.querySelector('.boot-road');
    if (road) road.remove();
    if (msg) msg.textContent = online ? 'Lasgidi could not start on this browser.' : 'You are offline.';
    if (tip) tip.textContent = online
      ? 'Try reloading. If it still does not open, update your browser (Chrome, Safari, Firefox or Samsung Internet) and try again.'
      : 'Lasgidi needs data the first time it opens. Connect, then reload. After that it works offline.';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'boot-btn'; b.textContent = 'Reload';
    b.addEventListener('click', function () { location.reload(); });
    boot.appendChild(b);
    if (firstError) { var d = document.createElement('small'); d.className = 'boot-err'; d.textContent = 'Details: ' + firstError; boot.appendChild(d); }
  }
  window.addEventListener('load', function () { setTimeout(check, 2500); });
})();
