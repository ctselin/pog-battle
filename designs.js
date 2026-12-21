// 尪仔標圖案。img 有填就用圖檔（圓形頭像，正方形 PNG），沒有就畫暫代圖。
// 試玩版／朋友版才放真人頭像；公開版要換成原創圖案。
window.POG_DESIGNS = [
  { name: '賴青得', short: '賴', ring: '#e2462f', bg: '#fff2c9', ink: '#7a1d10', img: 'art/heads/lai.png', plastic: 'art/lai-plastic.png?v=1221054902' },
  { name: '蔡鷹聞', short: '蔡', ring: '#2f8f4e', bg: '#e6f7df', ink: '#174a28', img: 'art/tsai.png', plastic: 'art/tsai-plastic.png?v=1221054902' },
];
window.POG_SLAMMER = { name: '王牌標', short: '王', ring: '#222', bg: '#ffd86b', ink: '#3a2a10', img: '' };

// 畫一張標的正面（暫代圖或圖檔），回傳 canvas
window.drawPogFace = function (d, size, onImg) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), m = size / 2;
  const ring = () => {
    g.lineWidth = size * 0.07; g.strokeStyle = d.ring; g.beginPath(); g.arc(m, m, m - size * 0.04, 0, 7); g.stroke();
    g.lineWidth = size * 0.015; g.strokeStyle = '#fff'; g.beginPath(); g.arc(m, m, m - size * 0.09, 0, 7); g.stroke();
  };
  // 古早尪仔標四周的小白圈記號（愛心、剪刀石頭布、象棋字、生肖），每張隨機
  const SYMS = ['♥', '✌', '✊', '✋', '★', '士', '象', '車', '馬', '炮', '鼠', '牛', '虎', '兔', '龍'];
  const pick = [0, 1, 2, 3].map(() => SYMS[Math.floor(Math.random() * SYMS.length)]);
  const marks = () => {
    [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([dx, dy], i) => {
      if (dy === 1 && d.img) return;                      // 下面有名字帶，不放
      const x = m + dx * m * 0.7, y = m + dy * m * 0.7, r = size * 0.075;
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = /[♥]/.test(pick[i]) ? '#e0245e' : '#2a7de1';
      g.font = `900 ${size * 0.09}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(pick[i], x, y + size * 0.005);
    });
  };
  g.fillStyle = d.bg; g.fillRect(0, 0, size, size);
  // 放射線底紋，像古早尪仔標
  g.save(); g.translate(m, m); g.fillStyle = d.ring + '22';
  for (let i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.beginPath(); g.moveTo(0, 0); g.lineTo(m, -m * 0.12); g.lineTo(m, m * 0.12); g.fill(); }
  g.restore();
  g.fillStyle = d.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${size * 0.46}px "Microsoft JhengHei", "Noto Sans TC", serif`; g.fillText(d.short, m, m - size * 0.05);
  g.font = `700 ${size * 0.1}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`; g.fillText(d.name, m, m + size * 0.3);
  ring();
  if (d.img) {
    const im = new Image();
    im.onload = () => {
      // 重畫底，頭像放中間偏上，名字放在下方的色帶
      g.fillStyle = d.bg; g.fillRect(0, 0, size, size);
      g.save(); g.translate(m, m); g.fillStyle = d.ring + '22';
      for (let i = 0; i < 16; i++) { g.rotate(Math.PI / 8); g.beginPath(); g.moveTo(0, 0); g.lineTo(m, -m * 0.12); g.lineTo(m, m * 0.12); g.fill(); }
      g.restore();
      g.save(); g.beginPath(); g.arc(m, m, m - size * 0.07, 0, 7); g.clip();
      const s2 = size * 0.74; g.drawImage(im, m - s2 / 2, size * 0.08, s2, s2);
      g.fillStyle = d.ring; g.fillRect(0, size * 0.76, size, size * 0.14);
      g.fillStyle = '#fff'; g.font = `900 ${size * 0.1}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
      g.fillText(d.name, m, size * 0.835);
      g.restore(); ring(); marks(); onImg && onImg();
    };
    im.src = d.img;
  }
  return c;
};

// 王牌版頭像：戴皇冠（art/heads-ace/，程式把阿鐵畫的皇冠戴到頭頂）
window.aceImg = id => window.CARD_ART[id] && window.CARD_ART[id].img ? 'art/heads-ace/' + id + '.png?v=1221054902' : null;

// 背面：灰紙板加一點印刷
window.drawPogBack = function (size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), m = size / 2;
  g.fillStyle = '#b9b2a4'; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < .5 ? '#0000000d' : '#ffffff12'; g.fillRect(Math.random() * size, Math.random() * size, 2, 2); }
  g.strokeStyle = '#6d665a'; g.lineWidth = size * 0.02; g.beginPath(); g.arc(m, m, m * 0.8, 0, 7); g.stroke();
  g.fillStyle = '#6d665a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${size * 0.16}px "Microsoft JhengHei", serif`; g.fillText('尪仔標', m, m);
  return c;
};

// 收集模式：每張牌（政治人物）的圖。頭像畫好的才有圖，其他先用名字代替
window.CARD_ART = {
  lai: { plastic: 'art/lai-plastic.png?v=1221054902' },
  tsai: { plastic: 'art/tsai-plastic.png?v=1221054902' },
};
// 頭像畫好的人（art/heads/<代號>.png）；還沒畫的就印名字
window.HEADS_DONE = 'chiang cheng lu hsieh li chang chiangcc ko-ce han hou shen lai ho cho su chen-tf lai-jl hsiao chen-cm tsai ko huang-kc chen-sh huang-cy chang-ck kao chou chiang-hs huang-ss chen-ch'.split(' ');
for (const id of window.HEADS_DONE) (window.CARD_ART[id] = window.CARD_ART[id] || {}).img = 'art/heads/' + id + '.png?v=1221054902';
window.FACTION_COLOR = { blue: { ring: '#2f6fd8', bg: '#e3eeff', ink: '#14306b' }, green: { ring: '#2f8f4e', bg: '#e6f7df', ink: '#174a28' }, white: { ring: '#8a8f98', bg: '#f4f4f4', ink: '#33363b' } };
window.cardDesign = function (id) {
  const p = window.Collect.byId[id], c = window.FACTION_COLOR[p.faction], art = window.CARD_ART[id] || {};
  const gold = p.hidden ? { ring: '#d4a017', bg: '#fff4c2', ink: '#5a3d00' } : {};   // 隱藏人物：金框
  return Object.assign({ name: p.name, short: p.hidden ? p.name.slice(-3, -2) : p.name[0], label: true }, c, gold, art);
};
// 隱藏人物（集滿才拿到）：有頭像，但不放進隨機拍翻
for (const id of ['ma', 'lee-th', 'chen-pc', 'sun-ys']) (window.CARD_ART[id] = window.CARD_ART[id] || {}).img = 'art/heads/' + id + '.png?v=1221054902';
