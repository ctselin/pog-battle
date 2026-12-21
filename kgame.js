// 尪仔標・彈過去壓住：畫面、操作、電腦對手
(function () {
  const $ = id => document.getElementById(id);
  function fatal(text) {
    const m = $('msg'); m.innerHTML = text + '<br><button onclick="location.reload()" style="font:inherit;font-size:18px;margin-top:10px;padding:6px 18px;border-radius:10px;border:0;background:#ffd86b">重新載入</button>';
    m.style.opacity = 1; m.style.pointerEvents = 'auto'; $('tip').style.display = 'none';
  }
  if (!window.THREE) return fatal('畫面程式沒有載入<br>請確認網路後再試一次');
  const K = window.KSim;
  const canvas = $('c');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); }
  catch (e) { return fatal('這支手機的瀏覽器不支援 3D 畫面<br>請換 Chrome 或 Safari 試試'); }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2b2420');
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 300);
  const debug = /[?&]debug/.test(location.search);
  // 收集模式：從收集本帶過來的對戰（雙方押的 3 張、對手是誰）
  let match = null;
  try { if (/[?&]match/.test(location.search)) match = JSON.parse(sessionStorage.getItem('pog-match') || 'null'); } catch (e) { match = null; }
  const lineups = match ? [match.mine, match.theirs].map(ids => ids.map(id => ({ kind: Collect.byId[id].kind, card: id, design: cardDesign(id) }))) : null;
  let dirty = 2; const redraw = () => { dirty = 2; };
  const V = (x, y, z) => new THREE.Vector3(x, z || 0, -y);

  // 燈光、地板（木桌）
  scene.add(new THREE.HemisphereLight('#fff6e8', '#5a4a3a', 0.6));
  const sun = new THREE.DirectionalLight('#fff', 0.65);
  sun.position.set(-12, 30, 10); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 24, bottom: -24 });
  scene.add(sun);
  function wood() {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#b98b55'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${90 + Math.random() * 40},${55 + Math.random() * 25},25,${0.12 + Math.random() * 0.18})`;
      g.lineWidth = 1 + Math.random() * 4; g.beginPath();
      const y = Math.random() * 512; g.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 6);
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
    return t;
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshLambertMaterial({ map: wood() }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const chalk = new THREE.Mesh(new THREE.RingGeometry(K.MAT, K.MAT + 0.4, 96), new THREE.MeshBasicMaterial({ color: '#fdfdf6', transparent: true, opacity: 0.7 }));
  chalk.rotation.x = -Math.PI / 2; chalk.position.y = 0.02; scene.add(chalk);
  // 外圍一圈矮牆，片撞到會彈回來
  const wallMat = new THREE.MeshPhongMaterial({ color: '#8a5a32', shininess: 30 });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(K.MAT + 0.9, K.MAT + 0.9, 1.6, 96, 1, true), wallMat);
  wall.position.y = 0.8; wall.castShadow = true; wall.receiveShadow = true; scene.add(wall);
  const wallIn = new THREE.Mesh(new THREE.CylinderGeometry(K.MAT + 0.15, K.MAT + 0.15, 1.6, 96, 1, true), new THREE.MeshPhongMaterial({ color: '#b07a48', side: THREE.BackSide }));
  wallIn.position.y = 0.8; scene.add(wallIn);
  const wallTop = new THREE.Mesh(new THREE.RingGeometry(K.MAT + 0.15, K.MAT + 0.9, 96), new THREE.MeshPhongMaterial({ color: '#c9925c' }));
  wallTop.rotation.x = -Math.PI / 2; wallTop.position.y = 1.6; scene.add(wallTop);

  // ---- K 片的模型：半透明彩色塑膠，頭像像浮雕印在上面 ----
  const COLORS = [['#ff7a1a', '#ff3d4f', '#ffc21a'], ['#1fa3ff', '#2fcf5a', '#b44dff']];   // 你：暖色，電腦：冷色
  function shapeOf(kind, r) {
    const s = new THREE.Shape();
    if (kind.shape === 'round') s.absarc(0, 0, r, 0, Math.PI * 2, false);
    else if (kind.shape === 'octa') { for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI * 2 + Math.PI / 8; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } }
    else { for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? r * 0.62 : r * 1.08; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); } }
    return s;
  }
  const THICK = { round: 0.28, octa: 0.45, star: 0.22 };
  const reliefCache = new Map();
  function relief(design, color) {          // 頭像轉成同色系的浮雕貼圖
    const key = design.name + color;
    if (reliefCache.has(key)) return reliefCache.get(key);
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const tex = new THREE.CanvasTexture(c);
    const col = new THREE.Color(color);
    const im = new Image();
    im.onload = () => {
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, 256, 256);
      const d = g.getImageData(0, 0, 256, 256), a = d.data;
      for (let i = 0; i < a.length; i += 4) {
        const l = (a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11) / 255;
        const k = 0.35 + l * 0.9;                    // 亮的地方像凸起來反光
        a[i] = Math.min(255, col.r * 255 * k + 40 * l); a[i + 1] = Math.min(255, col.g * 255 * k + 40 * l); a[i + 2] = Math.min(255, col.b * 255 * k + 40 * l);
        a[i + 3] = a[i + 3] * (0.55 + 0.45 * (1 - l));   // 線條（暗）比較明顯
      }
      g.putImageData(d, 0, 0); tex.needsUpdate = true; redraw();
    };
    im.src = design.img;
    reliefCache.set(key, tex);
    return tex;
  }
  // ---- 鏤空塑膠片：用去背的圖疊好幾層做出厚度，挖空的地方是真的空 ----
  const PLASTIC_TH = { round: 0.55, octa: 0.8, star: 0.45 };     // 塑膠比較厚
  const plasticCache = new Map();
  function plasticTex(src, color) {        // 把圖重新上色（保留明暗和透明）
    const key = src + color;
    if (plasticCache.has(key)) return plasticCache.get(key);
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const tex = new THREE.CanvasTexture(c), col = new THREE.Color(color);
    const sc = document.createElement('canvas'); sc.width = sc.height = 512;   // 只有輪廓（下面幾層當厚度用）
    tex.userData = { sil: new THREE.CanvasTexture(sc) };
    const im = new Image();
    im.onload = () => {
      const sg = sc.getContext('2d'); sg.drawImage(im, 0, 0, 512, 512);   // 先讀透明度，再轉成黑白輪廓
      const sd = sg.getImageData(0, 0, 512, 512), sa = sd.data;
      for (let i = 0; i < sa.length; i += 4) { const v = sa[i + 3] > 128 ? 255 : 0; sa[i] = sa[i + 1] = sa[i + 2] = v; sa[i + 3] = 255; }
      sg.putImageData(sd, 0, 0); tex.userData.sil.needsUpdate = true;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, 512, 512);
      const d = g.getImageData(0, 0, 512, 512), a = d.data;
      for (let i = 0; i < a.length; i += 4) {
        const l = Math.max(a[i], a[i + 1], a[i + 2]) / 255, hi = Math.max(0, l - 0.8) * 4;   // 亮面反光留白
        a[i] = Math.min(255, col.r * 255 * l * 1.1 + 255 * hi * 0.6);
        a[i + 1] = Math.min(255, col.g * 255 * l * 1.1 + 255 * hi * 0.6);
        a[i + 2] = Math.min(255, col.b * 255 * l * 1.1 + 255 * hi * 0.6);
      }
      g.putImageData(d, 0, 0); tex.needsUpdate = true; redraw();
    };
    im.src = src;
    plasticCache.set(key, tex);
    return tex;
  }
  function makePlastic(p, design) {
    const kind = K.KINDS[p.kind], color = COLORS[p.owner][K.LINEUP.indexOf(p.kind)], th = PLASTIC_TH[p.kind];
    const size = kind.r * 2.25, tex = plasticTex(design.plastic, color);
    const holder = new THREE.Group();
    const geo = new THREE.PlaneGeometry(size, size); geo.rotateX(-Math.PI / 2);
    const layers = Math.max(4, Math.round(th / 0.07));
    const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
    for (let i = 0; i <= layers; i++) {
      const top = i === layers;
      const m = new THREE.Mesh(geo, top
        ? new THREE.MeshPhongMaterial({ map: tex, alphaTest: 0.5, shininess: 120, specular: '#ffffff', side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ alphaMap: tex.userData.sil, alphaTest: 0.5, color: new THREE.Color(color).multiplyScalar(0.55 + 0.3 * i / layers), side: THREE.DoubleSide }));
      m.position.y = i / layers * th;
      if (i === 0 || top) { m.castShadow = true; m.customDepthMaterial = depthMat; }
      holder.add(m);
    }
    if (kind.shape === 'star') holder.children.forEach((m, i) => { m.rotation.z = 0.05 + i * 0.004; });  // 烤翹：有點彎
    holder.userData.th = th;
    scene.add(holder);
    return holder;
  }

  // 全部用厚塑膠片：電腦有塑膠圖；你這邊先不放圖（等賴清德塑膠片）
  // 還沒有頭像的牌：上面印名字（像模具上壓的字）
  const nameCache = new Map();
  function nameTex(design) {
    if (nameCache.has(design.name)) return nameCache.get(design.name);
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = design.ring; g.beginPath(); g.arc(128, 128, 120, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.fill();
    g.fillStyle = design.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 120px "Microsoft JhengHei","Noto Sans TC",serif'; g.fillText(design.short, 128, 112);
    g.font = '800 40px "Microsoft JhengHei","Noto Sans TC",sans-serif'; g.fillText(design.name, 128, 196);
    const t = new THREE.CanvasTexture(c); nameCache.set(design.name, t);
    if (design.img) {                                  // 有頭像：名字縮到下面，頭像放中間
      const im = new Image();
      im.onload = () => {
        g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 104, 0, 7); g.fill();
        g.save(); g.beginPath(); g.arc(128, 128, 104, 0, 7); g.clip(); g.drawImage(im, 38, 14, 180, 180);
        g.fillStyle = design.ring; g.fillRect(0, 186, 256, 40); g.fillStyle = '#fff';
        g.font = '900 30px "Microsoft JhengHei","Noto Sans TC",sans-serif'; g.fillText(design.name, 128, 207); g.restore();
        t.needsUpdate = true;
      };
      im.src = design.img;
    }
    return t;
  }
  function makePiece(p) {
    const design = typeof p.design === 'object' && p.design ? p.design : POG_DESIGNS[p.owner];
    if (design.plastic && p.kind === 'octa') return makePlastic(p, design);   // 八角形：用整張鏤空圖
    const kind = K.KINDS[p.kind], color = COLORS[p.owner][K.LINEUP.indexOf(p.kind)], th = PLASTIC_TH[p.kind] * 1.6;   // 跟鏤空八角一樣厚
    const geo = new THREE.ExtrudeGeometry(shapeOf(kind, kind.r), { depth: th, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.12, bevelSegments: 3, curveSegments: 32 });
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhongMaterial({ color, transparent: true, opacity: 0.36, shininess: 220, specular: '#ffffff', emissive: new THREE.Color(color).multiplyScalar(0.3), depthWrite: false });
    const body = new THREE.Mesh(geo, mat); body.castShadow = true;
    const holder = new THREE.Group(); holder.add(body);
    // 塑膠的厚邊：外圈亮一點的邊框，看得出是一塊有厚度的透明塑膠
    const rimGeo = new THREE.ExtrudeGeometry(shapeOf(kind, kind.r * 0.97), { depth: th * 0.9, bevelEnabled: false, curveSegments: 32 });
    rimGeo.rotateX(-Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, new THREE.MeshPhongMaterial({ color: new THREE.Color(color).multiplyScalar(0.6), transparent: true, opacity: 0.55, shininess: 200, specular: '#ffffff' }));
    holder.add(rim);
    if (!design.plastic && design.label) {                 // 收集模式還沒畫頭像的：印名字
      const dr = kind.shape === 'star' ? kind.r * 0.62 : kind.r * 0.82;
      const decal = new THREE.Mesh(new THREE.CircleGeometry(dr, 40), new THREE.MeshPhongMaterial({ map: nameTex(design), transparent: true, opacity: 0.92, shininess: 120, specular: '#ffffff', depthWrite: false }));
      decal.rotation.x = -Math.PI / 2; decal.position.y = th + 0.1; holder.add(decal);
    } else if (!design.plastic) {                          // 還沒有圖：上面壓一圈浮雕紋路，像塑膠模具
      const ringGeo = new THREE.RingGeometry(kind.r * 0.55, kind.r * 0.68, 40);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshPhongMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.45), transparent: true, opacity: 0.7, shininess: 200, specular: '#ffffff', depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = th + 0.1; holder.add(ring);
    }
    if (design.plastic) {                                  // 圓片、星片：從塑膠圖裁出臉，貼在上面
      const dr = kind.shape === 'star' ? kind.r * 0.6 : kind.r * 0.85;
      const cg = new THREE.CircleGeometry(dr, 40), uv = cg.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * 0.62, 0.53 + (uv.getY(i) - 0.5) * 0.62);
      const decal = new THREE.Mesh(cg, new THREE.MeshPhongMaterial({ map: plasticTex(design.plastic, color), transparent: true, alphaTest: 0.3, shininess: 120, specular: '#ffffff', depthWrite: false }));
      decal.rotation.x = -Math.PI / 2; decal.position.y = th + 0.1; holder.add(decal);
    }
    if (kind.shape === 'star') body.rotation.z = 0.06;   // 烤翹的：稍微翹起來
    holder.userData.th = th;
    scene.add(holder);
    return holder;
  }

  // 瞄準線和預計停下的點
  const aimMat = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.85 });
  const aimBar = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 1), aimMat);
  aimBar.rotation.x = -Math.PI / 2; aimBar.position.z = -0.5;      // 往前（-z）延伸 1
  const aimLine = new THREE.Group(); aimLine.add(aimBar); aimLine.visible = false; scene.add(aimLine);
  const stopDot = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.8, 32), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9 }));
  stopDot.rotation.x = -Math.PI / 2; stopDot.visible = false; scene.add(stopDot);
  const pickRing = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.5, 40), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.6 }));
  pickRing.rotation.x = -Math.PI / 2; pickRing.visible = false; scene.add(pickRing);

  // 聲音
  let actx;
  function sound(kind, vol) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (kind === 'clack') {                         // 硬塑膠互撞：兩個高頻短音
        for (const [fq, dl] of [[2400, 0], [3600, 0.012]]) {
          const o = actx.createOscillator(), gn = actx.createGain();
          o.type = 'triangle'; o.frequency.value = fq * (0.9 + Math.random() * 0.2);
          gn.gain.setValueAtTime(0.0001, actx.currentTime + dl);
          gn.gain.exponentialRampToValueAtTime(0.15 + vol * 0.5, actx.currentTime + dl + 0.004);
          gn.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dl + 0.09);
          o.connect(gn); gn.connect(actx.destination); o.start(actx.currentTime + dl); o.stop(actx.currentTime + dl + 0.1);
        }
        return;
      }
      const dur = kind === 'tick' ? 0.05 : 0.2, n = actx.sampleRate * dur, buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, kind === 'tick' ? 3 : 6);
      const src = actx.createBufferSource(), f = actx.createBiquadFilter(), gn = actx.createGain();
      f.type = kind === 'tick' ? 'highpass' : 'lowpass'; f.frequency.value = kind === 'tick' ? 1800 : 1600; gn.gain.value = Math.min(1, 0.2 + vol);
      src.buffer = buf; src.connect(f); f.connect(gn); gn.connect(actx.destination); src.start();
    } catch (e) { }
  }

  // ---- 狀態 ----
  let game, rounds = [], meshes = new Map(), phase = 'idle', anim = null, seedBase = Date.now() % 100000;
  const isWarmup = () => rounds.length === 1;
  // 手上的片排在桌子外面：你在下面，電腦在上面
  const trayPos = (owner, i) => ({ x: (i - 1) * 6.5, y: owner === 0 ? -K.MAT - 4.5 : K.MAT + 4.5 });
  function layout(instant) {
    for (const owner of [0, 1]) K.hand(game, owner).forEach((p, i) => {
      const h = meshes.get(p.id), t = trayPos(owner, i);
      p._tray = t; if (instant || !h.userData.flying) h.position.copy(V(t.x, t.y, 0));
    });
    for (const p of K.table(game)) {
      const h = meshes.get(p.id);
      // 疊在別人上面的片墊高一點
      const under = K.table(game).find(q => q !== p && q.id < p.id && Math.hypot(q.x - p.x, q.y - p.y) < q.r + p.r - 0.3);
      h.position.copy(V(p.x, p.y, under ? meshes.get(under.id).userData.th + 0.1 : 0));
    }
    redraw();
  }
  function hud() {
    $('sMe').textContent = game.won[0].length; $('sCpu').textContent = game.won[1].length;
    $('round').textContent = `${isWarmup() ? '熱身局（不算）' : '正式局'}・剩 ${K.MAX_TURNS - game.turnCount} 彈`;
  }

  function startRound(starter) {
    game = K.newGame(seedBase + rounds.length, starter, POG_DESIGNS, lineups);
    rounds.push(game);
    for (const m of meshes.values()) scene.remove(m);
    meshes.clear();
    for (const p of game.pieces) meshes.set(p.id, makePiece(p));
    layout(true); hud();
    say(isWarmup() ? '先假後真：這局熱身，不算' : (starter === 0 ? '正式局！你先彈' : '正式局！電腦先彈'), 1800);
    nextTurn(1200);
  }
  function nextTurn(delay) {
    phase = 'wait';
    setTimeout(() => {
      if (game.turn === 0) { phase = 'aim'; $('tip').style.opacity = 0.9; handChoice(); redraw(); }
      else cpuTurn();
    }, delay);
  }
  let msgTimer;
  function say(t, ms) {
    const m = $('msg'); m.textContent = t; m.style.opacity = 1;
    clearTimeout(msgTimer); if (ms) msgTimer = setTimeout(() => m.style.opacity = 0, ms);
  }

  // ---- 操作：按住自己的片，往後拉，放開彈出去 ----
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let holdId = null, held = null, from = null, pull = { x: 0, y: 0 };
  // ---- 摳力條：手指往下摳的力氣，決定跳多高（0＝平射） ----
  let lift = 0.35;
  function showLift(v, cpu) {
    $('liftFill').style.height = Math.round(v * 100) + '%';
    $('liftFill').style.background = cpu ? 'linear-gradient(#8fd0ff,#2f7fd8)' : 'linear-gradient(#ffd84a,#ff6a3d)';
    $('liftVal').textContent = v < 0.15 ? '平射' : v < 0.45 ? '小跳' : v < 0.75 ? '中跳' : '高跳';
  }
  (function liftBar() {
    const bar = $('liftBar'); let id = null;
    const set = ev => { const r = bar.getBoundingClientRect(); lift = Math.max(0, Math.min(1, (r.bottom - ev.clientY) / r.height)); showLift(lift); };
    bar.addEventListener('pointerdown', ev => { if (phase === 'cpu' || phase === 'move') return; id = ev.pointerId; bar.setPointerCapture(id); set(ev); ev.stopPropagation(); });
    bar.addEventListener('pointermove', ev => { if (ev.pointerId === id) set(ev); });
    bar.addEventListener('pointerup', ev => { if (ev.pointerId === id) id = null; });
    showLift(lift);
  })();
  // ---- 手上選片（一次一片）：沒有片在場上時，左右滑挑一片 ----
  let pickIdx = 0;
  function handChoice() {
    if (K.active(game, 0)) { $('pick').style.display = 'none'; return null; }
    const h = K.hand(game, 0); if (!h.length) return null;
    pickIdx = (pickIdx + h.length) % h.length;
    const p = h[pickIdx], f = K.launchSpot(game, 0, p);
    layout(true);
    meshes.get(p.id).position.copy(V(f.x, f.y, 0));
    const k = K.KINDS[p.kind];
    $('pickName').textContent = `${p.card ? Collect.byId[p.card].name + '・' : ''}${k.name}（${pickIdx + 1}/${h.length}）`;
    $('pickNote').textContent = k.note;
    $('pick').style.display = phase === 'aim' ? 'flex' : 'none';
    redraw();
    return p;
  }
  $('pickL').onclick = () => { pickIdx--; handChoice(); };
  $('pickR').onclick = () => { pickIdx++; handChoice(); };
  let swipe = null;
  const PULL_K = 4.2;                       // 拉 1 公分＝每秒 4.2 公分的速度
  function toTable(ev) {
    const r = canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const hit = new THREE.Vector3(); if (!ray.ray.intersectPlane(plane, hit)) return null;
    return { x: hit.x, y: -hit.z };
  }
  function pickAt(pt) {
    let best = null, bd = 1e9;
    const choice = K.active(game, 0) ? null : K.hand(game, 0)[pickIdx];
    for (const p of game.pieces) {
      if (p.owner !== 0) continue;
      if (!p.onTable && !K.active(game, 0)) {              // 點手上其他片＝選它
        if (p !== choice && Math.hypot(p._tray.x - pt.x, p._tray.y - pt.y) < p.r + 1.5) { pickIdx = K.hand(game, 0).indexOf(p); handChoice(); return 'picked'; }
      }
      if (!K.playable(game, 0).includes(p) || (!p.onTable && p !== choice)) continue;
      const pos = p.onTable ? p : K.launchSpot(game, 0, p);
      const d = Math.hypot(pos.x - pt.x, pos.y - pt.y);
      if (d < p.r + 2.2 && d < bd) { best = p; bd = d; }
    }
    return best;
  }
  function velocity() {
    const len = Math.hypot(pull.x, pull.y);
    const v = Math.min(K.MAX_SPEED, len * PULL_K);
    return len < 0.8 ? null : { vx: pull.x / len * v, vy: pull.y / len * v, v };
  }
  function showAim(f, vel) {
    if (!vel) { aimLine.visible = stopDot.visible = false; return; }
    const ux = vel.vx / vel.v, uy = vel.vy / vel.v, len = Math.max(1, vel.v / K.MAX_SPEED * 9);
    aimLine.visible = true; aimLine.scale.z = len;
    aimLine.position.copy(V(f.x, f.y, 0.5));
    aimLine.rotation.y = Math.atan2(-ux, uy);
    aimMat.color.set(vel.v > K.MAX_SPEED * 0.9 ? '#ff6a3d' : '#ffffff');
    // 不畫預計停的點：真的玩時也不知道會跳到哪（機車人：太容易）
  }
  function clearAim() { aimLine.visible = stopDot.visible = pickRing.visible = false; redraw(); }
  canvas.addEventListener('pointerdown', ev => {
    if (phase !== 'aim' || holdId !== null) return;
    const pt = toTable(ev); if (!pt) return;
    const p = pickAt(pt);
    if (p === 'picked') return;
    if (!p) {                                                     // 在空白處左右滑＝換手上的片
      if (!K.active(game, 0)) { swipe = { id: ev.pointerId, x: ev.clientX }; return; }
      say('按住你場上的那片，往後拉', 1500); return;
    }
    holdId = ev.pointerId; held = p;
    from = p.onTable ? { x: p.x, y: p.y } : K.launchSpot(game, 0, p);
    if (!p.onTable) meshes.get(p.id).position.copy(V(from.x, from.y, 0));
    pull = { x: 0, y: 0 };
    pickRing.visible = true; pickRing.position.copy(V(from.x, from.y, 0.05));
    $('tip').style.opacity = 0; $('pick').style.display = 'none';
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { }
    redraw();
  });
  canvas.addEventListener('pointerup', ev => {
    if (!swipe || ev.pointerId !== swipe.id) return;
    const dx = ev.clientX - swipe.x; swipe = null;
    if (Math.abs(dx) > 30) { pickIdx += dx < 0 ? 1 : -1; handChoice(); }
  });
  canvas.addEventListener('pointermove', ev => {
    if (ev.pointerId !== holdId) return;
    const pt = toTable(ev); if (!pt) return;
    pull = { x: from.x - pt.x, y: from.y - pt.y };
    showAim(from, velocity()); redraw();
  });
  function cancelAim() {
    if (holdId === null) return;
    holdId = null; clearAim();
    held = null;
    if (phase === 'aim') { $('tip').style.opacity = 0.9; handChoice(); }
  }
  canvas.addEventListener('pointerup', ev => {
    if (ev.pointerId !== holdId || phase !== 'aim') return;
    const pt = toTable(ev); if (pt) pull = { x: from.x - pt.x, y: from.y - pt.y };
    const vel = velocity(), p = held;
    holdId = null; held = null; clearAim();
    if (!vel) { $('tip').style.opacity = 0.9; handChoice(); return; }
    doFlick(p.id, vel.vx, vel.vy, lift);
  });
  canvas.addEventListener('pointercancel', ev => { if (ev.pointerId === holdId) cancelAim(); });
  canvas.addEventListener('lostpointercapture', ev => { if (ev.pointerId === holdId) cancelAim(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAim(); });

  // ---- 電腦 ----
  function cpuTurn() {
    phase = 'cpu';
    const c = K.aiChoose(game, null, match ? match.skill : 0.4);
    const p = game.pieces.find(q => q.id === c.id);
    const f = p.onTable ? { x: p.x, y: p.y } : K.launchSpot(game, 1, p);
    if (!p.onTable) meshes.get(p.id).position.copy(V(f.x, f.y, 0));
    const v = Math.hypot(c.vx, c.vy), t0 = performance.now();
    pickRing.visible = true; pickRing.position.copy(V(f.x, f.y, 0.05));
    anim = now => {                                  // 電腦也看得到它在拉
      const k = Math.min(1, (now - t0) / 800);
      showAim(f, { vx: c.vx / v * v * k, vy: c.vy / v * v * k, v: Math.max(0.01, v * k) });
      showLift(c.lift * k, true);
      if (k >= 1) { anim = null; setTimeout(() => { clearAim(); showLift(lift); doFlick(c.id, c.vx, c.vy, c.lift); }, 300); }
    };
  }

  // ---- 彈出去 ----
  // 落地揚起的一圈灰塵
  const dustMat = new THREE.MeshBasicMaterial({ color: '#f3e2c4', transparent: true, opacity: 0 });
  const dust = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.2, 40), dustMat);
  dust.rotation.x = -Math.PI / 2; dust.visible = false; scene.add(dust);

  function doFlick(id, vx, vy, lf) {
    phase = 'move';
    $('tip').style.opacity = 0; $('pick').style.display = 'none';
    const res = K.flick(game, id, vx, vy, lf);
    // 時間軸：空中的格子慢放（看得到跳），滑行的格子正常偏慢
    const F = res.frames, AIR = 1000 / 60 / 0.22, SLIDE = 1000 / 60 / 0.6;
    const air = F.map(fr => { const m = fr.find(q => q.id === res.pieceId); return !!(m && m.z > 0); });
    const at = [0]; for (let i = 1; i < F.length; i++) at.push(at[i - 1] + (air[i - 1] || air[i] ? AIR : SLIDE));
    const landIdx = air.lastIndexOf(true) + 1;
    const frameOf = t => Math.round(t / (2 / 120));            // 模擬時間 → 第幾格（每兩步存一格）
    const evs = res.events.map(e => Object.assign({ at: at[Math.min(F.length - 1, frameOf(e.t))] }, e));
    // 飛行方向，用來決定在空中往哪邊翻
    const f0 = F[0].find(q => q.id === res.pieceId), f1 = F[Math.min(F.length - 1, Math.max(1, landIdx))].find(q => q.id === res.pieceId) || f0;
    let ux = f1.x - f0.x, uy = f1.y - f0.y; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const tiltAxis = new THREE.Vector3(-uy, 0, -ux).normalize(), up = new THREE.Vector3(0, 1, 0);
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    const t0 = performance.now(), total = at[F.length - 1];
    let ev = 0;
    sound('tick', 0.4);
    anim = now => {
      const t = now - t0;
      let i = 0; while (i < F.length - 2 && at[i + 1] <= t) i++;
      const k = Math.min(1, (t - at[i]) / ((at[i + 1] - at[i]) || 1));
      const A = F[i], B = F[Math.min(F.length - 1, i + 1)];
      for (const a of A) {
        const h = meshes.get(a.id); if (!h) continue;
        const b = B.find(q => q.id === a.id) || a;
        const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k;
        let z = (a.z + (b.z - a.z) * k) * 1.2 + (a.top ? 1.1 : 0);
        h.quaternion.identity();
        if (a.id === res.pieceId) {
          const flyK = landIdx > 0 ? Math.min(1, t / at[landIdx]) : 1;
          if (flyK < 1) {                                       // 空中：前緣翹起、轉一圈
            qa.setFromAxisAngle(tiltAxis, -Math.sin(flyK * Math.PI) * 0.9);
            qb.setFromAxisAngle(up, flyK * Math.PI * 1.5);
            h.quaternion.multiplyQuaternions(qa, qb);
          } else {                                              // 落地後再小彈一下
            const s = (t - at[landIdx]) / 260;
            if (s < 1) z += Math.abs(Math.sin(s * Math.PI * 2)) * 0.9 * (1 - s);
          }
        }
        h.position.copy(V(x, y, z));
      }
      // 灰塵
      if (landIdx > 0 && t >= at[landIdx]) {
        const s = (t - at[landIdx]) / 380;
        if (s < 1) {
          const lp = F[landIdx].find(q => q.id === res.pieceId);
          if (lp) { dust.visible = true; dust.position.copy(V(lp.x, lp.y, 0.05)); dust.scale.setScalar(2.2 + s * 3); dustMat.opacity = 0.7 * (1 - s); }
        } else dust.visible = false;
      }
      while (ev < evs.length && evs[ev].at <= t) {
        const e = evs[ev++];
        if (e.type === 'bump') { sound('clack', Math.min(1, e.power / 30)); shake = Math.max(shake, Math.min(0.5, e.power / 60)); }
        if (e.type === 'land') { sound('clack', 0.7); shake = Math.max(shake, 0.25); }
        if (e.type === 'wall') { sound('tick', Math.min(1, e.power / 30)); shake = Math.max(shake, Math.min(0.35, e.power / 80)); }
      }
      if (t >= total) { dust.visible = false; anim = null; afterFlick(res); }
    };
  }

  function afterFlick(res) {
    const name = res.who === 0 ? '你' : '電腦';
    const mineGot = res.gained.filter(g => g.by === res.who).length, theyGot = res.gained.length - mineGot;
    let text;
    if (mineGot) { text = `${name}壓住了！收走 ${mineGot} 片`; sound('slap', 0.8); }
    else if (theyGot) text = `撞過去反被壓了 ${theyGot} 片`;
    else if (res.events.some(e => e.type === 'wall' && e.id === res.pieceId)) text = `${name}撞牆彈回來，沒壓到`;
    else if (res.events.some(e => e.type === 'slideoff')) text = `${name}爬上去了…又滑下來`;
    else if (res.events.some(e => e.type === 'bump')) text = `${name}撞開了，沒壓到`;
    else text = `${name}沒碰到`;
    say(text, 1500); hud();
    // 被收走的飛到贏家那邊、出界的回手上
    const t0 = performance.now();
    const fly = res.gained.map((g, i) => ({ h: meshes.get(g.id), from: meshes.get(g.id).position.clone(), to: V(10 + i * 2, g.by === 0 ? -K.MAT - 4.5 : K.MAT + 4.5, 0.6 + i * 0.5) }));
    for (const f of fly) f.h.userData.flying = true;
    anim = now => {
      const k = Math.min(1, (now - t0) / 600);
      for (const f of fly) { f.h.position.lerpVectors(f.from, f.to, k); f.h.position.y += Math.sin(k * Math.PI) * 4; }
      if (k < 1) return;
      anim = null;
      for (const g of res.gained) { scene.remove(meshes.get(g.id)); meshes.delete(g.id); }
      layout(false);
      if (!game.over) return nextTurn(900);
      setTimeout(endRound, 1300);
    };
  }

  function endRound() {
    const w = K.winner(game);
    if (isWarmup()) {
      const st = K.realStarter(game);
      say(`熱身結束（${w === 0 ? '你贏' : w === 1 ? '電腦贏' : '平手'}）。${st === 0 ? '你' : '電腦'}正式局先彈`, 2400);
      return setTimeout(() => startRound(st), 2600);
    }
    phase = 'end';
    $('endTitle').textContent = w === 0 ? '你贏了！' : w === 1 ? '電腦贏了' : '平手';
    $('endText').textContent = `正式局：你收走 ${game.won[0].length} 片，電腦收走 ${game.won[1].length} 片`;
    if (match) {                                     // 把結果交回收集本（只結算一次）
      const res = { id: match.id, wonByMe: game.won[0].map(p => p.card), wonByThem: game.won[1].map(p => p.card) };
      sessionStorage.setItem('pog-match-result', JSON.stringify(res));
      const nm = id => Collect.byId[id].name;
      $('endText').innerHTML = `贏到：${res.wonByMe.map(nm).join('、') || '沒有'}<br>輸掉：${res.wonByThem.map(nm).join('、') || '沒有'}`;
      $('again').textContent = '回收集本'; $('again').onclick = () => { location.href = 'album.html'; };
    }
    $('end').style.display = 'flex';
  }
  $('again').onclick = () => { $('end').style.display = 'none'; rounds = []; seedBase += 7; startRound(0); };

  // ---- 鏡頭：整圈和兩邊手上的片都看得到 ----
  let camScale = 1, shake = 0;
  const lookAt = new THREE.Vector3(0, 0, 0.5);
  function placeCamera(f) { camera.position.set(0, 34 * f, 20 * f); camera.lookAt(lookAt); camera.updateMatrixWorld(); }
  function fits(f) {
    placeCamera(f);
    const v = new THREE.Vector3();
    const pts = [];
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; pts.push([Math.cos(a) * (K.MAT + 0.5), Math.sin(a) * (K.MAT + 0.5)]); }
    pts.push([-9.5, -K.MAT - 7], [9.5, -K.MAT - 7], [-9.5, K.MAT + 7], [9.5, K.MAT + 7]);
    for (const [x, y] of pts) { v.copy(V(x, y, 0)).project(camera); if (Math.abs(v.x) > 0.97 || v.y > 0.86 || v.y < -0.82) return false; }
    return true;
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = 45; camera.updateProjectionMatrix();
    camScale = 0.6; while (!fits(camScale) && camScale < 5) camScale += 0.03;
    cancelAim(); redraw();
  }
  window.addEventListener('resize', resize); resize();

  function frame(now) {
    if (anim) anim(now);
    if (anim || holdId !== null || dirty > 0 || shake > 0) {
      placeCamera(camScale);
      if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.z += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - 0.03); }
      renderer.render(scene, camera);
      if (dirty > 0) dirty--;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  if (debug) window.__k = {
    get game() { return game; }, get phase() { return phase; },
    flick(id, vx, vy, lf) { if (phase !== 'aim' || holdId !== null) return false; doFlick(id, vx, vy, lf == null ? lift : lf); return true; },
    ai() { return K.aiChoose(game, null, 0.9); },
    setLift(v) { lift = v; showLift(v); },
    pick(i) { pickIdx = i; return handChoice(); },
    project(x, y) { const v = V(x, y, 0).project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; },
  };
  startRound(0);
})();
