// Hermes Bocetos — Panel acoplado/flotante, botón en composer y bidireccionalidad en chat.
// 100 % DOM nativo (createElement / textContent, 0 innerHTML).
(function (root) {
  'use strict'

  const EXT_ID = 'hermes-bocetos'
  const STORAGE_KEY = 'borrador_v1'
  const dsl = root.HermesBocetosDsl
  const lienzoApi = root.HermesBocetosLienzo
  if (!dsl || !lienzoApi) return

  const HERRAMIENTAS = [
    { id: 'seleccionar', icono: '↖', label: 'Seleccionar / Mover' },
    { id: 'contenedor', icono: '▢', label: 'Contenedor' },
    { id: 'header', icono: '▬', label: 'Encabezado' },
    { id: 'sidebar', icono: '◧', label: 'Barra lateral' },
    { id: 'tarjeta', icono: '▣', label: 'Tarjeta' },
    { id: 'boton', icono: '⬭', label: 'Botón' },
    { id: 'input', icono: '▭', label: 'Campo de texto' },
    { id: 'avatar', icono: '◯', label: 'Avatar / Círculo' },
    { id: 'texto', icono: 'T', label: 'Texto' },
    { id: 'imagen', icono: '▧', label: 'Imagen' },
    { id: 'lista', icono: '☰', label: 'Lista' },
    { id: 'flecha', icono: '→', label: 'Flecha / Flujo' },
  ]

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined && text !== null) node.textContent = String(text)
    return node
  }

  function clonar(obj) {
    return JSON.parse(JSON.stringify(obj))
  }

  let extApi = null
  function leerStorage() {
    try {
      const raw = extApi?.storage?.get
        ? extApi.storage.get(STORAGE_KEY)
        : localStorage.getItem(`hermes_ext:${EXT_ID}:${STORAGE_KEY}`)
      if (!raw) return null
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      const valid = dsl.validarYRepararBoceto(parsed)
      return valid.ok ? valid.boceto : null
    } catch {
      return null
    }
  }

  function guardarStorage(boceto) {
    try {
      const str = JSON.stringify(boceto)
      if (extApi?.storage?.set) extApi.storage.set(STORAGE_KEY, str)
      else localStorage.setItem(`hermes_ext:${EXT_ID}:${STORAGE_KEY}`, str)
    } catch {
      // ignore quota errors
    }
  }

  function insertarEnComposer(texto) {
    const msg = document.getElementById('msg')
    if (!msg) return false
    const actual = msg.value || ''
    msg.value = actual.trim() ? `${actual.trimEnd()}\n\n${texto}` : texto
    msg.dispatchEvent(new Event('input', { bubbles: true }))
    msg.focus()
    return true
  }

  function colapsarAgentTeamsSiAbierto() {
    const hatPanel = document.querySelector('.hat-panel:not([hidden])')
    if (!hatPanel) return
    const closeBtn = hatPanel.querySelector('[data-action="close"], .hat-close-btn')
    if (closeBtn instanceof HTMLElement) closeBtn.click()
  }

  document.addEventListener('click', (ev) => {
    const target = ev.target
    if (abierto && target && target.closest && target.closest('.hat-badge')) {
      setAbierto(false)
    }
  }, true)

  // Estado del editor
  let boceto = leerStorage() || dsl.crearBocetoVacio('movil')
  let bocetoBase = null // cuando se abre un boceto de Hermes, se guarda para calcular diff en rev+1
  let pantallaIdx = 0
  let abierto = false
  let flotante = false
  let mostrarGrid = true
  let mostrarMarco = true
  let mostrarMetaInspector = false
  let herramientaActiva = 'seleccionar'
  let seleccionadosActuales = []
  const historialUndo = []
  const historialRedo = []
  let ultimoSnapshot = clonar(boceto)

  function snapshotUndo() {
    historialUndo.push(clonar(boceto))
    if (historialUndo.length > 40) historialUndo.shift()
    historialRedo.length = 0
    ultimoSnapshot = clonar(boceto)
  }

  function registrarCambioLienzo() {
    historialUndo.push(ultimoSnapshot)
    if (historialUndo.length > 40) historialUndo.shift()
    historialRedo.length = 0
    ultimoSnapshot = clonar(boceto)
  }

  function deshacer() {
    if (historialUndo.length === 0) return
    historialRedo.push(clonar(boceto))
    boceto = historialUndo.pop()
    ultimoSnapshot = clonar(boceto)
    pantallaIdx = Math.min(pantallaIdx, boceto.pantallas.length - 1)
    guardarStorage(boceto)
    refrescarUI()
  }

  function rehacer() {
    if (historialRedo.length === 0) return
    historialUndo.push(clonar(boceto))
    boceto = historialRedo.pop()
    ultimoSnapshot = clonar(boceto)
    pantallaIdx = Math.min(pantallaIdx, boceto.pantallas.length - 1)
    guardarStorage(boceto)
    refrescarUI()
  }

  // Construcción del panel
  const panel = el('aside', 'hb-panel')
  panel.id = 'hb-panel'
  panel.setAttribute('aria-label', 'Editor de bocetos')
  panel.hidden = true

  // Tirador izquierdo para redimensionar ancho acoplado
  const resizer = el('div', 'hb-resizer')
  resizer.title = 'Arrastra para ajustar el ancho'
  panel.appendChild(resizer)

  let resizeStart = null
  resizer.addEventListener('pointerdown', (ev) => {
    if (flotante) return
    resizeStart = { x: ev.clientX, w: panel.getBoundingClientRect().width }
    try { resizer.setPointerCapture(ev.pointerId) } catch { /* ignore */ }
  })
  resizer.addEventListener('pointermove', (ev) => {
    if (!resizeStart) return
    const nw = Math.max(360, Math.min(760, resizeStart.w + (resizeStart.x - ev.clientX)))
    panel.style.width = `${nw}px`
  })
  resizer.addEventListener('pointerup', () => { resizeStart = null })
  resizer.addEventListener('pointercancel', () => { resizeStart = null })

  // Barra superior
  const topbar = el('header', 'hb-topbar')
  const tituloInput = el('input', 'hb-title-input')
  tituloInput.type = 'text'
  tituloInput.maxLength = 80
  tituloInput.setAttribute('aria-label', 'Título del boceto')
  tituloInput.addEventListener('change', () => {
    snapshotUndo()
    boceto.titulo = tituloInput.value.trim() || 'Boceto sin título'
    guardarStorage(boceto)
  })

  const vpSelect = el('select', 'hb-select')
  vpSelect.setAttribute('aria-label', 'Tamaño de pantalla')
  for (const [val, txt] of [['movil', 'Móvil'], ['tablet', 'Tablet'], ['escritorio', 'PC']]) {
    const opt = el('option', null, txt)
    opt.value = val
    vpSelect.appendChild(opt)
  }
  vpSelect.addEventListener('change', () => {
    snapshotUndo()
    boceto.viewport = vpSelect.value
    boceto.grid = [...dsl.PRESETS[boceto.viewport]]
    const v = dsl.validarYRepararBoceto(boceto)
    if (v.ok) boceto = v.boceto
    guardarStorage(boceto)
    refrescarUI()
  })

  const btnGrid = el('button', 'hb-icon-btn', '⊞')
  btnGrid.type = 'button'
  btnGrid.title = 'Mostrar/ocultar cuadrícula'
  btnGrid.addEventListener('click', () => {
    mostrarGrid = !mostrarGrid
    lienzo.setMostrarGrid(mostrarGrid)
    btnGrid.classList.toggle('hb-active', mostrarGrid)
  })

  const btnUndo = el('button', 'hb-icon-btn', '↶')
  btnUndo.type = 'button'
  btnUndo.title = 'Deshacer (Ctrl+Z)'
  btnUndo.addEventListener('click', deshacer)

  const btnRedo = el('button', 'hb-icon-btn', '↷')
  btnRedo.type = 'button'
  btnRedo.title = 'Rehacer (Ctrl+Y)'
  btnRedo.addEventListener('click', rehacer)

  const btnPng = el('button', 'hb-icon-btn', 'PNG')
  btnPng.type = 'button'
  btnPng.title = 'Exportar pantalla actual como PNG'
  btnPng.addEventListener('click', () => {
    const p = boceto.pantallas[pantallaIdx]
    if (p) lienzoApi.exportarPng(p, boceto.grid, `${boceto.id}-${p.id}`)
  })

  const btnFloat = el('button', 'hb-icon-btn', '❐')
  btnFloat.type = 'button'
  btnFloat.title = 'Alternar acoplado / flotante'
  btnFloat.addEventListener('click', () => {
    flotante = !flotante
    panel.classList.toggle('hb-floating', flotante)
    document.body.classList.toggle('hb-panel-open', abierto && !flotante)
    aplicarPosicionFlotante()
  })
  // Foco al frente compartido + arrastre libre desde .hb-topbar (v5)
  function traerAlFrente() {
    window.__hermesWinZ = Math.max(window.__hermesWinZ || 2100, 2100) + 1
    panel.style.zIndex = String(window.__hermesWinZ)
  }
  function aplicarPosicionFlotante() {
    if (!flotante) {
      panel.style.left = ''
      panel.style.top = ''
      panel.style.right = ''
      panel.style.bottom = ''
      return
    }
    try {
      const raw = localStorage.getItem('hb_window_pos')
      if (!raw) return
      const pos = JSON.parse(raw)
      if (typeof pos.left === 'number' && typeof pos.top === 'number') {
        const maxL = Math.max(8, window.innerWidth - 120)
        const maxT = Math.max(8, window.innerHeight - 80)
        panel.style.left = `${Math.max(8, Math.min(maxL, pos.left))}px`
        panel.style.top = `${Math.max(8, Math.min(maxT, pos.top))}px`
        panel.style.right = 'auto'
      }
    } catch { /* ignore */ }
  }
  panel.addEventListener('pointerdown', traerAlFrente)
  topbar.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return
    const t = ev.target
    if (t instanceof Element && t.closest('button, input, select, a, textarea')) return
    const rect = panel.getBoundingClientRect()
    const startX = ev.clientX
    const startY = ev.clientY
    const origLeft = rect.left
    const origTop = rect.top
    let moved = false
    const onMove = (m) => {
      const dx = m.clientX - startX
      const dy = m.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 4) return
      if (!moved) {
        moved = true
        flotante = true
        panel.classList.add('hb-floating')
        document.body.classList.remove('hb-panel-open')
        panel.style.right = 'auto'
      }
      const maxL = Math.max(8, window.innerWidth - 120)
      const maxT = Math.max(8, window.innerHeight - 80)
      panel.style.left = `${Math.round(Math.max(8, Math.min(maxL, origLeft + dx)))}px`
      panel.style.top = `${Math.round(Math.max(8, Math.min(maxT, origTop + dy)))}px`
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (moved) {
        const r = panel.getBoundingClientRect()
        try {
          localStorage.setItem('hb_window_pos', JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }))
        } catch { /* ignore */ }
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  })


  const btnCerrar = el('button', 'hb-icon-btn', '✕')
  btnCerrar.type = 'button'
  btnCerrar.title = 'Cerrar panel (Alt+B)'
  btnCerrar.addEventListener('click', () => togglePanel(false))

  const btnZoomOut = el('button', 'hb-icon-btn', '−')
  btnZoomOut.type = 'button'
  btnZoomOut.title = 'Alejar zoom'
  const lblZoom = el('span', 'hb-zoom-lbl', '100%')
  const btnZoomIn = el('button', 'hb-icon-btn', '+')
  btnZoomIn.type = 'button'
  btnZoomIn.title = 'Acercar zoom'

  function aplicarZoom(nuevo) {
    const actual = lienzo.setZoom(nuevo)
    lblZoom.textContent = `${Math.round(actual * 100)}%`
  }
  btnZoomOut.addEventListener('click', () => aplicarZoom(lienzo.getZoom() - 0.25))
  btnZoomIn.addEventListener('click', () => aplicarZoom(lienzo.getZoom() + 0.25))

  const btnTpl = el('button', 'hb-icon-btn', '✦')
  btnTpl.type = 'button'
  btnTpl.title = 'Plantillas rápidas'

  const btnAiPreview = el('button', 'hb-icon-btn', '👁')
  btnAiPreview.type = 'button'
  btnAiPreview.title = 'Qué entiende Hermes'

  const btnMore = el('button', 'hb-icon-btn', '⋯')
  btnMore.type = 'button'
  btnMore.title = 'Más opciones'

  topbar.append(tituloInput, vpSelect, btnTpl, btnUndo, btnRedo, btnAiPreview, btnMore, btnFloat, btnCerrar)
  panel.appendChild(topbar)

  // Popover 1: Plantillas rápidas
  const tplPopover = el('div', 'hb-popover')
  tplPopover.hidden = true
  for (const tpl of dsl.PLANTILLAS || []) {
    const item = el('button', 'hb-popover-item', tpl.nombre)
    item.type = 'button'
    item.addEventListener('click', () => {
      cerrarPopovers()
      snapshotUndo()
      boceto = tpl.crear()
      bocetoBase = null
      pantallaIdx = 0
      guardarStorage(boceto)
      refrescarUI()
    })
    tplPopover.appendChild(item)
  }
  tplPopover.appendChild(el('div', 'hb-popover-sep'))
  const itemClear = el('button', 'hb-popover-item', '🗑 Limpiar pantalla')
  itemClear.type = 'button'
  itemClear.addEventListener('click', () => {
    cerrarPopovers()
    snapshotUndo()
    const p = boceto.pantallas[pantallaIdx]
    if (p) p.el = []
    guardarStorage(boceto)
    refrescarUI()
  })
  tplPopover.appendChild(itemClear)
  panel.appendChild(tplPopover)

  // Popover 2: Qué entiende Hermes
  const aiPreviewDrawer = el('div', 'hb-popover hb-popover-wide hb-ai-preview')
  aiPreviewDrawer.hidden = true
  const aiPreviewHead = el('div', 'hb-ai-preview-head')
  const aiPreviewStats = el('span', 'hb-ai-stats', '')
  let verJsonEnPreview = false
  const btnToggleJson = el('button', 'hb-mini-btn', 'JSON')
  btnToggleJson.type = 'button'
  btnToggleJson.addEventListener('click', () => {
    verJsonEnPreview = !verJsonEnPreview
    btnToggleJson.textContent = verJsonEnPreview ? 'Resumen' : 'JSON'
    actualizarPreviewIa()
  })
  aiPreviewHead.append(el('strong', null, '👁 Qué entiende Hermes'), aiPreviewStats, btnToggleJson)
  const aiPreviewPre = el('pre', 'hb-ai-preview-pre', '')
  aiPreviewDrawer.append(aiPreviewHead, aiPreviewPre)
  panel.appendChild(aiPreviewDrawer)

  // Popover 3: Más opciones (Grid, Marco, PNG, Atajos)
  const morePopover = el('div', 'hb-popover')
  morePopover.hidden = true
  const mGrid = el('button', 'hb-popover-item hb-active', '⊞ Cuadrícula')
  mGrid.type = 'button'
  mGrid.addEventListener('click', () => {
    mostrarGrid = !mostrarGrid
    lienzo.setMostrarGrid(mostrarGrid)
    mGrid.classList.toggle('hb-active', mostrarGrid)
  })
  const mMarco = el('button', 'hb-popover-item hb-active', '📱 Marco de dispositivo')
  mMarco.type = 'button'
  mMarco.addEventListener('click', () => {
    mostrarMarco = !mostrarMarco
    lienzo.setMostrarMarco(mostrarMarco)
    mMarco.classList.toggle('hb-active', mostrarMarco)
  })
  const mPng = el('button', 'hb-popover-item', '⬇ Exportar PNG')
  mPng.type = 'button'
  mPng.addEventListener('click', () => {
    cerrarPopovers()
    const p = boceto.pantallas[pantallaIdx]
    if (p) lienzoApi.exportarPng(p, boceto.grid, `${boceto.id}-${p.id}`)
  })
  morePopover.append(
    mGrid,
    mMarco,
    mPng,
    el('div', 'hb-popover-sep'),
    el('div', 'hb-popover-help', 'Doble clic: texto · Arrastrar fondo: selección múltiple · Alt+B: abrir/cerrar'),
  )
  panel.appendChild(morePopover)

  function cerrarPopovers() {
    tplPopover.hidden = true
    aiPreviewDrawer.hidden = true
    morePopover.hidden = true
    btnTpl.classList.remove('hb-active')
    btnAiPreview.classList.remove('hb-active')
    btnMore.classList.remove('hb-active')
  }

  function togglePopover(pop, btn) {
    const abrir = pop.hidden
    cerrarPopovers()
    if (abrir) {
      pop.hidden = false
      btn.classList.add('hb-active')
      if (pop === aiPreviewDrawer) actualizarPreviewIa()
    }
  }

  btnTpl.addEventListener('click', (e) => { e.stopPropagation(); togglePopover(tplPopover, btnTpl) })
  btnAiPreview.addEventListener('click', (e) => { e.stopPropagation(); togglePopover(aiPreviewDrawer, btnAiPreview) })
  btnMore.addEventListener('click', (e) => { e.stopPropagation(); togglePopover(morePopover, btnMore) })
  panel.addEventListener('click', (e) => {
    const t = e.target
    if (t instanceof Element && !t.closest('.hb-popover')) {
      cerrarPopovers()
    }
  })

  // Inspector contextual compacto (oculto cuando no hay selección)
  const inspector = el('div', 'hb-inspector')
  inspector.hidden = true
  panel.appendChild(inspector)

  function renderInspector() {
    while (inspector.firstChild) inspector.removeChild(inspector.firstChild)
    if (!seleccionadosActuales || seleccionadosActuales.length === 0) {
      inspector.hidden = true
      return
    }
    inspector.hidden = false
    const primero = seleccionadosActuales[0]
    const row1 = el('div', 'hb-inspector-row')

    const paletaWrap = el('div', 'hb-seg-group')
    const pal = lienzoApi.PALETA_COLORES || {}
    for (const cKey of dsl.COLORES || []) {
      const info = pal[cKey] || { label: cKey, stroke: '#94a3b8' }
      const sw = el('button', 'hb-swatch')
      sw.type = 'button'
      sw.title = info.label
      sw.style.background = info.stroke
      sw.classList.toggle('hb-active', primero.color === cKey)
      sw.addEventListener('click', () => {
        snapshotUndo()
        lienzo.aplicarPropiedad({ color: primero.color === cKey ? undefined : cKey })
      })
      paletaWrap.appendChild(sw)
    }
    row1.appendChild(paletaWrap)

    const fillGroup = el('div', 'hb-seg-group')
    for (const [rk, rIco, rTitle] of [['suave', '◐', 'Suave'], ['solido', '●', 'Sólido'], ['borde', '◯', 'Borde']]) {
      const b = el('button', 'hb-seg-btn', rIco)
      b.type = 'button'
      b.title = rTitle
      b.classList.toggle('hb-active', (primero.relleno || 'suave') === rk)
      b.addEventListener('click', () => {
        snapshotUndo()
        lienzo.aplicarPropiedad({ relleno: rk === 'suave' ? undefined : rk })
      })
      fillGroup.appendChild(b)
    }
    row1.appendChild(fillGroup)

    const tamSel = el('select', 'hb-select')
    tamSel.title = 'Tamaño de texto'
    for (const tk of dsl.TAMANOS_TEXTO || ['sm', 'md', 'lg', 'xl']) {
      const opt = el('option', null, tk.toUpperCase())
      opt.value = tk
      tamSel.appendChild(opt)
    }
    tamSel.value = primero.tam || 'md'
    tamSel.addEventListener('change', () => {
      snapshotUndo()
      lienzo.aplicarPropiedad({ tam: tamSel.value === 'md' ? undefined : tamSel.value })
    })
    row1.appendChild(tamSel)

    const alinOrder = ['izq', 'centro', 'der']
    const alinIcons = { izq: '◧', centro: '◫', der: '◨' }
    const alinGroup = el('div', 'hb-seg-group')
    const curAlin = primero.alin || 'izq'
    const bAlin = el('button', 'hb-seg-btn', alinIcons[curAlin] || '◧')
    bAlin.type = 'button'
    bAlin.title = 'Cambiar alineación'
    bAlin.addEventListener('click', () => {
      const next = alinOrder[(alinOrder.indexOf(curAlin) + 1) % alinOrder.length]
      snapshotUndo()
      lienzo.aplicarPropiedad({ alin: next })
    })
    const bBold = el('button', 'hb-seg-btn hb-bold-btn', 'B')
    bBold.type = 'button'
    bBold.title = 'Negrita'
    bBold.classList.toggle('hb-active', primero.negrita === true)
    bBold.addEventListener('click', () => {
      snapshotUndo()
      lienzo.aplicarPropiedad({ negrita: primero.negrita ? undefined : true })
    })
    alinGroup.append(bAlin, bBold)
    row1.appendChild(alinGroup)

    const actGroup = el('div', 'hb-seg-group')
    for (const [ico, title, fn] of [
      ['⬆', 'Al frente', () => { snapshotUndo(); lienzo.moverCapa('frente') }],
      ['⬇', 'Atrás', () => { snapshotUndo(); lienzo.moverCapa('atras') }],
      ['⧉', 'Duplicar', () => { snapshotUndo(); lienzo.duplicarSeleccion() }],
      ['🗑', 'Eliminar', () => { snapshotUndo(); lienzo.eliminarSeleccion() }],
    ]) {
      const b = el('button', 'hb-seg-btn', ico)
      b.type = 'button'
      b.title = title
      b.addEventListener('click', fn)
      actGroup.appendChild(b)
    }
    if (seleccionadosActuales.length === 1) {
      const bMeta = el('button', 'hb-seg-btn', '💬')
      bMeta.type = 'button'
      bMeta.title = 'Nota IA y navegación'
      bMeta.classList.toggle('hb-active', mostrarMetaInspector || Boolean(primero.nota || primero.ir))
      bMeta.addEventListener('click', () => {
        mostrarMetaInspector = !mostrarMetaInspector
        renderInspector()
      })
      actGroup.appendChild(bMeta)
    }
    row1.appendChild(actGroup)
    inspector.appendChild(row1)

    if (seleccionadosActuales.length === 1 && mostrarMetaInspector) {
      const row2 = el('div', 'hb-inspector-row hb-inspector-row2')
      const notaInput = el('input', 'hb-insp-input')
      notaInput.type = 'text'
      notaInput.maxLength = dsl.LIMITES.maxTexto
      notaInput.placeholder = 'Nota para Hermes...'
      notaInput.value = primero.nota || ''
      notaInput.addEventListener('change', () => {
        snapshotUndo()
        lienzo.aplicarPropiedad({ nota: notaInput.value.trim() || undefined })
      })

      const irSelect = el('select', 'hb-select')
      const optNone = el('option', null, '↪ sin enlace')
      optNone.value = ''
      irSelect.appendChild(optNone)
      for (const p of boceto.pantallas) {
        const opt = el('option', null, `↪ ${p.id}: ${p.nombre}`)
        opt.value = p.id
        irSelect.appendChild(opt)
      }
      irSelect.value = primero.ir || ''
      irSelect.addEventListener('change', () => {
        snapshotUndo()
        lienzo.aplicarPropiedad({ ir: irSelect.value || undefined })
      })

      row2.append(notaInput, irSelect)
      inspector.appendChild(row2)
    }
  }

  function actualizarPreviewIa() {
    if (aiPreviewDrawer.hidden) return
    const totalEls = boceto.pantallas.reduce((acc, p) => acc + p.el.length, 0)
    aiPreviewStats.textContent = `${boceto.pantallas.length} pant. · ${totalEls} elem.`
    aiPreviewPre.textContent = verJsonEnPreview
      ? JSON.stringify(boceto, null, 2)
      : dsl.generarResumenEspacial(boceto)
  }

  // Cuerpo central: riel izquierdo + lienzo SVG
  const body = el('div', 'hb-body')
  const rail = el('div', 'hb-rail')
  rail.setAttribute('role', 'toolbar')
  rail.setAttribute('aria-label', 'Figuras del boceto')

  const railBtns = new Map()
  for (const h of HERRAMIENTAS) {
    const b = el('button', 'hb-tool-btn', h.icono)
    b.type = 'button'
    b.title = h.label
    b.setAttribute('aria-label', h.label)
    b.addEventListener('click', () => {
      if (h.id !== 'seleccionar' && herramientaActiva === h.id) {
        snapshotUndo()
        lienzo.agregarCentro(h.id)
        herramientaActiva = 'seleccionar'
      } else {
        herramientaActiva = h.id
      }
      lienzo.setHerramienta(herramientaActiva)
      actualizarRail()
    })
    railBtns.set(h.id, b)
    rail.appendChild(b)
  }
  body.appendChild(rail)

  const canvasHost = el('div', 'hb-canvas-host')
  const zoomPill = el('div', 'hb-zoom-pill')
  zoomPill.append(btnZoomOut, lblZoom, btnZoomIn)
  body.append(canvasHost, zoomPill)
  panel.appendChild(body)

  const lienzo = lienzoApi.crearLienzo(canvasHost, {
    alCambiar() {
      registrarCambioLienzo()
      guardarStorage(boceto)
      renderStripPantallas()
      actualizarPreviewIa()
    },
    alCambiarSeleccion(items) {
      seleccionadosActuales = items || []
      renderInspector()
    },
    alCambiarHerramienta(h) {
      herramientaActiva = h
      actualizarRail()
    },
    alDeshacer: deshacer,
    alRehacer: rehacer,
  })

  function actualizarRail() {
    for (const [id, b] of railBtns.entries()) {
      b.classList.toggle('hb-active', id === herramientaActiva)
    }
  }

  // Strip inferior: pantallas ordenadas + acciones
  const footer = el('footer', 'hb-footer')
  const strip = el('div', 'hb-screens-strip')
  const actions = el('div', 'hb-footer-actions')

  const btnAddScreen = el('button', 'hb-btn-sec', '+ Pantalla')
  btnAddScreen.type = 'button'
  btnAddScreen.addEventListener('click', () => {
    if (boceto.pantallas.length >= dsl.LIMITES.maxPantallas) return
    snapshotUndo()
    const usados = new Set(boceto.pantallas.map((p) => p.id))
    let n = boceto.pantallas.length + 1
    while (usados.has(`p${n}`)) n += 1
    boceto.pantallas.push({ id: `p${n}`, nombre: `Pantalla ${n}`, el: [] })
    pantallaIdx = boceto.pantallas.length - 1
    guardarStorage(boceto)
    refrescarUI()
  })

  const btnCopiar = el('button', 'hb-btn-sec', 'Copiar')
  btnCopiar.type = 'button'
  btnCopiar.addEventListener('click', () => {
    const out = prepararBocetoParaEnviar()
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(out).then(() => {
        btnCopiar.textContent = 'Copiado ✓'
        setTimeout(() => { btnCopiar.textContent = 'Copiar' }, 1400)
      })
    }
  })

  const btnInsertar = el('button', 'hb-btn-pri', 'Insertar en prompt')
  btnInsertar.type = 'button'
  btnInsertar.addEventListener('click', () => {
    const out = prepararBocetoParaEnviar()
    if (insertarEnComposer(out)) {
      btnInsertar.textContent = 'Insertado ✓'
      setTimeout(() => { btnInsertar.textContent = 'Insertar en prompt' }, 1400)
    }
  })

  actions.append(btnAddScreen, btnCopiar, btnInsertar)
  footer.append(strip, actions)
  panel.appendChild(footer)

  function prepararBocetoParaEnviar() {
    const envio = clonar(boceto)
    envio.autor = 'usuario'
    if (bocetoBase) {
      envio.base_rev = bocetoBase.rev
      envio.rev = Math.max(bocetoBase.rev + 1, (envio.rev || 1))
    }
    return dsl.serializarParaPrompt(envio, bocetoBase)
  }

  function renderStripPantallas() {
    while (strip.firstChild) strip.removeChild(strip.firstChild)
    boceto.pantallas.forEach((p, idx) => {
      const tab = el('div', idx === pantallaIdx ? 'hb-screen-tab hb-active' : 'hb-screen-tab')
      tab.addEventListener('click', () => {
        pantallaIdx = idx
        refrescarUI()
      })
      tab.appendChild(lienzoApi.renderMiniaturaSvg(p, boceto.grid))

      const meta = el('div', 'hb-screen-meta')
      const lbl = el('span', 'hb-screen-name', `${idx + 1}. ${p.nombre}`)
      lbl.title = 'Doble clic para renombrar'
      lbl.addEventListener('dblclick', (ev) => {
        ev.stopPropagation()
        const nuevo = window.prompt('Nombre de la pantalla:', p.nombre)
        if (nuevo && nuevo.trim()) {
          snapshotUndo()
          p.nombre = nuevo.trim().slice(0, 60)
          guardarStorage(boceto)
          renderStripPantallas()
        }
      })
      meta.appendChild(lbl)

      const ctrl = el('div', 'hb-screen-ctrl')
      if (idx > 0) {
        const bPrev = el('button', 'hb-mini-btn', '◀')
        bPrev.type = 'button'
        bPrev.title = 'Mover pantalla antes'
        bPrev.addEventListener('click', (ev) => {
          ev.stopPropagation()
          snapshotUndo()
          const tmp = boceto.pantallas[idx - 1]
          boceto.pantallas[idx - 1] = boceto.pantallas[idx]
          boceto.pantallas[idx] = tmp
          pantallaIdx = idx - 1
          guardarStorage(boceto)
          refrescarUI()
        })
        ctrl.appendChild(bPrev)
      }
      if (idx < boceto.pantallas.length - 1) {
        const bNext = el('button', 'hb-mini-btn', '▶')
        bNext.type = 'button'
        bNext.title = 'Mover pantalla después'
        bNext.addEventListener('click', (ev) => {
          ev.stopPropagation()
          snapshotUndo()
          const tmp = boceto.pantallas[idx + 1]
          boceto.pantallas[idx + 1] = boceto.pantallas[idx]
          boceto.pantallas[idx] = tmp
          pantallaIdx = idx + 1
          guardarStorage(boceto)
          refrescarUI()
        })
        ctrl.appendChild(bNext)
      }
      if (boceto.pantallas.length > 1) {
        const bDel = el('button', 'hb-mini-btn', '✕')
        bDel.type = 'button'
        bDel.title = 'Eliminar pantalla'
        bDel.addEventListener('click', (ev) => {
          ev.stopPropagation()
          snapshotUndo()
          boceto.pantallas.splice(idx, 1)
          pantallaIdx = Math.min(pantallaIdx, boceto.pantallas.length - 1)
          guardarStorage(boceto)
          refrescarUI()
        })
        ctrl.appendChild(bDel)
      }
      meta.appendChild(ctrl)
      tab.appendChild(meta)
      strip.appendChild(tab)
    })
  }

  function refrescarUI() {
    tituloInput.value = boceto.titulo || ''
    vpSelect.value = boceto.viewport || 'movil'
    btnGrid.classList.toggle('hb-active', mostrarGrid)
    actualizarRail()
    const p = boceto.pantallas[pantallaIdx] || boceto.pantallas[0]
    if (p) lienzo.cargar(p, boceto.grid, boceto.viewport)
    renderStripPantallas()
    renderInspector()
    actualizarPreviewIa()
  }

  function togglePanel(forzar) {
    abierto = typeof forzar === 'boolean' ? forzar : !abierto
    panel.hidden = !abierto
    document.body.classList.toggle('hb-panel-open', abierto && !flotante)
    if (abierto) {
      refrescarUI()
    }
  }

  function abrirBocetoDesdeChat(b) {
    snapshotUndo()
    bocetoBase = clonar(b)
    boceto = clonar(b)
    pantallaIdx = 0
    guardarStorage(boceto)
    togglePanel(true)
  }

  // Botón [ ✏ Boceto ] en el composer
  function montarBotonComposer() {
    if (document.getElementById('hb-composer-btn')) return
    const host = document.getElementById('composerWrap') || document.getElementById('composerBox')
    if (!host) return
    const btn = el('button', 'hb-composer-pill', '✏ Boceto')
    btn.id = 'hb-composer-btn'
    btn.type = 'button'
    btn.title = 'Abrir editor de bocetos (Alt+B)'
    btn.addEventListener('click', () => togglePanel())
    host.appendChild(btn)
  }

  // Bidireccionalidad Hermes → Usuario: detectar ```boceto en #msgInner
  function mejorarBloquesBoceto() {
    const msgInner = document.getElementById('msgInner')
    if (!msgInner) return
    const codes = msgInner.querySelectorAll('pre > code.language-boceto')
    for (const code of codes) {
      const pre = code.parentElement
      if (!pre || pre.dataset.hbEnhanced === '1') continue
      const res = dsl.parseBoceto(code.textContent || '')
      if (!res.ok) continue
      pre.dataset.hbEnhanced = '1'
      const b = res.boceto

      const card = el('div', 'hb-chat-card')
      const head = el('div', 'hb-chat-card-head')
      head.appendChild(el('strong', null, `✏ ${b.titulo}`))
      head.appendChild(el('span', 'hb-chat-badge', `${b.id} · rev ${b.rev} · ${b.viewport}`))
      card.appendChild(head)

      const thumbs = el('div', 'hb-chat-thumbs')
      for (const p of b.pantallas) {
        const item = el('div', 'hb-chat-thumb-item')
        item.appendChild(lienzoApi.renderMiniaturaSvg(p, b.grid))
        item.appendChild(el('span', null, p.nombre))
        thumbs.appendChild(item)
      }
      card.appendChild(thumbs)

      const btns = el('div', 'hb-chat-actions')
      const bEdit = el('button', 'hb-btn-pri', 'Abrir y editar')
      bEdit.type = 'button'
      bEdit.addEventListener('click', () => abrirBocetoDesdeChat(b))
      const bApprove = el('button', 'hb-btn-sec', 'Aprobar e implementar')
      bApprove.type = 'button'
      bApprove.addEventListener('click', () => {
        insertarEnComposer(`Apruebo el boceto ${b.id} (rev ${b.rev}), procede a implementarlo.`)
      })
      btns.append(bEdit, bApprove)
      card.appendChild(btns)

      const details = el('details', 'hb-json-details')
      details.appendChild(el('summary', null, 'ver JSON'))
      pre.parentNode.insertBefore(card, pre)
      card.appendChild(details)
      details.appendChild(pre)
    }
  }

  // Atajo global Alt+B
  document.addEventListener('keydown', (ev) => {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'b') {
      ev.preventDefault()
      togglePanel()
    }
  })

  function inicializar() {
    if (!document.getElementById('hb-panel')) {
      document.body.appendChild(panel)
    }
    montarBotonComposer()
    mejorarBloquesBoceto()

    let enStreaming = false
    let debounceTimer = null
    function programarMejora() {
      if (enStreaming) return
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        if (!enStreaming) mejorarBloquesBoceto()
      }, 120)
    }

    if (root.hermesExt && typeof root.hermesExt.register === 'function') {
      try {
        extApi = root.hermesExt.register(EXT_ID)
        if (extApi?.events?.on) {
          extApi.events.on('turn:start', () => { enStreaming = true })
          extApi.events.on('turn:complete', () => { enStreaming = false; programarMejora() })
          extApi.events.on('turn:error', () => { enStreaming = false; programarMejora() })
          extApi.events.on('turn:cancel', () => { enStreaming = false; programarMejora() })
        }
      } catch {
        // fallback silencioso
      }
    }

    const obs = new MutationObserver(() => {
      montarBotonComposer()
      programarMejora()
    })
    obs.observe(document.body, { childList: true, subtree: true })
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inicializar)
  } else {
    inicializar()
  }
})(typeof globalThis !== 'undefined' ? globalThis : window)
