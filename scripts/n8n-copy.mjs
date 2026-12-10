#!/usr/bin/env node
// Inserta n8n/copy/armar-copy.js y n8n/copy/seleccionar.sql en los workflows de Facebook e Instagram del repo.
// Uso: node scripts/n8n-copy.mjs          (reescribe los JSON)
//      node scripts/n8n-copy.mjs --check  (exit 1 si los JSON no están al día; lo usan las pruebas)
// No toca n8n: el JSON se importa al VPS aparte y con OK de Santiago.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(path.join(RAIZ, p), 'utf8')

export const REDES = {
  facebook: {
    archivo: 'n8n/mr_games_facebook_auto_post.json',
    tabla: 'fb_posts',
    filtroImagen: "p.image_url ~* '\\.(jpe?g|png)(\\?|$)'",
    guarda: '',
  },
  instagram: {
    archivo: 'n8n/mr_games_instagram_auto_post.json',
    tabla: 'ig_posts',
    filtroImagen: "p.image_url ~* '\\.jpe?g(\\?|$)'",
    guarda:
      "if (!/\\.jpe?g(\\?|$)/i.test(p.image_url || '')) {\n" +
      '  throw new Error(`Instagram solo acepta JPEG; la portada de ${p.id} no lo es: ${p.image_url}`);\n' +
      '}\n',
  },
}

export function codigoNodo(red) {
  const modulo = leer('n8n/copy/armar-copy.js').replace(/^export /gm, '')
  return (
    '// GENERADO por scripts/n8n-copy.mjs desde n8n/copy/armar-copy.js: no editar aquí.\n' +
    modulo +
    '\n// --- nodo ---\n' +
    'const p = $input.first().json;\n' +
    REDES[red].guarda +
    `const { caption, formato } = armarCopy(p, { red: '${red}', dia: Number(p.dia), extras: p.extras || [] });\n` +
    'return [{ json: { ...p, caption, formato } }];\n'
  )
}

export function consulta(red) {
  return leer('n8n/copy/seleccionar.sql')
    .replaceAll('{{TABLA}}', REDES[red].tabla)
    .replaceAll('{{FILTRO_IMAGEN}}', REDES[red].filtroImagen)
}

export function generar(red) {
  const wf = JSON.parse(leer(REDES[red].archivo))
  const nodo = (nombre) => {
    const n = wf.nodes.find((x) => x.name === nombre)
    if (!n) throw new Error(`${REDES[red].archivo}: falta el nodo «${nombre}»`)
    return n
  }
  nodo('Armar copy').parameters.jsCode = codigoNodo(red)
  nodo('Seleccionar juego').parameters.query = consulta(red)
  return JSON.stringify(wf, null, 2) + '\n'
}

// Despliegue: parte del export VIVO de n8n (conserva id, credenciales y correos, que no viven en el repo) y cambia
// solo los nodos «Armar copy» y «Seleccionar juego». Falla sin escribir si el export no es el workflow esperado.
export function parchearExport(red, exportado) {
  const lista = Array.isArray(exportado)
  if (lista && exportado.length !== 1) throw new Error(`el export trae ${exportado.length} workflows`)
  const wf = structuredClone(lista ? exportado[0] : exportado)
  const esperado = JSON.parse(leer(REDES[red].archivo)).name
  if (wf.name !== esperado) throw new Error(`export de «${wf.name}», se esperaba «${esperado}»`)
  for (const [nombre, campo, valor] of [['Armar copy', 'jsCode', codigoNodo(red)], ['Seleccionar juego', 'query', consulta(red)]]) {
    const nodos = wf.nodes.filter((x) => x.name === nombre)
    if (nodos.length !== 1) throw new Error(`se esperaba 1 nodo «${nombre}», hay ${nodos.length}`)
    nodos[0].parameters[campo] = valor
  }
  return lista ? [wf] : wf
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const i = process.argv.indexOf('--aplicar')
  if (i > 0) {
    // node scripts/n8n-copy.mjs --aplicar facebook|instagram export.json salida.json
    const [red, entrada, salida] = process.argv.slice(i + 1)
    if (!REDES[red] || !entrada || !salida) { console.error('uso: --aplicar facebook|instagram export.json salida.json'); process.exit(2) }
    writeFileSync(salida, JSON.stringify(parchearExport(red, JSON.parse(readFileSync(entrada, 'utf8'))), null, 2) + '\n')
    console.log(`${red}: «Armar copy» y «Seleccionar juego» actualizados en ${salida}`)
    process.exit(0)
  }
  const check = process.argv.includes('--check')
  let desactualizado = false
  for (const red of Object.keys(REDES)) {
    const nuevo = generar(red)
    if (nuevo === leer(REDES[red].archivo)) continue
    if (check) {
      console.error(`${REDES[red].archivo} no está al día: corre node scripts/n8n-copy.mjs`)
      desactualizado = true
    } else {
      writeFileSync(path.join(RAIZ, REDES[red].archivo), nuevo)
      console.log(`actualizado ${REDES[red].archivo}`)
    }
  }
  process.exit(desactualizado ? 1 : 0)
}
