# Hermes Bocetos

Extensión ligera (**0 MB de RAM extra**, **0 dependencias**, **cero parches upstream**) + skill para **Hermes WebUI / Hermes Agent** que permite **promptear con bocetos/wireframes bidireccionales** directamente desde el chat.

Versión actual: **2.3.0** (`manifest.json`, assets con `?v=16`).

## Características

- **Lienzo SVG nativo en grilla fina:** presets de alta densidad (`móvil 24×48`, `tablet 32×40`, `escritorio 48×28`, hasta `96×96`), líneas milimetradas cada 1/4 celdas, zoom `75%–250%` y exportación **PNG 2× HiDPI**.
- **11 figuras prediseñadas editables:** Contenedor, Header, Sidebar, Tarjeta, Botón, Input, Avatar, Texto, Imagen, Lista y Flecha.
- **Edición fluida:** arrastrar con snap, 8 tiradores de redimensión, doble clic para texto inline, anidación automática (`padre`), **selección múltiple por arrastre (marquee)** + `Shift+clic`, borrado/movimiento/duplicado en grupo y `Ctrl+Z` / `Ctrl+Y`.
- **Ventana flotante arrastrable:** botón `✏ Boceto` en el composer (`Alt+B`), acoplable a la derecha o arrastrable libremente por pantalla, con foco al frente compartido (`window.__hermesWinZ`).
- **Ventana independiente (`editor.html`):** se abre desde **⋯ → Ventana aparte** del panel, con `sesion_id` y `hb_nonce` en la URL para reconocer la conversación y su catálogo; rinde el nivel `amplio` (~1280 px).
- **Niveles responsive por ancho real del panel:** `compacto` ≤ 480 px, `medio` 481–620 px y `amplio` > 620 px, con capas e inspector plegables y hojas en móvil. El panel acoplado se queda en `medio`; `amplio` se alcanza en `editor.html`.
- **Opción C — catálogo local versionado por conversación:** alternativas con **Principal fijada**, pestañas recientes y vista **Todos** (lista o galería de miniaturas); revisiones inmutables por `id` + `rev`, borradores separados, clonar/duplicar, favoritas, renombrar, eliminar con confirmación y migración del legado. Historial, vista y geometría quedan aislados por diseño y conversación.
- **Comparador A/B:** dos diseños lado a lado con selectores independientes y lados inertes; comparar no modifica los originales.
- **Transiciones PC / tablet / móvil:** las seis transiciones dirigidas conservan una referencia geométrica estable por pantalla y elemento; sin ediciones, volver al formato original recupera la geometría exacta (sin deriva por redondeo) y evita solapes nuevos entre hermanos.
- **Bidireccional Usuario ↔ Hermes:**
  - **Usuario → Hermes:** genera un resumen espacial legible + diff automático (`rev+1`) + bloque compacto ```` ```boceto ```` (`v:1`) con orden de pantallas (`P1 → P2 → ...`) del diseño activo enviado a su chat de origen.
  - **Hermes → Usuario:** la skill `skill/bocetos/SKILL.md` enseña a Hermes a proponer bocetos editables, alternativas completas y validar prototipos antes de programar; la extensión renderiza miniaturas SVG en el chat con botones **«Abrir y editar»** y **«Aprobar e implementar»**.
- **Seguridad:** 100 % DOM/SVG nativo (`createElement`/`createElementNS`/`textContent`, **0 `innerHTML`**) y límites estrictos anti-DoS (`≤ 12` pantallas, `≤ 120` elementos/pantalla, `≤ 200` caracteres/texto, `≤ 24 KB`/bloque).

## Estructura del repositorio

```text
hermes-bocetos/
├── webui-extension/
│   ├── manifest.json           # Versión y assets (?v=16)
│   ├── editor.html             # Ventana independiente del editor
│   ├── assets/
│   │   ├── bocetos-dsl.js      # Parser, validador, resumen espacial y diff (puro)
│   │   ├── bocetos-lienzo.js   # Motor SVG interactivo, marquee, zoom y PNG
│   │   ├── bocetos-catalogo.js # Catálogo local versionado por conversación (opción C)
│   │   ├── bocetos-editor.js   # Arranque de editor.html (ventana independiente)
│   │   ├── bocetos-panel.js    # Integración Hermes WebUI, tarjetas y transiciones
│   │   └── bocetos.css         # Estilos aislados (--hb-*) responsive
│   └── tests/
│       ├── bocetos-dsl.test.mjs
│       └── bocetos-catalogo.test.mjs
├── skill/
│   └── bocetos/
│       ├── SKILL.md            # Skill para que Hermes lea y proponga bocetos v:1
│       └── scripts/
│           └── boceto_a_html.py # Vista HTML de apoyo para revisar bocetos
└── install.sh                  # Instalador automático para ~/.hermes
```

## Instalación en Hermes

```bash
./install.sh
```

El instalador lee la versión de `webui-extension/manifest.json`, copia toda la extensión
(`manifest.json`, `editor.html`, `assets/` y `tests/`) y la skill completa en
`$HERMES_HOME` (por defecto `~/.hermes`), y actualiza de forma idempotente
`webui/extension-install-manifest.json` con la versión y la lista real de archivos instalados.

No hace falta reiniciar `hermes-webui`: si ya tenías el WebUI abierto, recarga con
`Ctrl+Shift+R` para cargar los assets nuevos.

## Pruebas

```bash
bash -n install.sh
node --check webui-extension/assets/bocetos-dsl.js
node --check webui-extension/assets/bocetos-lienzo.js
node --check webui-extension/assets/bocetos-catalogo.js
node --check webui-extension/assets/bocetos-editor.js
node --check webui-extension/assets/bocetos-panel.js
node --test webui-extension/tests/bocetos-dsl.test.mjs webui-extension/tests/bocetos-catalogo.test.mjs
```

## Licencia

MIT
