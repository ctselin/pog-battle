// K片：用手指把自己的 K 片彈出去，停下來壓住對方的 K 片就贏走。
// 純計算（瀏覽器和 node 測試共用）。單位公分、秒；桌面 x 右、y 往畫面上方。
(function (root) {
  const MAT = 15;            // 桌面半徑，滑出去算出界，回到手上
  const FRICTION = 60;       // 在桌上滑的減速度
  const MAX_SPEED = 75;      // 彈得最快
  const DT = 1 / 120;
  const MAX_TURNS = 20;      // 一局兩人合計最多幾彈
  const COVER = 0.45;        // 重疊超過小的那片半徑的幾成，算「壓住」
  const RIDE_BASE = 26;      // 撞上去時超過這個速度才滑得上去（再乘厚薄、除以翹度）

  // 三種 K 片，兩邊一樣。強項和代價都有。
  const KINDS = {
    round: { name: '圓片', shape: 'round', r: 2.6, mass: 1.0, thick: 1.0, curl: 1.0, note: '普通，最好控制' },
    octa:  { name: '厚八角', shape: 'octa', r: 2.8, mass: 1.5, thick: 1.3, curl: 0.85, note: '很難被壓，撞人很痛；自己較難爬上別人' },
    star:  { name: '烤翹星', shape: 'star', r: 2.4, mass: 0.75, thick: 0.85, curl: 1.6, note: '很會爬上別人；輕，容易被撞走、被壓' },
  };
  const LINEUP = ['round', 'octa', 'star'];

  function rng(seed) {
    let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    for (let i = 0; i < 8; i++) next();
    return next;
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }

  // 每人的發射點：你在下面，電腦在上面
  const HOME = [{ x: 0, y: -MAT + 3.5 }, { x: 0, y: MAT - 3.5 }];

  // 開局：雙方各 3 片在手上。後手先放一片在中間當「底」，先手開始彈。
  function newGame(seed, starter, designs) {
    starter = starter || 0;
    const pieces = [];
    let id = 0;
    for (const owner of [0, 1]) for (const k of LINEUP) {
      pieces.push(Object.assign({ id: id++, owner, kind: k, x: 0, y: 0, vx: 0, vy: 0, onTable: false, design: designs ? designs[owner] : owner }, KINDS[k]));
    }
    const base = pieces.find(p => p.owner === 1 - starter && p.kind === 'round');
    base.onTable = true; base.x = 0; base.y = 0;
    return { seed, r: rng(seed), pieces, turn: starter, turnCount: 0, won: [[], []], over: false };
  }

  const hand = (g, who) => g.pieces.filter(p => p.owner === who && !p.onTable);
  const table = g => g.pieces.filter(p => p.onTable);
  const mine = (g, who) => g.pieces.filter(p => p.owner === who);

  // 從手上拿一片放到發射點（發射點有人就往旁邊挪）
  function launchSpot(g, who, piece) {
    const h = HOME[who];
    for (let k = 0; k < 9; k++) {
      const x = h.x + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 3 : 0), y = h.y;
      if (table(g).every(q => q === piece || Math.hypot(q.x - x, q.y - y) > q.r + piece.r)) return { x, y };
    }
    return { x: h.x, y: h.y };
  }

  // 彈出去：piece 是自己的（手上或桌上），v 是初速度（向量）。回傳動畫用的軌跡和結果，並改變狀態。
  function flick(g, pieceId, vx, vy) {
    const who = g.turn;
    const p = g.pieces.find(q => q.id === pieceId);
    if (!p || p.owner !== who || g.over) throw new Error('不能彈這片');
    if (!p.onTable) { Object.assign(p, launchSpot(g, who, p)); p.onTable = true; }
    const sp = Math.hypot(vx, vy);
    if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }
    p.vx = vx; p.vy = vy;
    const riding = new Map();          // 正在「爬上去」的兩片，不互撞：key → 在上面那片的 id
    const frames = [];
    const events = [];
    const live = () => table(g);
    for (let step = 0; step < 120 * 8; step++) {
      let moving = false;
      for (const a of live()) {
        const s = Math.hypot(a.vx, a.vy);
        if (s === 0) continue;
        moving = true;
        const ns = Math.max(0, s - FRICTION * DT);
        a.vx *= ns / s; a.vy *= ns / s;
        a.x += a.vx * DT; a.y += a.vy * DT;
      }
      // 碰撞
      const L = live();
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j], key = Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id);
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
        if (d >= min) { if (riding.has(key) && step > 0) riding.delete(key); continue; }
        if (riding.has(key)) continue;
        const nx = dx / (d || 1e-6), ny = dy / (d || 1e-6);
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;   // 互相靠近的速度
        if (rel <= 0) continue;
        // 跑得快的那片爬到慢的上面：速度要夠，對方越厚越難，自己越翹越容易
        const [mover, under] = Math.hypot(a.vx, a.vy) >= Math.hypot(b.vx, b.vy) ? [a, b] : [b, a];
        const need = RIDE_BASE * under.thick / mover.curl;
        if (Math.hypot(mover.vx, mover.vy) >= need && Math.hypot(under.vx, under.vy) < 1) {
          riding.set(key, mover.id); events.push({ t: step * DT, type: 'ride', id: mover.id, on: under.id });
          // 爬上去會被拖慢一點
          mover.vx *= 0.8; mover.vy *= 0.8;
          continue;
        }
        // 撞開（有點彈性）
        const e = 0.5, jimp = (1 + e) * rel / (1 / a.mass + 1 / b.mass);
        a.vx -= jimp / a.mass * nx; a.vy -= jimp / a.mass * ny;
        b.vx += jimp / b.mass * nx; b.vy += jimp / b.mass * ny;
        const push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        events.push({ t: step * DT, type: 'bump', a: a.id, b: b.id, power: rel });
      }
      if (step % 2 === 0) { const tops = new Set(riding.values()); frames.push(L.map(q => ({ id: q.id, x: q.x, y: q.y, top: tops.has(q.id) }))); }
      if (!moving) break;
    }
    for (const q of g.pieces) { q.vx = q.vy = 0; }

    // 出界的回到主人手上
    const out = [];
    for (const q of table(g)) if (Math.hypot(q.x, q.y) > MAT) { q.onTable = false; out.push(q.id); }

    // 結算「壓住」：剛彈的那片（和這一彈中爬上別人的）停在對方的片上面
    const gained = [];               // { id, by }：哪片被誰收走
    const toppers = new Set([p.id, ...events.filter(e => e.type === 'ride').map(e => e.id)]);
    for (const tid of toppers) {
      const t = g.pieces.find(q => q.id === tid);
      if (!t.onTable) continue;
      for (const u of table(g)) {
        if (u.owner === t.owner || u === t || u.captured) continue;
        const d = Math.hypot(u.x - t.x, u.y - t.y), overlap = t.r + u.r - d;
        if (overlap > COVER * Math.min(t.r, u.r) * 2) { u.captured = true; u.onTable = false; g.won[t.owner].push(u); gained.push({ id: u.id, by: t.owner }); }
      }
    }
    // 被收走的片不屬於任何人了
    g.pieces = g.pieces.filter(q => !q.captured);

    g.turnCount++;
    const alive = w => mine(g, w).length;
    if (alive(0) === 0 || alive(1) === 0 || g.turnCount >= MAX_TURNS) g.over = true;
    else g.turn = 1 - who;
    return { who, pieceId: p.id, frames, events, gained, out };
  }

  function winner(g) {
    const a = g.won[0].length, b = g.won[1].length;
    return a > b ? 0 : b > a ? 1 : -1;
  }

  // 不考慮碰撞時，這個初速會停在多遠
  const stopDist = v => v * v / (2 * FRICTION);

  // 電腦：挑一片對方的當目標，算好速度，帶一點誤差。skill 0~1
  function aiChoose(g, r, skill) {
    r = r || g.r; skill = skill == null ? 0.6 : skill;
    const who = g.turn, foes = table(g).filter(p => p.owner !== who);
    const own = mine(g, who);
    let best = null;
    for (const t of foes) for (const p of own) {
      const from = p.onTable ? p : launchSpot(g, who, p);
      const d = Math.hypot(t.x - from.x, t.y - from.y);
      // 路上有別的片擋著就扣分
      let blocked = 0;
      for (const q of table(g)) {
        if (q === t || q === p) continue;
        const ux = (t.x - from.x) / d, uy = (t.y - from.y) / d, s = (q.x - from.x) * ux + (q.y - from.y) * uy;
        if (s > 0 && s < d && Math.abs((q.x - from.x) * uy - (q.y - from.y) * ux) < q.r + p.r) blocked++;
      }
      const score = d + blocked * 12 + (p.onTable ? 0 : 2);
      if (!best || score < best.score) best = { score, p, t, from, d };
    }
    if (!best) {                                   // 桌上沒有對方的片：往中間彈一片當底，等對方來
      const p = own[0], from = p.onTable ? p : launchSpot(g, who, p);
      const d = Math.hypot(from.x, from.y), v = Math.sqrt(2 * FRICTION * d * 0.85);
      return { id: p.id, vx: -from.x / (d || 1) * v, vy: -from.y / (d || 1) * v };
    }
    const { p, t, from, d } = best;
    const need = RIDE_BASE * t.thick / p.curl;
    const contact = d - (p.r + t.r);
    // 撞上時的速度：爬上去後剛好停在對方正上方（爬上去會慢兩成），但至少要爬得上去
    const vc = Math.max(need + 2, Math.sqrt(2 * FRICTION * (p.r + t.r) * 0.75) / 0.8);
    let v = Math.sqrt(vc * vc + 2 * FRICTION * Math.max(0, contact));
    v *= 1 + gauss(r) * (0.22 - 0.2 * skill);
    const ang = Math.atan2(t.y - from.y, t.x - from.x) + gauss(r) * (0.12 - 0.11 * skill);
    return { id: p.id, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v };
  }

  // 先假後真：第一局熱身不算，第二局才算。熱身輸的人第二局先彈（平手由電腦先）。
  function realStarter(warmup) { const w = winner(warmup); return w === 0 ? 1 : 0; }

  const api = { MAT, FRICTION, MAX_SPEED, MAX_TURNS, COVER, RIDE_BASE, KINDS, LINEUP, HOME, rng, newGame, flick, winner, aiChoose, stopDist, launchSpot, realStarter, hand, table };
  if (typeof module !== 'undefined') module.exports = api; else root.KSim = api;
})(this);
