// Hermes Bocetos — DSL puro (v:1): parseo, validación/auto-reparación, resumen espacial y diff.
// Sin dependencias ni DOM; funciona como <script> clásico (window.HermesBocetosDsl) y en Node.
(function (root) {
  'use strict'

  const PRESETS = Object.freeze({
    movil: Object.freeze([24, 48]),
    tablet: Object.freeze([32, 40]),
    escritorio: Object.freeze([48, 28]),
  })

  const TIPOS = Object.freeze([
    'contenedor',
    'header',
    'sidebar',
    'tarjeta',
    'boton',
    'input',
    'avatar',
    'texto',
    'imagen',
    'lista',
    'flecha',
  ])

  const TIPOS_SET = new Set(TIPOS)
  const TIPOS_CONTENEDOR = new Set(['contenedor', 'tarjeta', 'sidebar', 'header'])

  const COLORES = Object.freeze(['neutro', 'azul', 'verde', 'ambar', 'rojo', 'morado', 'cian', 'rosa'])
  const RELLENOS = Object.freeze(['suave', 'solido', 'borde'])
  const TAMANOS_TEXTO = Object.freeze(['sm', 'md', 'lg', 'xl'])
  const ALINEACIONES = Object.freeze(['izq', 'centro', 'der'])

  const COLORES_SET = new Set(COLORES)
  const RELLENOS_SET = new Set(RELLENOS)
  const TAMANOS_SET = new Set(TAMANOS_TEXTO)
  const ALIN_SET = new Set(ALINEACIONES)

  const LIMITES = Object.freeze({
    maxPantallas: 12,
    maxElementosPorPantalla: 120,
    maxTexto: 200,
    maxBytes: 24 * 1024,
  })

  function clampInt(valor, min, max, fallback) {
    const n = Number(valor)
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, Math.round(n)))
  }

  function limpiarTexto(valor, maxLen) {
    if (typeof valor !== 'string') return ''
    return valor.replace(/\r\n?/g, '\n').slice(0, maxLen)
  }

  function idCorto(prefijo) {
    return `${prefijo}-${Math.random().toString(36).slice(2, 6)}`
  }

  function crearBocetoVacio(viewport) {
    const vp = PRESETS[viewport] ? viewport : 'movil'
    const grid = [...PRESETS[vp]]
    return {
      v: 1,
      id: idCorto('b'),
      rev: 1,
      autor: 'usuario',
      titulo: 'Nuevo boceto',
      viewport: vp,
      grid,
      pantallas: [{ id: 'p1', nombre: 'Pantalla 1', el: [] }],
      flujo: [],
    }
  }

  /**
   * Calcula `padre` para cada elemento si está contenido espacialmente dentro de un
   * `contenedor`/`tarjeta` anterior o envolvente (elige el contenedor más pequeño que lo encierra).
   */
  function calcularPadres(elementos) {
    const contenedores = elementos.filter((e) => TIPOS_CONTENEDOR.has(e.tipo))
    return elementos.map((el) => {
      let mejorPadre = null
      let mejorArea = Infinity
      for (const c of contenedores) {
        if (c.id === el.id) continue
        const dentro =
          el.x >= c.x &&
          el.y >= c.y &&
          el.x + el.w <= c.x + c.w &&
          el.y + el.h <= c.y + c.h
        if (!dentro) continue
        const area = c.w * c.h
        const elArea = el.w * el.h
        if (area > elArea && area < mejorArea) {
          mejorArea = area
          mejorPadre = c.id
        }
      }
      if (mejorPadre !== null) {
        return { ...el, padre: mejorPadre }
      }
      const copia = { ...el }
      delete copia.padre
      return copia
    })
  }

  function validarYRepararBoceto(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, error: 'El boceto debe ser un objeto JSON.' }
    }
    if (obj.v !== 1) {
      return { ok: false, error: 'Versión de boceto no soportada (se espera v: 1).' }
    }

    const viewport = typeof obj.viewport === 'string' && PRESETS[obj.viewport] ? obj.viewport : 'movil'
    const presetGrid = PRESETS[viewport]
    const rawGrid = Array.isArray(obj.grid) && obj.grid.length === 2 ? obj.grid : presetGrid
    const cols = clampInt(rawGrid[0], 4, 96, presetGrid[0])
    const rows = clampInt(rawGrid[1], 4, 96, presetGrid[1])

    const id = limpiarTexto(obj.id, 32).trim() || idCorto('b')
    const rev = clampInt(obj.rev, 1, 9999, 1)
    const autor = obj.autor === 'hermes' ? 'hermes' : 'usuario'
    const baseRev =
      obj.base_rev !== undefined && Number.isFinite(Number(obj.base_rev))
        ? clampInt(obj.base_rev, 0, 9999, 0)
        : undefined
    const titulo = limpiarTexto(obj.titulo, 80).trim() || 'Boceto sin título'

    const rawPantallas = Array.isArray(obj.pantallas) ? obj.pantallas.slice(0, LIMITES.maxPantallas) : []
    const idsPantallaUsados = new Set()
    const pantallas = []

    for (let i = 0; i < rawPantallas.length; i += 1) {
      const p = rawPantallas[i]
      if (!p || typeof p !== 'object') continue
      let pid = limpiarTexto(p.id, 24).trim() || `p${i + 1}`
      while (idsPantallaUsados.has(pid)) pid = `${pid}_${i + 1}`
      idsPantallaUsados.add(pid)

      const nombre = limpiarTexto(p.nombre, 60).trim() || `Pantalla ${i + 1}`
      const rawEls = Array.isArray(p.el) ? p.el.slice(0, LIMITES.maxElementosPorPantalla) : []
      const idsElUsados = new Set()
      const els = []

      for (let j = 0; j < rawEls.length; j += 1) {
        const e = rawEls[j]
        if (!e || typeof e !== 'object') continue
        let eid = limpiarTexto(e.id, 24).trim() || `e${j + 1}`
        while (idsElUsados.has(eid)) eid = `${eid}_${j + 1}`
        idsElUsados.add(eid)

        const tipo = typeof e.tipo === 'string' && TIPOS_SET.has(e.tipo) ? e.tipo : 'contenedor'
        const x = clampInt(e.x, 0, cols - 1, 0)
        const y = clampInt(e.y, 0, rows - 1, 0)
        const w = clampInt(e.w, 1, cols - x, Math.min(4, cols - x))
        const h = clampInt(e.h, 1, rows - y, Math.min(2, rows - y))
        const texto = limpiarTexto(e.texto, LIMITES.maxTexto)

        const limpio = { id: eid, tipo, x, y, w, h, texto }
        if (typeof e.padre === 'string' && e.padre.trim() !== '') {
          limpio.padre = limpiarTexto(e.padre, 24).trim()
        }
        if (typeof e.ir === 'string' && e.ir.trim() !== '') {
          limpio.ir = limpiarTexto(e.ir, 24).trim()
        }
        if (typeof e.nota === 'string' && e.nota.trim() !== '') {
          limpio.nota = limpiarTexto(e.nota, LIMITES.maxTexto).trim()
        }
        if (typeof e.color === 'string' && COLORES_SET.has(e.color)) {
          limpio.color = e.color
        }
        if (typeof e.relleno === 'string' && RELLENOS_SET.has(e.relleno) && e.relleno !== 'suave') {
          limpio.relleno = e.relleno
        }
        if (typeof e.tam === 'string' && TAMANOS_SET.has(e.tam) && e.tam !== 'md') {
          limpio.tam = e.tam
        }
        if (typeof e.alin === 'string' && ALIN_SET.has(e.alin)) {
          limpio.alin = e.alin
        }
        if (e.negrita === true) {
          limpio.negrita = true
        }
        els.push(limpio)
      }

      pantallas.push({
        id: pid,
        nombre,
        el: calcularPadres(els),
      })
    }

    if (pantallas.length === 0) {
      pantallas.push({ id: 'p1', nombre: 'Pantalla 1', el: [] })
    }

    const flujo = []
    if (Array.isArray(obj.flujo)) {
      const lista = obj.flujo.slice(0, 40)
      if (lista.length >= 2 && lista.every((x) => typeof x === 'string')) {
        for (let i = 0; i < lista.length - 1; i += 1) {
          const de = limpiarTexto(lista[i], 48).trim()
          const a = limpiarTexto(lista[i + 1], 48).trim()
          if (de && a) flujo.push({ de, a })
        }
      } else {
        for (const f of lista) {
          if (!f || typeof f !== 'object') continue
          const de = limpiarTexto(f.de, 48).trim()
          const a = limpiarTexto(f.a, 48).trim()
          if (!de || !a) continue
          const item = { de, a }
          const txt = limpiarTexto(f.texto, 80).trim()
          if (txt) item.texto = txt
          flujo.push(item)
        }
      }
    }

    const boceto = {
      v: 1,
      id,
      rev,
      autor,
      ...(baseRev !== undefined ? { base_rev: baseRev } : {}),
      titulo,
      viewport,
      grid: [cols, rows],
      pantallas,
      flujo,
    }
    return { ok: true, boceto }
  }

  function parseBoceto(raw) {
    if (typeof raw !== 'string') {
      return { ok: false, error: 'Entrada vacía o no textual.' }
    }
    const trimmed = raw.trim()
    const bytes = typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(trimmed).length
      : trimmed.length
    if (bytes > LIMITES.maxBytes) {
      return { ok: false, error: `El boceto excede el límite de ${LIMITES.maxBytes} bytes.` }
    }
    let parsed
    try {
      parsed = JSON.parse(trimmed)
    } catch (err) {
      return { ok: false, error: `JSON inválido: ${err && err.message ? err.message : 'error de sintaxis'}` }
    }
    return validarYRepararBoceto(parsed)
  }

  function generarResumenEspacial(boceto) {
    const lineas = []
    lineas.push(
      `Boceto "${boceto.titulo}" (${boceto.id}, rev ${boceto.rev}, ${boceto.viewport} ${boceto.grid[0]}x${boceto.grid[1]}):`,
    )
    const orden = boceto.pantallas.map((p, idx) => `${idx + 1}. ${p.nombre} (${p.id})`).join(' → ')
    lineas.push(`Orden de pantallas: ${orden}`)
    for (const p of boceto.pantallas) {
      if (p.el.length === 0) {
        lineas.push(`- ${p.nombre} (${p.id}): vacía`)
        continue
      }
      const desc = p.el
        .map((e) => {
          const etiqueta = e.texto ? `"${e.texto.replace(/\n/g, ' ')}"` : ''
          const estiloPartes = []
          if (e.color) estiloPartes.push(e.color)
          if (e.relleno) estiloPartes.push(e.relleno)
          if (e.tam) estiloPartes.push(e.tam)
          if (e.negrita) estiloPartes.push('negrita')
          const estilo = estiloPartes.length > 0 ? ` [${estiloPartes.join(' ')}]` : ''
          const dentro = e.padre ? ` en ${e.padre}` : ''
          const ir = e.ir ? ` → ${e.ir}` : ''
          const nota = e.nota ? ` nota:"${e.nota.replace(/\n/g, ' ')}"` : ''
          return `${e.tipo}#${e.id}${etiqueta ? ' ' + etiqueta : ''}${estilo} (${e.x},${e.y} ${e.w}x${e.h}${dentro}${ir}${nota})`
        })
        .join('; ')
      lineas.push(`- ${p.nombre} (${p.id}): ${desc}`)
    }
    if (boceto.flujo && boceto.flujo.length > 0) {
      const fDesc = boceto.flujo
        .map((f) => `${f.de} → ${f.a}${f.texto ? ` (${f.texto})` : ''}`)
        .join('; ')
      lineas.push(`Flujo: ${fDesc}`)
    }
    return lineas.join('\n')
  }

  function calcularDiffBoceto(anterior, actual) {
    if (!anterior || !actual) return []
    const cambios = []
    const prevMap = new Map(anterior.pantallas.map((p) => [p.id, p]))
    const currMap = new Map(actual.pantallas.map((p) => [p.id, p]))

    for (const p of actual.pantallas) {
      const prevP = prevMap.get(p.id)
      if (!prevP) {
        cambios.push(`+ pantalla ${p.id} ("${p.nombre}", ${p.el.length} elementos)`)
        continue
      }
      if (prevP.nombre !== p.nombre) {
        cambios.push(`renombrada pantalla ${p.id}: "${prevP.nombre}" → "${p.nombre}"`)
      }
      const prevEls = new Map(prevP.el.map((e) => [e.id, e]))
      const currEls = new Map(p.el.map((e) => [e.id, e]))
      for (const e of p.el) {
        const pe = prevEls.get(e.id)
        if (!pe) {
          cambios.push(`+ ${p.id}.${e.id} (${e.tipo} "${e.texto}" en ${e.x},${e.y} ${e.w}x${e.h})`)
          continue
        }
        if (pe.x !== e.x || pe.y !== e.y) {
          cambios.push(`movido ${p.id}.${e.id} (${pe.x},${pe.y})→(${e.x},${e.y})`)
        }
        if (pe.w !== e.w || pe.h !== e.h) {
          cambios.push(`redimensionado ${p.id}.${e.id} ${pe.w}x${pe.h}→${e.w}x${e.h}`)
        }
        if (pe.texto !== e.texto) {
          cambios.push(`texto ${p.id}.${e.id} "${pe.texto}"→"${e.texto}"`)
        }
        if (pe.color !== e.color || pe.relleno !== e.relleno) {
          cambios.push(`estilo ${p.id}.${e.id} ${pe.color || 'def'}/${pe.relleno || 'suave'}→${e.color || 'def'}/${e.relleno || 'suave'}`)
        }
        if (pe.tam !== e.tam || pe.alin !== e.alin || pe.negrita !== e.negrita) {
          cambios.push(`tipografía ${p.id}.${e.id}`)
        }
        if (pe.ir !== e.ir) {
          cambios.push(`navegación ${p.id}.${e.id} ${pe.ir || '-'}→${e.ir || '-'}`)
        }
        if (pe.nota !== e.nota) {
          cambios.push(`nota ${p.id}.${e.id}`)
        }
      }
      for (const pe of prevP.el) {
        if (!currEls.has(pe.id)) {
          cambios.push(`- ${p.id}.${pe.id} (${pe.tipo})`)
        }
      }
    }
    for (const prevP of anterior.pantallas) {
      if (!currMap.has(prevP.id)) {
        cambios.push(`- pantalla ${prevP.id} ("${prevP.nombre}")`)
      }
    }
    return cambios
  }

  function serializarParaPrompt(boceto, anterior) {
    const validado = validarYRepararBoceto(boceto)
    const limpio = validado.ok ? validado.boceto : boceto
    const partes = [generarResumenEspacial(limpio)]
    if (anterior) {
      const diffs = calcularDiffBoceto(anterior, limpio)
      if (diffs.length > 0) {
        partes.push(`Cambios respecto a rev ${anterior.rev}: ${diffs.join('; ')}`)
      }
    }
    partes.push('```boceto\n' + JSON.stringify(limpio) + '\n```')
    return partes.join('\n\n')
  }

  const PLANTILLAS = Object.freeze([
    {
      id: 'login-movil',
      nombre: 'Login móvil',
      descripcion: 'Acceso + Inicio con tarjetas',
      crear() {
        return validarYRepararBoceto({
          v: 1,
          id: idCorto('b'),
          rev: 1,
          autor: 'usuario',
          titulo: 'Login móvil',
          viewport: 'movil',
          grid: [24, 48],
          pantallas: [
            {
              id: 'p1',
              nombre: 'Login',
              el: [
                { id: 'a1', tipo: 'avatar', x: 9, y: 4, w: 6, h: 6, texto: 'APP', color: 'azul', relleno: 'solido' },
                { id: 't1', tipo: 'texto', x: 3, y: 11, w: 18, h: 3, texto: 'Bienvenido', tam: 'lg', alin: 'centro', negrita: true, color: 'neutro' },
                { id: 'i1', tipo: 'input', x: 2, y: 16, w: 20, h: 3, texto: 'correo@ejemplo.cl' },
                { id: 'i2', tipo: 'input', x: 2, y: 21, w: 20, h: 3, texto: '••••••••' },
                { id: 'b1', tipo: 'boton', x: 2, y: 27, w: 20, h: 3, texto: 'Ingresar', color: 'azul', relleno: 'solido', ir: 'p2', nota: 'Validar correo y abrir Inicio' },
                { id: 'b2', tipo: 'boton', x: 2, y: 32, w: 20, h: 3, texto: 'Crear cuenta', color: 'neutro', relleno: 'borde' },
              ],
            },
            {
              id: 'p2',
              nombre: 'Inicio',
              el: [
                { id: 'h1', tipo: 'header', x: 0, y: 0, w: 24, h: 3, texto: 'Mi Panel', color: 'azul', ir: 'p1' },
                { id: 'k1', tipo: 'tarjeta', x: 2, y: 5, w: 9, h: 7, texto: 'Activos\n12', color: 'verde', negrita: true },
                { id: 'k2', tipo: 'tarjeta', x: 13, y: 5, w: 9, h: 7, texto: 'Alertas\n2', color: 'ambar', negrita: true },
                { id: 'l1', tipo: 'lista', x: 2, y: 14, w: 20, h: 16, texto: 'Actividad reciente\nSync completado\nNueva tarea', color: 'morado' },
              ],
            },
          ],
          flujo: [{ de: 'p1.b1', a: 'p2', texto: 'Login exitoso' }],
        }).boceto
      },
    },
    {
      id: 'dashboard-escritorio',
      nombre: 'Dashboard con sidebar',
      descripcion: 'Panel web de métricas y listado',
      crear() {
        return validarYRepararBoceto({
          v: 1,
          id: idCorto('b'),
          rev: 1,
          autor: 'usuario',
          titulo: 'Dashboard Web',
          viewport: 'escritorio',
          grid: [48, 28],
          pantallas: [
            {
              id: 'p1',
              nombre: 'Resumen',
              el: [
                { id: 's1', tipo: 'sidebar', x: 0, y: 0, w: 10, h: 28, texto: 'Menú\nInicio\nReportes\nAjustes', color: 'morado' },
                { id: 'h1', tipo: 'header', x: 10, y: 0, w: 38, h: 3, texto: 'Panel General', color: 'azul', negrita: true },
                { id: 'k1', tipo: 'tarjeta', x: 12, y: 5, w: 10, h: 5, texto: 'Ventas\n$420.000', color: 'verde', negrita: true },
                { id: 'k2', tipo: 'tarjeta', x: 24, y: 5, w: 10, h: 5, texto: 'Pendientes\n5', color: 'ambar', negrita: true },
                { id: 'k3', tipo: 'tarjeta', x: 36, y: 5, w: 10, h: 5, texto: 'Errores\n0', color: 'azul', negrita: true },
                { id: 'l1', tipo: 'lista', x: 12, y: 12, w: 34, h: 11, texto: 'Últimos movimientos\nPedido #104 — Completado\nPedido #105 — En ruta', color: 'neutro' },
                { id: 'b1', tipo: 'boton', x: 36, y: 24, w: 10, h: 3, texto: '+ Nuevo', color: 'azul', relleno: 'solido', nota: 'Abrir modal de creación' },
              ],
            },
          ],
          flujo: [],
        }).boceto
      },
    },
    {
      id: 'lista-detalle',
      nombre: 'Lista + Detalle',
      descripcion: 'Maestro-detalle móvil con acciones',
      crear() {
        return validarYRepararBoceto({
          v: 1,
          id: idCorto('b'),
          rev: 1,
          autor: 'usuario',
          titulo: 'Lista y Detalle',
          viewport: 'movil',
          grid: [24, 48],
          pantallas: [
            {
              id: 'p1',
              nombre: 'Listado',
              el: [
                { id: 'h1', tipo: 'header', x: 0, y: 0, w: 24, h: 3, texto: 'Elementos', color: 'azul' },
                { id: 'i1', tipo: 'input', x: 2, y: 5, w: 20, h: 3, texto: 'Buscar...' },
                { id: 'l1', tipo: 'lista', x: 2, y: 10, w: 20, h: 26, texto: 'Elemento A\nElemento B\nElemento C', color: 'morado', ir: 'p2' },
                { id: 'b1', tipo: 'boton', x: 15, y: 40, w: 7, h: 4, texto: '+ Nuevo', color: 'verde', relleno: 'solido', ir: 'p2' },
              ],
            },
            {
              id: 'p2',
              nombre: 'Detalle',
              el: [
                { id: 'h2', tipo: 'header', x: 0, y: 0, w: 24, h: 3, texto: '← Detalle', color: 'azul', ir: 'p1' },
                { id: 't1', tipo: 'tarjeta', x: 2, y: 5, w: 20, h: 16, texto: 'Resumen del ítem\nEstado: Activo', color: 'cian', nota: 'Mostrar campos editables' },
                { id: 'b2', tipo: 'boton', x: 2, y: 24, w: 9, h: 3, texto: 'Guardar', color: 'azul', relleno: 'solido' },
                { id: 'b3', tipo: 'boton', x: 13, y: 24, w: 9, h: 3, texto: 'Eliminar', color: 'rojo', relleno: 'borde' },
              ],
            },
          ],
          flujo: [{ de: 'p1.l1', a: 'p2', texto: 'Ver detalle' }],
        }).boceto
      },
    },
    {
      id: 'formulario-movil',
      nombre: 'Formulario móvil',
      descripcion: 'Campos validados y confirmación',
      crear() {
        return validarYRepararBoceto({
          v: 1,
          id: idCorto('b'),
          rev: 1,
          autor: 'usuario',
          titulo: 'Formulario',
          viewport: 'movil',
          grid: [24, 48],
          pantallas: [
            {
              id: 'p1',
              nombre: 'Registro',
              el: [
                { id: 'h1', tipo: 'header', x: 0, y: 0, w: 24, h: 3, texto: 'Nuevo Registro', color: 'azul' },
                { id: 'c1', tipo: 'contenedor', x: 1, y: 5, w: 22, h: 24, texto: 'Datos principales' },
                { id: 'i1', tipo: 'input', x: 2, y: 8, w: 20, h: 3, texto: 'Nombre completo' },
                { id: 'i2', tipo: 'input', x: 2, y: 13, w: 20, h: 3, texto: 'Teléfono / Correo' },
                { id: 'i3', tipo: 'input', x: 2, y: 18, w: 20, h: 3, texto: 'Observaciones' },
                { id: 't1', tipo: 'tarjeta', x: 2, y: 23, w: 20, h: 4, texto: 'Revisa los datos antes de guardar', color: 'ambar', nota: 'Banner de validación' },
                { id: 'b1', tipo: 'boton', x: 13, y: 32, w: 9, h: 3, texto: 'Guardar', color: 'verde', relleno: 'solido' },
                { id: 'b2', tipo: 'boton', x: 2, y: 32, w: 9, h: 3, texto: 'Cancelar', color: 'neutro', relleno: 'borde' },
              ],
            },
          ],
          flujo: [],
        }).boceto
      },
    },
  ])

  const api = {
    PRESETS,
    TIPOS,
    COLORES,
    RELLENOS,
    TAMANOS_TEXTO,
    ALINEACIONES,
    PLANTILLAS,
    LIMITES,
    crearBocetoVacio,
    calcularPadres,
    validarYRepararBoceto,
    parseBoceto,
    generarResumenEspacial,
    calcularDiffBoceto,
    serializarParaPrompt,
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
  root.HermesBocetosDsl = api
})(typeof globalThis !== 'undefined' ? globalThis : window)
