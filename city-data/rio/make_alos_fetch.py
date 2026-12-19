import json, math, urllib.request, numpy as np, rasterio
from rasterio.merge import merge
tok=json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/alos-dem"))["token"]
base="https://ai4edataeuwest.blob.core.windows.net/alos-dem/AW3D30_global/"
srcs=[rasterio.open(f"/vsicurl/{base}ALPSMLC30_{t}_DSM.tif?{tok}") for t in ("S023W044","S024W044")]
bounds=(-43.32,-23.05,-43.12,-22.865)
arr,tr=merge(srcs,bounds=bounds)
a=arr[0].astype(np.float32); print(a.shape, tr, a.min(), a.max())
def at(lon,lat):
  c=(lon-tr.c)/tr.a-.5; r=(lat-tr.f)/tr.e-.5
  i=int(np.floor(c)); j=int(np.floor(r)); u=c-i; v=r-j
  return (a[j,i]*(1-u)+a[j,i+1]*u)*(1-v)+(a[j+1,i]*(1-u)+a[j+1,i+1]*u)*v
# peaks at native resolution
for n,lo,la in [("Corcovado",-43.21049,-22.95192),("Sugarloaf",-43.15659,-22.94865),("DoisIrmaos",-43.2397,-22.9881),("Gavea",-43.2847,-22.9967),("Tijuca peak",-43.2858,-22.9339)]:
  c=int((lo-tr.c)/tr.a); r=int((la-tr.f)/tr.e); w=a[r-8:r+9,c-8:c+9]; print(n,"native max",w.max())
# resample to DEM grid 512x512
n=512; out=np.zeros((n,n),np.float32)
for j in range(n):
  ty=9262+j/64; lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*ty/16384))))
  for i in range(n):
    tx=6221+i/64; lon=tx/16384*360-180; out[j,i]=at(lon,lat)
q=np.clip(np.round(out*4),-32768,32767).astype('<i2')
q.tofile('alos-rio.i16'); np.save('alos-native.npy',a); json.dump({'transform':list(tr)[:6]},open('alos-native.json','w'))
d=np.fromfile('/Volumes/Kingston/Harness_3D/crates/harness_ide/assets/globe/rio.dem','<i2').reshape(n,n)*.25
for nm,lo,la in [("Corcovado",-43.21049,-22.95192),("Sugarloaf",-43.15659,-22.94865),("DoisIrmaos",-43.2397,-22.9881),("Gavea",-43.2847,-22.9967)]:
  i=int((((lo+180)/360*16384)-6221)*64); j=int((((1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*16384)-9262)*64)
  print(nm,"grid alos max",out[j-3:j+4,i-3:i+4].max(),"terrarium",d[j-3:j+4,i-3:i+4].max())
