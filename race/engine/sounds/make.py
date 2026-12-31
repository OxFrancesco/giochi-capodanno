#!/usr/bin/env python3
"""Cuts the recordings of recipe.py and writes web/packs/sounds.pack.

    uv run --with numpy --with numba python3 engine/sounds/make.py SOURCES [audition folder]

SOURCES is the folder with the downloaded files: bsb/<number>/a.wav from BigSoundBank, fs/<number>/a.ogg from Freesound, oga/<pack>/ from
OpenGameArt and arch/<album>/ from archive.org. LICENSES.md has the page of each one."""
import sys,os,struct,json,glob; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
from loop import *; from recipe import *
D=sys.argv[1].rstrip('/')+'/'; AUD=sys.argv[2] if len(sys.argv)>2 else None
def find(p):
    q=D+p
    if os.path.isdir(q): q=sorted(glob.glob(q+'/a.*'))[0]
    return q
def cutoff(x,lo=0,hi=0,dip=0,sr=SR):
    """gentle filters without moving anything in time"""
    n=len(x); X=np.fft.rfft(np.concatenate([x,np.zeros(4096)])); f=np.fft.rfftfreq(n+4096,1/sr)+1e-6; g=np.ones(len(f))
    if lo: g/=np.sqrt(1+(lo/f)**4)
    if hi: g/=np.sqrt(1+(f/hi)**6)
    if dip: g*=10**(-dip/20*np.exp(-(np.log2(f/3200)/.75)**2))
    return np.fft.irfft(X*g,n+4096)[:n]
def loud(x):
    """loudness of the loudest tenth of a second, as the ear hears it: less bass, more presence"""
    y=cutoff(x,lo=180); X=np.fft.rfft(y); f=np.fft.rfftfreq(len(y),1/SR); y=np.fft.irfft(X*(1+.5/(1+(1500/(f+1))**2)),len(y)); w=min(len(y),4410); q=np.concatenate([[0],np.cumsum(y*y)])
    return db(np.sqrt(np.max(q[w:]-q[:-w])/w))
def noise_loop(x,fade,want):
    F=int(fade*SR); L=min(len(x)-F,int(want*SR)) if want else len(x)-F
    w=int(.3*SR); e=np.sqrt(np.maximum(smooth(x*x,w),1e-12)); x=x*np.median(e)/np.maximum(e,np.median(e)*.25)
    z=x[F:F+L].copy(); t=np.linspace(0,np.pi/2,F); z[-F:]=z[-F:]*np.cos(t)+x[:F]*np.sin(t); return z
def present(x):
    """what a phone can play of an engine: a broad lift around 750 Hz, wide enough not to whistle"""
    X=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/SR)+1e-6; return np.fft.irfft(X*10**(7/20*np.exp(-(np.log2(f/750)/1.1)**2)),len(x))
def tamed(x,most,dip=0):
    """tones of an engine that stick out between 900 and 4500 Hz come down to `most` decibels over their surroundings: no whistle, same loudness"""
    X=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/SR); P=np.abs(X)**2; d=f[1]; u=smooth(P,2*int(8/d)+3)+1e-12; v=smooth(P,2*int(260/d)+3)+1e-12; g=np.minimum(1,np.sqrt(10**(most/10)*v/u)); m=np.clip((f-800)/150,0,1)*np.clip((5000-f)/400,0,1)
    if dip: g=g*10**(-dip/20*np.exp(-(np.log2((f+1)/1500)/.6)**2))
    return np.fft.irfft(X*(1-m+m*g),len(x))
def even(x):
    """a noise without pulse: in every band the loudness stays where it is on average"""
    n=1024; h=256; w=np.hanning(n+1)[:n]; p=np.pad(x,n,'reflect'); k=(len(p)-n)//h+1; F=np.array([np.fft.rfft(p[i*h:i*h+n]*w) for i in range(k)]); e=np.geomspace(2,n//2+1,15).astype(int); e[0]=0; G=np.ones(F.shape)
    c=(e[1:]+e[:-1])/2; L=np.array([np.sqrt((np.abs(F[:,a:b])**2).mean(1))+1e-9 for a,b in zip(e,e[1:])]); S=np.array([np.exp(np.convolve(np.pad(np.log(v),4,'edge'),np.ones(9)/9,'valid')) for v in L]); g=np.clip(np.median(S,1,keepdims=True)/S,.12,6)
    for i in range(k): G[i]=np.interp(np.arange(F.shape[1]),c,g[:,i])
    y=np.zeros(len(p)); z=np.zeros(len(p))
    for i,v in enumerate(np.fft.irfft(F*G,n)): y[i*h:i*h+n]+=v*w; z[i*h:i*h+n]+=w*w
    return (y/np.maximum(z,1e-3))[n:n+len(x)]
