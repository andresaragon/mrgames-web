#!/usr/bin/env node
// Migra las portadas PNG de product-images a WebP (600x900 máx., sin ampliar).
//
// Uso (desde la raíz de mrgames-web):
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/migrar_portadas_webp.js <fase> [--dry]
//
// Fases, en orden (cada una es idempotente):
//   medir       tamaño total del bucket y de los PNG de portadas (solo lectura)
//   respaldo    descarga los PNG referenciados por products a BACKUP_DIR (fuera del repo)
//   convertir   convierte desde el respaldo y sube <ruta>.webp (cacheControl 1 año)
//   actualizar  products.image_url y social_queue: ruta .png -> .webp
//   verificar   GET 200 de cada URL nueva; busca rutas viejas en BD; no borra nada
//   borrar      elimina los PNG del bucket (Storage API); exige que verificar pase
//
// La clave service_role SOLO por variable de entorno. Nunca se imprime.
// El bucket se comparte con AI_Youtube (reels): solo se tocan los objetos que
// products.image_url referencia como PNG; nada más.

const fs = require('fs')
const os = require('os')
const path = require('path')
const { createClient } = require('@supabase/supabase-js')
const sharp = require('sharp')

const URL_BASE = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://qktctzsdfqhezhbeshru.supabase.co'
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const BUCKET = 'product-images'
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(os.homedir(), 'respaldos', 'product-images-png-2026-12-09')
const MAX_W = 600
const MAX_H = 900
const QUALITY = 80
const CACHE = '31536000'
const PUBLIC_PREFIX = `${URL_BASE}/storage/v1/object/public/${BUCKET}/`

const fase = process.argv[2]
const dry = process.argv.includes('--dry')

if (!KEY) {
  console.error('Falta SUPABASE_SERVICE_ROLE_KEY en el entorno.')
  process.exit(2)
}
const supabase = createClient(URL_BASE, KEY, { auth: { persistSession: false } })

const toWebp = (p) => p.replace(/\.png$/i, '.webp')
const fmt = (n) => `${n} B (${(n / 1048576).toFixed(2)} MiB)`

