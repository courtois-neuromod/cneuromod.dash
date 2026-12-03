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

  async function setup (host, manifest, kind, maps) {
    const scale = manifest.scales[kind]
    const canvas = document.createElement('canvas')
    canvas.id = host.id + '-canvas'
    host.appendChild(canvas)
    const bg = makeImg(host, host.id + '-bg')
    const ov = makeImg(host, host.id + '-ov')
    const cm = makeImg(host, host.id + '-cm')
    await Promise.all([loaded(bg, manifest.bg), loaded(cm, scale.cmap), loaded(ov, maps[0].sprite)])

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
    return async function show (sprite) {
      await loaded(ov, sprite)
      brain.init()
      brain.drawAll()
    }
  }

  function fill (select, maps, groups) {
    groups.forEach(function (g) {
      const items = maps.filter(function (m) { return m.group === g.group })
      if (!items.length) return
      const parent = g.label ? document.createElement('optgroup') : select
      if (g.label) { parent.label = g.label; select.appendChild(parent) }
      items.forEach(function (m) {
        const o = document.createElement('option')
        o.value = m.sprite
        o.textContent = m.label
        parent.appendChild(o)
      })
    })
  }

  async function main () {
    if (location.protocol === 'file:') {
      throw new Error('The viewers need http: run `invoke serve` and open http://localhost:8000/')
    }
    const res = await fetch('data/sprites.json')
    const manifest = await res.json()
    const specs = [
      { host: 'tsnr-viewer', select: 'tsnr-select', kind: 'tsnr',
        groups: [{ group: 'all' }, { group: 'subject', label: 'Participants' },
          { group: 'dataset', label: 'Datasets' }] },
      { host: 'coverage-viewer', select: 'coverage-select', kind: 'coverage',
        groups: [{ group: 'all' }, { group: 'dataset', label: 'Datasets' }] }
    ]
    for (const s of specs) {
      const host = document.getElementById(s.host)
      if (!host) continue
      const maps = manifest.maps.filter(function (m) { return m.kind === s.kind })
      const select = document.getElementById(s.select)
      fill(select, maps, s.groups)
      const show = await setup(host, manifest, s.kind, [{ sprite: select.value }])
      select.addEventListener('change', function () { show(select.value) })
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
