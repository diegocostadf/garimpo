"""UX/UI review crawler: visits every screen in dark, light and the smallest window,
and collects console errors, axe findings, untranslated text, dashes, small targets
and horizontal overflow. Writes review-results.json and screenshots to ./review."""
import asyncio, json, os, re
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'review'); os.makedirs(OUT, exist_ok=True)
AXE = open(os.path.join(HERE, 'node_modules/axe-core/axe.min.js')).read()
BASE = 'http://localhost:4173/#'
STORE = "document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get"
ROUTER = "document.querySelector('#app').__vue_app__.config.globalProperties.$router"
COV = 'http://localhost:4173/icon.png'

LOC = os.path.join(HERE, '..', 'src', 'i18n', 'locales')
def flat(d, p=''):
    out = {}
    for k, v in d.items():
        if isinstance(v, dict): out.update(flat(v, p + k + '.'))
        else: out[p + k] = v
    return out
EN = flat(json.load(open(os.path.join(LOC, 'en.json'))))
PT = flat(json.load(open(os.path.join(LOC, 'pt-br.json'))))
EN_ONLY = sorted({v.split('|')[0].strip() for k, v in EN.items() if isinstance(v, str) and PT.get(k) != v and len(v) > 6 and '{' not in v}, key=len, reverse=True)

def art(i): return {"id": i, "name": f"Artista {i}", "picture_medium": COV, "picture_big": COV, "picture_xl": COV, "nb_fan": 1000 * i, "nb_album": 5, "type": "artist"}
def alb(i): return {"id": i, "title": f"Álbum {i}", "cover_medium": COV, "cover_big": COV, "cover_xl": COV, "cover_small": COV, "artist": art(i), "nb_tracks": 3, "release_date": "2026-11-01", "record_type": "album", "type": "album", "explicit_lyrics": False}
def trk(i): return {"id": 100 + i, "title": f"Música {i}", "duration": 180 + i, "rank": 500000 - i, "preview": "", "explicit_lyrics": i % 3 == 0, "artist": art(i % 4 + 1), "album": alb(i % 3 + 1), "type": "track", "time_add": 1700000000 + i, "isrc": f"BR0000000{i:03d}"}
def ply(i): return {"id": i, "title": f"Playlist {i}", "picture_medium": COV, "picture_big": COV, "picture_xl": COV, "nb_tracks": 12, "creator": {"id": 5, "name": "Diego"}, "user": {"id": 5, "name": "Diego"}, "type": "playlist", "fans": 10}
TR = [trk(i) for i in range(12)]

def deezer_body(u):
    path = re.sub(r'^https://api\.deezer\.com', '', u).split('?')[0]
    if path.startswith('/search/album'): return {"data": [alb(i) for i in range(1, 9)], "total": 8}
    if path.startswith('/search/artist'): return {"data": [art(i) for i in range(1, 9)], "total": 8}
    if path.startswith('/search/playlist'): return {"data": [ply(i) for i in range(1, 9)], "total": 8}
    if path.startswith('/search'): return {"data": TR, "total": 12}
    if path.startswith('/chart'):
        return {"tracks": {"data": TR}, "albums": {"data": [alb(i) for i in range(1, 9)]}, "artists": {"data": [art(i) for i in range(1, 9)]}, "playlists": {"data": [ply(i) for i in range(1, 9)]}, "data": TR}
    if re.match(r'^/genre/\d+/artists', path): return {"data": [art(i) for i in range(1, 9)]}
    if path.startswith('/genre'): return {"data": [{"id": i, "name": n, "picture_medium": COV, "picture_big": COV} for i, n in enumerate(['Todos', 'Pop', 'Rap/Hip Hop', 'Rock', 'Dance', 'Sertanejo', 'Funk', 'MPB'])]}
    if re.match(r'^/album/\d+/tracks', path): return {"data": TR[:6], "total": 6}
    if re.match(r'^/album/\d+', path): a = alb(1); a.update({"tracks": {"data": TR[:6]}, "nb_tracks": 6, "label": "Selo", "genres": {"data": [{"name": "Pop"}]}, "contributors": [art(1)], "duration": 1200}); return a
    if re.match(r'^/artist/\d+/top', path): return {"data": TR[:10]}
    if re.match(r'^/artist/\d+/albums', path): return {"data": [alb(i) for i in range(1, 9)], "total": 8}
    if re.match(r'^/artist/\d+/related', path): return {"data": [art(i) for i in range(2, 8)]}
    if re.match(r'^/artist/\d+/playlists', path): return {"data": [ply(i) for i in range(1, 5)]}
    if re.match(r'^/artist/\d+', path): return art(1)
    if re.match(r'^/playlist/\d+/tracks', path): return {"data": TR, "total": 12}
    if re.match(r'^/playlist/\d+', path): p = ply(1); p.update({"description": "Uma playlist de exemplo", "nb_tracks": 12, "duration": 2400}); return p
    if re.match(r'^/track/\d+', path): return TR[0]
    if re.match(r'^/user/\d+/playlists', path): return {"data": [ply(i) for i in range(1, 7)], "total": 6}
    if re.match(r'^/user/\d+', path): return {"id": 5, "name": "Diego", "picture_medium": COV}
    if path.startswith('/editorial'): return {"data": [alb(i) for i in range(1, 9)]}
    return {"data": []}

async def deezer(route):
    await route.fulfill(status=200, body=json.dumps(deezer_body(route.request.url)), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})

