// Pruebas RED/GREEN del catálogo local versionado (opción C) sobre 2.2.4.
// Sin DOM, sin red: módulo puro con almacén inyectable.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const require = createRequire(import.meta.url)
const dsl = require('../assets/bocetos-dsl.js')
const catalogoModulo = require('../assets/bocetos-catalogo.js')

function crearAlmacenMemoria(opciones = {}) {
  const datos = new Map()
  let limite = opciones.limiteBytes || Infinity
  const escrituras = []
  return {
    datos,
    escrituras,
    leer(clave) {
      return datos.has(clave) ? datos.get(clave) : null
    },
    escribir(clave, texto) {
      if (typeof texto !== 'string') throw new Error('valor no textual')
      if (texto.length > limite) {
        const err = new Error('Cuota de almacenamiento excedida')
        err.codigo = 'cuota'
        throw err
      }
      escrituras.push(clave)
      datos.set(clave, texto)
    },
    eliminar(clave) {
      datos.delete(clave)
    },
    fijarLimite(n) {
      limite = n
    },
    claves() {
      return [...datos.keys()]
    },
  }
}

function nuevoCatalogo(almacen, extra = {}) {
  return catalogoModulo.crearCatalogo(Object.assign({ almacen }, extra))
}

function bocetoBase(id, rev, extra = {}) {
  return dsl.validarYRepararBoceto(
    Object.assign(
      {
        v: 1,
        id,
        rev,
        autor: 'hermes',
        titulo: `Boceto ${id}`,
        viewport: 'movil',
        grid: [24, 48],
        pantallas: [
          {
            id: 'p1',
            nombre: 'Inicio',
            el: [{ id: 'h1', tipo: 'header', x: 0, y: 0, w: 24, h: 3, texto: 'Cabecera' }],
          },
          { id: 'p2', nombre: 'Detalle', el: [] },
        ],
        flujo: [],
      },
      extra,
    ),
  ).boceto
}

function editado(boceto, sufijo) {
  const copia = JSON.parse(JSON.stringify(boceto))
  copia.titulo = `${copia.titulo} ${sufijo}`
  copia.pantallas[0].el.push({
    id: 'b1',
    tipo: 'boton',
    x: 2,
    y: 10,
    w: 10,
    h: 2,
    texto: `Botón ${sufijo}`,
  })
  return dsl.validarYRepararBoceto(copia).boceto
}

function refValida(id, rev, x = 1) {
  return { id, rev, geom: { [`p1\u0000h1`]: { grid: [24, 48], x, y: 0, w: 24, h: 3 } } }
}

test('módulo: sin red ni dependencias de red; UMD exporta API', () => {
  const fuente = readFileSync(new URL('../assets/bocetos-catalogo.js', import.meta.url), 'utf8')
  assert.equal(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/.test(fuente), false)
  assert.equal(/https?:\/\//.test(fuente), false)
  assert.equal(typeof catalogoModulo.crearCatalogo, 'function')
  assert.equal(typeof catalogoModulo.crearEdicion, 'function')
  assert.equal(typeof catalogoModulo.leerLegadoDeAlmacen, 'function')
})

test('sin sesión confirmada se rechaza toda operación', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const b = bocetoBase('b-1', 1)
  for (const mal of ['', '   ', null, undefined, 42, 'x'.repeat(129), 'a\u0000b']) {
    assert.equal(cat.listar(mal).codigo, 'sin-sesion')
    assert.equal(cat.registrarRevision(mal, b).codigo, 'sin-sesion')
    assert.equal(cat.obtener(mal, 'b-1').codigo, 'sin-sesion')
    assert.equal(cat.crearEnBlanco(mal).codigo, 'sin-sesion')
    assert.equal(cat.eliminar(mal, 'b-1', { confirmado: true }).codigo, 'sin-sesion')
    assert.equal(cat.renombrar(mal, 'b-1', 'X').codigo, 'sin-sesion')
    assert.equal(cat.migrarLegado(mal, { boceto: b }).codigo, 'sin-sesion')
  }
  assert.equal(almacen.datos.size, 0)
})

