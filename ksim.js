// K片：用手指把自己的 K 片彈出去，停下來壓住對方的 K 片就贏走。
// 純計算（瀏覽器和 node 測試共用）。單位公分、秒；桌面 x 右、y 往畫面上方。
(function (root) {
  const MAT = 19;            // 場地半徑，外圍一圈牆，撞到會彈回來（機車人：範圍大一點，15→19）
  const WALL_E = 0.6;        // 撞牆反彈剩幾成
  const FRICTION = 60;       // 在桌上滑的減速度
  const MAX_SPEED = 75;      // 彈得最快
  const DT = 1 / 120;
  const MAX_TURNS = 20;      // 一局兩人合計最多幾彈
  const COVER = 0.55;        // （舊規則，留給檢查用）
  const NOISE = 2.0;          // 手抖、落地偏的整體倍數（有壓到就算，所以要更難停到對方身上）
  const REST = 0.9;          // 中心點落在對方片半徑的 9 成以內，站得住＝壓住
  const RIDE_BASE = 26;      // 撞上去時超過這個速度才滑得上去（再乘厚薄、除以翹度）
  // 兩個力氣合成拋物線：往前推（速度）＋手指往下摳（lift 0~1，讓片往上彈）
  //   摳得弱＝平射，貼著桌面滑，會撞到路上的片；摳得強＝高高跳起，飛過擋路的片，落地掉很多速度（比較好停在目標上）
  const DEFAULT_LIFT = 0.35;
  const JL = 1.6, HL = 0.3;   // 摳越大力：方向越歪、跳多遠越不準
  const HOP_T = (lift, k) => (0.02 + lift * 0.42) * k.curl;          // 空中幾秒（翹的跳比較久）
  const HOP_H = (lift, k) => 0.2 + lift * 7 * k.curl;               // 最高幾公分
  const LAND_KEEP = lift => 0.92 - 0.55 * lift;                     // 落地後剩幾成速度（越高越掉）

  // 三種 K 片，兩邊一樣。強項和代價都有。
  const KINDS = {
    round: { seat: 0.9, name: '圓片', shape: 'round', r: 2.6, mass: 1.0, thick: 1.0, curl: 1.0, wobble: 1.0, note: '普通，最好控制' },
    octa:  { seat: 0.8, name: '厚八角', shape: 'octa', r: 2.8, mass: 1.5, thick: 1.3, curl: 0.8, wobble: 0.8, note: '很難被壓，撞人很痛；跳得低，自己較難壓上別人' },
    star:  { seat: 1.08, name: '烤翹星', shape: 'star', r: 2.4, mass: 0.75, thick: 0.85, curl: 1.5, wobble: 1.4, note: '輕輕摳就跳很遠、能跳過擋路的片；但落點最不穩，又輕又容易被壓' },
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
  const HOME = [{ x: 0, y: -11.5 }, { x: 0, y: 11.5 }];   // 離中間的距離不變，場地變大是四周多出空間

  // 開局：雙方各 3 片在手上。後手先放一片在中間當「底」，先手開始彈。
  // lineups（可省略）：[[{kind, card, design}, …], […]]，收集模式用押上桌的牌
  function newGame(seed, starter, designs, lineups) {
    starter = starter || 0;
    const pieces = [];
    let id = 0;
    for (const owner of [0, 1]) {
      const list = lineups ? lineups[owner] : LINEUP.map(k => ({ kind: k }));
      for (const it of list) pieces.push(Object.assign({ id: id++, owner, kind: it.kind, card: it.card || null, x: 0, y: 0, vx: 0, vy: 0, onTable: false, design: it.design || (designs ? designs[owner] : owner) }, KINDS[it.kind]));
    }
    const base = pieces.find(p => p.owner === 1 - starter && p.kind === 'round') || pieces.find(p => p.owner === 1 - starter);
    base.onTable = true; base.x = 0; base.y = 0;
    return { seed, r: rng(seed), pieces, turn: starter, turnCount: 0, won: [[], []], over: false };
  }

  const hand = (g, who) => g.pieces.filter(p => p.owner === who && !p.onTable);
  const table = g => g.pieces.filter(p => p.onTable);
  const mine = (g, who) => g.pieces.filter(p => p.owner === who);
  // 一次一片：桌上有自己的片就只能彈那片；沒有（還沒出場、或被壓走）才從手上挑一片
  const active = (g, who) => g.pieces.find(p => p.owner === who && p.onTable) || null;
  const playable = (g, who) => { const a = active(g, who); return a ? [a] : hand(g, who); };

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
  function flick(g, pieceId, vx, vy, lift) {
    lift = lift == null ? DEFAULT_LIFT : Math.max(0, Math.min(1, lift));
    const who = g.turn;
    const p = g.pieces.find(q => q.id === pieceId);
    if (!p || p.owner !== who || g.over || !playable(g, who).includes(p)) throw new Error('不能彈這片');
    if (!p.onTable) { Object.assign(p, launchSpot(g, who, p)); p.onTable = true; }
    const sp = Math.hypot(vx, vy);
    if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }
    // 人手（指甲）摳出去的誤差：越大力、越翹，偏得越多
    const v0 = Math.hypot(vx, vy), noisy = g.noise !== false;
    const jitter = noisy ? gauss(g.r) * (0.03 + v0 * 0.0018) * (0.4 + JL * lift) * p.wobble * NOISE : 0;   // 摳越大力越不準
    const ca = Math.cos(jitter), sa = Math.sin(jitter);
    [vx, vy] = [vx * ca - vy * sa, vx * sa + vy * ca];
    const hopT = HOP_T(lift, p) * (noisy ? 1 + gauss(g.r) * (0.08 + HL * lift) * p.wobble * NOISE : 1);
    const hopH = HOP_H(lift, p);
    p.vx = vx; p.vy = vy;
    const riding = new Map();          // 正在「爬上去」的兩片，不互撞：key → 在上面那片的 id
    const frames = [];
    const events = [];
    const live = () => table(g);
    let airborne = true;
    for (let step = 0; step < 120 * 8; step++) {
      let moving = false;
      const t = step * DT;
      if (airborne && t >= hopT) {                     // 落地
        airborne = false;
        const keep = LAND_KEEP(lift) * (noisy ? 1 + gauss(g.r) * 0.14 * p.wobble * NOISE : 1);
        const bend = noisy ? gauss(g.r) * (0.05 + 0.15 * lift) * p.wobble * NOISE : 0, cb = Math.cos(bend), sb = Math.sin(bend);
        [p.vx, p.vy] = [(p.vx * cb - p.vy * sb) * keep, (p.vx * sb + p.vy * cb) * keep];
        events.push({ t, type: 'land', id: p.id });
        for (const q of live()) {                       // 直接落在別片上面
          if (q === p) continue;
          if (Math.hypot(q.x - p.x, q.y - p.y) < q.r + p.r - 0.3) {
            riding.set(Math.min(p.id, q.id) + '-' + Math.max(p.id, q.id), p.id);
            events.push({ t, type: 'ride', id: p.id, on: q.id });
          }
        }
      }
      for (const a of live()) {
        const s = Math.hypot(a.vx, a.vy);
        if (s === 0) continue;
        moving = true;
        // 在空中不減速；壓在別片上面時，對方越厚越滑、越容易滑下來
        let fr = FRICTION;
        if (a === p && airborne) fr = 0;
        else { for (const [k, top] of riding) if (top === a.id) { const u = g.pieces.find(q => q.id === +k.split('-').find(x => +x !== a.id)); if (u) fr = FRICTION / Math.pow(u.thick, 2.5); } }
        const ns = Math.max(0, s - fr * DT);
        a.vx *= ns / s; a.vy *= ns / s;
        a.x += a.vx * DT; a.y += a.vy * DT;
        // 撞牆彈回來
        const dc = Math.hypot(a.x, a.y), lim = MAT - a.r;
        if (dc > lim) {
          const nx = a.x / dc, ny = a.y / dc, vn = a.vx * nx + a.vy * ny;
          a.x = nx * lim; a.y = ny * lim;
          if (vn > 0) { a.vx -= (1 + WALL_E) * vn * nx; a.vy -= (1 + WALL_E) * vn * ny; events.push({ t: step * DT, type: 'wall', id: a.id, power: vn }); }
        }
      }
      // 碰撞
      const L = live();
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j], key = Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id);
        if (airborne && (a === p || b === p)) continue;  // 跳在空中，碰不到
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
        const e = 0.72, jimp = (1 + e) * rel / (1 / a.mass + 1 / b.mass);
        a.vx -= jimp / a.mass * nx; a.vy -= jimp / a.mass * ny;
        b.vx += jimp / b.mass * nx; b.vy += jimp / b.mass * ny;
        const push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        events.push({ t: step * DT, type: 'bump', a: a.id, b: b.id, power: rel });
      }
      if (step % 2 === 0) {
        const tops = new Set(riding.values());
        const k = t / hopT, z = airborne ? 4 * hopH * k * (1 - k) : 0;
        frames.push(L.map(q => ({ id: q.id, x: q.x, y: q.y, top: tops.has(q.id), z: q === p ? z : 0 })));
      }
      if (!moving && !airborne) break;
    }
    for (const q of g.pieces) { q.vx = q.vy = 0; }

    // 出界的回到主人手上
    const out = [];
    for (const q of table(g)) if (Math.hypot(q.x, q.y) > MAT) { q.onTable = false; out.push(q.id); }

    // 結算「壓住」：剛彈的那片（和這一彈中爬上別人的）停在對方的片上面。
    // 現實規則：停下來時壓在對方片上，壓到一點點也算
    const gained = [];               // { id, by }：哪片被誰收走
    const toppers = new Set([p.id, ...events.filter(e => e.type === 'ride').map(e => e.id)]);
    let slid = false;
    for (const tid of toppers) {
      const t = g.pieces.find(q => q.id === tid);
      if (!t.onTable) continue;
      for (const u of table(g)) {
        if (u === t || u.captured) continue;
        let dx = t.x - u.x, dy = t.y - u.y; const d = Math.hypot(dx, dy);
        if (d >= t.r + u.r) continue;                                  // 沒碰到
        if (u.owner !== t.owner) {                                      // 有壓到就算（現實規則）
          u.captured = true; u.onTable = false; g.won[t.owner].push(u); gained.push({ id: u.id, by: t.owner });
        }
      }
    }
    if (slid) {                                                         // 補幾格滑下來的畫面
      const last = frames[frames.length - 1];
      for (let i = 1; i <= 8; i++) {
        const k = i / 8;
        frames.push(last.map(f => { const q = g.pieces.find(x => x.id === f.id); return q ? { id: f.id, x: f.x + (q.x - f.x) * k, y: f.y + (q.y - f.y) * k, top: f.top && k < 0.5, z: 0 } : f; }));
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

  // 不考慮碰撞、不帶誤差時，這個初速會停在多遠（跳一段＋滑一段）
  function stopDist(v, k, lift) { k = k || KINDS.round; lift = lift == null ? DEFAULT_LIFT : lift; const vl = v * LAND_KEEP(lift); return v * HOP_T(lift, k) + vl * vl / (2 * FRICTION); }
  // 要停在 d 公分外（落在 target 上面時，會在上面滑得比較遠）
  function speedFor(d, k, target, lift) {
    let lo = 1, hi = MAX_SPEED;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; (stopDist(m, k, lift) < d ? lo = m : hi = m); }
    return lo;
  }

  // 電腦：挑一片對方的當目標，算好速度，帶一點誤差。skill 0~1
  function aiChoose(g, r, skill) {
    r = r || g.r; skill = skill == null ? 0.6 : skill;
    const who = g.turn, foes = table(g).filter(p => p.owner !== who);
    const own = playable(g, who);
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
      const score = d + blocked * 4 + (p.onTable ? 0 : 2);
      if (!best || score < best.score) best = { score, p, t, from, d, blocked };
    }
    if (!best) {                                   // 桌上沒有對方的片：往中間彈一片當底，等對方來
      const p = own[0], from = p.onTable ? p : launchSpot(g, who, p);
      const d = Math.hypot(from.x, from.y), v = Math.sqrt(2 * FRICTION * d * 0.85);
      return { id: p.id, vx: -from.x / (d || 1) * v, vy: -from.y / (d || 1) * v, lift: 0.2 };
    }
    const { p, t, from, d, blocked } = best;
    // 有片擋路就摳高跳過去；沒擋就中低摳力
    let lift = blocked ? 0.75 + r() * 0.2 : 0.2 + r() * 0.45;
    lift = Math.max(0, Math.min(1, lift + gauss(r) * (0.3 - 0.28 * skill)));
    let v = speedFor(d, p, t, lift);
    v *= 1 + gauss(r) * (0.5 - 0.47 * skill);
    const ang = Math.atan2(t.y - from.y, t.x - from.x) + gauss(r) * (0.22 - 0.21 * skill);
    return { id: p.id, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, lift };
  }

  // 先假後真：第一局熱身不算，第二局才算。熱身輸的人第二局先彈（平手由電腦先）。
  function realStarter(warmup) { const w = winner(warmup); return w === 0 ? 1 : 0; }

  const api = { MAT, FRICTION, MAX_SPEED, MAX_TURNS, COVER, REST, RIDE_BASE, KINDS, LINEUP, HOME, rng, newGame, flick, speedFor, HOP_T, HOP_H, LAND_KEEP, DEFAULT_LIFT, WALL_E, winner, aiChoose, stopDist, launchSpot, realStarter, hand, table, active, playable };
  if (typeof module !== 'undefined') module.exports = api; else root.KSim = api;
})(this);
