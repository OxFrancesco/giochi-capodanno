#!/usr/bin/env python3
"""Finds where each piece of music can go round, evens the loudness and writes web/packs/music-<n>.m4a and music.json.

    uv run --with numpy python3 engine/sounds/music.py SOURCES [folder for raw samples and audition files]

A file holds the loop and then its first 0.6 seconds again. So the mixer can turn back anywhere in that part, whatever a browser adds
in front when it decodes."""
import sys,os,json,subprocess,glob; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
from au import *
SR=44100
K='arch/kart/'; P='arch/poupi/'; X='arch/helice/Komiku - Helice Awesome Dance Adventure !! - '
# song: (name, [(file, beats a minute, seconds where the loop may start at the earliest, shortest and longest loop)]).
# After that: turn starts the loop that many bars later, where the piece is in full swing; cut leaves out some bars from a second on, a
# break without drums; start is the second of the
# piece (after the cut) where the race begins; lift evens the thin parts out; bright raises everything
# over 300 Hz by so many decibels, for a piece that a phone speaker would lose.
# The same number twice means that the whole recording is a loop of that many bars.
SONGS={
 0:('lobby',[(K+'Choose your kart !.mp3',138,0,24,24),('ogam/bossa-nova',129,0,40,59.5,dict(turn=6)),(K+'Baseball music while waiting for online partners.mp3',103.4,0,40,61)]),
 1:('lagoon',[(K+"Rock'n Roll Circuit.mp3",166.667,0,64,64),(P+'Komiku-PoupisIncredibleAdventures-05Surfing.flac',165,0,60,97),('ogam/bossa-town',100,0,60,95)]),
 2:('volcano',[(K+'Flamenco Circuit.mp3',130,1,44,45,dict(cut=(36.92,8),start=7.385,lift=1)),('ogam/krakatoa',120,0,36,36),(K+'Metal Circuit.mp3',130,0,60,95)]),
 3:('glacier',[('ogam/black-diamond',143,10,60,95),(X+'27 To be a penguin and be chased by a penguin eater.flac',140,0,50,84),('ogam/icy-heights',120,0,24,41)]),
 4:('skyline',[('arch/robot/Loyalty Freak Music - ROBOT DANCE ! - 02 High Technologic Beat Explosion.flac',139.9,25,60,95),('ogam/midnight-cruiser',101,10,60,95),('arch/roller/Loyalty Freak Music - ROLLER DISCO DANCE DANCE - 02 Dance Robot ACTIVATE.flac',120,10,60,95)]),
 5:('orbita',[(P+'Komiku-PoupisIncredibleAdventures-33SpaceMtv.flac',90,10,60,95),(P+'Komiku_-_24_-_Time_to_go_to_space_now_.mp3',120,5,40,74),('ogam/magic-space',140,0,30,54.5),(P+'Komiku_-_24_-_Time_to_go_to_space_now_.mp3',120,0,56,64,dict(cut=(32,8),bright=5))]),
}
# Which one is in the game, 0 for the first. The order above never changes: it is A, B and C on the audition page.
PICK={0:1,1:1,2:0,3:0,4:1,5:3}
def path(D,p):
    if os.path.exists(D+p) and not os.path.isdir(D+p): return D+p
    g=glob.glob(D+p+'/a.*') or glob.glob(D+glob.escape(os.path.dirname(p))+'/'+os.path.basename(p)[-28:].join(['*','']))
    if not g: g=[q for q in glob.glob(D+glob.escape(os.path.dirname(p))+'/*') if p.split(' - ')[-1][:9] in q]
    return g[0]