test('alta en blanco: rev 1, base_rev 0, base nula, pantalla vacía e id único', () => {
  const almacen = crearAlmacenMemoria()
  const ids = ['b-uno', 'b-dos']
  const cat = nuevoCatalogo(almacen, { generarId: () => ids.shift() || 'b-extra' })
  const sid = 'chat-1'
  const r = cat.crearEnBlanco(sid, { viewport: 'tablet', titulo: 'Nueva idea' })
  assert.equal(r.ok, true)
  assert.equal(r.id, 'b-uno')
  const o = cat.obtener(sid, r.id)
  assert.equal(o.ok, true)
  assert.equal(o.boceto.id, 'b-uno')
  assert.equal(o.boceto.rev, 1)
  assert.equal(o.boceto.base_rev, 0)
  assert.equal(o.boceto.viewport, 'tablet')
  assert.equal(o.boceto.pantallas.length, 1)
  assert.equal(o.boceto.pantallas[0].el.length, 0)
  assert.equal(o.vista.base, null)
  assert.equal(o.vista.pantallaIdx, 0)
  assert.equal(o.origen.tipo, 'blanco')
  assert.equal(o.esPrincipal, true)
  assert.equal(o.esActivo, true)
  assert.equal(o.estado, 'limpio')
  const lista = cat.listar(sid)
  assert.equal(lista.total, 1)
  assert.equal(lista.principalId, r.id)
  assert.equal(lista.activoId, r.id)
  assert.deepEqual(lista.recientes, [r.id])
})

test('registrarRevision: primer documento queda como principal; revs mayores crean revisión y las antiguas se conservan', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const r1 = cat.registrarRevision(sid, bocetoBase('b-1', 1))
  assert.equal(r1.ok, true)
  assert.equal(r1.accion, 'creada')
  assert.equal(cat.listar(sid).principalId, 'b-1')
  const r2 = cat.registrarRevision(sid, bocetoBase('b-1', 2, { titulo: 'Boceto v2' }))
  assert.equal(r2.accion, 'revision-nueva')
  const actual = cat.obtener(sid, 'b-1')
  assert.equal(actual.rev, 2)
  assert.equal(actual.boceto.titulo, 'Boceto v2')
  assert.equal(actual.estado, 'limpio')
  const ver = cat.versiones(sid, 'b-1')
  assert.deepEqual(ver.versiones.map((v) => v.rev), [2, 1])
  const hist = cat.obtener(sid, 'b-1', { rev: 1 })
  assert.equal(hist.ok, true)
  assert.equal(hist.soloLectura, true)
  assert.equal(hist.estado, 'historico')
  assert.equal(hist.boceto.titulo, 'Boceto b-1')
  // rev antigua que llega tarde no pisa la actual
  const r0 = cat.registrarRevision(sid, bocetoBase('b-1', 1))
  assert.equal(r0.accion, 'sin-cambios')
  const rxf = cat.registrarRevision(sid, bocetoBase('b-x', 5))
  assert.equal(rxf.accion, 'creada')
  assert.equal(cat.listar(sid).principalId, 'b-1')
  const tarde = cat.registrarRevision(sid, bocetoBase('b-1', 1, { titulo: 'rev 1 corregida' }))
  assert.equal(tarde.ok, true)
  assert.equal(tarde.accion, 'conflicto')
})

test('revisiones concurrentes: la rev entrante no pisa el borrador; mismo rev distinto = conflicto sin sobrescribir', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const base = bocetoBase('b-1', 1)
  cat.registrarRevision(sid, base)
  const ed = catalogoModulo.crearEdicion(cat, sid)
  assert.equal(ed.abrir('b-1').ok, true)
  const local = editado(base, 'local')
  const aplicado = ed.aplicar(local)
  assert.equal(aplicado.ok, true)
  assert.equal(cat.obtener(sid, 'b-1').estado, 'borrador')

  const remota2 = bocetoBase('b-1', 2, { titulo: 'Revisión 2 del chat' })
  const reg2 = cat.registrarRevision(sid, remota2)
  assert.equal(reg2.accion, 'revision-nueva')
  const tras = cat.obtener(sid, 'b-1')
  assert.equal(tras.estado, 'borrador')
  assert.equal(tras.borrador, true)
  assert.deepEqual(tras.boceto, local)
  assert.deepEqual(cat.obtener(sid, 'b-1', { rev: 2 }).boceto, remota2)
  const item = cat.listar(sid).todos.find((d) => d.id === 'b-1')
  assert.equal(item.pendienteRevision, true)
  assert.equal(item.rev, 1)

  // mismo rev 2 con contenido distinto: conflicto, no se pisa ni la rev ni el borrador
  const remota2b = bocetoBase('b-1', 2, { titulo: 'Otra rev 2' })
  const regC = cat.registrarRevision(sid, remota2b)
  assert.equal(regC.accion, 'conflicto')
  assert.equal(regC.conflicto.rev, 2)
  assert.notEqual(regC.conflicto.hashEntrante, regC.conflicto.hashLocal)
  assert.deepEqual(cat.obtener(sid, 'b-1', { rev: 2 }).boceto, remota2)
  assert.deepEqual(cat.obtener(sid, 'b-1').boceto, local)
  assert.equal(cat.obtener(sid, 'b-1').estado, 'conflicto')
  assert.equal(cat.registrarRevision(sid, remota2).accion, 'sin-cambios')

  const res = cat.resolverConflicto(sid, 'b-1', { decision: 'local' })
  assert.equal(res.ok, true)
  assert.equal(cat.obtener(sid, 'b-1').estado, 'borrador')
  assert.deepEqual(cat.obtener(sid, 'b-1').boceto, local)

  // documento limpio que recibe rev nueva: adopta la revisión sin borrador colgante
  const b2 = bocetoBase('b-2', 1)
  cat.registrarRevision(sid, b2)
  cat.registrarRevision(sid, bocetoBase('b-2', 2, { titulo: 'B2 v2' }))
  const o2 = cat.obtener(sid, 'b-2')
  assert.equal(o2.borrador, false)
  assert.equal(o2.rev, 2)
  assert.equal(o2.boceto.titulo, 'B2 v2')
})

