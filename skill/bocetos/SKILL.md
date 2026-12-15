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

## Alternativas completas en una conversación

1. Si se piden varias propuestas, entrega un bloque editable por alternativa con título descriptivo e `id` distinto. Reserva `pantallas` para los pasos de una misma propuesta y `rev` para sus revisiones. Al duplicar desde la principal, copia todo el documento y sus enlaces con un ID de documento nuevo, `rev: 1` y `base_rev: 0`.
2. Para el editor expandido, el usuario prefiere Principal fijada y pestañas recientes arriba, «Todos» con lista o galería de miniaturas y comparación de dos diseños lado a lado sin modificar los originales. Separa «+ Alternativa» (en blanco o desde la principal) de «+ Pantalla». Es una preferencia de diseño: verifica qué controles están instalados antes de anunciarlos.
3. Agrupa los bloques cargados por conversación e ID, no por título. Conserva versiones y borradores separados. Prueba editar A, abrir B, deshacer en B y volver a A: navegar no debe crear una edición ni cambiar el historial de A. Repite tras recargar y en otro chat con el mismo ID. Comprueba que solo se envía el diseño activo a su chat de origen.

## Validación de prototipos navegables

1. Prepara un JSON por viewport. Cruza cada requisito con su control en ambas versiones: en formularios de ajustes, identifica el valor efectivo, su origen, el alcance temporal o persistente y qué error impide guardar.
2. Valida el JSON con el parser instalado `bocetos-dsl.js` sin reparaciones. Comprueba los destinos esperados de `ir` y `flujo` para Guardar, Cancelar y Volver desde cada entrada: una pantalla existente también puede ser el destino equivocado.
3. Si entregas un visor HTML, regénéralo desde los JSON finales y compara los datos embebidos con ambos originales. Prueba las rutas en Obscura, el foco tras navegar, las flechas entre pestañas y el desborde horizontal en móvil. Renueva las capturas tras corregir.
4. Entrega la revisión validada en el chat cuando pidan Bocetos. Distingue navegación simulada de persistencia o ejecución real: pulsar Guardar en el visor no prueba que el producto guarde.

## Antes de enviar un bloque `boceto`