async function allProducts() {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('products')
      .select('id, slug, image_url')
      .range(from, from + 999)
    if (error) throw new Error(`products: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) break
  }
  return rows
}

// Objetos PNG del bucket que usan los productos: { storagePath, url, ids[] }
async function pngsDeProductos() {
  const map = new Map()
  for (const p of await allProducts()) {
    if (!p.image_url || !p.image_url.startsWith(PUBLIC_PREFIX)) continue
    const rel = decodeURIComponent(p.image_url.slice(PUBLIC_PREFIX.length).split('?')[0])
    if (!/\.png$/i.test(rel)) continue
    if (!map.has(rel)) map.set(rel, { storagePath: rel, ids: [] })
    map.get(rel).ids.push(p.id)
  }
  return [...map.values()]
}

// Recorre el bucket y suma bytes (metadata.size) por prefijo de primer nivel.
async function listarBucket(prefix = '') {
  const out = []
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: 100, offset })
    if (error) throw new Error(`list ${prefix}: ${error.message}`)
    for (const it of data) {
      const full = prefix ? `${prefix}/${it.name}` : it.name
      if (it.id === null) out.push(...(await listarBucket(full)))
      else out.push({ path: full, size: it.metadata?.size ?? 0 })
    }
    if (data.length < 100) break
  }
  return out
}

async function medir() {
  const objs = await listarBucket()
  const total = objs.reduce((a, o) => a + o.size, 0)
  const porPrefijo = {}
  for (const o of objs) {
    const k = o.path.includes('/') ? o.path.split('/')[0] : '(raíz)'
    porPrefijo[k] = porPrefijo[k] || { n: 0, bytes: 0 }
    porPrefijo[k].n++
    porPrefijo[k].bytes += o.size
  }
  const png = objs.filter((o) => /\.png$/i.test(o.path))
  console.log(`Bucket ${BUCKET}: ${objs.length} objetos, ${fmt(total)}`)
  for (const [k, v] of Object.entries(porPrefijo)) console.log(`  ${k}: ${v.n} objetos, ${fmt(v.bytes)}`)
  console.log(`PNG en el bucket: ${png.length}, ${fmt(png.reduce((a, o) => a + o.size, 0))}`)
  const usados = await pngsDeProductos()
  const set = new Set(usados.map((u) => u.storagePath))
  const mios = objs.filter((o) => set.has(o.path))
  console.log(`PNG referenciados por products: ${usados.length} (${fmt(mios.reduce((a, o) => a + o.size, 0))})`)
  return { total, objs }
}

async function respaldo() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  const lista = await pngsDeProductos()
  const manifest = []
  let n = 0
  for (const it of lista) {
    const dest = path.join(BACKUP_DIR, it.storagePath)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    if (!fs.existsSync(dest) || fs.statSync(dest).size === 0) {
      if (dry) { n++; continue }
      const { data, error } = await supabase.storage.from(BUCKET).download(it.storagePath)
      if (error) { console.error(`✗ ${it.storagePath}: ${error.message}`); process.exitCode = 1; continue }
      fs.writeFileSync(dest, Buffer.from(await data.arrayBuffer()))
    }
    manifest.push({ path: it.storagePath, bytes: fs.existsSync(dest) ? fs.statSync(dest).size : 0, ids: it.ids })
    n++
  }
  if (!dry) fs.writeFileSync(path.join(BACKUP_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))
  console.log(`Respaldo: ${n}/${lista.length} archivos en ${BACKUP_DIR}`)
}

async function convertir() {
  const manifestPath = path.join(BACKUP_DIR, 'manifest.json')
  if (!fs.existsSync(manifestPath)) throw new Error('No hay respaldo: corre la fase "respaldo" primero.')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  let antes = 0
  let despues = 0
  let fallos = 0
  for (const it of manifest) {
    const src = path.join(BACKUP_DIR, it.path)
    const buf = await sharp(src)
      .rotate()
      .resize({ width: MAX_W, height: MAX_H, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toBuffer()
    antes += fs.statSync(src).size
    despues += buf.length
    if (dry) continue
    const { error } = await supabase.storage.from(BUCKET).upload(toWebp(it.path), buf, {
      contentType: 'image/webp',
      cacheControl: CACHE,
      upsert: true,
    })
    if (error) { console.error(`✗ ${it.path}: ${error.message}`); fallos++ }
  }
  console.log(`Convertidas: ${manifest.length - fallos}/${manifest.length}. PNG ${fmt(antes)} -> WebP ${fmt(despues)}`)
  if (fallos) process.exit(1)
}

// Reemplaza rutas viejas en cualquier valor (texto o JSON) de una fila.
function reemplazar(valor, pares) {
  if (typeof valor === 'string') {
    let s = valor
    for (const [a, b] of pares) s = s.split(a).join(b)
    return s
  }
  if (Array.isArray(valor)) return valor.map((v) => reemplazar(v, pares))
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, reemplazar(v, pares)]))
  }
  return valor
}

async function actualizar() {
  const manifest = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'manifest.json'), 'utf8'))
  const pares = manifest.map((m) => [`${BUCKET}/${m.path}`, `${BUCKET}/${toWebp(m.path)}`])

  // products: solo image_url.
  let np = 0
  for (const p of await allProducts()) {
    if (!p.image_url) continue
    const nuevo = reemplazar(p.image_url, pares)
    if (nuevo === p.image_url) continue
    np++
    if (dry) continue
    const { error } = await supabase.from('products').update({ image_url: nuevo }).eq('id', p.id)
    if (error) throw new Error(`products ${p.id}: ${error.message}`)
  }
  console.log(`products.image_url actualizadas: ${np}`)

  // social_queue: no se conoce el esquema; se revisa cada columna de cada fila.
  let nq = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('social_queue').select('*').range(from, from + 999)
    if (error) { console.log(`social_queue: ${error.message} (omitida)`); break }
    for (const row of data) {
      const cambios = {}
      for (const [col, val] of Object.entries(row)) {
        if (val === null || col === 'id') continue
        const nuevo = reemplazar(val, pares)
        if (JSON.stringify(nuevo) !== JSON.stringify(val)) cambios[col] = nuevo
      }
      if (!Object.keys(cambios).length) continue
      nq++
      if (dry) { console.log(`  social_queue ${row.id}: columnas ${Object.keys(cambios).join(', ')}`); continue }
      const { error: e2 } = await supabase.from('social_queue').update(cambios).eq('id', row.id)
      if (e2) throw new Error(`social_queue ${row.id}: ${e2.message}`)
    }
    if (data.length < 1000) break
  }
  console.log(`social_queue filas actualizadas: ${nq}`)
}

async function verificar() {
  const manifest = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'manifest.json'), 'utf8'))
  let mal = 0
  for (const m of manifest) {
    const url = `${PUBLIC_PREFIX}${toWebp(m.path)}`
    const r = await fetch(url, { method: 'GET' })
    const tipo = r.headers.get('content-type')
    if (r.status !== 200 || tipo !== 'image/webp') { console.error(`✗ ${r.status} ${tipo} ${url}`); mal++ }
    await r.arrayBuffer()
  }
  console.log(`URLs nuevas con 200 y image/webp: ${manifest.length - mal}/${manifest.length}`)

  const viejas = manifest.map((m) => `${BUCKET}/${m.path}`)
  let refs = 0
  for (const p of await allProducts()) {
    if (p.image_url && viejas.some((v) => p.image_url.includes(v))) { refs++; console.error(`✗ products ${p.id} usa ruta vieja`) }
  }
  const { data, error } = await supabase.from('social_queue').select('*')
  if (!error) {
    for (const row of data) {
      const s = JSON.stringify(row)
      if (viejas.some((v) => s.includes(v))) { refs++; console.error(`✗ social_queue ${row.id} usa ruta vieja`) }
    }
  }
  console.log(`Referencias a rutas viejas en BD: ${refs}`)
  if (mal || refs) process.exit(1)
  console.log('Verificación BD OK. Falta revisar a mano código y flujos n8n vivos antes de "borrar".')
}

async function borrar() {
  if (!process.argv.includes('--confirmo-verificado')) {
    console.error('Pasa --confirmo-verificado tras comprobar código y n8n. Nada borrado.')
    process.exit(2)
  }
  await verificar()
  const manifest = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'manifest.json'), 'utf8'))
  const rutas = manifest.map((m) => m.path)
  if (dry) { console.log(`(dry) se borrarían ${rutas.length} PNG`); return }
  for (let i = 0; i < rutas.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(rutas.slice(i, i + 100))
    if (error) throw new Error(`remove: ${error.message}`)
  }
  console.log(`PNG borrados del bucket: ${rutas.length}`)
}

const fases = { medir, respaldo, convertir, actualizar, verificar, borrar }
if (!fases[fase]) {
  console.error(`Fase desconocida. Usa: ${Object.keys(fases).join(' | ')}`)
  process.exit(2)
}
fases[fase]().catch((e) => { console.error(e.message); process.exit(1) })