test('mismo id en dos chats: catálogos, principal, favorita, recents y borrado independientes', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sA = 'chat-A'
  const sB = 'chat-B'
  cat.registrarRevision(sA, bocetoBase('b-1', 1, { titulo: 'De A' }))
  cat.registrarRevision(sB, bocetoBase('b-1', 1, { titulo: 'De B' }))
  cat.registrarRevision(sA, bocetoBase('b-2', 1))
  cat.registrarRevision(sB, bocetoBase('b-2', 1))

  assert.equal(cat.renombrar(sA, 'b-1', 'Solo A').ok, true)
  assert.equal(cat.obtener(sA, 'b-1').boceto.titulo, 'Solo A')
  assert.equal(cat.obtener(sB, 'b-1').boceto.titulo, 'De B')
  cat.marcarFavorita(sA, 'b-1', true)
  assert.equal(cat.obtener(sA, 'b-1').favorita, true)
  assert.equal(cat.obtener(sB, 'b-1').favorita, false)

  const delA = cat.eliminar(sA, 'b-2', { confirmado: true })
  assert.equal(delA.ok, true)
  assert.equal(cat.obtener(sA, 'b-2').codigo, 'eliminado')
  assert.equal(cat.obtener(sB, 'b-2').ok, true)
  assert.equal(cat.registrarRevision(sA, bocetoBase('b-2', 2)).accion, 'ignorado-eliminado')
  assert.equal(cat.registrarRevision(sB, bocetoBase('b-2', 2)).accion, 'revision-nueva')

  const clavesA = [...almacen.datos.keys()].filter((k) => k.includes(encodeURIComponent(sA)))
  const clavesB = [...almacen.datos.keys()].filter((k) => k.includes(encodeURIComponent(sB)))
  assert.equal(clavesA.length >= 1, true)
  assert.equal(clavesB.length >= 1, true)
  assert.equal(clavesA.some((k) => clavesB.includes(k)), false)
  assert.equal(cat.listar(sA).total, 1)
  assert.equal(cat.listar(sB).total, 2)
})

