(() => {
  const pond = document.querySelector('[data-pond]');
  if (!pond) return;

  const canvas = pond.querySelector('canvas');
  const toggle = pond.querySelector('.pond__toggle');
  const output = canvas.getContext('2d');
  const scene = document.createElement('canvas');
  const paint = scene.getContext('2d', { willReadFrequently: true });
  const bed = document.createElement('canvas');
  const ground = bed.getContext('2d', { alpha: false });
  if (!output || !paint || !ground) return;

  const tau = Math.PI * 2;
  const cellWidth = 5;
  const cellHeight = 6;
  const glyphs = ' .,:;+=*o#%@';
  const atlas = document.createElement('canvas');
  atlas.width = cellWidth;
  atlas.height = cellHeight;
  const type = atlas.getContext('2d', { willReadFrequently: true });
  type.font = '7px monospace';
  type.textAlign = 'center';
  type.textBaseline = 'middle';
  const glyphMasks = [...glyphs].map(glyph => {
    type.clearRect(0, 0, cellWidth, cellHeight);
    type.fillText(glyph, cellWidth / 2, cellHeight / 2 + 0.2);
    const pixels = type.getImageData(0, 0, cellWidth, cellHeight).data;
    let mask = 0;
    for (let i = 0; i < cellWidth * cellHeight; i++) {
      if (pixels[i * 4 + 3] > 84) mask |= 1 << i;
    }
    return mask;
  });

  let seed = 97531;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const points = count => Array.from({ length: count }, () => [random(), random(), random(), random()]);
  // The stones remain anchored under the refracting surface.
  const stones = points(64);
  // x, y, radius, notch direction, flower. Small pads tuck under larger ones.
  const leaves = [
    [0.01, 0.565, 19, 0.15], [0.066, 0.606, 13, 1.7], [0.124, 0.79, 14, 3.8],
    [0.004, 0.79, 29, 1.3], [0.043, 0.669, 26, 5.6], [0.086, 0.734, 31, 2.45, true],
    [0.988, 0.502, 23, 4.1], [0.899, 0.307, 14, 1.8], [0.947, 0.244, 21, 3.6],
    [0.993, 0.322, 33, 2.6], [0.933, 0.394, 28, 0.82, true], [0.87, 0.45, 12, 5.7],
    [0.982, 0.71, 16, 0.45], [1, 0.79, 26, 4.4], [0.932, 0.76, 11, 1.5],
    [0.168, 0.666, 10, 1.3], [0.305, 0.235, 16, 4.26], [0.336, 0.264, 9, 2.4],
  ];
  const koi = [
    { name:'orange', u:0.218, v:0.45, heading:-0.23, phase:3.43, pace:0.145, length:119, skin:'#fae6c9', shadow:'#b09873', patches:'#e15c2f' },
    { name:'silver', u:0.767, v:0.62, heading:-2.92, phase:1.14, pace:0.16, length:98, skin:'#deebe4', shadow:'#7f9a90', patches:'#465962' },
    { name:'gold', u:0.557, v:0.37, heading:0.17, phase:5.08, pace:0.176, length:83, skin:'#f4b64e', shadow:'#ac5834', patches:'#ffdb88' },
    { name:'red-crowned', u:0.416, v:0.782, heading:-0.6, phase:2.36, pace:0.19, length:68, skin:'#fff3db', shadow:'#a59b81', patches:'#ec4625' },
    { name:'copper', u:0.65, v:0.805, heading:-2.6, phase:0.32, pace:0.212, length:54, skin:'#ef8743', shadow:'#9d4325', patches:'#fff0bb' },
  ];
  for (const fish of koi) {
    fish.start = fish.dart = -Infinity;
    fish.turn = fish.bend = 0;
    fish.track = new Float64Array(52).fill(fish.heading);
    fish.travel = 0;
    fish.kick = 1;
    fish.reach = 1;
    fish.tempo = Math.sqrt(fish.length/100);
    fish.beat = fish.finBeat = fish.phase;
    fish.speed = fish.pace * 0.88;
    fish.fins = [-1,1].map(side => ({side, open:0.7, tip:0.7}));
    fish.tailLag = 0;
    fish.brake = 0;
    fish.course = fish.heading;
    fish.changeAt = 1.2 + fish.phase;
    fish.cruiseUntil = fish.phase * 0.75;
    fish.drive = 0.55;
  }
  const clamp = n => Math.max(0, Math.min(1, n));
  function smooth(n) {
    n = clamp(n);
    return n * n * (3 - 2 * n);
  }
  function arc(n) {
    return 4 * clamp(n) * (1 - clamp(n));
  }

  let width, height, columns, rows, framePixels, frameColors;
  let scale, cssScale, pointer;
  let controlX, controlY;
  let vignette;
  let time = 0;
  const frameInterval = 1000 / 30;
  let timer = 0;
  let lastFrame = 0;
  let lastRipple = -1;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = reducedMotion.matches;
  const ripples = [];

  function ellipse(ctx, x, y, rx, ry, tilt = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, tau);
    ctx.fill();
  }

  function drawPondBed() {
    ground.setTransform(columns / width, 0, 0, rows / height, 0, 0);
    const water = ground.createLinearGradient(0, 0, width, height);
    water.addColorStop(0, '#17443c');
    water.addColorStop(0.4, '#103530');
    water.addColorStop(1, '#0c292a');
    ground.fillStyle = water;
    ground.fillRect(0, 0, width, height);

    for (const [u, v, size, tint] of stones) {
      const y = (v < 0.5 ? v * 0.51 : 0.61 + v * 0.39) * height;
      const x = width * u;
      const r = 9 + size * 33;
      const stone = ground.createRadialGradient(x - r * 0.2, y - r * 0.2, 0, x, y, r);
      stone.addColorStop(0, tint > 0.5 ? '#72968848' : '#abaf7348');
      stone.addColorStop(0.63, '#5d7b5e1c');
      stone.addColorStop(1, '#2a676000');
      ground.fillStyle = stone;
      ellipse(ground, x, y, r, r * (0.66 + v * 0.3), u * 5);
    }

    bedPixels = ground.getImageData(0, 0, columns, rows).data;
    // Cache the hanging canopy. Its reflection is sampled through the
    // surface slopes, so the leaves can't paint over a pad or jumping fish.
    paint.clearRect(0,0,width,height);
    drawWillow();
    canopyPixels = paint.getImageData(0,0,columns,rows).data;
    surface = paint.createImageData(columns, rows);
    // The water is the opaque base layer. Each update replaces only its RGB.
    surface.data.fill(255);
    const n = columns * rows;
    light = new Float32Array(n);
    radiance = new Float32Array(n);
    cacheSunWaves();
    slopeX = new Float32Array(n);
    slopeY = new Float32Array(n);
    foam = new Float32Array(n);
    elevation = new Float32Array(n);
    velocity = new Float32Array(n);
    pressure = new Float32Array(n);
    absorb = new Float32Array(n);
    for (let j=0;j<rows;j++) for (let i=0;i<columns;i++) {
      const edge = Math.min(j,i,rows-1-j,columns-1-i);
      absorb[j*columns+i] = 1.65 + 13*smooth(1-edge/9);
    }
    for (const fish of koi) fish.lastTail = null;
    hot = new Float32Array(n);
    blur = new Float32Array(n);
  }

  let bedPixels, canopyPixels, surface, light, slopeX, slopeY, foam, hot, blur;
  const grain = Float32Array.from({length: 65536}, random);
  const willow = points(48);
  const mix = (a,b,k) => a + k * (b - a);
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y);
    const a = i & 255, b = (i + 1) & 255;
    const c = (j & 255) << 8, d = ((j + 1) & 255) << 8;
    const u = x - i, v = y - j;
    return mix(mix(grain[c+a], grain[c+b], u*u*(3-2*u)),
      mix(grain[d+a], grain[d+b], u*u*(3-2*u)), v*v*(3-2*v));
  }

  // A damped height field retains the wake in world space after a fish
  // passes. A dipole pushes water ahead and pulls it down on the other side.
  let elevation, velocity, pressure, absorb;
  function displace(x,y,nx,ny,radius,strength) {
    const dx = width/columns, dy = height/rows;
    const r = Math.max(radius,2.3*Math.max(dx,dy));
    const x0 = Math.max(1,Math.floor((x-r)/dx));
    const x1 = Math.min(columns-1,Math.ceil((x+r)/dx));
    const y0 = Math.max(1,Math.floor((y-r)/dy));
    const y1 = Math.min(rows-1,Math.ceil((y+r)/dy));
    for (let j=y0;j<y1;j++) for (let i=x0;i<x1;i++) {
      const u = ((i+0.5)*dx-x)/r, v = ((j+0.5)*dy-y)/r;
      const w = 1-u*u-v*v;
      if (w>0) pressure[j*columns+i] += strength*(u*nx+v*ny)*w*w;
    }
  }

  function pushWater(dt) {
    if (dt<=0) return;
    pressure.fill(0);
    for (const fish of koi) {
      const {x,y,angle,size,jump,drive,shallow} = fish.pose;
      const tip = fish.tail, last = fish.lastTail;
      fish.lastTail = jump ? null : tip;
      if (jump || shallow<=0) continue;
      const nx = Math.cos(angle), ny = Math.sin(angle);
      const pace = Math.min(1.5,fish.speed/fish.pace);
      const force = shallow*(0.68+0.32*fish.length/100);
      // Water piles up in front of the snout, then rolls off the shoulders.
      displace(x+size*0.315*nx,y+size*0.315*ny,nx,ny,
        size*0.21,force*pace*102);
      if (!last) continue;
      // Project the actual tip velocity across the fish. The sign reverses
      // on each half-stroke, leaving alternating eddies on either side.
      const lateral = limit(((tip.y-last.y)*nx-(tip.x-last.x)*ny)/(size*dt),1.6);
      displace(tip.x,tip.y,-ny,nx,size*0.155,force*lateral*(155+102*drive));
    }
    const dx = width/columns, dy = height/rows;
    const speed = 29*scale;
    const cx = (speed/dx)**2, cy = (speed/dy)**2;
    // Subdivide long frames to respect the wave equation's stability limit.
    const steps = Math.ceil(dt*Math.sqrt(cx+cy)/0.8);
    const h = dt/steps;
    for (let step=0;step<steps;step++) {
      for (let j=1;j<rows-1;j++) for (let i=1;i<columns-1;i++) {
        const k = j*columns+i, z = elevation[k];
        const laplace = cx*(elevation[k-1]+elevation[k+1]-2*z) +
          cy*(elevation[k-columns]+elevation[k+columns]-2*z);
        velocity[k] = (velocity[k]+h*(laplace+pressure[k]))/(1+h*absorb[k]);
      }
      for (let k=0;k<elevation.length;k++) elevation[k] += h*velocity[k];
    }
  }

  // The steady crest around the nose travels with the fish. Behind the
  // shoulders it widens and fades into the freely propagating wake.
  function bowWave(fish,dx,dy) {
    const {x,y,size,angle,shallow,jump} = fish.pose;
    if (jump || shallow<0.06) return;
    const nx = Math.cos(angle), ny = Math.sin(angle);
    const strength = shallow*Math.min(1.3,fish.speed/fish.pace);
    const reach = size*0.65;
    const x0 = Math.max(0,Math.floor((x-reach)/dx));
    const x1 = Math.min(columns,Math.ceil((x+reach)/dx));
    const y0 = Math.max(0,Math.floor((y-reach)/dy));
    const y1 = Math.min(rows,Math.ceil((y+reach)/dy));
    const spread = Math.max(0.047,1.52*Math.max(dx,dy)/size);
    for (let j=y0;j<y1;j++) for (let i=x0;i<x1;i++) {
      const rx = ((i+0.5)*dx-x)/size, ry = ((j+0.5)*dy-y)/size;
      const back = 0.394-(rx*nx+ry*ny);
      if (back < -0.14 || back > 0.85) continue;
      const side = ry*nx-rx*ny;
      const bend = side + 0.18*fish.bend*back*back;
      const arc = Math.sqrt(bend*bend+0.011);
      const d = (arc-0.105-0.41*back)/spread;
      if (Math.abs(d)>2.8) continue;
      const edge = strength*(1-smooth((back-0.07)/0.78));
      const wave = edge*d*Math.exp(-1.27*d*d);
      const sx = 0.41*nx-ny*bend/arc, sy = 0.41*ny+nx*bend/arc;
      const k = j*columns+i;
      slopeX[k] += 0.89*wave*sx;
      slopeY[k] += 0.89*wave*sy;
      foam[k] += wave*(0.92-0.54*sx-0.67*sy) + edge*0.18*Math.exp(-4*d*d);
    }
  }

  // Each disturbance bends the reflection twice, on the rising and falling
  // sides of the crest. Only visit cells in the path of the wave train.
  function refractWaves() {
    slopeX.fill(0);
    slopeY.fill(0);
    foam.fill(0);
    const dx = width / columns, dy = height / rows;
    // Surface normals displace everything seen through or reflected in
    // the water, including the type, canopy, sunlight and underwater fish.
    for (let j=1;j<rows-1;j++) for (let i=1;i<columns-1;i++) {
      const k = j*columns+i;
      const sx = (elevation[k-1]-elevation[k+1])/dx;
      const sy = (elevation[k-columns]-elevation[k+columns])/dy;
      const gain = 2.3/Math.sqrt(1+3.1*(sx*sx+sy*sy));
      slopeX[k] = sx*gain;
      slopeY[k] = sy*gain;
      foam[k] = gain*(0.51*Math.sqrt(sx*sx+sy*sy)-0.62*sx-0.78*sy);
    }
    for (const fish of koi) bowWave(fish,dx,dy);
    for (const wave of ripples) {
      const p = clamp((time - wave.start) / wave.life);
      const radius = 3 + wave.radius * (1.52*p - 0.52*p*p);
      const amplitude = wave.power * (1 - p) ** 1.55;
      const gap = (10 + 5*p) * scale;
      const extent = radius + gap * 0.5;
      const cx = wave.u * width, cy = wave.v * height;
      const x0 = Math.max(0, Math.floor((cx-extent)/dx));
      const x1 = Math.min(columns, Math.ceil((cx+extent)/dx));
      const y0 = Math.max(0, Math.floor((cy-extent)/dy));
      const y1 = Math.min(rows, Math.ceil((cy+extent)/dy));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const rx = (x+0.5)*dx - cx, ry = ((y+0.5)*dy - cy)*1.12;
        const r = Math.sqrt(rx*rx + ry*ry) + 0.001;
        const phase = (radius - r) / gap;
        if (phase < -0.5 || phase > 2.55) continue;
        const f = Math.cos(phase*tau) * amplitude * (1 - smooth((phase+0.45)/3));
        const k = y*columns+x;
        slopeX[k] += f*rx/r;
        slopeY[k] += f*ry/r;
        foam[k] += f * (0.52 - 0.48*(0.62*rx+0.78*ry)/r);
      }
    }
  }

  // Crossed surface waves. Cache the horizontal phase so each row only
  // needs two trigonometric evaluations per wave as the wind advances.
  const sunWaves = [
    {kx: 0.037, ky: 0.084, speed: 1.43, amplitude: 2.65},
    {kx:-0.092, ky: 0.141, speed: 2.08, amplitude: 1.02},
    {kx: 0.115, ky:-0.052, speed: 1.74, amplitude: 1.06},
    {kx: 0.062, ky: 0.302, speed: 3.42, amplitude: 0.48}
  ];
  let radiance;
  function cacheSunWaves() {
    for (const w of sunWaves) {
      w.cos = new Float32Array(columns);
      w.sin = new Float32Array(columns);
      for (let i=0;i<columns;i++) {
        const a = (i+0.5)*width/columns*w.kx;
        w.cos[i] = Math.cos(a)*w.amplitude;
        w.sin[i] = Math.sin(a)*w.amplitude;
      }
    }
  }

  function drawWater(t) {
    refractWaves();
    const fishLayer = paint.getImageData(0,0,columns,rows).data;
    const pixels = surface.data;
    // A warm opening in the canopy persists while passing shade and
    // reflected sky cool the rest of the pond.
    const sun = 0.5 + 0.5*Math.cos(0.245*t-1.09);
    const warmth = 0.48+0.52*smooth(sun);
    const day = 0.69+0.31*smooth(sun*1.45);
    const path = 0.113+0.043*Math.sin(t*0.29)+0.024*Math.sin(t*0.58);
    const drift = 18*Math.sin(t*0.31);
    const sunPatch = 0.74+0.107*Math.cos(t*0.31);
    const breeze = 0.54*Math.sin(t*0.68);
    for (let j = 0; j < rows; j++) {
      const v = (j+0.5) / rows, y = v*height;
      const ray = path+Math.min(0.46,0.83*height/width)*v;
      const beamHeight = Math.exp(-5.5*(v-0.31)**2);
      const edgeHeight = Math.exp(-8*(v-0.41)**2);
      for (const w of sunWaves) {
        const phase = y*w.ky-t*w.speed;
        w.a = Math.cos(phase);
        w.b = Math.sin(phase);
      }
      const breezeX = 4.8*Math.sin(0.093*y+1.41*t) + 2.3*Math.sin(0.28*y-2.22*t);
      const wind = Math.sin(y*0.18 - 1.55*t) + 0.5*Math.sin(y*0.55 + t*2.3);
      for (let i = 0; i < columns; i++) {
        const u = (i+0.5) / columns, x = u*width;
        const k = j*columns+i, m = k*4;
        // Cross currents at different wavelengths distort both sky and pond bed.
        const swell = noise(x*0.016 + 0.24*t, y*0.034 - 0.24*t) - 0.5;
        const wave = noise(x*0.043 - 0.32*t, y*0.084 + 0.45*t + swell) - 0.5;
        const chop = noise(x*0.133 + 0.42*t, y*0.21 - 0.75*t + 1.4*wave) - 0.5;
        const ax = 30*swell + 15*wave + 3*wind + 13*slopeX[k];
        const ay = 15*wave - 10*swell + 5*chop + 10*slopeY[k];
        const X = x + ax, Y = y + ay;
        const bedX = Math.min(columns-1,Math.max(0,Math.floor(i+0.17*ax)));
        const bedY = Math.min(rows-1,Math.max(0,Math.floor(j+0.19*ay)));
        const b = (bedY*columns+bedX)*4;
        const moss = noise(X*0.021, Y*0.037);
        const pool = noise(X*0.009, Y*0.018 + 0.04*t);
        // Broad patches of reflected sky are stretched by the breeze.
        // The short waves underneath break up their edges and scatter glints.
        const reflected = noise((X+breezeX+0.55*ax)*0.011+0.1*t,
          (Y+0.98*ay)*0.027-0.135*t);
        const sky = smooth((reflected+0.27*swell+0.17*wave-0.42)*2.8);
        const streak = smooth((0.73*reflected+0.27*pool+0.17*wave-0.51)*4.2);
        const tint = 0.57 + moss*0.43 + wave*0.21 + 0.054*wind + 0.12*chop;
        // Canopy shadows move slowly across the bed. Faster bands of
        // concentrated light sweep over that same patch and any koi in it.
        const beam = Math.exp(-((u-ray)**2)*24)*beamHeight;
        const edge = Math.exp(-((u-sunPatch)**2)*29)*edgeHeight;
        const canopy = noise((x-0.65*y+drift+ax*0.25)*0.022+0.062*t,
          (y+0.42*x+ay*0.21)*0.019-0.056*t);
        const fine = noise(X*0.054+t*0.1,Y*0.069);
        const gaps = smooth((canopy*0.71+fine*0.29-0.35)*3.45);
        const direct = day*(0.115+1.05*beam+0.52*edge);
        const sunshine = direct*(0.115+0.91*gaps);
        light[k] = sunshine;

        // A facet only flashes when its normal bisects the sun and view
        // directions. Fish wakes and rings tip the very same facets.
        let nx = 0.32*slopeX[k] + 0.15*swell + 0.095*chop;
        let ny = 0.32*slopeY[k] + 0.19*wave + 0.17*chop;
        for (let n=0;n<sunWaves.length;n++) {
          const w = sunWaves[n];
          const tilt = w.a*w.cos[i]-w.b*w.sin[i];
          nx += w.kx*tilt;
          ny += w.ky*tilt;
        }
        const hx = nx+0.092+0.57*(u-ray);
        const hy = ny+0.16+0.45*(v-0.32);
        const error = 1.32*hx*hx + hy*hy;
        const specular = 1/(1+error*305);
        const haze = 1/(1+error*23);
        const glitter = (0.08+0.92*gaps)*day*(1.28*beam+0.48*edge+0.05);
        // Fine capillary facets catch pinpoints of light across a crest.
        const crest = Math.max(0,1-8.5*Math.abs(hy+0.42*chop)-2.7*Math.abs(hx));
        radiance[k] = glitter*(730*specular*specular+38*haze*haze+340*crest**4);

        // The refracted light below the surface is broader and less bright.
        const line = moss*0.4+fine*0.33+0.27*pool+0.085*nx-0.11*ny;
        const caustic = Math.max(0,1-12*Math.abs(0.5-line))**2;
        const ring = limit(foam[k],1.3)*(foam[k]<0 ? 28 : 55+38*sunshine+23*sky);
        const cool = 14*sky + 15*streak + 7*caustic + 6*wave;
        const gold = sunshine*(0.21+0.195*moss+0.29*caustic+0.25*fine);
        pixels[m]   = bedPixels[b]*tint + 0.34*cool + gold*(52+79*warmth) + ring*0.76;
        pixels[m+1] = bedPixels[b+1]*tint + cool + gold*(120+12*warmth) + ring;
        pixels[m+2] = bedPixels[b+2]*tint + 1.11*cool + gold*(121-57*warmth) + ring*0.96 + 8*(1-warmth);
        // Fish sit between the bed and the sky. Refract the silhouette
        // slightly and let surface glints and ripple crests cross the scales.
        const fx = Math.min(columns-1,Math.max(0,i+0.038*ax));
        const fy = Math.min(rows-1,Math.max(0,j+0.049*ay));
        const source = (Math.floor(fy)*columns+Math.floor(fx))*4;
        const right = source + (fx<columns-1 ? 4 : 0);
        const down = fy<rows-1 ? 4*columns : 0;
        let fishCover = 0;
        if (fishLayer[source+3] || fishLayer[right+3] || fishLayer[source+down+3] || fishLayer[right+down+3]) {
          const tx = fx%1, ty = fy%1;
          const a = (1-tx)*(1-ty)*fishLayer[source+3]/255;
          const b = tx*(1-ty)*fishLayer[right+3]/255;
          const c = (1-tx)*ty*fishLayer[source+down+3]/255;
          const d = tx*ty*fishLayer[right+down+3]/255;
          const cover = a+b+c+d;
          fishCover = cover;
          // Concentrate small, moving highlights on the illuminated scales.
          // Premultiplied coverage keeps the darker shadow below the body.
          const scaleGlint = sunshine*(0.24+0.76*caustic)*(0.7+0.6*fine);
          const exposure = 0.755+0.40*sunshine+0.3*scaleGlint+0.074*caustic+wave*0.12;
          const sheen = ring*0.49+sky*8;
          const transmission = 0.93-0.095*streak;
          for (let channel=0;channel<3;channel++) {
            const pigment = a*fishLayer[source+channel]+b*fishLayer[right+channel]+
              c*fishLayer[source+down+channel]+d*fishLayer[right+down+channel];
            const tint = channel===0 ? 1+0.12*warmth*sunshine : channel===1 ? 1 : 1-0.14*warmth*sunshine;
            const sparkle = scaleGlint*Math.max(0,pigment-95*cover)*(channel===2 ? 0.36 : 0.79);
            const lit = pixels[m+channel]*(1-transmission*cover)+
              transmission*pigment*exposure*tint+sparkle+sheen*cover;
            // Roll off bright scales before bloom so the koi retain colour.
            pixels[m+channel] = lit<176 ? lit : 176+73*(lit-176)/(73+lit-176);
          }
        }
        if (u<0.27 || u>0.85) {
          const rx = Math.round(i+(0.37*ax+0.78*breezeX+breeze*y*0.044)*columns/width);
          const ry = Math.round(j+0.62*ay*rows/height);
          if (rx>=0 && rx<columns && ry>=0 && ry<rows) {
            const src = 4*(ry*columns+rx);
            const weight = canopyPixels[src+3]/255*(0.72 + 0.15*wave);
            const lit = 0.78+sunshine*0.76;
            pixels[m]   = mix(pixels[m],   canopyPixels[src]*lit+ring,weight);
            pixels[m+1] = mix(pixels[m+1], canopyPixels[src+1]*lit+ring,weight);
            pixels[m+2] = mix(pixels[m+2], canopyPixels[src+2]*lit+ring,weight);
          }
        }
        // Reflected sun sits in front of submerged silhouettes. Screen
        // blending preserves the scale colours through all but a glint's core.
        const shine = radiance[k]*(1-0.31*fishCover);
        const reflectionWeight = shine/(shine+140);
        pixels[m]   += (255-pixels[m])*reflectionWeight;
        pixels[m+1] += (255-pixels[m+1])*reflectionWeight*0.95;
        pixels[m+2] += (255-pixels[m+2])*reflectionWeight*(0.93-0.195*warmth);
      }
    }
    paint.putImageData(surface,0,0);
  }

  function drawWillow() {
    paint.save();
    paint.lineWidth = 1;
    for (const [u, v, length, phase] of willow) {
      const right = u > 0.79;
      const root = right ? width*(1 - (u-0.79)*0.48) : width*u*0.27;
      const reach = (38 + length*152) * (right ? 0.46 : 1-2*u/3);
      const bend = Math.sin(phase*2.4) * 7 + (right ? -10 : 9);
      paint.strokeStyle = right ? '#67903774' : '#b3b04b89';
      paint.beginPath();
      paint.moveTo(root, -4);
      paint.quadraticCurveTo(root + bend, reach*0.46, root+bend*0.67, reach);
      paint.stroke();
      for (let i=0; i<reach/7; i++) {
        const y = i*7 + phase*5;
        const f = y/reach;
        const x = root + bend*f*(2-1.33*f) + 2*Math.sin(y*0.17);
        const side = i%2 ? -1 : 1;
        const a = 0.5 + 0.5*Math.sin(y*0.45 + u*23);
        paint.fillStyle = right ? '#69933e' : a>0.8 ? '#e3d573' : a>0.42 ? '#9fb648' : '#678b39';
        paint.globalAlpha = 0.49+0.38*v;
        ellipse(paint,x+side*2,y,1.6+v,4.6+2*phase,side*0.54);
      }
    }
    paint.restore();
  }

  // The pad floats at the surface. Its notch and veins turn with the pad,
  // while the cast shadow and wet rim always face the same light source.
  function drawLily([u,v,r,direction,bloom], t) {
    const size = r*Math.min(1,0.5+width/1500);
    const k = Math.min(rows-1,Math.floor(v*rows))*columns+Math.min(columns-1,Math.floor(u*columns));
    const tilt = 0.13*limit(slopeX[k]+slopeY[k],1);
    const current = t*0.57 + u*3 + v*4;
    const x = width*u + 2.5*Math.sin(current) + limit(slopeX[k],1.2);
    const y = height*v + 1.8*Math.cos(current) + limit(slopeY[k],1.2);
    const angle = direction + 0.062*Math.sin(current+direction) + tilt*0.23;
    const flatten = 0.89 + 0.055*Math.sin(direction*3) + tilt*0.29;
    paint.save();
    paint.translate(x,y);
    paint.scale(size,size*flatten);
    const shape = () => {
      paint.beginPath();
      paint.moveTo(0,0);
      for (let i=0;i<=32;i++) {
        const a = angle + 0.18 + (tau-0.36)*i/32;
        const rim = 0.97 + 0.042*Math.sin(3*a+direction)+0.027*Math.cos(7*a-direction);
        paint.lineTo(rim*Math.cos(a),rim*Math.sin(a));
      }
      paint.closePath();
    };
    paint.save();
    paint.translate(0.095,0.135);
    shape();
    paint.fillStyle = '#092e3066';
    paint.fill();
    paint.lineWidth = 0.15;
    paint.strokeStyle = '#0b303437';
    paint.stroke();
    paint.restore();
    shape();
    const rim = paint.createLinearGradient(-0.6,-0.8,0.6,0.8);
    rim.addColorStop(0,'#e8fbd6d9');
    rim.addColorStop(0.49,'#bfe5c855');
    rim.addColorStop(0.8,'#3e777670');
    rim.addColorStop(1,'#92cdc1aa');
    paint.strokeStyle = rim;
    paint.lineWidth = 0.125;
    paint.stroke();
    const skin = paint.createRadialGradient(-0.52,-0.56,0.08,-0.26,-0.39,1.54);
    skin.addColorStop(0, r>22 ? '#a1b85d' : '#799950');
    skin.addColorStop(0.4,'#608445');
    skin.addColorStop(0.76,'#346644');
    skin.addColorStop(1,'#1d4741');
    paint.fillStyle = skin;
    paint.fill();
    paint.lineWidth = 0.036;
    paint.strokeStyle = '#e1e89f70';
    for (let i=0;i<10;i++) {
      const a = angle+0.42+i*0.594;
      paint.beginPath();
      paint.moveTo(0,0);
      paint.quadraticCurveTo(0.52*Math.cos(a-0.12),0.52*Math.sin(a-0.12),
        0.89*Math.cos(a),0.89*Math.sin(a));
      paint.stroke();
    }
    if (bloom) {
      // Keep the insect on the near petal as the lily moves.
      perches[u<0.5 ? 0 : 1] = [x+(u<0.5 ? 1 : -1)*size*0.54,y-size*0.19];
      paint.translate(-0.26,-0.21);
      paint.fillStyle = '#0b3935a6';
      ellipse(paint,0.14,0.18,0.71,0.65);
      for (let layer=0;layer<3;layer++) {
        const length = 0.4-0.088*layer;
        for (let i=0;i<8;i++) {
          const a = i*tau/8 + layer*0.43+angle;
          const lit = Math.cos(a)*0.62+Math.sin(a)*0.78<0;
          paint.fillStyle = layer===0 ? (lit?'#e89098':'#a84f72') :
            layer===1 ? (lit?'#ffc8bd':'#ee9094') : (lit?'#ffebca':'#ffc2aa');
          ellipse(paint,length*Math.cos(a),length*Math.sin(a),length*1.03,length*0.44,a);
        }
      }
      paint.fillStyle = '#f6bd52';
      ellipse(paint,0,0,0.16,0.15);
    } else if (r>16) {
      paint.fillStyle = '#dafffcad';
      ellipse(paint,-0.4,0.05,0.073,0.057);
    }
    paint.restore();
  }

  const limit = (n, max) => Math.max(-max, Math.min(max, n));
  const angleDiff = (a, b) => Math.atan2(Math.sin(a-b), Math.cos(a-b));
  const ease = (from, to, rate, dt) => mix(from, to, 1-Math.exp(-rate*dt));

  // Steer the head first. The rear follows the previous curvature, including
  // when the fish is coasting with its tail almost still.
  function navigate(a, dt, speed, burst, airborne) {
    const size = a.length*scale;
    const x = a.u*width, y = a.v*height;
    const hx = Math.cos(a.heading), hy = Math.sin(a.heading);
    if (time >= a.changeAt) {
      a.changeAt = time + 5.2 + random()*5.8;
      a.course = a.heading + (random()-0.5)*1.55;
    }
    const drift = 0.19*Math.sin(0.36*time+a.phase) + 0.085*Math.sin(0.65*time+a.phase*3);
    const lead = size*(0.60 + 0.83*a.speed);
    const aheadX = x + lead*hx, aheadY = y + lead*hy;
    let dx = Math.cos(a.course+drift), dy = Math.sin(a.course+drift);
    const push = (distance, buffer) => 3.4*smooth(1-distance/buffer);
    const bank = size*0.94;
    dx += push(aheadX, bank)-push(width-aheadX, bank);
    dy += push(aheadY, bank)-push(height-aheadY, bank);
    // Round the lower-right bank around the playback control.
    const left = Math.max(0,controlX-aheadX);
    const above = Math.max(0,controlY-aheadY);
    const corner = push(Math.hypot(left,above), size*0.87);
    dx -= corner*(left>=above ? 1 : 0.46);
    dy -= corner*(above>=left ? 1 : 0.46);
    // A gentle preference for different depths of the open channel.
    dy += limit((0.56+0.18*Math.sin(a.phase+0.14*time)-a.v)*1.4,0.56);
    let clearance = 1;
    for (const other of koi) {
      if (a === other || !other.pose || other.pose.depth > 0.45 || other.pose.jump) continue;
      const rx = x-other.pose.x, ry = y-other.pose.y;
      const distance = Math.max(1,Math.hypot(rx,ry));
      const radius = (size + other.pose.size)*0.46;
      const closing = clamp(-(hx*rx+hy*ry)/distance);
      const near = smooth(1.65-distance/radius);
      // Look ahead before the noses meet. Pass on opposite sides of
      // a shared path and coast early when another fish is crossing.
      const relativeX = hx*a.speed*size - Math.cos(other.heading)*other.speed*other.pose.size;
      const relativeY = hy*a.speed*size - Math.sin(other.heading)*other.speed*other.pose.size;
      const meet = -(rx*relativeX+ry*relativeY)/(1+relativeX**2+relativeY**2);
      if (meet>0 && meet<4.8) {
        const gapX = rx+relativeX*meet, gapY = ry+relativeY*meet;
        const risk = smooth(meet/0.8)*smooth(1-meet/4.8)*smooth(1-Math.hypot(gapX,gapY)/radius);
        const side = Math.tanh(6*(hx*gapY-hy*gapX)/radius+0.48);
        dx -= hy*side*risk*2.8;
        dy += hx*side*risk*2.8;
        clearance = Math.min(clearance,1-0.52*risk);
      }
      const force = 2.3*near;
      // Briefly match a nearby fish travelling in the same direction.
      const align = 0.28*(1-near)*smooth(3-distance/radius)*Math.max(0,Math.cos(a.heading-other.heading));
      dx += Math.cos(other.heading)*align;
      dy += Math.sin(other.heading)*align;
      dx += force*rx/distance;
      dy += force*ry/distance;
      // A small preference to pass on the right breaks head-on symmetry.
      dx -= hy*near*closing*0.52;
      dy += hx*near*closing*0.52;
      clearance = Math.min(clearance,1-near*closing*0.75);
    }
    // Skirt the dense roots, while still letting a tail pass under a pad.
    for (const [u,v,r] of leaves) {
      if (r<20) continue;
      const rx = aheadX-u*width, ry = aheadY-v*height;
      const range = Math.max(1,Math.hypot(rx,ry));
      const force = 0.54*smooth(1-range/(size*0.46+r));
      dx += force*rx/range;
      dy += force*ry/range;
    }
    // Follow the bank if a nearby swimmer pushes back.
    const inside = size*0.68;
    if (x<inside) dx = Math.max(0.5,dx);
    if (width-x<inside) dx = Math.min(-0.5,dx);
    if (y<inside) dy = Math.max(0.5,dy);
    if (height-y<inside) dy = Math.min(-0.5,dy);
    const target = Math.atan2(dy,dx);
    let steer = angleDiff(target,a.heading);
    // Commit to a side on a U-turn instead of oscillating when nearly head-on.
    if (Math.abs(steer)>2.55 && Math.abs(a.turn)>0.18) steer = Math.sign(a.turn)*Math.abs(steer);
    // Limit curvature during a glide. Push off the inside pectoral fin
    // before tightening a turn instead of pivoting around a fixed point.
    const rate = Math.min(0.36*Math.sqrt(100/a.length),0.043+1.89*a.speed)+0.72*burst;
    const previousHeading = a.heading;
    const targetTurn = rate*Math.tanh(steer*0.86/rate);
    a.turn = airborne ? 0 : ease(a.turn,targetTurn,2.35+burst*2,dt);
    a.heading += a.turn*dt;
    a.bend = ease(a.bend,limit(a.turn/(0.18+a.speed),1),2.7,dt);
    if (Math.abs(a.turn)>rate*0.65) a.course = a.heading + a.turn*0.24;
    const drag = 1 - 0.17*clamp(Math.abs(a.turn)/rate);
    const targetSpeed = Math.max(0.36*Math.abs(a.turn),speed*drag*clearance);
    a.brake = ease(a.brake,clamp((a.speed-targetSpeed)/a.pace),3,dt);
    const response = burst>0.1 ? 9 : a.speed>2*a.pace ? 3.5 : targetSpeed>a.speed ? 1.8 : 0.84;
    a.speed = airborne ? speed : ease(a.speed,targetSpeed,response,dt);
    const distance = a.speed*size*dt;
    const vx = Math.cos(a.heading), vy = Math.sin(a.heading);
    const edge = size*0.46;
    const roomX = ((vx>0 ? width-x : x)-edge)/Math.max(0.001,Math.abs(vx));
    const roomY = ((vy>0 ? height-y : y)-edge)/Math.max(0.001,Math.abs(vy));
    // Guide the shoulders along the path. The nose leads by a short distance,
    // so it can look into a turn without sweeping the whole body sideways.
    const pivot = size*0.154;
    const moveX = (vx*distance-pivot*(vx-hx))*smooth(roomX/(size*0.42));
    const moveY = (vy*distance-pivot*(vy-hy))*smooth(roomY/(size*0.42));
    a.u += moveX/width;
    a.v += moveY/height;

    // Keep one heading sample per 2% of body length travelled. This holds
    // the tail in the old channel while the front enters a bend.
    const step = Math.hypot(moveX+pivot*(vx-hx),moveY+pivot*(vy-hy))/size;
    a.travel += step;
    while (a.travel >= 0.02) {
      a.travel -= 0.02;
      a.track.copyWithin(1,0,a.track.length-1);
      a.track[0] = mix(a.heading,previousHeading,a.travel/step);
    }
  }

  // A short surface breach. Times are in seconds for the medium koi.
  // The snout leaves first and re-enters while the tail is still above water.
  const launch = 0.19, flight = 0.34, delay = 0.206;
  const entry = launch+flight, landing = entry+delay;
  function swim(fish, dt) {
    const age = (time-fish.start)/fish.tempo;
    const since = time-fish.dart;
    const dart = smooth(since/0.22)*(1-smooth((since-0.28)/0.84));
    const kick = smooth((age-0.075)/0.115)*(1-smooth((age-entry)/0.38));
    const burst = Math.max(dart,kick);
    const phase = age-launch;
    const jump = phase>0 && age<landing ? arc(phase/(flight+delay)) : 0;
    const dive = 0.64*smooth((age-entry)/0.39)*(1-smooth((age-0.96)/0.94));
    // Each fish rises and sinks on a separate rhythm. Even when gliding
    // just under the surface, its shoulders part the water.
    const rise = smooth(0.56 + 0.41*Math.sin(time*0.39+fish.phase) +
      0.19*Math.sin(time*0.72+fish.phase*2.5));
    const shallow = (0.025 + 0.975*rise)*(1-dive)*(1-jump);
    const depth = 0.24*(1-rise)*(1-smooth(age/launch)+smooth((age-0.94)/0.95))+dive;
    // Alternate short groups of powered tail beats and longer inertial glides.
    if (time >= fish.cruiseUntil) {
      fish.coasting = !fish.coasting;
      fish.cruiseUntil = time + (fish.coasting ? 2.2+2.4*random() : 1.9+1.9*random());
    }
    const effort = fish.coasting ? 0.065 : 0.78+0.14*Math.sin(time*1.1+fish.phase);
    fish.drive = ease(fish.drive,effort,fish.coasting ? 1.65 : 2.35,dt);
    const drive = clamp(fish.drive+0.21*Math.abs(fish.bend));
    const cadence = (94/fish.length)**0.32;
    // The wake and sunlight run on their own clocks. A stroke puts energy
    // into the tail first, then momentum carries the koi through the glide.
    fish.beat += dt*cadence*(1.68+1.77*drive+4.8*burst)*(1-0.72*jump);
    fish.finBeat += dt*cadence*(1.84-0.5*drive+0.5*Math.abs(fish.bend));
    const thrust = 1+0.16*Math.cos(2*(fish.beat-3.9));
    const cruise = fish.pace*(0.55+0.69*drive*thrust);
    const speed = mix(cruise+0.46*dart,fish.reach*1.81/fish.tempo,kick);
    navigate(fish,dt,speed,burst,jump>0);

    // Spread the inside fin to brake. Its soft trailing edge catches up
    // after the leading ray, especially as the fin folds on recovery.
    for (const fin of fish.fins) {
      const stroke = fish.finBeat + fin.side*(0.36+0.68*fish.bend);
      const target = clamp(0.59+0.23*Math.sin(stroke)+0.33*fin.side*fish.bend
        +0.24*fish.brake+0.08*(1-drive)-0.55*burst);
      fin.open = ease(fin.open,target,5.4,dt);
      fin.tip = ease(fin.tip,fin.open,3.5,dt);
    }
    const size = fish.length*scale*(1-0.064*depth);
    const x = fish.u*width, y = fish.v*height;
    const angle = fish.heading + 0.011*drive*Math.sin(fish.beat-0.5);
    const flex = (0.095+0.34*drive+0.18*burst)*(1-jump*0.72);
    const tailLoad = flex*Math.sin(fish.beat-3.85);
    fish.tailLag = ease(fish.tailLag,tailLoad,4.1,dt);
    const windup = fish.kick*(0.33*arc(age/launch)**2-0.16*arc((age-launch)/0.29)**2);
    const lift = 0.21*fish.reach*arc((phase-0.36*delay)/flight);
    fish.pose = {x,y,angle,size,lift,jump,phase,depth,shallow,flex,drive,burst,windup};
    buildSpine(fish);
    const previous = age-dt/fish.tempo;
    const impact = Math.sqrt(fish.length/100)*fish.reach;
    if (age>=launch && previous<launch) {
      disturb(fish.tail.x,fish.tail.y,0.32*impact);
    }
    if (age>=entry && previous<entry) {
      const nose = fish.spine[0];
      disturb(x+size*(nose.x*Math.cos(angle)-nose.y*Math.sin(angle)),
        y+size*(nose.y*Math.cos(angle)+nose.x*Math.sin(angle)),0.82*impact);
    }
    if (age>=landing && previous<landing) {
      waveAt(fish.tail.x,fish.tail.y,fish.length*0.52,0.92*impact,1.48,0,0.28*impact);
    }
  }

  // A travelling bend passes from the shoulders into the caudal fin.
  // Integrating the tangent keeps each segment the same length through a turn.
  const halfWidths = [0.004,0.043,0.064,0.076,0.085,0.091,0.094,0.095,0.092,
    0.087,0.081,0.074,0.065,0.055,0.046,0.036,0.027,0.022,0.019];
  function trailingAngle(fish,distance) {
    const age = (distance-fish.travel)/0.02;
    const i = Math.floor(Math.max(0,age));
    const past = age<0 ? mix(fish.heading,fish.track[0],distance/Math.max(1e-6,fish.travel))
      : mix(fish.track[i],fish.track[i+1],age-i);
    return limit(past-fish.heading,2.42);
  }

  // Resolve elevation separately at each joint. Shorten the horizontal
  // projection of pitched segments, and project height towards the camera.
  function buildSpine(fish) {
    const {x,y,size,angle,phase,flex,windup,jump} = fish.pose;
    const headLift = 0.21*fish.reach*arc(phase/flight);
    const sx = Math.sin(angle), cx = Math.cos(angle);
    let px = 0.344, py = 0, z = headLift;
    const joints = [];
    for (let i=0;i<=21;i++) {
      const d = i<=18 ? 0.039*i : 0.702+(i-18)*0.078;
      const body = smooth((d-0.085)/0.57);
      // Keep the skull rigid. The midsection traces the shoulder path,
      // and the broad tail web flexes behind its narrower muscular base.
      const history = trailingAngle(fish,Math.max(0,d-0.19));
      const follow = history*smooth((d-0.12)/0.18)*(1-0.18*jump);
      const rear = clamp((d-0.14)/0.562);
      const web = clamp((d-0.702)/0.234);
      const stroke = flex*rear**1.65*Math.sin(fish.beat-5.48*Math.min(d,0.702));
      const wave = mix(stroke,1.5*fish.tailLag,web);
      const bend = follow + wave + windup*body;
      if (i>0) {
        const length = i<=18 ? 0.039 : 0.078;
        const nextZ = 0.21*fish.reach*arc((phase-d*delay/0.936)/flight);
        const run = Math.sqrt(Math.max(0,length*length-(nextZ-z)**2));
        const tangent = (bend+joints[i-1].yaw)*0.5;
        px -= run*Math.cos(tangent);
        py -= run*Math.sin(tangent);
        z = nextZ;
      }
      const u = px-0.37*z*sx, v = py-0.37*z*cx;
      joints.push({x:u,y:v,z,yaw:bend,r:halfWidths[i]});
    }
    for (let i=0;i<joints.length;i++) {
      const a = joints[Math.max(0,i-1)], b = joints[Math.min(i+1,21)];
      const bend = Math.atan2(a.y-b.y,a.x-b.x);
      Object.assign(joints[i],{bend,c:Math.cos(bend),s:Math.sin(bend)});
    }
    fish.spine = joints;
    const { x:tailX, y:tailY } = joints[21];
    fish.tail = {x:x+size*(tailX*cx-tailY*sx),
      y:y+size*(tailX*sx+tailY*cx)};
  }

  // Split a breaching fish at the moving waterline. Its shadow always
  // stays below the reflections, even when the body clears the surface.
  function drawKoi(fish,above=false) {
    const {x,y,size,angle,jump,lift,depth,drive,burst,phase} = fish.pose;
    const spine = fish.spine, end = spine[18], tail = spine.slice(18);
    const {x:tailX,y:tailY} = tail[3];
    paint.save();
    paint.translate(x,y);
    paint.scale(size,size);
    if (!above) {
      paint.save();
      paint.translate(0.047+lift*0.45,0.065+lift*0.94);
      paint.rotate(angle);
      paint.strokeStyle = '#06191e';
      paint.globalAlpha = (0.34-0.13*jump)*(1-depth);
      paint.lineCap = 'round';
      paint.lineWidth = 0.158;
      paint.beginPath();
      paint.moveTo(spine[2].x,spine[2].y);
      for (let i=3;i<=15;i++) paint.lineTo(spine[i].x,spine[i].y);
      paint.stroke();
      paint.restore();
    }
    paint.rotate(angle);
    if (jump) {
      const leaving = phase<flight;
      const fraction = leaving ? phase/delay : (phase-flight)/delay;
      if (leaving && fraction>=1) {
        if (!above) { paint.restore(); return; }
      } else {
        const k = clamp(fraction)*0.936;
        const index = k<=0.702 ? k/0.039 : 18+(k-0.702)/0.078;
        const i = Math.min(20,Math.floor(index));
        const a = spine[i], b = spine[i+1];
        // Cut perpendicular to the local spine, even on a curled turn.
        const angle = a.bend+angleDiff(b.bend,a.bend)*(index-i);
        const x = mix(a.x,b.x,index-i), y = mix(a.y,b.y,index-i);
        paint.translate(x,y);
        paint.rotate(angle);
        paint.beginPath();
        paint.rect(above===leaving ? 0 : -2,-2,2,4);
        paint.clip();
        paint.rotate(-angle);
        paint.translate(-x,-y);
      }
    }
    paint.globalAlpha = 1-depth*0.82;
    const fan = (0.132+0.019*(1-drive)-0.044*Math.abs(fish.tailLag))*(1-0.32*jump);
    const fin = paint.createLinearGradient(end.x,end.y,tailX,tailY);
    fin.addColorStop(0,fish.shadow);
    fin.addColorStop(0.48,fish.skin+'a6');
    fin.addColorStop(1,fish.skin+'64');
    paint.fillStyle = fin;
    const edge = (i,w) => [tail[i].x-tail[i].s*w, tail[i].y+tail[i].c*w];
    paint.beginPath();
    paint.moveTo(...edge(0,-0.018));
    paint.bezierCurveTo(...edge(1,-fan*0.52),...edge(2,-fan),...edge(3,-fan));
    paint.quadraticCurveTo(...edge(3,-fan*0.62),...edge(2,0));
    paint.quadraticCurveTo(...edge(3,fan*0.62),...edge(3,fan));
    paint.bezierCurveTo(...edge(2,fan),...edge(1,fan*0.52),...edge(0,0.018));
    paint.fill();
    paint.strokeStyle = fish.skin+'b8';
    paint.lineWidth = 0.009;
    for (const side of [-1,1]) {
      const w = side*fan*0.78;
      paint.beginPath();
      paint.moveTo(...edge(0,0));
      paint.bezierCurveTo(...edge(1,w*0.36),...edge(2,w),...edge(3,w));
      paint.stroke();

      // Small paired pelvic fins trail the belly.
      const hip = spine[12];
      const flutter = 0.012*Math.sin(fish.finBeat-0.88+side*0.3);
      paint.fillStyle = fish.skin+'94';
      ellipse(paint,hip.x-hip.c*0.044-side*hip.s*0.070,
        hip.y-hip.s*0.044+side*hip.c*0.070,0.068,0.021+flutter*0.5,
        hip.bend-side*(0.38+flutter*6));
    }

    for (const {side,open,tip} of fish.fins) {
      const shoulder = spine[5];
      const span = (0.043+0.113*open)*(1-0.7*jump);
      const sweep = 0.07+0.114*(1-tip);
      const trailing = span*(0.67+0.65*(tip-open));
      paint.save();
      paint.translate(shoulder.x-side*shoulder.s*0.067,shoulder.y+side*shoulder.c*0.067);
      paint.rotate(shoulder.bend);
      paint.scale(1,side);
      const web = paint.createLinearGradient(0,0,-sweep,span);
      web.addColorStop(0,fish.shadow);
      web.addColorStop(0.54,fish.skin+'cd');
      web.addColorStop(1,fish.skin+'62');
      paint.fillStyle = web;
      paint.beginPath();
      paint.moveTo(0.012,0);
      paint.bezierCurveTo(0.018,span*0.61,-sweep*0.4,span*1.17,-sweep,span);
      paint.bezierCurveTo(-sweep-0.047,span*0.9,-sweep-0.038,trailing*0.56,-0.05,0);
      paint.fill();
      paint.strokeStyle = fish.skin+'99';
      paint.lineWidth = 0.007;
      for (const ray of [0.35,0.68,1]) {
        paint.beginPath();
        paint.moveTo(0,0);
        paint.quadraticCurveTo(-sweep*0.25,span*0.58*ray,-sweep,span*ray);
        paint.stroke();
      }
      paint.restore();
    }

    paint.beginPath();
    for (let i=0;i<=18;i++) {
      const p = spine[i];
      paint.lineTo(p.x-p.s*p.r,p.y+p.c*p.r);
    }
    for (let i=18;i>=0;i--) {
      const p = spine[i];
      paint.lineTo(p.x+p.s*p.r,p.y-p.c*p.r);
    }
    paint.closePath();
    // Project the upper-left light onto the fish's local cross-section.
    const litSide = 0.62*Math.sin(angle)-0.78*Math.cos(angle);
    const sheen = paint.createLinearGradient(0,-0.105,0,0.105);
    sheen.addColorStop(0,fish.shadow);
    sheen.addColorStop(0.38+0.14*litSide,fish.skin);
    sheen.addColorStop(0.62+0.14*litSide,fish.skin);
    sheen.addColorStop(1,fish.shadow);
    paint.fillStyle = sheen;
    paint.fill();
    paint.clip();
    paint.fillStyle = fish.patches;
    const markings = fish.name==='red-crowned' ? [[4,0,0.063,0.062]] : [[4,-0.019,0.087,0.072],[6,0.049,0.058,0.049],
      [10,-0.032,0.108,0.056],[14,0.018,0.064,0.048]];
    for (const [i,offset,rx,ry] of markings) {
      const p = spine[i];
      ellipse(paint,p.x-offset*p.s,p.y+offset*p.c,rx,ry,p.bend);
    }
    paint.fillStyle = above ? '#fffde1c0' : '#fff7d860';
    ellipse(paint,spine[7].x,spine[7].y+0.037*litSide,0.181,0.019,spine[7].bend);
    paint.fillStyle = '#182e31';
    const eye = spine[2];
    for (const side of [-1,1]) ellipse(paint,eye.x-side*eye.s*0.049,eye.y+side*eye.c*0.049,0.013,0.014);
    paint.restore();
  }

  // The water keeps moving between interactions. A tail flick launches a
  // small wake, while a falling drop sends wider, longer ripples outward.
  let nextDrop = 0;
  function waveAt(x, y, radius, power, life, age = 0, force = 0) {
    if (ripples.length >= 32) ripples.shift();
    ripples.push({ u: x / width, v: y / height, start: time - age,
      radius: radius*scale, power, life, force, drops: points(Math.round(17*force)) });
  }

  function disturb(x, y, force = 0) {
    waveAt(x, y, 68 + 52*force, 0.76 + force, 2, 0, force);
  }

  function updateWaves() {
    for (let i = ripples.length - 1; i >= 0; i--) {
      if (time - ripples[i].start >= ripples[i].life) ripples.splice(i, 1);
    }
    if (time >= nextDrop) {
      if (!nextDrop) {
        waveAt(0.54*width, 0.58*height, 119, 1.55, 2.95, 0.93);
        waveAt(0.23*width, 0.34*height, 103, 1.28, 2.53, 0.48);
      }
      nextDrop = time + 0.74 + random()*0.76;
      waveAt((0.08+random()*0.84)*width, (0.12+random()*0.74)*height,
        81 + random()*56, 1.1+random()*0.51, 2.7+random()*0.7);
    }
    for (const fish of koi) {
      const {jump,shallow,drive} = fish.pose;
      if (jump || shallow<0.68 || drive<0.34 || time<(fish.wakeAt ?? 0)) continue;
      // Capillary rings shed from the outside of the stroke as the fin
      // turns around near the waterline. Leave their centres behind.
      if (Math.abs(Math.sin(fish.beat-3.55))<0.94) continue;
      waveAt(fish.tail.x,fish.tail.y,0.49*fish.length+13,
        (0.32+0.43*drive)*shallow,1.88);
      fish.wakeAt = time+1.25+0.58*random();
    }
  }

  function drawRipples() {
    for (const { u, v, start, force, drops } of ripples) {
      const x = u * width, y = v * height;
      const age = time - start;
      for (const [direction, speed, lift, size] of drops) {
        const p = age / (0.32 + lift * 0.43);
        if (p > 1) continue;
        const distance = (8 + p * (24 + speed * 52)) * force * scale;
        const z = arc(p) * (15 + 46 * lift) * scale * force;
        const r = (1.5 + size * 2.7) * scale;
        paint.fillStyle = size > 0.35 ? '#d2fff4' : '#81dccb';
        ellipse(paint, x + Math.cos(direction * tau) * distance,
          y + Math.sin(direction * tau) * distance * 0.68 - z, r, r * (1 + 0.8 * Math.abs(1 - 2 * p)));
      }
    }
  }

  // Apply the same patch of light to the above-water layers. Diffuse only
  // the brightest highlights into neighboring cells before stamping the glyphs.
  function illuminate(pixels) {
    const water = surface.data;
    const gold = smooth((0.42 + 0.5*Math.cos(0.245*time-1.09))*1.35);
    for (let k = 0; k < light.length; k++) {
      const m = k*4, sun = light[k];
      const r = pixels[m], g = pixels[m+1], b = pixels[m+2];
      const above = Math.abs(r-water[m])+Math.abs(g-water[m+1])+Math.abs(b-water[m+2]) > 36;
      if (above) {
        const exposure = 0.68 + 0.53*sun;
        const specular = sun*Math.max(0, (r+g)*0.5 - 130)*0.37;
        pixels[m] = r*(exposure + 0.13*gold*sun) + specular;
        pixels[m+1] = g*exposure + specular*0.83;
        pixels[m+2] = b*(exposure + 0.08 - 0.2*gold*sun) + specular*(1-gold*0.72);
      }
      // Keep the excess energy of sun glints for a warm, soft halo.
      hot[k] = Math.max(0,pixels[m]*0.47+pixels[m+1]*0.53-147)*(0.2+sun*0.44)
        + (above ? 0 : 0.69*radiance[k]);
    }
    // Two separable box passes give a soft falloff with a fixed amount of work per cell.
    for (let radius = 2; radius <= 4; radius += 2) {
      const divisor = 2*radius + 1;
      for (let y = 0; y < rows; y++) {
        const first = y*columns;
        let sum = 0;
        for (let x = -radius; x < columns; x++) {
          if (x+radius < columns) sum += hot[first+x+radius];
          if (x>radius) sum -= hot[first+x-radius-1];
          if (x>=0) blur[first+x] = sum/divisor;
        }
      }
      for (let x = 0; x < columns; x++) {
        let sum = 0;
        for (let y = -radius; y < rows; y++) {
          if (y+radius < rows) sum += blur[(y+radius)*columns+x];
          if (y>radius) sum -= blur[(y-radius-1)*columns+x];
          if (y>=0) hot[y*columns+x] = sum/divisor;
        }
      }
    }
    for (let k = 0; k < light.length; k++) {
      const m = k*4;
      const glow = hot[k]/(1+hot[k]/86);
      pixels[m] += glow*(0.85+0.23*gold);
      pixels[m+1] += glow*0.81;
      pixels[m+2] += glow*(0.62-0.3*gold);
    }
  }
  function drawCharacters() {
    const pixels = paint.getImageData(0, 0, columns, rows).data;
    illuminate(pixels);
    const pitch = canvas.width;
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
      const offset = (y * columns + x) * 4;
      const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
      const luma = (r * 2 + g * 5 + b) / 8;
      const speckle = ((x * 37 + y * 57 + (x * y) % 41) % 17 - 8) * 1.3;
      const glyph = Math.max(0, Math.min(glyphMasks.length - 1, Math.floor((luma + speckle) / 16)));
      const mask = glyphMasks[glyph];
      const shade = 0xff000000 | ((b * 0.74) << 16) | ((g * 0.77) << 8) | (r * 0.76);
      const ink = 0xff000000 | (Math.min(255, b * 1.23 + 6) << 16) | (Math.min(255, g * 1.3 + 10) << 8) | Math.min(255, r * 1.25 + 7);
      const start = y * cellHeight * pitch + x * cellWidth;
      for (let dy = 0; dy < cellHeight; dy++) for (let dx = 0; dx < cellWidth; dx++) {
        frameColors[start + dy * pitch + dx] = (mask & (1 << (dy * cellWidth + dx))) ? ink : shade;
      }
    }
    output.putImageData(framePixels, 0, 0);
  }

  // The landing sites move with the same ripple offsets as the flowers.
  const perches = [];
  let insect, escapeFlight, patrolStart = 0;
  let nearInsect = false, pressedInsect = false;

  function inReach(point, extra = 0) {
    if (!insect) return false;
    const hit = Math.max(22, 18*insect.unit*cssScale+4);
    return Math.hypot(point.x-insect.x,point.y-insect.y)*cssScale <= hit+extra;
  }

  function startle(point) {
    if (paused || !insect || (escapeFlight && time-escapeFlight.start < 0.45)) return;
    const {x,y,face,lift} = insect;
    const distance = ([px,py]) => Math.hypot(px-x,py-y);
    const target = distance(perches[0]) > distance(perches[1]) ? 0 : 1;
    const [tx,ty] = perches[target];
    const dx = x-point.x, dy = y-point.y;
    const away = Math.hypot(dx,dy)*cssScale > 3 ? Math.atan2(dy,dx) : Math.atan2(ty-y,tx-x);
    const reach = Math.min(0.15*width,0.18*height,72*scale);
    const top = 0;
    // Keep the first dodge inside the pond.
    const x1 = Math.max(0.06*width,Math.min(width*0.94,x+reach*Math.cos(away)));
    const y1 = Math.max(top+24,Math.min(height-26,y+reach*Math.sin(away)-reach*0.28));
    escapeFlight = {
      start:time, target, face, lift,
      from:[x/width,y/height], dodge:[x1/width,y1/height],
      duration:1.95+Math.min(1.65,distance(perches[target])/350)
    };
    pond.classList.add('has-played');
    syncAnimation();
  }

  function escapePose(t) {
    const f = escapeFlight;
    const age = t-f.start;
    const [tx,ty] = perches[f.target];
    const side = f.target ? 1 : -1;
    const landingYaw = f.target ? 0.34 : -3.54;
    const x0 = f.from[0]*width, y0 = f.from[1]*height;
    const x1 = f.dodge[0]*width, y1 = f.dodge[1]*height;
    const x2 = tx-side*Math.min(0.10*width,56*scale);
    const y2 = Math.max(0+26,ty-Math.min(0.064*height,25*scale));
    const course = Math.atan2(y2-y1,x2-x1);
    // Spring away, then drift in an arc to a short hover over the new pad.
    const rise = smooth(age/0.25);
    const dodge = smooth(age/0.38);
    const cross = smooth((age-0.24)/(f.duration-1.04));
    const settle = smooth((age-f.duration+0.64)/0.64);
    const lift = mix(f.lift,1,rise)*(1-0.24*cross)*(1-settle);
    const drift = lift*rise;
    const x = mix(mix(mix(x0,x1,dodge),x2,cross),tx,settle)
      + drift*2.5*Math.sin(6*age);
    const y = mix(mix(mix(y0,y1,dodge),y2,cross),ty,settle)
      - Math.min(0.115*height,0.11*Math.abs(x2-x1))*arc(cross)
      + drift*2*Math.sin(9*age);
    const turn = f.face+(angleDiff(course,f.face)-side*0.34*Math.sin(tau*cross))*smooth(age/0.48);
    const face = turn+angleDiff(landingYaw,turn)*smooth((age-f.duration+0.97)/0.9);
    if (age >= f.duration) {
      // Rejoin the idle loop at this landing, not its previous clock position.
      patrolStart = t-(f.target ? 3.75 : 16.25);
      escapeFlight = null;
    }
    return {x,y,lift,face};
  }

  function patrolPose(t) {
    const [west,east] = perches;
    const top = 0;
    const above = (u,v) => [u*width, top+v*(height-top)];
    const start = above(0.71,0.195);
    const right = above(0.81,0.28);
    const left = above(0.25,0.55);
    const high = above(0.36,0.33);
    // Time, location, heading, altitude, curvature of the next short flight.
    // Repeated locations are hovers or pauses with feet on a petal.
    const path = [
      [0,start,0.62,1,-0.12], [1.5,right,0.44,0.83,0],
      [2.35,right,0.75,0.8,0.12], [3.75,east,0.34,0,0],
      [7.3,east,0.34,0,-0.24], [8.8,right,-2.85,0.95,0],
      [9.7,right,-3.38,1,0.16], [13.6,left,-3.65,0.8,0],
      [14.5,left,-3.99,0.69,-0.12], [16.25,west,-3.54,0,0],
      [20,west,-3.54,0,0.16], [21.55,left,-0.65,0.94,0],
      [22.3,left,-0.93,0.91,-0.13], [24.2,high,-0.53,1,0],
      [25.3,high,-0.26,0.81,-0.18], [28,start,0.62,1,0]
    ];
    const clock = t%28;
    const i = path.findIndex(p=>p[0]>clock);
    const [a,from,yaw,z,bow] = path[i-1];
    const [b,to,nextYaw,nextZ] = path[i];
    const u = (clock-a)/(b-a);
    const p = smooth(u);
    const lift = mix(z,nextZ,smooth(nextZ>z ? u*1.65 : (u-0.33)*1.5));
    const curve = bow*arc(p);
    const x = mix(from[0],to[0],p)-(to[1]-from[1])*curve + lift*(3*Math.sin(3*t)+Math.cos(5.1*t));
    const y = mix(from[1],to[1],p)+(to[0]-from[0])*curve + lift*(2*Math.cos(4*t)+1.6*Math.sin(2.9*t));
    const face = yaw+angleDiff(nextYaw,yaw)*smooth(z===0 ? u*1.9 : u)
      + lift*(0.065*Math.sin(5*t)+bow*2*Math.sin(tau*p));
    return {x,y,lift,face};
  }

  function drawDragonfly(t) {
    const {x,y,lift,face} = escapeFlight ? escapePose(t) : patrolPose(t-patrolStart);
    const unit = Math.max(scale,0.62,0.84*width/columns/2)*(1+0.09*lift);
    insect = {x,y,lift,face,unit};
    const shadow = unit*(1.3+9*lift);
    const beat = tau*8.35*t+0.6*Math.sin(3.2*t);
    const flying = smooth(lift*4);
    const twitch = Math.pow(Math.max(0,Math.cos(3.7*t)),24)*(1-flying);
    for (const shade of [true,false]) {
      paint.save();
      paint.translate(x+(shade ? shadow*0.68 : 0),y+(shade ? shadow : 0));
      paint.rotate(face);
      paint.scale(unit,unit);
      if (shade) paint.globalAlpha = 0.49-0.25*lift;
      // Forewings and hindwings beat out of phase and flatten when perched.
      for (const side of [-1,1]) for (const front of [true,false]) {
        const stroke = Math.sin(beat+(front?0:1.35)+side*0.12);
        const span = (front?18:16.5)*(1-flying*(0.25+0.21*stroke)-0.08*twitch);
        const sweep = (front?3.2:-6.4)+flying*stroke*2.4+1.4*twitch;
        const root = front ? 0.95 : -0.85;
        paint.save();
        paint.translate(root,0);
        paint.scale(1,side);
        paint.fillStyle = shade ? '#02181d' : 'rgba(217,249,246,'+(0.65+0.18*stroke*flying)+')';
        paint.beginPath();
        paint.moveTo(0,0);
        paint.bezierCurveTo(1.9,span*0.26,sweep+3.3,span*0.87,sweep,span);
        paint.bezierCurveTo(sweep-2.1,span*1.05,sweep-4.7,span*0.69,0,0);
        paint.fill();
        if (!shade) {
          paint.strokeStyle = '#fffde7d9';
          paint.lineWidth = 0.78;
          paint.beginPath();
          paint.moveTo(0,1);
          paint.lineTo(sweep,span*0.95);
          paint.stroke();
        }
        paint.restore();
      }
      paint.fillStyle = shade ? '#02181d' : '#062731';
      ellipse(paint,-5.1,0,10.9,1.32);
      ellipse(paint,0.5,0,4.3,2.7);
      if (!shade) {
        paint.fillStyle = '#5de4de';
        ellipse(paint,0,0,3.2,1.76);
        for (let j=0;j<5;j++) ellipse(paint,-4.6-2.36*j,0,0.89,0.95);
        paint.fillStyle = '#103e4b';
        for (const side of [-1,1]) ellipse(paint,4,1.33*side,1.77,1.65);
        paint.fillStyle = '#dffff7';
        ellipse(paint,3.8,-1.45,1.0,0.83);
      }
      paint.restore();
    }
  }

  function render(dt = 0) {
    for (const fish of koi) swim(fish, dt);
    paint.setTransform(columns / width, 0, 0, rows / height, 0, 0);
    paint.clearRect(0,0,width,height);
    const submerged = [...koi].sort((a,b)=>b.pose.depth-a.pose.depth);
    for (const fish of submerged) drawKoi(fish);
    pushWater(dt);
    drawWater(time);
    for (const leaf of leaves) drawLily(leaf,time);
    for (const fish of koi) if (fish.pose.jump) drawKoi(fish,true);
    drawRipples();
    updateWaves();
    drawDragonfly(time);
    paint.fillStyle = vignette;
    paint.fillRect(0, 0, width, height);
    drawCharacters();
    updateTargets();
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const { width: cssWidth, height: cssHeight } = bounds;
    if (!cssWidth || !cssHeight) {
      stopAnimation();
      return;
    }
    pointer = null;
    nearInsect = pressedInsect = false;
    canvas.style.cursor = '';
    // Keep the short side wide enough for the largest koi to turn on phones.
    height = Math.max(360, Math.min(820, 355 * cssHeight / cssWidth));
    width = cssWidth / cssHeight * height;
    scale = Math.min(1.1, 0.51 + width / 1650);
    cssScale = cssHeight / height;
    controlX = width-((toggle.offsetWidth || 92)+12)/cssScale;
    controlY = height-((toggle.offsetHeight || 44)+12)/cssScale;
    columns = Math.min(428, Math.max(120, Math.round(cssWidth / 3.15)));
    rows = Math.min(240, Math.max(1, Math.round(columns * height / width * cellWidth / cellHeight)));
    scene.width = bed.width = columns;
    scene.height = bed.height = rows;
    canvas.width = columns * cellWidth;
    canvas.height = rows * cellHeight;
    framePixels = output.createImageData(canvas.width, canvas.height);
    frameColors = new Uint32Array(framePixels.data.buffer);
    paint.setTransform(columns / width, 0, 0, rows / height, 0, 0);
    vignette = paint.createRadialGradient(width * 0.48, height * 0.47, height * 0.16, width * 0.48, height * 0.47, Math.max(width * 0.59, height * 0.65));
    vignette.addColorStop(0, '#031a2300');
    vignette.addColorStop(0.64, '#031a230b');
    vignette.addColorStop(1, '#031a2350');
    drawPondBed();
    render();
    syncAnimation();
  }

  // Embedded browsers can suspend animation frames while the page is still visible.
  // One timer drives this low-frame-rate canvas, including after a tab is restored.
  function animate() {
    timer = 0;
    if (paused || document.hidden) return;
    const now = performance.now();
    const dt = Math.min((now - lastFrame) / 1000, 0.09);
    time += dt;
    lastFrame = now;
    render(dt);
    timer = setTimeout(animate, Math.max(0, frameInterval - (performance.now() - now)));
  }

  function stopAnimation() {
    clearTimeout(timer);
    timer = 0;
  }

  function syncAnimation() {
    const rect = canvas.getBoundingClientRect();
    if (paused || document.hidden || !framePixels || !rect.width || !rect.height ||
        rect.bottom <= 0 || rect.top >= window.innerHeight) {
      stopAnimation();
      return;
    }
    const now = performance.now();
    if (!timer || now - lastFrame > 250) {
      stopAnimation();
      lastFrame = now;
      timer = setTimeout(animate, frameInterval);
    }
  }

  function setPaused(value) {
    paused = value;
    toggle.textContent = paused ? 'Play pond' : 'Pause pond';
    pond.classList.toggle('is-paused', paused);
    for (const fish of koi) fish.button.disabled = paused;
    dragonButton.disabled = paused;
    nearInsect = pressedInsect = false;
    if (paused) canvas.style.cursor = '';
    syncAnimation();
  }

  function ready(fish) {
    return time - fish.start >= 1.9*fish.tempo;
  }

  function react(fish) {
    if (paused || !ready(fish)) return;
    syncAnimation();
    pond.classList.add('has-played');
    fish.start = time;
    fish.dart = -Infinity;
    // Leave room for a forward landing beside a bank. Shorten the breach
    // there instead of bouncing the fish backwards or clipping its nose.
    const {x,y,angle,size} = fish.pose;
    const hx = Math.cos(angle), hy = Math.sin(angle);
    const roomX = ((hx>0 ? width-x : x)/size-0.37)/Math.max(0.001,Math.abs(hx));
    const roomY = ((hy>0 ? height-y : y)/size-0.37)/Math.max(0.001,Math.abs(hy));
    fish.reach = Math.max(0.32,Math.min(1,roomX/1.28,roomY/1.28));
    fish.kick = Math.abs(fish.spine[18].yaw)>0.48 ? -Math.sign(fish.spine[18].yaw)
      : Math.cos(fish.beat-4.56)>=0 ? 1 : -1;
  }

  function locationOf(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) / bounds.width * width,
      y: (event.clientY - bounds.top) / bounds.height * height };
  }

  // Measure against the rotated body from tail to snout, with extra room for fingertips.
  function pick(point, touch = false) {
    let nearest;
    let best = Infinity;
    for (const fish of koi) {
      if (!ready(fish)) continue;
      const { x, y, angle, size } = fish.pose;
      const dx = point.x - x, dy = point.y - y;
      const along = (dx*Math.cos(angle)+dy*Math.sin(angle))/size;
      const across = (dy*Math.cos(angle)-dx*Math.sin(angle))/size;
      let distance = Math.hypot(point.x-fish.tail.x,point.y-fish.tail.y);
      for (const p of fish.spine) {
        distance = Math.min(distance,size*Math.hypot(along-p.x,across-p.y));
      }
      const radius = 0.15 * size;
      const hit = Math.max(radius + (touch ? 10 : 5) / cssScale, (touch ? 24 : 15) / cssScale);
      if (distance <= hit && distance / hit <= best) {
        best = distance / hit;
        nearest = fish;
      }
    }
    return nearest;
  }

  function updateTargets() {
    const span = Math.max(44,36*insect.unit*cssScale+8);
    dragonButton.style.width = dragonButton.style.height = span+'px';
    dragonButton.style.transform = `translate(${insect.x*cssScale-span/2}px,${insect.y*cssScale-span/2}px)`;
    if (pointer && !paused) {
      if (!inReach(pointer,44)) nearInsect = false;
      canvas.style.cursor = inReach(pointer) || pick(pointer) ? 'pointer' : '';
    }
    for (const fish of koi) {
      const { x, y, angle, size } = fish.pose;
      const button = fish.button;
      const w = Math.max(44, size * cssScale);
      const h = Math.max(36, w * 0.43);
      const cx = x * cssScale - w * 0.09 * Math.cos(angle);
      const cy = y * cssScale - w * 0.09 * Math.sin(angle);
      button.style.width = w + 'px';
      button.style.height = h + 'px';
      button.style.transform = `translate(${cx - w / 2}px,${cy - h / 2}px) rotate(${angle}rad)`;
      const busy = String(!ready(fish));
      if (button.getAttribute('aria-disabled') !== busy) button.setAttribute('aria-disabled', busy);
    }
  }

  for (const fish of koi) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pond__animal';
    button.setAttribute('aria-label', 'Make the ' + fish.name + ' koi jump');
    button.addEventListener('click', () => react(fish));
    pond.insertBefore(button, toggle);
    fish.button = button;
  }

  const dragonButton = document.createElement('button');
  dragonButton.type = 'button';
  dragonButton.className = 'pond__animal';
  dragonButton.setAttribute('aria-label', 'Send the dragonfly to another lily pad');
  dragonButton.addEventListener('click', () => startle(insect));
  pond.insertBefore(dragonButton, toggle);

  canvas.addEventListener('pointerenter', syncAnimation);
  canvas.addEventListener('pointerdown', event => {
    syncAnimation();
    pressedInsect = !paused && inReach(locationOf(event),event.pointerType === 'touch' ? 8 : 0);
  });
  canvas.addEventListener('pointercancel', () => { pressedInsect = false; });
  canvas.addEventListener('pointermove', event => {
    if (paused || event.pointerType !== 'mouse') return;
    pointer = locationOf(event);
    if (inReach(pointer,32)) {
      if (!nearInsect) startle(pointer);
      nearInsect = true;
      return;
    }
    if (!inReach(pointer,44)) nearInsect = false;
    if (time - lastRipple > 0.22) {
      disturb(pointer.x, pointer.y);
      lastRipple = time;
    }
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    nearInsect = pressedInsect = false;
    canvas.style.cursor = '';
  });
  canvas.addEventListener('click', event => {
    if (paused) return;
    syncAnimation();
    const point = locationOf(event);
    const clicked = pressedInsect || inReach(point,8);
    pressedInsect = false;
    if (clicked) {
      startle(point);
      return;
    }
    // A mouse approach can start the flight just before the click arrives.
    if (escapeFlight && time-escapeFlight.start < 0.45 &&
        Math.hypot(point.x-escapeFlight.from[0]*width,point.y-escapeFlight.from[1]*height)*cssScale < 40) return;
    const fish = pick(point, event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents);
    if (fish) {
      react(fish);
      return;
    }
    disturb(point.x, point.y, 0.26);
    for (const fish of koi) {
      const { x, y, angle, size } = fish.pose;
      const dx = x - point.x, dy = y - point.y;
      if (Math.hypot(dx, dy) < size && dx * Math.cos(angle) + dy * Math.sin(angle) > 0) {
        fish.dart = time;
      }
    }
  });
  toggle.addEventListener('click', () => setPaused(!paused));
  reducedMotion.addEventListener('change', event => setPaused(event.matches));
  document.addEventListener('visibilitychange', syncAnimation);
  window.addEventListener('pageshow', syncAnimation);
  window.addEventListener('pagehide', stopAnimation);
  window.addEventListener('focus', syncAnimation);

  toggle.hidden = false;
  resize();
  const layout = new ResizeObserver(resize);
  layout.observe(pond);
  new IntersectionObserver(syncAnimation).observe(pond);
  setPaused(paused);
})();