async def api(route):
    u = route.request.url
    body = None
    if '/api/new-releases' in u: body = {"data": [alb(i) for i in range(1, 13)]}
    elif '/api/chart/countries' in u: body = {"data": [{"id": 0, "name": "Mundo"}, {"id": 1, "name": "Brasil"}]}
    elif '/api/sync/playlists' in u or '/api/sync/artists' in u: body = {"playlists": [], "artists": [], "data": []}
    elif '/api/queue/status' in u: body = {"paused": False, "items": []}
    elif '/api/dj/state' in u: body = {"folders": [], "tracks": [], "playlists": [], "seratoFolders": []}
    elif '/api/import/tidal-keys' in u: body = {"configured": False}
    elif '/api/qobuz/status' in u: body = {"connected": False}
    elif '/api/spotify/status' in u: body = {"configured": False}
    if body is None:
        return await route.fulfill(status=503, body='{}', headers={'Access-Control-Allow-Origin': '*'})
    await route.fulfill(status=200, body=json.dumps(body), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})

PAGES = [
    ('inicio', '/'), ('buscar-vazio', '/search'), ('buscar', '/search?q=anitta'), ('paradas', '/charts'), ('generos', '/genres'),
    ('lancamentos', '/new-releases'), ('favoritos', '/favorites'), ('downloads', '/downloads'), ('biblioteca', '/retag'),
    ('converter', '/convert'), ('dj', '/dj'), ('sincronizar', '/sync'), ('analisador', '/analyzer'),
    ('artista', '/artist/1'), ('album', '/album/1'), ('playlist', '/playlist/1'), ('usuario', '/user/5'),
    ('qobuz', '/qobuz'), ('bloqueado', '/locked?module=dj'), ('404', '/nao-existe'),
    ('ajustes-contas', '/settings?tab=accounts'), ('ajustes-downloads', '/settings?tab=downloads'), ('ajustes-visual', '/settings?tab=look'),
    ('ajustes-sobre', '/settings?tab=about'),
]

JS_PROBE = r"""(enOnly) => {
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight };
  const text = document.body.innerText;
  const dashes = (text.match(/[^\n]{0,40}—[^\n]{0,40}/g) || []).slice(0, 6);
  const english = enOnly.filter(s => text.includes(s)).slice(0, 8);
  const small = [];
  for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, [role=button], [role=tab], [role=radio]')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 44 && r.height < 44 || r.height < 32) small.push(((el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 30)) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  const doc = document.scrollingElement;
  const overflowX = doc.scrollWidth > innerWidth + 1;
  const wide = [...document.querySelectorAll('main *')].filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 2 && vis(e) }).slice(0, 3).map(e => e.tagName + '.' + String(e.className).slice(0, 40));
  const tiny = [...document.querySelectorAll('main *')].filter(e => e.childElementCount === 0 && e.innerText && vis(e) && parseFloat(getComputedStyle(e).fontSize) < 11).length;
  const unnamed = [...document.querySelectorAll('button, a[href]')].filter(e => vis(e) && !(e.innerText.trim() || e.getAttribute('aria-label') || e.getAttribute('title') || e.querySelector('img[alt]:not([alt=""])'))).length;
  const h1 = document.querySelectorAll('main h1, h1').length;
  return { dashes, english, small: small.slice(0, 12), smallCount: small.length, overflowX, wide, tiny, unnamed, h1, title: document.title };
}"""

async def main():
    results = {}
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        for cfg in [('escuro', 1440, 900, 'dark'), ('claro', 1440, 900, 'light'), ('pequena', 1024, 700, 'dark')]:
            label, w, h, mode = cfg
            pg = await b.new_page(viewport={'width': w, 'height': h})
            errors = []
            pg.on('console', lambda m, e=errors: e.append(m.text[:160]) if m.type == 'error' else None)
            pg.on('pageerror', lambda ex, e=errors: e.append('PAGEERROR ' + str(ex)[:160]))
            await pg.route('http://127.0.0.1:6595/**', api)
            await pg.route('https://api.deezer.com/**', deezer)
            await pg.goto(BASE + '/'); await pg.wait_for_timeout(6000)
            await pg.evaluate(f"(() => {{ const a = {STORE}('auth'); a.isAuthenticated = true; a.user = {{ id: 5, name: 'Diego', subscription: {{ type: 'Deezer Premium' }}, country: 'BR' }}; {STORE}('onboarding').appReady = false }})()")
            await pg.evaluate(f"{STORE}('settings').setTheme('{mode}')")
            await pg.add_script_tag(content=AXE)
            for name, path in PAGES:
                errors.clear()
                await pg.evaluate(f"{ROUTER}.push({json.dumps(path)})"); await pg.wait_for_timeout(1600)
                shot = os.path.join(OUT, f'{label}-{name}.png')
                await pg.screenshot(path=shot)
                probe = await pg.evaluate(JS_PROBE, EN_ONLY)
                ax = await pg.evaluate("""async () => { const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
                  return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes.slice(0,2).map(n => (n.target||[]).join(' ').slice(0,70)) })) }""")
                results[f'{label}:{name}'] = {**probe, 'axe': ax, 'errors': list(dict.fromkeys(errors))[:6], 'url': pg.url}
                print(label, name, 'axe', [(a['id'], a['n']) for a in ax], 'small', probe['smallCount'], 'en', probe['english'][:3], 'dash', len(probe['dashes']), 'ovf', probe['overflowX'], 'err', len(errors))
            await pg.close()
        await b.close()
    json.dump(results, open(os.path.join(HERE, 'review-results.json'), 'w'), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    asyncio.run(main())
