// Hermes Bocetos — arranque de la ventana aparte (mismo origen, sin tocar el core).
(function () {
  'use strict'

  window.__HERMES_BOCETOS_STANDALONE = true

  // Vínculo panel → ventana aparte: la sesión y el nonce llegan por URL; sin
  // ambos el panel standalone no carga catálogo, no migra legado y no inserta.
  const link = { sesionId: '', nonce: '' }
  try {
    const sp = new URLSearchParams(location.search || '')
    link.sesionId = String(sp.get('sesion_id') || '').trim()
    link.nonce = String(sp.get('hb_nonce') || '').trim()
  } catch {
    // sin parámetros
  }
  window.__HERMES_BOCETOS_LINK__ = link.sesionId && link.nonce ? link : null

  const scriptUrl = (document.currentScript && document.currentScript.src) || location.href
  const assetsBase = new URL('.', scriptUrl)
  // .../extensions/hermes-bocetos/assets/bocetos-editor.js -> raíz del WebUI
  // (o del mount si cuelga de un subpath). Los dos saltos anteriores caían en
  // /extensions/ y hacían fallar api/extensions/status y static/.
  const webRoot = new URL('../../../', scriptUrl)

  function mostrarEstado(texto, esError) {
    const node = document.getElementById('hb-boot-status')
    if (!node) return
    node.textContent = texto
    node.hidden = !texto
    node.classList.toggle('hb-boot-error', Boolean(esError))
  }

  function cargar(url) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const timer = setTimeout(() => reject(new Error(`Tiempo de espera agotado: ${url}`)), 20000)
      script.src = url
      script.async = false
      script.onload = () => { clearTimeout(timer); resolve() }
      script.onerror = () => { clearTimeout(timer); reject(new Error(`No se pudo cargar ${url}`)) }
      document.head.appendChild(script)
    })
  }

  async function boot() {
    let config = { extensions: [] }
    let sesionOk = true
    try {
      const statusUrl = new URL('api/extensions/status', webRoot).href
      const res = await fetch(statusUrl, { credentials: 'same-origin', cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      config = data && typeof data === 'object' ? data : { extensions: [] }
      if (!Array.isArray(config.extensions)) config.extensions = []
    } catch {
      sesionOk = false
    }
    // Debe fijarse antes de cargar extension_settings.js: su primeFromStatus()
    // solo siembra el inventario de extensiones de confianza la primera vez.
    window.__HERMES_EXTENSION_CONFIG__ = config

    try {
      await cargar(new URL('static/extension_settings.js', webRoot).href)
    } catch {
      // El editor sigue funcionando con el namespace local compatible.
    }

    try {
      await cargar(new URL('bocetos-dsl.js?v=16', assetsBase).href)
      await cargar(new URL('bocetos-lienzo.js?v=16', assetsBase).href)
      await cargar(new URL('bocetos-catalogo.js?v=16', assetsBase).href)
      await cargar(new URL('bocetos-panel.js?v=16', assetsBase).href)
    } catch (error) {
      mostrarEstado(String(error && error.message ? error.message : error), true)
      return
    }

    if (!window.__HERMES_BOCETOS_LINK__) {
      mostrarEstado('Sin vínculo de chat: abre esta ventana desde «Abrir en ventana aparte» del panel. No se insertará en el chat ni se cargará legado.', true)
    } else if (sesionOk) {
      mostrarEstado('', false)
    } else {
      mostrarEstado('No se pudo confirmar la sesión de Hermes. El editor usa el almacenamiento local de este origen.', false)
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})()