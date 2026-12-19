#!/bin/bash
x=$1; y=$2; f=15-$x-$y
[ -s $f.webp ] && exit 0
read xmin ymin xmax ymax < <(python3 -c "
m=20037508.342789244; s=2*m/32768; x,y=$x,$y
print(x*s-m, m-(y+1)*s, (x+1)*s-m, m-y*s)")
for t in 1 2 3; do
  curl -s -m 120 -o $f.jpg "https://pgeo3.rio.rj.gov.br/arcgis/rest/services/Imagens/Mosaico_2023/ImageServer/exportImage?bbox=$xmin,$ymin,$xmax,$ymax&bboxSR=3857&imageSR=3857&size=2048,2048&format=jpg&compressionQuality=90&interpolation=RSP_BilinearInterpolation&f=image" && file $f.jpg | grep -q JPEG && break
done
cwebp -quiet -q 70 $f.jpg -o $f.webp && rm $f.jpg