test('duplicar y clonar desde principal: copia profunda, id nuevo, rev 1/base_rev 0, base nula, ref propia y origen', () => {
  const almacen = crearAlmacenMemoria()
  const ids = ['b-clon-1', 'b-dup-1', 'b-clon-hist']
  const cat = nuevoCatalogo(almacen, { generarId: () => ids.shift() || 'b-extra' })
  const sid = 'chat-1'
  const rev1 = bocetoBase('b-1', 1)
  const rev2 = bocetoBase('b-1', 2, { titulo: 'Principal v2' })
  cat.registrarRevision(sid, rev1)
  cat.registrarRevision(sid, rev2)
  const ref = refValida('b-1', 2, 3)
  assert.equal(cat.guardarVista(sid, 'b-1', { pantallaIdx: 1, ref, base: { rev: 2, boceto: rev2 } }).ok, true)

  const clon = cat.clonarDesdePrincipal(sid, { titulo: 'Alternativa' })
  assert.equal(clon.ok, true)
  assert.notEqual(clon.id, 'b-1')
  const oc = cat.obtener(sid, clon.id)
  assert.equal(oc.boceto.id, clon.id)
  assert.equal(oc.boceto.rev, 1)
  assert.equal(oc.boceto.base_rev, 0)
  assert.equal(oc.boceto.titulo, 'Alternativa')
  assert.equal(oc.vista.base, null)
  assert.equal(oc.origen.tipo, 'clon')
  assert.deepEqual(oc.origen.de, { id: 'b-1', rev: 2 })
  assert.equal(oc.vista.ref.id, clon.id)
  assert.equal(oc.vista.ref.rev, 1)
  assert.deepEqual(oc.vista.ref.geom, ref.geom)
  assert.equal(oc.vista.pantallaIdx, 1)
  assert.deepEqual(oc.boceto.pantallas, rev2.pantallas)

  const dup = cat.duplicar(sid, 'b-1', { rev: 1 })
  assert.equal(dup.ok, true)
  const od = cat.obtener(sid, dup.id)
  assert.equal(od.origen.tipo, 'duplicado')
  assert.deepEqual(od.origen.de, { id: 'b-1', rev: 1 })
  assert.equal(od.boceto.titulo, 'Copia de Boceto b-1')
  assert.deepEqual(od.boceto.pantallas, rev1.pantallas)

  // duplicado independiente: editar el clon no toca la fuente ni sus revisiones
  const hashFuente = cat.obtener(sid, 'b-1').hash
  const ed = catalogoModulo.crearEdicion(cat, sid)
  ed.abrir(clon.id)
  ed.aplicar(editado(oc.boceto, 'clon-editado'))
  assert.equal(cat.obtener(sid, 'b-1').hash, hashFuente)
  assert.deepEqual(cat.obtener(sid, 'b-1').boceto, rev2)
  assert.equal(cat.obtener(sid, 'b-1').versionos, undefined)
  assert.equal(cat.versiones(sid, 'b-1').versiones.length, 2)
  assert.equal(cat.obtener(sid, clon.id).borrador, true)

  const hist = cat.clonarDesde(sid, 'b-1', { rev: 1 })
  assert.equal(hist.ok, true)
  assert.deepEqual(cat.obtener(sid, hist.id).boceto.pantallas, rev1.pantallas)
  assert.deepEqual(cat.obtener(sid, hist.id).origen.de, { id: 'b-1', rev: 1 })
})

test('A→B→undo: historial, pantalla, geometría y base aislados por diseño; navegar no apila undo', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const baseA = bocetoBase('b-A', 1)
  const baseB = bocetoBase('b-B', 1)
  cat.registrarRevision(sid, baseA)
  cat.registrarRevision(sid, baseB)
  const ed = catalogoModulo.crearEdicion(cat, sid)

  const abA = ed.abrir('b-A')
  assert.equal(abA.ok, true)
  assert.equal(abA.undo, 0)
  const refA = refValida('b-A', 1, 2)
  const a1 = editado(baseA, 'A1')
  ed.aplicar(a1)
  ed.cambiarPantalla(1)
  ed.actualizarRef(refA)
  ed.fijarBase({ rev: 1, boceto: baseA })
  assert.equal(ed.resumen().undo, 1)
  assert.equal(cat.obtener(sid, 'b-A').vista.pantallaIdx, 1)
  assert.deepEqual(cat.obtener(sid, 'b-A').vista.ref, refA)

  // Navegar a B no apila undo en A ni en B y no altera el borrador de A
  const abB = ed.abrir('b-B')
  assert.equal(abB.ok, true)
  assert.equal(abB.undo, 0)
  assert.equal(abB.pantallaIdx, 0)
  assert.equal(abB.ref, null)
  assert.equal(abB.base, null)
  assert.equal(cat.obtener(sid, 'b-A').vista.pantallaIdx, 1)
  const refB = refValida('b-B', 1, 7)
  const b1 = editado(baseB, 'B1')
  ed.aplicar(b1)
  ed.actualizarRef(refB)
  ed.fijarBase({ rev: 1, boceto: baseB })
  assert.equal(ed.resumen().undo, 1)
  const desB = ed.deshacer()
  assert.equal(desB.ok, true)
  assert.deepEqual(desB.boceto, baseB)
  assert.deepEqual(cat.obtener(sid, 'b-A').boceto, a1)
  assert.equal(cat.obtener(sid, 'b-B').borrador, false)
  assert.equal(ed.resumen().undo, 0)
  assert.equal(ed.resumen().redo, 1)

  const volverA = ed.abrir('b-A')
  assert.equal(volverA.ok, true)
  assert.deepEqual(volverA.boceto, a1)
  assert.equal(volverA.pantallaIdx, 1)
  assert.deepEqual(volverA.ref, refA)
  assert.deepEqual(volverA.base, { rev: 1, boceto: baseA })
  assert.equal(volverA.undo, 1)
  assert.equal(volverA.redo, 0)
  const desA = ed.deshacer()
  assert.equal(desA.ok, true)
  assert.deepEqual(desA.boceto, baseA)
  assert.equal(cat.obtener(sid, 'b-A').borrador, false)
  const rehA = ed.rehacer()
  assert.equal(rehA.ok, true)
  assert.deepEqual(rehA.boceto, a1)

  // Recarga: borrador y vista persisten; historial en memoria arranca vacío
  const cat2 = nuevoCatalogo(almacen)
  const ed2 = catalogoModulo.crearEdicion(cat2, sid)
  const recA = ed2.abrir('b-A')
  assert.deepEqual(recA.boceto, a1)
  assert.equal(recA.pantallaIdx, 1)
  assert.deepEqual(recA.ref, refA)
  assert.deepEqual(recA.base, { rev: 1, boceto: baseA })
  assert.equal(recA.undo, 0)
  // ref de otra rev no aplica (geometría no se cruza entre revisiones)
  assert.equal(cat2.guardarVista(sid, 'b-A', { ref: refValida('b-A', 99) }).ok, true)
  assert.equal(ed2.abrir('b-A').ref, null)
})

