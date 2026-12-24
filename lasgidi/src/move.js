/* Lasgidi moved from ade0605.github.io/skills to lasgidiapp.pages.dev. Website only (not in the single-file build).
   On the old address: forward to the new one, carrying this device's game (every lasgidi.* key except the online
   sign-in) in the link's #fragment, which browsers never send to a server.
   On the new address: if the link carries a game and this device has none here yet, keep it; never overwrite a game. */
(function () {
  var OLD = 'ade0605.github.io', NEW = 'https://lasgidiapp.pages.dev/', TAG = '#lasgidi-move=';
  var ls; try { ls = window.localStorage; } catch (e) { ls = null; }
  if (location.hostname === OLD) {
    var data = {}, n = 0;
    if (ls) try {
      for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf('lasgidi.') === 0 && k !== 'lasgidi.sb.v1') { data[k] = ls.getItem(k); n++; } }
      var packed = encodeURIComponent(JSON.stringify(data));
      if (packed.length > 1500000 && data['lasgidi.save.v1']) packed = encodeURIComponent(JSON.stringify({ 'lasgidi.save.v1': data['lasgidi.save.v1'], 'lasgidi.prefs.v1': data['lasgidi.prefs.v1'] || null }));
    } catch (e) { n = 0; }
    var page = location.pathname.replace(/^\/skills\/?/, '').replace(/^index\.html$/, '');
    location.replace(NEW + page + location.search + (n && data['lasgidi.save.v1'] ? TAG + packed : location.hash));
    return;
  }
  if (location.hash.indexOf(TAG) === 0) {
    try {
      var got = JSON.parse(decodeURIComponent(location.hash.slice(TAG.length)));
      if (ls && !ls.getItem('lasgidi.save.v1')) Object.keys(got).forEach(function (k) { if (k.indexOf('lasgidi.') === 0 && k !== 'lasgidi.sb.v1' && typeof got[k] === 'string') ls.setItem(k, got[k]); });
    } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
  }
})();
