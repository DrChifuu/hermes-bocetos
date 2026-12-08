// Hermes Bocetos — Motor de lienzo SVG nativo (0 dependencias, 0 innerHTML).
// Soporta selección múltiple por arrastre (marquee), Shift+clic y operaciones en grupo.
(function (root) {
  'use strict'

  const SVG_NS = 'http://www.w3.org/2000/svg'
  const CELL = 16

  const TAMANO_DEFECTO = {
    contenedor: [12, 10],
    header: [24, 3],
    sidebar: [6, 20],
    tarjeta: [10, 6],
    boton: [6, 2],
    input: [10, 2],
    avatar: [3, 3],
    texto: [8, 2],
    imagen: [10, 6],
    lista: [12, 8],
    flecha: [6, 2],
  }

  const ETIQUETA_DEFECTO = {
    contenedor: 'Contenedor',
    header: 'Encabezado',
    sidebar: 'Menú lateral',
    tarjeta: 'Tarjeta',
    boton: 'Botón',
    input: 'Campo de texto',
    avatar: 'AB',
    texto: 'Texto',
    imagen: 'Imagen',
    lista: 'Elemento 1\nElemento 2',
    flecha: '→',
  }

  const COLOR_TIPO = {
    contenedor: { fill: 'rgba(148,163,184,0.10)', stroke: '#64748b', dash: '4 3' },
    header: { fill: 'rgba(59,130,246,0.16)', stroke: '#3b82f6' },
    sidebar: { fill: 'rgba(99,102,241,0.14)', stroke: '#6366f1' },
    tarjeta: { fill: 'rgba(16,185,129,0.12)', stroke: '#10b981' },
    boton: { fill: 'rgba(245,158,11,0.22)', stroke: '#f59e0b' },
    input: { fill: 'rgba(255,255,255,0.06)', stroke: '#94a3b8' },
    avatar: { fill: 'rgba(236,72,153,0.18)', stroke: '#ec4899' },
    texto: { fill: 'transparent', stroke: 'rgba(148,163,184,0.45)', dash: '2 2' },
    imagen: { fill: 'rgba(6,182,212,0.12)', stroke: '#06b6d4' },
    lista: { fill: 'rgba(168,85,247,0.12)', stroke: '#a855f7' },
    flecha: { fill: 'transparent', stroke: '#f97316' },
  }

  function elSvg(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag)
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v))
      }
    }
    return node
  }

  function dibujarForma(g, item, px, py, pw, ph, compacto) {
    const estilo = COLOR_TIPO[item.tipo] || COLOR_TIPO.contenedor
    if (item.tipo === 'avatar') {
      const r = Math.min(pw, ph) / 2 - 1
      g.appendChild(
        elSvg('circle', {
          cx: px + pw / 2,
          cy: py + ph / 2,
          r: Math.max(2, r),
          fill: estilo.fill,
          stroke: estilo.stroke,
          'stroke-width': compacto ? 1 : 1.5,
        }),
      )
    } else if (item.tipo === 'flecha') {
      const yMid = py + ph / 2
      const x1 = px + 4
      const x2 = Math.max(x1 + 4, px + pw - 6)
      g.appendChild(
        elSvg('line', {
          x1,
          y1: yMid,
          x2,
          y2: yMid,
          stroke: estilo.stroke,
          'stroke-width': compacto ? 1.2 : 2,
        }),
      )
      g.appendChild(
        elSvg('polygon', {
          points: `${x2},${yMid - 4} ${x2 + 6},${yMid} ${x2},${yMid + 4}`,
          fill: estilo.stroke,
        }),
      )
    } else {
      const rx = item.tipo === 'boton' ? 6 : item.tipo === 'tarjeta' ? 5 : 3
      g.appendChild(
        elSvg('rect', {
          x: px,
          y: py,
          width: Math.max(2, pw),
          height: Math.max(2, ph),
          rx,
          fill: estilo.fill,
          stroke: estilo.stroke,
          'stroke-width': compacto ? 1 : 1.5,
          'stroke-dasharray': estilo.dash || null,
        }),
      )
      if (item.tipo === 'imagen' && !compacto) {
        g.appendChild(
          elSvg('line', {
            x1: px + 2,
            y1: py + 2,
            x2: px + pw - 2,
            y2: py + ph - 2,
            stroke: estilo.stroke,
            'stroke-opacity': '0.35',
            'stroke-width': 1,
          }),
        )
        g.appendChild(
          elSvg('line', {
            x1: px + pw - 2,
            y1: py + 2,
            x2: px + 2,
            y2: py + ph - 2,
            stroke: estilo.stroke,
            'stroke-opacity': '0.35',
            'stroke-width': 1,
          }),
        )
      }
    }

    if (!compacto && item.texto) {
      const lineas = String(item.texto).split('\n').slice(0, 4)
      const textEl = elSvg('text', {
        x: px + (item.tipo === 'boton' || item.tipo === 'avatar' ? pw / 2 : 6),
        y: py + (item.tipo === 'boton' || item.tipo === 'avatar' ? ph / 2 + 4 : 15),
        'text-anchor': item.tipo === 'boton' || item.tipo === 'avatar' ? 'middle' : 'start',
        fill: 'currentColor',
        'font-size': 11,
        'font-family': 'system-ui, -apple-system, sans-serif',
        'pointer-events': 'none',
      })
      for (let i = 0; i < lineas.length; i += 1) {
        const tspan = elSvg('tspan', {
          x: px + (item.tipo === 'boton' || item.tipo === 'avatar' ? pw / 2 : 6),
          dy: i === 0 ? 0 : 13,
        })
        tspan.textContent = lineas[i].slice(0, 36)
        textEl.appendChild(tspan)
      }
      g.appendChild(textEl)
    }
  }

  function renderMiniaturaSvg(pantalla, grid) {
    const cols = (grid && grid[0]) || 24
    const rows = (grid && grid[1]) || 48
    const svg = elSvg('svg', {
      viewBox: `0 0 ${cols * 10} ${rows * 10}`,
      class: 'hb-mini-svg',
      'aria-hidden': 'true',
    })
    svg.appendChild(
      elSvg('rect', {
        x: 0,
        y: 0,
        width: cols * 10,
        height: rows * 10,
        rx: 4,
        fill: 'var(--hb-canvas-bg, #111827)',
        stroke: 'var(--hb-border, #334155)',
        'stroke-width': 1,
      }),
    )
    const els = (pantalla && pantalla.el) || []
    for (const item of els) {
      const g = elSvg('g')
      dibujarForma(g, item, item.x * 10, item.y * 10, item.w * 10, item.h * 10, true)
      svg.appendChild(g)
    }
    return svg
  }

  function exportarPng(pantalla, grid, nombreArchivo) {
    const cols = (grid && grid[0]) || 24
    const rows = (grid && grid[1]) || 48
    const w = cols * CELL
    const h = rows * CELL
    const svg = elSvg('svg', {
      xmlns: SVG_NS,
      width: w,
      height: h,
      viewBox: `0 0 ${w} ${h}`,
    })
    svg.appendChild(elSvg('rect', { x: 0, y: 0, width: w, height: h, fill: '#0f172a' }))
    const gRoot = elSvg('g', { style: 'color:#f8fafc' })
    for (const item of (pantalla && pantalla.el) || []) {
      const g = elSvg('g')
      dibujarForma(g, item, item.x * CELL, item.y * CELL, item.w * CELL, item.h * CELL, false)
      gRoot.appendChild(g)
    }
    svg.appendChild(gRoot)

    const xml = new XMLSerializer().serializeToString(svg)
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = function () {
      const canvas = document.createElement('canvas')
      canvas.width = w * 2
      canvas.height = h * 2
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.scale(2, 2)
        ctx.drawImage(img, 0, 0)
        canvas.toBlob(function (pngBlob) {
          URL.revokeObjectURL(url)
          if (!pngBlob) return
          const a = document.createElement('a')
          a.href = URL.createObjectURL(pngBlob)
          const seguro = String(nombreArchivo || 'boceto').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64) || 'boceto'
          a.download = seguro + '.png'
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 1000)
        }, 'image/png')
      } else {
        URL.revokeObjectURL(url)
      }
    }
    img.onerror = function () { URL.revokeObjectURL(url) }
    img.src = url
  }

  function crearLienzo(contenedor, opciones) {
    const dsl = root.HermesBocetosDsl
    let grid = [24, 48]
    let pantalla = { id: 'p1', nombre: 'Pantalla 1', el: [] }
    let seleccionados = new Set()
    let mostrarGrid = true
    let zoom = 1.0
    let herramienta = 'seleccionar'
    let drag = null
    let marquee = null

    const wrap = document.createElement('div')
    wrap.className = 'hb-canvas-wrap'
    wrap.tabIndex = 0

    const svg = elSvg('svg', { class: 'hb-canvas-svg' })
    wrap.appendChild(svg)
    contenedor.appendChild(wrap)

    function emitirCambio() {
      pantalla.el = dsl.calcularPadres(pantalla.el)
      if (opciones && typeof opciones.alCambiar === 'function') {
        opciones.alCambiar(pantalla)
      }
    }

    function puntoSvg(ev) {
      const rect = svg.getBoundingClientRect()
      const escalaX = (grid[0] * CELL) / Math.max(1, rect.width)
      const escalaY = (grid[1] * CELL) / Math.max(1, rect.height)
      const sx = (ev.clientX - rect.left) * escalaX
      const sy = (ev.clientY - rect.top) * escalaY
      return { sx, sy, cx: Math.floor(sx / CELL), cy: Math.floor(sy / CELL) }
    }

    function abrirEditorTexto(item) {
      const rect = svg.getBoundingClientRect()
      const rx = rect.width / (grid[0] * CELL)
      const ry = rect.height / (grid[1] * CELL)
      const ta = document.createElement('textarea')
      ta.className = 'hb-inline-editor'
      ta.value = item.texto || ''
      ta.maxLength = dsl.LIMITES.maxTexto
      ta.style.left = `${svg.offsetLeft + item.x * CELL * rx}px`
      ta.style.top = `${svg.offsetTop + item.y * CELL * ry}px`
      ta.style.width = `${Math.max(80, item.w * CELL * rx)}px`
      ta.style.height = `${Math.max(36, item.h * CELL * ry)}px`

      let cerrado = false
      function cerrar(guardar) {
        if (cerrado) return
        cerrado = true
        if (guardar) {
          item.texto = ta.value.slice(0, dsl.LIMITES.maxTexto)
          emitirCambio()
          render()
        }
        ta.remove()
        wrap.focus()
      }

      ta.addEventListener('blur', () => cerrar(true))
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          cerrar(false)
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          cerrar(true)
        }
      })
      wrap.appendChild(ta)
      ta.focus()
      ta.select()
    }

    function render() {
      const w = grid[0] * CELL
      const h = grid[1] * CELL
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
      svg.style.width = `${Math.round(w * zoom)}px`
      svg.style.height = `${Math.round(h * zoom)}px`
      while (svg.firstChild) svg.removeChild(svg.firstChild)

      svg.appendChild(
        elSvg('rect', {
          x: 0,
          y: 0,
          width: w,
          height: h,
          fill: 'var(--hb-canvas-bg, #0f172a)',
          'data-hb-bg': '1',
        }),
      )

      if (mostrarGrid) {
        const gMinor = elSvg('g', { stroke: 'var(--hb-grid, rgba(148,163,184,0.09))', 'stroke-width': 0.75 })
        const gMajor = elSvg('g', { stroke: 'var(--hb-grid-major, rgba(148,163,184,0.22))', 'stroke-width': 1 })
        for (let x = 1; x < grid[0]; x += 1) {
          const target = x % 4 === 0 ? gMajor : gMinor
          target.appendChild(elSvg('line', { x1: x * CELL, y1: 0, x2: x * CELL, y2: h }))
        }
        for (let y = 1; y < grid[1]; y += 1) {
          const target = y % 4 === 0 ? gMajor : gMinor
          target.appendChild(elSvg('line', { x1: 0, y1: y * CELL, x2: w, y2: y * CELL }))
        }
        svg.appendChild(gMinor)
        svg.appendChild(gMajor)
      }

      const mostrarTiradores = seleccionados.size === 1
      for (const item of pantalla.el) {
        const esSel = seleccionados.has(item.id)
        const g = elSvg('g', {
          'data-hb-id': item.id,
          class: esSel ? 'hb-el hb-el-selected' : 'hb-el',
        })
        dibujarForma(g, item, item.x * CELL, item.y * CELL, item.w * CELL, item.h * CELL, false)
        if (esSel) {
          const px = item.x * CELL
          const py = item.y * CELL
          const pw = item.w * CELL
          const ph = item.h * CELL
          g.appendChild(
            elSvg('rect', {
              x: px - 1,
              y: py - 1,
              width: pw + 2,
              height: ph + 2,
              fill: 'none',
              stroke: '#38bdf8',
              'stroke-width': seleccionados.size > 1 ? 1.5 : 1.5,
              'stroke-dasharray': seleccionados.size > 1 ? '4 2' : null,
              'pointer-events': 'none',
            }),
          )
          if (mostrarTiradores) {
            const handles = [
              ['nw', px, py],
              ['n', px + pw / 2, py],
              ['ne', px + pw, py],
              ['e', px + pw, py + ph / 2],
              ['se', px + pw, py + ph],
              ['s', px + pw / 2, py + ph],
              ['sw', px, py + ph],
              ['w', px, py + ph / 2],
            ]
            for (const [dir, hx, hy] of handles) {
              g.appendChild(
                elSvg('rect', {
                  x: hx - 4,
                  y: hy - 4,
                  width: 8,
                  height: 8,
                  rx: 1.5,
                  fill: '#38bdf8',
                  stroke: '#0f172a',
                  'stroke-width': 1,
                  'data-hb-handle': dir,
                  'data-hb-id': item.id,
                  class: `hb-handle hb-handle-${dir}`,
                }),
              )
            }
          }
        }
        svg.appendChild(g)
      }

      if (marquee) {
        const mx = Math.min(marquee.x0, marquee.x1)
        const my = Math.min(marquee.y0, marquee.y1)
        const mw = Math.abs(marquee.x1 - marquee.x0)
        const mh = Math.abs(marquee.y1 - marquee.y0)
        svg.appendChild(
          elSvg('rect', {
            x: mx,
            y: my,
            width: mw,
            height: mh,
            class: 'hb-marquee',
            'pointer-events': 'none',
          }),
        )
      }
    }

    function crearElementoObjeto(tipo, cx, cy) {
      if (pantalla.el.length >= dsl.LIMITES.maxElementosPorPantalla) return null
      const def = TAMANO_DEFECTO[tipo] || [6, 3]
      const w = Math.min(def[0], grid[0])
      const h = Math.min(def[1], grid[1])
      const x = Math.max(0, Math.min(cx, grid[0] - w))
      const y = Math.max(0, Math.min(cy, grid[1] - h))
      const usado = new Set(pantalla.el.map((e) => e.id))
      let n = pantalla.el.length + 1
      let id = `${tipo[0]}${n}`
      while (usado.has(id)) {
        n += 1
        id = `${tipo[0]}${n}`
      }
      const nuevo = { id, tipo, x, y, w, h, texto: ETIQUETA_DEFECTO[tipo] || '' }
      pantalla.el.push(nuevo)
      return nuevo
    }

    function agregarElementoEn(tipo, cx, cy) {
      const nuevo = crearElementoObjeto(tipo, cx, cy)
      if (!nuevo) return null
      seleccionados = new Set([nuevo.id])
      emitirCambio()
      render()
      return nuevo
    }

    svg.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return
      const target = ev.target
      const pt = puntoSvg(ev)

      if (herramienta !== 'seleccionar') {
        agregarElementoEn(herramienta, pt.cx, pt.cy)
        herramienta = 'seleccionar'
        if (opciones && typeof opciones.alCambiarHerramienta === 'function') {
          opciones.alCambiarHerramienta('seleccionar')
        }
        return
      }

      const handle = target && target.getAttribute ? target.getAttribute('data-hb-handle') : null
      const gEl = target && target.closest ? target.closest('[data-hb-id]') : null
      const id = gEl ? gEl.getAttribute('data-hb-id') : null

      if (!id) {
        // Fondo vacío: iniciar marquee de selección múltiple
        const basePrev = ev.shiftKey ? new Set(seleccionados) : new Set()
        if (!ev.shiftKey) seleccionados = new Set()
        marquee = { x0: pt.sx, y0: pt.sy, x1: pt.sx, y1: pt.sy, basePrev }
        render()
        try { svg.setPointerCapture(ev.pointerId) } catch { /* ignore */ }
        return
      }

      const item = pantalla.el.find((e) => e.id === id)
      if (!item) return

      if (ev.shiftKey && !handle) {
        if (seleccionados.has(id)) seleccionados.delete(id)
        else seleccionados.add(id)
        render()
        return
      }

      if (!seleccionados.has(id)) {
        seleccionados = new Set([id])
      }
      render()

      const itemsOrig = []
      for (const elItem of pantalla.el) {
        if (seleccionados.has(elItem.id)) {
          itemsOrig.push({ item: elItem, x: elItem.x, y: elItem.y, w: elItem.w, h: elItem.h })
        }
      }

      drag = {
        modo: handle ? 'resize' : 'move',
        dir: handle || null,
        id,
        startCx: pt.cx,
        startCy: pt.cy,
        orig: { x: item.x, y: item.y, w: item.w, h: item.h },
        itemsOrig,
        cambio: false,
      }
      try { svg.setPointerCapture(ev.pointerId) } catch { /* ignore */ }
    })

    svg.addEventListener('pointermove', (ev) => {
      if (marquee) {
        const pt = puntoSvg(ev)
        marquee.x1 = pt.sx
        marquee.y1 = pt.sy
        const mx0 = Math.min(marquee.x0, marquee.x1)
        const my0 = Math.min(marquee.y0, marquee.y1)
        const mx1 = Math.max(marquee.x0, marquee.x1)
        const my1 = Math.max(marquee.y0, marquee.y1)
        const nextSel = new Set(marquee.basePrev)
        for (const elItem of pantalla.el) {
          const ex0 = elItem.x * CELL
          const ey0 = elItem.y * CELL
          const ex1 = (elItem.x + elItem.w) * CELL
          const ey1 = (elItem.y + elItem.h) * CELL
          if (ex0 < mx1 && ex1 > mx0 && ey0 < my1 && ey1 > my0) {
            nextSel.add(elItem.id)
          }
        }
        seleccionados = nextSel
        render()
        return
      }

      if (!drag) return
      const pt = puntoSvg(ev)
      const dx = pt.cx - drag.startCx
      const dy = pt.cy - drag.startCy

      if (drag.modo === 'move') {
        // Acotar el desplazamiento en bloque para que ningún elemento salga del grid
        let minDx = -Infinity
        let maxDx = Infinity
        let minDy = -Infinity
        let maxDy = Infinity
        for (const o of drag.itemsOrig) {
          minDx = Math.max(minDx, -o.x)
          maxDx = Math.min(maxDx, grid[0] - o.w - o.x)
          minDy = Math.max(minDy, -o.y)
          maxDy = Math.min(maxDy, grid[1] - o.h - o.y)
        }
        const cdx = Math.max(minDx, Math.min(maxDx, dx))
        const cdy = Math.max(minDy, Math.min(maxDy, dy))
        let cambioFrame = false
        for (const o of drag.itemsOrig) {
          const nx = o.x + cdx
          const ny = o.y + cdy
          if (o.item.x !== nx || o.item.y !== ny) {
            o.item.x = nx
            o.item.y = ny
            cambioFrame = true
          }
        }
        if (cambioFrame) {
          drag.cambio = true
          render()
        }
      } else {
        const item = pantalla.el.find((e) => e.id === drag.id)
        if (!item) return
        const o = drag.orig
        let nx = o.x
        let ny = o.y
        let nw = o.w
        let nh = o.h
        if (drag.dir.includes('e')) nw = Math.max(1, Math.min(grid[0] - o.x, o.w + dx))
        if (drag.dir.includes('s')) nh = Math.max(1, Math.min(grid[1] - o.y, o.h + dy))
        if (drag.dir.includes('w')) {
          const maxLeft = o.x + o.w - 1
          nx = Math.max(0, Math.min(maxLeft, o.x + dx))
          nw = o.x + o.w - nx
        }
        if (drag.dir.includes('n')) {
          const maxTop = o.y + o.h - 1
          ny = Math.max(0, Math.min(maxTop, o.y + dy))
          nh = o.y + o.h - ny
        }
        if (nx !== item.x || ny !== item.y || nw !== item.w || nh !== item.h) {
          item.x = nx
          item.y = ny
          item.w = nw
          item.h = nh
          drag.cambio = true
          render()
        }
      }
    })

    function terminarInteraccion() {
      if (marquee) {
        marquee = null
        render()
      }
      if (!drag) return
      const huboCambio = drag.cambio
      drag = null
      if (huboCambio) {
        emitirCambio()
        render()
      }
    }

    svg.addEventListener('pointerup', terminarInteraccion)
    svg.addEventListener('pointercancel', terminarInteraccion)

    svg.addEventListener('dblclick', (ev) => {
      const gEl = ev.target && ev.target.closest ? ev.target.closest('[data-hb-id]') : null
      const id = gEl ? gEl.getAttribute('data-hb-id') : null
      if (!id) return
      const item = pantalla.el.find((e) => e.id === id)
      if (item) abrirEditorTexto(item)
    })

    wrap.addEventListener('keydown', (ev) => {
      if (ev.target && (ev.target.tagName === 'TEXTAREA' || ev.target.tagName === 'INPUT')) return
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault()
        if (ev.shiftKey) opciones?.alRehacer?.()
        else opciones?.alDeshacer?.()
        return
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
        ev.preventDefault()
        opciones?.alRehacer?.()
        return
      }
      if (seleccionados.size === 0) return

      if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault()
        pantalla.el = pantalla.el.filter((e) => !seleccionados.has(e.id))
        seleccionados = new Set()
        emitirCambio()
        render()
        return
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd') {
        ev.preventDefault()
        const originales = pantalla.el.filter((e) => seleccionados.has(e.id))
        const nuevosIds = new Set()
        for (const item of originales) {
          const copia = crearElementoObjeto(
            item.tipo,
            Math.min(grid[0] - item.w, item.x + 1),
            Math.min(grid[1] - item.h, item.y + 1),
          )
          if (copia) {
            copia.w = item.w
            copia.h = item.h
            copia.texto = item.texto
            nuevosIds.add(copia.id)
          }
        }
        if (nuevosIds.size > 0) {
          seleccionados = nuevosIds
          emitirCambio()
          render()
        }
        return
      }

      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key]
      if (!delta) return
      ev.preventDefault()
      const items = pantalla.el.filter((e) => seleccionados.has(e.id))
      if (items.length === 0) return

      if (ev.shiftKey && items.length === 1) {
        const item = items[0]
        item.w = Math.max(1, Math.min(grid[0] - item.x, item.w + delta[0]))
        item.h = Math.max(1, Math.min(grid[1] - item.y, item.h + delta[1]))
      } else {
        let minDx = -Infinity
        let maxDx = Infinity
        let minDy = -Infinity
        let maxDy = Infinity
        for (const it of items) {
          minDx = Math.max(minDx, -it.x)
          maxDx = Math.min(maxDx, grid[0] - it.w - it.x)
          minDy = Math.max(minDy, -it.y)
          maxDy = Math.min(maxDy, grid[1] - it.h - it.y)
        }
        const cdx = Math.max(minDx, Math.min(maxDx, delta[0]))
        const cdy = Math.max(minDy, Math.min(maxDy, delta[1]))
        for (const it of items) {
          it.x += cdx
          it.y += cdy
        }
      }
      emitirCambio()
      render()
    })

    return {
      cargar(nuevaPantalla, nuevoGrid) {
        pantalla = nuevaPantalla
        grid = nuevoGrid || [24, 48]
        const vigentes = new Set(pantalla.el.map((e) => e.id))
        seleccionados = new Set([...seleccionados].filter((id) => vigentes.has(id)))
        render()
      },
      setHerramienta(h) {
        herramienta = h || 'seleccionar'
        wrap.dataset.herramienta = herramienta
      },
      setMostrarGrid(v) {
        mostrarGrid = Boolean(v)
        render()
      },
      setZoom(z) {
        zoom = Math.max(0.75, Math.min(2.5, Number(z) || 1.0))
        render()
        return zoom
      },
      getZoom() {
        return zoom
      },
      agregarCentro(tipo) {
        const def = TAMANO_DEFECTO[tipo] || [6, 3]
        const cx = Math.max(0, Math.floor((grid[0] - def[0]) / 2))
        const cy = Math.max(0, Math.floor((grid[1] - def[1]) / 3))
        agregarElementoEn(tipo, cx, cy)
      },
      render,
    }
  }

  root.HermesBocetosLienzo = {
    crearLienzo,
    renderMiniaturaSvg,
    exportarPng,
  }
})(typeof globalThis !== 'undefined' ? globalThis : window)
