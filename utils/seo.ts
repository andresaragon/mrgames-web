import type { Metadata, MetadataRoute } from 'next'

export const SITE_URL = 'https://mrgames.com.co'

export interface ProductoSeo {
  name: string
  slug: string
  description?: string | null
  price: number
  stock?: number | null
  image_url: string | null
  platform: string | null
}

/** Páginas que no deben salir en Google (carrito, checkout, login, admin). */
export const NO_INDEXAR: Metadata = { robots: { index: false, follow: false } }

/**
 * Metadatos del catálogo. Las búsquedas y los filtros repiten los mismos juegos en infinitas URL:
 * no se indexan, pero Google sí sigue sus enlaces. Cada página de la paginación es su propia canónica.
 */
export function metadataCatalogo({
  q,
  platform,
  page,
}: {
  q?: string
  platform?: string
  page?: string
}): Metadata {
  if (q || platform) return { robots: { index: false, follow: true } }
  const pagina = Math.max(1, parseInt(page || '1', 10) || 1)
  if (pagina === 1) return { alternates: { canonical: '/' } }
  return { title: `Catálogo, página ${pagina}`, alternates: { canonical: `/?page=${pagina}` } }
}

export function descripcionProducto(p: ProductoSeo) {
  const base = `Juego digital garantizado para ${p.platform || 'tu consola'}`
  return p.price > 0
    ? `${base} · Ref. $${p.price.toLocaleString('es-CO')} COP. Consulta disponibilidad y cotiza combos por WhatsApp.`
    : `${base}. Consulta disponibilidad y arma tu combo en WhatsApp.`
}

/** Datos estructurados de la ficha: solo lo que la página muestra. Sin precio publicado no se declara oferta. */
export function jsonLdProducto(p: ProductoSeo) {
  const url = `${SITE_URL}/producto/${p.slug}`
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: p.name,
        description: p.description || descripcionProducto(p),
        url,
        ...(p.image_url && { image: p.image_url }),
        ...(p.price > 0 && {
          offers: {
            '@type': 'Offer',
            url,
            price: p.price,
            priceCurrency: 'COP',
            availability: `https://schema.org/${p.stock === 0 ? 'OutOfStock' : 'InStock'}`,
          },
        }),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: p.name, item: url },
        ],
      },
    ],
  }
}

/** JSON seguro dentro de <script>: un `</script>` en el nombre de un juego no puede cerrar la etiqueta. */
export function serializarJsonLd(datos: unknown) {
  return JSON.stringify(datos).replace(/</g, '\\u003c')
}

export function entradasSitemap(slugs: string[]): MetadataRoute.Sitemap {
  return ['/', '/bonos', '/privacidad', ...slugs.map((s) => `/producto/${s}`)].map((ruta) => ({
    url: new URL(ruta, SITE_URL).href,
  }))
}

/** Recorre todas las páginas: Supabase devuelve como mucho 1000 filas por consulta. */
export async function leerTodos<T>(
  leer: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  tamano = 1000,
): Promise<T[]> {
  const filas: T[] = []
  for (;;) {
    const { data, error } = await leer(filas.length, filas.length + tamano - 1)
    if (error) throw error // mejor un 500 que un sitemap a medias: Google conserva el anterior
    filas.push(...(data ?? []))
    if (!data?.length) return filas
  }
}
