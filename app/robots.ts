import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/utils/seo'

// Las páginas privadas llevan `noindex`; no se bloquean aquí porque Google tiene que poder leer esa marca.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/' }, sitemap: `${SITE_URL}/sitemap.xml` }
}