test('renombrar, favoritas, principal, recents y activo con reglas de validez', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  cat.registrarRevision(sid, bocetoBase('b-1', 1))
  cat.registrarRevision(sid, bocetoBase('b-2', 1))
  cat.registrarRevision(sid, bocetoBase('b-3', 1))
  assert.equal(cat.renombrar(sid, 'b-2', '   ').codigo, 'titulo-vacio')
  assert.equal(cat.renombrar(sid, 'b-2', '  Propuesta B  ').ok, true)
  assert.equal(cat.obtener(sid, 'b-2').boceto.titulo, 'Propuesta B')
  assert.equal(cat.renombrar(sid, 'b-2', 'x'.repeat(120)).titulo.length, 80)
  assert.equal(cat.renombrar(sid, 'b-inexistente', 'X').codigo, 'no-existe')
  assert.equal(cat.marcarFavorita(sid, 'b-2', true).favorita, true)
  assert.equal(cat.listar(sid).todos[0].id, 'b-1')
  const favorita = cat.listar(sid).todos.find((d) => d.id === 'b-2')
  assert.equal(favorita.favorita, true)

  assert.equal(cat.fijarPrincipal(sid, 'b-3').ok, true)
  assert.equal(cat.listar(sid).principalId, 'b-3')
  assert.equal(cat.fijarPrincipal(sid, 'b-inexistente').codigo, 'no-existe')
  for (const id of ['b-1', 'b-2', 'b-1', 'b-3', 'b-2']) assert.equal(cat.marcarActivo(sid, id).ok, true)
  const lista = cat.listar(sid)
  assert.equal(new Set(lista.recientes).size, lista.recientes.length)
  assert.equal(lista.recientes[0], 'b-2')
  assert.equal(lista.activoId, 'b-2')
  assert.equal(lista.recientes.includes(lista.activoId), true)
  assert.equal(lista.todos.find((d) => d.id === 'b-2').esActivo, true)
  assert.equal(lista.todos.find((d) => d.id === 'b-3').esPrincipal, true)
  assert.equal(cat.marcarActivo(sid, 'b-inexistente').codigo, 'no-existe')
})

test('baja confirmada: sin confirmación no borra, principal protegida, título verificado, sin reaparición tras recarga', () => {
  const almacen = crearAlmacenMemoria()
  let siguiente = 'b-2'
  const cat = nuevoCatalogo(almacen, { generarId: () => siguiente })
  const sid = 'chat-1'
  cat.registrarRevision(sid, bocetoBase('b-1', 1))
  cat.crearEnBlanco(sid, { titulo: 'Borrable' })
  assert.equal(cat.eliminar(sid, 'b-2', {}).codigo, 'confirmacion-requerida')
  assert.equal(cat.eliminar(sid, 'b-2', { confirmado: true, tituloConfirmado: 'Otro' }).codigo, 'titulo-no-coincide')
  assert.equal(cat.eliminar(sid, 'b-1', { confirmado: true }).codigo, 'principal-protegida')
  cat.marcarActivo(sid, 'b-2')
  const del = cat.eliminar(sid, 'b-2', { confirmado: true, tituloConfirmado: 'Borrable' })
  assert.equal(del.ok, true)
  assert.equal(del.activoId, 'b-1')
  assert.equal(cat.listar(sid).activoId, 'b-1')
  assert.equal(cat.listar(sid).recientes.includes('b-2'), false)
  assert.equal(cat.obtener(sid, 'b-2').codigo, 'eliminado')

  // reindexar el chat con ese id no lo resucita
  assert.equal(cat.registrarRevision(sid, bocetoBase('b-2', 1)).accion, 'ignorado-eliminado')
  assert.equal(cat.registrarRevision(sid, bocetoBase('b-2', 9)).accion, 'ignorado-eliminado')
  assert.equal(cat.listar(sid).total, 1)

  // recarga desde el mismo almacén: la lápida persiste
  const cat2 = nuevoCatalogo(almacen, { generarId: () => 'b-2' })
  assert.equal(cat2.listar(sid).total, 1)
  assert.equal(cat2.registrarRevision(sid, bocetoBase('b-2', 3)).accion, 'ignorado-eliminado')
  // el generador de ids no puede reutilizar una lápida
  const creado = cat2.crearEnBlanco(sid, { titulo: 'Nueva' })
  assert.notEqual(creado.id, 'b-2')
  assert.equal(creado.ok, true)
})

