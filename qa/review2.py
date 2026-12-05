import asyncio, json, os
from playwright.async_api import async_playwright
import review as R
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome')
        pg = await b.new_page(viewport={'width': 1440, 'height': 900})
        await pg.route('http://127.0.0.1:6595/**', R.api); await pg.route('https://api.deezer.com/**', R.deezer)
        await pg.goto(R.BASE + '/'); await pg.wait_for_timeout(6000)
        S, RT = R.STORE, R.ROUTER
        async def shot(n): await pg.screenshot(path=os.path.join(R.OUT, 'flow-' + n + '.png'))
        # onboarding as a fresh remote user
        await pg.evaluate(f"(() => {{ const a={S}('account'); a.state={{mode:'remote',signedIn:true,user:{{id:'u9',email:'dj@garimpo.app'}},profile:{{plan:'beta',status:'active',modules:['downloads','converter','dj','qobuz'],expires_at:null}},modules:['downloads','converter','dj','qobuz'],offline:false,reason:null}}; a.ready=true; localStorage.removeItem('garimpo-onboarding-done:u9'); {S}('onboarding').appReady=true }})()")
        await pg.wait_for_timeout(500); await shot('onboarding')
        await pg.evaluate(f"{S}('onboarding').finish()")
        await pg.evaluate(f"(() => {{ const a={S}('auth'); a.isAuthenticated=true; a.user={{id:5,name:'Diego',subscription:{{type:'Deezer Premium'}}}}; {S}('onboarding').appReady=false }})()")
        # signed out gate
        await pg.evaluate(f"(() => {{ const a={S}('account'); a.state={{mode:'remote',signedIn:false,user:null,profile:null,modules:[],offline:false,reason:null}} }})()")
        await pg.wait_for_timeout(400); await shot('gate')
        await pg.evaluate(f"(() => {{ const a={S}('account'); a.state={{mode:'dev',signedIn:false,user:null,profile:null,modules:['downloads','converter','dj','qobuz'],offline:false,reason:null}} }})()")
        # update dialog
        await pg.evaluate(f"(() => {{ const u={S}('update'); u.status={{state:'available',current:'0.5.0',latest:'0.6.0',notes:'### Novidades\\n- Algo'}}; u.dialogOpen=true }})()")
        await pg.wait_for_timeout(400); await shot('update')
        await pg.evaluate(f"{S}('update').dialogOpen=false")
        # shortcuts modal
        await pg.keyboard.press('Shift+Slash'); await pg.wait_for_timeout(400); await shot('shortcuts')
        await pg.keyboard.press('Escape')
        # player
        await pg.evaluate(f"{RT}.push('/album/1')"); await pg.wait_for_timeout(1500)
        await pg.evaluate(f"(() => {{ const pl={S}('player'); pl.play({json.dumps(R.TR[0])}, {json.dumps(R.TR[:4])}) }})()")
        await pg.wait_for_timeout(800); await shot('player')
        # context menu on track
        await pg.click('text=Música 1', button='right'); await pg.wait_for_timeout(400); await shot('context')
        await pg.keyboard.press('Escape')
        # search tabs and selection mode
        await pg.evaluate(f"{RT}.push('/search?q=anitta')"); await pg.wait_for_timeout(1500)
        await pg.click('text=Selecionar'); await pg.wait_for_timeout(300); await shot('search-select')
        # settings look + profiles
        for t in ['look', 'folders', 'metadata', 'profiles']:
            await pg.evaluate(f"{RT}.push('/settings?tab={t}')"); await pg.wait_for_timeout(900); await shot('settings-' + t)
        # dj empty
        await pg.evaluate(f"{RT}.push('/dj')"); await pg.wait_for_timeout(900); await shot('dj')
        await b.close()
asyncio.run(main())
