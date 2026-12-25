(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MaxPinchMath=api;})(typeof window!=='undefined'?window:this,()=>{
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
  const limit=(x,y,rx,ry)=>{const length=Math.hypot(x/rx,y/ry),scale=length>.42?.42/length:1;return {x:x*scale,y:y*scale};};
  const chinResponse = .72, earResponse = .6;
  function localSourcePoint(x,y,p,w,h){
    if (p.chin) {
      const across = 1 - smooth(.14, 1, Math.abs((x - p.ax) / p.rx));
      // Stretch the jaw progressively below the lips. A wide vertical ramp
      // keeps the lip texture from folding over itself during a deep pull.
      const jaw = smooth(h * .68, h * .91, y) * (1 - smooth(h * .92, h * .995, y));
      const weight = chinResponse * across * jaw;
      return { x: clamp(x - p.x * weight, 0, w - 1.001),
        y: clamp(y - p.y * weight * (p.y < 0 ? .32 : 1), 0, h - 1.001) };
    }
    const r2=((x-p.ax-p.x)/p.rx)**2+((y-p.ay-p.y)/p.ry)**2;
    if (p.ear) {
      if (r2 >= 1) return { x, y };
      // Lengthen the ear from its root, so the cheek next to it stays put.
      const side = p.root < w / 2 ? -1 : 1;
      const length = w * .09 + Math.max(0, p.x * side);
      const weight = (1 - r2 ** 2) ** 2 * smooth(0, length, (x - p.root) * side);
      // An ear gives less when pushed in, which also keeps its outline from folding.
      const give = p.x * side < 0 ? .45 : 1;
      return { x: clamp(x - p.x * weight * give, 0, w - 1.001),
        y: clamp(y - p.y * weight, 0, h - 1.001) };
    }
    if(r2>=1||y<=h*.49)return {x,y};
    // The center of the face follows the head as one unit. Limit local
    // stretching to the outer cheek and taper it before the nose and lips.
    const eyes = smooth(h * .49, h * .62, y);
    const chin = 1 - smooth(h * .82, h * .88, y);
    const outerCheek = smooth(w * .15, w * .29, Math.abs(x - w * .555));
    const weight = .65 * (1 - r2) ** 3 * eyes * chin * outerCheek;
    return {x:clamp(x-p.x*weight,0,w-1.001),y:clamp(y-p.y*weight,0,h-1.001)};
  }

  function headPull(p, w, h) {
    // Rotate around the neck so the forehead leans toward a sideways pull.
    const response = p.chin ? chinResponse : p.ear ? earResponse : 1;
    const tilt = response * (Math.PI / 60) * clamp(p.x / (p.rx * .42), -1, 1);
    return {
      centerX: w * .535,
      centerY: h * .43,
      radiusX: w * .45,
      radiusY: h * .425,
      pivotY: h * .78,
      translateX: p.x * .30 * response,
      translateY: p.y * .30 * response,
      cos: Math.cos(tilt),
      sin: Math.sin(tilt),
    };
  }

  function pulledSourcePoint(x, y, p, w, h, head) {
    const local = localSourcePoint(x, y, p, w, h);
    const radiusSquared = ((x - head.centerX) / head.radiusX) ** 2 +
      ((y - head.centerY) / head.radiusY) ** 2;
    const influence = 1 - smooth(.35, 1, radiusSquared);
    const pivotX = head.centerX;
    const offsetX = x - pivotX - head.translateX;
    const offsetY = y - head.pivotY - head.translateY;
    // Inverse rotation samples each output pixel from a valid source pixel.
    const headX = pivotX + offsetX * head.cos + offsetY * head.sin;
    const headY = head.pivotY - offsetX * head.sin + offsetY * head.cos;
    // The ears sit close to the sides, so let them move nearer to the edge.
    const edge = (p.ear ? smooth(0, w * .06, Math.min(x, w - 1 - x))
      : smooth(w * .025, w * .10, Math.min(x, w - 1 - x))) *
      smooth(h * .025, h * .10, Math.min(y, h - 1 - y));
    const shiftX = (local.x - x + (headX - x) * influence) * edge;
    const shiftY = (local.y - y + (headY - y) * influence) * edge;
    if (shiftX === 0 && shiftY === 0) return { x, y };
    return {
      x: clamp(x + shiftX, 0, w - 1.001),
      y: clamp(y + shiftY, 0, h - 1.001),
    };
  }

  function sourcePoint(x, y, p, w, h) {
    if (!p.followHead) return localSourcePoint(x, y, p, w, h);
    if (p.x === 0 && p.y === 0) return { x, y };
    return pulledSourcePoint(x, y, p, w, h, headPull(p, w, h));
  }
  function spring(p,dt){
    let remaining=Math.min(Math.max(dt,0),.06);
    while(remaining>0){const t=Math.min(remaining,1/120);p.vx+=(-324*p.x-23.4*p.vx)*t;p.vy+=(-324*p.y-23.4*p.vy)*t;p.x+=p.vx*t;p.y+=p.vy*t;remaining-=t;}
    if(Math.hypot(p.x,p.y)<.05&&Math.hypot(p.vx,p.vy)<.3){p.x=p.y=p.vx=p.vy=0;}
    return p;
  }
  // The displacement field is smooth, so evaluate it on a coarse grid and
  // interpolate. Each pixel is then sampled in 24.8 fixed point, two colour
  // channels per multiply. Pixels must be opaque; `output` must be w × h.
  const CELL = 8;
  let gridX = new Float64Array(0), gridY = new Float64Array(0);
  const words = data => new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
  function warp(pixels,w,h,p,output){
    const src=pixels.data||pixels,out=output?.data||output||new Uint8ClampedArray(src.length);out.set(src);
    if(p.x===0&&p.y===0)return out;
    const head = p.followHead ? headPull(p, w, h) : null;
    const left = p.ax + p.x - p.rx, right = p.ax + p.x + p.rx;
    const top = p.chin ? h * .68 : p.ay + p.y - p.ry;
    const bottom = p.chin ? h * .995 : p.ay + p.y + p.ry;
    const l = Math.max(0, Math.floor(head ? Math.min(left, head.centerX - head.radiusX) : left));
    const r = Math.min(w, Math.ceil(head ? Math.max(right, head.centerX + head.radiusX) : right));
    const t = Math.max(0, Math.floor(head ? Math.min(top, head.centerY - head.radiusY) : top));
    const b = Math.min(h, Math.ceil(head ? Math.max(bottom, head.centerY + head.radiusY) : bottom));
    if (r <= l || b <= t) return out;

    const columns = Math.ceil((r - l) / CELL) + 1, rows = Math.ceil((b - t) / CELL) + 1;
    if (gridX.length < columns * rows) {
      gridX = new Float64Array(columns * rows);
      gridY = new Float64Array(columns * rows);
    }
    for (let row = 0, k = 0; row < rows; row++) for (let column = 0; column < columns; column++, k++) {
      const x = l + column * CELL, y = t + row * CELL;
      const q = head ? pulledSourcePoint(x, y, p, w, h, head) : localSourcePoint(x, y, p, w, h);
      gridX[k] = q.x * 256;
      gridY[k] = q.y * 256;
    }

    const from = words(src), to = words(out);
    const maxX = (w - 1) * 256 - 1, maxY = (h - 1) * 256 - 1;
    for (let y = t; y < b; y++) {
      const row = Math.floor((y - t) / CELL), v = (y - t) / CELL - row;
      for (let column = 0, k = row * columns, x = l; x < r; column++, k++) {
        const x0 = gridX[k] + (gridX[k + columns] - gridX[k]) * v;
        const y0 = gridY[k] + (gridY[k + columns] - gridY[k]) * v;
        const stepX = (gridX[k + 1] + (gridX[k + 1 + columns] - gridX[k + 1]) * v - x0) / CELL;
        const stepY = (gridY[k + 1] + (gridY[k + 1 + columns] - gridY[k + 1]) * v - y0) / CELL;
        const end = Math.min(r, x + CELL);
        for (let n = 0; x < end; x++, n++) {
          const sx = Math.min(x0 + stepX * n + .5, maxX) | 0, sy = Math.min(y0 + stepY * n + .5, maxY) | 0;
          const fx = sx & 255, fy = sy & 255, o = (sy >> 8) * w + (sx >> 8);
          const c00 = from[o], c10 = from[o + 1], c01 = from[o + w], c11 = from[o + w + 1];
          // a + (b - a) * f for red/blue, then green/alpha. Arithmetic is modulo 2^32.
          let a = c00 & 0xff00ff, d = c01 & 0xff00ff;
          a = ((a << 8) + Math.imul((c10 & 0xff00ff) - a, fx) + 0x800080 >>> 8) & 0xff00ff;
          d = ((d << 8) + Math.imul((c11 & 0xff00ff) - d, fx) + 0x800080 >>> 8) & 0xff00ff;
          const rb = ((a << 8) + Math.imul(d - a, fy) + 0x800080 >>> 8) & 0xff00ff;
          a = c00 >>> 8 & 0xff00ff; d = c01 >>> 8 & 0xff00ff;
          a = ((a << 8) + Math.imul((c10 >>> 8 & 0xff00ff) - a, fx) + 0x800080 >>> 8) & 0xff00ff;
          d = ((d << 8) + Math.imul((c11 >>> 8 & 0xff00ff) - d, fx) + 0x800080 >>> 8) & 0xff00ff;
          const ga = ((a << 8) + Math.imul(d - a, fy) + 0x800080 >>> 8) & 0xff00ff;
          to[y * w + x] = rb | ga << 8;
        }
      }
    }
    return out;
  }
  return {clamp,limit,sourcePoint,spring,warp};
});
