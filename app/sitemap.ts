import type { MetadataRoute } from 'next'
import { createClient } from '@supabase/supabase-js'
import { entradasSitemap, leerTodos } from '@/utils/seo'

// Sin esto, el sitemap se congela en el build y no aparecen los juegos nuevos.
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Clave pública y sin cookies: solo ve lo mismo que un visitante.
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
  const productos = await leerTodos<{ slug: string }>((desde, hasta) =>
    supabase.from('products').select('slug').eq('active', true).order('slug').range(desde, hasta),
  )
  return entradasSitemap(productos.map((p) => p.slug))
}
