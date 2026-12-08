# Hermes Bocetos

Extensión ligera (**0 MB de RAM extra**, **0 dependencias**, **cero parches upstream**) + skill para **Hermes WebUI / Hermes Agent** que permite **promptear con bocetos/wireframes bidireccionales** directamente desde el chat.

## Características

- **Lienzo SVG nativo en grilla fina:** presets de alta densidad (`móvil 24×48`, `tablet 32×40`, `escritorio 48×28`, hasta `96×96`), líneas milimetradas cada 1/4 celdas, zoom `75%–250%` y exportación **PNG 2× HiDPI**.
- **11 figuras prediseñadas editables:** Contenedor, Header, Sidebar, Tarjeta, Botón, Input, Avatar, Texto, Imagen, Lista y Flecha.
- **Edición fluida:** arrastrar con snap, 8 tiradores de redimensión, doble clic para texto inline, anidación automática (`padre`), **selección múltiple por arrastre (marquee)** + `Shift+clic`, borrado/movimiento/duplicado en grupo y `Ctrl+Z` / `Ctrl+Y`.
- **Ventana flotante arrastrable:** botón `✏ Boceto` en el composer (`Alt+B`), acoplable a la derecha o arrastrable libremente por pantalla (hoja completa en móvil `≤ 768 px`), con foco al frente compartido (`window.__hermesWinZ`).
- **Bidireccional Usuario ↔ Hermes:**
  - **Usuario → Hermes:** genera un resumen espacial legible + diff automático (`rev+1`) + bloque compacto ```` ```boceto ```` (`v:1`) con orden de pantallas (`P1 → P2 → ...`).
  - **Hermes → Usuario:** la skill `skill/bocetos/SKILL.md` enseña a Hermes a proponer bocetos editables antes de programar; la extensión renderiza miniaturas SVG en el chat con botones **«Abrir y editar»** y **«Aprobar e implementar»**.
- **Seguridad:** 100 % DOM/SVG nativo (`createElement`/`createElementNS`/`textContent`, **0 `innerHTML`**) y límites estrictos anti-DoS (`≤ 12` pantallas, `≤ 120` elementos/pantalla, `≤ 200` caracteres/texto, `≤ 12 KB`/bloque).

## Estructura del repositorio

```text
hermes-bocetos/
├── webui-extension/
│   ├── manifest.json
│   ├── assets/
│   │   ├── bocetos-dsl.js      # Parser, validador, resumen espacial y diff (puro)
│   │   ├── bocetos-lienzo.js   # Motor SVG interactivo, marquee, zoom y PNG
│   │   ├── bocetos-panel.js    # Integración Hermes WebUI y tarjetas en chat
│   │   └── bocetos.css         # Estilos aislados (--hb-*) responsive
│   └── tests/
│       └── bocetos-dsl.test.mjs
├── skill/
│   └── bocetos/
│       └── SKILL.md            # Skill para que Hermes lea y proponga bocetos v:1
└── install.sh                  # Instalador automático para ~/.hermes
```

## Instalación en Hermes

```bash
./install.sh
```

Si ejecutas `hermes-webui` como servicio systemd, reinícialo después de instalar:

```bash
systemctl restart hermes-webui.service
```

## Pruebas

```bash
node --check webui-extension/assets/bocetos-dsl.js
node --check webui-extension/assets/bocetos-lienzo.js
node --check webui-extension/assets/bocetos-panel.js
node --test webui-extension/tests/bocetos-dsl.test.mjs
```

## Licencia

MIT
