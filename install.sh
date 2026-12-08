#!/usr/bin/env bash
set -euo pipefail

HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

EXT_DST="$HERMES_HOME/webui/extensions/hermes-bocetos"
SKILL_DST="$HERMES_HOME/skills/bocetos"
MANIFEST_JSON="$HERMES_HOME/webui/extension-install-manifest.json"

mkdir -p "$EXT_DST" "$SKILL_DST"
cp -a "$SCRIPT_DIR/webui-extension/." "$EXT_DST/"
cp -a "$SCRIPT_DIR/skill/bocetos/SKILL.md" "$SKILL_DST/SKILL.md"

python3 - "$MANIFEST_JSON" <<'PY'
import datetime, json, pathlib, sys

path = pathlib.Path(sys.argv[1])
path.parent.mkdir(parents=True, exist_ok=True)
if path.exists():
    data = json.loads(path.read_text(encoding="utf-8"))
else:
    data = {"installed": {}}

data.setdefault("installed", {})["hermes-bocetos"] = {
    "version": "1.0.0",
    "files": [
        "assets/bocetos-dsl.js",
        "assets/bocetos-lienzo.js",
        "assets/bocetos-panel.js",
        "assets/bocetos.css",
        "manifest.json",
    ],
    "installed_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}

tmp = path.with_suffix(".json.tmp")
tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
tmp.replace(path)
PY

echo "hermes-bocetos instalado en:"
echo "  - Extensión: $EXT_DST"
echo "  - Skill:     $SKILL_DST/SKILL.md"
echo "Reinicia hermes-webui para activar los cambios."
