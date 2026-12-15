#!/usr/bin/env python3
"""Convierte uno o varios bocetos (DSL ```boceto v:1) en HTML para revisarlos grandes.

Uso:
    python3 boceto_a_html.py entrada.json salida/ [--titulo "Comparativa"]

- entrada.json: un boceto, una lista de bocetos o {"sketches": [...]}.
- Genera <salida>/<id>.html por boceto y <salida>/index.html con la primera
  pantalla de cada uno (esa página cabe en 1280x720, la captura de Obscura).
- Geometría fiel: cada elemento se posiciona con x/cols, y/rows en porcentaje.

Render a PNG (viewport fijo 1280x720):
    obscura --allow-private-network fetch --wait 2 \
        --screenshot salida/index.png "file://$PWD/salida/index.html"

Servir en LAN:
    python3 -m http.server 8099 --bind 0.0.0.0 --directory salida
"""
import html
import json
import os
import sys

CSS = """
:root{--bg:#0b1220;--card:#111a2b;--line:#22304a;--txt:#e8eefc;--dim:#93a3bd;
--amber:#f59e0b;--amber-bg:rgba(245,158,11,.16);--panel:#162034;--input:#1b2740}
*{box-sizing:border-box}
body{margin:0;padding:16px 18px;background:var(--bg);color:var(--txt);
font:14px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif}
h1{font-size:20px;margin:0 0 4px}
.sub{color:var(--dim);margin:0 0 22px;font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(560px,1fr));gap:26px}
.prop{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px}
.prop h2{font-size:15px;margin:0 0 2px}
.prop p{color:var(--dim);font-size:12px;margin:0 0 12px}
.phones{display:flex;gap:18px;flex-wrap:wrap}
.phone{width:262px}
.cap{font-size:12px;color:var(--dim);margin-bottom:6px}
.canvas{position:relative;width:262px;height:524px;background:#0e1626;
border:8px solid #1d2941;border-radius:26px;overflow:hidden}
.el{position:absolute;border-radius:7px;display:flex;align-items:center;
justify-content:center;text-align:center;font-size:10px;padding:2px;overflow:hidden;
color:var(--txt)}
.header{background:#0a1a33;border-bottom:1px solid var(--line);font-weight:700;
font-size:12px;justify-content:flex-start;padding-left:10px;border-radius:0}
.tarjeta{background:var(--panel);border:1px solid var(--line)}
.contenedor{background:#0f1a2e;border:1px dashed #33486b}
.boton{background:var(--amber-bg);border:1px solid var(--amber);color:#fde68a;font-weight:600}
.input{background:var(--input);border:1px solid var(--line);color:var(--dim);
justify-content:flex-start;padding-left:8px}
.texto{background:transparent;color:var(--txt)}
.avatar{background:var(--amber);color:#111;border-radius:50%;font-weight:700;font-size:12px}
.lista{background:var(--panel);border:1px solid var(--line)}
.flecha{background:transparent;color:var(--amber)}
body.compacta .grid{grid-template-columns:repeat(4,1fr);gap:14px}
body.compacta .phone,body.compacta .canvas{width:258px}
body.compacta .canvas{height:516px;border-width:8px}
body.compacta .prop{padding:10px}
body.compacta .prop h2{font-size:12px}
body.compacta .cap{font-size:11px}
"""


def render_pantalla(pantalla, cols, rows):
    piezas = []
    for e in pantalla.get("el", []):
        estilo = "left:%.3f%%;top:%.3f%%;width:%.3f%%;height:%.3f%%" % (
            e["x"] / cols * 100, e["y"] / rows * 100,
            e["w"] / cols * 100, e["h"] / rows * 100)
        piezas.append('<div class="el ' + str(e.get("tipo", "texto")) + '" style="' +
                      estilo + '">' + html.escape(str(e.get("texto", ""))) + '</div>')
    return ('<div class="phone"><div class="cap">' +
            html.escape(str(pantalla.get("nombre", pantalla.get("id", "")))) +
            '</div><div class="canvas">' + "".join(piezas) + '</div></div>')


def pagina(bocetos, titulo, subtitulo, solo_primera=False):
    tarjetas = []
    for sk in bocetos:
        cols, rows = sk.get("grid", [24, 48])
        pantallas = sk.get("pantallas", [])
        if solo_primera:
            pantallas = pantallas[:1]
        cuerpo = "".join(render_pantalla(p, cols, rows) for p in pantallas)
        tarjetas.append('<section class="prop"><h2>' + html.escape(str(sk.get("titulo", sk.get("id", "")))) +
                        '</h2><p>' + html.escape(str(sk.get("id", ""))) + ' · rev ' +
                        str(sk.get("rev", 1)) + '</p><div class="phones">' + cuerpo +
                        '</div></section>')
    clase = ' class="compacta"' if len(bocetos) > 1 else ""
    return ('<!doctype html><html lang="es"><meta charset="utf-8"><title>' +
            html.escape(titulo) + '</title><style>' + CSS + '</style><body' + clase +
            '><h1>' + html.escape(titulo) + '</h1><p class="sub">' + html.escape(subtitulo) +
            '</p><div class="grid">' + "".join(tarjetas) + '</div></body></html>')


def cargar(ruta):
    with open(ruta, encoding="utf-8") as f:
        datos = json.load(f)
    if isinstance(datos, dict) and "sketches" in datos:
        return datos["sketches"]
    return datos if isinstance(datos, list) else [datos]


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    entrada, salida = argv[1], argv[2]
    titulo = "Bocetos"
    if "--titulo" in argv:
        titulo = argv[argv.index("--titulo") + 1]
    bocetos = cargar(entrada)
    os.makedirs(salida, exist_ok=True)
    escritos = []
    for sk in bocetos:
        nombre = str(sk.get("id", "boceto")) + ".html"
        ruta = os.path.join(salida, nombre)
        with open(ruta, "w", encoding="utf-8") as f:
            f.write(pagina([sk], str(sk.get("titulo", nombre)), "Boceto · grilla " +
                           "x".join(str(n) for n in sk.get("grid", [24, 48]))))
        escritos.append(ruta)
    indice = os.path.join(salida, "index.html")
    with open(indice, "w", encoding="utf-8") as f:
        f.write(pagina(bocetos, titulo, "Comparativa · primera pantalla de cada boceto",
                       solo_primera=True))
    escritos.append(indice)
    print("\n".join(escritos))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