test('cuota: un fallo de guardado no corrompe lo almacenado, conserva la edición en memoria y permite reintentar', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  cat.registrarRevision(sid, bocetoBase('b-1', 1, { titulo: 'Original' }))
  const clave = almacen.claves().find((k) => k.includes(encodeURIComponent(sid)))
  const antes = almacen.datos.get(clave)

  almacen.fijarLimite(20)
  const r = cat.renombrar(sid, 'b-1', 'Título que no cabe')
  assert.equal(r.ok, false)
  assert.equal(r.codigo, 'cuota')
  assert.equal(r.enMemoria, true)
  assert.equal(almacen.datos.get(clave), antes)
  assert.equal(cat.listar(sid).todos[0].titulo, 'Título que no cabe')
  const est = cat.estadoPersistencia(sid)
  assert.equal(est.sinGuardar, true)
  assert.equal(est.codigo, 'cuota')

  almacen.fijarLimite(Infinity)
  assert.equal(cat.reintentarGuardado(sid).ok, true)
  assert.equal(cat.estadoPersistencia(sid).sinGuardar, false)
  const cat2 = nuevoCatalogo(almacen)
  assert.equal(cat2.obtener(sid, 'b-1').boceto.titulo, 'Título que no cabe')
})

test('catálogo corrupto: se pone en cuarentena sin perder el original y se informa', () => {
  const almacen = crearAlmacenMemoria()
  const sid = 'chat-roto'
  const clave = `hb.catalogo.v1:s:${encodeURIComponent(sid)}`
  almacen.datos.set(clave, '{esto no es json')
  const cat = nuevoCatalogo(almacen)
  const lista = cat.listar(sid)
  assert.equal(lista.ok, true)
  assert.equal(lista.recuperado, true)
  const cuarentena = almacen.claves().find((k) => k.includes('corrupto'))
  assert.equal(almacen.datos.get(cuarentena), '{esto no es json')
  const r = cat.crearEnBlanco(sid, { titulo: 'Tras recuperar' })
  assert.equal(r.ok, true)
  assert.equal(cat.listar(sid).total, 1)
})

