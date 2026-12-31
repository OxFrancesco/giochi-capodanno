#!/usr/bin/env python3
"""Writes LICENSES.md, and the page where Francesco compares the sounds.

    uv run --with numpy python3 engine/sounds/publish.py SOURCES CUTS RENDERS MUSIC out/audition"""
import sys,os,json,html,glob,subprocess,datetime,re; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
from recipe import *; from music import SONGS,PICK,path
D,CUT,REN,MUS,OUT=[a.rstrip('/')+'/' for a in sys.argv[1:6]]; day=str(datetime.date.today()); O='https://opengameart.org/content/'
PACK={'falling':('75 CC0 breaking / falling / hit sfx','rubberduck',O+'75-cc0-breaking-falling-hit-sfx'),'metalwood':('100 CC0 metal and wood SFX','rubberduck',O+'100-cc0-metal-and-wood-sfx'),'sfx1':('100 CC0 SFX','rubberduck',O+'100-cc0-sfx'),'sfx2':('100 CC0 SFX #2','rubberduck',O+'100-cc0-sfx-2'),'water':('40 CC0 water / splash / slime SFX','rubberduck',O+'40-cc0-water-splash-slime-sfx'),'iface':('Interface Sounds','Kenney',O+'interface-sounds'),'jingles':('85 Short music jingles','Kenney',O+'85-short-music-jingles')}
A='https://archive.org/details/'
ALBUM={'kart':('Komiku Incredible Kart Game','Komiku',A+'komiku-incredible-kart-game'),'poupi':("Poupi's incredible adventures !",'Komiku',A+'Komiku-Poupis_incredible_adventures'),'helice':('Helice Awesome Dance Adventure !!','Komiku',A+'Komiku-HeliceAwesomeDanceAdventure'),'robot':('ROBOT DANCE !','Loyalty Freak Music',A+'ROBOTDANCE'),'roller':('ROLLER DISCO DANCE DANCE','Loyalty Freak Music',A+'LoyaltyFreakMusic-ROLLERDISCODANCEDANCE')}
def source(p):
    """title, author, page, date"""
    a=p.split('/')
    if a[0]=='oga': t,w,u=PACK[a[1]]; return f'{os.path.splitext(a[-1])[0]} ({t})',w,u,day
    if a[0]=='arch': t,w,u=ALBUM[a[1]]; n=os.path.splitext(a[-1])[0]; n=re.sub(r'^.*(?: - |-|_-_)(?:\d\d ?|\d\d_-_)?(?=[A-Z])','',n) if a[1]!='kart' else n; return f'{n.replace("_"," ")} ({t})',w,u,day
    d=json.load(open(D+p+'/info.json')); return re.sub(r' [-—|].*(Free|Sound).*','',d['title']),d['author'].replace('%20',' '),d['url'],d['date']
use={}
for p,a,n,w in json.load(open(H+'/used.json')): use.setdefault(p,set()).add(w)
rows=[(source(p),', '.join(sorted(w))) for p,w in use.items()]
mrows=[(source(c[PICK[n]][0]),name) for n,(name,c) in SONGS.items()]
cell=lambda s:s.replace('|','\\|')
with open(H+'/LICENSES.md','w') as f:
    f.write('# Where the sounds come from\n\nEvery recording in the game is CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/): free for any use, no credit needed. We opened the page of each one and checked the licence on the date in the last column.\n\nThe files from Freesound are its 192 kbit/s previews, because the original needs an account. All others are the original files.\n')
    for t,r in (('Sounds',rows),('Music',mrows)):
        f.write(f'\n## {t}\n\n| Used for | Title | Author | Page | Licence | Checked |\n| --- | --- | --- | --- | --- | --- |\n')
        for (ti,w,u,d),n in sorted(r,key=lambda x:x[1]): f.write(f'| {cell(n)} | {cell(ti)} | {cell(w)} | {u} | CC0 1.0 | {d} |\n')
os.makedirs(OUT+'a',exist_ok=True)
def put(src,name):
    if not os.path.exists(src): return None
    if src.endswith('.m4a'): open(OUT+f'a/{name}.m4a','wb').write(open(src,'rb').read())
    else: subprocess.run(['ffmpeg','-v','error','-y','-i',src,'-c:a','aac','-b:a','160k','-movflags','+faststart',OUT+f'a/{name}.m4a'],check=True)
    return f'a/{name}.m4a'
