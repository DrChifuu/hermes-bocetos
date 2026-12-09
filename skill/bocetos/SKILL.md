---
name: bocetos
description: Diseña e itera bocetos visuales interactivos (wireframes en grilla) con el usuario mediante bloques ```boceto (v:1) antes de programar interfaces, pantallas, apps o dashboards.
---

# Hermes Bocetos (` ```boceto `)

Usa esta skill para acordar visualmente la distribución, jerarquía y flujo de pantallas con el usuario antes de escribir código grande. Hermes WebUI renderiza los bloques ` ```boceto ` como tarjetas interactivas editables; el usuario puede mover/redimensionar elementos y devolver `rev+1`.

## Cuándo activarla

- Cuando el usuario pida diseñar una interfaz, pantalla, app móvil, página web o dashboard.
- Cuando haya ambigüedad visual o el usuario pida sugerencias de distribución antes de programar.
- Siempre que el usuario envíe un bloque ` ```boceto ` (o pida ajustar uno existente).

## Esquema exacto (`v: 1`)

Emite el bloque en **JSON válido compacto** (sin comentarios ni trailing commas) dentro de ` ```boceto `:

- `v`: `1` (entero obligatorio)
- `id`: identificador corto único del boceto (ej. `"panel-notas"`)
- `rev`: número de revisión entero (`1`, `2`, ...)
- `autor`: `"hermes"` (el usuario envía `"usuario"`)
- `base_rev`: revisión sobre la que se construye (`0` si es nuevo, o `rev` previo)
- `titulo`: título breve del boceto
- `viewport`: `"movil"` (`grid: [24, 48]`), `"tablet"` (`grid: [32, 40]`) o `"escritorio"` (`grid: [48, 28]`)
- `grid`: `[cols, rows]` coincidente con `viewport`
- `pantallas`: arreglo de `{ "id": "p1", "nombre": "Pantalla 1", "el": [...] }`
  - Cada elemento en `el`: `{ "id", "tipo", "x", "y", "w", "h", "texto", "padre"?, "ir"?, "nota"?, "color"?, "relleno"?, "tam"?, "alin"?, "negrita"? }`
  - `padre` (opcional): `id` de un `contenedor` o `tarjeta` que lo contiene
  - `ir` (opcional): `id` de otra pantalla a la que navega (ej. `"p2"`)
  - `nota` (opcional): aclaración breve de comportamiento
  - `color` (opcional): `"neutro" | "azul" | "verde" | "ambar" | "rojo" | "morado" | "cian" | "rosa"`
  - `relleno` (opcional): `"suave" | "solido" | "borde"`
  - `tam` (opcional): `"sm" | "md" | "lg" | "xl"`
  - `alin` (opcional): `"izq" | "centro" | "der"`
  - `negrita` (opcional): `true`
- `flujo`: arreglo opcional de transiciones como objetos `{ "de": "p1.e4", "a": "p2", "texto": "Crear nota" }` (coincide con el formato canónico de `bocetos-dsl.js`)

## Tipos válidos (11)

`contenedor`, `header`, `sidebar`, `tarjeta`, `boton`, `input`, `avatar`, `texto`, `imagen`, `lista`, `flecha`

## Reglas de oro

1. **JSON estricto:** solo JSON válido dentro de ` ```boceto ` (sin comentarios `//`, sin comas finales).
2. **Límites:** máximo `12` pantallas, máximo `120` elementos por pantalla, `texto <= 200` caracteres, bloque `<= 24 KB`, coordenadas enteras dentro del `grid` (`0 <= x < cols`, `0 <= y < rows`, `x + w <= cols`, `y + h <= rows`).
3. **Un boceto concreto primero:** si hay ambigüedad visual, propón 1 boceto limpio y editable antes de escribir código extenso.
4. **Respeto exacto a `rev+1`:** cuando el usuario edite y reenvíe un boceto (`rev+1`), respeta fielmente sus nuevas posiciones, tamaños, textos y orden de pantallas al iterar o implementar.

## Ejemplo válido

```boceto
{"v":1,"id":"notas-movil","rev":1,"autor":"hermes","base_rev":0,"titulo":"Notas móvil","viewport":"movil","grid":[24,48],"pantallas":[{"id":"p1","nombre":"Listado","el":[{"id":"e1","tipo":"header","x":0,"y":0,"w":24,"h":3,"texto":"Notas"},{"id":"e2","tipo":"input","x":2,"y":5,"w":20,"h":3,"texto":"Buscar..."},{"id":"e3","tipo":"tarjeta","x":2,"y":10,"w":20,"h":9,"texto":"Urgente","ir":"p2"},{"id":"e4","tipo":"boton","x":15,"y":41,"w":7,"h":3,"texto":"+ Nota","ir":"p2"}]},{"id":"p2","nombre":"Editor","el":[{"id":"e5","tipo":"header","x":0,"y":0,"w":24,"h":3,"texto":"Editar nota","ir":"p1"},{"id":"e6","tipo":"input","x":2,"y":5,"w":20,"h":3,"texto":"Título"},{"id":"e7","tipo":"contenedor","x":2,"y":10,"w":20,"h":24,"texto":"Contenido"}]}],"flujo":[{"de":"p1.e4","a":"p2","texto":"Crear nota"}]}
```
