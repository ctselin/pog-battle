// 尪仔標對打：畫面、操作、電腦對手
(function () {
  const $ = id => document.getElementById(id);
  function fatal(text) {
    const m = $('msg'); m.innerHTML = text + '<br><button onclick="location.reload()" style="font:inherit;font-size:18px;margin-top:10px;padding:6px 18px;border-radius:10px;border:0;background:#ffd86b">重新載入</button>';
    m.style.opacity = 1; m.style.pointerEvents = 'auto'; $('tip').style.display = 'none';
  }
  if (!window.THREE) return fatal('畫面程式沒有載入<br>請確認網路後再試一次');
  const S = window.PogSim, R = S.R;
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
  // 收集模式：從收集本帶過來的對戰（雙方押的 3 張），一局定輸贏
  let match = null;
  try { if (/[?&]match/.test(location.search)) match = JSON.parse(sessionStorage.getItem('pog-match') || 'null'); } catch (e) { match = null; }
  // 搶牌堆：開檔第一次，桌上一疊別邊的人，你拍 3 下，翻的都歸你
  let grab = null;
  try { if (/[?&]grab/.test(location.search)) grab = JSON.parse(sessionStorage.getItem('pog-grab') || 'null'); } catch (e) { grab = null; }
  if (grab) match = { id: grab.id, ace: grab.ace, skill: 0.5, rival: '', mine: [], theirs: [] };
  if (!match && !debug) { location.replace('album.html'); return; }   // 不能直接玩，要從收集本挑對手

  // 只在畫面有變化時才重畫（省手機電）
  let dirty = 2;
  const redraw = () => { dirty = 2; };

  // 桌面座標 (x, y, 高度z) → three (x, z, -y)
  const V = (x, y, z) => new THREE.Vector3(x, z || 0, -y);

  // 燈光
  scene.add(new THREE.HemisphereLight('#fff6e8', '#5a4a3a', 0.5));
  const sun = new THREE.DirectionalLight('#fff', 0.6);
  sun.position.set(-12, 30, 10); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18 });
  scene.add(sun);

  // 地板：磨石子
  function terrazzo() {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#a39887'; g.fillRect(0, 0, 512, 512);
    const cols = ['#7d7566', '#cfc7b8', '#5c5850', '#9a7c68', '#dcd6cb', '#87908a'];
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = cols[i % cols.length]; g.beginPath();
      const x = Math.random() * 512, y = Math.random() * 512, r = 1 + Math.random() * (i % 7 === 0 ? 6 : 3);
      g.ellipse(x, y, r, r * (0.5 + Math.random() * 0.5), Math.random() * 3, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4);
    return t;
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshLambertMaterial({ map: terrazzo() }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  // 粉筆畫的圈
  const chalk = new THREE.Mesh(new THREE.RingGeometry(S.MAT + 0.6, S.MAT + 1, 96), new THREE.MeshBasicMaterial({ color: '#fdfdf6', transparent: true, opacity: 0.75 }));
  chalk.rotation.x = -Math.PI / 2; chalk.position.y = 0.02; scene.add(chalk);

  // 標的模型：同一種圖案共用材質，不會每局越積越多
  const backMat = new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(drawPogBack(256)) });
  const sideMat = new THREE.MeshLambertMaterial({ color: '#d9d2c2' });
  // 紙板尪仔標：邊緣是一圈圓鋸齒（像古早尪仔標的花邊）
  function scallopGeo(depth) {
    const shape = new THREE.Shape(), N = 28, STEPS = N * 8;
    for (let i = 0; i <= STEPS; i++) {
      const a = i / STEPS * Math.PI * 2, rr = R * (0.955 + 0.045 * Math.abs(Math.cos(a * N / 2)));
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      i ? shape.lineTo(x, y) : shape.moveTo(x, y);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
    // 正反兩面的貼圖座標換成 0~1；正反兩面分開材質（側邊 0、正面 1、背面 2）
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    const caps = geo.groups[0], half = caps.count / 2;
    for (let i = caps.start; i < caps.start + caps.count; i++) uv.setXY(i, (pos.getX(i) + R) / (2 * R), (pos.getY(i) + R) / (2 * R));
    const sides = geo.groups[1];
    geo.clearGroups();
    geo.addGroup(caps.start, half, 2);            // 底面＝背面
    geo.addGroup(caps.start + half, half, 1);     // 頂面＝正面
    geo.addGroup(sides.start, sides.count, 0);
    geo.rotateX(-Math.PI / 2); geo.translate(0, -depth / 2, 0);
    geo.computeVertexNormals();
    return geo;
  }
  const thinGeo = scallopGeo(0.16), thickGeo = scallopGeo(0.5);
  const FACE_TURN = 0;                 // 頭像正對玩家（原本轉了 90 度）
  const faceMats = new Map();
  function faceMat(design) {
    const key = design.key || design.name;
    if (!faceMats.has(key)) {
      let tex;
      const cv = drawPogFace(design, 256, () => { tex.needsUpdate = true; redraw(); });
      tex = new THREE.CanvasTexture(cv);
      faceMats.set(key, new THREE.MeshLambertMaterial({ map: tex }));
    }
    return faceMats.get(key);
  }
  function makePog(design, thick) {
    const mesh = new THREE.Mesh(thick ? thickGeo : thinGeo, [sideMat, faceMat(design), backMat]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    // 圓柱頂面貼圖預設轉了 90 度，先轉正；每張再稍微歪一點（放在內層，翻面時不會跳）
    mesh.rotation.y = FACE_TURN + (Math.random() - 0.5) * 0.6;
    const holder = new THREE.Group(); holder.add(mesh); scene.add(holder);
    return holder;
  }

  // 拍的那張王牌標
  const slammer = makePog(POG_SLAMMER, true);
  slammer.children[0].rotation.y = FACE_TURN;
  slammer.visible = false;
  // 王牌：玩家在收集本指定的那張；電腦用它手上最多的那張。沒有就用王牌標
  let myAce = match ? match.ace : null;
  if (!match) try { myAce = (JSON.parse(localStorage.getItem('pog-collect-v1') || 'null') || {}).ace || null; } catch (e) { }
  const aceOf = who => { const id = who === 0 ? myAce : match && match.rivalAce; return id && Collect.byId[id] ? id : null; };
  // 王牌一律金色：外框、底色、側邊都是金的
  const goldSide = new THREE.MeshPhongMaterial({ color: '#d4a017', specular: '#fff3b0', shininess: 90, emissive: '#3a2600' });
  // 拿王牌的手：圖上牌心在正中央、牌直徑佔圖 45%；捏著時用 hold，拍下去那一下換成 slap
  const handTex = { hold: new THREE.TextureLoader().load('art/hand-hold.png?v=1', redraw), slap: new THREE.TextureLoader().load('art/hand-slap.png?v=1', redraw) };
  const hand = new THREE.Mesh(new THREE.PlaneGeometry(R * 2 / 0.45, R * 2 / 0.45),
    new THREE.MeshLambertMaterial({ map: handTex.hold, transparent: true, alphaTest: 0.4, depthWrite: false }));
  hand.position.y = 0.32; hand.castShadow = true; hand.renderOrder = 5; slammer.add(hand);
  function handPose(who, kind) {
    hand.material.map = handTex[kind]; hand.material.needsUpdate = true;
    hand.rotation.set(-Math.PI / 2, 0, who === 1 ? Math.PI : 0);   // 你的手從右下伸進來；電腦的手從對面伸過來
  }
  function slamFace(who) {
    handPose(who, 'hold');
    const id = aceOf(who);
    const d = id ? Object.assign(cardDesign(id), { ring: '#c9940a', bg: '#ffe48a', name: cardDesign(id).name, key: 'ace-' + id }, aceImg(id) ? { img: aceImg(id) } : {}) : POG_SLAMMER;
    slammer.children[0].material[1] = faceMat(d);
    slammer.children[0].material[0] = goldSide;
  }
  if (window.speechSynthesis) speechSynthesis.getVoices();   // 先載入聲音，第一拍才不會用錯口音
  // 拍下去喊「去吧！○○○！」
  function shout(who) {
    const id = aceOf(who);
    if (!id || !window.speechSynthesis) return;
    const cp = (window.CATCH || {})[id];                     // 有口頭禪就喊口頭禪，沒有就喊「去吧！名字！」
    const u = new SpeechSynthesisUtterance(cp && cp.length ? cp[Math.floor(Math.random() * cp.length)] : `去吧！${Collect.byId[id].name}！`);
    u.lang = 'zh-TW'; u.rate = 1.15; u.pitch = who === 0 ? 1.2 : 0.8;
    const vs = speechSynthesis.getVoices(), tw = vs.filter(x => /zh[-_]TW/i.test(x.lang)), zh = tw.length ? tw : vs.filter(x => /^zh/i.test(x.lang));
    if (zh.length) u.voice = zh[who === 0 ? 0 : Math.min(1, zh.length - 1)];   // 你跟電腦不同聲音
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  const aimRing = new THREE.Mesh(new THREE.RingGeometry(R * 0.92, R * 1.05, 48), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.8 }));
  aimRing.rotation.x = -Math.PI / 2; aimRing.position.y = 0.05; aimRing.visible = false; scene.add(aimRing);

  // 聲音：啪
  let actx;
  function slap(vol) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const n = actx.sampleRate * 0.18, buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 6);
      const src = actx.createBufferSource(), f = actx.createBiquadFilter(), gn = actx.createGain();
      f.type = 'lowpass'; f.frequency.value = 2200; gn.gain.value = 0.4 + vol * 0.8;
      src.buffer = buf; src.connect(f); f.connect(gn); gn.connect(actx.destination); src.start();
    } catch (e) { }
  }

  // ---- 遊戲狀態 ----
  let rounds = [], game, meshes = new Map(), phase = 'idle', anim = null, seedBase = Date.now() % 100000;
  const score = [0, 0];

  function showRound() {
    const left = S.MAX_TURNS - game.turnCount;
    $('round').textContent = grab ? `搶牌堆・剩 ${game.maxTurns - game.turnCount} 拍` : `第 ${rounds.length} 局・剩 ${left} 拍`;
  }

  function startRound() {
    const idx = rounds.length;
    // 每片都是不同的政治人物（從畫好頭像的人裡隨機挑）
    const ids = HEADS_DONE.slice(); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    // 收集模式：你押的放單號（你的）、對方押的放雙號（電腦的），每片記得是哪張牌
    const designs = grab ? grab.pile.map(id => Object.assign(cardDesign(id), { card: id })) : match ? [0, 1, 2].flatMap(i => [match.mine[i], match.theirs[i]]).map(id => Object.assign(cardDesign(id), { card: id })) : ids.map(cardDesign);
    game = S.newGame(seedBase + idx, designs, idx % 2, grab ? { n: grab.pile.length, solo: true, maxTurns: Collect.GRAB_TURNS } : null);   // 第一局你先，第二局電腦先
    rounds.push(game);
    for (const m of meshes.values()) scene.remove(m);
    meshes.clear();
    for (const p of game.pogs) {
      const h = makePog(p.design);
      h.position.copy(V(p.x, p.y, 0.08));
      meshes.set(p.id, h);
    }
    showRound();
    say(grab ? '搶牌堆！拍 3 下，翻過來的都是你的' : idx === 0 ? '你先拍！' : '這局電腦先拍', 2000);
    redraw();
    nextTurn(700);
  }

  function nextTurn(delay) {
    phase = 'wait';
    setTimeout(() => {
      if (game.turn === 0) { phase = 'aim'; $('tip').style.opacity = 0.85; }
      else cpuTurn();
    }, delay);
  }

  let msgTimer;
  function say(t, ms) {
    const m = $('msg'); m.textContent = t; m.style.opacity = 1;
    clearTimeout(msgTimer); if (ms) msgTimer = setTimeout(() => m.style.opacity = 0, ms);
  }

  // ---- 操作：按住瞄準、放開拍 ----
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let holdId = null, holdStart = 0, shownPower = 0, aim = { x: 0, y: 0 };
  function toTable(ev) {
    const r = canvas.getBoundingClientRect();
    // 手指會擋住，瞄準點放在指尖上方；越靠近螢幕底部偏移越小，桌面最下面也按得到
    const lift = ev.pointerType === 'touch' ? Math.min(70, Math.max(0, (r.bottom - ev.clientY) * 0.6)) : 0;
    const p = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - lift - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(p, camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return aim;
    let x = hit.x, y = -hit.z; const m = Math.hypot(x, y), lim = S.LIMIT;
    if (m > lim) { x *= lim / m; y *= lim / m; }
    return { x, y };
  }
  function power(now) {                     // 三角波 0→1→0，週期 1.1 秒
    const t = ((now - holdStart) / 1100) % 1;
    return t < 0.5 ? t * 2 : 2 - t * 2;
  }
  function cancelAim() {                    // 觸控被打斷：收起王牌，回到可以重新瞄準
    if (holdId === null) return;
    holdId = null; $('power').style.opacity = 0;
    slammer.visible = false; aimRing.visible = false;
    if (phase === 'aim') $('tip').style.opacity = 0.85;
    redraw();
  }
  canvas.addEventListener('pointerdown', ev => {
    if (phase !== 'aim' || holdId !== null) return;     // 只認第一根手指
    holdId = ev.pointerId; holdStart = performance.now(); shownPower = 0; aim = toTable(ev);
    $('power').style.opacity = 1; $('tip').style.opacity = 0;
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { }
  });
  canvas.addEventListener('pointermove', ev => { if (ev.pointerId === holdId) aim = toTable(ev); });
  canvas.addEventListener('pointerup', ev => {
    if (ev.pointerId !== holdId || phase !== 'aim') return;
    aim = toTable(ev);
    holdId = null; $('power').style.opacity = 0;
    doStrike(aim, shownPower);                           // 用畫面上最後看到的力道
  });
  canvas.addEventListener('pointercancel', ev => { if (ev.pointerId === holdId) cancelAim(); });
  canvas.addEventListener('lostpointercapture', ev => { if (ev.pointerId === holdId) cancelAim(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAim(); });

  // ---- 電腦 ----
  function cpuTurn() {
    phase = 'cpu';
    const c = S.aiChoose(game, null, match ? match.skill : 0.55);
    slamFace(1);
    const from = { x: c.aim.x * 0.3, y: S.MAT + 4 };
    const t0 = performance.now();
    anim = now => {
      const k = Math.min(1, (now - t0) / 900), e = k * k * (3 - 2 * k);
      setSlammer(from.x + (c.aim.x - from.x) * e, from.y + (c.aim.y - from.y) * e, 2 + (slamHeight(c.power) - 2) * e);   // 電腦也看得出它要多大力
      if (k >= 1) { anim = null; setTimeout(() => doStrike(c.aim, c.power), 250); }
    };
  }

  const slamHeight = pw => 1 + pw * 7.5;               // 力道 → 王牌舉多高（小力貼近、大力舉很高）
  function setSlammer(x, y, z) {
    if (!slammer.visible) slamFace(game.turn);        // 拿起來那一刻就換成這回合的王牌（原本要打下去才換）
    slammer.visible = true; slammer.position.copy(V(x, y, z));
    aimRing.visible = true; aimRing.position.set(x, 0.05, -y);
  }

  // ---- 拍下去 ----
  function doStrike(a, pw) {
    phase = 'strike';
    const res = S.strike(game, a, pw);
    const who = game.turn;
    slamFace(who); shout(who);
    // 力道越大：先舉得越高、停一下，再越快越猛砸下去；力道小就近近的輕輕放下去
    if (!slammer.visible) setSlammer(a.x, a.y, slamHeight(pw));
    const z0 = slammer.position.y, zTop = slamHeight(pw) * 1.18 + 0.3;
    const lift = 70 + pw * 170, drop = 90 + pw * 130, t0 = performance.now() + lift;
    const longest = (Math.max(0.15, ...res.moves.map(m => m.t)) + S.SETTLE) * 1000 + 120;
    let hitDone = false;
    anim = now => {
      const ms = now - t0;
      if (ms < 0) {                                       // 舉高蓄勢
        const k = 1 + ms / lift, e = 1 - (1 - k) * (1 - k);
        setSlammer(a.x, a.y, z0 + (zTop - z0) * e);
        slammer.rotation.set(-0.35 * pw * e, 0, 0.12 * pw * e); return;
      }
      if (ms < drop) {                                    // 加速砸下去
        const k = ms / drop, e = k * k * k;
        setSlammer(a.x + (res.hit.x - a.x) * k, a.y + (res.hit.y - a.y) * k, zTop * (1 - e) + 0.25 * e);
        slammer.rotation.set(-0.35 * pw * (1 - k), 0, 0.12 * pw * (1 - k)); return;
      }
      if (!hitDone) { hitDone = true; slammer.rotation.set(0, 0, 0); handPose(who, 'slap'); slap(pw); shake = 0.15 + 0.6 * pw * pw; aimRing.visible = false; }
      const tau = (ms - drop) / 1000;
      for (const m of res.moves) {
        const h = meshes.get(m.id), p = S.poseAt(m, tau);
        h.position.copy(V(p.x, p.y, 0.08 + p.z));
        h.quaternion.setFromAxisAngle(new THREE.Vector3(-m.dir.y, 0, -m.dir.x).normalize(), p.angle);
      }
      if (ms > drop + longest) {
        anim = null;
        const gained = S.apply(game, res);
        afterStrike(who, gained, pw);
      }
    };
  }

  function afterStrike(who, gained, pw) {
    score[who] += gained.length;
    $('sMe').textContent = score[0]; $('sCpu').textContent = score[1];
    showRound();
    const name = who === 0 ? '你' : '電腦';
    if (gained.length) say(`${name}翻了 ${gained.length} 張！`, 1300);
    else say(pw < 0.3 ? `${name}拍太輕了` : pw > 0.9 ? `${name}拍太大力，沒翻` : `${name}沒翻到`, 1100);
    setTimeout(() => {
      slammer.visible = false;
      // 留下的標滑到推開後的位置；翻面的標飛到贏家那邊
      const t0 = performance.now();
      const stay = game.pogs.map(p => ({ h: meshes.get(p.id), from: meshes.get(p.id).position.clone(), q: meshes.get(p.id).quaternion.clone(), to: V(p.x, p.y, 0.08) }));
      const fly = gained.map((p, i) => ({ h: meshes.get(p.id), from: meshes.get(p.id).position.clone(), to: V((i - 1) * 3, who === 0 ? -S.MAT - 6 : S.MAT + 6, 0.08) }));
      const flat = new THREE.Quaternion();
      anim = now => {
        const k = Math.min(1, (now - t0) / 500);
        const k2 = Math.min(1, (now - t0) / 150);
        for (const s of stay) { s.h.position.lerpVectors(s.from, s.to, k2); s.h.quaternion.slerpQuaternions(s.q, flat, k2); }
        for (const f of fly) { f.h.position.lerpVectors(f.from, f.to, k); f.h.position.y += Math.sin(k * Math.PI) * 4; }
        if (k >= 1) {
          anim = null;
          for (const p of gained) { scene.remove(meshes.get(p.id)); meshes.delete(p.id); }
          redraw();
          if (!game.over) return nextTurn(200);
          const leftOver = game.pogs.length;
          const lead = leftOver ? `拍數用完，桌上剩 ${leftOver} 張不算分。` : '';
          if (!match && rounds.length < S.ROUNDS) { say(`${lead}第 ${rounds.length} 局結束`, 1800); return setTimeout(startRound, 2000); }
          if (lead) say(lead, 1600);
          setTimeout(endMatch, lead ? 1600 : 0);
        }
      };
    }, 600);
  }

  function endMatch() {
    phase = 'end';
    const w = S.matchWinner(rounds);
    $('endTitle').textContent = w === 0 ? '你贏了！' : w === 1 ? '電腦贏了' : '平手';
    $('endText').textContent = `你翻了 ${score[0]} 張，電腦翻了 ${score[1]} 張`;
    if (grab) {
      const got = rounds[0].won[0].map(p => p.design.card);
      sessionStorage.setItem('pog-grab-result', JSON.stringify({ id: grab.id, got }));
      $('endTitle').textContent = got.length ? `搶到 ${got.length} 張！` : '一張都沒翻到…';
      $('endText').innerHTML = got.map(id => Collect.byId[id].name).join('、') || '沒關係，去跟別人打拍翻贏回來';
      $('again').textContent = '回收集本'; $('again').onclick = () => { location.href = 'album.html'; };
      $('end').style.display = 'flex'; return;
    }
    if (match) {                                     // 交回收集本：你翻到對方的牌就贏走；翻到自己的就拿回來
      const g = rounds[0];
      // 誰翻得多誰贏（翻到自己的也算），贏的人回收集本抽一包卡包
      const winner = g.won[0].length > g.won[1].length ? 0 : g.won[0].length < g.won[1].length ? 1 : null;
      const res = { id: match.id, winner, wonByMe: g.won[0].filter(p => p.owner === 1).map(p => p.design.card), wonByThem: g.won[1].filter(p => p.owner === 0).map(p => p.design.card) };
      sessionStorage.setItem('pog-match-result', JSON.stringify(res));
      const nm = id => Collect.byId[id].name;
      $('endTitle').textContent = winner === 0 ? '你贏了！' : winner === 1 ? `${match.rival}贏了` : '平手';
      $('endText').innerHTML = `你翻了 ${g.won[0].length} 張，${match.rival}翻了 ${g.won[1].length} 張<br>贏到：${res.wonByMe.map(nm).join('、') || '沒有'}<br>輸掉：${res.wonByThem.map(nm).join('、') || '沒有'}<br>`
        + (winner === 0 ? '<b>🎁 回收集本拆卡包（3 張）！</b>' : winner === 1 ? `<small>${match.rival}抽走一包卡包</small>` : '<small>平手，沒有卡包</small>');
      $('again').textContent = '回收集本'; $('again').onclick = () => { location.href = 'album.html'; };
    }
    $('end').style.display = 'flex';
  }
  $('again').onclick = () => {
    $('end').style.display = 'none'; rounds = []; score[0] = score[1] = 0;
    $('sMe').textContent = 0; $('sCpu').textContent = 0; seedBase += 7; startRound();
  };

  // ---- 鏡頭：依螢幕大小拉遠拉近，讓整個圈和圈邊的標都看得到 ----
  let camScale = 1, shake = 0;
  const lookAt = new THREE.Vector3(0, 0, 1.5);
  function placeCamera(f, sx, sz) { camera.position.set(sx || 0, 31 * f, 23 * f + (sz || 0)); camera.lookAt(lookAt); camera.updateMatrixWorld(); }
  function fits(f) {
    placeCamera(f);
    const edge = S.MAT + R, v = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2;
      v.copy(V(Math.cos(a) * edge, Math.sin(a) * edge, 0)).project(camera);
      if (Math.abs(v.x) > 0.96 || v.y > 0.8 || v.y < -0.8) return false;   // 上面留給分數，下面留給力道條
    }
    return true;
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = 45; camera.updateProjectionMatrix();
    camScale = 0.6;
    while (!fits(camScale) && camScale < 4) camScale += 0.03;
    cancelAim();                                         // 轉向或縮放時，舊的瞄準點已不準
    redraw();
  }
  window.addEventListener('resize', resize); resize();

  // ---- 每一格 ----
  function frame(now) {
    if (anim) anim(now);
    if (holdId !== null) {
      shownPower = power(now);
      $('power').firstElementChild.style.width = (shownPower * 100).toFixed(1) + '%';
      setSlammer(aim.x, aim.y, slamHeight(shownPower));
      slammer.rotation.set(Math.sin(now / 60) * 0.04 * shownPower, 0, Math.cos(now / 70) * 0.04 * shownPower);   // 越用力手越抖
    }
    if (anim || holdId !== null || shake > 0 || dirty > 0) {
      const sx = shake ? (Math.random() - 0.5) * shake : 0, sz = shake ? (Math.random() - 0.5) * shake : 0;
      shake = Math.max(0, shake - 0.02);
      placeCamera(camScale, sx, sz);
      renderer.render(scene, camera);
      if (dirty > 0) dirty--;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // 測試用：網址加 ?debug 才有，且只能在輪到你瞄準時用，走的是跟手指一樣的路
  if (debug) window.__pog = {
    get game() { return game; }, get phase() { return phase; }, score,
    get camScale() { return camScale; },
    strike(a, p) { if (phase !== 'aim' || holdId !== null) return false; doStrike(a, p); return true; },
    project(x, y) { const v = V(x, y, 0).project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; },
  };
  startRound();
})();
