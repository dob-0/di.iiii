// The look switch on the desks (2026-11-29, N8231). The same inputs and order as the platform's
// (src/styles/look.js): 1. ?look=classic|new in the address, remembered; 2. localStorage['di.look'];
// else the new look. Classic sets <html data-look="classic">, and each desk's stylesheet keeps its old
// values under that attribute (never wiped). A desk opened from another origin (a show machine's own
// address) does not share the app's storage, so ?look= works there too. Runs before first paint: a plain
// script in <head>, no module, no network. Loaded by the Light, Laser and Show desks.
(function () {
  var KEY = 'di.look';
  var pick = function (v) { return v === 'classic' || v === 'new' ? v : null; };
  var look = null;
  try { look = pick(new URLSearchParams(location.search).get('look')); } catch (e) { /* old browser: no ?look= */ }
  if (look) { try { localStorage.setItem(KEY, look); } catch (e) { /* storage blocked: this page only */ } }
  else { try { look = pick(localStorage.getItem(KEY)); } catch (e) { look = null; } }
  if (look === 'classic') document.documentElement.setAttribute('data-look', 'classic');
  else document.documentElement.removeAttribute('data-look');
  // A choice made in another tab (the app's Preferences, another desk) follows here.
  try {
    addEventListener('storage', function (ev) {
      if (ev.key !== KEY) return;
      if (pick(ev.newValue) === 'classic') document.documentElement.setAttribute('data-look', 'classic');
      else document.documentElement.removeAttribute('data-look');
    });
  } catch (e) { /* no storage events */ }
})();
