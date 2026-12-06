// tSNR / coverage explorers. Without JavaScript the pages show the static previews instead.
// One brainsprite instance per viewer; changing the map swaps the overlay sprite and re-inits.
(function () {
  document.documentElement.classList.add('js')

  function loaded (img, src) {
    return new Promise(function (resolve, reject) {
      img.onload = function () { resolve(img) }
      img.onerror = function () { reject(new Error('could not load ' + src)) }
      img.src = src
    })
  }

  function makeImg (host, id) {
    const img = document.createElement('img')
    img.id = id
    img.className = 'hidden'
    img.alt = ''
    host.appendChild(img)
    return img
  }

  async function setup (host, manifest, kind, sprite) {
    const scale = manifest.scales[kind]
    const canvas = document.createElement('canvas')
    canvas.id = host.id + '-canvas'
    host.appendChild(canvas)
    const bg = makeImg(host, host.id + '-bg')
    const ov = makeImg(host, host.id + '-ov')
    const cm = makeImg(host, host.id + '-cm')
    await Promise.all([loaded(bg, manifest.bg), loaded(cm, scale.cmap), loaded(ov, sprite)])

    const brain = window.brainsprite({
      canvas: canvas.id,
      sprite: bg.id,
      nbSlice: manifest.nbSlice,
      overlay: { sprite: ov.id, nbSlice: manifest.nbSlice, opacity: 1 },
      colorMap: { img: cm.id, min: scale.min, max: scale.max },
      affine: manifest.affine,
      numSlice: manifest.numSlice,
      crosshair: true,
      flagCoordinates: true,
      flagValue: true,
      nbDecimals: 1,
      title: false,
      colorBackground: '#000000',
      colorFont: '#ffffff',
      colorCrosshair: '#2dd4bf',
      smooth: true
    })
    // brainsprite composites the overlay (at overlay.opacity) into its master canvas in
    // init(), so both a new sprite and a new opacity need a re-init, not just a redraw.
    function redraw () {
      brain.init()
      brain.drawAll()
    }
    return {
      show: async function (src) {
        await loaded(ov, src)
        redraw()
      },
      setOpacity: function (alpha) {
        brain.overlay.opacity = alpha
        redraw()
      },
      refresh: redraw // a viewer set up in a hidden tab has zero width until shown
    }
  }

  // One option per map id (coverage maps exist once per threshold: list each dataset once).
  function fill (select, maps, groups) {
    const seen = new Set()
    maps = maps.filter(function (m) { return !seen.has(m.id) && seen.add(m.id) })
    groups.forEach(function (g) {
      const items = maps.filter(function (m) { return m.group === g.group })
      if (!items.length) return
      const parent = g.label ? document.createElement('optgroup') : select
      if (g.label) { parent.label = g.label; select.appendChild(parent) }
      items.forEach(function (m) {
        const o = document.createElement('option')
        o.value = m.id
        o.textContent = m.label
        parent.appendChild(o)
      })
    })
  }

  // A viewer set up in a hidden tab has zero width until shown (tabs.js fires `tabshown`).
  const viewers = {}
  document.addEventListener('tabshown', function (e) {
    const host = e.target.querySelector('.bs')
    if (host && viewers[host.id]) viewers[host.id].refresh()
  })

  async function main () {
    if (location.protocol === 'file:') {
      throw new Error('The viewers need http: run `invoke serve` and open http://localhost:8000/')
    }
    const res = await fetch('data/sprites.json')
    const manifest = await res.json()
    const specs = [
      { host: 'tsnr-viewer', select: 'tsnr-select', opacity: 'tsnr-opacity', kind: 'tsnr',
        groups: [{ group: 'all' }, { group: 'subject', label: 'Participants' },
          { group: 'dataset', label: 'Datasets' }] },
      { host: 'coverage-viewer', select: 'coverage-select', opacity: 'coverage-opacity',
        kind: 'coverage', threshold: 'coverage-threshold', thresholdLabel: 'coverage-thr',
        groups: [{ group: 'all' }, { group: 'dataset', label: 'Datasets' }] }
    ]
    for (const s of specs) {
      const host = document.getElementById(s.host)
      if (!host) continue
      const maps = manifest.maps.filter(function (m) { return m.kind === s.kind })
      const select = document.getElementById(s.select)
      fill(select, maps, s.groups)
      const radios = s.threshold
        ? Array.from(document.querySelectorAll('#' + s.threshold + ' input')) : []
      const current = function () {
        const checked = radios.find(function (r) { return r.checked })
        const thr = checked ? Number(checked.value) : null
        return maps.find(function (m) { return m.id === select.value && m.threshold === thr })
      }
      const viewer = await setup(host, manifest, s.kind, current().sprite)
      viewers[s.host] = viewer
      const label = function (m) {
        if (s.thresholdLabel) document.getElementById(s.thresholdLabel).textContent = m.threshold
      }
      label(current()) // the browser may restore a non-default radio on reload
      const update = function () {
        const m = current()
        label(m)
        viewer.show(m.sprite)
      }
      select.addEventListener('change', update)
      radios.forEach(function (r) { r.addEventListener('change', update) })
      const opacity = document.getElementById(s.opacity)
      opacity.addEventListener('input', function () { viewer.setOpacity(Number(opacity.value)) })
      if (Number(opacity.value) !== 1) viewer.setOpacity(Number(opacity.value)) // restored by the browser
    }
  }

  main().catch(function (err) {
    console.error(err)
    document.documentElement.classList.remove('js') // show the static previews
    document.querySelectorAll('.viewer-note').forEach(function (n) {
      n.textContent = String(err.message || err)
    })
  })
})()
