// Hermes Bocetos — Catálogo local versionado (opción C).
// Módulo puro, sin DOM y sin red: guarda por sesión (chat) un catálogo de diseños
// identificados por id local, con revisiones inmutables por id+rev, borrador local
// que nunca se pisa con revisiones entrantes, principal fijada, recientes, favoritas,
// origen/parentesco, lápidas de baja y vista (pantalla, geometría, base) por diseño.
// Funciona como <script> clásico (window.HermesBocetosCatalogo) y en Node (module.exports).
(function (root) {
  'use strict'

  const dsl = root.HermesBocetosDsl || (typeof require === 'function' ? require('./bocetos-dsl.js') : null)

  const VERSION = 1
  const PREFIJO = 'hb.catalogo.v1'
  const MAX_RECIENTES = 12
  const MAX_TITULO = 80
  const MAX_UNDO = 40
  const MAX_SESION = 128
  const MAX_ID = 32
  const IDS_PROHIBIDOS = new Set(['__proto__', 'constructor', 'prototype'])
  const RE_CONTROL = /[\u0000-\u001f\u007f]/

  function esObjeto(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v)
  }

  function hasOwn(obj, clave) {
    return Object.prototype.hasOwnProperty.call(obj, clave)
  }

  function clonar(v) {
    if (v === undefined) return undefined
    return JSON.parse(JSON.stringify(v))
  }

  function numero(v, def) {
    return typeof v === 'number' && Number.isFinite(v) ? v : def
  }

  function ahoraMs() {
    return Date.now()
  }

  function idCorto(prefijo) {
    const p = typeof prefijo === 'string' && prefijo ? prefijo : 'b'
    return `${p}-${Math.random().toString(36).slice(2, 8)}`
  }

  function canonical(valor) {
    if (valor === null || typeof valor !== 'object') {
      return JSON.stringify(valor === undefined ? null : valor)
    }
    if (Array.isArray(valor)) {
      return `[${valor.map(canonical).join(',')}]`
    }
    const claves = Object.keys(valor)
      .filter((k) => valor[k] !== undefined)
      .sort()
    return `{${claves.map((k) => `${JSON.stringify(k)}:${canonical(valor[k])}`).join(',')}}`
  }

  // Huella determinista de contenido (independiente del orden de claves).
  // Dos FNV/Murmur de 32 bits combinados: 64 bits en 16 hex, síncrono y sin dependencias.
  function hashTexto(texto) {
    let h1 = 0x811c9dc5
    let h2 = 0x9e3779b9
    for (let i = 0; i < texto.length; i += 1) {
      const c = texto.charCodeAt(i)
      h1 ^= c
      h1 = Math.imul(h1, 0x01000193) >>> 0
      h2 ^= (c + i) & 0xffff
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0
      h2 = (h2 ^ (h2 >>> 13)) >>> 0
    }
    return `h1:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
  }

  function hashBoceto(boceto) {
    return hashTexto(canonical(boceto))
  }

  // Huella del contenido editable: ignora metadatos de revisión (rev, base_rev, autor).
  // Sirve para reconocer el eco de una revisión enviada sin confundirla con el borrador.
  function hashContenido(boceto) {
    if (!esObjeto(boceto)) return hashBoceto(boceto)
    const copia = clonar(boceto)
    delete copia.rev
    delete copia.base_rev
    delete copia.autor
    return hashBoceto(copia)
  }

  function validarSesionId(sid) {
    if (typeof sid !== 'string') {
      return { ok: false, codigo: 'sin-sesion', error: 'Se requiere una sesión (chat) confirmada.' }
    }
    if (!sid || sid.trim() !== sid || sid.length > MAX_SESION || RE_CONTROL.test(sid)) {
      return { ok: false, codigo: 'sin-sesion', error: 'Identificador de sesión vacío o no válido.' }
    }
    return { ok: true }
  }

  function normalizarId(id) {
    if (typeof id !== 'string') return null
    const limpio = id.trim()
    if (!limpio || limpio !== id || limpio.length > MAX_ID || RE_CONTROL.test(limpio)) return null
    if (IDS_PROHIBIDOS.has(limpio)) return null
    return limpio
  }

  function claveSesion(sid) {
    return `${PREFIJO}:s:${encodeURIComponent(sid)}`
  }

  function claveCuarentena(sid) {
    return `${PREFIJO}:corrupto:${encodeURIComponent(sid)}`
  }

  function crearAlmacenLocal() {
    return {
      leer(clave) {
        try {
          return root.localStorage ? root.localStorage.getItem(clave) : null
        } catch (e) {
          return null
        }
      },
      escribir(clave, texto) {
        try {
          root.localStorage.setItem(clave, texto)
        } catch (e) {
          const err = new Error('No se pudo guardar el catálogo: almacenamiento lleno o bloqueado.')
          const cuota =
            e &&
            (e.name === 'QuotaExceededError' ||
              e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
              e.code === 22 ||
              e.code === 1014)
          err.codigo = cuota ? 'cuota' : 'almacen'
          throw err
        }
      },
      eliminar(clave) {
        try {
          if (root.localStorage) root.localStorage.removeItem(clave)
        } catch (e) {
          // sin almacenamiento disponible
        }
      },
    }
  }

  function sesionVacia(sid, ts) {
    return {
      v: VERSION,
      sesionId: sid,
      creado: ts,
      actualizado: ts,
      principalId: null,
      activoId: null,
      recientes: [],
      disenos: {},
      eliminados: {},
    }
  }

  function normalizarSesion(cruda, sid, ts) {
    if (!esObjeto(cruda) || cruda.v !== VERSION || cruda.sesionId !== sid) return null
    const s = sesionVacia(sid, ts)
    s.creado = numero(cruda.creado, ts)
    s.actualizado = numero(cruda.actualizado, ts)
    s.principalId = typeof cruda.principalId === 'string' ? cruda.principalId : null
    s.activoId = typeof cruda.activoId === 'string' ? cruda.activoId : null
    s.recientes = Array.isArray(cruda.recientes)
      ? cruda.recientes.filter((x) => typeof x === 'string')
      : []
    s.disenos = esObjeto(cruda.disenos) ? cruda.disenos : {}
    s.eliminados = esObjeto(cruda.eliminados) ? cruda.eliminados : {}
    if (s.principalId && !hasOwn(s.disenos, s.principalId)) s.principalId = null
    if (s.activoId && !hasOwn(s.disenos, s.activoId)) s.activoId = s.principalId
    s.recientes = s.recientes.filter((id) => hasOwn(s.disenos, id))
    return s
  }

  function serializarSesion(sesion) {
    const disenos = {}
    for (const id of Object.keys(sesion.disenos)) {
      const d = sesion.disenos[id]
      disenos[id] = {
        id: d.id,
        titulo: d.titulo,
        favorita: d.favorita === true,
        creado: d.creado,
        actualizado: d.actualizado,
        origen: d.origen,
        revs: d.revs,
        ultimaRev: d.ultimaRev,
        borrador: d.borrador || null,
        conflicto: d.conflicto || null,
        base: d.base || null,
        pantallaIdx: d.pantallaIdx || 0,
        ref: d.ref || null,
      }
    }
    return {
      v: VERSION,
      sesionId: sesion.sesionId,
      creado: sesion.creado,
      actualizado: sesion.actualizado,
      principalId: sesion.principalId,
      activoId: sesion.activoId,
      recientes: sesion.recientes.slice(),
      disenos,
      eliminados: clonar(sesion.eliminados),
    }
  }

  function empujarReciente(sesion, id) {
    sesion.recientes = [id, ...sesion.recientes.filter((x) => x !== id)].slice(0, MAX_RECIENTES)
  }

  function actualDe(diseno) {
    if (diseno.borrador) {
      return {
        boceto: diseno.borrador.boceto,
        rev: diseno.borrador.rev,
        hash: diseno.borrador.hash,
        esBorrador: true,
        baseRev: diseno.borrador.baseRev,
      }
    }
    const snap = diseno.revs[String(diseno.ultimaRev)]
    return {
      boceto: snap.boceto,
      rev: diseno.ultimaRev,
      hash: snap.hash,
      esBorrador: false,
      baseRev: diseno.ultimaRev,
    }
  }

  function estadoDeDiseno(diseno) {
    if (diseno.conflicto) return 'conflicto'
    return diseno.borrador ? 'borrador' : 'limpio'
  }

  function resumenConflicto(conf) {
    if (!conf) return null
    return {
      rev: conf.rev,
      hashEntrante: conf.hashEntrante,
      hashLocal: conf.hashLocal,
      ts: conf.ts,
      origen: conf.origen || 'chat',
    }
  }

  function contarVersiones(diseno) {
    return Object.keys(diseno.revs).length
  }

  function leerJsonSeguro(almacen, clave) {
    let raw = null
    try {
      raw = almacen.leer(clave)
    } catch (e) {
      return null
    }
    if (raw === null || raw === undefined || raw === '') return null
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw
    } catch (e) {
      return null
    }
  }

  // --- Lectura del legado (borrador_v1 / estado_v1 / handoff_v1) sin escribir nada ---
  function normalizarEstadoLegado(parsed, dslMod) {
    if (!esObjeto(parsed)) return null
    let bocetoCrudo = parsed.boceto
    let baseCruda = parsed.base
    if (!bocetoCrudo && parsed.v === 1 && Array.isArray(parsed.pantallas)) {
      bocetoCrudo = parsed
      baseCruda = null
    }
    if (!bocetoCrudo) return null
    const valid = dslMod.validarYRepararBoceto(bocetoCrudo)
    if (!valid.ok) return null
    let base = null
    if (baseCruda) {
      const vb = dslMod.validarYRepararBoceto(baseCruda)
      if (vb.ok) base = vb.boceto
    }
    const pantallaIdx = Number.isInteger(parsed.pantallaIdx) && parsed.pantallaIdx >= 0 ? parsed.pantallaIdx : 0
    const ref = esObjeto(parsed.ref) ? parsed.ref : null
    const ts = Number.isFinite(Number(parsed.ts)) ? Number(parsed.ts) : 0
    return { boceto: valid.boceto, base, pantallaIdx, ref, ts }
  }

  function leerLegadoDeAlmacen(almacen, extId) {
    if (!dsl) return { ok: false, codigo: 'sin-dsl', error: 'Falta HermesBocetosDsl.' }
    if (!almacen || typeof almacen.leer !== 'function') {
      return { ok: false, codigo: 'almacen-invalido', error: 'Almacén no válido.' }
    }
    const id = typeof extId === 'string' && extId ? extId : 'hermes-bocetos'
    const ns = leerJsonSeguro(almacen, `hermes.ext.storage.${encodeURIComponent(id)}`)
    const estados = []
    const legados = []
    if (esObjeto(ns)) {
      if (ns.estado_v1) estados.push(ns.estado_v1)
      if (ns.handoff_v1) estados.push(ns.handoff_v1)
      if (ns.borrador_v1) legados.push(ns.borrador_v1)
    }
    const directoEstado = leerJsonSeguro(almacen, `hermes_ext:${id}:estado_v1`)
    if (directoEstado) estados.push(directoEstado)
    const directoHandoff = leerJsonSeguro(almacen, `hermes_ext:${id}:handoff_v1`)
    if (directoHandoff) estados.push(directoHandoff)
    const directoBorrador = leerJsonSeguro(almacen, `hermes_ext:${id}:borrador_v1`)
    if (directoBorrador) legados.push(directoBorrador)

    const candidatos = []
    for (const e of estados) {
      const parsed = typeof e === 'string' ? leerJsonSeguro({ leer: () => e }, 'x') : e
      const norm = normalizarEstadoLegado(parsed, dsl)
      if (norm) candidatos.push(norm)
    }
    for (const l of legados) {
      const parsed = typeof l === 'string' ? leerJsonSeguro({ leer: () => l }, 'x') : l
      const norm = normalizarEstadoLegado(parsed, dsl)
      if (norm) candidatos.push(norm)
    }
    if (candidatos.length === 0) return { ok: false, codigo: 'sin-legado' }
    candidatos.sort((a, b) => (b.ts || 0) - (a.ts || 0))
    const mejor = candidatos[0]
    return {
      ok: true,
      legado: {
        boceto: mejor.boceto,
        base: mejor.base,
        pantallaIdx: mejor.pantallaIdx,
        ref: mejor.ref,
        ts: mejor.ts,
      },
    }
  }

  function crearCatalogo(opciones) {
    if (!dsl) throw new Error('HermesBocetosCatalogo requiere HermesBocetosDsl.')
    const opts = opciones || {}
    const almacen = opts.almacen || crearAlmacenLocal()
    const reloj = typeof opts.ahora === 'function' ? opts.ahora : ahoraMs
    const generarIdBase = typeof opts.generarId === 'function' ? opts.generarId : idCorto
    const memoria = new Map()
    const pendientes = new Map()
    const recuperadas = new Set()

    function cargarSesion(sid) {
      const v = validarSesionId(sid)
      if (!v.ok) return v
      if (memoria.has(sid)) return { ok: true, sesion: memoria.get(sid) }
      const clave = claveSesion(sid)
      const ts = reloj()
      let cruda = null
      try {
        cruda = almacen.leer(clave)
      } catch (e) {
        return { ok: false, codigo: 'almacen', error: e && e.message ? e.message : 'No se pudo leer el almacén.' }
      }
      if (cruda === null || cruda === undefined || cruda === '') {
        const s = sesionVacia(sid, ts)
        memoria.set(sid, s)
        return { ok: true, sesion: s, nueva: true }
      }
      let parsed = null
      try {
        parsed = typeof cruda === 'string' ? JSON.parse(cruda) : cruda
      } catch (e) {
        parsed = null
      }
      const norm = normalizarSesion(parsed, sid, ts)
      if (!norm) {
        const claveQ = claveCuarentena(sid)
        let ya = null
        try {
          ya = almacen.leer(claveQ)
        } catch (e) {
          ya = null
        }
        if (ya === null || ya === undefined || ya === '') {
          try {
            almacen.escribir(claveQ, typeof cruda === 'string' ? cruda : JSON.stringify(cruda))
          } catch (e) {
            return {
              ok: false,
              codigo: 'catalogo-corrupto',
              error: 'El catálogo local está corrupto y no se pudo poner en cuarentena; no se sobrescribe.',
            }
          }
        }
        const s = sesionVacia(sid, ts)
        memoria.set(sid, s)
        recuperadas.add(sid)
        return { ok: true, sesion: s, recuperado: true }
      }
      memoria.set(sid, norm)
      return { ok: true, sesion: norm }
    }

    function persistir(sid, sesion) {
      sesion.actualizado = reloj()
      const texto = JSON.stringify(serializarSesion(sesion))
      try {
        almacen.escribir(claveSesion(sid), texto)
        pendientes.delete(sid)
        return { ok: true }
      } catch (e) {
        const codigo = e && (e.codigo === 'cuota' || e.name === 'QuotaExceededError') ? 'cuota' : 'almacen'
        const error = e && e.message ? e.message : 'No se pudo guardar el catálogo.'
        pendientes.set(sid, { codigo, error })
        return { ok: false, codigo, error }
      }
    }

    function cerrar(sid, sesion, datos) {
      const p = persistir(sid, sesion)
      if (p.ok) return Object.assign({ ok: true, persistido: true }, datos)
      return Object.assign(
        { ok: false, codigo: p.codigo, error: p.error, persistido: false, enMemoria: true },
        datos,
      )
    }

    function generarIdUnico(sesion) {
      const libre = (id) => !hasOwn(sesion.disenos, id) && !hasOwn(sesion.eliminados, id)
      let ultimo = ''
      for (let i = 0; i < 20; i += 1) {
        let id = generarIdBase('b')
        if (typeof id !== 'string' || !id.trim()) id = idCorto('b')
        id = id.trim().slice(0, MAX_ID)
        if (!id || IDS_PROHIBIDOS.has(id)) continue
        ultimo = id
        if (libre(id)) return id
      }
      if (ultimo) {
        const base = ultimo.slice(0, MAX_ID - 5)
        for (let k = 1; k < 1000; k += 1) {
          const cand = `${base}-${k}`
          if (libre(cand)) return cand
        }
      }
      for (let i = 0; i < 100; i += 1) {
        const cand = `b-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 6)}`
        if (libre(cand)) return cand
      }
      throw new Error('No se pudo generar un identificador único para el boceto.')
    }

    function disenoNuevo(sesion, params) {
      const ts = params.ts
      const nuevoId = generarIdUnico(sesion)
      const copia = clonar(params.bocetoFuente)
      copia.id = nuevoId
      copia.rev = 1
      copia.base_rev = 0
      copia.autor = 'usuario'
      copia.titulo = params.titulo
      const valid = dsl.validarYRepararBoceto(copia)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
      const b = valid.boceto
      const hash = hashBoceto(b)
      let ref = null
      if (params.refFuente && esObjeto(params.refFuente)) {
        ref = clonar(params.refFuente)
        ref.id = b.id
        ref.rev = 1
      }
      const maxPantalla = Math.max(0, b.pantallas.length - 1)
      const pantallaIdx = Math.max(0, Math.min(Number.isInteger(params.pantallaIdxFuente) ? params.pantallaIdxFuente : 0, maxPantalla))
      const diseno = {
        id: b.id,
        titulo: b.titulo,
        favorita: false,
        creado: ts,
        actualizado: ts,
        origen: {
          tipo: params.tipo,
          de: params.idFuente ? { id: params.idFuente, rev: params.revFuente } : null,
          sesion: sesion.sesionId,
          ts,
        },
        revs: {
          '1': {
            rev: 1,
            hash,
            boceto: b,
            ts,
            origen: params.tipo === 'legado-recuperado' ? 'legado' : 'local',
            base_rev: 0,
          },
        },
        ultimaRev: 1,
        borrador: null,
        conflicto: null,
        base: null,
        pantallaIdx,
        ref,
      }
      sesion.disenos[b.id] = diseno
      if (!sesion.principalId) sesion.principalId = b.id
      empujarReciente(sesion, b.id)
      if (params.activar !== false) sesion.activoId = b.id
      return { ok: true, diseno, id: b.id, hash }
    }

    function exigirDiseno(sesion, idCrudo) {
      const id = normalizarId(idCrudo)
      if (!id) return { ok: false, codigo: 'id-invalido', error: 'Identificador de boceto no válido.' }
      if (hasOwn(sesion.eliminados, id)) return { ok: false, codigo: 'eliminado', error: 'El boceto fue eliminado.' }
      if (!hasOwn(sesion.disenos, id)) return { ok: false, codigo: 'no-existe', error: 'El boceto no existe en esta sesión.' }
      return { ok: true, id, diseno: sesion.disenos[id] }
    }

    // --- Revisiones entrantes -------------------------------------------------
    function registrarRevision(sid, bocetoCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const valid = dsl.validarYRepararBoceto(bocetoCrudo)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error || 'Boceto inválido.' }
      const b = valid.boceto
      const id = normalizarId(b.id)
      if (!id) return { ok: false, codigo: 'id-invalido', error: 'Identificador de boceto no válido.' }
      b.id = id
      const rev = Number(b.rev)
      if (!Number.isInteger(rev) || rev < 1) return { ok: false, codigo: 'rev-invalida', error: 'Revisión no válida.' }
      const o = opciones || {}
      const ts = reloj()
      const hash = hashBoceto(b)
      if (hasOwn(sesion.eliminados, id)) return { ok: true, accion: 'ignorado-eliminado', id, rev }

      if (!hasOwn(sesion.disenos, id)) {
        const diseno = {
          id,
          titulo: b.titulo,
          favorita: false,
          creado: ts,
          actualizado: ts,
          origen: {
            tipo: 'chat',
            de: null,
            sesion: sid,
            ts,
            mensaje: o.mensaje && typeof o.mensaje === 'object' ? clonar(o.mensaje) : null,
          },
          revs: { [String(rev)]: { rev, hash, boceto: b, ts, origen: 'chat' } },
          ultimaRev: rev,
          borrador: null,
          conflicto: null,
          base: null,
          pantallaIdx: 0,
          ref: null,
        }
        sesion.disenos[id] = diseno
        if (!sesion.principalId) sesion.principalId = id
        empujarReciente(sesion, id)
        return cerrar(sid, sesion, { accion: 'creada', id, rev })
      }

      const diseno = sesion.disenos[id]
      const claveRev = String(rev)
      if (hasOwn(diseno.revs, claveRev)) {
        const existente = diseno.revs[claveRev]
        if (existente.hash === hash) {
          return { ok: true, accion: 'sin-cambios', id, rev, hash }
        }
        const conflicto = {
          rev,
          hashEntrante: hash,
          hashLocal: existente.hash,
          ts,
          origen: 'chat',
          boceto: b,
        }
        diseno.conflicto = conflicto
        diseno.actualizado = ts
        return cerrar(sid, sesion, { accion: 'conflicto', id, rev, conflicto: resumenConflicto(conflicto) })
      }
      if (rev > diseno.ultimaRev) {
        diseno.revs[claveRev] = { rev, hash, boceto: b, ts, origen: 'chat' }
        diseno.ultimaRev = rev
        // Si el contenido entrante es exactamente el borrador local (eco de una
        // revisión enviada), el borrador deja de estar pendiente. Si difiere,
        // el borrador se conserva intacto.
        if (diseno.borrador && hashContenido(diseno.borrador.boceto) === hashContenido(b)) {
          diseno.borrador = null
          diseno.titulo = b.titulo
        }
        diseno.actualizado = ts
        return cerrar(sid, sesion, { accion: 'revision-nueva', id, rev, hash })
      }
      // Revisión histórica que llega tarde: se conserva sin tocar actual ni borrador.
      diseno.revs[claveRev] = { rev, hash, boceto: b, ts, origen: 'chat' }
      diseno.actualizado = ts
      return cerrar(sid, sesion, { accion: 'revision-historica', id, rev, hash })
    }

    // --- Lectura --------------------------------------------------------------
    function obtener(sid, idCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const o = opciones || {}
      if (o.rev !== undefined && o.rev !== null) {
        const rv = Math.round(Number(o.rev))
        const snap = diseno.revs[String(rv)]
        if (!snap) return { ok: false, codigo: 'rev-no-existe', error: 'La revisión solicitada no existe.' }
        const refCompatible =
          diseno.ref && esObjeto(diseno.ref) && diseno.ref.id === id && Number(diseno.ref.rev) === rv
            ? clonar(diseno.ref)
            : null
        const baseCompatible = diseno.base && Number(diseno.base.rev) === rv ? clonar(diseno.base) : null
        return {
          ok: true,
          id,
          rev: rv,
          soloLectura: true,
          estado: 'historico',
          borrador: false,
          pendienteRevision: false,
          boceto: clonar(snap.boceto),
          hash: snap.hash,
          origen: clonar(diseno.origen),
          favorita: diseno.favorita === true,
          esPrincipal: sesion.principalId === id,
          esActivo: sesion.activoId === id,
          esUltima: rv === diseno.ultimaRev,
          baseRev: diseno.borrador ? diseno.borrador.baseRev : diseno.ultimaRev,
          versiones: contarVersiones(diseno),
          vista: { pantallaIdx: 0, ref: refCompatible, base: baseCompatible },
        }
      }
      const act = actualDe(diseno)
      return {
        ok: true,
        id,
        rev: act.rev,
        soloLectura: false,
        estado: estadoDeDiseno(diseno),
        borrador: act.esBorrador,
        pendienteRevision: act.esBorrador && act.baseRev < diseno.ultimaRev,
        boceto: clonar(act.boceto),
        hash: act.hash,
        baseRev: act.baseRev,
        origen: clonar(diseno.origen),
        favorita: diseno.favorita === true,
        esPrincipal: sesion.principalId === id,
        esActivo: sesion.activoId === id,
        versiones: contarVersiones(diseno),
        vista: {
          pantallaIdx: diseno.pantallaIdx || 0,
          ref: diseno.ref ? clonar(diseno.ref) : null,
          base: diseno.base ? clonar(diseno.base) : null,
        },
      }
    }

    function versiones(sid, idCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const ex = exigirDiseno(s.sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const lista = Object.keys(diseno.revs)
        .map((k) => diseno.revs[k])
        .sort((a, b) => b.rev - a.rev)
        .map((r) => ({
          rev: r.rev,
          hash: r.hash,
          ts: r.ts,
          origen: r.origen || 'chat',
          esActual: r.rev === diseno.ultimaRev,
        }))
      return { ok: true, id, ultimaRev: diseno.ultimaRev, versiones: lista }
    }

    function listar(sid) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ids = Object.keys(sesion.disenos)
      const item = (id) => {
        const d = sesion.disenos[id]
        const act = actualDe(d)
        const boceto = act.boceto
        return {
          id,
          titulo: d.titulo,
          rev: act.rev,
          ultimaRev: d.ultimaRev,
          base_rev: Number.isFinite(Number(boceto.base_rev)) ? Number(boceto.base_rev) : 0,
          origen: clonar(d.origen),
          parentesco: d.origen && d.origen.de ? { id: d.origen.de.id, rev: d.origen.de.rev } : null,
          favorita: d.favorita === true,
          estado: estadoDeDiseno(d),
          esPrincipal: sesion.principalId === id,
          esActivo: sesion.activoId === id,
          borrador: act.esBorrador,
          pendienteRevision: act.esBorrador && act.baseRev < d.ultimaRev,
          conflicto: resumenConflicto(d.conflicto),
          pantallas: Array.isArray(boceto.pantallas) ? boceto.pantallas.length : 0,
          viewport: boceto.viewport,
          versiones: contarVersiones(d),
          actualizado: d.actualizado,
          creado: d.creado,
        }
      }
      const vistas = new Set()
      const orden = []
      const agregar = (id) => {
        if (!hasOwn(sesion.disenos, id) || vistas.has(id)) return
        vistas.add(id)
        orden.push(id)
      }
      if (sesion.principalId) agregar(sesion.principalId)
      const favoritas = ids
        .filter((id) => sesion.disenos[id].favorita === true && !vistas.has(id))
        .sort((a, b) => (sesion.disenos[b].actualizado || 0) - (sesion.disenos[a].actualizado || 0))
      for (const id of favoritas) agregar(id)
      for (const id of sesion.recientes) agregar(id)
      const resto = ids
        .filter((id) => !vistas.has(id))
        .sort((a, b) => (sesion.disenos[b].actualizado || 0) - (sesion.disenos[a].actualizado || 0))
      for (const id of resto) agregar(id)
      const todos = orden.map(item)
      return {
        ok: true,
        principalId: sesion.principalId,
        activoId: sesion.activoId,
        recientes: sesion.recientes.filter((id) => hasOwn(sesion.disenos, id)),
        todos,
        total: todos.length,
        recuperado: recuperadas.has(sid),
      }
    }

    // --- Borrador local -------------------------------------------------------
    function guardarBorrador(sid, idCrudo, bocetoCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const valid = dsl.validarYRepararBoceto(bocetoCrudo)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error || 'Boceto inválido.' }
      const b = valid.boceto
      if (b.id !== id) return { ok: false, codigo: 'id-no-coincide', error: 'El boceto no coincide con el diseño abierto.' }
      const o = opciones || {}
      const baseRev = Number.isFinite(Number(o.baseRev))
        ? Math.max(0, Math.min(9999, Math.round(Number(o.baseRev))))
        : diseno.ultimaRev
      const hash = hashBoceto(b)
      const ts = reloj()
      const ultima = diseno.revs[String(diseno.ultimaRev)]
      if (baseRev >= diseno.ultimaRev && ultima && hash === ultima.hash) {
        const tenia = diseno.borrador !== null
        diseno.borrador = null
        diseno.titulo = b.titulo
        if (!tenia) {
          return { ok: true, sinCambios: true, id, estado: estadoDeDiseno(diseno), borrador: false, hash, baseRev: diseno.ultimaRev }
        }
        diseno.actualizado = ts
        return cerrar(sid, sesion, {
          id,
          estado: estadoDeDiseno(diseno),
          borrador: false,
          hash,
          baseRev: diseno.ultimaRev,
        })
      }
      diseno.borrador = { boceto: b, hash, rev: b.rev, baseRev, ts }
      diseno.titulo = b.titulo
      diseno.actualizado = ts
      return cerrar(sid, sesion, { id, estado: estadoDeDiseno(diseno), borrador: true, hash, baseRev })
    }

    function renombrar(sid, idCrudo, tituloCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      if (typeof tituloCrudo !== 'string' || !tituloCrudo.trim()) {
        return { ok: false, codigo: 'titulo-vacio', error: 'El título no puede estar vacío.' }
      }
      const titulo = tituloCrudo.trim().slice(0, MAX_TITULO)
      const act = actualDe(diseno)
      if (diseno.titulo === titulo && act.boceto.titulo === titulo) {
        return { ok: true, sinCambios: true, id, titulo, estado: estadoDeDiseno(diseno) }
      }
      const copia = clonar(act.boceto)
      copia.titulo = titulo
      const valid = dsl.validarYRepararBoceto(copia)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
      const b = valid.boceto
      const hash = hashBoceto(b)
      const ts = reloj()
      const baseRev = act.esBorrador ? act.baseRev : diseno.ultimaRev
      const ultima = diseno.revs[String(diseno.ultimaRev)]
      diseno.titulo = titulo
      if (baseRev >= diseno.ultimaRev && ultima && hash === ultima.hash) {
        diseno.borrador = null
      } else {
        diseno.borrador = { boceto: b, hash, rev: b.rev, baseRev, ts }
      }
      diseno.actualizado = ts
      return cerrar(sid, sesion, { id, titulo, estado: estadoDeDiseno(diseno), baseRev })
    }

    function marcarFavorita(sid, idCrudo, valor) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const deseado = Boolean(valor)
      if (diseno.favorita === deseado) return { ok: true, sinCambios: true, id, favorita: deseado }
      diseno.favorita = deseado
      diseno.actualizado = reloj()
      return cerrar(sid, sesion, { id, favorita: deseado })
    }

    function alternarFavorita(sid, idCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const ex = exigirDiseno(s.sesion, idCrudo)
      if (!ex.ok) return ex
      return marcarFavorita(sid, idCrudo, !(ex.diseno.favorita === true))
    }

    function fijarPrincipal(sid, idCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      if (sesion.principalId === id) return { ok: true, sinCambios: true, principalId: id }
      sesion.principalId = id
      diseno.actualizado = reloj()
      return cerrar(sid, sesion, { principalId: id })
    }

    function marcarActivo(sid, idCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id } = ex
      sesion.activoId = id
      empujarReciente(sesion, id)
      return cerrar(sid, sesion, { activoId: id, recientes: sesion.recientes.slice() })
    }

    function guardarVista(sid, idCrudo, vista) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const v = vista || {}
      let cambio = false
      if (Number.isInteger(v.pantallaIdx) && v.pantallaIdx >= 0) {
        diseno.pantallaIdx = v.pantallaIdx
        cambio = true
      }
      if (hasOwn(v, 'ref')) {
        diseno.ref = v.ref && esObjeto(v.ref) ? clonar(v.ref) : null
        cambio = true
      }
      if (hasOwn(v, 'base')) {
        diseno.base = v.base && esObjeto(v.base) ? clonar(v.base) : null
        cambio = true
      }
      if (!cambio) return { ok: true, sinCambios: true, id }
      diseno.actualizado = reloj()
      return cerrar(sid, sesion, {
        id,
        vista: {
          pantallaIdx: diseno.pantallaIdx || 0,
          ref: diseno.ref ? clonar(diseno.ref) : null,
          base: diseno.base ? clonar(diseno.base) : null,
        },
      })
    }

    function crearEnBlanco(sid, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const o = opciones || {}
      const vp = dsl.PRESETS[o.viewport] ? o.viewport : 'movil'
      const ts = reloj()
      const id = generarIdUnico(sesion)
      let base
      try {
        base = dsl.crearBocetoVacio(vp)
      } catch (e) {
        return { ok: false, codigo: 'boceto-invalido', error: e && e.message ? e.message : 'No se pudo crear el boceto vacío.' }
      }
      base.id = id
      base.rev = 1
      base.base_rev = 0
      base.autor = 'usuario'
      base.titulo = (typeof o.titulo === 'string' && o.titulo.trim() ? o.titulo.trim() : 'Nuevo boceto').slice(0, MAX_TITULO)
      const valid = dsl.validarYRepararBoceto(base)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
      const b = valid.boceto
      const hash = hashBoceto(b)
      const diseno = {
        id,
        titulo: b.titulo,
        favorita: false,
        creado: ts,
        actualizado: ts,
        origen: { tipo: 'blanco', de: null, sesion: sid, ts },
        revs: { '1': { rev: 1, hash, boceto: b, ts, origen: 'local', base_rev: 0 } },
        ultimaRev: 1,
        borrador: null,
        conflicto: null,
        base: null,
        pantallaIdx: 0,
        ref: null,
      }
      sesion.disenos[id] = diseno
      if (!sesion.principalId) sesion.principalId = id
      empujarReciente(sesion, id)
      if (o.activar !== false) sesion.activoId = id
      return cerrar(sid, sesion, { accion: 'creada', id, rev: 1, hash })
    }

    function clonarDesde(sid, idFuenteCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idFuenteCrudo)
      if (!ex.ok) return ex
      const { id: idFuente, diseno: fuente } = ex
      const o = opciones || {}
      let bocetoFuente
      let revFuente
      if (o.rev !== undefined && o.rev !== null) {
        const rv = Math.round(Number(o.rev))
        const snap = fuente.revs[String(rv)]
        if (!snap) return { ok: false, codigo: 'rev-no-existe', error: 'La revisión solicitada no existe.' }
        bocetoFuente = snap.boceto
        revFuente = rv
      } else {
        const act = actualDe(fuente)
        bocetoFuente = act.boceto
        revFuente = act.rev
      }
      const tipo = o.tipo === 'duplicado' ? 'duplicado' : 'clon'
      const titulo = (
        typeof o.titulo === 'string' && o.titulo.trim()
          ? o.titulo.trim()
          : tipo === 'duplicado'
            ? `Copia de ${fuente.titulo}`
            : `${fuente.titulo} · alternativa`
      ).slice(0, MAX_TITULO)
      const ts = reloj()
      const r = disenoNuevo(sesion, {
        bocetoFuente,
        revFuente,
        idFuente,
        tituloFuente: fuente.titulo,
        tipo,
        titulo,
        activar: o.activar,
        refFuente: fuente.ref,
        pantallaIdxFuente: fuente.pantallaIdx,
        ts,
      })
      if (!r.ok) return r
      return cerrar(sid, sesion, {
        accion: tipo === 'duplicado' ? 'duplicado' : 'clonado',
        id: r.id,
        de: { id: idFuente, rev: revFuente },
      })
    }

    function clonarDesdePrincipal(sid, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      if (!sesion.principalId) {
        return { ok: false, codigo: 'sin-principal', error: 'La sesión todavía no tiene boceto principal.' }
      }
      const o = Object.assign({}, opciones || {}, { tipo: 'clon' })
      return clonarDesde(sid, sesion.principalId, o)
    }

    function duplicar(sid, idCrudo, opciones) {
      const o = Object.assign({}, opciones || {}, { tipo: 'duplicado' })
      return clonarDesde(sid, idCrudo, o)
    }

    function eliminar(sid, idCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const o = opciones || {}
      if (sesion.principalId === id) {
        return { ok: false, codigo: 'principal-protegida', error: 'La principal no se puede eliminar; fija otra principal primero.' }
      }
      if (o.confirmado !== true) {
        return { ok: false, codigo: 'confirmacion-requerida', error: 'La baja exige confirmación explícita.' }
      }
      if (o.tituloConfirmado !== undefined && String(o.tituloConfirmado) !== diseno.titulo) {
        return { ok: false, codigo: 'titulo-no-coincide', error: 'El título de confirmación no coincide.' }
      }
      const ts = reloj()
      const ultima = diseno.revs[String(diseno.ultimaRev)]
      sesion.eliminados[id] = {
        ts,
        titulo: diseno.titulo,
        ultimaRev: diseno.ultimaRev,
        hashUltima: ultima ? ultima.hash : null,
      }
      delete sesion.disenos[id]
      sesion.recientes = sesion.recientes.filter((x) => x !== id)
      if (sesion.activoId === id) sesion.activoId = sesion.principalId
      if (sesion.principalId && !hasOwn(sesion.disenos, sesion.principalId)) {
        const restantes = Object.keys(sesion.disenos)
        sesion.principalId = restantes.length ? restantes[0] : null
        if (!sesion.activoId) sesion.activoId = sesion.principalId
      }
      return cerrar(sid, sesion, { eliminado: id, activoId: sesion.activoId, principalId: sesion.principalId })
    }

    function resolverConflicto(sid, idCrudo, opciones) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const ex = exigirDiseno(sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const o = opciones || {}
      const decision = o.decision
      const conf = diseno.conflicto
      if (!conf) return { ok: false, codigo: 'sin-conflicto', error: 'No hay conflicto pendiente en este diseño.' }
      const ts = reloj()
      if (decision === 'local') {
        diseno.conflicto = null
        diseno.actualizado = ts
        return cerrar(sid, sesion, { decision: 'local', id, estado: estadoDeDiseno(diseno) })
      }
      if (decision === 'entrante') {
        if (!conf.boceto) return { ok: false, codigo: 'conflicto-sin-contenido', error: 'Falta el contenido entrante del conflicto.' }
        const valid = dsl.validarYRepararBoceto(conf.boceto)
        if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
        const resolvedor = clonar(valid.boceto)
        resolvedor.id = id
        resolvedor.rev = conf.rev
        diseno.revs[String(conf.rev)] = {
          rev: conf.rev,
          hash: hashBoceto(resolvedor),
          boceto: resolvedor,
          ts,
          origen: 'chat',
        }
        diseno.conflicto = null
        diseno.actualizado = ts
        return cerrar(sid, sesion, { decision: 'entrante', id, estado: estadoDeDiseno(diseno) })
      }
      if (decision === 'duplicar') {
        if (!conf.boceto) return { ok: false, codigo: 'conflicto-sin-contenido', error: 'Falta el contenido entrante del conflicto.' }
        const titulo = `Copia de ${diseno.titulo}`.slice(0, MAX_TITULO)
        const r = disenoNuevo(sesion, {
          bocetoFuente: conf.boceto,
          revFuente: conf.rev,
          idFuente: id,
          tituloFuente: diseno.titulo,
          tipo: 'duplicado',
          titulo,
          activar: false,
          refFuente: null,
          pantallaIdxFuente: 0,
          ts,
        })
        if (!r.ok) return r
        return cerrar(sid, sesion, { decision: 'duplicar', id: r.id, copiaId: r.id, estado: estadoDeDiseno(diseno) })
      }
      return { ok: false, codigo: 'decision-invalida', error: 'Decisión de conflicto no válida (local, entrante o duplicar).' }
    }

    function prepararEnvio(sid, idCrudo) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const ex = exigirDiseno(s.sesion, idCrudo)
      if (!ex.ok) return ex
      const { id, diseno } = ex
      const act = actualDe(diseno)
      const baseDoc = diseno.base && diseno.base.boceto ? clonar(diseno.base.boceto) : null
      let baseRev
      if (diseno.base && Number.isFinite(Number(diseno.base.rev))) baseRev = Math.round(Number(diseno.base.rev))
      else if (act.esBorrador) baseRev = act.baseRev
      else baseRev = diseno.ultimaRev
      const enviado = clonar(act.boceto)
      enviado.autor = 'usuario'
      enviado.base_rev = baseRev
      enviado.rev = Math.max((baseRev || 0) + 1, (diseno.ultimaRev || 1) + 1, Number(enviado.rev) || 1)
      return {
        ok: true,
        id,
        boceto: clonar(act.boceto),
        enviado,
        base: baseDoc,
        desactualizado: act.esBorrador && act.baseRev < diseno.ultimaRev,
      }
    }

    function migrarLegado(sid, legado) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      if (!legado || typeof legado !== 'object') {
        return { ok: false, codigo: 'legado-invalido', error: 'No hay estado legado que migrar.' }
      }
      const crudo = legado.boceto || legado
      const valid = dsl.validarYRepararBoceto(crudo)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
      const b = valid.boceto
      const id = normalizarId(b.id)
      if (!id) return { ok: false, codigo: 'id-invalido', error: 'Identificador de boceto no válido.' }
      b.id = id
      const ts = reloj()
      if (hasOwn(sesion.eliminados, id)) return { ok: true, accion: 'ignorado-eliminado', id }
      const hash = hashBoceto(b)

      if (hasOwn(sesion.disenos, id)) {
        const existente = sesion.disenos[id]
        const yaEsta =
          Object.keys(existente.revs).some((k) => existente.revs[k].hash === hash) ||
          (existente.borrador && existente.borrador.hash === hash)
        if (yaEsta) return { ok: true, accion: 'ya-existe', id }
        const titulo = `${existente.titulo} (recuperado)`.slice(0, MAX_TITULO)
        const r = disenoNuevo(sesion, {
          bocetoFuente: b,
          revFuente: b.rev,
          idFuente: id,
          tituloFuente: existente.titulo,
          tipo: 'legado-recuperado',
          titulo,
          activar: false,
          refFuente: null,
          pantallaIdxFuente: 0,
          ts,
        })
        if (!r.ok) return r
        return cerrar(sid, sesion, { accion: 'recuperada', id: r.id, origenId: id })
      }

      let ref = null
      if (legado.ref && esObjeto(legado.ref) && legado.ref.id === id && Number(legado.ref.rev) === Number(b.rev)) {
        ref = clonar(legado.ref)
      }
      let base = null
      if (legado.base && esObjeto(legado.base)) {
        // El legado guarda `base` como boceto suelto; también se acepta {rev, boceto}.
        const wrapper =
          legado.base.boceto && esObjeto(legado.base.boceto) ? legado.base : { boceto: legado.base }
        const vb = dsl.validarYRepararBoceto(wrapper.boceto)
        if (vb.ok) {
          const revBase = Number.isFinite(Number(wrapper.rev))
            ? Math.round(Number(wrapper.rev))
            : Number(vb.boceto.rev) || 0
          base = { rev: revBase, boceto: vb.boceto }
        }
      }
      const maxPantalla = Math.max(0, b.pantallas.length - 1)
      const pantallaIdx = Math.max(
        0,
        Math.min(Number.isInteger(legado.pantallaIdx) ? legado.pantallaIdx : 0, maxPantalla),
      )
      const diseno = {
        id,
        titulo: b.titulo,
        favorita: false,
        creado: ts,
        actualizado: ts,
        origen: { tipo: 'legado', de: null, sesion: sid, ts },
        revs: { [String(b.rev)]: { rev: b.rev, hash, boceto: b, ts, origen: 'legado' } },
        ultimaRev: b.rev,
        borrador: {
          boceto: clonar(b),
          hash,
          rev: b.rev,
          baseRev: base ? base.rev : b.rev,
          ts,
        },
        conflicto: null,
        base,
        pantallaIdx,
        ref,
      }
      sesion.disenos[id] = diseno
      if (!sesion.principalId) sesion.principalId = id
      empujarReciente(sesion, id)
      if (legado.activar !== false) sesion.activoId = id
      return cerrar(sid, sesion, { accion: 'migrada', id, rev: b.rev })
    }

    function reintentarGuardado(sid) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const p = persistir(sid, s.sesion)
      if (p.ok) return { ok: true, persistido: true }
      return { ok: false, codigo: p.codigo, error: p.error, persistido: false, enMemoria: true }
    }

    function estadoPersistencia(sid) {
      const v = validarSesionId(sid)
      if (!v.ok) return v
      const pend = pendientes.get(sid) || null
      return {
        ok: true,
        sesionId: sid,
        sinGuardar: !!pend,
        codigo: pend ? pend.codigo : null,
        error: pend ? pend.error : null,
        enMemoria: memoria.has(sid),
        recuperado: recuperadas.has(sid),
      }
    }

    function verificarIntegridad(sid) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      const sesion = s.sesion
      const problemas = []
      for (const id of Object.keys(sesion.disenos)) {
        const d = sesion.disenos[id]
        for (const k of Object.keys(d.revs)) {
          const r = d.revs[k]
          const real = hashBoceto(r.boceto)
          if (real !== r.hash) {
            problemas.push({ id, rev: r.rev, tipo: 'revision', hashEsperado: r.hash, hashReal: real })
          }
        }
        if (d.borrador) {
          const real = hashBoceto(d.borrador.boceto)
          if (real !== d.borrador.hash) {
            problemas.push({ id, rev: d.borrador.rev, tipo: 'borrador', hashEsperado: d.borrador.hash, hashReal: real })
          }
        }
      }
      return { ok: problemas.length === 0, problemas }
    }

    function exportarSesion(sid) {
      const s = cargarSesion(sid)
      if (!s.ok) return s
      return { ok: true, sesion: clonar(serializarSesion(s.sesion)) }
    }

    function descartarMemoria(sid) {
      memoria.delete(sid)
      pendientes.delete(sid)
      recuperadas.delete(sid)
      return { ok: true }
    }

    return {
      hashBoceto,
      validarSesionId,
      registrarRevision,
      obtener,
      versiones,
      listar,
      guardarBorrador,
      renombrar,
      marcarFavorita,
      alternarFavorita,
      fijarPrincipal,
      marcarActivo,
      guardarVista,
      crearEnBlanco,
      clonarDesde,
      clonarDesdePrincipal,
      duplicar,
      eliminar,
      resolverConflicto,
      prepararEnvio,
      migrarLegado,
      reintentarGuardado,
      estadoPersistencia,
      verificarIntegridad,
      exportarSesion,
      descartarMemoria,
    }
  }

  // --- Sesión de edición: historial, pantalla, geometría y base por diseño ---
  function crearEdicion(catalogo, sesionId) {
    if (!catalogo || typeof catalogo.obtener !== 'function') {
      throw new TypeError('crearEdicion requiere un catálogo.')
    }
    const estados = new Map()
    let actualId = null

    function vista(est, r) {
      return {
        ok: true,
        id: est.id,
        rev: est.boceto.rev,
        soloLectura: false,
        boceto: clonar(est.boceto),
        pantallaIdx: est.pantallaIdx,
        ref: est.ref ? clonar(est.ref) : null,
        base: est.base ? clonar(est.base) : null,
        undo: est.undo.length,
        redo: est.redo.length,
        baseRev: est.baseRev,
        estado: r ? r.estado : undefined,
        pendienteRevision: r ? r.pendienteRevision === true : false,
      }
    }

    function sincronizarVistaCatalogo(id, est, r) {
      const refCat = r.vista && r.vista.ref ? r.vista.ref : null
      const compatible = !!(refCat && refCat.id === id && Number(refCat.rev) === Number(r.boceto.rev))
      est.ref = compatible ? clonar(refCat) : null
      est.base = r.vista && r.vista.base ? clonar(r.vista.base) : null
      const maxPantalla = Math.max(0, r.boceto.pantallas.length - 1)
      const pi = r.vista && Number.isInteger(r.vista.pantallaIdx) ? r.vista.pantallaIdx : 0
      est.pantallaIdx = Math.max(0, Math.min(pi, maxPantalla))
      est.baseRev = Number.isFinite(Number(r.baseRev)) ? Number(r.baseRev) : r.rev
    }

    function persistirVista(est) {
      return catalogo.guardarVista(sesionId, est.id, {
        pantallaIdx: est.pantallaIdx,
        ref: est.ref ? clonar(est.ref) : null,
        base: est.base ? clonar(est.base) : null,
      })
    }

    function abrir(idCrudo, opciones) {
      const o = opciones || {}
      const id = typeof idCrudo === 'string' ? idCrudo : ''
      if (o.rev !== undefined && o.rev !== null) {
        const r = catalogo.obtener(sesionId, id, { rev: o.rev })
        if (!r.ok) return r
        return {
          ok: true,
          id: r.id,
          rev: r.rev,
          soloLectura: true,
          boceto: clonar(r.boceto),
          pantallaIdx: 0,
          ref: r.vista.ref ? clonar(r.vista.ref) : null,
          base: r.vista.base ? clonar(r.vista.base) : null,
          undo: 0,
          redo: 0,
          baseRev: r.baseRev,
          estado: r.estado,
          pendienteRevision: false,
        }
      }
      const r = catalogo.obtener(sesionId, id)
      if (!r.ok) return r
      let est = estados.get(id)
      if (!est) {
        est = {
          id,
          boceto: clonar(r.boceto),
          baseRev: Number.isFinite(Number(r.baseRev)) ? Number(r.baseRev) : r.rev,
          undo: [],
          redo: [],
          pantallaIdx: 0,
          ref: null,
          base: null,
        }
        estados.set(id, est)
      }
      sincronizarVistaCatalogo(id, est, r)
      // Si el catálogo quedó limpio (p. ej. eco de la revisión enviada), el estado
      // de edición adopta el documento canónico; nunca al revés con borrador local.
      if (!r.borrador && r.estado === 'limpio' && hashBoceto(est.boceto) !== r.hash) {
        est.boceto = clonar(r.boceto)
        est.redo.length = 0
      }
      actualId = id
      return vista(est, r)
    }

    function aplicar(bocetoNuevo, opciones) {
      if (!actualId || !estados.has(actualId)) {
        return { ok: false, codigo: 'sin-diseno-activo', error: 'Abre un diseño antes de editarlo.' }
      }
      const est = estados.get(actualId)
      const o = opciones || {}
      const valid = dsl.validarYRepararBoceto(bocetoNuevo)
      if (!valid.ok) return { ok: false, codigo: 'boceto-invalido', error: valid.error }
      const b = valid.boceto
      if (b.id !== est.id) return { ok: false, codigo: 'id-no-coincide', error: 'El boceto no corresponde al diseño activo.' }
      const hashNuevo = hashBoceto(b)
      const cambioDoc = hashNuevo !== hashBoceto(est.boceto)
      const maxPantalla = Math.max(0, b.pantallas.length - 1)
      if (!cambioDoc) {
        let vistaCambiada = false
        if (o.pantallaIdx !== undefined) {
          est.pantallaIdx = Math.max(0, Math.min(Number.isInteger(o.pantallaIdx) ? o.pantallaIdx : est.pantallaIdx, maxPantalla))
          vistaCambiada = true
        }
        if (o.ref !== undefined) {
          est.ref = o.ref && esObjeto(o.ref) ? clonar(o.ref) : null
          vistaCambiada = true
        }
        if (o.base !== undefined) {
          est.base = o.base && esObjeto(o.base) ? clonar(o.base) : null
          vistaCambiada = true
        }
        if (vistaCambiada) persistirVista(est)
        const r = catalogo.obtener(sesionId, est.id)
        return Object.assign(
          { ok: true, sinCambios: true, boceto: clonar(est.boceto), undo: est.undo.length, redo: est.redo.length },
          r.ok ? { estado: r.estado, pendienteRevision: r.pendienteRevision === true } : {},
        )
      }
      est.undo.push({ boceto: clonar(est.boceto) })
      if (est.undo.length > MAX_UNDO) est.undo.shift()
      est.redo.length = 0
      est.boceto = clonar(b)
      if (o.pantallaIdx !== undefined) {
        est.pantallaIdx = Math.max(0, Math.min(Number.isInteger(o.pantallaIdx) ? o.pantallaIdx : est.pantallaIdx, maxPantalla))
      }
      if (o.ref !== undefined) est.ref = o.ref && esObjeto(o.ref) ? clonar(o.ref) : null
      if (o.base !== undefined) est.base = o.base && esObjeto(o.base) ? clonar(o.base) : null
      const guardado = catalogo.guardarBorrador(sesionId, est.id, est.boceto, { baseRev: est.baseRev })
      if (guardado.baseRev !== undefined && Number.isFinite(Number(guardado.baseRev))) {
        est.baseRev = Number(guardado.baseRev)
      }
      persistirVista(est)
      const salida = {
        ok: guardado.ok,
        codigo: guardado.codigo,
        error: guardado.error,
        boceto: clonar(est.boceto),
        undo: est.undo.length,
        redo: est.redo.length,
        estado: guardado.estado,
        baseRev: est.baseRev,
      }
      if (!guardado.ok) salida.enMemoria = true
      return salida
    }

    function cambiarPantalla(idx) {
      if (!actualId || !estados.has(actualId)) return { ok: false, codigo: 'sin-diseno-activo' }
      const est = estados.get(actualId)
      const max = Math.max(0, est.boceto.pantallas.length - 1)
      const n = Math.max(0, Math.min(Number.isInteger(idx) ? idx : est.pantallaIdx, max))
      est.pantallaIdx = n
      const r = persistirVista(est)
      return { ok: r.ok, codigo: r.codigo, error: r.error, pantallaIdx: n, enMemoria: r.ok ? undefined : true }
    }

    function actualizarRef(ref) {
      if (!actualId || !estados.has(actualId)) return { ok: false, codigo: 'sin-diseno-activo' }
      const est = estados.get(actualId)
      est.ref = ref && esObjeto(ref) ? clonar(ref) : null
      const r = persistirVista(est)
      return {
        ok: r.ok,
        codigo: r.codigo,
        error: r.error,
        ref: est.ref ? clonar(est.ref) : null,
        enMemoria: r.ok ? undefined : true,
      }
    }

    function fijarBase(base) {
      if (!actualId || !estados.has(actualId)) return { ok: false, codigo: 'sin-diseno-activo' }
      const est = estados.get(actualId)
      est.base = base && esObjeto(base) ? clonar(base) : null
      const r = persistirVista(est)
      return {
        ok: r.ok,
        codigo: r.codigo,
        error: r.error,
        base: est.base ? clonar(est.base) : null,
        enMemoria: r.ok ? undefined : true,
      }
    }

    function restaurarBoceto(entrada) {
      const est = estados.get(actualId)
      est.boceto = clonar(entrada.boceto)
      const guardado = catalogo.guardarBorrador(sesionId, est.id, est.boceto, { baseRev: est.baseRev })
      if (guardado.baseRev !== undefined && Number.isFinite(Number(guardado.baseRev))) {
        est.baseRev = Number(guardado.baseRev)
      }
      return guardado
    }

    function deshacer() {
      if (!actualId || !estados.has(actualId)) return { ok: false, codigo: 'sin-diseno-activo' }
      const est = estados.get(actualId)
      if (est.undo.length === 0) {
        return { ok: true, accion: 'nada', boceto: clonar(est.boceto), undo: 0, redo: est.redo.length }
      }
      est.redo.push({ boceto: clonar(est.boceto) })
      const prev = est.undo.pop()
      const guardado = restaurarBoceto(prev)
      const salida = {
        ok: guardado.ok,
        codigo: guardado.codigo,
        error: guardado.error,
        accion: 'deshecho',
        boceto: clonar(est.boceto),
        undo: est.undo.length,
        redo: est.redo.length,
        estado: guardado.estado,
        baseRev: est.baseRev,
      }
      if (!guardado.ok) salida.enMemoria = true
      return salida
    }

    function rehacer() {
      if (!actualId || !estados.has(actualId)) return { ok: false, codigo: 'sin-diseno-activo' }
      const est = estados.get(actualId)
      if (est.redo.length === 0) {
        return { ok: true, accion: 'nada', boceto: clonar(est.boceto), undo: est.undo.length, redo: 0 }
      }
      est.undo.push({ boceto: clonar(est.boceto) })
      if (est.undo.length > MAX_UNDO) est.undo.shift()
      const sig = est.redo.pop()
      const guardado = restaurarBoceto(sig)
      const salida = {
        ok: guardado.ok,
        codigo: guardado.codigo,
        error: guardado.error,
        accion: 'rehecho',
        boceto: clonar(est.boceto),
        undo: est.undo.length,
        redo: est.redo.length,
        estado: guardado.estado,
        baseRev: est.baseRev,
      }
      if (!guardado.ok) salida.enMemoria = true
      return salida
    }

    function resumen(idCrudo) {
      const id = idCrudo || actualId
      if (!id || !estados.has(id)) return { ok: false, codigo: 'sin-estado' }
      const est = estados.get(id)
      return {
        ok: true,
        id,
        actual: id === actualId,
        boceto: clonar(est.boceto),
        undo: est.undo.length,
        redo: est.redo.length,
        pantallaIdx: est.pantallaIdx,
        ref: est.ref ? clonar(est.ref) : null,
        base: est.base ? clonar(est.base) : null,
        baseRev: est.baseRev,
      }
    }

    function descartar(id) {
      estados.delete(id)
      if (actualId === id) actualId = null
      return { ok: true }
    }

    return {
      abrir,
      aplicar,
      deshacer,
      rehacer,
      cambiarPantalla,
      actualizarRef,
      fijarBase,
      resumen,
      descartar,
      actualId: () => actualId,
    }
  }

  const api = {
    VERSION,
    PREFIJO,
    MAX_RECIENTES,
    MAX_TITULO,
    MAX_UNDO,
    crearCatalogo,
    crearEdicion,
    leerLegadoDeAlmacen,
    hashBoceto,
    canonical,
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api
  }
  root.HermesBocetosCatalogo = api
})(typeof globalThis !== 'undefined' ? globalThis : window)
