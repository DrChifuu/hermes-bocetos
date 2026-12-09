import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const dsl = require('../assets/bocetos-dsl.js')

test('crearBocetoVacio crea un boceto v:1 válido según preset', () => {
  const b = dsl.crearBocetoVacio('escritorio')
  assert.equal(b.v, 1)
  assert.equal(b.viewport, 'escritorio')
  assert.deepEqual(b.grid, [48, 28])
  assert.equal(b.pantallas.length, 1)
  assert.equal(b.pantallas[0].id, 'p1')
})

test('parseBoceto valida límites, acota al grid, deduplica IDs y calcula padre', () => {
  const raw = JSON.stringify({
    v: 1,
    id: 'b-test',
    rev: 1,
    autor: 'hermes',
    titulo: 'App Notas',
    viewport: 'movil',
    grid: [12, 24],
    pantallas: [
      {
        id: 'p1',
        nombre: 'Login',
        el: [
          { id: 'c1', tipo: 'contenedor', x: 1, y: 4, w: 10, h: 12, texto: 'Form' },
          { id: 'b1', tipo: 'boton', x: 2, y: 12, w: 8, h: 2, texto: 'Entrar', ir: 'p2' },
          { id: 'b1', tipo: 'invalido', x: -5, y: 99, w: 50, h: 50, texto: 'x'.repeat(250) },
        ],
      },
    ],
  })
  const res = dsl.parseBoceto(raw)
  assert.equal(res.ok, true)
  const els = res.boceto.pantallas[0].el
  assert.equal(els.length, 3)
  assert.equal(els[1].padre, 'c1')
  assert.notEqual(els[2].id, 'b1')
  assert.equal(els[2].tipo, 'contenedor')
  assert.equal(els[2].x, 0)
  assert.equal(els[2].y, 23)
  assert.equal(els[2].w, 12)
  assert.equal(els[2].h, 1)
  assert.equal(els[2].texto.length, 200)
})

test('parseBoceto rechaza >24KB y versiones distintas de 1', () => {
  const grande = JSON.stringify({ v: 1, titulo: 'a'.repeat(25000), pantallas: [] })
  assert.equal(dsl.parseBoceto(grande).ok, false)
  assert.equal(dsl.parseBoceto('{"v":2,"pantallas":[]}').ok, false)
  assert.equal(dsl.parseBoceto('{mal json').ok, false)
})

test('v2: colores, relleno, tipografía y las 4 plantillas validan correctamente', () => {
  const raw = JSON.stringify({
    v: 1,
    id: 'b-v2',
    rev: 1,
    autor: 'usuario',
    titulo: 'Estilos',
    viewport: 'movil',
    grid: [24, 48],
    pantallas: [
      {
        id: 'p1',
        nombre: 'P1',
        el: [
          { id: 'b1', tipo: 'boton', x: 2, y: 4, w: 10, h: 3, texto: 'OK', color: 'verde', relleno: 'solido', tam: 'lg', alin: 'centro', negrita: true, nota: 'Guardar' },
          { id: 'b2', tipo: 'boton', x: 2, y: 8, w: 10, h: 3, texto: 'Mal', color: 'inexistente', relleno: 'raro', tam: 'gigante', alin: 'diagonal', negrita: 'si' },
        ],
      },
    ],
  })
  const res = dsl.parseBoceto(raw)
  assert.equal(res.ok, true)
  const [b1, b2] = res.boceto.pantallas[0].el
  assert.equal(b1.color, 'verde')
  assert.equal(b1.relleno, 'solido')
  assert.equal(b1.tam, 'lg')
  assert.equal(b1.alin, 'centro')
  assert.equal(b1.negrita, true)
  assert.equal(b2.color, undefined)
  assert.equal(b2.relleno, undefined)
  assert.equal(b2.tam, undefined)
  assert.equal(b2.alin, undefined)
  assert.equal(b2.negrita, undefined)

  const resumen = dsl.generarResumenEspacial(res.boceto)
  assert.ok(resumen.includes('[verde solido lg negrita]'))
  assert.ok(resumen.includes('nota:"Guardar"'))

  assert.equal(dsl.PLANTILLAS.length, 4)
  for (const tpl of dsl.PLANTILLAS) {
    const b = tpl.crear()
    assert.equal(b.v, 1)
    assert.ok(b.pantallas.length >= 1)
    assert.ok(b.pantallas[0].el.length >= 3)
  }
})

test('calcularDiffBoceto, generarResumenEspacial y serializarParaPrompt generan salida clara', () => {
  const prev = dsl.parseBoceto(
    JSON.stringify({
      v: 1,
      id: 'b-1',
      rev: 1,
      autor: 'hermes',
      titulo: 'Panel',
      viewport: 'movil',
      grid: [12, 24],
      pantallas: [
        {
          id: 'p1',
          nombre: 'Inicio',
          el: [{ id: 'h1', tipo: 'header', x: 0, y: 0, w: 12, h: 2, texto: 'Mi Nube' }],
        },
      ],
    }),
  ).boceto

  const curr = dsl.parseBoceto(
    JSON.stringify({
      v: 1,
      id: 'b-1',
      rev: 2,
      autor: 'usuario',
      base_rev: 1,
      titulo: 'Panel',
      viewport: 'movil',
      grid: [12, 24],
      pantallas: [
        {
          id: 'p1',
          nombre: 'Inicio',
          el: [
            { id: 'h1', tipo: 'header', x: 0, y: 1, w: 12, h: 2, texto: 'Nube' },
            { id: 'b1', tipo: 'boton', x: 2, y: 6, w: 8, h: 2, texto: 'Crear' },
          ],
        },
      ],
    }),
  ).boceto

  const diff = dsl.calcularDiffBoceto(prev, curr)
  assert.ok(diff.some((d) => d.includes('movido p1.h1 (0,0)→(0,1)')))
  assert.ok(diff.some((d) => d.includes('texto p1.h1 "Mi Nube"→"Nube"')))
  assert.ok(diff.some((d) => d.includes('+ p1.b1')))

  const prompt = dsl.serializarParaPrompt(curr, prev)
  assert.ok(prompt.includes('Orden de pantallas: 1. Inicio (p1)'))
  assert.ok(prompt.includes('Cambios respecto a rev 1:'))
  assert.ok(prompt.includes('```boceto\n{'))
})
