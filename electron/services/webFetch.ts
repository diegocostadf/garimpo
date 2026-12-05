import * as https from 'https'
import { urlHasHost } from '../utils/urlHost'

// Small HTTPS client for reading public music pages and APIs (playlist import
// and link conversion). Only the hosts below can be fetched, redirects are
// followed up to five times, and errors come back as short codes the UI maps
// to messages: E_LINK (not allowed), E_PRIVATE (404/403), E_NETWORK.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

export const FETCH_HOSTS = [
  'music.apple.com', 'itunes.apple.com', 'apple.co',
  'youtube.com', 'youtu.be',
  'deezer.com', 'deezer.page.link', 'dzr.page.link', 'link.deezer.com', 'timmusic.com.br', 'tim.com.br', 'timmusic.page.link',
  'open.spotify.com', 'spotify.link', 'spotify.app.link',
  'tidal.com', 'openapi.tidal.com', 'auth.tidal.com',
  'beatport.com'
]

export interface FetchResult { url: string; status: number; body: string }

export function request(
  url: string,
  opts: { method?: string; body?: string; headers?: Record<string, string>; allowStatus?: number[] } = {},
  redirects = 0
): Promise<FetchResult> {
  return new Promise((resolve, reject) => {
    if (!urlHasHost(url, FETCH_HOSTS) || !url.startsWith('https://')) {
      reject(new Error('E_LINK'))
      return
    }
    const req = https.request(url, {
      method: opts.method || 'GET',
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        // Skip the EU consent interstitial on YouTube.
        Cookie: 'CONSENT=YES+cb; SOCS=CAI',
        ...(opts.headers || {})
      },
      timeout: 20000
    }, res => {
      const status = res.statusCode || 0
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume()
        if (redirects >= 5) { reject(new Error('E_NETWORK')); return }
        const next = new URL(res.headers.location, url).toString()
        // A redirect from a POST is followed as a GET without the body.
        const follow = status === 307 || status === 308 ? opts : { ...opts, method: 'GET', body: undefined }
        request(next, follow, redirects + 1).then(resolve, reject)
        return
      }
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (status >= 400 && !opts.allowStatus?.includes(status)) {
          reject(Object.assign(new Error(status === 404 || status === 403 || status === 401 ? 'E_PRIVATE' : 'E_NETWORK'), { status, body }))
          return
        }
        resolve({ url, status, body })
      })
    })
    req.on('timeout', () => req.destroy(new Error('E_NETWORK')))
    req.on('error', e => reject(/^E_[A-Z]+$/.test(e.message) ? e : new Error('E_NETWORK')))
    if (opts.body) req.write(opts.body)
    req.end()
  })
}

/** Final URL after redirects, without reading more than needed (short links). */
export async function finalUrl(url: string): Promise<string> {
  return (await request(url)).url
}

export function walk(node: any, visit: (o: any) => void, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return
  visit(node)
  if (Array.isArray(node)) { for (const x of node) walk(x, visit, depth + 1); return }
  for (const k of Object.keys(node)) walk(node[k], visit, depth + 1)
}

export function scriptJson(html: string, pattern: RegExp): any[] {
  const out: any[] = []
  let m: RegExpExecArray | null
  while ((m = pattern.exec(html))) {
    try { out.push(JSON.parse(m[1])) } catch { /* skip */ }
  }
  return out
}

/** The JSON of <script id="__NEXT_DATA__"> (Next.js pages), or null. */
export function nextData(html: string): any | null {
  return scriptJson(html, /<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/g)[0] ?? null
}

export function metaContent(html: string, property: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:property|name)="${property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]+content="([^"]*)"`, 'i')
  const v = re.exec(html)?.[1]
  return v ? decodeEntities(v) : undefined
}

export function decodeEntities(s: string) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
}
