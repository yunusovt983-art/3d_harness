import sys, numpy as np, rasterio
from rasterio.warp import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image
url=sys.argv[1]; out=sys.argv[2]
W=H=2048
b=(-43.30810546875,-23.03929774776973,-43.13232421875,-22.877440464897134)
t=from_bounds(*b,W,H)
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",GDAL_HTTP_TIMEOUT="60",GDAL_HTTP_MAX_RETRY="3"):
  with rasterio.open(url) as src:
    print(src.bounds, src.crs, src.res, flush=True)
    with WarpedVRT(src,crs="EPSG:4326",transform=t,width=W,height=H,resampling=Resampling.lanczos) as v:
      rgb=v.read([1,2,3])
print("empty", (rgb==0).all(axis=0).mean())
Image.fromarray(rgb.transpose(1,2,0)).save(out,quality=88)
