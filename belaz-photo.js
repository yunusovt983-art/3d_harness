// Геометрия БЕЛАЗ-75710 и разреза мотора 1TB3026: перенесена из motor3d/belaz/photo.html без изменений формы.
// Фотореалистичная стилизация по листовке, не обмер и не паспортный чертёж.
export function buildBelazPhoto(THREE, RoundedBoxGeometry) {
  const scene = new THREE.Group();
  const TAU = Math.PI * 2, T = {PLANT: {wheelRadius: 3.998 / 2}}; // шина 59/80R63, диаметр 3,998 м
    // --------------------------------------------------------------- служебные материалы
    function mat(color, roughness = 0.6, metalness = 0.1, extra = {}) {
      return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    }
    const H = (n) => n & 0xffffff;
    const M = {
      yellow: new THREE.MeshPhysicalMaterial({ color: 0xe1a01d, roughness: .38, metalness: .12, clearcoat: .5, clearcoatRoughness: .28 }),
      yellowDeep: new THREE.MeshPhysicalMaterial({ color: 0xb67910, roughness: .48, metalness: .15, clearcoat: .35, clearcoatRoughness: .3 }),
      blue: new THREE.MeshPhysicalMaterial({ color: 0x1c3e91, roughness: .38, metalness: .2, clearcoat: .45, clearcoatRoughness: .28 }),
      white: new THREE.MeshPhysicalMaterial({ color: 0xd9d4c1, roughness: .52, metalness: .08 }),
      frame: mat(0x30383a, .62, .55),
      steel: mat(0x68777a, .44, .72),
      darkSteel: mat(0x22292b, .55, .62),
      chrome: mat(0xb7c4c5, .16, .92),
      rubber: mat(0x0b1012, .96, .0),
      rubberEdge: mat(0x151c1f, .86, .02),
      rim: mat(0xacb4b0, .34, .79),
      rimDark: mat(0x3c484d, .42, .65),
      copper: mat(0xbd6e30, .31, .7),
      copperDark: mat(0x7a3e1a, .42, .55),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x102d36, roughness: .08, metalness: .55, clearcoat: 1, clearcoatRoughness: .03 }),
      black: mat(0x0d1214, .8, .1),
      orange: new THREE.MeshStandardMaterial({ color: 0xff7c22, emissive: 0xff6a10, emissiveIntensity: 2.2, roughness: .3 }),
      headlamp: new THREE.MeshStandardMaterial({ color: 0xfff7df, emissive: 0xffd493, emissiveIntensity: 2.9, roughness: .2 }),
      tail: new THREE.MeshStandardMaterial({ color: 0x9f1d12, emissive: 0xff351d, emissiveIntensity: 1.4, roughness: .3 }),
      ground: null,
    };
    // --------------------------------------------------------------- геометрия
    const truck = new THREE.Group();
    scene.add(truck);

    function add(parent, geo, material, x = 0, y = 0, z = 0) {
      const m = new THREE.Mesh(geo, material);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    }
    function rbox(parent, w, h, d, r, material, x = 0, y = 0, z = 0) {
      return add(parent, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * .23, h * .23, d * .23)), material, x, y, z);
    }
    function cyl(parent, rt, rb, h, seg, material, x = 0, y = 0, z = 0) {
      return add(parent, new THREE.CylinderGeometry(rt, rb, h, seg), material, x, y, z);
    }
    function between(parent, a, b, r, material, radial = 10) {
      const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
      const len = va.distanceTo(vb);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, radial), material);
      m.position.copy(va).add(vb).multiplyScalar(.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
      m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    }
    function tube(parent, pts, r, material, radial = 8) {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      return add(parent, new THREE.TubeGeometry(curve, Math.max(8, pts.length * 4), r, radial, false), material);
    }
    function decal(text, opts = {}) {
      const { width = 1024, height = 256, font = 'bold 150px Helvetica, Arial, sans-serif', color = '#f1e9d2', bg = null, sub = null } = opts;
      const c = document.createElement('canvas'); c.width = width; c.height = height;
      const g = c.getContext('2d');
      if (bg) { g.fillStyle = bg; g.fillRect(0, 0, width, height); }
      g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = font; g.fillText(text, width / 2, height * (sub ? .42 : .52));
      if (sub) { g.font = `bold ${Math.round(height * .2)}px Helvetica, Arial, sans-serif`; g.fillText(sub, width / 2, height * .76); }
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      return new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    }
    function addDecal(parent, material, w, h, x, y, z, side = 1) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      m.position.set(x, y, z);
      if (side < 0) m.rotation.y = Math.PI;
      m.renderOrder = 12; parent.add(m); return m;
    }

    // --------------------------------------------------------------- тележка и рама
    const FRAME_Y = 4.45;
    rbox(truck, 16.5, .52, 3.9, .08, M.frame, -0.7, FRAME_Y, 0);
    for (const z of [-1.5, 1.5]) rbox(truck, 17.0, .42, .5, .06, M.darkSteel, -0.7, FRAME_Y - .25, z);
    for (const x of [-8.2, -6.0, -3.8, -1.6, 0.8, 3.0, 5.0, 6.7]) rbox(truck, .36, .42, 4.6, .04, M.darkSteel, x, FRAME_Y - .31, 0);
    // мосты
    for (const x of [4.2, -3.8]) {
      add(truck, new THREE.CylinderGeometry(.46, .46, 6.55, 24), M.darkSteel, x, 2.05, 0).rotation.x = Math.PI / 2;
      for (const z of [-2.0, 2.0]) rbox(truck, .72, .42, .68, .12, M.darkSteel, x, 2.05, z);
    }
    // продольные тяги и амортизаторы — видны между рамой и мостом
    for (const x of [4.2, -3.8]) for (const z of [-1.85, 1.85]) {
      between(truck, [x - .75, 4.05, z], [x, 2.3, z], .095, M.darkSteel);
      between(truck, [x + 1.15, 4.15, z], [x + .12, 2.6, z], .035, M.chrome);
    }

    // --------------------------------------------------------------- кузов
    {
      const s = new THREE.Shape();
      s.moveTo(-10.85, 5.02);
      s.lineTo(-10.38, 8.22);
      s.lineTo(4.72, 8.22);
      s.lineTo(5.58, 7.36);
      s.lineTo(4.40, 7.13);
      s.lineTo(2.18, 7.07);
      s.lineTo(1.60, 5.55);
      s.lineTo(0.15, 5.00);
      s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: 7.15, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 2, curveSegments: 2 });
      geo.translate(0, 0, -3.575);
      add(truck, geo, M.yellow);
      // верхний белый борт и «открытая» тёмная внутренность
      rbox(truck, 15.25, .16, .22, .035, M.white, -2.82, 8.23, 3.47);
      rbox(truck, 15.25, .16, .22, .035, M.white, -2.82, 8.23, -3.47);
      rbox(truck, .22, .16, 6.92, .035, M.white, -10.32, 8.23, 0);
      rbox(truck, .22, .16, 6.92, .035, M.white, 4.73, 8.23, 0);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(14.7, 6.55), mat(0x30271d, .95, .0));
      top.rotation.x = -Math.PI / 2; top.position.set(-2.8, 8.15, 0); top.receiveShadow = true; truck.add(top);
      const floorLine = new THREE.Mesh(new THREE.PlaneGeometry(14.3, 6.1), mat(0x42362a, .97, .0));
      floorLine.rotation.x = -Math.PI / 2; floorLine.position.set(-2.8, 8.159, 0); truck.add(floorLine);
      // рёбра кузова
      for (const x of [-9.1, -6.9, -4.7, -2.5, -0.3, 1.9]) for (const side of [-1, 1]) {
        rbox(truck, .24, 2.9, .19, .05, M.yellowDeep, x, 6.53, side * 3.585);
      }
      for (const x of [-8.9, -5.8, -2.7, 0.4]) {
        rbox(truck, .16, .14, 7.0, .04, M.yellowDeep, x, 8.165, 0);
      }
      // бортовые надписи
      const mark = decal('BELAZ', { width: 1000, height: 260, font: '900 160px Helvetica, Arial, sans-serif', color: '#f5efdc' });
      addDecal(truck, mark, 4.9, 1.27, -4.2, 7.04, 3.70, 1);
      addDecal(truck, mark, 4.9, 1.27, -4.2, 7.04, -3.70, -1);
      const plate = decal('450 TON', { width: 700, height: 180, font: '800 110px Helvetica, Arial, sans-serif', color: '#f3e9d3', bg: 'rgba(20, 48, 120, .96)' });
      addDecal(truck, plate, 2.6, .67, .9, 6.8, 3.72, 1);
      addDecal(truck, plate, 2.6, .67, .9, 6.8, -3.72, -1);
      const num = decal('75710', { width: 420, height: 140, font: '700 100px Helvetica, Arial, sans-serif', color: '#222c34' });
      addDecal(truck, num, 1.05, .35, 5.3, 6.93, 1.976, 1);
      addDecal(truck, num, 1.05, .35, 5.3, 6.93, -1.976, -1);
    }

    // гидроцилиндры подъёма кузова
    for (const z of [-1.42, 1.42]) {
      between(truck, [-5.25, 4.58, z], [-6.4, 5.63, z], .135, M.darkSteel, 12);
      between(truck, [-6.32, 5.57, z], [-7.15, 6.25, z], .065, M.chrome, 12);
    }

    // --------------------------------------------------------------- кабина
    {
      const cab = new THREE.Group(); truck.add(cab);
      rbox(cab, 3.3, 2.5, 3.85, .16, M.yellow, 6.0, 6.0, 0);
      rbox(cab, 3.52, .22, 4.08, .08, M.yellowDeep, 6.0, 7.36, 0);
      // лобовое стекло
      rbox(cab, .06, 1.04, 3.42, .03, M.glass, 7.665, 6.66, 0);
      // боковые стёкла
      rbox(cab, 1.78, .96, .045, .025, M.glass, 5.72, 6.66, 1.94);
      rbox(cab, 1.78, .96, .045, .025, M.glass, 5.72, 6.66, -1.94);
      // рамы стёкол
      for (const z of [1.97, -1.97]) {
        for (const y of [7.22, 6.08]) rbox(cab, 2.1, .075, .055, .015, M.yellowDeep, 5.75, y, z);
        for (const x of [4.72, 6.7]) rbox(cab, .075, 1.2, .055, .015, M.yellowDeep, x, 6.65, z);
        rbox(cab, .09, 2.15, .12, .03, M.yellowDeep, 6.87, 6.5, z * .98);
      }
      rbox(cab, .07, 1.1, .055, .012, M.yellowDeep, 7.72, 6.66, 0); // стойка лобового
      // стеклоочистители
      between(cab, [7.71, 6.25, -1.15], [7.73, 6.85, -1.55], .012, M.black, 6);
      between(cab, [7.71, 6.25, .55], [7.73, 6.85, .95], .012, M.black, 6);
      // фары и решётка
      for (const z of [-1.42, 1.42]) {
        add(cab, new THREE.CylinderGeometry(.16, .16, .08, 20), M.headlamp, 7.76, 5.86, z).rotation.z = Math.PI / 2;
        add(cab, new THREE.TorusGeometry(.17, .025, 8, 24), M.chrome, 7.79, 5.86, z).rotation.y = Math.PI / 2;
      }
      rbox(cab, .06, .62, 1.45, .05, M.black, 7.7, 5.18, 0);
      for (let i = 0; i < 5; i += 1) rbox(cab, .025, .035, 1.15, .01, M.steel, 7.735, 5.43 - i * .1, 0);
      rbox(cab, .07, .16, 3.35, .02, M.white, 7.7, 5.0, 0);
      // поворотники
      for (const z of [-1.86, 1.86]) rbox(cab, .06, .12, .22, .02, M.orange, 7.73, 5.8, z);
      // зеркала
      for (const z of [-1, 1]) {
        between(cab, [7.55, 7.08, z * 1.82], [7.52, 7.15, z * 2.44], .025, M.darkSteel, 7);
        rbox(cab, .18, .48, .13, .04, M.black, 7.5, 7.18, z * 2.5);
      }
      // крышевой маяк и световая балка
      add(cab, new THREE.CylinderGeometry(.14, .16, .13, 20), M.darkSteel, 5.55, 7.52, .78);
      add(cab, new THREE.CylinderGeometry(.11, .11, .2, 20), M.orange, 5.55, 7.66, .78);
      for (const z of [-1.22, -.42, .42, 1.22]) add(cab, new THREE.SphereGeometry(.1, 16, 12), M.headlamp, 7.62, 7.47, z);
      // дверная ручка
      between(cab, [7.02, 6.25, 2.0], [7.02, 6.05, 2.0], .028, M.darkSteel, 7);
      // лестница к кабине
      for (const z of [1.99, 2.55]) between(truck, [7.21, .45, z], [7.21, 4.72, z], .035, M.blue, 8);
      for (let i = 0; i < 12; i += 1) between(truck, [7.21, .75 + i * .345, 1.99], [7.21, .75 + i * .345, 2.55], .022, M.blue, 7);
    }

    // --------------------------------------------------------------- площадка, перила, настил
    {
      for (const side of [-1, 1]) {
        rbox(truck, 8.0, .10, .89, .03, M.darkSteel, 1.8, 5.0, side * 3.03);
        // ограждение
        between(truck, [0.0, 6.02, side * 3.35], [7.25, 6.02, side * 3.35], .040, M.blue, 8);
        between(truck, [0.0, 5.6, side * 3.35], [0.0, 6.42, side * 3.35], .036, M.blue, 8);
        for (const x of [0.0, 1.45, 2.9, 4.35, 5.8, 7.25]) between(truck, [x, 5.05, side * 3.35], [x, 6.02, side * 3.35], .036, M.blue, 8);
        between(truck, [7.25, 5.05, side * 3.35], [7.25, 6.42, side * 3.35], .04, M.blue, 8);
      }
      // переднее ограждение площадки
      between(truck, [7.25, 6.02, -3.35], [7.25, 6.02, 3.35], .04, M.blue, 8);
    }
    // лестничная площадка сверху слева
    rbox(truck, 1.3, .12, 1.18, .03, M.darkSteel, 7.65, 4.97, 3.55);
    for (const x of [7.08, 8.22]) for (const z of [2.98, 4.15]) between(truck, [x, 5.03, z], [x, 6.45, z], .032, M.blue, 8);
    between(truck, [7.08, 6.43, 2.98], [8.22, 6.43, 2.98], .034, M.blue, 8);
    between(truck, [7.08, 6.43, 4.15], [8.22, 6.43, 4.15], .034, M.blue, 8);
    between(truck, [8.22, 6.43, 2.98], [8.22, 6.43, 4.15], .034, M.blue, 8);
    between(truck, [7.08, 6.43, 2.98], [7.08, 6.43, 4.15], .034, M.blue, 8);
    // ступеньки с земли к площадке
    for (const z of [2.98, 4.15]) between(truck, [8.45, .45, z], [8.45, 4.7, z], .035, M.blue, 8);
    for (let i = 0; i < 12; i += 1) between(truck, [8.45, .78 + i * .33, 2.98], [8.45, .78 + i * .33, 4.15], .022, M.blue, 7);

    // --------------------------------------------------------------- боковые панели, воздуховоды и выхлоп
    {
      for (const z of [-1, 1]) {
        rbox(truck, 2.55, 1.1, .18, .06, M.blue, 3.25, 5.78, z * 2.09);
        for (let i = 0; i < 6; i += 1) rbox(truck, 2.25, .045, .05, .015, M.darkSteel, 3.25, 5.38 + i * .15, z * 2.2);
        rbox(truck, 1.4, .68, .16, .05, M.blue, 5.0, 6.28, z * 2.09);
        for (let i = 0; i < 4; i += 1) rbox(truck, 1.18, .035, .04, .012, M.darkSteel, 5.0, 6.1 + i * .11, z * 2.2);
      }
      // выхлопные трубы за кабиной
      for (const z of [-1.48, 1.48]) {
        between(truck, [4.56, 5.2, z], [4.76, 7.65, z], .11, M.darkSteel, 14);
        between(truck, [4.76, 7.65, z], [4.77, 8.36, z], .135, M.black, 14);
        add(truck, new THREE.TorusGeometry(.135, .02, 8, 24), M.chrome, 4.77, 8.33, z).rotation.x = Math.PI / 2;
      }
      // табличка Siemens на борту
      const si = decal('SIEMENS', { width: 640, height: 150, font: '700 95px Helvetica, Arial, sans-serif', color: '#e8ddc6', bg: 'rgba(14, 38, 68, .9)' });
      addDecal(truck, si, 1.15, .27, 3.25, 5.75, 2.1, 1);
      addDecal(truck, si, 1.15, .27, 3.25, 5.75, -2.1, -1);
    }

    // --------------------------------------------------------------- колёса и мотор-колёса
    const wheelR = T.PLANT.wheelRadius;
    const WHEEL_W = 1.24;
    const WHEEL_INNER = 3.04;
    const WHEEL_OUTER = 4.32;
    const AXLES = [4.2, -3.8];
    const wheels = [];
    const motorGlow = [];
    const glowMatBase = () => new THREE.MeshStandardMaterial({ color: 0x233a32, emissive: 0x64e3c6, emissiveIntensity: 0.03, roughness: .38, metalness: .5 });

    function makeTire(radius, width) {
      const pts = [
        [0.82, -.53], [.93, -.63], [1.18, -.665], [1.55, -.63], [1.78, -.57],
        [1.90, -.45], [1.975, -.26], [2.0, 0], [1.975, .26], [1.90, .45],
        [1.78, .57], [1.55, .63], [1.18, .665], [.93, .63], [.82, .53],
      ].map(([r, a]) => new THREE.Vector2(r * radius / 2.0, a * width / 1.24));
      const g = new THREE.LatheGeometry(pts, 64);
      g.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(g, M.rubber); m.castShadow = m.receiveShadow = true;
      return m;
    }

    for (let ai = 0; ai < 2; ai += 1) {
      for (let sd = 0; sd < 2; sd += 1) {
        const sign = sd === 0 ? 1 : -1;
        const gi = ai * 2 + sd; // M1 — перед лево, M2 — перед право, M3 — зад лево, M4 — зад право
        for (const zc of [sign * WHEEL_INNER, sign * WHEEL_OUTER]) {
          const wg = new THREE.Group();
          wg.position.set(AXLES[ai], wheelR, zc);
          wg.add(makeTire(wheelR, WHEEL_W));
          // протектор: крупные грунтозацепы
          const lugGeo = new THREE.BoxGeometry(0.26, 0.15, WHEEL_W * .88);
          const lugs = new THREE.InstancedMesh(lugGeo, M.rubberEdge, 30);
          const dummy = new THREE.Object3D();
          for (let k = 0; k < 30; k += 1) {
            const a = (k / 30) * TAU + (k % 2 ? .05 : 0);
            dummy.position.set(Math.cos(a) * (wheelR - .03), Math.sin(a) * (wheelR - .03), 0);
            dummy.rotation.set(0, 0, a + Math.PI / 2);
            dummy.updateMatrix(); lugs.setMatrixAt(k, dummy.matrix);
          }
          lugs.castShadow = true; lugs.receiveShadow = true; wg.add(lugs);
          // боковины: белая полоса и диск
          for (const face of [-1, 1]) {
            const zf = face * (WHEEL_W / 2 + .006);
            const ring = new THREE.Mesh(new THREE.RingGeometry(1.27, 1.35, 64), mat(0xc9c5b4, .75, .05, { side: THREE.DoubleSide }));
            ring.position.z = zf; ring.rotation.y = face < 0 ? Math.PI : 0; wg.add(ring);
            add(wg, new THREE.CylinderGeometry(1.04, 1.04, .07, 40), M.rim, 0, 0, zf).rotation.x = Math.PI / 2;
            const dish = add(wg, new THREE.CylinderGeometry(.92, .93, .16, 40), M.rimDark, 0, 0, face * .56);
            dish.rotation.x = Math.PI / 2;
          }
          // спицы/диск и ступица
          for (let k = 0; k < 10; k += 1) {
            const a = k / 10 * TAU;
            for (const face of [-1, 1]) {
              const spoke = new THREE.Mesh(new THREE.BoxGeometry(.13, .74, .06), M.rim);
              spoke.position.set(Math.cos(a) * .5, Math.sin(a) * .5, face * .70);
              spoke.rotation.z = a - Math.PI / 2;
              wg.add(spoke);
            }
          }
          add(wg, new THREE.CylinderGeometry(.34, .34, .94, 32), M.rimDark, 0, 0, 0).rotation.x = Math.PI / 2;
          add(wg, new THREE.CylinderGeometry(.2, .24, .86, 24), M.chrome, 0, 0, 0).rotation.x = Math.PI / 2;
          for (let k = 0; k < 10; k += 1) {
            const a = k / 10 * TAU;
            for (const face of [-1, 1]) {
              const nut = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, .05, 8), M.chrome);
              nut.position.set(Math.cos(a) * .29, Math.sin(a) * .29, face * .74);
              nut.rotation.x = Math.PI / 2; wg.add(nut);
            }
          }
          truck.add(wg);
          wheels.push({ group: wg, motor: gi });
        }
        // свечение мотора внутри мотор-колеса (видно в рентгене)
        const gm = glowMatBase();
        const glow = new THREE.Mesh(new THREE.TorusGeometry(1.46, .05, 10, 48), gm);
        glow.position.set(AXLES[ai], wheelR, sign * 3.68); truck.add(glow); glow.visible = false;
        motorGlow.push({ mesh: glow, material: gm, motor: gi });
      }
    }

    // --------------------------------------------------------------- раскраска и тени
    truck.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    // --------------------------------------------------------------- мотор в разрезе
    // Типовая учебная иллюстрация, не паспортный чертёж 1TB3026-0GB03:
    // статор с пазовой обмоткой и лобовыми частями, короткозамкнутый ротор,
    // вал, подшипники и клеммная коробка. Один из четырёх моторов.
    const motorRoot = new THREE.Group();
    motorRoot.position.set(0, 2.68, 0);
    motorRoot.rotation.y = -0.56;
    motorRoot.visible = false;
    scene.add(motorRoot);

    const motorInner = new THREE.Group();
    motorInner.rotation.x = Math.PI / 2; // ось цилиндра local y → мировой z (ось колеса)
    motorRoot.add(motorInner);

    const mHousing = new THREE.MeshPhysicalMaterial({ color: 0x425157, roughness: .4, metalness: .82, clearcoat: .12, side: THREE.DoubleSide });
    const mLam = new THREE.MeshStandardMaterial({ color: 0x788380, roughness: .36, metalness: .78, side: THREE.DoubleSide });
    const mRotor = new THREE.MeshStandardMaterial({ color: 0x858e8b, roughness: .3, metalness: .85 });
    const mCopper = new THREE.MeshStandardMaterial({ color: 0xc67436, roughness: .28, metalness: .72 });
    const mCopperDark = new THREE.MeshStandardMaterial({ color: 0x6d2f19, roughness: .5, metalness: .52, side: THREE.DoubleSide });
    const MB = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r);
    const CUT0 = Math.PI * 0.66, CUTL = Math.PI * 1.56; // срез ~ 80°: видно внутренности

    {
      // наружный корпус-статор: неполный цилиндр, чтобы был виден разрез
      add(motorInner, new THREE.CylinderGeometry(1.16, 1.16, 1.84, 72, 1, true, CUT0, CUTL), mHousing);
      add(motorInner, new THREE.CylinderGeometry(1.235, 1.235, .12, 72, 1, true, CUT0, CUTL), mHousing).position.y = .86;
      add(motorInner, new THREE.CylinderGeometry(1.235, 1.235, .12, 72, 1, true, CUT0, CUTL), mHousing).position.y = -.86;

      // пакет статора
      add(motorInner, new THREE.CylinderGeometry(.90, .90, 1.25, 72, 1, true, CUT0, CUTL), mLam);
      // ламели — тонкие тёмные полосы поперёк пакета
      for (let i = 0; i < 8; i += 1) {
        const band = add(motorInner, new THREE.CylinderGeometry(.904, .904, .012, 72, 1, true, CUT0, CUTL), M.darkSteel);
        band.position.y = -.55 + i * .157;
      }

      // медные пазовые стержни
      for (let k = 0; k < 36; k += 1) {
        const a = CUT0 + ((k + .5) / 36) * CUTL;
        const bar = new THREE.Mesh(new THREE.BoxGeometry(.085, 1.12, .075), mCopper);
        bar.position.set(Math.sin(a) * .705, 0, Math.cos(a) * .705);
        bar.rotation.y = a; bar.castShadow = true; bar.receiveShadow = true; motorInner.add(bar);
      }
      // лобовые части обмотки — медные торы на торцах
      for (const y of [-.76, .76]) {
        const w1 = new THREE.Mesh(new THREE.TorusGeometry(.715, .085, 12, 64), mCopper);
        w1.rotation.x = Math.PI / 2; w1.position.y = y; w1.castShadow = true; motorInner.add(w1);
        const w2 = new THREE.Mesh(new THREE.TorusGeometry(.61, .055, 10, 64), mCopperDark);
        w2.rotation.x = Math.PI / 2; w2.position.y = y * 1.035; motorInner.add(w2);
      }
      // торцевые кольца и подшипники
      for (const y of [-.96, .96]) {
        add(motorInner, new THREE.TorusGeometry(.91, .055, 10, 72), mHousing).rotation.x = Math.PI / 2;
        const brg = add(motorInner, new THREE.TorusGeometry(.255, .065, 12, 40), M.chrome);
        brg.rotation.x = Math.PI / 2; brg.position.y = y;
      }
      // ротор: сердечник, беличья клетка, вал
      add(motorInner, new THREE.CylinderGeometry(.535, .535, 1.36, 64), mRotor);
      for (let k = 0; k < 28; k += 1) {
        const a = (k / 28) * TAU;
        const bar = add(motorInner, new THREE.CylinderGeometry(.030, .030, 1.4, 8), mCopper);
        bar.position.set(Math.sin(a) * .535, 0, Math.cos(a) * .535);
      }
      add(motorInner, new THREE.CylinderGeometry(.155, .155, 2.75, 28), M.chrome);
      add(motorInner, new THREE.CylinderGeometry(.10, .10, .14, 24), M.darkSteel).position.y = 1.2;
      // лопасти вентилятора на заднем торце
      for (let k = 0; k < 12; k += 1) {
        const a = (k / 12) * TAU;
        const blade = add(motorInner, new THREE.BoxGeometry(.075, .08, .36), M.darkSteel);
        blade.position.set(Math.sin(a) * .43, -.88, Math.cos(a) * .43);
        blade.rotation.y = a;
      }
      // клеммная коробка сверху (local −z после поворота = вверх)
      const tb = add(motorInner, MB(.74, .82, .38, .075), mHousing);
      tb.position.set(0, .18, -1.27);
      for (const x of [-.22, 0, .22]) {
        const gl = add(motorInner, new THREE.CylinderGeometry(.062, .062, .16, 14), M.darkSteel);
        gl.position.set(x, .39, -1.27);
      }
      const nb = add(motorInner, MB(.44, .24, .022, .025), mat(0xc9c3a9, .5, .35));
      nb.position.set(0, .18, -1.47);
      const nlabel = decal('1TB3026', { width: 512, height: 160, font: '700 95px Helvetica, Arial, sans-serif', color: '#1f262a' });
      const nm = new THREE.Mesh(new THREE.PlaneGeometry(.38, .115), nlabel); nm.position.set(0, .19, -1.482); motorInner.add(nm);
      // кабели от коробки
      for (const x of [-.23, .23]) {
        const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, .42, -1.27), new THREE.Vector3(x * 1.3, .78, -1.08),
          new THREE.Vector3(x * 1.5, .7, -.25), new THREE.Vector3(x * 1.45, .28, .66),
        ]), 30, .045, 8, false), mCopperDark);
        motorInner.add(cable);
      }
    }
    // лапы крепления
    for (const x of [-.62, .62]) rbox(motorRoot, .35, .15, 1.5, .04, mHousing, x, -1.17, 0);
    // едва заметный ореол-кольцо на полу сцены
    {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.35, .035, 8, 96), new THREE.MeshBasicMaterial({ color: 0xdb9a45, transparent: true, opacity: .35 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = .06; ring.name = 'motorHalo'; scene.add(ring);
    }

    const showFloor = new THREE.Group(); showFloor.visible = false; scene.add(showFloor);
    {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.9, 4.3, .8, 64), new THREE.MeshStandardMaterial({ color: 0x11181b, roughness: .46, metalness: .6 }));
      disc.position.y = .4; disc.receiveShadow = true; disc.castShadow = true; showFloor.add(disc);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(4.0, .065, 8, 96), mat(0xbe8237, .32, .65));
      lip.rotation.x = Math.PI / 2; lip.position.y = .81; showFloor.add(lip);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(4.1, .026, 6, 96), new THREE.MeshBasicMaterial({ color: 0xe4a34e, transparent: true, opacity: .5 }));
      rim.rotation.x = Math.PI / 2; rim.position.y = .06; showFloor.add(rim);
    }
    const motorHalo = scene.getObjectByName('motorHalo');

  return {scene, truck, wheels, motorRoot, motorHalo, showFloor, M};
}