def loop(x,bpm,first,lo,hi):
    """the start and length of a loop of whole groups of four bars that sounds most alike where it turns"""
    m=x.mean(1); h=441; n=2048; w=np.hanning(n); N=(len(m)-n)//h; S=np.array([np.abs(np.fft.rfft(m[i*h:i*h+n]*w))[1:420] for i in range(N)]); B=np.array([S[:,a:b].mean(1) for a,b in zip(np.unique(np.geomspace(1,400,40).astype(int)),np.unique(np.geomspace(1,400,40).astype(int))[1:])]).T
    L=np.log1p(B*20); L-=L.mean(0); L/=np.linalg.norm(L,axis=1,keepdims=True)+1e-9; best=(-9,0,0); beat=60/bpm; bar=4*beat
    for bars in range(int(lo/bar),int(hi/bar)+1):
        if bars%4: continue
        for off in np.arange(-.12,.121,.01):
            d=int(round((bars*bar+off)*100)); 
            if d>=N-150: continue
            s=(L[:N-d]*L[d:]).sum(1); c=np.concatenate([[0],np.cumsum(s)]); W=400; k=np.arange(max(int(first*100),60),N-d-120)
            a=np.maximum(k-W//2,0); b=np.minimum(k+W//2,N-d); v=(c[b]-c[a])/(b-a)
            if len(v)==0: continue
            j=int(np.argmax(v)); q=v[j]+.02*bars/(hi/bar)
            if q>best[0]: best=(q,k[j]/100,d/100)
    q,a,l=best; i=int(a*SR); d=int(l*SR); s1=m[i:i+SR]; R=900; seg=m[i+d-R:i+d+SR+R]
    if len(seg)==SR+2*R:
        F=np.fft.rfft(seg,2*len(seg)); G=np.fft.rfft(s1,2*len(seg)); c=np.fft.irfft(F*np.conj(G))[:2*R]; d+=int(np.argmax(c))-R
    return i,d,q
def lufs(x):
    p=subprocess.run(['ffmpeg','-hide_banner','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-af','ebur128','-f','null','-'],input=x.astype('<f4').tobytes(),capture_output=True).stderr.decode()
    return float(p.split('Summary')[1].split('I:')[1].split('LUFS')[0])
def without(x,bpm,at,bars):
    """leaves out some bars and joins what is left on the beat, where it fits best"""
    m=x.mean(1); d=int(round(bars*240/bpm*SR)); R=int(.06*SR); W=int(.5*SR); best=(-1,0,0)
    for a in range(int((at-1.2)*SR),int((at+.4)*SR),int(60/bpm*SR/8)):
        u=m[a-W:a]; seg=m[a+d-W-R:a+d+R]; n=2*len(seg); c=np.fft.irfft(np.fft.rfft(seg,n)*np.conj(np.fft.rfft(u,n)))[:2*R]; k=int(np.argmax(c)); v=m[a+d-W-R+k:a+d-R+k]; q=(u*v).sum()/np.sqrt((u*u).sum()*(v*v).sum()+1e-9)
        if q>best[0]: best=(q,a,d-R+k)
    q,a,d=best
    if q<.5: a=int((at-.02)*SR); d=int(round(bars*240/bpm*SR))  # nothing alike: change on the first beat of the bar
    F=int(.02*SR); t=np.linspace(0,1,F)[:,None]; print('    cut at %.2f, %.3f s, alike %.2f'%(a/SR,d/SR,q)); return np.concatenate([x[:a-F],x[a-F:a]*(1-t)+x[a+d-F:a+d]*t,x[a+d:]])
def lifted(z):
    """brings the middle and the top up where a piece is thin, slowly, at most 6 decibels"""
    n=4096; h=1024; w=np.hanning(n+1)[:n]; k=len(z)//h; f=np.fft.rfftfreq(n,1/SR); y=np.zeros((len(z)+2*n,2)); ii=[np.arange(i*h,i*h+n)%len(z) for i in range(k)]; F=[np.fft.rfft(z[i]*w[:,None],axis=0).astype(np.complex64) for i in ii]; B=[(350,1200),(1200,3000),(3000,9000)]; G=[]
    for a,b in B:
        e=np.array([10*np.log10((np.abs(v[(f>=a)&(f<b)])**2).mean()+1e-9) for v in F]); W=int(3*SR/h); e=np.convolve(np.concatenate([e[-W:],e,e[:W]]),np.hanning(2*W+1)/np.hanning(2*W+1).sum(),'same')[W:-W]; G.append(np.clip(.75*(np.percentile(e,75)-e),0,6))
    for i in range(k):
        g=np.interp(np.log(f+1),np.log([1,250,650,1900,5000,20000]),[0,0,G[0][i],G[1][i],G[2][i],G[2][i]*.5]); q=np.fft.irfft(F[i]*10**(g/20)[:,None],n,axis=0)*w[:,None]; y[i*h:i*h+n]+=q
    y[:2*n]+=y[len(z):]; return y[:len(z)]/1.5
def make(D,p,bpm,first,lo,hi,o={}):
    x=load(path(D,p),SR,2)
    if 'cut' in o: x=without(x,bpm,*o['cut'])
    whole=lo==hi; a,d,q=(0,int(round(lo*240/bpm*SR)),1.) if whole else loop(x,bpm,first,lo,hi)
    if whole and len(x)<d: x=np.pad(x,((0,d-len(x)),(0,0)))
    F=min(int(.35*SR),a); z=x[a:a+d].copy()
    if F>1000: t=np.linspace(0,np.pi/2,F)[:,None]; u=x[a+d-F:a+d]; v=x[a-F:a]; c=max(0,(u*v).sum()/np.sqrt((u*u).sum()*(v*v).sum()+1e-9)); z[-F:]=(u*np.cos(t)+v*np.sin(t))/np.sqrt(1+c*np.sin(2*t))
    if whole: r=np.linspace(0,1,220)[:,None]; z[-220:]=z[-220:]*(1-r)+z[0]*r
    if o.get('lift'): z=lifted(z)
    if 'bright' in o: X=np.fft.rfft(z,axis=0); f=np.fft.rfftfreq(len(z),1/SR)+1e-6; z=np.fft.irfft(X*10**(o['bright']/20/(1+(300/f)**4))[:,None],len(z),axis=0)
    if 'turn' in o: z=np.roll(z,-int(round(o['turn']*240/bpm*SR)),0)
    if 'start' in o: z=np.roll(z,-(int((o['start']-.02)*SR)-a),0)
    y=np.concatenate([z,z[:int(.6*SR)]]); g=10**((-16-lufs(y))/20); y*=g; pk=np.abs(y).max()
    if pk>.94: y=np.where(np.abs(y)>.7,np.sign(y)*(.7+.24*np.tanh((np.abs(y)-.7)/.24)),y)
    return y,d/SR,q,a/SR
def enc(f,y,rate): subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','aac','-b:a',str(rate)+'k','-movflags','+faststart','-map_metadata','-1',f],input=y.astype('<f4').tobytes(),check=True)
if __name__=='__main__':
    D=sys.argv[1].rstrip('/')+'/'; O=sys.argv[2] if len(sys.argv)>2 else None; J=[]
    for n,(name,c) in SONGS.items():
        for k,t in enumerate(c):
            y,l,q,a=make(D,*t); print(name,k,os.path.basename(path(D,t[0]))[-42:],'from %.2f loop %.2f s alike %.2f'%(a,l,q))
            if k==PICK[n]:
                f=H+f'/../../web/packs/music-{n}.m4a'; r=min(128,int(1450000*8/len(y)*SR/1000)); enc(f,y,r); print('   ',os.path.getsize(f),'bytes at',r)
                J.append(dict(song=n,**{'from':.25},long=l,gain=1.0,bpm=t[1]))
                if O: subprocess.run(['ffmpeg','-v','error','-y','-i',f,'-f','f32le','-ac','2','-ar','48000',O+f'/music-{n}.f32'],check=True)
            if O: enc(O+f'/music-{n}-{k}.m4a',y[:int(60*SR)],128)
    json.dump(J,open(H+'/music.json','w'))
