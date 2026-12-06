// Embedded players: an iframe[data-src] gets its src when its tab is first shown, and its
// video is paused when the tab is left (same origin, so the document is reachable).
(function () {
  function frames (panel) { return Array.from(panel.querySelectorAll('iframe[data-src]')) }
  document.addEventListener('tabshown', function (e) {
    frames(e.target).forEach(function (f) {
      if (!f.getAttribute('src')) f.src = f.dataset.src
    })
  })
  document.addEventListener('tabhidden', function (e) {
    frames(e.target).forEach(function (f) {
      try {
        const v = f.contentDocument && f.contentDocument.querySelector('video')
        if (v) v.pause()
      } catch (err) { /* cross-origin or not loaded yet: nothing to pause */ }
    })
  })
})()
