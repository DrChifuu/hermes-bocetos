// Hermes Bocetos — Motor de lienzo SVG nativo (0 dependencias, 0 innerHTML).
// Soporta selección múltiple por arrastre (marquee), Shift+clic y operaciones en grupo.
(function (root) {
  'use strict'

  const SVG_NS = 'http://www.w3.org/2000/svg'
  const CELL = 16
  const ZOOM_MIN = 0.25
  const ZOOM_MAX = 4
  const ZOOM_PASO = 1.25
  const ZOOM_RUEDA_SENSIBILIDAD = 0.002

  function limitarZoom(valor) {
    if (valor === null || valor === undefined || valor === '') return 1
    const numero = Number(valor)
    if (Number.isNaN(numero)) return 1
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, numero))
  }

  function siguienteZoom(actual, direccion) {
    const base = limitarZoom(actual)
    if (direccion > 0) {
      if (base < 1 && base * ZOOM_PASO >= 1) return 1
      return limitarZoom(base * ZOOM_PASO)
    }
    if (direccion < 0) {
      if (base > 1 && base / ZOOM_PASO <= 1) return 1
      return limitarZoom(base / ZOOM_PASO)
    }
    return base
  }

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

  const PALETA_COLORES = Object.freeze({
    neutro: { label: 'Neutro', stroke: '#94a3b8', softFill: 'rgba(148,163,184,0.12)', solidFill: '#475569', solidText: '#f8fafc' },
    azul: { label: 'Azul', stroke: '#3b82f6', softFill: 'rgba(59,130,246,0.16)', solidFill: '#2563eb', solidText: '#ffffff' },
    verde: { label: 'Verde', stroke: '#10b981', softFill: 'rgba(16,185,129,0.15)', solidFill: '#059669', solidText: '#ffffff' },
    ambar: { label: 'Ámbar', stroke: '#f59e0b', softFill: 'rgba(245,158,11,0.18)', solidFill: '#d97706', solidText: '#0f172a' },
    rojo: { label: 'Rojo', stroke: '#ef4444', softFill: 'rgba(239,68,68,0.16)', solidFill: '#dc2626', solidText: '#ffffff' },
    morado: { label: 'Morado', stroke: '#a855f7', softFill: 'rgba(168,85,247,0.15)', solidFill: '#9333ea', solidText: '#ffffff' },
    cian: { label: 'Cian', stroke: '#06b6d4', softFill: 'rgba(6,182,212,0.14)', solidFill: '#0891b2', solidText: '#ffffff' },
    rosa: { label: 'Rosa', stroke: '#ec4899', softFill: 'rgba(236,72,153,0.16)', solidFill: '#db2777', solidText: '#ffffff' },
  })

  const COLOR_DEFECTO_TIPO = {
    contenedor: 'neutro',
    header: 'azul',
    sidebar: 'morado',
    tarjeta: 'verde',
    boton: 'ambar',
    input: 'neutro',
    avatar: 'rosa',
    texto: 'neutro',
    imagen: 'cian',
    lista: 'morado',
    flecha: 'ambar',
  }

  const TAMANO_PX = { sm: 9.5, md: 11.5, lg: 14, xl: 18 }
  let clipCounter = 0

  function resolverEstilo(item) {
    const colorKey = item.color && PALETA_COLORES[item.color] ? item.color : (COLOR_DEFECTO_TIPO[item.tipo] || 'neutro')
    const pal = PALETA_COLORES[colorKey]
    const relleno = item.relleno || 'suave'
    let fill = pal.softFill
    let textColor = '#f1f5f9'
    let dash = null

    if (relleno === 'solido') {
      fill = pal.solidFill
      textColor = pal.solidText
    } else if (relleno === 'borde') {
      fill = 'rgba(15,23,42,0.22)'
    } else if (item.tipo === 'texto') {
      fill = 'transparent'
      dash = '2 2'
    } else if (item.tipo === 'contenedor') {
      dash = '4 3'
    } else if (item.tipo === 'input') {
      fill = 'rgba(2,6,23,0.48)'
    }
    return { stroke: pal.stroke, fill, textColor, dash, relleno }
  }

  function envolverTexto(texto, anchoPx, fontSize, maxLineas) {
    const raw = String(texto || '')
    const maxChars = Math.max(4, Math.floor((anchoPx - 12) / (fontSize * 0.56)))
    const lineas = []
    for (const parrafo of raw.split('\n')) {
      if (lineas.length >= maxLineas) break
      const palabras = parrafo.split(/\s+/).filter(Boolean)
      if (palabras.length === 0) {
        lineas.push('')
        continue
      }
      let actual = ''
      for (const pal of palabras) {
        const cand = actual ? `${actual} ${pal}` : pal
        if (cand.length <= maxChars) {
          actual = cand
        } else {
          if (actual) {
            lineas.push(actual)
            if (lineas.length >= maxLineas) break
          }
          actual = pal.slice(0, maxChars)
        }
      }
      if (actual && lineas.length < maxLineas) {
        lineas.push(actual)
      }
    }
    return lineas.slice(0, maxLineas)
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

  function dibujarForma(g, defs, item, px, py, pw, ph, compacto, zoomTrazo) {
    const estilo = resolverEstilo(item)
    const escalaTrazo = !compacto && Number.isFinite(zoomTrazo) && zoomTrazo > 0 ? zoomTrazo : 1
    const trazo = (base) => base / escalaTrazo
    const dash = estilo.dash
      ? estilo.dash.split(/\s+/).map((n) => String(Math.round((Number(n) / escalaTrazo) * 1000) / 1000)).join(' ')
      : null
    if (item.tipo === 'avatar') {
      const r = Math.min(pw, ph) / 2 - 1
      g.appendChild(
        elSvg('circle', {
          cx: px + pw / 2,
          cy: py + ph / 2,
          r: Math.max(2, r),
          fill: estilo.fill,
          stroke: estilo.stroke,
          'stroke-width': trazo(compacto ? 1 : 1.5),
        }),
      )
    } else if (item.tipo === 'flecha') {
      const yMid = py + ph / 2
      const x1 = px + 4
      const x2 = Math.max(x1 + 4, px + pw - 8)
      g.appendChild(
        elSvg('line', {
          x1,
          y1: yMid,
          x2,
          y2: yMid,
          stroke: estilo.stroke,
          'stroke-width': trazo(compacto ? 1.2 : 2),
        }),
      )
      g.appendChild(
        elSvg('polygon', {
          points: `${x2},${yMid - 4} ${x2 + 6},${yMid} ${x2},${yMid + 4}`,
          fill: estilo.stroke,
        }),
      )
    } else {
      const rx = item.tipo === 'boton' ? 7 : item.tipo === 'tarjeta' ? 8 : item.tipo === 'input' ? 5 : 4
      g.appendChild(
        elSvg('rect', {
          x: px,
          y: py,
          width: Math.max(2, pw),
          height: Math.max(2, ph),
          rx,
          fill: estilo.fill,
          stroke: estilo.stroke,
          'stroke-width': trazo(compacto ? 1 : 1.5),
          'stroke-dasharray': dash || null,
        }),
      )
      if (!compacto) {
        if (item.tipo === 'header') {
          g.appendChild(elSvg('line', { x1: px, y1: py + ph, x2: px + pw, y2: py + ph, stroke: estilo.stroke, 'stroke-opacity': '0.5', 'stroke-width': trazo(1) }))
          if (pw >= 120) {
            for (let b = 0; b < 3; b += 1) {
              g.appendChild(elSvg('line', { x1: px + 8, y1: py + ph / 2 - 4 + b * 4, x2: px + 18, y2: py + ph / 2 - 4 + b * 4, stroke: estilo.textColor, 'stroke-opacity': '0.55', 'stroke-width': trazo(1.4) }))
            }
          }
        } else if (item.tipo === 'sidebar') {
          g.appendChild(elSvg('rect', { x: px, y: py, width: 3, height: ph, fill: estilo.stroke, 'fill-opacity': '0.65' }))
        } else if (item.tipo === 'tarjeta' && ph >= 52) {
          g.appendChild(elSvg('rect', { x: px + 1, y: py + 1, width: Math.max(1, pw - 2), height: 4, rx: 2, fill: estilo.stroke, 'fill-opacity': '0.45' }))
        } else if (item.tipo === 'lista' && ph >= 48) {
          const paso = 22
          for (let ry = py + paso; ry < py + ph - 6; ry += paso) {
            g.appendChild(elSvg('line', { x1: px + 6, y1: ry, x2: px + pw - 6, y2: ry, stroke: estilo.stroke, 'stroke-opacity': '0.25', 'stroke-width': trazo(1) }))
          }
        } else if (item.tipo === 'imagen') {
          g.appendChild(elSvg('line', { x1: px + 3, y1: py + 3, x2: px + pw - 3, y2: py + ph - 3, stroke: estilo.stroke, 'stroke-opacity': '0.28', 'stroke-width': trazo(1) }))
          g.appendChild(elSvg('line', { x1: px + pw - 3, y1: py + 3, x2: px + 3, y2: py + ph - 3, stroke: estilo.stroke, 'stroke-opacity': '0.28', 'stroke-width': trazo(1) }))
        }
      }
    }

    if (!compacto && item.texto && item.tipo !== 'flecha') {
      const fontSize = TAMANO_PX[item.tam] || TAMANO_PX.md
      const lineHeight = Math.round(fontSize * 1.25)
      const alinDef = item.tipo === 'boton' || item.tipo === 'avatar' ? 'centro' : 'izq'
      const alin = item.alin || alinDef
      const anchor = alin === 'centro' ? 'middle' : alin === 'der' ? 'end' : 'start'
      const padLeft = item.tipo === 'header' && pw >= 120 && alin === 'izq' ? 24 : 7
      const tx = alin === 'centro' ? px + pw / 2 : alin === 'der' ? px + pw - 7 : px + padLeft
      const maxLineas = Math.max(1, Math.floor((ph - 6) / lineHeight))
      const lineas = envolverTexto(item.texto, pw - (padLeft - 7), fontSize, maxLineas)

      let clipAttr = null
      if (defs) {
        clipCounter += 1
        const cid = `hb-clip-${clipCounter}`
        const cp = elSvg('clipPath', { id: cid })
        cp.appendChild(elSvg('rect', { x: px + 2, y: py + 2, width: Math.max(1, pw - 4), height: Math.max(1, ph - 4) }))
        defs.appendChild(cp)
        clipAttr = `url(#${cid})`
      }

      const startY =
        item.tipo === 'boton' || item.tipo === 'avatar'
          ? py + Math.max(fontSize + 2, (ph - (lineas.length - 1) * lineHeight) / 2 + fontSize * 0.35)
          : py + fontSize + 4

      const textEl = elSvg('text', {
        x: tx,
        y: startY,
        'text-anchor': anchor,
        fill: item.tipo === 'input' ? '#cbd5e1' : estilo.textColor,
        'font-size': fontSize,
        'font-weight': item.negrita || item.tipo === 'boton' || item.tipo === 'header' ? '700' : '500',
        'font-family': 'system-ui, -apple-system, sans-serif',
        'pointer-events': 'none',
        'clip-path': clipAttr,
      })
      for (let i = 0; i < lineas.length; i += 1) {
        const tspan = elSvg('tspan', {
          x: tx,
          dy: i === 0 ? 0 : lineHeight,
        })
        tspan.textContent = lineas[i]
        textEl.appendChild(tspan)
      }
      g.appendChild(textEl)
    }

    if (!compacto) {
      if (item.nota) {
        const bg = elSvg('circle', { cx: px + pw - 8, cy: py + 8, r: 6, fill: '#0f172a', stroke: '#38bdf8', 'stroke-width': trazo(1), 'pointer-events': 'none' })
        const txNota = elSvg('text', { x: px + pw - 8, y: py + 11, 'text-anchor': 'middle', 'font-size': 8, fill: '#38bdf8', 'pointer-events': 'none' })
        txNota.textContent = '!'
        g.appendChild(bg)
        g.appendChild(txNota)
      }
      if (item.ir) {
        const tagW = Math.min(46, Math.max(24, item.ir.length * 6 + 14))
        const pill = elSvg('rect', { x: px + pw - tagW - 3, y: py + ph - 15, width: tagW, height: 12, rx: 4, fill: 'rgba(15,23,42,0.88)', stroke: '#38bdf8', 'stroke-width': trazo(0.9), 'pointer-events': 'none' })
        const txIr = elSvg('text', { x: px + pw - tagW / 2 - 3, y: py + ph - 6, 'text-anchor': 'middle', 'font-size': 8.5, fill: '#7dd3fc', 'font-weight': '600', 'pointer-events': 'none' })
        txIr.textContent = `↪ ${item.ir.slice(0, 5)}`
        g.appendChild(pill)
        g.appendChild(txIr)
      }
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
      dibujarForma(g, null, item, item.x * 10, item.y * 10, item.w * 10, item.h * 10, true)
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
    const defs = elSvg('defs')
    svg.appendChild(defs)
    svg.appendChild(elSvg('rect', { x: 0, y: 0, width: w, height: h, fill: '#0f172a' }))
    const gRoot = elSvg('g', { style: 'color:#f8fafc' })
    for (const item of (pantalla && pantalla.el) || []) {
      const g = elSvg('g')
      dibujarForma(g, defs, item, item.x * CELL, item.y * CELL, item.w * CELL, item.h * CELL, false)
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
    let mostrarMarco = true
    let zoom = 1.0
    let herramienta = 'seleccionar'
    let drag = null
    let marquee = null

    const wrap = document.createElement('div')
    wrap.className = 'hb-canvas-wrap hb-device-frame hb-device-movil'
    wrap.tabIndex = 0

    const svg = elSvg('svg', { class: 'hb-canvas-svg' })
    wrap.appendChild(svg)
    contenedor.appendChild(wrap)

    function notificarSeleccion() {
      if (opciones && typeof opciones.alCambiarSeleccion === 'function') {
        const items = pantalla.el.filter((e) => seleccionados.has(e.id))
        opciones.alCambiarSeleccion(items)
      }
    }

    function emitirCambio() {
      pantalla.el = dsl.calcularPadres(pantalla.el)
      if (opciones && typeof opciones.alCambiar === 'function') {
        opciones.alCambiar(pantalla)
      }
    }

    function notificarZoom() {
      if (opciones && typeof opciones.alCambiarZoom === 'function') {
        opciones.alCambiarZoom(zoom)
      }
    }

    function metricasSvg() {
      const rect = svg.getBoundingClientRect()
      const bordeX = Number(svg.clientLeft) || 0
      const bordeY = Number(svg.clientTop) || 0
      const ancho = Number(svg.clientWidth) || Math.max(1, rect.width - bordeX * 2)
      const alto = Number(svg.clientHeight) || Math.max(1, rect.height - bordeY * 2)
      return {
        left: rect.left + bordeX,
        top: rect.top + bordeY,
        width: Math.max(1, ancho),
        height: Math.max(1, alto),
      }
    }

    function puntoSvg(ev) {
      const rect = metricasSvg()
      const escalaX = (grid[0] * CELL) / rect.width
      const escalaY = (grid[1] * CELL) / rect.height
      const sx = (ev.clientX - rect.left) * escalaX
      const sy = (ev.clientY - rect.top) * escalaY
      return { sx, sy, cx: Math.floor(sx / CELL), cy: Math.floor(sy / CELL) }
    }

    function centroVisible() {
      const rect = contenedor.getBoundingClientRect()
      const bordeX = Number(contenedor.clientLeft) || 0
      const bordeY = Number(contenedor.clientTop) || 0
      const ancho = contenedor.clientWidth || rect.width || 1
      const alto = contenedor.clientHeight || rect.height || 1
      return {
        clientX: rect.left + bordeX + ancho / 2,
        clientY: rect.top + bordeY + alto / 2,
      }
    }

    function setZoom(valor, ancla) {
      const nuevo = limitarZoom(valor)
      if (nuevo === zoom) return zoom
      const puntoCliente = ancla && Number.isFinite(Number(ancla.clientX)) && Number.isFinite(Number(ancla.clientY))
        ? { clientX: Number(ancla.clientX), clientY: Number(ancla.clientY) }
        : centroVisible()
      const puntoLogico = puntoSvg(puntoCliente)
      zoom = nuevo
      render()
      const rect = metricasSvg()
      const xActual = rect.left + (puntoLogico.sx / (grid[0] * CELL)) * rect.width
      const yActual = rect.top + (puntoLogico.sy / (grid[1] * CELL)) * rect.height
      const dx = xActual - puntoCliente.clientX
      const dy = yActual - puntoCliente.clientY
      if (Number.isFinite(dx)) contenedor.scrollLeft += dx
      if (Number.isFinite(dy)) contenedor.scrollTop += dy
      notificarZoom()
      return zoom
    }

    function zoomPaso(direccion, ancla) {
      return setZoom(siguienteZoom(zoom, direccion), ancla)
    }

    function restablecerZoom(ancla) {
      return setZoom(1, ancla)
    }

    function abrirEditorTexto(item) {
      const rect = metricasSvg()
      const wrapRect = wrap.getBoundingClientRect()
      const rx = rect.width / (grid[0] * CELL)
      const ry = rect.height / (grid[1] * CELL)
      const ta = document.createElement('textarea')
      ta.className = 'hb-inline-editor'
      ta.value = item.texto || ''
      ta.maxLength = dsl.LIMITES.maxTexto
      ta.style.left = `${rect.left - wrapRect.left + item.x * CELL * rx}px`
      ta.style.top = `${rect.top - wrapRect.top + item.y * CELL * ry}px`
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
      svg.setAttribute('data-hb-zoom', String(Math.round(zoom * 100)))
      svg.style.width = `${w * zoom}px`
      svg.style.height = `${h * zoom}px`
      wrap.dataset.zoom = String(Math.round(zoom * 100))
      while (svg.firstChild) svg.removeChild(svg.firstChild)
      const defs = elSvg('defs')
      svg.appendChild(defs)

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
        const mostrarMenor = zoom >= 0.5
        const gMinor = elSvg('g', { stroke: 'var(--hb-grid, rgba(148,163,184,0.09))', 'stroke-width': 0.75 / zoom })
        const gMajor = elSvg('g', { stroke: 'var(--hb-grid-major, rgba(148,163,184,0.22))', 'stroke-width': 1 / zoom })
        for (let x = 1; x < grid[0]; x += 1) {
          if (x % 4 !== 0 && !mostrarMenor) continue
          const target = x % 4 === 0 ? gMajor : gMinor
          target.appendChild(elSvg('line', { x1: x * CELL, y1: 0, x2: x * CELL, y2: h }))
        }
        for (let y = 1; y < grid[1]; y += 1) {
          if (y % 4 !== 0 && !mostrarMenor) continue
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
        dibujarForma(g, defs, item, item.x * CELL, item.y * CELL, item.w * CELL, item.h * CELL, false, zoom)
        if (esSel) {
          const px = item.x * CELL
          const py = item.y * CELL
          const pw = item.w * CELL
          const ph = item.h * CELL
          const unidad = 1 / zoom
          g.appendChild(
            elSvg('rect', {
              x: px - unidad,
              y: py - unidad,
              width: pw + 2 * unidad,
              height: ph + 2 * unidad,
              fill: 'none',
              stroke: '#38bdf8',
              'stroke-width': 1.5 * unidad,
              'stroke-dasharray': seleccionados.size > 1 ? `${4 * unidad} ${2 * unidad}` : null,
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
                  x: hx - 4 * unidad,
                  y: hy - 4 * unidad,
                  width: 8 * unidad,
                  height: 8 * unidad,
                  rx: 1.5 * unidad,
                  fill: '#38bdf8',
                  stroke: '#0f172a',
                  'stroke-width': unidad,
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
            'stroke-width': 1.25 / zoom,
            'stroke-dasharray': `${4 / zoom} ${3 / zoom}`,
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
      notificarSeleccion()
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
        notificarSeleccion()
        return
      }

      if (!seleccionados.has(id)) {
        seleccionados = new Set([id])
      }
      render()
      notificarSeleccion()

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
        notificarSeleccion()
      }
      if (!drag) return
      const huboCambio = drag.cambio
      drag = null
      if (huboCambio) {
        emitirCambio()
        render()
        notificarSeleccion()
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

    svg.addEventListener('wheel', (ev) => {
      if (!(ev.ctrlKey || ev.metaKey)) return
      ev.preventDefault()
      let delta = Number(ev.deltaY) || 0
      if (ev.deltaMode === 1) delta *= 16
      else if (ev.deltaMode === 2) delta *= Math.max(1, contenedor.clientHeight || 800)
      delta = Math.max(-240, Math.min(240, delta))
      if (!delta) return
      const factor = Math.exp(-delta * ZOOM_RUEDA_SENSIBILIDAD)
      setZoom(zoom * factor, { clientX: ev.clientX, clientY: ev.clientY })
    }, { passive: false })

    wrap.addEventListener('keydown', (ev) => {
      if (ev.target && (ev.target.tagName === 'TEXTAREA' || ev.target.tagName === 'INPUT')) return
      const modZoom = (ev.ctrlKey || ev.metaKey) && !ev.altKey
      if (modZoom && (ev.key === '0' || ev.key === ')')) {
        ev.preventDefault()
        restablecerZoom()
        return
      }
      if (modZoom && (ev.key === '+' || ev.key === '=')) {
        ev.preventDefault()
        zoomPaso(1)
        return
      }
      if (modZoom && ev.key === '-') {
        ev.preventDefault()
        zoomPaso(-1)
        return
      }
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
            if (item.color) copia.color = item.color
            if (item.relleno) copia.relleno = item.relleno
            if (item.tam) copia.tam = item.tam
            if (item.alin) copia.alin = item.alin
            if (item.negrita) copia.negrita = true
            if (item.nota) copia.nota = item.nota
            if (item.ir) copia.ir = item.ir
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
      ZOOM_MIN,
      ZOOM_MAX,
      ZOOM_PASO,
      cargar(nuevaPantalla, nuevoGrid, viewport) {
        pantalla = nuevaPantalla
        grid = nuevoGrid || [24, 48]
        const vigentes = new Set(pantalla.el.map((e) => e.id))
        seleccionados = new Set([...seleccionados].filter((id) => vigentes.has(id)))
        wrap.classList.toggle('hb-device-movil', viewport === 'movil')
        wrap.classList.toggle('hb-device-tablet', viewport === 'tablet')
        wrap.classList.toggle('hb-device-escritorio', viewport === 'escritorio')
        wrap.classList.toggle('hb-device-frame', mostrarMarco)
        render()
        notificarSeleccion()
      },
      getSeleccionados() {
        return pantalla.el.filter((e) => seleccionados.has(e.id))
      },
      // Selección programática (panel de capas, inspector). Sincroniza el SVG
      // sin re-render completo del boceto, así no se pierde la edición en curso.
      seleccionar(ids) {
        const lista = Array.isArray(ids) ? ids : [ids]
        const vigentes = new Set(pantalla.el.map((e) => e.id))
        const next = new Set(lista.filter((id) => vigentes.has(id)))
        seleccionados = next
        render()
        notificarSeleccion()
        return next.size
      },
      aplicarPropiedad(patch) {
        const items = pantalla.el.filter((e) => seleccionados.has(e.id))
        if (items.length === 0) return false
        for (const it of items) {
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === null || v === '') delete it[k]
            else it[k] = v
          }
        }
        emitirCambio()
        render()
        notificarSeleccion()
        return true
      },
      moverCapa(modo) {
        if (seleccionados.size === 0) return false
        const sel = pantalla.el.filter((e) => seleccionados.has(e.id))
        const rest = pantalla.el.filter((e) => !seleccionados.has(e.id))
        pantalla.el = modo === 'frente' ? [...rest, ...sel] : [...sel, ...rest]
        emitirCambio()
        render()
        notificarSeleccion()
        return true
      },
      duplicarSeleccion() {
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
            if (item.color) copia.color = item.color
            if (item.relleno) copia.relleno = item.relleno
            if (item.tam) copia.tam = item.tam
            if (item.alin) copia.alin = item.alin
            if (item.negrita) copia.negrita = true
            if (item.nota) copia.nota = item.nota
            if (item.ir) copia.ir = item.ir
            nuevosIds.add(copia.id)
          }
        }
        if (nuevosIds.size > 0) {
          seleccionados = nuevosIds
          emitirCambio()
          render()
          notificarSeleccion()
        }
      },
      eliminarSeleccion() {
        if (seleccionados.size === 0) return
        pantalla.el = pantalla.el.filter((e) => !seleccionados.has(e.id))
        seleccionados = new Set()
        emitirCambio()
        render()
        notificarSeleccion()
      },
      setMostrarMarco(v) {
        mostrarMarco = Boolean(v)
        wrap.classList.toggle('hb-device-frame', mostrarMarco)
      },
      setHerramienta(h) {
        herramienta = h || 'seleccionar'
        wrap.dataset.herramienta = herramienta
      },
      setMostrarGrid(v) {
        mostrarGrid = Boolean(v)
        render()
      },
      setZoom,
      getZoom() {
        return zoom
      },
      zoomPaso,
      restablecerZoom,
      limitarZoom,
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
    PALETA_COLORES,
    ZOOM_MIN,
    ZOOM_MAX,
    ZOOM_PASO,
    limitarZoom,
    siguienteZoom,
    crearLienzo,
    renderMiniaturaSvg,
    exportarPng,
  }
})(typeof globalThis !== 'undefined' ? globalThis : window)
