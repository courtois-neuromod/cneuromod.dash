// Generic tablists: any [role=tablist] on the page. Without JavaScript every panel stays visible.
// Each panel gets `tabshown` / `tabhidden` CustomEvents (bubbling) when its tab is selected or left.
// Load after the scripts that listen for them, so the initial `tabshown` is not missed.
(function () {
  function init (list) {
    const buttons = Array.from(list.querySelectorAll('[role=tab]'))
    if (!buttons.length) return
    const panel = function (b) { return document.getElementById(b.getAttribute('aria-controls')) }
    let current = null
    function select (tab, focus) {
      if (tab === current) { if (focus) tab.focus(); return }
      const previous = current
      current = tab
      buttons.forEach(function (b) {
        const on = b === tab
        b.setAttribute('aria-selected', on)
        b.tabIndex = on ? 0 : -1
        panel(b).hidden = !on
      })
      if (focus) tab.focus()
      if (previous) panel(previous).dispatchEvent(new CustomEvent('tabhidden', { bubbles: true }))
      panel(tab).dispatchEvent(new CustomEvent('tabshown', { bubbles: true }))
    }
    buttons.forEach(function (b, i) {
      b.addEventListener('click', function () {
        select(b)
        history.replaceState(null, '', '#' + b.id.replace(/^tab-/, ''))
      })
      b.addEventListener('keydown', function (e) {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
        if (step) select(buttons[(i + step + buttons.length) % buttons.length], true)
      })
    })
    const fromHash = document.getElementById('tab-' + location.hash.slice(1))
    select(buttons.includes(fromHash) ? fromHash : buttons[0])
    list.classList.add('tabs-js') // lets the CSS hide the no-JS panel headings
    document.documentElement.classList.add('tabs-js')
  }
  document.querySelectorAll('[role=tablist]').forEach(init)
})()
