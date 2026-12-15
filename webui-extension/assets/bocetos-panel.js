// Hermes Bocetos — Panel acoplado/flotante, botón en composer y bidireccionalidad en chat.
// 100 % DOM nativo (createElement / textContent, 0 innerHTML).
(function (root) {
  'use strict'

  const EXT_ID = 'hermes-bocetos'
  const STORAGE_KEY = 'borrador_v1'
  const ESTADO_KEY = 'estado_v1'
  const STORAGE_NS = `hermes.ext.storage.${encodeURIComponent(EXT_ID)}`
  const LEGACY_KEY = `hermes_ext:${EXT_ID}:${STORAGE_KEY}`
  const LEGACY_ESTADO_KEY = `hermes_ext:${EXT_ID}:${ESTADO_KEY}`
  const CANAL_SYNC = 'hermes-bocetos-sync'
  const HANDOFF_KEY = `hermes_ext:${EXT_ID}:handoff_v1`
  const POPUP_ALIVE_KEY = 'hb_popup_alive'
  const POPUP_PROBE_KEY = 'hb_popup_probe'
  const PRESENCIA_TTL_MS = 15000
  const PRESENCIA_GRACIA_MS = 2500
  const INSTANCE_ID = `hb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || ''
  const standalone = root.__HERMES_BOCETOS_STANDALONE === true
  const dsl = root.HermesBocetosDsl
  const lienzoApi = root.HermesBocetosLienzo
  const catalogoApi = root.HermesBocetosCatalogo
  if (!dsl || !lienzoApi) return

  // --- v2.3.0 · Opción C: catálogo local por conversación ------------------
  const VINCULO_PREFIJO = 'hb.catalogo.v1:vinculo:'
  const VINCULO_TTL_MS = 12 * 60 * 60 * 1000
  const HANDOFF_V2_PREFIJO = 'hb.handoff.v2:'
  const LEGADO_MIGRADO_KEY = 'hb.catalogo.v1:legadoMigrado'
  const LINK_STANDALONE = standalone && root.__HERMES_BOCETOS_LINK__ ? root.__HERMES_BOCETOS_LINK__ : null
  const almacenLocal = {
    leer(clave) { try { return localStorage.getItem(clave) } catch { return null } },
    escribir(clave, texto) { localStorage.setItem(clave, texto) },
    eliminar(clave) { localStorage.removeItem(clave) },
  }
  const catalogo = catalogoApi ? catalogoApi.crearCatalogo({ almacen: almacenLocal }) : null
  let sesionId = ''
  let sesionConfirmada = false
  let edicion = null
  let noncePopup = ''
  let soloLectura = false
  let vistaHistorica = null
  let sinDiseno = true
  const edicionesPorSesion = new Map()
  let legadoMigrado = false
  const refUndoPorId = new Map()
  const refRedoPorId = new Map()
  let refPendiente = null

  function claveHistorialRef(id) {
    return `${sesionId}\u0000${id}`
  }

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

  // --- Transición de formato: referencia geométrica estable -------------------
  // `refGeom` guarda, por pantalla+ID, la última geometría que el usuario
  // colocó o editó y la grilla en la que lo hizo. Al cambiar de formato se
  // proyecta desde esa referencia (lo que cabe en la grilla destino no se
  // mueve; lo que desborda se recoloca/redimensiona sin colapsar ni pisar
  // hermanos). Volver al formato de la referencia devuelve la geometría exacta
  // sin redondeo acumulativo. Al editar un elemento en otro formato se reancla
  // solo ese elemento a la grilla donde se editó.
  const refGeom = new Map()
  let refBocetoId = ''
  let refRev = null

  function claveRef(pid, eid) {
    return `${pid}\u0000${eid}`
  }

  function leerRefActual() {
    const geom = {}
    for (const [k, v] of refGeom.entries()) {
      geom[k] = { grid: [v.grid[0], v.grid[1]], x: v.x, y: v.y, w: v.w, h: v.h }
    }
    return { id: refBocetoId, rev: refRev, geom }
  }

  function cargarRef(estado) {
    refGeom.clear()
    refBocetoId = estado && typeof estado.id === 'string' ? estado.id : ''
    refRev = estado && Number.isFinite(Number(estado.rev)) ? Number(estado.rev) : null
    const geom = estado && estado.geom ? estado.geom : {}
    for (const k of Object.keys(geom)) {
      const v = geom[k]
      if (!v || !Array.isArray(v.grid) || v.grid.length !== 2) continue
      const gx = Number(v.grid[0])
      const gy = Number(v.grid[1])
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue
      refGeom.set(k, {
        grid: [gx, gy],
        x: Number(v.x) || 0,
        y: Number(v.y) || 0,
        w: Math.max(1, Number(v.w) || 1),
        h: Math.max(1, Number(v.h) || 1),
      })
    }
  }

  function inicializarReferencia(boc) {
    if (!boc || !Array.isArray(boc.pantallas)) return
    refGeom.clear()
    refBocetoId = boc.id || ''
    refRev = Number.isFinite(Number(boc.rev)) ? Number(boc.rev) : null
    const grid = [boc.grid[0], boc.grid[1]]
    for (const p of boc.pantallas) {
      for (const e of p.el || []) {
        refGeom.set(claveRef(p.id, e.id), { grid: [grid[0], grid[1]], x: e.x, y: e.y, w: e.w, h: e.h })
      }
    }
  }

  // La referencia solo aplica al mismo documento y revisión; además debe cubrir
  // todos los elementos vigentes (si falta alguno se recalcula completa).
  function cargarRefSiCompatible(estadoRef, boc) {
    if (!estadoRef || typeof estadoRef !== 'object' || !boc) return false
    if (estadoRef.id !== (boc.id || '')) return false
    const revRef = Number(estadoRef.rev)
    const revBoc = Number(boc.rev)
    if (!Number.isFinite(revRef) || !Number.isFinite(revBoc) || revRef !== revBoc) return false
    if (!estadoRef.geom || typeof estadoRef.geom !== 'object') return false
    cargarRef(estadoRef)
    const vigentes = new Set()
    for (const p of boc.pantallas || []) {
      for (const e of p.el || []) vigentes.add(claveRef(p.id, e.id))
    }
    for (const k of [...refGeom.keys()]) {
      if (!vigentes.has(k)) refGeom.delete(k)
    }
    if (refGeom.size < vigentes.size) return false
    return true
  }

  function podarRefPantalla(pid) {
    const prefijo = `${pid}\u0000`
    for (const k of [...refGeom.keys()]) {
      if (k.startsWith(prefijo)) refGeom.delete(k)
    }
  }

  function rectSolapa(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  }

  function proyectarPantalla(els, pid, targetGrid) {
    const [C, R] = targetGrid
    const refs = new Map()
    for (const e of els) {
      const r = refGeom.get(claveRef(pid, e.id))
      if (r) refs.set(e.id, r)
    }
    const refEls = els
      .filter((e) => refs.has(e.id))
      .map((e) => ({ id: e.id, tipo: e.tipo, x: refs.get(e.id).x, y: refs.get(e.id).y, w: refs.get(e.id).w, h: refs.get(e.id).h }))
    const conPadre = dsl.calcularPadres(refEls)
    const padres = new Map(conPadre.map((e) => [e.id, e.padre || null]))
    const orden = new Map(els.map((e, i) => [e.id, i]))
    const esAncestro = (a, b) => {
      let p = padres.get(b)
      while (p) {
        if (p === a) return true
        p = padres.get(p)
      }
      return false
    }
    const relacionados = (a, b) => esAncestro(a, b) || esAncestro(b, a)
    const fits = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= C && r.y + r.h <= R
    const cabeCache = new Map()
    function cabe(id) {
      if (cabeCache.has(id)) return cabeCache.get(id)
      const r = refs.get(id)
      let ok = !!r && fits(r)
      const p = padres.get(id)
      if (ok && p) ok = cabe(p)
      cabeCache.set(id, ok)
      return ok
    }
    function profundidad(id) {
      let d = 0
      let p = padres.get(id)
      while (p) {
        d += 1
        p = padres.get(p)
      }
      return d
    }
    const out = new Map()
    const colocados = []
    const pendientes = []
    for (const e of els) {
      const r = refs.get(e.id)
      if (!r) continue
      if (cabe(e.id)) {
        const rect = { x: r.x, y: r.y, w: r.w, h: r.h }
        out.set(e.id, rect)
        colocados.push({ id: e.id, rect })
      } else {
        pendientes.push({ e, r })
      }
    }
    pendientes.sort(
      (a, b) =>
        profundidad(a.e.id) - profundidad(b.e.id) ||
        b.r.w * b.r.h - a.r.w * a.r.h ||
        orden.get(a.e.id) - orden.get(b.e.id),
    )

    function bloqueado(id, rect) {
      for (const c of colocados) {
        if (c.id === id || relacionados(id, c.id)) continue
        if (rectSolapa(rect, c.rect)) return true
      }
      return false
    }

    function candidatosTamano(r, bounds) {
      const maxW = bounds.w
      const maxH = bounds.h
      const minW = Math.min(Math.max(1, r.w >= 2 ? 2 : r.w), maxW)
      const minH = Math.min(Math.max(1, r.h >= 2 ? 2 : r.h), maxH)
      const areaRef = r.w * r.h
      const minArea = areaRef >= 4 ? Math.floor(areaRef / 2) + 1 : 1
      const lista = []
      const vistos = new Set()
      function add(w, h) {
        w = Math.round(w)
        h = Math.round(h)
        if (!Number.isFinite(w) || !Number.isFinite(h)) return
        if (w < minW || h < minH || w > maxW || h > maxH) return
        if (w * h < minArea) return
        const clave = `${w}x${h}`
        if (vistos.has(clave)) return
        vistos.add(clave)
        lista.push({ w, h })
      }
      const wPref = Math.min(r.w, maxW)
      const hPref = Math.min(r.h, maxH)
      const wAtX = bounds.x + maxW - Math.max(r.x, bounds.x)
      const hAtY = bounds.y + maxH - Math.max(r.y, bounds.y)
      add(wPref, hPref)
      add(wAtX, hAtY)
      add(Math.min(r.w, wAtX), Math.min(r.h, hAtY))
      for (const w of [wPref, Math.min(r.w, Math.max(minW, wAtX))]) {
        const hNeed = Math.ceil(minArea / w)
        add(w, hNeed)
        add(w, Math.min(maxH, Math.max(hPref, hNeed)))
        add(w, maxH)
      }
      for (const h of [hPref, Math.min(r.h, Math.max(minH, hAtY))]) {
        const wNeed = Math.ceil(minArea / h)
        add(wNeed, h)
        add(Math.min(maxW, Math.max(wPref, wNeed)), h)
        add(maxW, h)
      }
      add(minW, Math.min(maxH, Math.ceil(minArea / minW)))
      add(Math.min(maxW, Math.ceil(minArea / minH)), minH)
      return { lista, minW, minH }
    }

    function buscarRect(e, r, bounds) {
      const { lista, minW, minH } = candidatosTamano(r, bounds)
      const maxX = bounds.x + bounds.w
      const maxY = bounds.y + bounds.h
      let mejor = null
      for (const size of lista) {
        const { w, h } = size
        const xMax = maxX - w
        const yMax = maxY - h
        if (xMax < bounds.x || yMax < bounds.y) continue
        const wPen = 4 * (Math.abs(w - r.w) + Math.abs(h - r.h))
        for (let y = bounds.y; y <= yMax; y += 1) {
          const dy = Math.abs(y - r.y)
          for (let x = bounds.x; x <= xMax; x += 1) {
            const dx = Math.abs(x - r.x)
            const score = dx + dy + wPen
            if (mejor && score > mejor.score) continue
            const rect = { x, y, w, h }
            if (bloqueado(e.id, rect)) continue
            const disp = dx + dy
            const area = w * h
            if (
              !mejor ||
              score < mejor.score ||
              (score === mejor.score &&
                (disp < mejor.disp ||
                  (disp === mejor.disp && (dx < mejor.dx || (dx === mejor.dx && area > mejor.area)))))
            ) {
              mejor = { rect, score, disp, dx, area }
            }
          }
        }
      }
      if (mejor) return mejor.rect
      // Sin hueco libre: recorte explícito dentro de bounds (no silencioso).
      const w = Math.max(1, Math.min(r.w, bounds.w))
      const h = Math.max(1, Math.min(r.h, bounds.h))
      const x = Math.max(bounds.x, Math.min(r.x, bounds.x + bounds.w - w))
      const y = Math.max(bounds.y, Math.min(r.y, bounds.y + bounds.h - h))
      console.warn('[bocetos] transición sin colocación libre para', e.id)
      return { x, y, w, h }
    }

    for (const { e, r } of pendientes) {
      const pidPadre = padres.get(e.id) || null
      const padreCol = pidPadre ? colocados.find((c) => c.id === pidPadre) : null
      const bounds = padreCol ? padreCol.rect : { x: 0, y: 0, w: C, h: R }
      const rect = buscarRect(e, r, bounds)
      out.set(e.id, rect)
      colocados.push({ id: e.id, rect })
    }

    // Referencias mixtas: tras editar en otra grilla, `refGeom` guarda anclas
    // con grillas distintas. Un ancla ajena que "cabe" en la destino puede caer
    // sobre un elemento anclado en la propia grilla destino (solape nuevo).
    // Se reubica solo el ancla ajena, preservando la jerarquía de referencia.
    const colocadosPorId = new Map(colocados.map((c) => [c.id, c]))
    const esAnclaDeDestino = (id) => {
      const r = refs.get(id)
      return !!r && r.grid[0] === C && r.grid[1] === R
    }
    const solapaAlgunColocado = (id, rect) => {
      for (const c of colocados) {
        if (c.id === id || relacionados(id, c.id)) continue
        if (rectSolapa(rect, c.rect)) return true
      }
      return false
    }
    const ajenos = els
      .filter((e) => refs.has(e.id) && !esAnclaDeDestino(e.id))
      .slice()
      .sort((a, b) => profundidad(a.id) - profundidad(b.id) || orden.get(a.id) - orden.get(b.id))
    for (const e of ajenos) {
      const r = refs.get(e.id)
      const c = colocadosPorId.get(e.id)
      if (!r || !c) continue
      if (!solapaAlgunColocado(e.id, c.rect)) continue
      const pidPadre = padres.get(e.id) || null
      const padreCol = pidPadre ? colocadosPorId.get(pidPadre) : null
      const bounds = padreCol ? padreCol.rect : { x: 0, y: 0, w: C, h: R }
      const rect = buscarRect(e, r, bounds)
      c.rect = rect
      out.set(e.id, rect)
    }
    return out
  }

  function proyectarBoceto(boc, targetGrid) {
    const res = new Map()
    for (const p of boc.pantallas) {
      const mapa = proyectarPantalla(p.el, p.id, targetGrid)
      for (const [eid, rect] of mapa.entries()) res.set(claveRef(p.id, eid), rect)
    }
    return res
  }

  function aplicarProyeccion(boc, mapa) {
    for (const p of boc.pantallas) {
      for (const e of p.el) {
        const r = mapa.get(claveRef(p.id, e.id))
        if (!r) continue
        e.x = r.x
        e.y = r.y
        e.w = r.w
        e.h = r.h
      }
    }
  }

  // Reancla al grid actual solo los elementos que el usuario editó respecto de
  // la proyección esperada; los nuevos (sin referencia) se registran tal cual.
  function reanclarEdiciones(pantalla) {
    if (!pantalla || !boceto) return
    const grid = [boceto.grid[0], boceto.grid[1]]
    const esperado = proyectarPantalla(pantalla.el, pantalla.id, grid)
    const vigentes = new Set()
    for (const e of pantalla.el) {
      const k = claveRef(pantalla.id, e.id)
      vigentes.add(k)
      const exp = esperado.get(e.id)
      if (!exp || exp.x !== e.x || exp.y !== e.y || exp.w !== e.w || exp.h !== e.h) {
        refGeom.set(k, { grid: [grid[0], grid[1]], x: e.x, y: e.y, w: e.w, h: e.h })
      }
    }
    for (const k of [...refGeom.keys()]) {
      if (k.startsWith(`${pantalla.id}\u0000`) && !vigentes.has(k)) refGeom.delete(k)
    }
  }

  function mismaGeometria(a, b) {
    if (!a || !b || a.pantallas.length !== b.pantallas.length) return false
    for (let i = 0; i < a.pantallas.length; i += 1) {
      const pa = a.pantallas[i]
      const pb = b.pantallas[i]
      if (!pb || pa.id !== pb.id || pa.el.length !== pb.el.length) return false
      for (let j = 0; j < pa.el.length; j += 1) {
        const ea = pa.el[j]
        const eb = pb.el[j]
        if (!eb || ea.id !== eb.id) return false
        if (ea.x !== eb.x || ea.y !== eb.y || ea.w !== eb.w || ea.h !== eb.h) return false
      }
    }
    return true
  }

  let extApi = null
  function obtenerExtApi() {
    if (extApi) return extApi
    if (root.hermesExt && typeof root.hermesExt.register === 'function') {
      try { extApi = root.hermesExt.register(EXT_ID) } catch { extApi = null }
    }
    return extApi
  }

  function leerValorStorage(key) {
    const api = obtenerExtApi()
    if (api?.storage?.get) {
      const valor = api.storage.get(key)
      if (valor !== undefined && valor !== null) return valor
    }
    try {
      const raw = localStorage.getItem(STORAGE_NS)
      if (raw) {
        const data = JSON.parse(raw)
        if (data && Object.prototype.hasOwnProperty.call(data, key)) return data[key]
      }
    } catch {
      // ignore
    }
    return undefined
  }

  function escribirValorStorage(key, valor) {
    const api = obtenerExtApi()
    if (api?.storage?.set) {
      try {
        if (api.storage.set(key, valor)) return
      } catch {
        // cae al namespace local
      }
    }
    try {
      const raw = localStorage.getItem(STORAGE_NS)
      const data = raw ? JSON.parse(raw) : {}
      data[key] = valor
      localStorage.setItem(STORAGE_NS, JSON.stringify(data))
    } catch {
      // ignore quota errors
    }
  }

  function leerLegacy(key) {
    try { return localStorage.getItem(key) } catch { return null }
  }

  function escribirLegacy(key, valor) {
    try { localStorage.setItem(key, valor) } catch { /* ignore */ }
  }

  function leerStorage() {
    try {
      let raw = leerValorStorage(STORAGE_KEY)
      if (raw === undefined || raw === null || raw === '') raw = leerLegacy(LEGACY_KEY)
      if (!raw) return null
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      const valid = dsl.validarYRepararBoceto(parsed)
      return valid.ok ? valid.boceto : null
    } catch {
      return null
    }
  }

  function estadoActual() {
    return {
      v: 1,
      sesionId,
      nonce: standalone ? (LINK_STANDALONE ? LINK_STANDALONE.nonce : '') : noncePopup,
      activoId: edicion && edicion.actualId ? edicion.actualId() : '',
      boceto,
      base: bocetoBase,
      pantallaIdx,
      rev: boceto ? boceto.rev : null,
      ref: leerRefActual(),
      ts: Date.now(),
      origen: INSTANCE_ID,
    }
  }

  function normalizarEstado(parsed) {
    if (!parsed || !parsed.boceto) return null
    const valid = dsl.validarYRepararBoceto(parsed.boceto)
    if (!valid.ok) return null
    let base = null
    if (parsed.base) {
      const vb = dsl.validarYRepararBoceto(parsed.base)
      if (vb.ok) base = vb.boceto
    }
    return {
      boceto: valid.boceto,
      base,
      pantallaIdx: Number.isInteger(parsed.pantallaIdx) ? parsed.pantallaIdx : 0,
      ref: parsed.ref && typeof parsed.ref === 'object' ? parsed.ref : null,
      ts: Number(parsed.ts) || 0,
      origen: typeof parsed.origen === 'string' ? parsed.origen : '',
      sesionId: typeof parsed.sesionId === 'string' ? parsed.sesionId : '',
      nonce: typeof parsed.nonce === 'string' ? parsed.nonce : '',
      activoId: typeof parsed.activoId === 'string' ? parsed.activoId : '',
    }
  }

  function buscarNoncePopup() {
    if (noncePopup || standalone || !sesionId) return noncePopup
    try {
      let mejor = ''
      let mejorTs = -1
      const ahora = Date.now()
      const obsoletos = []
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i)
        if (!k || !k.startsWith(VINCULO_PREFIJO)) continue
        let v = null
        try { v = JSON.parse(localStorage.getItem(k) || 'null') } catch { v = null }
        const ts = v ? Number(v.ts) : NaN
        // Vínculos vencidos (12 h) o ilegibles se podan para no reutilizar un
        // nonce muerto; los vigentes de otra sesión se respetan.
        if (!v || !Number.isFinite(ts) || ts <= 0 || ahora - ts > VINCULO_TTL_MS) {
          obsoletos.push(k)
          continue
        }
        if (!v || v.sesionId !== sesionId) continue
        if (ts > mejorTs) {
          mejorTs = ts
          mejor = k.slice(VINCULO_PREFIJO.length)
        }
      }
      for (const k of obsoletos) {
        try { localStorage.removeItem(k) } catch { /* sin permiso: se reintenta luego */ }
      }
      if (mejor) noncePopup = mejor
    } catch { /* almacén ilegible: sin handoff */ }
    return noncePopup
  }

  function claveHandoffV2() {
    const sid = sesionId
    const nonce = standalone ? (LINK_STANDALONE ? LINK_STANDALONE.nonce : '') : (noncePopup || buscarNoncePopup())
    return sid && nonce ? `${HANDOFF_V2_PREFIJO}${encodeURIComponent(sid)}:${encodeURIComponent(nonce)}` : ''
  }

  function leerHandoffCrudo() {
    try {
      const clave = claveHandoffV2()
      if (!clave) return null
      const raw = leerLegacy(clave)
      if (!raw) return null
      const est = normalizarEstado(typeof raw === 'string' ? JSON.parse(raw) : raw)
      if (!est) return null
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (parsed.sesionId && parsed.sesionId !== sesionId) return null
      return est
    } catch {
      return null
    }
  }

  function publicarHandoff() {
    try {
      const clave = claveHandoffV2()
      if (clave) escribirLegacy(clave, JSON.stringify(estadoActual()))
    } catch {
      // ignore quota errors
    }
  }

  function guardarStorage(bocetoActual, opciones) {
    if (espejo) return
    const opts = opciones || {}
    const actual = bocetoActual || boceto
    if (sesionConfirmada && edicion && !soloLectura && !sinDiseno) {
      persistirEdicion(actual, opts)
    }
    if (!opts.silencioso) publicarEstado()
  }

  function guardarStorageRemoto(bocetoActual) {
    // Solo el popup dueño persiste lo recibido por el canal; el panel es espejo.
    if (!standalone || !sesionConfirmada) return
    if (espejo) return
    guardarStorage(bocetoActual, { silencioso: true })
  }

  // --- Sesión confirmada y vínculo panel ↔ ventana aparte ------------------
  function detectarSesionIdVentana(win) {
    if (!win) return ''
    if (win === root) {
      try {
        const gs = typeof S !== 'undefined' ? S : root.S
        if (gs && gs.session && gs.session.session_id) return String(gs.session.session_id).trim()
      } catch { /* sigue */ }
      try {
        if (typeof _sessionIdFromLocation === 'function') {
          const locSid = _sessionIdFromLocation()
          if (locSid && String(locSid).trim()) return String(locSid).trim()
        }
      } catch { /* sigue */ }
      try {
        const sp = new URLSearchParams(window.location.search || '')
        const fromQuery = sp.get('session') || sp.get('session_id')
        if (fromQuery && fromQuery.trim()) return fromQuery.trim()
      } catch { /* sigue */ }
      try {
        const match = (window.location.pathname || '').match(/\/session\/([^/?#]+)/)
        if (match && match[1]) return decodeURIComponent(match[1])
      } catch { /* sigue */ }
      try {
        const activeRow = document.querySelector('.session-item.active[data-session-id], [data-active-session-id]')
        if (activeRow) {
          return String(activeRow.getAttribute('data-session-id') || activeRow.getAttribute('data-active-session-id') || '').trim()
        }
      } catch { /* sigue */ }
      return ''
    }
    try {
      const v = win.eval('(function(){try{var g=typeof S!=="undefined"?S:(window.S||null);return g&&g.session&&g.session.session_id?String(g.session.session_id).trim():""}catch(e){return ""}})()')
      if (v && String(v).trim()) return String(v).trim()
    } catch { /* cross-origin o eval bloqueado */ }
    try {
      if (win.S && win.S.session && win.S.session.session_id) return String(win.S.session.session_id).trim()
    } catch { /* ignore */ }
    return ''
  }

  function validarVinculoStandalone() {
    if (!standalone) return ''
    if (!LINK_STANDALONE) return ''
    const { sesionId: sid, nonce } = LINK_STANDALONE
    if (!sid || !nonce) return ''
    let vinculo = null
    try { vinculo = JSON.parse(localStorage.getItem(VINCULO_PREFIJO + nonce) || 'null') } catch { vinculo = null }
    if (!vinculo || vinculo.sesionId !== sid) return ''
    if (Number.isFinite(Number(vinculo.ts)) && Date.now() - Number(vinculo.ts) > 12 * 60 * 60 * 1000) return ''
    if (root.opener && !root.opener.closed) {
      try { void root.opener.location.href } catch { return '' }
    }
    return sid
  }

  function detectarSesionConfirmada() {
    if (standalone) return validarVinculoStandalone()
    const sid = detectarSesionIdVentana(root)
    return sid && catalogoApi ? sid : ''
  }

  function inicializarSesion(sid) {
    if (!catalogoApi || !sid) {
      if (sesionId) {
        refUndoPorId.clear()
        refRedoPorId.clear()
      }
      sesionId = ''
      sesionConfirmada = false
      edicion = null
      sinDiseno = true
      soloLectura = false
      vistaHistorica = null
      return
    }
    const cambio = sesionId !== sid
    if (cambio && sesionId) {
      refUndoPorId.clear()
      refRedoPorId.clear()
    }
    sesionId = sid
    sesionConfirmada = true
    edicion = edicionesPorSesion.get(sid) || catalogoApi.crearEdicion(catalogo, sid)
    edicionesPorSesion.set(sid, edicion)
    intentarMigrarLegado()
  }

  // El legado es global y se migra una sola vez, a la primera sesión confirmada
  // cuando el panel es escritor; las sesiones posteriores no deben heredarlo.
  // En espejo no se toca el almacén: se migra al recuperar la escritura.
  function intentarMigrarLegado() {
    if (legadoMigrado || espejo || !sesionConfirmada || !sesionId || !catalogo) return
    legadoMigrado = true
    try {
      if (!almacenLocal.leer(LEGADO_MIGRADO_KEY)) {
        const legado = catalogoApi.leerLegadoDeAlmacen(almacenLocal, EXT_ID)
        if (legado && legado.ok) {
          const r = catalogo.migrarLegado(sesionId, legado.legado)
          if (r && (r.ok || r.enMemoria)) {
            try {
              almacenLocal.escribir(LEGADO_MIGRADO_KEY, JSON.stringify({ sesionId, ts: Date.now() }))
            } catch { /* cuota: la marca se reintenta en otra carga */ }
          }
        }
      }
    } catch { /* legado ilegible: no bloquea */ }
  }

  function sincronizarSesion(force) {
    const nueva = detectarSesionConfirmada()
    if (!force && nueva === sesionId) return false
    const anterior = sesionId
    if (nueva !== anterior && !espejo) noncePopup = ''
    // Al cambiar de chat no se arrastra el estado local del anterior.
    inicializarSesion(nueva)
    soloLectura = false
    vistaHistorica = null
    if (!sesionConfirmada) {
      sinDiseno = true
      boceto = dsl.crearBocetoVacio('movil')
      bocetoBase = null
      pantallaIdx = 0
      inicializarReferencia(boceto)
      ultimoSnapshot = clonar(boceto)
      ultimoRef = leerRefActual()
      actualizarBarraCatalogo()
      actualizarModoSoloLecturaUI()
      actualizarEstadoVacio()
      refrescarUI()
      return true
    }
    cargarActivoDeCatalogo()
    if (!anterior) {
      // Primera sesión confirmada: los bloques presentes ya son de este chat.
      ampliarBloquesDesdeChat()
    } else {
      // Cambio de chat: espera a que el WebUI repinte #msgInner antes de
      // reindexar bloques para no atribuir mensajes del chat anterior.
      const sidEsperado = sesionId
      window.setTimeout(() => {
        if (sesionId !== sidEsperado) return
        ampliarBloquesDesdeChat()
        sincronizarActivoConCatalogo()
        cargarActivoDeCatalogo()
      }, 450)
    }
    // El espejo se inicializó antes de confirmar la sesión: sincroniza aquí el
    // handoff pendiente para no depender del primer sondeo de 700 ms.
    if (espejo) sincronizarHandoffRemoto()
    return true
  }

  function ampliarBloquesDesdeChat() {
    // Reindexa bloques ya presentes (incluidos los ya decorados) en la sesión.
    if (typeof mejorarBloquesBoceto === 'function') mejorarBloquesBoceto()
  }

  function resolverDestinoComposer() {
    let msg = document.getElementById('msg')
    let destino = root
    if (!msg) {
      try {
        const opener = root.opener
        if (opener && !opener.closed && opener.document) {
          msg = opener.document.getElementById('msg')
          if (msg) destino = opener
        }
      } catch {
        msg = null
      }
    }
    return { msg, destino }
  }

  function insertarEnComposer(texto) {
    if (!sesionConfirmada || !sesionId || soloLectura || sinDiseno) return false
    if (standalone && !LINK_STANDALONE) return false
    const { msg, destino } = resolverDestinoComposer()
    if (!msg) return false
    // Solo se inserta en el chat que corresponde a la sesión del catálogo.
    const sidDestino = detectarSesionIdVentana(destino)
    if (!sidDestino || sidDestino !== sesionId) return false
    const actual = msg.value || ''
    msg.value = actual.trim() ? `${actual.trimEnd()}\n\n${texto}` : texto
    msg.dispatchEvent(new Event('input', { bubbles: true }))
    msg.focus()
    if (destino !== root) {
      try { destino.focus() } catch { /* ignore */ }
    }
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

  // Estado del editor. En 2.3.0 la fuente de verdad es el catálogo de la sesión
  // confirmada; no se lee el estado legado global hasta confirmar un chat.
  let boceto = dsl.crearBocetoVacio('movil')
  let bocetoBase = null // para calcular diff en rev+1
  let pantallaIdx = 0
  let abierto = false
  let flotante = false
  let espejo = false
  // En espejo no se escribe el catálogo: los bloques nuevos se reindexan al
  // recuperar la escritura en salirEspejo().
  let reindexarAlSalirEspejo = false
  let popupRef = null
  let popupPoll = null
  let ultimoTsRemoto = 0
  let ultimaFirmaRemota = ''
  let mostrarGrid = true
  let mostrarMarco = true
  let mostrarMetaInspector = false
  let herramientaActiva = 'seleccionar'
  let seleccionadosActuales = []
  let ultimoSnapshot = clonar(boceto)
  inicializarReferencia(boceto)
  let ultimoRef = leerRefActual()
  // v2.2 — estado de la superficie adaptativa (no se persiste: es de sesión).
  let tierPanel = '' // vacío: el primer aplicarTier() fija data-ancho/hb-compact
  let capasAbiertas = true
  let inspectorAbierto = true
  let inspectorAuto = true
  let compactoForzado = false
  let anchoAntesDeCompacto = null
  let btnCapasMenu = null
  let btnInspectorMenu = null
  let btnFull = null
  let btnCompacto = null
  let mFull = null
  let mCompacto = null
  let btnLayersCollapse = null
  let btnInspectorCollapse = null

  // Sincronización entre panel principal (espejo) y ventana aparte (dueña).
  let canalSync = null
  try {
    if (typeof BroadcastChannel === 'function') canalSync = new BroadcastChannel(CANAL_SYNC)
  } catch {
    canalSync = null
  }

  function nonceDeVentana() {
    if (standalone) return LINK_STANDALONE ? LINK_STANDALONE.nonce : ''
    return noncePopup
  }

  function mensajeEsDeEstaSesion(msg) {
    if (!sesionConfirmada) return false
    if (!msg) return false
    if (msg.sesionId !== sesionId) return false
    const nonce = nonceDeVentana()
    if (!nonce) return false
    return msg.nonce === nonce
  }

  function publicarEstado() {
    if (!canalSync) return
    try {
      canalSync.postMessage({
        tipo: 'estado',
        origen: INSTANCE_ID,
        sesionId,
        nonce: nonceDeVentana(),
        estado: estadoActual(),
      })
    } catch {
      // ignore
    }
  }

  function publicarCierre() {
    if (!canalSync) return
    try {
      canalSync.postMessage({ tipo: 'cierre', origen: INSTANCE_ID, sesionId, nonce: nonceDeVentana() })
    } catch { /* ignore */ }
  }

  function publicarPresencia() {
    if (!canalSync) return
    try {
      canalSync.postMessage({ tipo: 'listo', origen: INSTANCE_ID, sesionId, nonce: nonceDeVentana() })
    } catch { /* ignore */ }
  }

  function aplicarEstadoRemoto(estado) {
    if (!estado || !estado.boceto) return
    if (estado.sesionId && estado.sesionId !== sesionId) return
    const ts = Number(estado.ts) || 0
    const firma = `${estado.origen || ''}:${ts}`
    if (ts && ts < ultimoTsRemoto) return
    if (firma !== ':' && firma === ultimaFirmaRemota) return
    const valid = dsl.validarYRepararBoceto(estado.boceto)
    if (!valid.ok) return
    if (!standalone && espejo && catalogo && typeof catalogo.descartarMemoria === 'function') {
      // El popup es dueño de la escritura: el espejo relee el catálogo fresco.
      catalogo.descartarMemoria(sesionId)
    }
    if (standalone && estado.activoId && edicion && estado.activoId !== edicion.actualId()) {
      ultimoTsRemoto = ts || Date.now()
      ultimaFirmaRemota = firma
      abrirDiseno(estado.activoId)
      return
    }
    let base = null
    if (estado.base) {
      const vb = dsl.validarYRepararBoceto(estado.base)
      if (vb.ok) base = vb.boceto
    }
    const geometriaPrevia = boceto
    const idPrevio = refBocetoId
    const revPrevia = refRev
    boceto = valid.boceto
    bocetoBase = base
    pantallaIdx = Math.max(0, Math.min(Number.isInteger(estado.pantallaIdx) ? estado.pantallaIdx : 0, boceto.pantallas.length - 1))
    ultimoTsRemoto = ts || Date.now()
    ultimaFirmaRemota = firma
    // Preferir la referencia viajada con el estado (mismo documento y
    // revisión); así la otra ventana no pierde los anclajes ni pisa ediciones.
    const refAplicada = cargarRefSiCompatible(estado.ref, boceto)
    if (
      !refAplicada &&
      (boceto.id !== idPrevio ||
        Number(boceto.rev) !== Number(revPrevia) ||
        !mismaGeometria(geometriaPrevia, boceto))
    ) {
      inicializarReferencia(boceto)
    }
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
    // El popup es el escritor dueño: persiste lo recibido del panel antes de reflejarlo.
    if (standalone) guardarStorageRemoto(boceto)
    refrescarUI()
    actualizarBarraCatalogo()
  }

  function programarSyncStorage() {
    if (syncStorageTimer) clearTimeout(syncStorageTimer)
    syncStorageTimer = setTimeout(() => {
      syncStorageTimer = null
      if (!sesionConfirmada) return
      if (!standalone && !espejo) return
      const estado = leerHandoffCrudo()
      if (estado) aplicarEstadoRemoto(Object.assign({ sesionId }, estado))
    }, 30)
  }
  let syncStorageTimer = null

  function sincronizarHandoffRemoto() {
    if (standalone || !sesionConfirmada || !espejo) return false
    if (!claveHandoffV2()) return false
    const estado = leerHandoffCrudo()
    if (!estado || estado.origen === INSTANCE_ID) return false
    aplicarEstadoRemoto(Object.assign({ sesionId }, estado))
    return true
  }

  if (canalSync) {
    canalSync.addEventListener('message', (ev) => {
      const msg = ev.data
      if (!msg || msg.origen === INSTANCE_ID) return
      if (msg.tipo === 'estado') {
        if (!mensajeEsDeEstaSesion(msg)) return
        aplicarEstadoRemoto(msg.estado)
      } else if (msg.tipo === 'presencia' && standalone) {
        if (!mensajeEsDeEstaSesion(msg)) return
        responderPresencia()
      } else if (msg.tipo === 'cierre' && !standalone) {
        if (!mensajeEsDeEstaSesion(msg)) return
        salirEspejo()
      } else if (msg.tipo === 'listo' && !standalone) {
        if (!mensajeEsDeEstaSesion(msg)) return
        if (popupRef && !popupRef.closed) entrarEspejo(popupRef)
        else entrarEspejo(null)
      }
    })
  }
  window.addEventListener('storage', (ev) => {
    const handoff = claveHandoffV2()
    if (handoff && ev.key === handoff) {
      programarSyncStorage()
    } else if (ev.key && ev.key.startsWith(VINCULO_PREFIJO)) {
      // El vínculo del popup puede llegar después de abrir la pestaña.
      if (standalone && LINK_STANDALONE && ev.key === VINCULO_PREFIJO + LINK_STANDALONE.nonce) {
        sincronizarSesion(true)
      }
    } else if (ev.key === POPUP_PROBE_KEY && standalone) {
      responderPresencia()
    } else if (ev.key === POPUP_ALIVE_KEY && !standalone) {
      if (!ev.newValue) {
        if (espejo) salirEspejo()
      } else {
        const ts = Number(ev.newValue)
        if (ts > 0 && Date.now() - ts < PRESENCIA_TTL_MS) {
          esperaPresenciaDesde = 0
          if (!espejo) entrarEspejo(null)
        }
      }
    }
  })

  // Geometría persistente del panel: ancho acoplado y ventana flotante.
  const ANCHO_MIN = 360
  const ANCHO_MAX = 760
  const ANCHO_BASE = 580
  const MARGEN_FLOTANTE = 8
  const MIN_ALTO_FLOTANTE = 180
  const GEOM_KEY = 'hb_window_geom'

  function numeroFinito(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }

  function limitar(valor, min, max) {
    return Math.min(max, Math.max(min, valor))
  }

  function esVistaMovil() {
    if (window.matchMedia) return window.matchMedia('(max-width: 768px)').matches
    return (window.innerWidth || 9999) <= 768
  }

  const geom = { dockWidth: ANCHO_BASE, floatWidth: null, floatLeft: null, floatTop: null }
  try {
    const raw = JSON.parse(localStorage.getItem(GEOM_KEY) || 'null')
    if (raw && typeof raw === 'object') {
      const dw = numeroFinito(raw.dockWidth)
      const fw = numeroFinito(raw.floatWidth)
      const fl = numeroFinito(raw.floatLeft)
      const ft = numeroFinito(raw.floatTop)
      if (dw !== null) geom.dockWidth = dw
      if (fw !== null) geom.floatWidth = fw
      if (fl !== null) geom.floatLeft = fl
      if (ft !== null) geom.floatTop = ft
    }
    if (geom.floatLeft === null || geom.floatTop === null) {
      const pos = JSON.parse(localStorage.getItem('hb_window_pos') || 'null')
      if (pos && typeof pos === 'object') {
        const pl = numeroFinito(pos.left)
        const pt = numeroFinito(pos.top)
        if (geom.floatLeft === null && pl !== null) geom.floatLeft = pl
        if (geom.floatTop === null && pt !== null) geom.floatTop = pt
      }
    }
  } catch {
    // sin geometría previa
  }

  function guardarGeometria() {
    try { localStorage.setItem(GEOM_KEY, JSON.stringify(geom)) } catch { /* ignore */ }
  }

  function limitesAncho(modo) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024
    const margen = modo === 'flotante' ? MARGEN_FLOTANTE * 2 : 28
    const max = Math.max(280, Math.min(ANCHO_MAX, vw - margen))
    return { min: Math.min(ANCHO_MIN, max), max }
  }

  // --- v2.2 · Nivel de interfaz por ancho REAL del panel -----------------
  // ResizeObserver sobre #hb-panel: arrastrar el tirador cambia el nivel en
  // vivo. No se recarga ni se re-renderiza el boceto, así que la selección,
  // el texto en edición y el historial de undo sobreviven al redimensionado.
  const TIER_COMPACTO = 480
  const TIER_MEDIO = 620

  function anchoPanelReal() {
    const rect = panel.getBoundingClientRect()
    return Math.round(rect.width || panel.offsetWidth || 0)
  }

  function tierParaAncho(ancho) {
    if (ancho <= TIER_COMPACTO) return 'compacto'
    if (ancho <= TIER_MEDIO) return 'medio'
    return 'amplio'
  }

  function sincronizarPaneles() {
    panel.dataset.capas = capasAbiertas ? 'abierta' : 'cerrada'
    panel.dataset.inspector = inspectorAbierto ? 'abierta' : 'cerrada'
    for (const b of [btnCapasMenu, btnLayersCollapse]) {
      if (!b) continue
      b.setAttribute('aria-expanded', String(capasAbiertas))
      b.classList.toggle('hb-active', capasAbiertas)
    }
    for (const b of [btnInspectorMenu, btnInspectorCollapse]) {
      if (!b) continue
      b.setAttribute('aria-expanded', String(inspectorAbierto))
      b.classList.toggle('hb-active', inspectorAbierto)
    }
  }

  function aplicarTier() {
    if (!panel) return 'amplio'
    const ancho = anchoPanelReal()
    if (!ancho) return tierPanel
    // Compacto es SIEMPRE un hecho medible: si el panel ya no cabe en 480 px,
    // el modo forzado deja de aplicar (no se marca compacto sobre 580/760).
    if (compactoForzado && ancho > TIER_COMPACTO) compactoForzado = false
    const tier = tierParaAncho(ancho)
    panel.dataset.anchoPx = String(ancho)
    if (tier !== tierPanel) {
      tierPanel = tier
      panel.dataset.ancho = tier
      panel.classList.toggle('hb-compact', tier === 'compacto')
      // Al entrar en compacto, las columnas laterales pasan a hojas: no deben
      // quedar abiertas tapando el lienzo sin que el usuario lo pida.
      if (tier === 'compacto') {
        capasAbiertas = false
        inspectorAbierto = false
      } else if (tier === 'amplio') {
        capasAbiertas = true
        inspectorAbierto = true
      }
      sincronizarPaneles()
      if (typeof renderCapas === 'function') renderCapas()
    }
    return tier
  }

  function aplicarAnchoDock(persistir) {
    const { min, max } = limitesAncho('dock')
    const width = limitar(numeroFinito(geom.dockWidth) ?? ANCHO_BASE, min, max)
    panel.style.width = `${Math.round(width)}px`
    if (persistir) {
      geom.dockWidth = width
      guardarGeometria()
    }
    actualizarSeparadoresAria(width)
    return width
  }

  function aplicarGeometriaFlotante(persistir) {
    const { min, max } = limitesAncho('flotante')
    const vw = window.innerWidth || 1024
    const vh = window.innerHeight || 768
    const rect = panel.getBoundingClientRect()
    const base = numeroFinito(geom.floatWidth) ?? numeroFinito(geom.dockWidth) ?? rect.width ?? ANCHO_BASE
    const width = limitar(base, min, max)
    const left = limitar(
      numeroFinito(geom.floatLeft) ?? rect.left,
      MARGEN_FLOTANTE,
      Math.max(MARGEN_FLOTANTE, vw - width - MARGEN_FLOTANTE),
    )
    const maxTop = Math.max(MARGEN_FLOTANTE, vh - 96 - MIN_ALTO_FLOTANTE)
    const top = limitar(
      numeroFinito(geom.floatTop) ?? rect.top,
      MARGEN_FLOTANTE,
      maxTop,
    )
    panel.style.width = `${Math.round(width)}px`
    panel.style.left = `${Math.round(left)}px`
    panel.style.top = `${Math.round(top)}px`
    panel.style.right = 'auto'
    if (persistir) {
      geom.floatWidth = width
      geom.floatLeft = left
      geom.floatTop = top
      guardarGeometria()
    }
    actualizarSeparadoresAria(width)
  }

  function aplicarGeometriaDock() {
    panel.style.left = ''
    panel.style.top = ''
    panel.style.right = ''
    panel.style.bottom = ''
    aplicarAnchoDock(false)
  }

  // En móvil el panel es fullscreen por CSS; cualquier left/top inline de una
  // ventana flotante previa lo desplazaría fuera de pantalla (y ocultaría la X).
  function limpiarGeometriaInline() {
    panel.style.left = ''
    panel.style.top = ''
    panel.style.right = ''
    panel.style.bottom = ''
  }

  // --- Catálogo vivo: apertura, altas, copias, vista y persistencia -------
  function hashSeguro(b) {
    try { return catalogoApi.hashBoceto(b) } catch { return JSON.stringify(b) }
  }

  function resultadoAplicado(r) {
    return Boolean(r && (r.ok || (r.enMemoria && (r.id || r.decision || r.eliminado || r.accion))))
  }

  function cerrarConAvisoPersistencia(r) {
    if (r && r.enMemoria) actualizarAvisoPersistencia()
    return r
  }

  function persistirEdicion(actual, opts) {
    const o = opts || {}
    if (espejo) return { ok: false, codigo: 'espejo' }
    if (!sesionConfirmada || !edicion || soloLectura || sinDiseno) return { ok: true }
    const id = edicion.actualId()
    if (!id) return { ok: false, codigo: 'sin-diseno-activo' }
    if (!actual || actual.id !== id) return { ok: false, codigo: 'id-no-coincide' }
    let resumen = null
    try { resumen = edicion.resumen(id) } catch { resumen = null }
    const docCambio = !resumen || !resumen.ok || hashSeguro(resumen.boceto) !== hashSeguro(actual)
    const claveHist = claveHistorialRef(id)
    if (docCambio) {
      const refPrevia = refPendiente ? clonar(refPendiente) : clonar(ultimoRef)
      const pila = refUndoPorId.get(claveHist) || []
      pila.push(refPrevia)
      if (pila.length > 40) pila.shift()
      refUndoPorId.set(claveHist, pila)
      refRedoPorId.set(claveHist, [])
    }
    const baseObj = bocetoBase ? { rev: bocetoBase.rev, boceto: clonar(bocetoBase) } : null
    const r = edicion.aplicar(clonar(actual), {
      pantallaIdx,
      ref: leerRefActual(),
      base: baseObj,
    })
    refPendiente = null
    if (r && r.ok) {
      ultimoSnapshot = clonar(actual)
      ultimoRef = leerRefActual()
      if (standalone) publicarHandoff()
    } else if (r && r.error) {
      mostrarAvisoPopup(r.error)
    }
    if (r && r.enMemoria) actualizarAvisoPersistencia()
    if (o.barra !== false) actualizarBarraCatalogo()
    return r
  }

  function aplicarVistaEdicion(v) {
    soloLectura = false
    vistaHistorica = null
    sinDiseno = false
    boceto = clonar(v.boceto)
    pantallaIdx = Math.max(0, Math.min(Number.isInteger(v.pantallaIdx) ? v.pantallaIdx : 0, Math.max(0, boceto.pantallas.length - 1)))
    bocetoBase = v.base && v.base.boceto ? clonar(v.base.boceto) : null
    if (!cargarRefSiCompatible(v.ref, boceto)) inicializarReferencia(boceto)
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
    refPendiente = null
  }

  function cargarActivoDeCatalogo() {
    if (!sesionConfirmada || !edicion) return
    let lista = catalogo.listar(sesionId)
    if (!lista.ok) return
    if (lista.total === 0) {
      sinDiseno = true
      soloLectura = false
      vistaHistorica = null
      boceto = dsl.crearBocetoVacio('movil')
      bocetoBase = null
      pantallaIdx = 0
      inicializarReferencia(boceto)
      ultimoSnapshot = clonar(boceto)
      ultimoRef = leerRefActual()
      actualizarBarraCatalogo()
      actualizarModoSoloLecturaUI()
      actualizarEstadoVacio()
      refrescarUI()
      return
    }
    let id = lista.activoId || lista.principalId
    if (!lista.activoId && lista.principalId) {
      // El espejo solo lee: marcar activo es escritura del popup dueño.
      if (!espejo) catalogo.marcarActivo(sesionId, lista.principalId)
      id = lista.principalId
    }
    if (!id) return
    if (!abrirDiseno(id, { silencioso: true })) {
      lista = catalogo.listar(sesionId)
      if (lista.ok && lista.principalId) abrirDiseno(lista.principalId, { silencioso: true })
    }
    refrescarUI()
  }

  function abrirDiseno(id, opts) {
    const o = opts || {}
    if (!sesionConfirmada || !edicion) return false
    const r = edicion.abrir(id)
    if (!r.ok) {
      mostrarAvisoPopup(r.error || 'No se pudo abrir la alternativa.')
      return false
    }
    if (!espejo) {
      try { catalogo.marcarActivo(sesionId, id) } catch { /* no esencial */ }
    }
    aplicarVistaEdicion(r)
    actualizarBarraCatalogo()
    actualizarModoSoloLecturaUI()
    actualizarEstadoVacio()
    if (!o.silencioso) refrescarUI()
    return true
  }

  function crearDisenoEnBlanco() {
    if (espejo) return null
    if (!sesionConfirmada) {
      mostrarAvisoPopup('Abre o selecciona un chat para crear alternativas.')
      return null
    }
    const vp = boceto && dsl.PRESETS[boceto.viewport] ? boceto.viewport : 'movil'
    const r = catalogo.crearEnBlanco(sesionId, { viewport: vp })
    if (!resultadoAplicado(r)) {
      mostrarAvisoPopup(r.error || 'No se pudo crear la alternativa.')
      return r
    }
    cerrarConAvisoPersistencia(r)
    abrirDiseno(r.id)
    return r
  }

  function clonarDesdePrincipal() {
    if (!sesionConfirmada || espejo) return null
    const r = catalogo.clonarDesdePrincipal(sesionId, {})
    if (!resultadoAplicado(r)) {
      mostrarAvisoPopup(r.codigo === 'sin-principal' ? 'Todavía no hay una principal para clonar.' : (r.error || 'No se pudo clonar la principal.'))
      return r
    }
    cerrarConAvisoPersistencia(r)
    abrirDiseno(r.id)
    return r
  }

  function duplicarDiseno(id, opciones) {
    if (!sesionConfirmada || espejo) return null
    const o = opciones || {}
    const r = catalogo.duplicar(sesionId, id, o.rev !== undefined ? { rev: o.rev, activar: o.activar !== false } : { activar: o.activar !== false })
    if (!resultadoAplicado(r)) {
      mostrarAvisoPopup(r.error || 'No se pudo duplicar la alternativa.')
      return r
    }
    cerrarConAvisoPersistencia(r)
    if (o.activar !== false) abrirDiseno(r.id)
    else { actualizarBarraCatalogo(); renderCapaTodosSiAbierta() }
    return r
  }

  function renombrarDiseno(id, tituloCrudo) {
    if (espejo) return { ok: false, codigo: 'espejo', error: 'El panel espejo no edita el catálogo.' }
    if (!sesionConfirmada) return { ok: false, codigo: 'sin-sesion', error: 'Sin sesión confirmada.' }
    const titulo = String(tituloCrudo || '').trim().slice(0, catalogoApi.MAX_TITULO || 80)
    if (!titulo) return { ok: false, codigo: 'titulo-vacio', error: 'El título no puede estar vacío.' }
    const activo = edicion ? edicion.actualId() : ''
    if (id === activo && !soloLectura && !sinDiseno) {
      snapshotUndo()
      boceto.titulo = titulo
      const r = persistirEdicion(boceto)
      refrescarUI()
      actualizarBarraCatalogo()
      if (r && (r.ok || r.enMemoria)) return { ok: true, id, titulo, estado: r.estado, enMemoria: r.enMemoria }
      return r && r.codigo ? r : { ok: false, codigo: 'error', error: (r && r.error) || 'No se pudo renombrar.' }
    }
    const r = catalogo.renombrar(sesionId, id, titulo)
    if (resultadoAplicado(r)) {
      cerrarConAvisoPersistencia(r)
      // Si el diseño activo quedó renombrado desde el modal, sincroniza su estado en edición.
      if (id === activo && edicion) {
        try {
          const res = edicion.resumen(id)
          if (res.ok) {
            const nb = clonar(res.boceto)
            nb.titulo = titulo
            edicion.aplicar(nb, { pantallaIdx, ref: leerRefActual() })
            if (!soloLectura) { boceto.titulo = titulo; refrescarUI() }
          }
        } catch { /* no bloquea */ }
      }
      actualizarBarraCatalogo()
      renderCapaTodosSiAbierta()
      return { ok: true, id, titulo, enMemoria: r.enMemoria }
    }
    return r
  }

  function alternarFavoritaDiseno(id) {
    if (!sesionConfirmada || espejo) return null
    const r = catalogo.alternarFavorita(sesionId, id)
    if (resultadoAplicado(r)) {
      cerrarConAvisoPersistencia(r)
      actualizarBarraCatalogo()
      renderCapaTodosSiAbierta()
    } else {
      mostrarAvisoPopup(r.error || 'No se pudo marcar como favorita.')
    }
    return r
  }

  function fijarPrincipalDiseno(id) {
    if (!sesionConfirmada || espejo) return null
    const r = catalogo.fijarPrincipal(sesionId, id)
    if (resultadoAplicado(r)) {
      cerrarConAvisoPersistencia(r)
      actualizarBarraCatalogo()
      renderCapaTodosSiAbierta()
    } else {
      mostrarAvisoPopup(r.error || 'No se pudo fijar la principal.')
    }
    return r
  }

  function eliminarDisenoConfirmado(id, tituloConfirmado) {
    if (espejo) return { ok: false, codigo: 'espejo', error: 'El panel espejo no edita el catálogo.' }
    if (!sesionConfirmada) return { ok: false, codigo: 'sin-sesion', error: 'Sin sesión confirmada.' }
    const eraActivo = Boolean(edicion && edicion.actualId() === id)
    const r = catalogo.eliminar(sesionId, id, { confirmado: true, tituloConfirmado })
    if (!resultadoAplicado(r)) return r
    cerrarConAvisoPersistencia(r)
    if (edicion) edicion.descartar(id)
    refUndoPorId.delete(claveHistorialRef(id))
    refRedoPorId.delete(claveHistorialRef(id))
    if (eraActivo) {
      if (r.activoId) abrirDiseno(r.activoId)
      else cargarActivoDeCatalogo()
    } else {
      actualizarBarraCatalogo()
      actualizarEstadoVacio()
      renderCapaTodosSiAbierta()
    }
    return r
  }

  function verVersionHistorica(id, rev) {
    if (!sesionConfirmada || !edicion) return false
    const r = edicion.abrir(id, { rev })
    if (!r.ok) {
      mostrarAvisoPopup(r.error || 'No se pudo abrir la versión.')
      return false
    }
    cerrarTodasLasCapas()
    soloLectura = true
    vistaHistorica = { id, rev: r.rev, titulo: r.boceto.titulo || '', boceto: clonar(r.boceto) }
    sinDiseno = false
    boceto = clonar(r.boceto)
    pantallaIdx = 0
    bocetoBase = null
    if (!cargarRefSiCompatible(r.ref, boceto)) inicializarReferencia(boceto)
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
    actualizarBarraCatalogo()
    actualizarModoSoloLecturaUI()
    actualizarEstadoVacio()
    refrescarUI()
    return true
  }

  function volverDeHistorica() {
    if (!sesionConfirmada) return
    const id = edicion && edicion.actualId ? edicion.actualId() : ''
    if (id) abrirDiseno(id)
    else cargarActivoDeCatalogo()
  }

  function resolverConflictoDiseno(id, decision) {
    if (espejo) return { ok: false, codigo: 'espejo' }
    if (!sesionConfirmada) return { ok: false, codigo: 'sin-sesion' }
    const r = catalogo.resolverConflicto(sesionId, id, { decision })
    if (!resultadoAplicado(r)) {
      mostrarAvisoPopup(r.error || 'No se pudo resolver el conflicto.')
      return r
    }
    cerrarConAvisoPersistencia(r)
    if (edicion) edicion.descartar(id)
    refUndoPorId.delete(claveHistorialRef(id))
    refRedoPorId.delete(claveHistorialRef(id))
    const activo = edicion && edicion.actualId ? edicion.actualId() : ''
    if (id === activo || !activo) {
      cargarActivoDeCatalogo()
    }
    actualizarBarraCatalogo()
    renderCapaTodosSiAbierta()
    if (decision === 'duplicar' && r.copiaId) mostrarAvisoPopup('Revisión entrante duplicada como alternativa nueva.')
    return r
  }

  function sincronizarActivoConCatalogo() {
    if (!sesionConfirmada || !edicion || soloLectura || sinDiseno) return false
    const id = edicion.actualId()
    if (!id) return false
    const r = edicion.abrir(id)
    if (!r.ok) return false
    if (hashSeguro(r.boceto) === hashSeguro(boceto)) return false
    aplicarVistaEdicion(r)
    refrescarUI()
    return true
  }

  function actualizarAvisoPersistencia() {
    if (!persistBar) return
    if (!sesionConfirmada) { persistBar.hidden = true; return }
    const est = catalogo.estadoPersistencia(sesionId)
    const sinGuardar = est && est.ok && est.sinGuardar
    persistBar.hidden = !sinGuardar
    if (sinGuardar) {
      persistTexto.textContent = `Sin guardar (${est.codigo || 'almacen'}): el cambio sigue en memoria.`
    }
  }

  function reintentarPersistencia() {
    if (espejo || !sesionConfirmada) return
    const r = catalogo.reintentarGuardado(sesionId)
    if (r && r.ok) {
      actualizarAvisoPersistencia()
      actualizarBarraCatalogo()
    } else {
      mostrarAvisoPopup(r && r.error ? r.error : 'No se pudo guardar; reintenta cuando haya espacio.')
      actualizarAvisoPersistencia()
    }
  }

  // El historial guarda el par (boceto, referencia) por diseño; edición aporta
  // el undo/redo del documento y aquí se conserva la ref geométrica asociada.
  function snapshotUndo() {
    // No apila por sí solo: ed.aplicar() apila cuando el documento cambia.
    // Solo captura la ref previa para las mutaciones que podan/alteran refGeom.
    refPendiente = clonar(leerRefActual())
  }

  function registrarCambioLienzo() {
    persistirEdicion(boceto, { barra: false })
    actualizarBarraCatalogo()
  }

  function puedeDeshacer() {
    if (!edicion || soloLectura || sinDiseno) return false
    const id = edicion.actualId()
    if (!id) return false
    const r = edicion.resumen(id)
    return Boolean(r.ok && r.undo > 0)
  }

  function puedeRehacer() {
    if (!edicion || soloLectura || sinDiseno) return false
    const id = edicion.actualId()
    if (!id) return false
    const r = edicion.resumen(id)
    return Boolean(r.ok && r.redo > 0)
  }

  function deshacer() {
    if (espejo || !sesionConfirmada || !edicion || soloLectura || sinDiseno) return
    const id = edicion.actualId()
    if (!id) return
    const r = edicion.deshacer()
    if (!r.ok && !r.enMemoria) return
    if (r.accion !== 'deshecho') { sincronizarAcciones(); return }
    const claveHist = claveHistorialRef(id)
    const pilaRedo = refRedoPorId.get(claveHist) || []
    pilaRedo.push(clonar(leerRefActual()))
    refRedoPorId.set(claveHist, pilaRedo)
    const pilaUndo = refUndoPorId.get(claveHist) || []
    const refPrev = pilaUndo.pop()
    refUndoPorId.set(claveHist, pilaUndo)
    if (!cargarRefSiCompatible(refPrev, r.boceto)) inicializarReferencia(r.boceto)
    edicion.actualizarRef(leerRefActual())
    boceto = clonar(r.boceto)
    pantallaIdx = Math.min(pantallaIdx, Math.max(0, boceto.pantallas.length - 1))
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
    refPendiente = null
    if (standalone) publicarHandoff()
    if (r.enMemoria) actualizarAvisoPersistencia()
    refrescarUI()
    actualizarBarraCatalogo()
  }

  function rehacer() {
    if (espejo || !sesionConfirmada || !edicion || soloLectura || sinDiseno) return
    const id = edicion.actualId()
    if (!id) return
    const r = edicion.rehacer()
    if (!r.ok && !r.enMemoria) return
    if (r.accion !== 'rehecho') { sincronizarAcciones(); return }
    const claveHist = claveHistorialRef(id)
    const pilaUndo = refUndoPorId.get(claveHist) || []
    pilaUndo.push(clonar(leerRefActual()))
    refUndoPorId.set(claveHist, pilaUndo)
    const pilaRedo = refRedoPorId.get(claveHist) || []
    const refNext = pilaRedo.pop()
    refRedoPorId.set(claveHist, pilaRedo)
    if (!cargarRefSiCompatible(refNext, r.boceto)) inicializarReferencia(r.boceto)
    edicion.actualizarRef(leerRefActual())
    boceto = clonar(r.boceto)
    pantallaIdx = Math.min(pantallaIdx, Math.max(0, boceto.pantallas.length - 1))
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
    refPendiente = null
    if (standalone) publicarHandoff()
    if (r.enMemoria) actualizarAvisoPersistencia()
    refrescarUI()
    actualizarBarraCatalogo()
  }

  // Construcción del panel
  const panel = el('aside', 'hb-panel')
  panel.id = 'hb-panel'
  panel.setAttribute('aria-label', 'Editor de bocetos')
  panel.hidden = true

  // Tiradores W/E: cada borde expande el panel sin cambiar de modo.
  const resizerLeft = el('div', 'hb-resizer hb-resizer-left')
  resizerLeft.title = 'Arrastra para ajustar el ancho desde la izquierda'
  resizerLeft.setAttribute('role', 'separator')
  resizerLeft.setAttribute('aria-orientation', 'vertical')
  resizerLeft.setAttribute('aria-label', 'Redimensionar desde el borde izquierdo')
  resizerLeft.tabIndex = 0

  const resizerRight = el('div', 'hb-resizer hb-resizer-right')
  resizerRight.title = 'Arrastra para ajustar el ancho desde la derecha'
  resizerRight.setAttribute('role', 'separator')
  resizerRight.setAttribute('aria-orientation', 'vertical')
  resizerRight.setAttribute('aria-label', 'Redimensionar desde el borde derecho')
  resizerRight.tabIndex = 0

  function actualizarSeparadoresAria(ancho) {
    const modo = flotante ? 'flotante' : 'dock'
    const { min, max } = limitesAncho(modo)
    const previo = modo === 'flotante' ? geom.floatWidth : geom.dockWidth
    const valor = Math.round(limitar(numeroFinito(ancho) ?? numeroFinito(previo) ?? ANCHO_BASE, min, max))
    for (const handle of [resizerLeft, resizerRight]) {
      handle.setAttribute('aria-valuemin', String(Math.round(min)))
      handle.setAttribute('aria-valuemax', String(Math.round(max)))
      handle.setAttribute('aria-valuenow', String(valor))
      handle.setAttribute('aria-valuetext', `${valor} píxeles`)
    }
  }
  actualizarSeparadoresAria(geom.dockWidth)

  panel.append(resizerLeft, resizerRight)

  let resizeStart = null

  function estadoResize() {
    const r = panel.getBoundingClientRect()
    return { width: r.width, left: r.left, right: r.right, top: r.top, flotante }
  }

  function redimensionarDesde(estado, lado, dx) {
    if (!estado) return
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024
    if (estado.flotante) {
      const { min, max } = limitesAncho('flotante')
      if (lado === 'izq') {
        const right = Math.min(estado.right, vw - MARGEN_FLOTANTE)
        const minLeft = Math.max(MARGEN_FLOTANTE, right - max)
        const maxLeft = Math.max(minLeft, right - min)
        const left = limitar(estado.left + dx, minLeft, maxLeft)
        const width = right - left
        geom.floatLeft = left
        geom.floatWidth = width
        panel.style.left = `${Math.round(left)}px`
        panel.style.right = 'auto'
        panel.style.width = `${Math.round(width)}px`
      } else {
        const left = limitar(
          estado.left,
          MARGEN_FLOTANTE,
          Math.max(MARGEN_FLOTANTE, vw - MARGEN_FLOTANTE - min),
        )
        const maxW = Math.max(min, Math.min(max, vw - left - MARGEN_FLOTANTE))
        const width = limitar(estado.width + dx, min, maxW)
        geom.floatLeft = left
        geom.floatWidth = width
        panel.style.left = `${Math.round(left)}px`
        panel.style.right = 'auto'
        panel.style.width = `${Math.round(width)}px`
      }
    } else {
      // Acoplado: el borde derecho queda anclado; ambos tiradores cambian el ancho.
      const { min, max } = limitesAncho('dock')
      const width = limitar(lado === 'izq' ? estado.width - dx : estado.width + dx, min, max)
      geom.dockWidth = width
      panel.style.width = `${Math.round(width)}px`
    }
    actualizarSeparadoresAria()
  }

  function iniciarResize(ev, lado) {
    if (ev.button !== 0 || esVistaMovil() || standalone) return
    resizeStart = Object.assign(estadoResize(), {
      pointerId: ev.pointerId,
      x: ev.clientX,
      lado,
    })
    try { ev.currentTarget.setPointerCapture(ev.pointerId) } catch { /* ignore */ }
    document.body.classList.add('hb-resizing')
    ev.preventDefault()
    ev.stopPropagation()
    traerAlFrente()
  }

  function moverResize(ev) {
    if (!resizeStart || ev.pointerId !== resizeStart.pointerId) return
    redimensionarDesde(resizeStart, resizeStart.lado, ev.clientX - resizeStart.x)
    ev.preventDefault()
  }

  function terminarResize(ev) {
    if (!resizeStart) return
    if (ev && typeof ev.pointerId === 'number' && ev.pointerId !== resizeStart.pointerId) return
    resizeStart = null
    document.body.classList.remove('hb-resizing')
    guardarGeometria()
    actualizarSeparadoresAria()
  }

  function onResizerKeydown(ev, lado) {
    if (esVistaMovil()) return
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return
    ev.preventDefault()
    ev.stopPropagation()
    const paso = ev.shiftKey ? 48 : 16
    const dx = ev.key === 'ArrowLeft' ? -paso : paso
    redimensionarDesde(estadoResize(), lado, dx)
    guardarGeometria()
  }

  for (const [handle, lado] of [[resizerLeft, 'izq'], [resizerRight, 'der']]) {
    handle.addEventListener('pointerdown', (ev) => iniciarResize(ev, lado))
    handle.addEventListener('pointermove', moverResize)
    handle.addEventListener('pointerup', terminarResize)
    handle.addEventListener('pointercancel', terminarResize)
    handle.addEventListener('lostpointercapture', terminarResize)
    handle.addEventListener('keydown', (ev) => onResizerKeydown(ev, lado))
    handle.addEventListener('click', (ev) => ev.stopPropagation())
  }

  // Barra superior
  const topbar = el('header', 'hb-topbar')
  const tituloInput = el('input', 'hb-title-input')
  tituloInput.type = 'text'
  tituloInput.maxLength = 80
  tituloInput.setAttribute('aria-label', 'Título del boceto')
  tituloInput.addEventListener('change', () => {
    if (soloLectura || sinDiseno || !sesionConfirmada || espejo) {
      tituloInput.value = boceto.titulo || ''
      return
    }
    const t = tituloInput.value.trim().slice(0, 80)
    if (!t) {
      tituloInput.value = boceto.titulo || ''
      mostrarAvisoPopup('El título no puede estar vacío.')
      return
    }
    if (t === boceto.titulo) return
    snapshotUndo()
    boceto.titulo = t
    guardarStorage(boceto)
    refrescarUI()
  })

  const vpSelect = el('select', 'hb-select')
  vpSelect.setAttribute('aria-label', 'Tamaño de pantalla')
  for (const [val, txt] of [['movil', 'Móvil'], ['tablet', 'Tablet'], ['escritorio', 'PC']]) {
    const opt = el('option', null, txt)
    opt.value = val
    vpSelect.appendChild(opt)
  }
  vpSelect.addEventListener('change', () => {
    if (espejo) {
      vpSelect.value = boceto.viewport || 'movil'
      return
    }
    const destino = vpSelect.value
    const gridDestino = dsl.PRESETS[destino]
    if (!gridDestino) {
      vpSelect.value = boceto.viewport || 'movil'
      return
    }
    if (
      destino === boceto.viewport &&
      boceto.grid[0] === gridDestino[0] &&
      boceto.grid[1] === gridDestino[1]
    ) {
      return
    }
    // Validar sobre una copia antes de snapshot/persistir.
    const copia = clonar(boceto)
    copia.viewport = destino
    copia.grid = [gridDestino[0], gridDestino[1]]
    const mapa = proyectarBoceto(copia, copia.grid)
    aplicarProyeccion(copia, mapa)
    const v = dsl.validarYRepararBoceto(copia)
    if (!v.ok || !mismaGeometria(copia, v.boceto)) {
      vpSelect.value = boceto.viewport || 'movil'
      mostrarAvisoPopup('No se pudo cambiar el formato: se conserva el boceto actual sin cambios.')
      return
    }
    snapshotUndo()
    boceto = v.boceto
    // La referencia estable no cambia: solo se proyecta; el objeto cambió, así
    // que el próximo undo parte del estado ya aplicado.
    ultimoSnapshot = clonar(boceto)
    ultimoRef = leerRefActual()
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

  function alternarFlotante() {
    if (standalone) return
    flotante = !flotante
    panel.classList.toggle('hb-floating', flotante)
    document.body.classList.toggle('hb-panel-open', abierto && !flotante)
    if (flotante) aplicarGeometriaFlotante(false)
    else aplicarGeometriaDock()
    aplicarTier()
    sincronizarAcciones()
  }

  btnFloat.addEventListener('click', alternarFlotante)

  const btnPopup = el('button', 'hb-icon-btn', '↗')
  btnPopup.type = 'button'
  btnPopup.title = 'Abrir en ventana aparte'
  btnPopup.setAttribute('aria-label', 'Abrir editor en ventana aparte')
  btnPopup.addEventListener('click', abrirPopup)

  let avisoTimer = null
  function mostrarAvisoPopup(texto) {
    if (!avisoPopup) return
    avisoPopup.textContent = texto
    avisoPopup.style.top = `${altoCabecera() + 6}px`
    avisoPopup.hidden = false
    if (avisoTimer) clearTimeout(avisoTimer)
    avisoTimer = setTimeout(() => { avisoPopup.hidden = true }, 6000)
  }

  function abrirPopup() {
    if (standalone) return
    if (!sesionConfirmada || !sesionId) {
      mostrarAvisoPopup('Abre o selecciona un chat para vincular la ventana aparte a esta conversación.')
      return
    }
    let url = 'editor.html'
    try { url = new URL('../editor.html', SCRIPT_URL || location.href).href } catch { /* ignore */ }
    noncePopup = `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    try {
      localStorage.setItem(VINCULO_PREFIJO + noncePopup, JSON.stringify({ sesionId, ts: Date.now() }))
    } catch { /* sin vínculo: el popup bloqueará envío */ }
    try {
      const u = new URL(url)
      u.searchParams.set('sesion_id', sesionId)
      u.searchParams.set('hb_nonce', noncePopup)
      url = u.href
    } catch { /* ignore */ }
    // Deja el estado más reciente disponible aunque BroadcastChannel no exista.
    publicarHandoff()
    let popup = null
    try {
      popup = window.open(url, 'hermes-bocetos-editor', 'popup=yes,width=1200,height=850,resizable=yes')
    } catch {
      popup = null
    }
    if (!popup) {
      mostrarAvisoPopup('El navegador bloqueó la ventana emergente. Permite ventanas emergentes para esta página y vuelve a intentarlo.')
      return
    }
    entrarEspejo(popup)
    window.setTimeout(() => { try { publicarEstado() } catch { /* ignore */ } }, 400)
    try { popup.focus() } catch { /* ignore */ }
  }

  function aplicarEspejoUI() {
    panel.classList.toggle('hb-espejo', espejo)
    for (const region of [work, footer]) {
      if (!region) continue
      if (espejo) region.setAttribute('inert', '')
      else region.removeAttribute('inert')
    }
    // La barra no se inertiza entera: la X debe seguir activa en espejo para
    // poder ocultar el panel sin cerrar la ventana aparte. El resto de la barra sí.
    for (const control of topbar.querySelectorAll(':scope > *:not(.hb-close-btn)')) {
      if (espejo) control.setAttribute('inert', '')
      else control.removeAttribute('inert')
    }
    if (mirrorBar) mirrorBar.hidden = !espejo
    if (catbar) {
      if (espejo) catbar.setAttribute('inert', '')
      else catbar.removeAttribute('inert')
    }
    if (espejo) cerrarPopovers()
    actualizarEstadoVacio()
    actualizarCerrarAria()
  }

  let esperaPresenciaDesde = 0
  let ultimaSondaPresencia = 0

  function latidoPopup() {
    if (!standalone) return
    try { localStorage.setItem(POPUP_ALIVE_KEY, String(Date.now())) } catch { /* ignore */ }
  }

  function leerLatidoPopup() {
    try { return Number(localStorage.getItem(POPUP_ALIVE_KEY) || 0) } catch { return 0 }
  }

  function revisarPopupVivo() {
    if (standalone) return false
    const ts = leerLatidoPopup()
    return ts > 0 && Date.now() - ts < PRESENCIA_TTL_MS
  }

  function responderPresencia() {
    if (!standalone) return
    latidoPopup()
    publicarPresencia()
  }

  function solicitarPresenciaPopup() {
    if (standalone) return
    const ahora = Date.now()
    if (ahora - ultimaSondaPresencia < 700) return
    ultimaSondaPresencia = ahora
    try { localStorage.setItem(POPUP_PROBE_KEY, String(ahora)) } catch { /* ignore */ }
    if (canalSync) {
      try { canalSync.postMessage({ tipo: 'presencia', origen: INSTANCE_ID, sesionId, nonce: nonceDeVentana() }) } catch { /* ignore */ }
    }
  }

  function entrarEspejo(popup) {
    if (standalone) return
    if (popup) popupRef = popup
    espejo = true
    esperaPresenciaDesde = 0
    if (!popupRef && !revisarPopupVivo() && leerLatidoPopup() > 0) {
      // Latido antiguo: mantenemos un único escritor mientras el popup
      // responde al handshake; si no contesta, se libera el panel.
      esperaPresenciaDesde = Date.now()
      solicitarPresenciaPopup()
    }
    aplicarEspejoUI()
    sincronizarHandoffRemoto()
    if (popupPoll) clearInterval(popupPoll)
    popupPoll = setInterval(() => {
      sincronizarHandoffRemoto()
      if (popupRef) {
        if (popupRef.closed) salirEspejo()
        return
      }
      if (revisarPopupVivo()) {
        esperaPresenciaDesde = 0
        return
      }
      const ahora = Date.now()
      if (!esperaPresenciaDesde) {
        esperaPresenciaDesde = ahora
        solicitarPresenciaPopup()
      } else if (ahora - esperaPresenciaDesde >= PRESENCIA_GRACIA_MS) {
        salirEspejo()
      }
    }, 700)
  }

  function salirEspejo() {
    if (standalone) return
    const cerrado = !popupRef || popupRef.closed
    espejo = false
    esperaPresenciaDesde = 0
    if (popupPoll) {
      clearInterval(popupPoll)
      popupPoll = null
    }
    if (cerrado) popupRef = null
    aplicarEspejoUI()
    if (sesionConfirmada) {
      const idActivo = edicion && edicion.actualId ? edicion.actualId() : ''
      if (catalogo && typeof catalogo.descartarMemoria === 'function') catalogo.descartarMemoria(sesionId)
      if (idActivo && edicion) {
        edicion.descartar(idActivo)
        refUndoPorId.delete(claveHistorialRef(idActivo))
        refRedoPorId.delete(claveHistorialRef(idActivo))
      }
      intentarMigrarLegado()
      cargarActivoDeCatalogo()
    }
    // Al volver a ser escritor, registra los bloques que llegaron en espejo.
    if (reindexarAlSalirEspejo) {
      reindexarAlSalirEspejo = false
      mejorarBloquesBoceto()
    }
  }
  // Foco al frente compartido + arrastre libre desde .hb-topbar (v5)
  function traerAlFrente() {
    window.__hermesWinZ = Math.max(window.__hermesWinZ || 2100, 2100) + 1
    panel.style.zIndex = String(window.__hermesWinZ)
  }
  function aplicarPosicionFlotante() {
    if (flotante) aplicarGeometriaFlotante(false)
    else aplicarGeometriaDock()
  }
  panel.addEventListener('pointerdown', traerAlFrente)
  topbar.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || esVistaMovil() || standalone || espejo) return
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
        geom.floatWidth = rect.width
      }
      const ancho = panel.getBoundingClientRect().width
      const maxL = Math.max(8, window.innerWidth - ancho - 8)
      const maxT = Math.max(8, window.innerHeight - 96 - MIN_ALTO_FLOTANTE)
      const left = Math.round(limitar(origLeft + dx, 8, maxL))
      const top = Math.round(limitar(origTop + dy, 8, maxT))
      panel.style.left = `${left}px`
      panel.style.top = `${top}px`
      geom.floatLeft = left
      geom.floatTop = top
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (moved) {
        const r = panel.getBoundingClientRect()
        geom.floatLeft = Math.round(r.left)
        geom.floatTop = Math.round(r.top)
        geom.floatWidth = Math.round(r.width)
        guardarGeometria()
        try {
          localStorage.setItem('hb_window_pos', JSON.stringify({ left: geom.floatLeft, top: geom.floatTop }))
        } catch { /* ignore */ }
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  })


  const btnCerrar = el('button', 'hb-icon-btn hb-close-btn', '✕')
  btnCerrar.type = 'button'
  btnCerrar.title = 'Cerrar panel (Alt+B)'
  btnCerrar.setAttribute('aria-label', 'Cerrar panel de bocetos')
  btnCerrar.setAttribute('aria-controls', 'hb-panel')
  btnCerrar.addEventListener('click', () => {
    if (standalone) {
      try { window.close() } catch { /* ignore */ }
      return
    }
    togglePanel(false)
  })
  btnCerrar.addEventListener('pointerdown', (ev) => ev.stopPropagation())

  // El mismo botón cambia de nombre accesible según el modo: panel, espejo o ventana.
  function actualizarCerrarAria() {
    if (standalone) {
      btnCerrar.title = 'Cerrar ventana'
      btnCerrar.setAttribute('aria-label', 'Cerrar ventana del editor')
      return
    }
    if (espejo) {
      btnCerrar.title = 'Ocultar panel (la ventana aparte sigue abierta)'
      btnCerrar.setAttribute('aria-label', 'Ocultar panel de bocetos; la ventana aparte sigue abierta')
      return
    }
    btnCerrar.title = 'Cerrar panel (Alt+B)'
    btnCerrar.setAttribute('aria-label', 'Cerrar panel de bocetos')
  }
  actualizarCerrarAria()

  // --- v2.2 · Pantalla completa: API nativa + alternativa sin API --------
  function pantallaCompletaActiva() {
    return Boolean(document.fullscreenElement) || panel.classList.contains('hb-full')
  }

  function actualizarBotonPantalla() {
    const activa = pantallaCompletaActiva()
    const etiqueta = activa ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa: ampliar el editor'
    btnFull.title = etiqueta
    btnFull.setAttribute('aria-label', etiqueta)
    btnFull.setAttribute('aria-pressed', String(activa))
    btnFull.classList.toggle('hb-active', activa)
    if (mFull) {
      mFull.textContent = activa ? '⛶ Salir de pantalla completa' : '⛶ Pantalla completa'
      mFull.classList.toggle('hb-active', activa)
      mFull.title = etiqueta
    }
  }

  async function alternarPantallaCompleta() {
    if (pantallaCompletaActiva()) {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        try { await document.exitFullscreen() } catch { /* ignore */ }
      }
      panel.classList.remove('hb-full', 'hb-sin-api')
      document.body.classList.remove('hb-full-body')
      actualizarBotonPantalla()
      aplicarTier()
      return
    }
    const hayApi = typeof document.documentElement.requestFullscreen === 'function'
    panel.classList.add('hb-full')
    document.body.classList.add('hb-full-body')
    panel.classList.toggle('hb-sin-api', !hayApi)
    actualizarBotonPantalla()
    if (hayApi) {
      try {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      } catch {
        // Permiso denegado o gesto no válido: queda el modo de respaldo.
        panel.classList.add('hb-sin-api')
      }
    }
    actualizarBotonPantalla()
    aplicarTier()
  }

  function alternarCompactoForzado() {
    compactoForzado = !compactoForzado
    if (compactoForzado) {
      // El modo compacto encoge el panel de verdad: mismo umbral que el tier.
      anchoAntesDeCompacto = anchoPanelReal()
      const objetivo = Math.min(TIER_COMPACTO, anchoAntesDeCompacto || TIER_COMPACTO)
      if (flotante) {
        geom.floatWidth = objetivo
        aplicarGeometriaFlotante(false)
      } else {
        geom.dockWidth = objetivo
        aplicarAnchoDock(false)
      }
      // En móvil el CSS fija 100vw: si no pudo encoger, no se finge el nivel.
      if (anchoPanelReal() > TIER_COMPACTO) {
        compactoForzado = false
        restaurarAnchoPrevio()
      }
    } else {
      restaurarAnchoPrevio()
    }
    aplicarTier()
    sincronizarAcciones()
  }

  function restaurarAnchoPrevio() {
    tierPanel = '' // fuerza recálculo contra el ancho real
    if (!anchoAntesDeCompacto) return
    if (flotante) {
      geom.floatWidth = anchoAntesDeCompacto
      aplicarGeometriaFlotante(false)
    } else {
      geom.dockWidth = anchoAntesDeCompacto
      aplicarAnchoDock(false)
    }
    anchoAntesDeCompacto = null
  }


  const btnZoomOut = el('button', 'hb-icon-btn', '−')
  btnZoomOut.type = 'button'
  btnZoomOut.title = 'Alejar zoom (Ctrl + rueda; mín. 25%)'
  btnZoomOut.setAttribute('aria-label', 'Alejar zoom')
  const lblZoom = el('button', 'hb-zoom-lbl', '100%')
  lblZoom.type = 'button'
  lblZoom.title = 'Restablecer zoom (100%; Ctrl+0)'
  lblZoom.setAttribute('aria-label', 'Zoom 100%. Restablecer al 100%')
  lblZoom.setAttribute('aria-live', 'polite')
  const btnZoomIn = el('button', 'hb-icon-btn', '+')
  btnZoomIn.type = 'button'
  btnZoomIn.title = 'Acercar zoom (Ctrl + rueda; máx. 400%)'
  btnZoomIn.setAttribute('aria-label', 'Acercar zoom')

  const zoomMin = typeof lienzoApi.ZOOM_MIN === 'number' ? lienzoApi.ZOOM_MIN : 0.25
  const zoomMax = typeof lienzoApi.ZOOM_MAX === 'number' ? lienzoApi.ZOOM_MAX : 4

  function actualizarZoomUI(valor) {
    const actual = lienzoApi.limitarZoom ? lienzoApi.limitarZoom(valor) : Number(valor) || 1
    const pct = Math.round(actual * 100)
    lblZoom.textContent = `${pct}%`
    lblZoom.setAttribute('aria-label', `Zoom ${pct}%. Restablecer al 100%`)
    btnZoomOut.disabled = actual <= zoomMin + 0.000001
    btnZoomIn.disabled = actual >= zoomMax - 0.000001
  }

  function aplicarZoom(nuevo) {
    const actual = lienzo.setZoom(nuevo)
    actualizarZoomUI(actual)
  }

  function aplicarPasoZoom(direccion) {
    const actual = lienzo.zoomPaso(direccion)
    actualizarZoomUI(actual)
  }

  btnZoomOut.addEventListener('click', () => aplicarPasoZoom(-1))
  btnZoomIn.addEventListener('click', () => aplicarPasoZoom(1))
  lblZoom.addEventListener('click', () => aplicarZoom(1))

  const btnTpl = el('button', 'hb-icon-btn', '✦')
  btnTpl.type = 'button'
  btnTpl.title = 'Plantillas rápidas'

  const btnAiPreview = el('button', 'hb-icon-btn', '👁')
  btnAiPreview.type = 'button'
  btnAiPreview.title = 'Qué entiende Hermes'

  const btnMore = el('button', 'hb-icon-btn', '⋯')
  btnMore.type = 'button'
  btnMore.title = 'Más opciones'
  btnMore.setAttribute('aria-label', 'Más opciones del editor')
  btnMore.setAttribute('aria-haspopup', 'dialog')

  // Pantalla completa: API nativa y, si no existe o la rechazan, modo de
  // respaldo que expande el panel al viewport (misma clase hb-full).
  btnFull = el('button', 'hb-icon-btn hb-opcional', '⛶')
  btnFull.type = 'button'
  btnFull.id = 'hb-btn-full'
  btnFull.title = 'Pantalla completa: ampliar el editor'
  btnFull.setAttribute('aria-label', 'Pantalla completa: ampliar el editor')
  btnFull.setAttribute('aria-pressed', 'false')

  // Vista compacta forzada (el nivel también se activa solo al angostar).
  btnCompacto = el('button', 'hb-icon-btn hb-opcional', '◫')
  btnCompacto.type = 'button'
  btnCompacto.id = 'hb-btn-compact'
  btnCompacto.title = 'Compacto: activar vista compacta'
  btnCompacto.setAttribute('aria-label', 'Compacto: activar vista compacta')
  btnCompacto.setAttribute('aria-pressed', 'false')

  btnFull.addEventListener('click', (ev) => { ev.stopPropagation(); alternarPantallaCompleta() })
  btnCompacto.addEventListener('click', (ev) => { ev.stopPropagation(); alternarCompactoForzado() })

  for (const b of [btnTpl, btnAiPreview, btnFloat, btnPopup]) b.classList.add('hb-opcional')

  // El campo del título se envuelve para que un texto largo se recorte dentro
  // de su hueco y no se derrame bajo la X (Obscura no recorta el input solo).
  const tituloWrap = el('div', 'hb-title-wrap')
  tituloWrap.appendChild(tituloInput)

  // En compacto este grupo se oculta por CSS y sus acciones viven en «Más».
  const tools = el('div', 'hb-tools')
  tools.append(btnTpl, btnUndo, btnRedo, btnAiPreview, btnFloat, btnPopup, btnFull, btnCompacto)

  topbar.append(tituloWrap, vpSelect, tools, btnMore, btnCerrar)
  panel.appendChild(topbar)

  // --- v2.3.0 · Barra de alternativas (fuera de .hb-tools) -----------------
  // Principal fijada + recientes sin repetir (activo visible) + Todos (N) +
  // altas. Queda visible en compacto (donde .hb-tools se oculta por CSS).
  const catbar = el('div', 'hb-catbar')
  catbar.id = 'hb-catbar'
  catbar.setAttribute('role', 'navigation')
  catbar.setAttribute('aria-label', 'Alternativas del chat')
  const btnPrincipal = el('button', 'hb-cat-chip hb-cat-principal', '★ Principal: —')
  btnPrincipal.id = 'hb-cat-principal'
  btnPrincipal.type = 'button'
  btnPrincipal.title = 'Ir a la principal fijada del chat'
  btnPrincipal.addEventListener('click', () => {
    if (!sesionConfirmada) return
    const lista = catalogo.listar(sesionId)
    if (lista.ok && lista.principalId) abrirDiseno(lista.principalId)
  })
  const catRecientes = el('div', 'hb-cat-recientes')
  catRecientes.id = 'hb-cat-recientes'
  catRecientes.setAttribute('role', 'tablist')
  catRecientes.setAttribute('aria-label', 'Alternativas recientes')
  const btnTodos = el('button', 'hb-cat-btn', 'Todos (0)')
  btnTodos.id = 'hb-cat-todos'
  btnTodos.type = 'button'
  btnTodos.setAttribute('aria-haspopup', 'dialog')
  btnTodos.addEventListener('click', () => abrirCapaTodos())
  const btnNuevo = el('button', 'hb-cat-btn', '+ Nuevo')
  btnNuevo.id = 'hb-cat-nuevo'
  btnNuevo.type = 'button'
  btnNuevo.title = 'Nueva alternativa en blanco (una pantalla vacía)'
  btnNuevo.addEventListener('click', () => { crearDisenoEnBlanco() })
  const btnDesdePrincipal = el('button', 'hb-cat-btn', '+ Desde principal')
  btnDesdePrincipal.id = 'hb-cat-desde-principal'
  btnDesdePrincipal.type = 'button'
  btnDesdePrincipal.title = 'Nueva alternativa clonando la principal'
  btnDesdePrincipal.addEventListener('click', () => { clonarDesdePrincipal() })
  catbar.append(btnPrincipal, catRecientes, btnTodos, btnNuevo, btnDesdePrincipal)
  panel.appendChild(catbar)

  const persistBar = el('div', 'hb-persist-bar')
  persistBar.id = 'hb-persist-bar'
  persistBar.hidden = true
  persistBar.setAttribute('role', 'status')
  const persistTexto = el('span', 'hb-persist-texto', '')
  persistTexto.id = 'hb-persist-texto'
  const btnReintentar = el('button', 'hb-btn-sec', 'Reintentar')
  btnReintentar.type = 'button'
  btnReintentar.addEventListener('click', reintentarPersistencia)
  persistBar.append(persistTexto, btnReintentar)
  panel.appendChild(persistBar)

  const readonlyBar = el('div', 'hb-readonly-bar')
  readonlyBar.id = 'hb-readonly-bar'
  readonlyBar.hidden = true
  const readonlyTexto = el('span', 'hb-readonly-texto', '')
  const btnHistDup = el('button', 'hb-btn-sec', 'Duplicar como alternativa')
  btnHistDup.type = 'button'
  btnHistDup.addEventListener('click', () => {
    if (!vistaHistorica) return
    duplicarDiseno(vistaHistorica.id, { rev: vistaHistorica.rev, activar: true })
  })
  const btnHistVolver = el('button', 'hb-btn-sec', 'Volver al borrador')
  btnHistVolver.type = 'button'
  btnHistVolver.addEventListener('click', volverDeHistorica)
  readonlyBar.append(readonlyTexto, btnHistDup, btnHistVolver)
  panel.appendChild(readonlyBar)

  const emptyState = el('div', 'hb-empty-state')
  emptyState.id = 'hb-empty-state'
  emptyState.hidden = true
  const emptyTitle = el('strong', 'hb-empty-title', 'Sin alternativas en este chat')
  emptyTitle.id = 'hb-empty-title'
  const emptyText = el('p', 'hb-empty-text', '')
  const btnEmptyNuevo = el('button', 'hb-btn-pri', '+ Nueva alternativa en blanco')
  btnEmptyNuevo.type = 'button'
  btnEmptyNuevo.addEventListener('click', () => { crearDisenoEnBlanco() })
  emptyState.append(emptyTitle, emptyText, btnEmptyNuevo)

  // Capas modales (Todos, versiones, comparar, renombrar, eliminar, conflicto).
  const capaHost = el('div', 'hb-capa-host')
  capaHost.id = 'hb-capa-host'
  capaHost.hidden = true
  panel.appendChild(capaHost)
  const pilaCapas = []
  let vistaTodos = 'lista'
  let seleccionTodosId = ''
  let todosMenuId = ''
  const compararSeleccion = []
  let fondoCapasInertizado = []

  function estadoVacioVisible() {
    if (soloLectura) return false
    return !sesionConfirmada || sinDiseno
  }

  function actualizarEstadoVacio() {
    const mostrar = estadoVacioVisible()
    emptyState.hidden = !mostrar
    emptyTitle.textContent = sesionConfirmada ? 'Sin alternativas en este chat' : 'Sin sesión confirmada'
    emptyText.textContent = sesionConfirmada
      ? 'Crea una alternativa en blanco o ábrela desde un bloque del chat. La principal será la primera.'
      : 'Abre o selecciona un chat para guardar, comparar y enviar bocetos a esa conversación.'
    btnEmptyNuevo.hidden = !sesionConfirmada
    const bloquearFondo = mostrar || soloLectura || espejo
    for (const nodo of [layers, body, inspector]) {
      if (!nodo) continue
      if (bloquearFondo) nodo.setAttribute('inert', '')
      else nodo.removeAttribute('inert')
    }
    if (footer) {
      if (bloquearFondo) footer.setAttribute('inert', '')
      else footer.removeAttribute('inert')
    }
    if (tituloInput) tituloInput.readOnly = bloquearFondo
    if (vpSelect) vpSelect.disabled = bloquearFondo
  }

  function actualizarModoSoloLecturaUI() {
    readonlyBar.hidden = !soloLectura
    if (soloLectura && vistaHistorica) {
      readonlyTexto.textContent = `Revisión ${vistaHistorica.rev} de «${vistaHistorica.titulo}» · solo lectura`
    }
    const bloquearEdicion = soloLectura || espejo
    if (work) {
      if (bloquearEdicion) work.setAttribute('inert', '')
      else work.removeAttribute('inert')
    }
    if (footer) {
      if (bloquearEdicion) footer.setAttribute('inert', '')
      else footer.removeAttribute('inert')
    }
    actualizarEstadoVacio()
  }

  function actualizarBarraCatalogo() {
    if (!catbar) return
    if (!sesionConfirmada) {
      btnPrincipal.textContent = '★ Principal: sin sesión'
      btnPrincipal.disabled = true
      btnPrincipal.classList.remove('hb-active')
      btnPrincipal.removeAttribute('data-id')
      while (catRecientes.firstChild) catRecientes.removeChild(catRecientes.firstChild)
      btnTodos.textContent = 'Todos (0)'
      btnTodos.disabled = true
      btnNuevo.disabled = true
      btnDesdePrincipal.disabled = true
      return
    }
    const lista = catalogo.listar(sesionId)
    const todos = lista.ok ? lista.todos : []
    const total = lista.ok ? lista.total : 0
    const principalId = lista.ok ? lista.principalId : ''
    const activoId = edicion && edicion.actualId ? edicion.actualId() : ''
    const princ = todos.find((t) => t.id === principalId) || null
    btnPrincipal.disabled = !princ
    btnPrincipal.textContent = princ ? `★ ${princ.titulo}` : '★ Principal: —'
    btnPrincipal.classList.toggle('hb-active', Boolean(princ && princ.id === activoId && !soloLectura))
    if (princ) {
      btnPrincipal.dataset.id = princ.id
      btnPrincipal.setAttribute('aria-current', princ.id === activoId && !soloLectura ? 'page' : 'false')
      btnPrincipal.title = `Principal fijada: ${princ.titulo} (rev ${princ.rev})`
    } else {
      btnPrincipal.removeAttribute('data-id')
      btnPrincipal.removeAttribute('aria-current')
    }
    while (catRecientes.firstChild) catRecientes.removeChild(catRecientes.firstChild)
    const vistos = new Set()
    const ids = []
    for (const id of (lista.ok ? lista.recientes : [])) {
      if (!id || vistos.has(id) || id === principalId) continue
      vistos.add(id)
      ids.push(id)
    }
    if (activoId && activoId !== principalId && !vistos.has(activoId)) ids.unshift(activoId)
    for (const id of ids) {
      const item = todos.find((t) => t.id === id)
      if (!item) continue
      const tab = el('button', 'hb-cat-tab')
      tab.type = 'button'
      tab.dataset.id = id
      tab.setAttribute('role', 'tab')
      const activo = id === activoId && !soloLectura
      tab.setAttribute('aria-selected', String(activo))
      tab.classList.toggle('hb-active', activo)
      tab.title = `${item.titulo} · rev ${item.rev}${item.estado === 'borrador' ? ' · borrador' : ''}${item.conflicto ? ' · conflicto' : ''}`
      tab.textContent = item.titulo || id
      tab.addEventListener('click', () => abrirDiseno(id))
      catRecientes.appendChild(tab)
    }
    btnTodos.disabled = false
    btnTodos.textContent = `Todos (${total})`
    btnNuevo.disabled = false
    btnDesdePrincipal.disabled = !princ
    btnDesdePrincipal.title = princ
      ? 'Nueva alternativa clonando la principal'
      : 'Todavía no hay una principal para clonar'
  }

  // La X vive dentro de la barra (el arnés de QA la busca ahí) pero fuera del
  // flex-wrap por CSS: posición absoluta en la esquina, sin fila propia.
  function altoCabecera() {
    return topbar.getBoundingClientRect().height || 46
  }

  const mirrorBar = el('div', 'hb-mirror-bar')
  mirrorBar.hidden = true
  const mirrorText = el('span', 'hb-mirror-text', 'Editando en ventana aparte')
  const btnMirrorFocus = el('button', 'hb-btn-sec', 'Traer al frente')
  btnMirrorFocus.type = 'button'
  btnMirrorFocus.addEventListener('click', () => {
    try { popupRef?.focus() } catch { /* ignore */ }
  })
  const btnMirrorClose = el('button', 'hb-btn-sec', 'Cerrar ventana')
  btnMirrorClose.type = 'button'
  btnMirrorClose.addEventListener('click', () => {
    try { popupRef?.close() } catch { /* ignore */ }
  })
  mirrorBar.append(mirrorText, btnMirrorFocus, btnMirrorClose)
  panel.appendChild(mirrorBar)

  const avisoPopup = el('div', 'hb-popup-aviso')
  avisoPopup.hidden = true
  avisoPopup.setAttribute('role', 'status')
  panel.appendChild(avisoPopup)

  // Popover 1: Plantillas rápidas
  const tplPopover = el('div', 'hb-popover')
  tplPopover.hidden = true
  for (const tpl of dsl.PLANTILLAS || []) {
    const item = el('button', 'hb-popover-item', tpl.nombre)
    item.type = 'button'
    item.addEventListener('click', () => {
      cerrarPopovers()
      if (espejo) return
      if (!sesionConfirmada) {
        mostrarAvisoPopup('Abre o selecciona un chat para usar plantillas.')
        return
      }
      if (sinDiseno || !edicion || !edicion.actualId()) {
        const creado = crearDisenoEnBlanco()
        if (!creado || !creado.id) return
      }
      const idActivo = edicion.actualId()
      const tplB = tpl.crear()
      tplB.id = idActivo
      const valid = dsl.validarYRepararBoceto(tplB)
      if (!valid.ok) {
        mostrarAvisoPopup(valid.error || 'La plantilla no es válida.')
        return
      }
      snapshotUndo()
      boceto = valid.boceto
      inicializarReferencia(boceto)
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
    if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
    snapshotUndo()
    const p = boceto.pantallas[pantallaIdx]
    if (p) {
      p.el = []
      podarRefPantalla(p.id)
    }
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

  // Popover 3: «Más» — en compacto agrupa TODAS las herramientas.
  const morePopover = el('div', 'hb-popover')
  morePopover.hidden = true

  function itemMenu(icono, texto, alPulsar, opciones) {
    const opts = opciones || {}
    const b = el('button', 'hb-popover-item', `${icono} ${texto}`)
    b.type = 'button'
    if (opts.id) b.id = opts.id
    if (opts.titulo) b.title = opts.titulo
    if (opts.labels) {
      b.setAttribute('aria-label', opts.labels)
      b.title = opts.labels
    }
    b.addEventListener('click', (ev) => {
      ev.stopPropagation()
      alPulsar(ev)
    })
    return b
  }

  const mUndo = itemMenu('↶', 'Deshacer', () => { cerrarPopovers(); deshacer() }, { titulo: 'Deshacer (Ctrl+Z)' })
  const mRedo = itemMenu('↷', 'Rehacer', () => { cerrarPopovers(); rehacer() }, { titulo: 'Rehacer (Ctrl+Y)' })
  const mTpl = itemMenu('✦', 'Plantillas rápidas', () => togglePopover(tplPopover, btnTpl), { titulo: 'Plantillas rápidas' })
  const mAi = itemMenu('👁', 'Qué entiende Hermes', () => togglePopover(aiPreviewDrawer, btnAiPreview), { titulo: 'Qué entiende Hermes' })

  const mGrid = el('button', 'hb-popover-item hb-active', '⊞ Cuadrícula')
  mGrid.type = 'button'
  mGrid.addEventListener('click', () => {
    mostrarGrid = !mostrarGrid
    lienzo.setMostrarGrid(mostrarGrid)
    btnGrid.classList.toggle('hb-active', mostrarGrid)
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

  btnCapasMenu = itemMenu('▤', 'Capas', () => {
    cerrarPopovers()
    capasAbiertas = !capasAbiertas
    sincronizarPaneles()
    aplicarTier()
  }, { id: 'hb-btn-capas', labels: 'Capas: mostrar u ocultar el panel de capas' })
  btnCapasMenu.setAttribute('aria-controls', 'hb-layers')

  btnInspectorMenu = itemMenu('⚙', 'Inspector', () => {
    cerrarPopovers()
    inspectorAbierto = !inspectorAbierto
    inspectorAuto = inspectorAbierto
    sincronizarPaneles()
    aplicarTier()
  }, { id: 'hb-btn-inspector', labels: 'Inspector: mostrar u ocultar las propiedades' })
  btnInspectorMenu.setAttribute('aria-controls', 'hb-inspector')

  const mFloat = itemMenu('❐', 'Acoplar / flotante', () => { cerrarPopovers(); alternarFlotante() }, { titulo: 'Alternar acoplado / flotante' })
  const mPopup = itemMenu('↗', 'Ventana aparte', () => { cerrarPopovers(); abrirPopup() }, { titulo: 'Abrir en ventana aparte' })
  mFull = itemMenu('⛶', 'Pantalla completa', () => { cerrarPopovers(); alternarPantallaCompleta() }, { id: 'hb-menu-full', titulo: 'Pantalla completa: ampliar el editor' })
  mCompacto = itemMenu('◫', 'Vista compacta', () => { cerrarPopovers(); alternarCompactoForzado() }, { id: 'hb-menu-compact', titulo: 'Compacto: activar vista compacta' })

  morePopover.append(
    el('div', 'hb-popover-help hb-more-titulo', 'Herramientas'),
    mUndo, mRedo,
    el('div', 'hb-popover-sep'),
    mTpl, mAi,
    el('div', 'hb-popover-sep'),
    mGrid, mMarco, mPng,
    el('div', 'hb-popover-sep'),
    btnCapasMenu, btnInspectorMenu,
    el('div', 'hb-popover-sep'),
    mFloat, mPopup, mFull, mCompacto,
    el('div', 'hb-popover-sep'),
    el('div', 'hb-popover-help', 'Doble clic: texto · Arrastrar fondo: selección múltiple · Alt+B: abrir/cerrar'),
    el('div', 'hb-popover-help', 'Zoom: Ctrl + rueda · Ctrl + / Ctrl −: acercar/alejar · Ctrl+0: 100% (rango 25–400%)'),
  )
  panel.appendChild(morePopover)

  // Fondo de hoja móvil: cierra al tocar fuera, como un modal accesible.
  const backdrop = el('div', 'hb-backdrop')
  backdrop.hidden = true
  backdrop.addEventListener('click', () => cerrarPopovers(true))

  let popoverOrigen = null

  // --- Semántica modal real de la hoja móvil -----------------------------
  // `aria-modal` solo es legítimo si el fondo deja de ser enfocable. Al abrir
  // una hoja en móvil se marca `inert` + `aria-hidden` en todo lo que queda
  // fuera (hijos del panel y del body) y Tab cicla dentro de la hoja. Al
  // cerrar se restauran los valores previos de cada nodo.
  const SELECTOR_FOCO = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  const POPOVERS = [tplPopover, aiPreviewDrawer, morePopover]
  let fondoInertizado = []
  let trampaFocoActiva = false

  function focusablesDe(nodo) {
    if (!nodo) return []
    return Array.from(nodo.querySelectorAll(SELECTOR_FOCO)).filter((el) => {
      if (el.closest('[inert]') || el.hidden) return false
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
  }

  function marcarFondoInerte(hoja) {
    desmarcarFondoInerte()
    const marcar = (nodo) => {
      if (!nodo || nodo === hoja || nodo === backdrop || nodo.contains(hoja)) return
      fondoInertizado.push({
        el: nodo,
        inert: nodo.hasAttribute('inert'),
        aria: nodo.getAttribute('aria-hidden'),
      })
      nodo.setAttribute('inert', '')
      nodo.setAttribute('aria-hidden', 'true')
    }
    Array.from(document.body.children).forEach(marcar)
    Array.from(panel.children).forEach(marcar)
    trampaFocoActiva = true
  }

  function desmarcarFondoInerte() {
    trampaFocoActiva = false
    for (const { el, inert, aria } of fondoInertizado.splice(0)) {
      if (!inert) el.removeAttribute('inert')
      if (aria === null) el.removeAttribute('aria-hidden')
      else el.setAttribute('aria-hidden', aria)
    }
  }

  // El backdrop es decorativo: nunca debe recibir foco ni anunciarse.
  backdrop.setAttribute('aria-hidden', 'true')

  function cerrarPopovers(restaurarFoco) {
    const habiaAbierto = POPOVERS.some((p) => !p.hidden)
    const eraHoja = POPOVERS.some((p) => p.classList.contains('hb-sheet'))
    for (const pop of POPOVERS) {
      pop.hidden = true
      pop.classList.remove('hb-sheet')
      pop.removeAttribute('aria-modal')
      if (pop.dataset.hbRol === '1') {
        pop.removeAttribute('role')
        delete pop.dataset.hbRol
      }
    }
    btnTpl.classList.remove('hb-active')
    btnAiPreview.classList.remove('hb-active')
    btnMore.classList.remove('hb-active')
    backdrop.hidden = true
    desmarcarFondoInerte()
    if ((restaurarFoco || eraHoja) && popoverOrigen) {
      // Si el origen quedó oculto (p. ej. se abrió desde la hoja «Más», que
      // ya está cerrada), el foco debe volver al botón visible que la abrió.
      let destino = popoverOrigen
      if (!destino.isConnected || !destino.getClientRects().length) destino = btnMore
      if (destino && destino.isConnected) {
        try { destino.focus() } catch { /* ignore */ }
      }
    }
    popoverOrigen = null
    return habiaAbierto
  }

  function togglePopover(pop, btn) {
    const abrir = pop.hidden
    cerrarPopovers()
    if (!abrir) return
    pop.hidden = false
    popoverOrigen = btn
    // En móvil el popover se convierte en hoja inferior con modal real.
    if (esVistaMovil()) {
      pop.classList.add('hb-sheet')
      pop.setAttribute('role', 'dialog')
      pop.setAttribute('aria-modal', 'true')
      if (!pop.hasAttribute('aria-label')) {
        const etiqueta = (btn.getAttribute('aria-label') || btn.title || btn.textContent || 'Herramientas').trim()
        pop.setAttribute('aria-label', etiqueta || 'Herramientas')
      }
      if (!pop.hasAttribute('tabindex')) pop.setAttribute('tabindex', '-1')
      pop.dataset.hbRol = '1'
      pop.style.top = ''
      backdrop.hidden = false
    } else {
      pop.style.top = `${Math.round(altoCabecera() + 6)}px`
    }
    btn.classList.add('hb-active')
    if (pop === aiPreviewDrawer) actualizarPreviewIa()
    sincronizarAcciones()
    if (esVistaMovil()) {
      setTimeout(() => {
        if (pop.hidden || !pop.classList.contains('hb-sheet')) return
        const foco = focusablesDe(pop)[0]
        // Primero el foco entra en la hoja; luego se inertiza el fondo, para
        // que el navegador no rechace aria-hidden sobre el nodo enfocado.
        if (foco) { try { foco.focus() } catch { /* ignore */ } }
        marcarFondoInerte(pop)
      }, 0)
    }
  }

  // Refleja el estado real en la barra y en el menú «Más» (ambos viven a la vez).
  function sincronizarAcciones() {
    const puedeDeshacerAhora = puedeDeshacer()
    const puedeRehacerAhora = puedeRehacer()
    btnUndo.disabled = !puedeDeshacerAhora
    btnRedo.disabled = !puedeRehacerAhora
    mUndo.disabled = !puedeDeshacerAhora
    mRedo.disabled = !puedeRehacerAhora
    if (mFloat) mFloat.textContent = flotante ? '❐ Acoplar al panel' : '❐ Soltar como ventana'
    if (mCompacto) {
      mCompacto.classList.toggle('hb-active', compactoForzado)
      mCompacto.textContent = compactoForzado ? '◫ Salir de vista compacta' : '◫ Vista compacta'
    }
    if (btnCompacto) {
      btnCompacto.classList.toggle('hb-active', compactoForzado)
      btnCompacto.setAttribute('aria-pressed', String(compactoForzado))
      btnCompacto.title = compactoForzado ? 'Compacto: desactivar vista compacta' : 'Compacto: activar vista compacta'
      btnCompacto.setAttribute('aria-label', btnCompacto.title)
    }
    if (mGrid) mGrid.classList.toggle('hb-active', mostrarGrid)
    if (mMarco) mMarco.classList.toggle('hb-active', mostrarMarco)
    actualizarBotonPantalla()
    sincronizarPaneles()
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

  // --- Capas: columna izquierda sincronizada con la selección ------------
  const ICONO_TIPO = Object.fromEntries(HERRAMIENTAS.map((h) => [h.id, h.icono]))
  const layers = el('aside', 'hb-layers')
  layers.id = 'hb-layers'
  layers.setAttribute('aria-label', 'Capas del boceto')

  const layersHead = el('div', 'hb-layers-head')
  layersHead.appendChild(el('span', null, 'Capas'))
  btnLayersCollapse = el('button', 'hb-icon-btn', '‹')
  btnLayersCollapse.id = 'hb-layers-collapse'
  btnLayersCollapse.type = 'button'
  btnLayersCollapse.title = 'Capas: plegar panel'
  btnLayersCollapse.setAttribute('aria-label', 'Capas: plegar panel')
  btnLayersCollapse.setAttribute('aria-expanded', 'true')
  btnLayersCollapse.setAttribute('aria-controls', 'hb-layers')
  btnLayersCollapse.addEventListener('click', () => {
    capasAbiertas = !capasAbiertas
    sincronizarPaneles()
    aplicarTier()
  })
  layersHead.appendChild(btnLayersCollapse)

  const layersList = el('div', 'hb-layers-list')
  layersList.id = 'hb-layers-list'
  layers.append(layersHead, layersList)

  function renderCapas() {
    if (!layersList) return
    while (layersList.firstChild) layersList.removeChild(layersList.firstChild)
    const p = boceto.pantallas[pantallaIdx]
    if (!p || p.el.length === 0) {
      layersList.appendChild(el('div', 'hb-layers-vacio', 'Sin elementos en esta pantalla. Elige una figura y toca el lienzo.'))
      return
    }
    const sel = new Set((seleccionadosActuales || []).map((e) => e.id))
    // De frente a fondo: el último del array se pinta encima del resto.
    for (const item of [...p.el].reverse()) {
      const row = el('button', 'hb-layer-row')
      row.type = 'button'
      row.dataset.hbCapa = item.id
      row.classList.toggle('hb-active', sel.has(item.id))
      row.setAttribute('aria-pressed', String(sel.has(item.id)))
      row.title = `${item.tipo} ${item.id} · x${item.x} y${item.y} · ${item.w}×${item.h}`
      row.append(
        el('span', 'hb-layer-tipo', ICONO_TIPO[item.tipo] || '▫'),
        el('span', 'hb-layer-nombre', item.texto || item.tipo),
        el('span', 'hb-layer-pos', `${item.x},${item.y}`),
      )
      row.addEventListener('click', (ev) => {
        const ids = new Set((seleccionadosActuales || []).map((e) => e.id))
        if (ev.shiftKey) {
          if (ids.has(item.id)) ids.delete(item.id)
          else ids.add(item.id)
          lienzo.seleccionar([...ids])
        } else {
          lienzo.seleccionar([item.id])
        }
      })
      layersList.appendChild(row)
    }
  }

  // --- Inspector: columna derecha con propiedades editables --------------
  const inspector = el('div', 'hb-inspector')
  inspector.id = 'hb-inspector'
  inspector.hidden = true
  inspector.setAttribute('aria-label', 'Inspector de propiedades')

  const insHead = el('div', 'hb-inspector-head')
  insHead.appendChild(el('span', null, 'Inspector'))
  btnInspectorCollapse = el('button', 'hb-icon-btn', '›')
  btnInspectorCollapse.id = 'hb-inspector-collapse'
  btnInspectorCollapse.type = 'button'
  btnInspectorCollapse.title = 'Inspector: plegar propiedades'
  btnInspectorCollapse.setAttribute('aria-label', 'Inspector: plegar propiedades')
  btnInspectorCollapse.setAttribute('aria-expanded', 'true')
  btnInspectorCollapse.setAttribute('aria-controls', 'hb-inspector')
  btnInspectorCollapse.addEventListener('click', () => {
    inspectorAbierto = !inspectorAbierto
    inspectorAuto = inspectorAbierto
    sincronizarPaneles()
    aplicarTier()
  })
  insHead.appendChild(btnInspectorCollapse)

  const insBody = el('div', 'hb-inspector-body')
  insBody.id = 'hb-inspector-body'
  inspector.append(insHead, insBody)

  // Contenedor de las tres zonas: capas | lienzo | inspector.
  const work = el('div', 'hb-work')
  work.append(layers, inspector)

  // Aplica un valor numérico del inspector con validación contra el grid y
  // undo de un solo paso (el snapshot lo toma registrarCambioLienzo).
  function aplicarGeometriaCampo(campo, bruto) {
    const items = seleccionadosActuales || []
    if (items.length === 0) return
    const primero = items[0]
    const [gw, gh] = boceto.grid
    let v = Math.round(Number(bruto))
    if (!Number.isFinite(v)) { renderInspector(); return }
    let patch = null
    if (campo === 'x') { v = limitar(v, 0, Math.max(0, gw - primero.w)); patch = { x: v } }
    else if (campo === 'y') { v = limitar(v, 0, Math.max(0, gh - primero.h)); patch = { y: v } }
    else if (campo === 'w') { v = limitar(v, 1, Math.max(1, gw - primero.x)); patch = { w: v } }
    else if (campo === 'h') { v = limitar(v, 1, Math.max(1, gh - primero.y)); patch = { h: v } }
    if (!patch) return
    if (patch[campo] === primero[campo]) { renderInspector(); return }
    lienzo.aplicarPropiedad(patch)
  }

  function campoNumerico(etiqueta, valor, campo, max, min) {
    const wrap = el('label', 'hb-field')
    wrap.appendChild(el('span', null, etiqueta))
    const input = el('input')
    input.type = 'number'
    input.min = String(min)
    input.max = String(max)
    input.step = '1'
    input.value = String(valor)
    input.dataset.hbCampo = campo
    input.setAttribute('aria-label', `${etiqueta} del elemento seleccionado`)
    input.addEventListener('change', () => aplicarGeometriaCampo(campo, input.value))
    wrap.appendChild(input)
    return wrap
  }

  function renderInspector() {
    while (insBody.firstChild) insBody.removeChild(insBody.firstChild)
    if (!seleccionadosActuales || seleccionadosActuales.length === 0) {
      inspector.hidden = true
      renderCapas()
      return
    }
    inspector.hidden = false
    const primero = seleccionadosActuales[0]
    const varios = seleccionadosActuales.length > 1
    const [gw, gh] = boceto.grid

    if (varios) {
      insBody.appendChild(el(
        'div',
        'hb-inspector-hint',
        `${seleccionadosActuales.length} elementos seleccionados: los cambios se aplican a todos.`,
      ))
    }

    // 1) Posición y tamaño — edición numérica validada contra el grid.
    const detGeo = el('details', 'hb-insp-det')
    detGeo.open = true
    detGeo.appendChild(el('summary', null, 'Posición y tamaño'))
    const props = el('div', 'hb-props')
    props.append(
      campoNumerico('X', primero.x, 'x', Math.max(0, gw - 1), 0),
      campoNumerico('Y', primero.y, 'y', Math.max(0, gh - 1), 0),
      campoNumerico('An', primero.w, 'w', Math.max(1, gw), 1),
      campoNumerico('Al', primero.h, 'h', Math.max(1, gh), 1),
    )
    const campoTexto = el('label', 'hb-field hb-props-texto')
    campoTexto.appendChild(el('span', null, 'T'))
    const inputTexto = el('input')
    inputTexto.type = 'text'
    inputTexto.maxLength = dsl.LIMITES.maxTexto
    inputTexto.value = primero.texto || ''
    inputTexto.placeholder = 'Texto del elemento'
    inputTexto.dataset.hbCampo = 'texto'
    inputTexto.setAttribute('aria-label', 'Texto del elemento seleccionado')
    inputTexto.addEventListener('change', () => {
      lienzo.aplicarPropiedad({ texto: inputTexto.value.trim() || undefined })
    })
    campoTexto.appendChild(inputTexto)
    props.appendChild(campoTexto)
    detGeo.appendChild(props)
    insBody.appendChild(detGeo)

    // 2) Estilo — color, relleno, tamaño, alineación y negrita.
    const detEstilo = el('details', 'hb-insp-det')
    detEstilo.open = true
    detEstilo.appendChild(el('summary', null, 'Estilo'))
    const estilo = el('div', 'hb-insp-section')

    const paletaWrap = el('div', 'hb-seg-group')
    const pal = lienzoApi.PALETA_COLORES || {}
    for (const cKey of dsl.COLORES || []) {
      const info = pal[cKey] || { label: cKey, stroke: '#94a3b8' }
      const sw = el('button', 'hb-swatch')
      sw.type = 'button'
      sw.title = info.label
      sw.setAttribute('aria-label', `Color ${info.label}`)
      sw.style.background = info.stroke
      sw.classList.toggle('hb-active', primero.color === cKey)
      sw.addEventListener('click', () => {
        lienzo.aplicarPropiedad({ color: primero.color === cKey ? undefined : cKey })
      })
      paletaWrap.appendChild(sw)
    }
    estilo.appendChild(paletaWrap)

    const fillGroup = el('div', 'hb-seg-group')
    for (const [rk, rIco, rTitle] of [['suave', '◐', 'Suave'], ['solido', '●', 'Sólido'], ['borde', '◯', 'Borde']]) {
      const b = el('button', 'hb-seg-btn', rIco)
      b.type = 'button'
      b.title = `Relleno ${rTitle.toLowerCase()}`
      b.setAttribute('aria-label', `Relleno ${rTitle.toLowerCase()}`)
      b.classList.toggle('hb-active', (primero.relleno || 'suave') === rk)
      b.addEventListener('click', () => {
        lienzo.aplicarPropiedad({ relleno: rk === 'suave' ? undefined : rk })
      })
      fillGroup.appendChild(b)
    }
    estilo.appendChild(fillGroup)

    const tamSel = el('select', 'hb-select')
    tamSel.title = 'Tamaño de texto'
    tamSel.setAttribute('aria-label', 'Tamaño de texto')
    for (const tk of dsl.TAMANOS_TEXTO || ['sm', 'md', 'lg', 'xl']) {
      const opt = el('option', null, tk.toUpperCase())
      opt.value = tk
      tamSel.appendChild(opt)
    }
    tamSel.value = primero.tam || 'md'
    tamSel.addEventListener('change', () => {
      lienzo.aplicarPropiedad({ tam: tamSel.value === 'md' ? undefined : tamSel.value })
    })
    estilo.appendChild(tamSel)

    const alinOrder = ['izq', 'centro', 'der']
    const alinIcons = { izq: '◧', centro: '◫', der: '◨' }
    const alinGroup = el('div', 'hb-seg-group')
    const curAlin = primero.alin || 'izq'
    const bAlin = el('button', 'hb-seg-btn', alinIcons[curAlin] || '◧')
    bAlin.type = 'button'
    bAlin.title = `Alineación ${curAlin}`
    bAlin.setAttribute('aria-label', `Cambiar alineación (ahora ${curAlin})`)
    bAlin.addEventListener('click', () => {
      const next = alinOrder[(alinOrder.indexOf(curAlin) + 1) % alinOrder.length]
      lienzo.aplicarPropiedad({ alin: next })
    })
    const bBold = el('button', 'hb-seg-btn hb-bold-btn', 'B')
    bBold.type = 'button'
    bBold.title = 'Negrita'
    bBold.setAttribute('aria-label', 'Alternar negrita')
    bBold.setAttribute('aria-pressed', String(primero.negrita === true))
    bBold.classList.toggle('hb-active', primero.negrita === true)
    bBold.addEventListener('click', () => {
      lienzo.aplicarPropiedad({ negrita: primero.negrita ? undefined : true })
    })
    alinGroup.append(bAlin, bBold)
    estilo.appendChild(alinGroup)

    detEstilo.appendChild(estilo)
    insBody.appendChild(detEstilo)

    // 3) Orden y acciones sobre la selección.
    const detAcc = el('details', 'hb-insp-det')
    detAcc.open = true
    detAcc.appendChild(el('summary', null, 'Orden y acciones'))
    const actGroup = el('div', 'hb-seg-group')
    for (const [ico, title, fn] of [
      ['⬆', 'Al frente', () => lienzo.moverCapa('frente')],
      ['⬇', 'Atrás', () => lienzo.moverCapa('atras')],
      ['⧉', 'Duplicar', () => lienzo.duplicarSeleccion()],
      ['🗑', 'Eliminar', () => lienzo.eliminarSeleccion()],
    ]) {
      const b = el('button', 'hb-seg-btn', ico)
      b.type = 'button'
      b.title = title
      b.setAttribute('aria-label', title)
      b.addEventListener('click', fn)
      actGroup.appendChild(b)
    }
    detAcc.appendChild(actGroup)
    insBody.appendChild(detAcc)

    // 4) Nota para Hermes y navegación entre pantallas.
    if (!varios) {
      const detMeta = el('details', 'hb-insp-det')
      detMeta.open = mostrarMetaInspector || Boolean(primero.nota || primero.ir)
      detMeta.appendChild(el('summary', null, 'Nota y enlace'))
      const meta = el('div', 'hb-insp-section')

      const notaInput = el('input', 'hb-insp-input')
      notaInput.type = 'text'
      notaInput.maxLength = dsl.LIMITES.maxTexto
      notaInput.placeholder = 'Nota para Hermes...'
      notaInput.value = primero.nota || ''
      notaInput.setAttribute('aria-label', 'Nota del elemento para Hermes')
      notaInput.addEventListener('change', () => {
        lienzo.aplicarPropiedad({ nota: notaInput.value.trim() || undefined })
      })

      const irSelect = el('select', 'hb-select')
      irSelect.setAttribute('aria-label', 'Pantalla de destino del enlace')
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
        lienzo.aplicarPropiedad({ ir: irSelect.value || undefined })
      })
      meta.append(notaInput, irSelect)
      detMeta.appendChild(meta)
      insBody.appendChild(detMeta)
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
  // El raíl lleva también la clase de barra móvil: en pantallas estrechas baja
  // al borde inferior con objetivos de 44 px y safe-area.
  const rail = el('div', 'hb-rail hb-mobile-bar')
  rail.id = 'hb-tools-bar'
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
        // Sin snapshotUndo: agregarCentro emite cambio y registrarCambioLienzo
        // ya guarda el estado anterior (evita el undo duplicado).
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
  zoomPill.setAttribute('role', 'group')
  zoomPill.setAttribute('aria-label', 'Controles de zoom (25–400%)')
  zoomPill.append(btnZoomOut, lblZoom, btnZoomIn)
  body.append(canvasHost, zoomPill)
  // Orden final: capas | cuerpo | inspector | estado vacío superpuesto.
  work.append(layers, body, inspector, emptyState)
  panel.appendChild(work)

  const lienzo = lienzoApi.crearLienzo(canvasHost, {
    alCambiar(pantalla) {
      // Primero reanclar lo editado a la grilla actual y luego registrar el
      // undo con la referencia previa (ultimoRef).
      reanclarEdiciones(pantalla || boceto.pantallas[pantallaIdx])
      registrarCambioLienzo()
      guardarStorage(boceto)
      renderStripPantallas()
      renderCapas()
      actualizarPreviewIa()
    },
    alCambiarSeleccion(items) {
      seleccionadosActuales = items || []
      // En compacto/medio el inspector es una hoja: se abre al seleccionar si
      // el usuario no la cerró a mano.
      if (seleccionadosActuales.length > 0 && tierPanel !== 'amplio' && inspectorAuto) {
        inspectorAbierto = true
        sincronizarPaneles()
      }
      renderInspector()
      renderCapas()
      sincronizarAcciones()
    },
    alCambiarHerramienta(h) {
      herramientaActiva = h
      actualizarRail()
    },
    alCambiarZoom(z) {
      actualizarZoomUI(z)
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
    if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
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
    if (!sesionConfirmada || soloLectura || sinDiseno) {
      mostrarAvisoPopup('Selecciona un chat y abre una alternativa para copiar.')
      return
    }
    const out = prepararBocetoParaEnviar()
    if (!out) {
      mostrarAvisoPopup('No se pudo preparar la alternativa activa.')
      return
    }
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
    if (!sesionConfirmada || soloLectura || sinDiseno) {
      mostrarAvisoPopup('Sin chat confirmado o sin alternativa activa: no se inserta en el prompt.')
      return
    }
    const out = prepararBocetoParaEnviar()
    if (!out) {
      mostrarAvisoPopup('No se pudo preparar la alternativa activa.')
      return
    }
    if (insertarEnComposer(out)) {
      btnInsertar.textContent = 'Insertado ✓'
      setTimeout(() => { btnInsertar.textContent = 'Insertar en prompt' }, 1400)
      return
    }
    mostrarAvisoPopup('El chat activo no corresponde a esta sesión (o falta el vínculo de la ventana): no se insertó.')
    btnInsertar.textContent = 'No insertado'
    setTimeout(() => { btnInsertar.textContent = 'Insertar en prompt' }, 1800)
  })

  actions.append(btnAddScreen, btnCopiar, btnInsertar)
  footer.append(strip, actions)
  panel.appendChild(footer)

  function prepararBocetoParaEnviar() {
    if (!sesionConfirmada || !edicion || soloLectura || sinDiseno) return null
    const id = edicion.actualId()
    if (!id) return null
    // Autoguardado previo para que la revisión enviada parta del estado real.
    persistirEdicion(boceto, { silencioso: true, barra: false })
    const env = catalogo.prepararEnvio(sesionId, id)
    if (!env || !env.ok) return null
    return dsl.serializarParaPrompt(env.enviado, env.base)
  }

  function renderStripPantallas() {
    while (strip.firstChild) strip.removeChild(strip.firstChild)
    boceto.pantallas.forEach((p, idx) => {
      const tab = el('div', idx === pantallaIdx ? 'hb-screen-tab hb-active' : 'hb-screen-tab')
      tab.addEventListener('click', () => {
        if (soloLectura || sinDiseno) return
        pantallaIdx = idx
        if (sesionConfirmada && edicion && !sinDiseno) edicion.cambiarPantalla(idx)
        refrescarUI()
      })
      tab.appendChild(lienzoApi.renderMiniaturaSvg(p, boceto.grid))

      const meta = el('div', 'hb-screen-meta')
      const lbl = el('span', 'hb-screen-name', `${idx + 1}. ${p.nombre}`)
      lbl.title = 'Doble clic para renombrar'
      lbl.addEventListener('dblclick', (ev) => {
        ev.stopPropagation()
        if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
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
          if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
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
          if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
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
          if (espejo || soloLectura || sinDiseno || !sesionConfirmada) return
          snapshotUndo()
          const eliminada = boceto.pantallas[idx]
          boceto.pantallas.splice(idx, 1)
          if (eliminada) podarRefPantalla(eliminada.id)
          pantallaIdx = Math.min(pantallaIdx, boceto.pantallas.length - 1)
          ultimoSnapshot = clonar(boceto)
          ultimoRef = leerRefActual()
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
    renderCapas()
    sincronizarAcciones()
    actualizarPreviewIa()
    actualizarBarraCatalogo()
    actualizarModoSoloLecturaUI()
    actualizarEstadoVacio()
  }

  function togglePanel(forzar) {
    if (standalone) return
    const teniaFoco = panel.contains(document.activeElement)
    abierto = typeof forzar === 'boolean' ? forzar : !abierto
    if (!abierto) cerrarPopovers()
    panel.hidden = !abierto
    document.body.classList.toggle('hb-panel-open', abierto && !flotante)
    const composerBtn = document.getElementById('hb-composer-btn')
    if (composerBtn) composerBtn.setAttribute('aria-expanded', String(abierto))
    if (!abierto && teniaFoco && composerBtn) composerBtn.focus()
    if (abierto) {
      if (flotante) aplicarGeometriaFlotante(false)
      else aplicarAnchoDock(false)
      refrescarUI()
      aplicarTier()
    }
  }

  function abrirBocetoDesdeChat(b) {
    if (!sesionConfirmada || !catalogoApi) {
      mostrarAvisoPopup('Abre o selecciona un chat para abrir este boceto en su sesión.')
      return
    }
    if (espejo) {
      // El espejo no registra revisiones: solo abre si ya está en el catálogo
      // y difiere el reindexado hasta que el panel vuelva a ser escritor.
      reindexarAlSalirEspejo = true
      const cu = catalogo.obtener(sesionId, b.id)
      if (cu && cu.ok && abrirDiseno(b.id)) {
        togglePanel(true)
      } else {
        mostrarAvisoPopup('El panel espejo no escribe el catálogo: cierra la ventana aparte para abrir este boceto.')
      }
      return
    }
    const reg = catalogo.registrarRevision(sesionId, b, { mensaje: 'bloque del chat' })
    if (!reg || (!reg.ok && !reg.enMemoria)) {
      mostrarAvisoPopup((reg && reg.error) || 'No se pudo registrar el boceto en el catálogo.')
      return
    }
    if (reg.accion === 'ignorado-eliminado') {
      mostrarAvisoPopup('Este boceto fue eliminado en esta conversación; no se reabre al reindexar.')
      return
    }
    if (!abrirDiseno(b.id)) return
    // La base se fija una sola vez por diseño: navegar A→B→A no la pisa.
    try {
      const res = edicion.resumen(b.id)
      if (res.ok && !res.base) {
        edicion.fijarBase({ rev: b.rev, boceto: clonar(b) })
        const r2 = edicion.abrir(b.id)
        if (r2.ok) aplicarVistaEdicion(r2)
      }
    } catch { /* base opcional */ }
    actualizarBarraCatalogo()
    actualizarModoSoloLecturaUI()
    actualizarEstadoVacio()
    refrescarUI()
    togglePanel(true)
  }

  function etiquetaEstadoBadge(b, estadoExtra) {
    const partes = [`${b.id} · rev ${b.rev} · ${b.viewport}`]
    if (estadoExtra) partes.push(estadoExtra)
    return partes.join(' · ')
  }

  function actualizarBadgeBloque(pre, b, estadoExtra) {
    const card = pre.closest ? pre.closest('.hb-chat-card') : null
    if (!card) return
    const badge = card.querySelector('.hb-chat-badge')
    if (!badge) return
    const texto = etiquetaEstadoBadge(b, estadoExtra)
    if (badge.textContent !== texto) badge.textContent = texto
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
    btn.setAttribute('aria-expanded', String(abierto))
    btn.setAttribute('aria-controls', 'hb-panel')
    btn.addEventListener('click', () => togglePanel())
    host.appendChild(btn)
  }

  // Bidireccionalidad Hermes → Usuario: detectar ```boceto en #msgInner.
  // Reindexa SIEMPRE (incluidos bloques ya decorados con hbEnhanced) para
  // agrupar revisiones por sesión + id y detectar turnos/cambios de chat.
  function mejorarBloquesBoceto() {
    const msgInner = document.getElementById('msgInner')
    if (!msgInner) return
    const codes = msgInner.querySelectorAll('pre > code.language-boceto')
    let cambiosCatalogo = false
    for (const code of codes) {
      const pre = code.parentElement
      const res = dsl.parseBoceto(code.textContent || '')
      if (!res.ok) continue
      const b = res.boceto
      const hashB = hashSeguro(b)
      let extra = ''
      const yaRegistrado = Boolean(
        pre && sesionConfirmada && pre.dataset.hbRegSesion === sesionId && pre.dataset.hbRegHash === hashB,
      )
      if (sesionConfirmada && catalogoApi && !yaRegistrado && espejo) {
        // Diferido: el popup es el único escritor mientras el panel es espejo.
        reindexarAlSalirEspejo = true
      }
      if (sesionConfirmada && catalogoApi && !yaRegistrado && !espejo) {
        try {
          const reg = catalogo.registrarRevision(sesionId, b, { mensaje: 'bloque del chat' })
          if (reg && (reg.ok || reg.enMemoria)) {
            if (pre) {
              pre.dataset.hbRegSesion = sesionId
              pre.dataset.hbRegHash = hashB
            }
            if (reg.ok && reg.accion !== 'sin-cambios') cambiosCatalogo = true
            if (reg.enMemoria) {
              cambiosCatalogo = true
              actualizarAvisoPersistencia()
            }
          }
        } catch { /* no bloquea el render del bloque */ }
      }
      if (sesionConfirmada && catalogoApi && pre && pre.dataset.hbRegHash === hashB) {
        try {
          const cu = catalogo.obtener(sesionId, b.id)
          if (cu.ok && cu.estado === 'conflicto') extra = 'conflicto'
          else if (cu.codigo === 'eliminado') extra = 'eliminado'
        } catch { /* badge opcional */ }
      }
      if (!pre) continue
      if (pre.dataset.hbEnhanced === '1') {
        // Bloque ya decorado: actualiza su badge y sigue (no se redecora).
        actualizarBadgeBloque(pre, b, extra)
        continue
      }
      pre.dataset.hbEnhanced = '1'
      pre.dataset.hbBocetoId = b.id
      pre.dataset.hbRev = String(b.rev)

      const card = el('div', 'hb-chat-card')
      const head = el('div', 'hb-chat-card-head')
      head.appendChild(el('strong', null, `✏ ${b.titulo}`))
      head.appendChild(el('span', 'hb-chat-badge', etiquetaEstadoBadge(b, extra)))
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
        if (!insertarEnComposer(`Apruebo el boceto ${b.id} (rev ${b.rev}), procede a implementarlo.`)) {
          mostrarAvisoPopup('El chat activo no corresponde a la sesión del boceto: no se insertó.')
        }
      })
      btns.append(bEdit, bApprove)
      card.appendChild(btns)

      const details = el('details', 'hb-json-details')
      details.appendChild(el('summary', null, 'ver JSON'))
      pre.parentNode.insertBefore(card, pre)
      card.appendChild(details)
      details.appendChild(pre)
    }
    if (cambiosCatalogo && sesionConfirmada && !espejo) {
      const lista = catalogo.listar(sesionId)
      if (lista.ok) {
        const activo = edicion && edicion.actualId ? edicion.actualId() : ''
        if (lista.total > 0 && (!activo || sinDiseno)) {
          abrirDiseno(lista.activoId || lista.principalId)
        } else if (activo && !sinDiseno) {
          sincronizarActivoConCatalogo()
        }
      }
      actualizarBarraCatalogo()
      actualizarEstadoVacio()
      actualizarAvisoPersistencia()
      renderCapaTodosSiAbierta()
    }
  }

  // --- v2.3.0 · Capas modales: Todos, versiones, comparar, ⋯ acciones ------
  function capaTope() {
    return pilaCapas.length ? pilaCapas[pilaCapas.length - 1] : null
  }

  function contenedorModalActivo() {
    const tope = capaTope()
    if (tope) return tope.nodo
    return POPOVERS.find((p) => !p.hidden && p.classList.contains('hb-sheet')) || null
  }

  function aplicarInertCapas() {
    for (const item of fondoCapasInertizado.splice(0)) {
      if (!item.inert) item.el.removeAttribute('inert')
      if (item.aria === null) item.el.removeAttribute('aria-hidden')
      else item.el.setAttribute('aria-hidden', item.aria)
    }
    if (!pilaCapas.length) {
      capaHost.hidden = true
      return
    }
    capaHost.hidden = false
    const tope = capaTope().nodo
    const marcar = (nodo) => {
      if (!nodo || nodo === tope || nodo === capaHost || nodo.contains(tope)) return
      fondoCapasInertizado.push({
        el: nodo,
        inert: nodo.hasAttribute('inert'),
        aria: nodo.getAttribute('aria-hidden'),
      })
      nodo.setAttribute('inert', '')
      nodo.setAttribute('aria-hidden', 'true')
    }
    Array.from(document.body.children).forEach((n) => { if (n !== panel) marcar(n) })
    Array.from(panel.children).forEach((n) => { if (n !== capaHost) marcar(n) })
    Array.from(capaHost.children).forEach((n) => { if (n !== tope) marcar(n) })
  }

  function abrirCapa(tipo, nodo, origen) {
    cerrarPopovers()
    nodo.classList.add('hb-capa')
    nodo.dataset.capa = tipo
    nodo.setAttribute('role', 'dialog')
    nodo.setAttribute('aria-modal', 'true')
    nodo.tabIndex = -1
    capaHost.appendChild(nodo)
    pilaCapas.push({ tipo, nodo, origen: origen || document.activeElement })
    aplicarInertCapas()
    window.setTimeout(() => {
      if (!nodo.isConnected) return
      const foco = nodo.querySelector('[data-hb-foco-inicial]') || focusablesDe(nodo)[0] || nodo
      try { foco.focus() } catch { /* ignore */ }
    }, 0)
    return nodo
  }

  function cerrarCapa(tipo) {
    if (!pilaCapas.length) return false
    const tope = capaTope()
    if (tipo && tope.tipo !== tipo) return false
    pilaCapas.pop()
    if (tope.nodo.parentNode) tope.nodo.parentNode.removeChild(tope.nodo)
    if (tope.tipo === 'todos') {
      compararSeleccion.length = 0
      todosMenuId = ''
    }
    aplicarInertCapas()
    if (!pilaCapas.length) capaHost.hidden = true
    if (tope.origen && tope.origen.isConnected) {
      try { tope.origen.focus() } catch { /* ignore */ }
    }
    return true
  }

  function cerrarTodasLasCapas() {
    while (pilaCapas.length) {
      const tope = pilaCapas.pop()
      if (tope.nodo.parentNode) tope.nodo.parentNode.removeChild(tope.nodo)
    }
    compararSeleccion.length = 0
    todosMenuId = ''
    aplicarInertCapas()
    capaHost.hidden = true
  }

  function capaMarco(tipo, titulo, origen) {
    const nodo = el('div', 'hb-capa-dialog')
    nodo.setAttribute('aria-label', titulo)
    const head = el('div', 'hb-capa-head')
    head.appendChild(el('strong', 'hb-capa-titulo', titulo))
    const x = el('button', 'hb-icon-btn hb-capa-cerrar', '✕')
    x.type = 'button'
    x.title = 'Cerrar'
    x.setAttribute('aria-label', `Cerrar ${titulo}`)
    x.addEventListener('click', () => cerrarCapa(tipo))
    head.appendChild(x)
    const body = el('div', 'hb-capa-body')
    nodo.append(head, body)
    abrirCapa(tipo, nodo, origen)
    return { nodo, body }
  }

  function origenTexto(item) {
    const origen = item.origen || {}
    const tipo = origen.tipo || 'chat'
    const parentesco = item.parentesco ? ` → ${item.parentesco.id} r${item.parentesco.rev}` : ''
    if (tipo === 'blanco') return 'En blanco'
    if (tipo === 'clon') return `Clon${parentesco}`
    if (tipo === 'duplicado') return `Duplicado${parentesco}`
    if (tipo === 'legado' || tipo === 'legado-recuperado') return 'Legado'
    if (tipo === 'chat') return `Chat${parentesco}`
    return `${tipo}${parentesco}`
  }

  function miniaturaDe(doc) {
    try {
      const p = doc && doc.pantallas && doc.pantallas[0]
      if (!p) return null
      return lienzoApi.renderMiniaturaSvg(p, doc.grid)
    } catch {
      return null
    }
  }

  function badgeTexto(texto, clase) {
    return el('span', clase || 'hb-tag', texto)
  }

  function abrirDesignYcerrarCapas(id) {
    cerrarTodasLasCapas()
    abrirDiseno(id)
    togglePanel(true)
  }

  // --- Todos (N): lista/galería, selección, acciones por diseño ------------
  function abrirCapaTodos() {
    if (!sesionConfirmada) return
    const tope = capaTope()
    if (tope && tope.tipo === 'todos') return
    const origen = document.activeElement
    const total = catalogo.listar(sesionId).total || 0
    const marco = capaMarco('todos', `Todos los diseños (${total})`, origen)
    marco.nodo.id = 'hb-capa-todos'
    renderTodosContenido(marco.body, origen)
  }

  function renderCapaTodosSiAbierta() {
    const capa = pilaCapas.find((c) => c.tipo === 'todos')
    if (!capa || !capa.nodo.isConnected) return
    const body = capa.nodo.querySelector('.hb-capa-body')
    if (!body) return
    const total = catalogo.listar(sesionId).total || 0
    const titulo = capa.nodo.querySelector('.hb-capa-titulo')
    if (titulo) titulo.textContent = `Todos los diseños (${total})`
    renderTodosContenido(body, capa.origen)
  }

  function renderTodosContenido(body, origen, opts) {
    const o = opts || {}
    while (body.firstChild) body.removeChild(body.firstChild)
    if (!sesionConfirmada) {
      body.appendChild(el('p', 'hb-capa-vacio', 'Sin sesión confirmada.'))
      return
    }
    const lista = catalogo.listar(sesionId)
    if (!lista.ok || lista.total === 0) {
      const vacio = el('div', 'hb-capa-vacio')
      vacio.appendChild(el('p', null, 'Todavía no hay alternativas en esta conversación.'))
      const btn = el('button', 'hb-btn-pri', '+ Nueva alternativa en blanco')
      btn.type = 'button'
      btn.addEventListener('click', () => { cerrarTodasLasCapas(); crearDisenoEnBlanco() })
      vacio.appendChild(btn)
      body.appendChild(vacio)
      return
    }
    const items = lista.todos || []
    const porId = new Map(items.map((t) => [t.id, t]))
    const activoId = edicion && edicion.actualId ? edicion.actualId() : ''
    if (!seleccionTodosId || !porId.has(seleccionTodosId)) seleccionTodosId = activoId || lista.principalId || items[0].id

    // Recientes dentro de la hoja (visibles en compacto por CSS).
    const recientesBox = el('div', 'hb-todos-recientes')
    recientesBox.id = 'hb-todos-recientes'
    recientesBox.setAttribute('aria-label', 'Recientes')
    const vistos = new Set()
    for (const id of lista.recientes || []) {
      if (!id || vistos.has(id) || !porId.has(id)) continue
      vistos.add(id)
      const it = porId.get(id)
      const chip = el('button', 'hb-cat-tab', it.titulo || id)
      chip.type = 'button'
      chip.dataset.id = id
      chip.classList.toggle('hb-active', id === activoId)
      chip.addEventListener('click', () => abrirDesignYcerrarCapas(id))
      recientesBox.appendChild(chip)
    }
    if (recientesBox.childNodes.length) body.appendChild(recientesBox)

    // Barra de vista lista/galería (conserva selección al cambiar).
    const toolbar = el('div', 'hb-todos-toolbar')
    const btnLista = el('button', 'hb-todos-vista', 'Lista')
    btnLista.type = 'button'
    btnLista.dataset.vista = 'lista'
    btnLista.setAttribute('aria-pressed', String(vistaTodos === 'lista'))
    btnLista.classList.toggle('hb-active', vistaTodos === 'lista')
    const btnGaleria = el('button', 'hb-todos-vista', 'Galería')
    btnGaleria.type = 'button'
    btnGaleria.dataset.vista = 'galeria'
    btnGaleria.setAttribute('aria-pressed', String(vistaTodos === 'galeria'))
    btnGaleria.classList.toggle('hb-active', vistaTodos === 'galeria')
    const cambiarVista = (vista) => {
      if (vistaTodos === vista) return
      vistaTodos = vista
      renderTodosContenido(body, origen, { focusId: seleccionTodosId })
    }
    btnLista.addEventListener('click', () => cambiarVista('lista'))
    btnGaleria.addEventListener('click', () => cambiarVista('galeria'))
    toolbar.append(el('span', 'hb-todos-toolbar-label', 'Vista'), btnLista, btnGaleria)
    const infoSel = el('span', 'hb-todos-sel-info', '')
    toolbar.appendChild(infoSel)
    body.appendChild(toolbar)

    const cont = el('div', vistaTodos === 'galeria' ? 'hb-todos-items hb-todos-galeria' : 'hb-todos-items hb-todos-lista')
    cont.id = 'hb-todos-items'
    cont.setAttribute('role', 'listbox')
    cont.setAttribute('aria-label', 'Alternativas de la conversación')
    cont.setAttribute('aria-activedescendant', '')

    const actualizarInfoSel = () => {
      const it = porId.get(seleccionTodosId)
      infoSel.textContent = it ? `Seleccionada: ${it.titulo}` : ''
    }
    actualizarInfoSel()

    const enfocarItem = (id) => {
      const nodos = Array.from(cont.querySelectorAll('[data-hb-item]'))
      const idx = nodos.findIndex((n) => n.dataset.hbItem === id)
      if (idx >= 0) {
        try { nodos[idx].focus() } catch { /* ignore */ }
      }
    }

    const seleccionar = (id) => {
      seleccionTodosId = id
      for (const nodo of cont.querySelectorAll('[data-hb-item]')) {
        const sel = nodo.dataset.hbItem === id
        nodo.classList.toggle('hb-selected', sel)
        nodo.setAttribute('aria-selected', String(sel))
      }
      cont.setAttribute('aria-activedescendant', `hb-todo-${id}`)
      actualizarInfoSel()
    }

    for (const item of items) {
      const id = item.id
      const docR = catalogo.obtener(sesionId, id)
      const doc = docR.ok ? docR.boceto : null
      const fila = el('div', 'hb-todos-item')
      fila.id = `hb-todo-${id}`
      fila.dataset.hbItem = id
      fila.tabIndex = 0
      fila.setAttribute('role', 'option')
      const sel = id === seleccionTodosId
      fila.classList.toggle('hb-selected', sel)
      fila.setAttribute('aria-selected', String(sel))

      const thumb = el('div', 'hb-todos-thumb')
      const svg = miniaturaDe(doc)
      if (svg) thumb.appendChild(svg)
      else thumb.appendChild(el('span', 'hb-todos-thumb-vacio', 'sin vista'))
      fila.appendChild(thumb)

      const info = el('div', 'hb-todos-info')
      const titulo = el('strong', 'hb-todos-titulo', item.titulo || id)
      titulo.title = item.titulo || id
      info.appendChild(titulo)
      const meta = el('div', 'hb-todos-meta')
      meta.appendChild(badgeTexto(`rev ${item.rev}`, 'hb-tag'))
      meta.appendChild(badgeTexto(`${item.pantallas} pant.`, 'hb-tag'))
      meta.appendChild(badgeTexto(origenTexto(item), 'hb-tag hb-tag-origen'))
      meta.appendChild(badgeTexto(`${item.versiones} vers.`, 'hb-tag'))
      info.appendChild(meta)
      const badges = el('div', 'hb-todos-badges')
      if (item.esPrincipal) badges.appendChild(badgeTexto('Principal', 'hb-tag hb-tag-principal'))
      if (item.esActivo) badges.appendChild(badgeTexto('Activo', 'hb-tag hb-tag-activo'))
      if (item.favorita) badges.appendChild(badgeTexto('★ Favorita', 'hb-tag hb-tag-fav'))
      if (item.estado === 'borrador' || item.borrador) badges.appendChild(badgeTexto('Borrador', 'hb-tag hb-tag-borrador'))
      if (item.conflicto) badges.appendChild(badgeTexto('Conflicto', 'hb-tag hb-tag-conflicto'))
      if (item.pendienteRevision) badges.appendChild(badgeTexto('Nueva revisión', 'hb-tag hb-tag-pendiente'))
      if (badges.childNodes.length) info.appendChild(badges)
      fila.appendChild(info)

      const acciones = el('div', 'hb-todos-acciones')
      const btnAbrir = el('button', 'hb-btn-pri hb-todos-abrir', 'Abrir')
      btnAbrir.type = 'button'
      btnAbrir.dataset.action = 'abrir'
      btnAbrir.addEventListener('click', (ev) => {
        ev.stopPropagation()
        seleccionTodosId = id
        abrirDesignYcerrarCapas(id)
      })
      const enComparacion = compararSeleccion.indexOf(id)
      const btnComp = el('button', 'hb-btn-sec hb-todos-comparar-btn',
        enComparacion === 0 ? 'Comparar A ✕' : enComparacion === 1 ? 'Comparar B ✕' : 'Comparar')
      btnComp.type = 'button'
      btnComp.dataset.action = 'comparar'
      btnComp.setAttribute('aria-pressed', String(enComparacion >= 0))
      btnComp.classList.toggle('hb-active', enComparacion >= 0)
      btnComp.addEventListener('click', (ev) => {
        ev.stopPropagation()
        const pos = compararSeleccion.indexOf(id)
        if (pos >= 0) compararSeleccion.splice(pos, 1)
        else if (compararSeleccion.length < 2) compararSeleccion.push(id)
        else mostrarAvisoPopup('Solo se comparan dos alternativas: quita una de A/B.')
        seleccionTodosId = id
        renderTodosContenido(body, origen)
      })
      const btnFav = el('button', 'hb-icon-btn hb-todos-fav', item.favorita ? '★' : '☆')
      btnFav.type = 'button'
      btnFav.dataset.action = 'favorita'
      btnFav.title = item.favorita ? 'Quitar de favoritas' : 'Marcar favorita'
      btnFav.setAttribute('aria-label', item.favorita ? `Quitar ${item.titulo} de favoritas` : `Marcar ${item.titulo} como favorita`)
      btnFav.setAttribute('aria-pressed', String(Boolean(item.favorita)))
      btnFav.addEventListener('click', (ev) => {
        ev.stopPropagation()
        seleccionTodosId = id
        alternarFavoritaDiseno(id)
      })
      const btnMenu = el('button', 'hb-icon-btn hb-todos-mas', '⋯')
      btnMenu.type = 'button'
      btnMenu.dataset.action = 'menu'
      btnMenu.title = 'Más acciones'
      btnMenu.setAttribute('aria-label', `Más acciones para ${item.titulo}`)
      btnMenu.setAttribute('aria-haspopup', 'menu')
      btnMenu.setAttribute('aria-expanded', String(todosMenuId === id))
      btnMenu.addEventListener('click', (ev) => {
        ev.stopPropagation()
        seleccionTodosId = id
        todosMenuId = todosMenuId === id ? '' : id
        renderTodosContenido(body, origen)
      })
      acciones.append(btnAbrir, btnComp, btnFav, btnMenu)
      if (item.conflicto) {
        const btnConf = el('button', 'hb-btn-sec hb-todos-conflicto', 'Resolver conflicto')
        btnConf.type = 'button'
        btnConf.dataset.action = 'conflicto'
        btnConf.addEventListener('click', (ev) => {
          ev.stopPropagation()
          abrirCapaConflicto(id, btnConf)
        })
        acciones.appendChild(btnConf)
      }
      fila.appendChild(acciones)

      if (todosMenuId === id) {
        const menu = el('div', 'hb-todos-menu')
        menu.setAttribute('role', 'menu')
        const agregar = (texto, action, fn, disabled, tituloBtn) => {
          const b = el('button', 'hb-popover-item', texto)
          b.type = 'button'
          b.dataset.action = action
          b.setAttribute('role', 'menuitem')
          if (disabled) { b.disabled = true; if (tituloBtn) b.title = tituloBtn }
          b.addEventListener('click', (ev) => {
            ev.stopPropagation()
            todosMenuId = ''
            fn()
          })
          menu.appendChild(b)
          return b
        }
        agregar('✎ Renombrar…', 'renombrar', () => abrirCapaRenombrar(id, item.titulo, btnMenu))
        agregar('⧉ Duplicar', 'duplicar', () => { cerrarTodasLasCapas(); duplicarDiseno(id, { activar: true }) })
        agregar('🕘 Versiones históricas…', 'versiones', () => abrirCapaVersiones(id, btnMenu))
        agregar('★ Fijar como principal', 'fijar-principal', () => { fijarPrincipalDiseno(id) }, item.esPrincipal, 'Ya es la principal fijada')
        agregar('🗑 Eliminar…', 'eliminar', () => abrirCapaEliminar(id, item.titulo, btnMenu), item.esPrincipal, 'La principal no se elimina; fija otra primero')
        fila.appendChild(menu)
      }

      fila.addEventListener('click', () => {
        seleccionar(id)
      })
      fila.addEventListener('focus', () => {
        if (seleccionTodosId !== id) seleccionar(id)
      })
      fila.addEventListener('dblclick', (ev) => {
        if (ev.target instanceof Element && ev.target.closest('button')) return
        abrirDesignYcerrarCapas(id)
      })
      fila.addEventListener('keydown', (ev) => {
        if (ev.target !== fila) return
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault()
          abrirDesignYcerrarCapas(id)
        }
      })
      cont.appendChild(fila)
    }

    cont.addEventListener('keydown', (ev) => {
      if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(ev.key)) return
      const t = ev.target
      if (!(t instanceof Element) || !t.matches('[data-hb-item]')) return
      ev.preventDefault()
      const nodos = Array.from(cont.querySelectorAll('[data-hb-item]'))
      let idx = nodos.indexOf(t)
      if (idx < 0) idx = 0
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') idx = Math.min(nodos.length - 1, idx + 1)
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') idx = Math.max(0, idx - 1)
      else if (ev.key === 'Home') idx = 0
      else if (ev.key === 'End') idx = nodos.length - 1
      if (nodos[idx]) {
        seleccionar(nodos[idx].dataset.hbItem)
        try { nodos[idx].focus() } catch { /* ignore */ }
      }
    })
    body.appendChild(cont)

    // Pie: selección A/B y acción Comparar.
    const pie = el('div', 'hb-todos-pie')
    const estadoComp = el('span', 'hb-todos-comp-info', '')
    const actualizarPie = () => {
      const a = porId.get(compararSeleccion[0])
      const b = porId.get(compararSeleccion[1])
      if (!a && !b) estadoComp.textContent = 'Elige «Comparar» en dos alternativas para verlas lado a lado.'
      else estadoComp.textContent = `A: ${a ? a.titulo : '—'} · B: ${b ? b.titulo : '—'}`
      btnCompararAhora.disabled = compararSeleccion.length !== 2
    }
    const btnCompararAhora = el('button', 'hb-btn-pri', 'Comparar A y B')
    btnCompararAhora.type = 'button'
    btnCompararAhora.id = 'hb-todos-comparar'
    btnCompararAhora.addEventListener('click', () => {
      if (compararSeleccion.length !== 2) return
      abrirCapaComparar(compararSeleccion[0], compararSeleccion[1], btnCompararAhora)
    })
    const btnLimpiarComp = el('button', 'hb-btn-sec', 'Limpiar selección')
    btnLimpiarComp.type = 'button'
    btnLimpiarComp.addEventListener('click', () => {
      compararSeleccion.length = 0
      renderTodosContenido(body, origen)
    })
    pie.append(estadoComp, btnLimpiarComp, btnCompararAhora)
    body.appendChild(pie)
    actualizarPie()

    if (o.focusId) {
      window.setTimeout(() => {
        if (!body.isConnected) return
        enfocarItem(o.focusId)
      }, 0)
    }
  }

  // --- Comparar A / B: dos vistas inertes, sin tocar originales -----------
  function abrirCapaComparar(idA, idB, origen) {
    if (!sesionConfirmada) return
    const ra = catalogo.obtener(sesionId, idA)
    const rb = catalogo.obtener(sesionId, idB)
    if (!ra.ok || !rb.ok) {
      mostrarAvisoPopup((!ra.ok && ra.error) || (!rb.ok && rb.error) || 'No se pudieron cargar las alternativas.')
      return
    }
    const titulo = `Comparar A / B`
    const marco = capaMarco('comparar', titulo, origen)
    marco.nodo.id = 'hb-capa-comparar'
    const grid = el('div', 'hb-compare-grid')
    const lados = [
      { clave: 'A', r: ra },
      { clave: 'B', r: rb },
    ]
    for (const lado of lados) {
      const cont = el('section', 'hb-compare-side')
      cont.dataset.lado = lado.clave
      const head = el('div', 'hb-compare-head')
      const label = el('strong', 'hb-compare-label', `${lado.clave} · ${lado.r.boceto.titulo || lado.r.id}`)
      const revTag = badgeTexto(`rev ${lado.r.rev}`, 'hb-tag')
      head.append(label, revTag)
      const sel = el('select', 'hb-select hb-compare-select')
      sel.setAttribute('aria-label', `Pantalla de la vista ${lado.clave}`)
      const pantallas = lado.r.boceto.pantallas || []
      pantallas.forEach((p, idx) => {
        const opt = el('option', null, `${idx + 1}. ${p.nombre}`)
        opt.value = String(idx)
        sel.appendChild(opt)
      })
      const vista = el('div', 'hb-compare-view')
      vista.setAttribute('inert', '')
      vista.setAttribute('aria-label', `Vista inerte ${lado.clave}`)
      const svgHost = el('div', 'hb-compare-svg')
      vista.appendChild(svgHost)
      const render = () => {
        const idx = Math.max(0, Math.min(Number(sel.value) || 0, pantallas.length - 1))
        while (svgHost.firstChild) svgHost.removeChild(svgHost.firstChild)
        const p = pantallas[idx]
        if (!p) {
          svgHost.appendChild(el('span', 'hb-tag', 'Sin pantallas'))
          return
        }
        try {
          svgHost.appendChild(lienzoApi.renderMiniaturaSvg(p, lado.r.boceto.grid))
        } catch {
          svgHost.appendChild(el('span', 'hb-tag', 'No se pudo pintar la vista'))
        }
      }
      sel.addEventListener('change', render)
      render()
      const pieLado = el('div', 'hb-compare-pie', `Solo lectura · ${pantallas.length} pantalla${pantallas.length === 1 ? '' : 's'} · los originales no se modifican`)
      cont.append(head, sel, vista, pieLado)
      grid.appendChild(cont)
    }
    marco.body.appendChild(grid)
    const pie = el('div', 'hb-compare-acciones')
    const btnCerrar = el('button', 'hb-btn-sec', 'Cerrar comparación')
    btnCerrar.type = 'button'
    btnCerrar.addEventListener('click', () => cerrarCapa('comparar'))
    pie.appendChild(btnCerrar)
    marco.body.appendChild(pie)
  }

  // --- Versiones históricas (solo lectura y duplicables) -------------------
  function abrirCapaVersiones(id, origen) {
    if (!sesionConfirmada) return
    const r = catalogo.versiones(sesionId, id)
    if (!r.ok) {
      mostrarAvisoPopup(r.error || 'No se pudieron leer las versiones.')
      return
    }
    const item = catalogo.listar(sesionId).todos.find((t) => t.id === id)
    const marco = capaMarco('versiones', `Versiones de «${(item && item.titulo) || id}»`, origen)
    marco.nodo.id = 'hb-capa-versiones'
    const lista = el('div', 'hb-versiones-lista')
    for (const v of r.versiones || []) {
      const fila = el('div', 'hb-version-row')
      const info = el('div', 'hb-version-info')
      info.appendChild(el('strong', null, `rev ${v.rev}${v.esActual ? ' · actual' : ''}`))
      const meta = el('div', 'hb-version-meta')
      meta.appendChild(badgeTexto(v.origen || 'chat', 'hb-tag'))
      meta.appendChild(badgeTexto(v.hash ? `${String(v.hash).slice(0, 12)}…` : 's/hash', 'hb-tag'))
      if (v.ts) {
        try { meta.appendChild(badgeTexto(new Date(v.ts).toLocaleString('es-CL'), 'hb-tag')) } catch { /* ignore */ }
      }
      info.appendChild(meta)
      fila.appendChild(info)
      const acc = el('div', 'hb-version-acc')
      const btnVer = el('button', 'hb-btn-sec', 'Ver')
      btnVer.type = 'button'
      btnVer.dataset.action = 'ver-version'
      btnVer.title = 'Abrir esta revisión en modo solo lectura'
      btnVer.addEventListener('click', () => {
        if (verVersionHistorica(id, v.rev)) { /* la función cierra las capas */ }
      })
      const btnDup = el('button', 'hb-btn-sec', 'Duplicar')
      btnDup.type = 'button'
      btnDup.dataset.action = 'duplicar-version'
      btnDup.title = 'Copiar esta revisión como alternativa nueva'
      btnDup.addEventListener('click', () => {
        cerrarTodasLasCapas()
        duplicarDiseno(id, { rev: v.rev, activar: true })
      })
      acc.append(btnVer, btnDup)
      fila.appendChild(acc)
      lista.appendChild(fila)
    }
    marco.body.appendChild(lista)
    marco.body.appendChild(el('p', 'hb-capa-nota', 'Las revisiones históricas se abren en solo lectura y no cambian el borrador ni el historial.'))
  }

  // --- Renombrar (no vacío) ------------------------------------------------
  function abrirCapaRenombrar(id, tituloActual, origen) {
    if (!sesionConfirmada) return
    const marco = capaMarco('renombrar', 'Renombrar alternativa', origen)
    marco.nodo.id = 'hb-capa-renombrar'
    const form = el('form', 'hb-form')
    const label = el('label', 'hb-form-label', 'Título')
    const input = el('input', 'hb-form-input')
    input.type = 'text'
    input.maxLength = catalogoApi.MAX_TITULO || 80
    input.value = tituloActual || ''
    input.dataset.hbFocoInicial = '1'
    input.setAttribute('aria-label', 'Nuevo título de la alternativa')
    const error = el('p', 'hb-form-error', '')
    error.setAttribute('role', 'alert')
    const acciones = el('div', 'hb-form-acciones')
    const btnCancelar = el('button', 'hb-btn-sec', 'Cancelar')
    btnCancelar.type = 'button'
    btnCancelar.addEventListener('click', () => cerrarCapa('renombrar'))
    const btnGuardar = el('button', 'hb-btn-pri', 'Guardar')
    btnGuardar.type = 'submit'
    acciones.append(btnCancelar, btnGuardar)
    form.append(label, input, error, acciones)
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      const t = input.value.trim()
      if (!t) {
        error.textContent = 'El título no puede estar vacío.'
        try { input.focus() } catch { /* ignore */ }
        return
      }
      const r = renombrarDiseno(id, t)
      if (r && r.ok) {
        cerrarCapa('renombrar')
        actualizarBarraCatalogo()
        renderCapaTodosSiAbierta()
        return
      }
      error.textContent = (r && r.error) || 'No se pudo renombrar.'
    })
    marco.body.appendChild(form)
  }

  // --- Eliminar con confirmación por título (Cancelar inicial) -------------
  function abrirCapaEliminar(id, titulo, origen) {
    if (!sesionConfirmada) return
    const item = catalogo.listar(sesionId).todos.find((t) => t.id === id)
    if (item && item.esPrincipal) {
      mostrarAvisoPopup('La principal no se puede eliminar; fija otra principal primero.')
      return
    }
    const marco = capaMarco('eliminar', 'Eliminar alternativa', origen)
    marco.nodo.id = 'hb-capa-eliminar'
    const form = el('form', 'hb-form')
    form.appendChild(el('p', 'hb-capa-nota', `Elimina la alternativa local «${titulo}» del catálogo de este chat. No se borran mensajes ni revisiones del chat; el id no reaparece al reindexar.`))
    const label = el('label', 'hb-form-label', `Escribe el título exacto para confirmar:`)
    const input = el('input', 'hb-form-input')
    input.type = 'text'
    input.autocomplete = 'off'
    input.setAttribute('aria-label', 'Título de confirmación')
    const error = el('p', 'hb-form-error', '')
    error.setAttribute('role', 'alert')
    const acciones = el('div', 'hb-form-acciones')
    const btnCancelar = el('button', 'hb-btn-sec', 'Cancelar')
    btnCancelar.type = 'button'
    btnCancelar.dataset.hbFocoInicial = '1'
    btnCancelar.addEventListener('click', () => cerrarCapa('eliminar'))
    const btnEliminar = el('button', 'hb-btn-sec hb-btn-danger', 'Eliminar')
    btnEliminar.type = 'submit'
    btnEliminar.disabled = true
    input.addEventListener('input', () => {
      btnEliminar.disabled = input.value !== titulo
      if (!btnEliminar.disabled) error.textContent = ''
    })
    acciones.append(btnCancelar, btnEliminar)
    form.append(label, input, error, acciones)
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      if (input.value !== titulo) {
        error.textContent = 'El título de confirmación no coincide.'
        return
      }
      const r = eliminarDisenoConfirmado(id, input.value)
      if (r && r.ok) {
        cerrarCapa('eliminar')
        actualizarBarraCatalogo()
        renderCapaTodosSiAbierta()
        return
      }
      error.textContent = (r && r.error) || 'No se pudo eliminar.'
    })
    marco.body.appendChild(form)
  }

  // --- Resolver conflicto de revisión --------------------------------------
  function abrirCapaConflicto(id, origen) {
    if (!sesionConfirmada) return
    const item = catalogo.listar(sesionId).todos.find((t) => t.id === id)
    const marco = capaMarco('conflicto', `Resolver conflicto de «${(item && item.titulo) || id}»`, origen)
    marco.nodo.id = 'hb-capa-conflicto'
    const info = item && item.conflicto
      ? `Llegó la revisión ${item.conflicto.rev} con contenido distinto al guardado. El borrador local no se pisó.`
      : 'Hay una revisión entrante con contenido distinto al guardado local.'
    marco.body.appendChild(el('p', 'hb-capa-nota', info))
    const acciones = el('div', 'hb-form-acciones hb-conflicto-acciones')
    const decision = (dec, texto, clase) => {
      const b = el('button', clase || 'hb-btn-sec', texto)
      b.type = 'button'
      b.dataset.decision = dec
      b.addEventListener('click', () => {
        const r = resolverConflictoDiseno(id, dec)
        if (r && (r.ok || r.enMemoria)) {
          cerrarCapa('conflicto')
          renderCapaTodosSiAbierta()
        }
      })
      return b
    }
    const btnLocal = decision('local', 'Conservar local')
    const btnEntrante = decision('entrante', 'Usar revisión entrante')
    const btnDup = decision('duplicar', 'Duplicar entrante')
    const btnCancelar = el('button', 'hb-btn-sec', 'Cancelar')
    btnCancelar.type = 'button'
    btnCancelar.dataset.hbFocoInicial = '1'
    btnCancelar.addEventListener('click', () => cerrarCapa('conflicto'))
    acciones.append(btnCancelar, btnLocal, btnEntrante, btnDup)
    marco.body.appendChild(acciones)
  }

  // Atajo global Alt+B
  document.addEventListener('keydown', (ev) => {
    if (standalone) return
    if (trampaFocoActiva || pilaCapas.length) return // con hoja/capa modal abierta, el fondo no responde
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'b') {
      ev.preventDefault()
      togglePanel()
    }
  })

  // Refuerzo de `inert` para motores que aún no lo aplican (Obscura 0.2.5
  // acepta el atributo pero deja enfocar): si el foco cae fuera de la hoja o
  // capa, se devuelve al primer control del contenedor modal activo.
  document.addEventListener('focusin', (ev) => {
    if (!trampaFocoActiva && !pilaCapas.length) return
    const cont = contenedorModalActivo()
    if (!cont || cont.contains(ev.target)) return
    const foco = focusablesDe(cont)[0] || cont
    if (foco && typeof foco.focus === 'function') { try { foco.focus() } catch { /* ignore */ } }
  }, true)

  // Con la hoja/capa abierta, ningún clic del fondo ejecuta su acción en
  // motores que no aplican `inert`: se intercepta en captura, antes del
  // destino. El backdrop de hoja se deja pasar porque su trabajo es cerrar.
  const bloquearFondoModal = (ev) => {
    if (!trampaFocoActiva && !pilaCapas.length) return
    const cont = contenedorModalActivo()
    if (!cont || cont.contains(ev.target)) return
    if (!pilaCapas.length && ev.target === backdrop) return
    ev.preventDefault()
    ev.stopPropagation()
  }
  document.addEventListener('pointerdown', bloquearFondoModal, true)
  document.addEventListener('click', bloquearFondoModal, true)

  // Tab queda atrapado dentro de la hoja móvil o capa modal. Se controla el
  // ciclo completo para que el foco avance también en motores sin Tab nativo.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Tab' || (!trampaFocoActiva && !pilaCapas.length)) return
    const hoja = contenedorModalActivo()
    if (!hoja) return
    const foco = focusablesDe(hoja)
    if (!foco.length) {
      ev.preventDefault()
      return
    }
    const activo = document.activeElement
    let idx = foco.indexOf(activo)
    if (idx === -1) idx = ev.shiftKey ? 0 : foco.length - 1
    const siguiente = ev.shiftKey
      ? (idx - 1 + foco.length) % foco.length
      : (idx + 1) % foco.length
    ev.preventDefault()
    try { foco[siguiente].focus() } catch { /* ignore */ }
  }, true)

  // Si el viewport deja de ser móvil con una hoja abierta (rotación o
  // redimensión), se cierra para no dejar `inert` colgado sobre el fondo.
  if (window.matchMedia) {
    const mqMovil = window.matchMedia('(max-width: 768px)')
    const alCambiarModo = () => { if (!mqMovil.matches) cerrarPopovers() }
    if (typeof mqMovil.addEventListener === 'function') mqMovil.addEventListener('change', alCambiarModo)
    else if (typeof mqMovil.addListener === 'function') mqMovil.addListener(alCambiarModo)
  }

  // Esc: cierra la capa superior (o hoja/popover) ANTES de salir de pantalla
  // completa; si no hay capas, sale de fullscreen y repliega láminas.
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return
    if (pilaCapas.length) {
      ev.preventDefault()
      cerrarCapa()
      return
    }
    if (!abierto) return
    if (cerrarPopovers(true)) return
    if (pantallaCompletaActiva()) {
      ev.preventDefault()
      alternarPantallaCompleta()
      return
    }
    if ((tierPanel === 'compacto' || tierPanel === 'medio') && (capasAbiertas || inspectorAbierto)) {
      capasAbiertas = false
      inspectorAbierto = false
      inspectorAuto = false
      sincronizarPaneles()
      aplicarTier()
    }
  })

  // Si el navegador sale de pantalla completa por su cuenta (Esc), no dejes
  // la clase hb-full colgada; con el respaldo sin API no se toca.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && panel.classList.contains('hb-full') && !panel.classList.contains('hb-sin-api')) {
      panel.classList.remove('hb-full')
      document.body.classList.remove('hb-full-body')
    }
    actualizarBotonPantalla()
    aplicarTier()
  })

  function inicializar() {
    if (!document.getElementById('hb-panel')) {
      document.body.appendChild(panel)
    }
    // El backdrop vive dentro del panel: con `overflow: visible` en móvil
    // comparte su contexto de apilamiento (37, bajo la hoja 45) y tapa
    // barra/pie, que en Obscura se componían por encima de la hoja `fixed`.
    if (!backdrop.isConnected) panel.appendChild(backdrop)
    if (standalone) {
      abierto = true
      panel.hidden = false
      panel.classList.add('hb-standalone')
      document.body.classList.add('hb-standalone-body')
      btnFloat.hidden = true
      btnPopup.hidden = true
      actualizarCerrarAria()
      sincronizarSesion(true)
      refrescarUI()
      aplicarTier()
      sincronizarAcciones()
      latidoPopup()
      publicarPresencia()
      const latidoTimer = setInterval(latidoPopup, 1500)
      const alVisible = () => { if (!document.hidden) responderPresencia() }
      document.addEventListener('visibilitychange', alVisible)
      window.addEventListener('focus', responderPresencia)
      window.addEventListener('pageshow', responderPresencia)
      window.addEventListener('pagehide', () => {
        clearInterval(latidoTimer)
        document.removeEventListener('visibilitychange', alVisible)
        window.removeEventListener('focus', responderPresencia)
        window.removeEventListener('pageshow', responderPresencia)
        try { localStorage.removeItem(POPUP_ALIVE_KEY) } catch { /* ignore */ }
        guardarStorage(boceto)
        publicarCierre()
      })
      return
    }
    aplicarAnchoDock(false)
    if (leerLatidoPopup() > 0) entrarEspejo(null)
    montarBotonComposer()
    sincronizarSesion(true)
    mejorarBloquesBoceto()

    // Nivel de interfaz por ancho REAL del panel: se recalcula al arrastrar
    // el tirador, al alternar acoplado/flotante y al abrir; no recarga ni
    // pierde selección, texto en edición ni historial.
    let rafTier = 0
    const alRedimensionarPanel = () => {
      if (rafTier) return
      rafTier = requestAnimationFrame(() => {
        rafTier = 0
        aplicarTier()
      })
    }
    if (typeof ResizeObserver === 'function') {
      const observadorPanel = new ResizeObserver(alRedimensionarPanel)
      observadorPanel.observe(panel)
    }
    aplicarTier()
    sincronizarAcciones()

    let resizeRaf = 0
    window.addEventListener('resize', () => {
      if (resizeRaf) return
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0
        if (esVistaMovil()) {
          limpiarGeometriaInline()
          return
        }
        if (resizeStart) return
        if (flotante) aplicarGeometriaFlotante(false)
        else aplicarAnchoDock(false)
      })
    })

    let enStreaming = false
    let debounceTimer = null
    function programarMejora() {
      if (enStreaming) return
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        if (!enStreaming) {
          const cambioSesion = sincronizarSesion(false)
          if (!cambioSesion) mejorarBloquesBoceto()
        }
      }, 120)
    }

    if (root.hermesExt && typeof root.hermesExt.register === 'function') {
      try {
        extApi = obtenerExtApi()
        if (extApi?.events?.on) {
          extApi.events.on('turn:start', () => { enStreaming = true; sincronizarSesion(false) })
          extApi.events.on('turn:complete', () => { enStreaming = false; sincronizarSesion(false); programarMejora() })
          extApi.events.on('turn:error', () => { enStreaming = false; sincronizarSesion(false); programarMejora() })
          extApi.events.on('turn:cancel', () => { enStreaming = false; sincronizarSesion(false); programarMejora() })
        }
      } catch {
        // fallback silencioso
      }
    }

    // La sesión activa del WebUI puede cambiar sin evento de turno (cambio de
    // chat, nueva sesión, navegación). Se sondea y se aísla el catálogo.
    const sesionTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      sincronizarSesion(false)
    }, 1200)
    window.addEventListener('popstate', () => sincronizarSesion(false))
    window.addEventListener('hashchange', () => sincronizarSesion(false))
    window.addEventListener('beforeunload', () => clearInterval(sesionTimer))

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
