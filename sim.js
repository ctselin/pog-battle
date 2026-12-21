// 尪仔標拍翻：規則與物理（純計算，瀏覽器和 node 測試共用）
// 單位：公分、秒。桌面座標 x 右、y 往畫面上方；z 是高度。
(function (root) {
  const R = 2.5;          // 標的半徑（直徑 5 公分）
  const G = 981;          // 重力
  const MAT = 13;         // 桌面可玩範圍半徑
  const PER_SIDE = 3;     // 每人出幾張
  const MAX_TURNS = 8;    // 兩人合計最多幾拍（機車人：16 拍太多，砍一半）

  function rng(seed) {     // 固定亂數，測試可重現
    let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    for (let i = 0; i < 8; i++) next();   // 小種子前幾個數太小，先丟掉
    return next;
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }

  // 開局：雙方各出 PER_SIDE 張，正面朝上散在中間
  // opts（可省略）：{ n: 幾張, solo: 只有玩家拍（搶牌堆）, maxTurns: 拍幾下 }
  function newGame(seed, designs, starter, opts) {
    opts = opts || {};
    const r = rng(seed);
    const n = opts.n || PER_SIDE * 2, spread = n > 6 ? 10 : 9;
    let pogs;
    for (let attempt = 0; attempt < 50; attempt++) {     // 擺不下就整盤重擺
      pogs = [];
      for (let i = 0; i < n; i++) {
        let x, y, ok, tries = 0;
        do {
          const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread;
          x = Math.cos(a) * d; y = Math.sin(a) * d;
          ok = pogs.every(p => Math.hypot(p.x - x, p.y - y) > R * 2.15);
        } while (!ok && ++tries < 100);
        if (!ok) break;
        pogs.push({ id: i, x, y, faceUp: true, owner: opts.solo ? 1 : i % 2, design: designs ? designs[i % designs.length] : i });
      }
      if (pogs.length === n) break;
    }
    return { seed, r, pogs, turn: opts.solo ? 0 : starter || 0, turnCount: 0, won: [[], []], over: false, log: [], solo: !!opts.solo, maxTurns: opts.maxTurns || MAX_TURNS };
  }

  // 一次拍擊對單張標的推力。d＝落點到標中心距離，p＝力道 0~1
  function impulse(d, p) {
    if (d < 0.6 * R) return 0;                          // 正中央：壓平，不會翻
    let hit = 0, air = 0;
    if (d < 2 * R) {                                    // 打到邊緣：蹺蹺板
      const t = (d - 1.5 * R) / (0.55 * R);
      hit = 1.15 * p * Math.exp(-t * t);
    }
    if (d >= 1.6 * R && d < 4.5 * R) {                  // 差一點沒打到：風壓掀起
      const t = Math.max(0, (d - 2 * R) / (2.5 * R));
      air = 0.85 * p * (1 - t) * (1 - t);
    }
    return Math.max(hit, air);
  }

  // 算出一次拍擊的結果（含動畫要用的軌跡參數），不改變狀態
  function strike(state, aim, power, r) {
    r = r || state.r;
    const spread = 0.25 + 1.1 * power;                   // 越用力越不準
    const hit = { x: aim.x + gauss(r) * spread * 0.6, y: aim.y + gauss(r) * spread * 0.6 };
    const moves = [];
    for (const p of state.pogs) {
      const dx = p.x - hit.x, dy = p.y - hit.y, d = Math.hypot(dx, dy) || 0.001;
      const I = impulse(d, power) * (0.85 + 0.3 * r());
      if (I < 0.05) continue;
      const vz = 160 * I, omega = 22 * I * (0.9 + 0.2 * r());
      const t = 2 * vz / G;
      const angle = omega * t;                           // 空中總共轉了幾度（弧度）
      const flips = Math.cos(angle) < 0;
      const ux = dx / d, uy = dy / d, slide = 3.2 * I * R * (0.7 + 0.6 * r());
      let tx = p.x + ux * slide, ty = p.y + uy * slide;
      const m = Math.hypot(tx, ty);
      if (m > MAT) { tx *= MAT / m; ty *= MAT / m; }
      moves.push({ id: p.id, from: { x: p.x, y: p.y }, to: { x: tx, y: ty }, dir: { x: ux, y: uy }, vz, omega, t, angle, flips });
    }
    return { hit, power, moves };
  }

  // 把拍擊結果套進遊戲狀態：翻面的被拍的人贏走
  function apply(state, res) {
    const who = state.turn, gained = [];
    for (const m of res.moves) {
      const p = state.pogs.find(q => q.id === m.id);
      p.x = m.to.x; p.y = m.to.y;
      if (m.flips) p.faceUp = !p.faceUp;
    }
    // 先收走翻面的，再把留下來太靠近的推開（不推出桌面）
    for (const p of state.pogs.filter(q => !q.faceUp)) { gained.push(p); state.won[who].push(p); }
    state.pogs = state.pogs.filter(q => q.faceUp);
    separate(state.pogs);
    state.log.push({ who, aim: res.hit, power: res.power, gained: gained.map(g => g.id) });
    state.turnCount++;
    if (state.pogs.length === 0 || state.turnCount >= (state.maxTurns || MAX_TURNS)) state.over = true;
    else if (!state.solo) state.turn = 1 - who;
    return gained;
  }

  const LIMIT = MAT + 1;                                 // 瞄準點最遠可以到哪（雙方一樣）
  function clampTo(p, lim) { const m = Math.hypot(p.x, p.y); if (m > lim) { p.x *= lim / m; p.y *= lim / m; } return p; }
  function separate(pogs) {
    for (let k = 0; k < 40; k++) {
      let moved = false;
      for (let i = 0; i < pogs.length; i++) for (let j = i + 1; j < pogs.length; j++) {
        const a = pogs[i], b = pogs[j];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= 2 * R + 0.01) continue;
        if (d < 1e-6) { dx = 1; dy = 0; d = 1e-6; }       // 完全重疊：往固定方向分開
        const push = (2 * R + 0.02 - d) / 2;
        a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
        clampTo(a, MAT); clampTo(b, MAT); moved = true;
      }
      if (!moved) break;
    }
  }

  // 一場比賽兩局，輪流先拍；兩局贏到的總數多的人贏
  const ROUNDS = 2;
  function matchWinner(rounds) {
    let a = 0, b = 0;
    for (const g of rounds) { a += g.won[0].length; b += g.won[1].length; }
    return a > b ? 0 : b > a ? 1 : -1;
  }

  function winner(state) {
    const a = state.won[0].length, b = state.won[1].length;
    return a > b ? 0 : b > a ? 1 : -1;
  }

  // 電腦：挑一張標，瞄它的邊緣，力道有誤差。skill 0~1
  function aiChoose(state, r, skill) {
    r = r || state.r; skill = skill == null ? 0.6 : skill;
    const p = state.pogs[Math.floor(r() * state.pogs.length)];
    let a = r() * Math.PI * 2;
    const d = 1.55 * R + gauss(r) * (1 - skill) * 1.5;
    for (let k = 0; k < 12 && Math.hypot(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d) > LIMIT; k++) a = r() * Math.PI * 2;
    const power = Math.min(1, Math.max(0.2, 0.72 + gauss(r) * (0.35 - 0.25 * skill)));
    return { aim: clampTo({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d }, LIMIT), power };
  }

  // 動畫用：某張標在拍擊後 tau 秒的位置和翻轉角
  // 落地後再用 SETTLE 秒倒平：翻面的躺成背面，沒翻的躺回正面
  const SETTLE = 0.18;
  function poseAt(m, tau) {
    const k = Math.min(1, tau / m.t);
    const ease = 1 - (1 - k) * (1 - k);
    const z = Math.max(0, m.vz * tau - G * tau * tau / 2);
    let ang = m.omega * Math.min(tau, m.t);
    if (tau > m.t) {
      const rest = Math.round(m.angle / Math.PI) * Math.PI, s = Math.min(1, (tau - m.t) / SETTLE);
      ang = m.angle + (rest - m.angle) * s * s;
    }
    return { x: m.from.x + (m.to.x - m.from.x) * ease, y: m.from.y + (m.to.y - m.from.y) * ease, z: z + R * Math.abs(Math.sin(ang)), angle: ang };
  }

  const api = { R, G, MAT, LIMIT, SETTLE, separate, PER_SIDE, MAX_TURNS, rng, ROUNDS, matchWinner, newGame, impulse, strike, apply, winner, aiChoose, poseAt };
  if (typeof module !== 'undefined') module.exports = api; else root.PogSim = api;
})(this);