- Cuando el usuario pide «ver los bocetos» o que el plan incluya bocetos, entrégalos como bloques ` ```boceto ` en el mensaje: es lo que la extensión pinta y permite editar. No los sustituyas por capturas PNG ni por un HTML enlazado.
- Valida cada bloque con el parser instalado (expone `module.exports`):

```bash
node -e 'const fs=require("fs"),d=require("/root/.hermes/webui/extensions/hermes-bocetos/assets/bocetos-dsl.js");const b=JSON.parse(fs.readFileSync("boceto.json","utf8"));const r=d.validarYRepararBoceto(JSON.parse(JSON.stringify(b)));console.log(r.ok, r.boceto.pantallas.map(p=>p.el.length).join("/"))'
```

- Compara la geometría del resultado con la entrada (`x,y,w,h,tipo,texto` por pantalla y elemento): si el validador cambió algo, recortó por salirse de la grilla; corrige antes de enviar. Revisa también solapes entre hermanos (ignorando padre-hijo) y que cada hijo caiga dentro de su `padre`.
- En escritorio (48 columnas) un botón de 15–20 caracteres pide 10–12 columnas y `tam:"sm"`; subtítulos y avisos largos van con `h:2` porque con `h:1` el texto se corta si parte la línea. Deja aire: una fila de notas suele medir 3–4 de alto.
- `scripts/boceto_a_html.py` pinta la grilla en una columna estrecha tipo teléfono aunque el `viewport` sea `escritorio`: su recorte de texto no representa el panel real del chat. Para juzgar el render usa la extensión; si miras la vista previa, genera un JSON por pantalla y captura con `obscura … --screenshot`.

## Cambios entre PC, celular y tablet

Cuando el fallo aparece solo al cambiar de formato, conserva la primera visualización como referencia: no rediseñes la carga inicial ni sustituyas el boceto por tres ejemplos independientes. Distingue el selector de dispositivo (`viewport` y `grid`) del ancho del panel del editor.

1. Registra por pantalla e ID la geometría `(x,y,w,h)`, los padres y enlaces antes del primer cambio. Sigue el evento `change` de `vpSelect` en `bocetos-panel.js`: comprueba qué coordenadas llegan al validador, porque recortar a los límites de otra grilla no equivale a redistribuir.
2. Prueba con el mismo boceto las seis transiciones dirigidas y ciclos repetidos en el panel y en `editor.html`. Compara con la referencia: sin ediciones, volver al formato original debe recuperar exactamente la geometría, sin deriva por redondeo. Revisa recortes y solapes nuevos entre hermanos, no la superposición intencional de hijos y padres.
3. Mueve en tablet un elemento redistribuido a una posición libre que otro hermano ocupa en PC. Vuelve a PC y comprueba que ambos siguen visibles sin solaparse; las referencias de distintas grillas pueden colisionar aunque cada vista original sea válida. Verifica ida y vuelta, recarga y deshacer/rehacer sin descartar la edición.
4. Fuerza una transición inválida y exige aviso visible, selector restaurado y guardado e historial intactos. Limpia una pantalla, comprueba que se eliminan solo sus referencias geométricas y deshaz para recuperar elementos y referencias juntos.
5. Antes de ejecutar pruebas de varias ventanas, revisa qué navegador lanza cada opción del arnés, incluidos sus procesos secundarios. Usa solo Obscura. Separa en el informe la recepción simulada en una página de la propagación comprobada entre dos ventanas reales: lo primero valida el receptor, no el transporte.

## La herramienta que lo renderiza

Los bloques los pinta la extensión `hermes-bocetos` (2.3.x), no el DSL por sí solo: trae zoom, tiradores laterales, ventana independiente (`editor.html`), tres niveles por **ancho real del panel** —`compacto` ≤480 px, `medio` 481–620 px, `amplio` >620 px— con capas e inspector plegables, y desde 2.3.0 un **catálogo local por conversación**: barra superior con Principal fijada + alternativas recientes + «Todos (N)», modal con lista/galería de miniaturas reales, revisiones históricas, duplicar/renombrar/favorita/eliminar con confirmación y comparador A/B de dos diseños sin alterar los originales. «Nueva alternativa» (en blanco o desde la principal) vive en esa barra; «+ Pantalla» sigue en la barra inferior y solo modifica el diseño activo. El panel acoplado se queda en `medio` (~580 px) porque su ancho lo fija el layout del chat: `amplio`
(~1280 px) solo se alcanza en `editor.html`. No reportes como regresión que el panel acoplado no
llegue a `amplio`; verifica ese nivel en la ventana independiente.

Esta skill define el *contrato de datos*. Para cambiar la interfaz (cierre, niveles, capas, inspector) ve a `hermes-webui-extension`; editar el DSL no arregla la UI. Antes de publicar, coteja `sha256sum` del candidato contra la extensión instalada. Si coinciden, evita republicar: verifica también los assets servidos con la versión del manifest y el comportamiento del control real antes de atribuir el problema a caché.

## Abrir la ventana aparte (`editor.html`)

La ventana independiente solo se abre desde el panel: **Alt+B** o el botón **✏ Boceto** y luego
**⋯ → Ventana aparte**. El botón arma `editor.html?sesion_id=<chat>&hb_nonce=<n>` y guarda el nonce
en `localStorage`; con eso la ventana reconoce la conversación y su catálogo. Abrir
`…/hermes-bocetos/editor.html` a pelo (marcador, enlace pegado) deja el editor atenuado con
«Sin vínculo de chat» y «Sin sesión confirmada», aunque la extensión esté sana. Ante una captura
así, mira la URL antes de buscar una regresión: sin `sesion_id` y `hb_nonce` no hay fallo que
arreglar. No entregues al usuario una URL directa a `editor.html`: indícale el botón del panel. Los
bocetos se guardan por conversación, así que hay que abrir el chat donde se generaron o el panel
sale vacío.

## Repositorio público y sincronía

El código público vive en `https://github.com/DrChifuu/hermes-bocetos` (rama `main`): `webui-extension/` es la copia de la extensión instalada en `/root/.hermes/webui/extensions/hermes-bocetos`, `skill/bocetos/` es esta skill más `scripts/boceto_a_html.py`, y `install.sh` lee la versión del manifest. La carpeta instalada **no es un repo git**: para publicar, clona el repositorio, copia el árbol del candidato sobre `webui-extension/`, sincroniza `skill/bocetos/SKILL.md` con la copia instalada y no subas evidencia interna ni `CAMBIOS.md`. Verifica el push leyendo el árbol remoto (`gh api repos/<owner>/<repo>/contents/...` → `base64 -d | sha256sum` contra el archivo local) y no solo el mensaje de `git push`. Al editar esta skill localmente, recuerda que la copia del repositorio queda desfasada hasta el siguiente push.

## Ejemplo válido

```boceto
{"v":1,"id":"notas-movil","rev":1,"autor":"hermes","base_rev":0,"titulo":"Notas móvil","viewport":"movil","grid":[24,48],"pantallas":[{"id":"p1","nombre":"Listado","el":[{"id":"e1","tipo":"header","x":0,"y":0,"w":24,"h":3,"texto":"Notas"},{"id":"e2","tipo":"input","x":2,"y":5,"w":20,"h":3,"texto":"Buscar..."},{"id":"e3","tipo":"tarjeta","x":2,"y":10,"w":20,"h":9,"texto":"Urgente","ir":"p2"},{"id":"e4","tipo":"boton","x":15,"y":41,"w":7,"h":3,"texto":"+ Nota","ir":"p2"}]},{"id":"p2","nombre":"Editor","el":[{"id":"e5","tipo":"header","x":0,"y":0,"w":24,"h":3,"texto":"Editar nota","ir":"p1"},{"id":"e6","tipo":"input","x":2,"y":5,"w":20,"h":3,"texto":"Título"},{"id":"e7","tipo":"contenedor","x":2,"y":10,"w":20,"h":24,"texto":"Contenido"}]}],"flujo":[{"de":"p1.e4","a":"p2","texto":"Crear nota"}]}
```
