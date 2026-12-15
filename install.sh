#!/usr/bin/env bash
set -euo pipefail

HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_EXT="$SCRIPT_DIR/webui-extension"
SRC_SKILL="$SCRIPT_DIR/skill/bocetos"

EXT_DST="$HERMES_HOME/webui/extensions/hermes-bocetos"
SKILL_DST="$HERMES_HOME/skills/bocetos"
MANIFEST_JSON="$HERMES_HOME/webui/extension-install-manifest.json"

VERSION="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$SRC_EXT/manifest.json")"

mkdir -p "$EXT_DST" "$SKILL_DST" "$SKILL_DST/scripts" "$HERMES_HOME/webui"

# Copia toda la extensión (manifest, editor.html, assets y tests) y la skill completa.
cp -a "$SRC_EXT/." "$EXT_DST/"
cp -a "$SRC_SKILL/SKILL.md" "$SKILL_DST/SKILL.md"
if [ -d "$SRC_SKILL/scripts" ]; then
    cp -a "$SRC_SKILL/scripts/." "$SKILL_DST/scripts/"
fi

python3 - "$MANIFEST_JSON" "$EXT_DST" "$VERSION" <<'PY'
import datetime, json, pathlib, sys

path = pathlib.Path(sys.argv[1])
ext = pathlib.Path(sys.argv[2])
version = sys.argv[3]
path.parent.mkdir(parents=True, exist_ok=True)
if path.exists():
    data = json.loads(path.read_text(encoding="utf-8"))
else:
    data = {"installed": {}}

files = sorted(
    p.relative_to(ext).as_posix() for p in ext.rglob("*") if p.is_file()
)
data.setdefault("installed", {})["hermes-bocetos"] = {
    "version": version,
    "files": files,
    "installed_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
}

tmp = path.with_suffix(".json.tmp")
tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
tmp.chmod(0o600)
tmp.replace(path)
PY

echo "hermes-bocetos $VERSION instalado en:"
echo "  - Extensión: $EXT_DST"
echo "  - Skill:     $SKILL_DST/SKILL.md"
echo "Recarga el WebUI con Ctrl+Shift+R para cargar los assets nuevos (no hace falta reiniciar hermes-webui)."
