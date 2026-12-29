(function () {
  var colors = {
    'emerald-night': '#07130E',
    'instagram-dark': '#000000',
    sage: '#ECF3EF',
    sand: '#F6F1E7',
    white: '#F7F9F8',
  };
  var t = 'emerald-night';
  try {
    var saved = localStorage.getItem('lk-theme');
    if (saved && Object.prototype.hasOwnProperty.call(colors, saved)) {
      t = saved;
    }
  } catch (e) {}
  document.documentElement.dataset.theme = t;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', colors[t]);
})();
