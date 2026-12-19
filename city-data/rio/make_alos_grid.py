import json, math, base64, numpy as np
a=np.load('alos-native.npy'); t=json.load(open('alos-native.json'))['transform']; A,_,C,_,Ee,F=t
def rc(lo,la): return (la-F)/Ee, (lo-C)/A
for n,lo,la in [("Corcovado",-43.21049,-22.95192),("Sugarloaf",-43.15659,-22.94865),("DoisIrmaos",-43.2397,-22.9881),("Gavea",-43.2847,-22.9967)]:
  r,c=map(int,rc(lo,la)); w=a[r-20:r+21,c-20:c+21]; jj,ii=np.unravel_index(w.argmax(),w.shape)
  print(n, w.max(), "at", round(C+(c-20+ii+.5)*A,5), round(F+(r-20+jj+.5)*Ee,5))
def bil(img,r,c):
  r0=np.clip(np.floor(r).astype(int),0,img.shape[0]-2); c0=np.clip(np.floor(c).astype(int),0,img.shape[1]-2); v=np.clip(r-r0,0,1); u=np.clip(c-c0,0,1)
  return (img[r0,c0]*(1-u)+img[r0,c0+1]*u)*(1-v)+(img[r0+1,c0]*(1-u)+img[r0+1,c0+1]*u)*v
N=768; S=N/8
i=np.arange(N); tx=6221+i/S; ty=9262+i/S
lon=tx/16384*360-180; lat=np.degrees(np.arctan(np.sinh(np.pi*(1-2*ty/16384))))
LON,LAT=np.meshgrid(lon,lat)
r,c=rc(LON,LAT); al=bil(a,r-.5,c-.5)
d=np.fromfile('/Volumes/Kingston/Harness_3D/crates/harness_ide/assets/globe/rio.dem','<i2').reshape(512,512)*.25
tr_=bil(d, (ty[:,None]-9262)*64+0*LON, (tx[None,:]-6221)*64+0*LAT)
w=np.clip((al-30)/50,0,1); w=w*w*(3-2*w)
h=tr_*(1-w)+al*w
print("blend peaks max", h.max(), "alos weight>0.5 frac", (w>.5).mean())
q=np.clip(np.round(h*4),-32768,32767).astype('<i2')
json.dump({'source':'ALOS World 3D-30m (AW3D30) DSM © JAXA, тайлы ALPSMLC30_S023W044 и S024W044 через Microsoft Planetary Computer; ниже 30–80 м плавно заменён Terrarium (rio.dem)',
  'n':N,'unit_m':0.25,'tile_z14':{'x0':6221,'y0':9262,'span':8},'blend':'w = smoothstep(30, 80, ALOS); h = Terrarium*(1-w) + ALOS*w',
  'b64_i16le':base64.b64encode(q.tobytes()).decode()}, open('/Volumes/Kingston/Harness_3D/docs/city-data/rio/alos.json','w'))