def played(x,r,sec=6):
    """a running noise as motor.blood plays it: every second or two it goes on somewhere else, with a soft change"""
    g=np.random.default_rng(5); L=len(x); W=int(.4*SR); N=int(sec*SR); y=np.zeros(N); at=0; old=0; left=0; t=np.arange(N); i=0; until=int(1.6*SR)
    while i<N:
        m=min(until,N-i); y[i:i+m]+=np.take(x,at+np.arange(m),mode='wrap')*(np.sqrt(np.clip(np.arange(m)/W,0,1)) if i else 1)
        if i+m<N: q=min(W,N-i-m); y[i+m:i+m+q]+=np.take(x,at+m+np.arange(q),mode='wrap')*np.sqrt(1-np.arange(q)/W)
        i+=m; at=int((at+m+L*(.5+.3*g.uniform(-1,1)))%L); until=int(SR*(1.6+.6*g.uniform(-1,1)))
    return y
def pulse(x):
    """decibels of slow up and down that is left, slower than four a second"""
    h=2205; e=20*np.log10(np.sqrt((cutoff(x,300)[:len(x)//h*h].reshape(-1,h)**2).mean(1))+1e-6); e=np.convolve(e,np.ones(3)/3,'valid'); return e[2:-2].std()
def take(t):
    p,a,n,o=t; sp=o.get('sp',1); x=load(find(p),SR,ss=a,t=n); x=x-x.mean()
    if sp!=1: x=np.interp(np.arange(0,len(x)-1,sp),np.arange(len(x)),x)
    x=cutoff(x,o.get('hp',35),o.get('lp',0),o.get('dip',0))
    for q,b,m in o.get('then',[]):
        u=load(find(q),SR,ss=b,t=m); u=cutoff(u-u.mean(),o.get('hp',35),o.get('lp',0),o.get('dip',0)); u*=x.std()/u.std(); F=int(o.get('join',.35)*SR); k=np.linspace(0,np.pi/2,F); x=np.concatenate([x[:-F],x[-F:]*np.cos(k)+u[:F]*np.sin(k),u[F:]])
    if 'even' in o: x=even(even(x))
    if 'loop' in o:
        x=noise_loop(x,o['loop'],o.get('len'))
        if 'under' in o:
            q,b,m,lv=o['under']; u=load(find(q),SR,ss=b,t=m); u=noise_loop(cutoff(u-u.mean(),250,o.get('lp',0),3),.35,None); u=np.resize(u,len(x)); x=x/x.std()+u/u.std()*10**(lv/20)
    else:
        i=int(max(o.get('fi',0),.0015)*SR); x[:i]*=np.linspace(0,1,i); j=min(len(x),int(max(o.get('fo',0),.01)*SR)); x[-j:]*=np.cos(np.linspace(0,np.pi/2,j))**2
    g=10**((-15-loud(x)+o.get('lv',0))/20); g=min(g,.96/np.abs(x).max()); return x*g
def resample(x,r,loop):
    if r==SR: return x
    n=len(x); m=int(round(n*r/SR)); 
    if not loop: p=2048; x=np.pad(x,(0,p)); n=len(x); m2=int(round(n*r/SR)); X=np.fft.rfft(x); K=m2//2+1; return np.fft.irfft(X[:K] if K<=len(X) else np.pad(X,(0,K-len(X))),m2)[:m]*m2/n
    X=np.fft.rfft(x); K=m//2+1; return np.fft.irfft(X[:K],m)*m/n
STEP=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767]
IDX=[-1,-1,-1,-1,2,4,6,8]
from numba import njit
STEPS=np.array(STEP,np.int64); IDXS=np.array(IDX,np.int64)
@njit(cache=True)
def beam(s,STEP,IDX,W):
    """keeps the W best ways to write the sound so far, so a choice that hurts later is taken back"""
    n=len(s); P=np.zeros(W,np.int64); I=np.zeros(W,np.int64); E=np.full(W,1e30); E[0]=0; codes=np.zeros((n,W),np.uint8); back=np.zeros((n,W),np.int16)
    cp=np.zeros(W*4,np.int64); ci=np.zeros(W*4,np.int64); ce=np.zeros(W*4); cc=np.zeros(W*4,np.uint8); cb=np.zeros(W*4,np.int16)
    for t in range(n):
        m=0
        for b in range(W):
            if E[b]>=1e29: continue
            st=STEP[I[b]]; d=s[t]-P[b]; sg=8 if d<0 else 0; a=abs(d); base=min(7,(a*4)//st)
            for k in range(base-1,base+3):
                if k<-1 or k>7: continue
                c=(sg|k) if k>=0 else (sg^8); u=c&7; q=st>>3
                if u&4: q+=st
                if u&2: q+=st>>1
                if u&1: q+=st>>2
                p=P[b]-q if c&8 else P[b]+q; p=max(-32768,min(32767,p)); i=max(0,min(88,I[b]+IDX[u])); e=E[b]+float(s[t]-p)**2; dup=False
                for z in range(m):
                    if cp[z]==p and ci[z]==i:
                        dup=True
                        if e<ce[z]: ce[z]=e; cc[z]=c; cb[z]=b
                        break
                if not dup: cp[m]=p; ci[m]=i; ce[m]=e; cc[m]=c; cb[m]=b; m+=1
        o=np.argsort(ce[:m])[:W]; E[:]=1e30
        for r in range(len(o)): z=o[r]; P[r]=cp[z]; I[r]=ci[z]; E[r]=ce[z]; codes[t,r]=cc[z]; back[t,r]=cb[z]
    out=np.zeros(n,np.uint8); r=0
    for t in range(n-1,-1,-1): out[t]=codes[t,r]; r=back[t,r]
    return out,E[0]
def adpcm(x):
    """IMA ADPCM: four bits a sample, one state for the whole sound"""
    s=np.clip(np.round(x*32767),-32768,32767).astype(np.int64); c,err=beam(s,STEPS,IDXS,24)
    if len(c)%2: c=np.append(c,0).astype(np.uint8)
    return (c[::2]|c[1::2]<<4).astype(np.uint8).tobytes(),10*np.log10(float((s.astype(float)**2).sum())/max(err,1))
entries=[]; used=[]; report=[]; pulses=[]
def put(i,x,rate,loop,hz=0.,raw=False):
    y=resample(x,rate,loop)
    if loop: y=np.concatenate([y,y[:8]])  # the encoder settles before the end
    n=len(y)-(8 if loop else 0); b,snr=(np.clip(np.round(y*32767),-32768,32767).astype('<i2').tobytes(),96) if raw else adpcm(y); entries.append((6,i,struct.pack('<5I',rate,1,0,n if loop else 0,0 if raw else 1)+struct.pack('<If',len(y),hz)+b)); return snr,len(b)
def wav(name,x):
    if AUD: os.makedirs(AUD,exist_ok=True); save(f'{AUD}/{name}.wav',x)
for name,ls in ENGINES.items():
    for i,p,a,n,g in ls:
        x=load(find(p),SR,ss=a,t=n); x=cutoff(x-x.mean(),lo=30); x=cutoff(cutoff(x,dip=12,hi=3500),dip=6) if name=='scooter' else present(x); y,hz,s=flat(x,g); z,hz,c=loop(y,hz,min(1.3,(n-.35)*.8)); z=tamed(z,2,4) if i==6 else tamed(z,4) if i in (5,8,9) else z; z*=min(10**((-17-loud(z))/20),.96/np.abs(z).max())
        r=put(i,z,44100 if i<4 else 32000,True,hz); used.append((p,a,n,f'engine {name}')); report.append(f'{i} {name} {hz:.1f} Hz {len(z)/SR:.2f}s seam {c:.2f} adpcm {r[0]:.0f} dB {r[1]//1024}K'); wav(f'engine-{name}-{i}',np.tile(z,4))
for i,(name,group,takes,alts) in SOUNDS.items():
    letters=[takes[0]]+alts+MORE.get(i,[])
    for k,t in enumerate(letters): x=take(t); wav(f'{i}-{"abcde"[k]}',played(x,0) if 'loop' in t[3] else x); pulses.append((name,'ABCDE'[k],pulse(played(x,0,12)))) if 'loop' in t[3] else None
    pick=CHOSEN.get(i,'A')
    for k,t in enumerate(takes if pick=='A' else [letters['ABCDE'.index(pick)]]):
        x=take(t); r=put(i*10+k,x,t[3].get('rate',44100),'loop' in t[3],raw='raw' in t[3]); used.append((t[0],t[1],t[2],name)); b=bands(x,SR)
        report.append(f'{i*10+k} {name} {len(x)/SR:.2f}s loud {loud(x):.0f} peak {np.abs(x).max():.2f} 2-5k {b[3]:.0f} adpcm {r[0]:.0f} dB {r[1]//1024}K')
        used+=[(*q,name) for q in t[3].get('then',[])]
        if 'under' in t[3]: used.append((*t[3]['under'][:3],name))
if os.path.exists(H+'/music.json'):
    for m in json.load(open(H+'/music.json')): entries.append((7,m['song'],struct.pack('<4f',m['from'],m['long'],m['gain'],m['bpm'])))
at=(8+16*len(entries)+15)//16*16; head=b'TSP1'+struct.pack('<I',len(entries)); body=b''
for k,i,b in entries: head+=struct.pack('<4I',k,i,at+len(body),len(b)); body+=b+b'\0'*(-len(b)%16)
out=os.path.join(H,'../../web/packs/sounds.pack'); open(out,'wb').write(head+b'\0'*(at-len(head))+body)
print('pulse left, dB:',' '.join(f'{a} {b} {c:.1f}' for a,b,c in pulses)); open(H+'/report.txt','w').write('\n'.join(report)+'\n'); json.dump(used,open(H+'/used.json','w'))
print(len(entries),'entries',os.path.getsize(out),'bytes')
