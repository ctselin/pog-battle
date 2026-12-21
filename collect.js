// 收集模式的規則（純計算，瀏覽器和 node 測試共用）。
// 機車人的規則＋店長補的：選陣營或中壢；拿到的是另外兩個陣營混在一起的牌（選綠→白＋藍）；起手 20 張會重複；
// 收集本集滿自己陣營 10 人（中壢集滿 30 人得川普大片）；跟電腦對手各押 3 張對戰；3 張同一人換 1 張缺的；手上少於 3 張會補。
(function (root) {
  const FACTIONS = ['blue', 'green', 'white'];
  const FNAME = { blue: '藍', green: '綠', white: '白', zhongli: '中壢' };
  // 選這邊 → 拿到哪些陣營的牌：另外兩邊隨機混（機車人：選綠手上會隨機有白跟藍）；中壢三邊
  const HOLDS = { blue: ['green', 'white'], green: ['white', 'blue'], white: ['blue', 'green'], zhongli: ['blue', 'green', 'white'] };
  const poolOf = side => HOLDS[side].flatMap(ofFaction);
  const KINDS = ['round', 'octa', 'star'];
  // 30 位：代號（對應圖檔）、換字名、陣營。片形照順序輪流配，每人固定
  const ROSTER = [
    ['chiang', '蔣腕鞍', 'blue'], ['cheng', '鄭力聞', 'blue'], ['lu', '盧袖宴', 'blue'], ['hsieh', '謝隆界', 'blue'], ['li', '李似穿', 'blue'],
    ['chang', '張扇正', 'blue'], ['chiangcc', '江起晨', 'blue'], ['ko-ce', '柯智恩', 'blue'], ['han', '韓國愉', 'blue'], ['hou', '侯有怡', 'blue'],
    ['shen', '沈博陽', 'green'], ['lai', '賴青得', 'green'], ['ho', '何心淳', 'green'], ['cho', '卓容太', 'green'], ['su', '蘇悄惠', 'green'],
    ['chen-tf', '陳婷飛', 'green'], ['lai-jl', '賴睿龍', 'green'], ['hsiao', '蕭每勤', 'green'], ['chen-cm', '陳奇麥', 'green'], ['tsai', '蔡鷹聞', 'green'],
    ['ko', '柯聞喆', 'white'], ['huang-kc', '黃國菖', 'white'], ['chen-sh', '陳士宣', 'white'], ['huang-cy', '黃靜迎', 'white'], ['chang-ck', '張起凱', 'white'],
    ['kao', '高宏鞍', 'white'], ['chou', '周余休', 'white'], ['chiang-hs', '江河數', 'white'], ['huang-ss', '黃山山', 'white'], ['chen-ch', '陳置涵', 'white'],
  ].map(([id, name, faction], i) => ({ id, name, faction, kind: KINDS[i % 3] }));
  // 隱藏人物：集滿收集本才拿到，抽不到、發不到、不能押
  const HIDDEN = [
    { id: 'ma', name: '馬鷹久', faction: 'blue', kind: 'octa', hidden: true, for: 'blue' },
    { id: 'lee-th', name: '李燈揮', faction: 'green', kind: 'octa', hidden: true, for: 'green' },
    { id: 'chen-pc', name: '陳沛棋', faction: 'white', kind: 'octa', hidden: true, for: 'white' },
    { id: 'sun-ys', name: '鐵拳孫忠杉', faction: 'white', kind: 'octa', hidden: true, for: 'zhongli' },
  ];
  const byId = Object.fromEntries([...ROSTER, ...HIDDEN].map(p => [p.id, p]));
  const ofFaction = f => ROSTER.filter(p => p.faction === f);

  const PACK = 3;
  const START = 20, ZHONGLI_START = 30, RIVAL_START = 20, STAKE = 3, FLOOR = 3, SWAP = 5;   // 換卡：5 張同一人換 1 張（機車人：10 張太難）
  // 三個電腦對手：各自選了一個陣營，所以手上是那邊「拿到」的牌
  const RIVALS = [
    { id: 'r-blue', name: '阿明', skill: 0.35 },
    { id: 'r-green', name: '阿芳', skill: 0.45 },
    { id: 'r-white', name: '小傑', skill: 0.55 },
  ];
  // 對手選哪一邊不告訴玩家（不然玩家只押對手不要的牌）。開新檔時隨機決定，
  // 但一定不跟玩家同陣營，所以每個對手手上都有玩家要的人。
  function sideOf(s, rivalId) {
    if (!s.rivalSide) {
      const r = rng(s.seed * 7 + 3), opts = s.side === 'zhongli' ? FACTIONS.slice() : FACTIONS.filter(f => f !== s.side);
      for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
      s.rivalSide = {}; RIVALS.forEach((rv, i) => { s.rivalSide[rv.id] = opts[i % opts.length]; });
    }
    return s.rivalSide[rivalId];
  }

  function rng(seed) {
    let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
    const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    for (let i = 0; i < 8; i++) next();
    return next;
  }
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

  // 發牌：side 是選的陣營（或 zhongli），回傳 { 代號: 張數 }
  function deal(side, n, r) {
    const hand = {};
    const pools = side === 'zhongli' ? FACTIONS.map(ofFaction) : [poolOf(side)];
    for (let i = 0; i < n; i++) {
      const pool = side === 'zhongli' ? pools[i % 3] : pools[0];   // 中壢：三邊輪流，平均分配；其他：兩邊隨機混
      const p = pick(r, pool); hand[p.id] = (hand[p.id] || 0) + 1;
    }
    return hand;
  }
  const count = hand => Object.values(hand).reduce((a, b) => a + b, 0);
  const add = (hand, id, n) => { hand[id] = (hand[id] || 0) + (n == null ? 1 : n); if (hand[id] <= 0) delete hand[id]; };

  // 收集目標：自己陣營 10 人；中壢 30 人
  const targets = side => side === 'zhongli' ? ROSTER.map(p => p.id) : ofFaction(side).map(p => p.id);
  const missing = s => targets(s.side).filter(id => !s.album[id]);
  const done = s => missing(s).length === 0;

  function newSave(side, seed) {
    if (!(side in FNAME)) throw new Error('沒有這個陣營');
    const r = rng(seed);
    const s = { v: 1, side, seed, turn: 0, hand: deal(side, side === 'zhongli' ? ZHONGLI_START : START, r), album: {}, rivals: {}, log: [], reward: null, secret: null, grabbed: true };   // 射牌塔先拿掉（機車人：太爛），新檔不跳
    for (const rv of RIVALS) s.rivals[rv.id] = deal(sideOf(s, rv.id), RIVAL_START, r);
    paste(s);
    return s;
  }
  // 拿到自己要收集的人：第一張自動貼進收集本（貼了就不會再輸掉）
  function paste(s) {
    const got = [];
    for (const id of targets(s.side)) if (!s.album[id] && s.hand[id]) { s.album[id] = true; add(s.hand, id, -1); got.push(id); }
    if (!s.secret && done(s)) { s.secret = HIDDEN.find(h => h.for === s.side).id; s.reward = s.secret; }
    return got;
  }

  // 暗押：雙方各自蓋 3 張，同時翻開。電腦不看玩家押什麼。
  // 電腦對手押哪 3 張：手上有玩家缺的就至少押 1 張（不然永遠贏不到），其他押重複最多的
  // 暗押：電腦只看自己手上，不知道玩家要集誰。從手上隨機抽，重複越多的越容易押出去。
  function rivalStake(s, rivalId, r) {
    const h = { ...s.rivals[rivalId] }, out = [];
    while (out.length < STAKE && count(h) > 0) {
      const ids = Object.keys(h).filter(id => h[id] > 0).sort();
      const w = ids.map(id => h[id] * h[id]), tot = w.reduce((a, b) => a + b, 0);
      let x = r() * tot, k = 0; while (x >= w[k]) x -= w[k++];
      out.push(ids[k]); add(h, ids[k], -1);
    }
    return out;
  }
  // 玩家押的 3 張要真的在手上
  function validStake(s, ids) {
    if (!Array.isArray(ids) || ids.length !== Math.min(STAKE, count(s.hand))) return false;
    const h = { ...s.hand };
    for (const id of ids) { if (!h[id]) return false; add(h, id, -1); }
    return true;
  }

  // 對戰結算：mine/theirs 是押的代號；wonByMe/wonByThem 是被對方收走的代號
  // winner：0＝玩家贏、1＝對手贏、null＝平手。贏的人抽一包卡包（PACK 張，30 人隨機；你贏的那包至少一張是你這邊的人）
  function settle(s, rivalId, mine, theirs, wonByMe, wonByThem, winner) {
    const rh = s.rivals[rivalId];
    const take = (list, from, want) => { const left = [...list]; for (const id of want) { const i = left.indexOf(id); if (i < 0) throw new Error('結算的牌不在押注裡：' + id); left.splice(i, 1); } return left; };
    take(theirs, rh, wonByMe); take(mine, s.hand, wonByThem);
    for (const id of wonByMe) { add(rh, id, -1); add(s.hand, id, 1); }
    for (const id of wonByThem) { add(s.hand, id, -1); add(rh, id, 1); }
    const r = rng(s.seed * 31 + ++s.turn);
    const pack = [];
    const sure = Math.floor(r() * PACK);   // 你贏的卡包：其中一張保證是你這邊的人（機車人：不然很悶）
    const mineIds = targets(s.side);
    if (winner === 0 || winner === 1) for (let i = 0; i < PACK; i++) {
      const id = winner === 0 && i === sure ? mineIds[Math.floor(r() * mineIds.length)] : ROSTER[Math.floor(r() * ROSTER.length)].id;
      if (winner === 0) { add(s.hand, id, 1); pack.push(id); } else add(rh, id, 1);
    }
    const pasted = paste(s);
    // 保底：玩家手上少於 3 張補到 3 張；對手少於 6 張補到 10 張
    let gift = 0;
    while (count(s.hand) < FLOOR) { const p = pick(r, poolOf(s.side)); add(s.hand, p.id); gift++; }
    if (count(rh) < 6) { const d = deal(sideOf(s, rivalId), 10 - count(rh), r); for (const id in d) add(rh, id, d[id]); }
    pasted.push(...paste(s));
    s.log.unshift({ t: s.turn, rival: rivalId, won: wonByMe, lost: wonByThem, pasted, gift, pack, winner });
    s.log.length = Math.min(s.log.length, 30);
    return { pasted, gift, pack, winner, reward: s.reward };
  }

  // 搶牌堆：開檔先搶一次。桌上 GRAB 張別邊的人（中壢三邊都有），拍 3 下，翻的都歸你
  const GRAB = 40, GRAB_TURNS = 3;   // 射牌塔：40 張紙尪仔標疊成塔，射 3 次
  function grabPile(s, r) {
    const pool = poolOf(s.side), out = [];
    for (let i = 0; i < GRAB; i++) out.push(s.side === 'zhongli' ? pick(r, ofFaction(FACTIONS[i % 3])).id : pick(r, pool).id);
    return out;
  }
  function grabDone(s, pile, got) {
    if (s.grabbed) throw new Error('已經搶過了');
    const left = [...pile];
    for (const id of got) { const i = left.indexOf(id); if (i < 0) throw new Error('不在牌堆裡：' + id); left.splice(i, 1); }
    for (const id of got) add(s.hand, id, 1);
    s.grabbed = true;
    return paste(s);
  }

  // 換卡：10 張同一個人 → 換 1 張收集本缺的
  function swap(s, giveId, wantId) {
    if ((s.hand[giveId] || 0) < SWAP) throw new Error('要 10 張同一個人才能換');
    if (!missing(s).includes(wantId)) throw new Error('只能換收集本缺的人');
    add(s.hand, giveId, -SWAP); add(s.hand, wantId, 1);
    return paste(s);
  }

  const api = { FACTIONS, FNAME, HOLDS, poolOf, ROSTER, HIDDEN, RIVALS, sideOf, PACK, GRAB, GRAB_TURNS, grabPile, grabDone, START, STAKE, FLOOR, SWAP, byId, ofFaction, rng, deal, count, targets, missing, done, newSave, paste, rivalStake, validStake, settle, swap };
  if (typeof module !== 'undefined') module.exports = api; else root.Collect = api;
})(this);
