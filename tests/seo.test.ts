import { describe, expect, it, vi } from "vitest"

import robots from "@/app/robots"
import {
  descripcionProducto,
  entradasSitemap,
  jsonLdProducto,
  leerTodos,
  metadataCatalogo,
  serializarJsonLd,
} from "@/utils/seo"

const juego = { name: "Hades", slug: "hades-xbox", price: 45000, stock: 3, image_url: "https://x.co/h.webp", platform: "Xbox" }
type Grafo = { "@graph": [Record<string, unknown> & { offers?: Record<string, unknown> }, unknown] }
const producto = (p: Partial<typeof juego> & { description?: string }) => (jsonLdProducto({ ...juego, ...p }) as unknown as Grafo)["@graph"][0]

describe("metadataCatalogo", () => {
  it("la portada es canónica de sí misma y se indexa", () => {
    for (const page of [undefined, "1", "0", "-3", "abc"]) {
      expect(metadataCatalogo({ page })).toEqual({ alternates: { canonical: "/" } })
    }
  })
  it("cada página del catálogo es su propia canónica, con título distinto", () => {
    expect(metadataCatalogo({ page: "3" })).toEqual({ title: "Catálogo, página 3", alternates: { canonical: "/?page=3" } })
  })
  it("las búsquedas y los filtros no se indexan, pero se siguen sus enlaces", () => {
    for (const filtro of [{ q: "halo" }, { platform: "Xbox" }, { platform: "Xbox", page: "2" }]) {
      expect(metadataCatalogo(filtro)).toEqual({ robots: { index: false, follow: true } })
    }
  })
})

describe("jsonLdProducto", () => {
  it("declara el precio y la disponibilidad que muestra la ficha", () => {
    expect(producto({})).toMatchObject({ "@type": "Product", name: "Hades", url: "https://mrgames.com.co/producto/hades-xbox" })
    expect(producto({}).offers).toMatchObject({ price: 45000, priceCurrency: "COP", availability: "https://schema.org/InStock" })
    expect(producto({ stock: 0 }).offers).toMatchObject({ availability: "https://schema.org/OutOfStock" })
  })
  it("sin precio publicado no inventa una oferta", () => {
    expect(producto({ price: 0 })).not.toHaveProperty("offers")
  })
  it("usa la descripción propia y, si falta, la misma del resultado de búsqueda", () => {
    expect(producto({ description: "Roguelike" }).description).toBe("Roguelike")
    expect(producto({}).description).toBe(descripcionProducto(juego))
  })
})

it("serializarJsonLd no deja cerrar la etiqueta script", () => {
  const texto = serializarJsonLd({ name: "</script><b>" })
  expect(texto).not.toContain("<")
  expect(JSON.parse(texto)).toEqual({ name: "</script><b>" })
})

describe("sitemap y robots", () => {
  it("incluye las páginas públicas y los juegos, nunca las privadas", () => {
    const urls = entradasSitemap(["hades-xbox"]).map((e) => e.url)
    expect(urls).toEqual([
      "https://mrgames.com.co/",
      "https://mrgames.com.co/bonos",
      "https://mrgames.com.co/privacidad",
      "https://mrgames.com.co/producto/hades-xbox",
    ])
  })
  it("lee más allá del tope de filas de Supabase", async () => {
    const filas = [1, 2, 3, 4, 5]
    const leer = vi.fn(async (a: number, b: number) => ({ data: filas.slice(a, b + 1), error: null }))
    expect(await leerTodos(leer, 2)).toEqual(filas)
  })
  it("no se corta si Supabase devuelve menos filas de las pedidas", async () => {
    const filas = [1, 2, 3, 4, 5]
    expect(await leerTodos(async (a) => ({ data: filas.slice(a, a + 2), error: null }), 1000)).toEqual(filas)
  })
  it("si la consulta falla, no entrega un sitemap a medias", async () => {
    await expect(leerTodos(async () => ({ data: null, error: new Error("caído") }))).rejects.toThrow("caído")
  })
  it("robots apunta al sitemap y no bloquea páginas con noindex", () => {
    expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" }, sitemap: "https://mrgames.com.co/sitemap.xml" })
  })
})