test('migración de legado: solo con sesión confirmada, copia sin borrar ni pisar, idempotente y con recuperación aparte', () => {
  const almacen = crearAlmacenMemoria()
  const legadoBoceto = bocetoBase('b-legado', 3, { titulo: 'Legado' })
  const legadoBase = bocetoBase('b-legado', 2)
  const estadoLegado = {
    v: 1,
    boceto: legadoBoceto,
    base: legadoBase,
    pantallaIdx: 1,
    ref: refValida('b-legado', 3, 4),
    ts: 1234,
  }
  almacen.datos.set(
    'hermes.ext.storage.hermes-bocetos',
    JSON.stringify({ borrador_v1: JSON.stringify(legadoBoceto), estado_v1: JSON.stringify(estadoLegado) }),
  )
  almacen.datos.set('hermes_ext:hermes-bocetos:borrador_v1', JSON.stringify(legadoBoceto))
  const crudoAntes = JSON.stringify([...almacen.datos.entries()])

  const leido = catalogoModulo.leerLegadoDeAlmacen(almacen, 'hermes-bocetos')
  assert.equal(leido.ok, true)
  assert.deepEqual(leido.legado.boceto, legadoBoceto)
  assert.deepEqual(leido.legado.base, legadoBase)
  assert.equal(leido.legado.pantallaIdx, 1)
  assert.equal(leido.legado.ref.id, 'b-legado')

  const cat = nuevoCatalogo(almacen, { generarId: () => 'b-recuperado' })
  const sid = 'chat-legado'
  const m1 = cat.migrarLegado(sid, leido.legado)
  assert.equal(m1.ok, true)
  assert.equal(m1.accion, 'migrada')
  const o = cat.obtener(sid, 'b-legado')
  assert.deepEqual(o.boceto, legadoBoceto)
  assert.equal(o.origen.tipo, 'legado')
  assert.equal(o.borrador, true)
  assert.equal(o.vista.pantallaIdx, 1)
  assert.deepEqual(o.vista.ref, estadoLegado.ref)
  assert.deepEqual(o.vista.base, { rev: 2, boceto: legadoBase })
  const r = cat.registrarRevision(sid, legadoBoceto)
  assert.equal(r.accion, 'sin-cambios')

  // idempotente: no duplica
  const m2 = cat.migrarLegado(sid, leido.legado)
  assert.equal(m2.accion, 'ya-existe')
  assert.equal(cat.listar(sid).total, 1)

  // mismo id con contenido distinto: no pisa, recupera como copia con id nuevo
  const legadoDistinto = JSON.parse(JSON.stringify(legadoBoceto))
  legadoDistinto.titulo = 'Legado editado'
  legadoDistinto.pantallas[0].el.push({ id: 't2', tipo: 'texto', x: 1, y: 5, w: 8, h: 2, texto: 'otra cosa' })
  const m3 = cat.migrarLegado(sid, { boceto: legadoDistinto })
  assert.equal(m3.ok, true)
  assert.equal(m3.accion, 'recuperada')
  assert.notEqual(m3.id, 'b-legado')
  assert.equal(cat.obtener(sid, m3.id).origen.tipo, 'legado-recuperado')
  assert.deepEqual(cat.obtener(sid, 'b-legado').boceto, legadoBoceto)
  assert.equal(cat.listar(sid).total, 2)

  // las claves de legado siguen intactas
  for (const [k, v] of JSON.parse(crudoAntes)) {
    assert.equal(almacen.datos.get(k), v)
  }
})

test('legado con id eliminado no resucita', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  cat.registrarRevision(sid, bocetoBase('b-1', 1, { titulo: 'Principal' }))
  cat.crearEnBlanco(sid, { titulo: 'Temporal' })
  const ids = [...cat.listar(sid).todos.map((d) => d.id)]
  const temporal = ids.find((x) => x !== 'b-1')
  assert.equal(cat.eliminar(sid, temporal, { confirmado: true }).ok, true)
  const m = cat.migrarLegado(sid, { boceto: bocetoBase(temporal, 1) })
  assert.equal(m.accion, 'ignorado-eliminado')
  assert.equal(cat.obtener(sid, temporal).codigo, 'eliminado')
})

test('prepararEnvio: rev por encima de la revisión conocida sin perder base_rev ni el borrador', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const b1 = bocetoBase('b-1', 1)
  cat.registrarRevision(sid, b1)
  const ed = catalogoModulo.crearEdicion(cat, sid)
  ed.abrir('b-1')
  ed.aplicar(editado(b1, 'envío'))
  cat.registrarRevision(sid, bocetoBase('b-1', 2)) // rev nueva mientras tanto
  const env = cat.prepararEnvio(sid, 'b-1')
  assert.equal(env.ok, true)
  assert.equal(env.enviado.base_rev, 1)
  assert.equal(env.enviado.rev, 3)
  assert.equal(env.desactualizado, true)
  assert.equal(env.boceto.id, 'b-1')
  assert.deepEqual(cat.obtener(sid, 'b-1').boceto, editado(b1, 'envío'))

  const envLimpio = cat.prepararEnvio(sid, 'b-2')
  assert.equal(envLimpio.codigo, 'no-existe')
  cat.registrarRevision(sid, bocetoBase('b-2', 2))
  const env2 = cat.prepararEnvio(sid, 'b-2')
  assert.equal(env2.enviado.rev, 3)
  assert.equal(env2.enviado.base_rev, 2)
  assert.equal(env2.desactualizado, false)
})

test('hashes estables e integridad detectable', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const b1 = bocetoBase('b-1', 1)
  const reordenado = { pantallas: b1.pantallas, grid: b1.grid, viewport: b1.viewport, titulo: b1.titulo, rev: b1.rev, id: b1.id, v: 1, autor: b1.autor, flujo: b1.flujo }
  assert.equal(cat.hashBoceto(b1), cat.hashBoceto(reordenado))
  const b2 = bocetoBase('b-1', 2)
  assert.notEqual(cat.hashBoceto(b1), cat.hashBoceto(b2))
  assert.match(cat.hashBoceto(b1), /^h1:[0-9a-f]{16}$/)

  cat.registrarRevision(sid, b1)
  assert.equal(cat.verificarIntegridad(sid).ok, true)
  // manipular el almacén sin actualizar el hash debe detectarse al recargar
  const clave = almacen.claves().find((k) => k.includes(encodeURIComponent(sid)))
  const guardado = JSON.parse(almacen.datos.get(clave))
  const dis = guardado.disenos['b-1']
  const rev = Object.keys(dis.revs)[0]
  dis.revs[rev].boceto.titulo = 'Manipulado'
  almacen.datos.set(clave, JSON.stringify(guardado))
  const cat2 = nuevoCatalogo(almacen)
  const ver = cat2.verificarIntegridad(sid)
  assert.equal(ver.ok, false)
  assert.equal(ver.problemas.length >= 1, true)
})

