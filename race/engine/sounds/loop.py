"""Cuts a loop with one steady pitch out of a recording of an engine, also where it speeds up."""
import glob,sys,wave; from au import *
SR=44100
def path(i): return i if '/' in i else glob.glob(f'dl/fs/{i}/a.*')[0]
def corr_at(x,c,w,lo,hi):
    a=x[c-w:c+w]; best=(0,0); n=len(a)
    F=np.fft.rfft(a*np.hanning(n),2*n); r=np.fft.irfft(np.abs(F)**2)[:n]; H=np.fft.rfft(np.hanning(n),2*n); rw=np.fft.irfft(np.abs(H)**2)[:n]
    r=r/(rw+1e-9)/(r[0]/rw[0]+1e-15); k=r[lo:hi]; i=int(np.argmax(k)); 
    if 0<i<len(k)-1:
        d=k[i-1]-2*k[i]+k[i+1]; o=0.5*(k[i-1]-k[i+1])/d if d else 0
    else: o=0
    return lo+i+o,k[i]
def track(x,guide):
    """guide: list of (seconds, hertz). Returns pitch every 10 ms and how sure on average"""
    hop=441; g=np.interp(np.arange(0,len(x),hop)/SR,[a for a,_ in guide],[b for _,b in guide]); lp=x-np.convolve(x,np.ones(5)/5,'same')*0
    out=[];sure=[]
    for k,h in enumerate(g):
        w=int(2.2*SR/h); c=k*hop
        if c-w<0 or c+w>len(x): out.append(np.nan); continue
        p,s=corr_at(lp,c,w,int(SR/h*.86),int(SR/h*1.16)); out.append(SR/p); sure.append(s)
    f=np.array(out); ok=~np.isnan(f); f=np.interp(np.arange(len(f)),np.where(ok)[0],f[ok])
    f=np.array([np.median(f[max(0,i-7):i+8]) for i in range(len(f))]); f=np.convolve(np.pad(f,9,'edge'),np.hanning(19)/np.hanning(19).sum(),'valid')
    return f,float(np.mean(sure))
def up(x,m=4):
    n=len(x); X=np.fft.rfft(x); return np.fft.irfft(np.concatenate([X,np.zeros(n*m//2+1-len(X))]),n*m)*m
def smooth(v,w):
    """a moving average with soft edges, as long as v"""
    k=np.hanning(w); k/=k.sum(); n=len(v)+2*w; p=np.pad(v,w,'edge'); return np.fft.irfft(np.fft.rfft(p,n)*np.fft.rfft(np.concatenate([k,np.zeros(n-w)])),n)[w+w//2:][:len(v)]
def flat(x,guide,level=True):
    """the same sound at one pitch and one loudness"""
    f,s=track(x,guide); fs=np.interp(np.arange(len(x)),np.arange(len(f))*441,f); ph=np.concatenate([[0],np.cumsum(fs/SR)])[:len(x)]
    hz=float(np.exp(np.mean(np.log(f)))); n=int(ph[-1]/hz*SR); t=np.interp(np.arange(n)*hz/SR,ph,np.arange(len(x)))
    u=up(x); y=np.interp(t*4,np.arange(len(u)),u)
    if level:
        e=np.sqrt(np.maximum(smooth(y*y,int(SR*.35)),1e-12)); y=y*(np.median(e)/np.maximum(e,np.median(e)*.3))
    return y,hz,s
def loop(y,hz,want=1.2,fade=.09,even=2):
    """a piece of whole engine turns whose end runs into its start"""
    cyc=SR/hz; N=max(even,int(round(want*hz/even))*even); L=int(round(N*cyc)); F=int(fade*SR); best=None
    for a in range(F+int(.05*SR),len(y)-L-200,max(1,int(cyc/3))):
        s1=y[a-F:a]
        for d in range(-int(cyc*.06),int(cyc*.06)+1,3):
            s2=y[a+L+d-F:a+L+d]; 
            if len(s2)<F: continue
            c=np.dot(s1,s2)/np.sqrt(np.dot(s1,s1)*np.dot(s2,s2)+1e-12)
            if best is None or c>best[0]: best=(c,a,L+d)
    c,a,L=best; z=y[a:a+L].copy(); w=np.linspace(0,1,F)
    # near the end, fade into what came before the start. Alike parts add as they are, unlike parts by power
    g=np.sqrt(w*w+(1-w)**2+2*w*(1-w)*max(c,0)); z[-F:]=(z[-F:]*(1-w)+y[a-F:a]*w)/g
    return z,N/(L/SR),c
def save(p,x,sr=SR):
    w=wave.open(p,'wb'); ch=1 if x.ndim==1 else x.shape[1]; w.setnchannels(ch); w.setsampwidth(2); w.setframerate(int(sr)); w.writeframes((np.clip(x,-1,1)*32767).astype('<i2').tobytes()); w.close()
def tell(z,hz):
    # share of the energy on the engine's own tones
    X=np.abs(np.fft.rfft(np.tile(z,4)*np.hanning(4*len(z))))**2; f=np.fft.rfftfreq(4*len(z),1/SR); r=f/(hz/2); on=np.abs(r-np.round(r))*hz/2<3; m=(f>30)&(f<3000)
    crest=np.abs(z).max()/z.std(); clip=np.mean(np.abs(z)>np.abs(z).max()*.985)
    return 'tones %.1f dB crest %.1f flat-tops %.2f%% bands %s'%(10*np.log10(X[on&m].sum()/X[~on&m].sum()),crest,clip*100,' '.join('%d'%b for b in bands(z,SR)))
