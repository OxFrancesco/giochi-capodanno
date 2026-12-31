import subprocess,numpy as np
def load(p,sr=44100,ch=1,ss=0,t=None):
    a=['ffmpeg','-v','error']+(['-ss',str(ss)] if ss else [])+(['-t',str(t)] if t else [])+['-i',p,'-f','f32le','-ac',str(ch),'-ar',str(sr),'-']
    x=np.frombuffer(subprocess.run(a,capture_output=True).stdout,np.float32).astype(np.float64)
    return x if ch==1 else x.reshape(-1,ch)
def f0(x,sr,lo=18,hi=260):
    """pitch of the pulse train by normalised autocorrelation, and how sure"""
    x=x-x.mean(); n=len(x); f=np.fft.rfft(x*np.hanning(n),2*n); r=np.fft.irfft(np.abs(f)**2)[:n]
    w=np.hanning(n); fw=np.fft.rfft(w,2*n); rw=np.fft.irfft(np.abs(fw)**2)[:n]
    r=r/(rw+1e-9); r=r/(r[0]+1e-12); a,b=int(sr/hi),min(int(sr/lo),n//2); k=r[a:b]
    if len(k)<3: return 0,0
    top=k.max(); i=np.argmax(k>top*0.93)  # the first strong one, not a multiple
    while i+1<len(k) and k[i+1]>k[i]: i+=1
    return sr/(a+i),k[i]
def db(v): return 20*np.log10(max(v,1e-9))
def bands(x,sr,edges=(0,120,500,2000,5000,10000,20000)):
    X=np.abs(np.fft.rfft(x*np.hanning(len(x))))**2; f=np.fft.rfftfreq(len(x),1/sr); s=X.sum()+1e-20
    return [10*np.log10(X[(f>=a)&(f<b)].sum()/s+1e-9) for a,b in zip(edges,edges[1:])]