test('eco de la revisión enviada: si la rev entrante coincide con el borrador, el diseño queda limpio', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen)
  const sid = 'chat-1'
  const r1 = bocetoBase('b-1', 1)
  cat.registrarRevision(sid, r1)
  const ed = catalogoModulo.crearEdicion(cat, sid)
  ed.abrir('b-1')
  ed.aplicar(editado(r1, 'enviada'))
  const env = cat.prepararEnvio(sid, 'b-1')
  assert.equal(env.ok, true)
  assert.equal(env.enviado.rev, 2)
  const eco = cat.registrarRevision(sid, env.enviado)
  assert.equal(eco.accion, 'revision-nueva')
  const o = cat.obtener(sid, 'b-1')
  assert.equal(o.borrador, false)
  assert.equal(o.estado, 'limpio')
  assert.equal(o.rev, 2)
  assert.deepEqual(o.boceto.pantallas, env.enviado.pantallas)
  const abierto = ed.abrir('b-1')
  assert.equal(abierto.estado, 'limpio')
  assert.equal(abierto.pendienteRevision, false)
  // una rev 2 distinta que no coincide con el borrador sigue sin pisarlo
  const ed2 = catalogoModulo.crearEdicion(cat, sid)
  ed2.abrir('b-1')
  ed2.aplicar(editado(o.boceto, 'otra'))
  const ajena = cat.registrarRevision(sid, bocetoBase('b-1', 3, { titulo: 'Rev 3 ajena' }))
  assert.equal(ajena.accion, 'revision-nueva')
  assert.equal(cat.obtener(sid, 'b-1').borrador, true)
})

test('revisión histórica se abre sin tocar borrador ni historial; resolver conflicto con entrante/duplicar', () => {
  const almacen = crearAlmacenMemoria()
  const cat = nuevoCatalogo(almacen, { generarId: () => 'b-conflicto-copia' })
  const sid = 'chat-1'
  const r1 = bocetoBase('b-1', 1)
  const r2 = bocetoBase('b-1', 2, { titulo: 'Chat v2' })
  cat.registrarRevision(sid, r1)
  cat.registrarRevision(sid, r2)
  const ed = catalogoModulo.crearEdicion(cat, sid)
  ed.abrir('b-1')
  ed.aplicar(editado(r2, 'local'))
  const ver1 = ed.abrir('b-1', { rev: 1 })
  assert.equal(ver1.soloLectura, true)
  assert.deepEqual(ver1.boceto, r1)
  assert.equal(ver1.undo, 0)
  assert.equal(ed.resumen().undo, 1)
  assert.equal(ed.resumen().boceto.titulo, editado(r2, 'local').titulo)

  cat.registrarRevision(sid, r1) // sin cambios
  const otraR1 = bocetoBase('b-1', 1, { titulo: 'R1 alterna' })
  const conf = cat.registrarRevision(sid, otraR1)
  assert.equal(conf.accion, 'conflicto')
  const dup = cat.resolverConflicto(sid, 'b-1', { decision: 'duplicar' })
  assert.equal(dup.ok, true)
  assert.equal(dup.id, 'b-conflicto-copia')
  const copia = cat.obtener(sid, dup.id)
  assert.deepEqual(copia.boceto.pantallas, otraR1.pantallas)
  assert.equal(copia.boceto.titulo, 'Copia de Chat v2 local')
  assert.equal(copia.origen.tipo, 'duplicado')
  assert.deepEqual(copia.origen.de, { id: 'b-1', rev: 1 })
  assert.equal(cat.obtener(sid, 'b-1').conflicto !== null, true)
  const tome = cat.resolverConflicto(sid, 'b-1', { decision: 'entrante' })
  assert.equal(tome.ok, true)
  assert.deepEqual(cat.obtener(sid, 'b-1', { rev: 1 }).boceto, otraR1)
  assert.equal(cat.obtener(sid, 'b-1').estado, 'borrador')
})