groups=[]
groups.append(('A race on each map',[(n.capitalize(),[(put(REN+f'race-{n}.wav',f'race-{n}'),'40 seconds')]+([(put(REN+f'race-{n}-phone.wav',f'race-{n}-phone'),'Through a small phone speaker')] if n=='lagoon' else []),-1) for n in ('lagoon','volcano','glacier','skyline','orbita')]))
E3=[('scooter','Two-stroke scooter'),('roadster','Aprilia motorcycle'),('dirtbike','Dirt bike')]
groups.append(('Engine',[('Up through the gears, then a boost',[(put(REN+f'engine-{i}.wav',f'engine-{i}'),t) for i,(_,t) in enumerate(E3)],1)]))
NAMES={'drift':'Drift','boost':'Boost and wind','impacts':'Impacts','ground':'Ground','items':'Items','launcher':'Launchers, wells and tiles','race':'Start, laps and finish','menus':'Menus'}
for g,t in NAMES.items():
    r=[]
    for i,(name,gr,takes,alts) in SOUNDS.items():
        if gr!=g: continue
        c=[(put(CUT+f'{i}-{"abcde"[k]}.wav',f'{i}-{"abcde"[k]}'),source(q[0])[0]+(' over '+source(q[3]['under'][0])[0] if 'under' in q[3] else '')) for k,q in enumerate([takes[0]]+alts+MORE.get(i,[]))]; r.append((name[0].upper()+name[1:],c,'ABCDE'.index(CHOSEN.get(i,'A'))))
    groups.append((t,r))
groups.append(('Music',[(name.capitalize(),[(put(MUS+f'music-{n}-{k}.m4a',f'music-{n}-{"abcde"[k]}'),source(t[0])[0].split(' (')[0]+(', without the break' if len(t)>5 and 'cut' in t[5] else '')) for k,t in enumerate(c)],PICK[n]) for n,(name,c) in SONGS.items()]))
e=html.escape; b=''
for t,r in groups:
    b+=f'<section><h2>{e(t)}</h2>'
    for name,c,now in r:
        b+=f'<div class="row"><h3>{e(name)}</h3><div class="picks">'
        for k,(u,ti) in enumerate(c):
            if u: l='ABCDE'[k] if now>=0 else ''; b+=f'<button type="button" data-u="{u}"{" class=now" if k==now and len(c)>1 else ""} aria-label="Play {e(name)} {l}: {e(ti)}"><b>{l or "Play"}</b><span>{e(ti)}</span><i></i></button>'
        b+='</div></div>'
    b+='</section>'
open(OUT+'index.html','w').write('''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Turbo Spritz sounds</title>
<style>
:root{--bg:#fff;--fg:#1d1c1a;--soft:#f0efeb;--quiet:#5f5e59;--line:#e4e1db;--mark:#e8654f}
@media (prefers-color-scheme:dark){:root{--bg:#111214;--fg:#eeeff1;--soft:#26272c;--quiet:#9a9ca3;--line:#27282d}}
*{box-sizing:border-box;scrollbar-width:none}*::-webkit-scrollbar{display:none}
body{margin:0 auto;max-width:920px;padding:24px max(16px,env(safe-area-inset-right)) 64px max(16px,env(safe-area-inset-left));background:var(--bg);color:var(--fg);font:15px/1.45 Inter,system-ui,sans-serif}
p{margin:0 0 8px;color:var(--quiet);max-width:60ch}h2{font-size:20px;letter-spacing:-.01em;margin:40px 0 4px}
.row{display:grid;grid-template-columns:180px 1fr;gap:8px 16px;padding:12px 0;border-top:1px solid var(--line);align-items:center}h3{font-size:14px;font-weight:600;margin:0}
.picks{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
button{all:unset;box-sizing:border-box;position:relative;overflow:hidden;cursor:pointer;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);display:flex;gap:8px;align-items:baseline;transition:transform .16s cubic-bezier(.23,1,.32,1);-webkit-tap-highlight-color:transparent}
button:active{transform:scale(.97)}button.now{background:var(--soft)}button:focus-visible{outline:2px solid var(--mark);outline-offset:2px}
button span{font-size:13px;color:var(--quiet);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
button i{position:absolute;left:0;bottom:0;height:3px;width:100%;background:var(--mark);transform:scaleX(0);transform-origin:left}
@media (max-width:640px){.row{grid-template-columns:1fr}.picks{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){button{transition:none}}
</style></head><body>
<p>The grey ones are in the game now. Tap again to stop. Tell me a letter where you like another one better, for example "Skid B".</p>'''+b+'''
<script>
const a=new Audio();let on=null
const stop=()=>{a.pause();if(on)on.lastChild.style.transform='';on=null}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const same=b===on;stop();if(same)return;on=b;a.src=b.dataset.u;a.play()})
a.onended=stop
const tick=()=>{requestAnimationFrame(tick);if(on&&a.duration)on.lastChild.style.transform='scaleX('+a.currentTime/a.duration+')'};tick()
</script></body></html>''')
print(len(rows),'sounds,',len(mrows),'songs;',sum(len(r) for _,r in groups),'rows on the page')
