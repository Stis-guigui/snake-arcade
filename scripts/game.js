/* ============================================================
   SNAKE//EXE — scripts/game.js
   纯原生 Canvas 2D + WebAudio，零依赖、零构建。
   阅读顺序：常量 → DOM → 工具 → 音频 → 状态 → 规则 → 渲染 → 界面同步 → 输入 → 主循环
   ============================================================ */
(() => {
  'use strict';

  /* ============================================================
     一、常量
     ============================================================ */
  const COLS = 21;                 // 棋盘列数
  const ROWS = 21;                 // 棋盘行数
  const CELL = 32;                 // 每格逻辑像素
  const W = COLS * CELL;           // 棋盘逻辑宽 672
  const H = ROWS * CELL;           // 棋盘逻辑高 672

  const BASE_INTERVAL = 155;       // 第 1 关每步耗时（ms），越小越快
  const STEP_GAIN = 11;            // 每升 1 关缩短的步进耗时（ms）
  const MIN_INTERVAL = 68;         // 速度上限
  const EATEN_PER_LEVEL = 4;       // 每吃 4 个光点升 1 关
  const BONUS_EVERY = 4;           // 每吃 4 个普通光点，刷新一颗奖励光点
  const BONUS_TTL = 6500;          // 奖励光点存活时长（ms）
  const SCORE_FOOD = 10;           // 普通光点得分
  const SCORE_BONUS = 50;          // 奖励光点得分
  const SWIPE_MIN = 24;            // 触屏滑动判定的最小位移（px）

  const KEY_DIRS = {
    arrowup: { x: 0, y: -1 },
    w: { x: 0, y: -1 },
    arrowdown: { x: 0, y: 1 },
    s: { x: 0, y: 1 },
    arrowleft: { x: -1, y: 0 },
    a: { x: -1, y: 0 },
    arrowright: { x: 1, y: 0 },
    d: { x: 1, y: 0 },
  };

  const STORAGE = {
    best: 'snake-exe:best',
    muted: 'snake-exe:muted',
  };

  /* ============================================================
     二、DOM
     ============================================================ */
  const $ = (sel) => document.querySelector(sel);

  const canvas = $('#board');
  const ctx = canvas.getContext('2d');
  const screenEl = $('#screen');
  const overlay = $('#overlay');
  const dpad = $('#dpad');
  const live = $('#live');
  const overScore = $('#over-score');
  const overBadge = $('#over-badge');
  const btnPrimary = $('#btn-primary');
  const btnMute = $('#btn-mute');

  const hud = {
    score: $('#hud-score'),
    best: $('#hud-best'),
    level: $('#hud-level'),
    speed: $('#hud-speed'),
  };

  /* ============================================================
     三、工具
     ============================================================ */
  function readStore(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (err) {
      /* 隐私模式或禁用存储时静默失败，不影响游戏 */
    }
  }

  function pad(n, len) {
    return String(n).padStart(len, '0');
  }

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  /* 两个十六进制色之间插值，返回 rgb() 字符串 */
  function mixHex(a, b, t) {
    const A = hexToRgb(a);
    const B = hexToRgb(b);
    return (
      'rgb(' +
      Math.round(lerp(A[0], B[0], t)) + ', ' +
      Math.round(lerp(A[1], B[1], t)) + ', ' +
      Math.round(lerp(A[2], B[2], t)) + ')'
    );
  }

  /* 圆角矩形路径（优先用原生 roundRect，旧内核走手绘） */
  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    if (typeof c.roundRect === 'function') {
      c.roundRect(x, y, w, h, r);
      return;
    }
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /* ============================================================
     四、音频：WebAudio 实时合成，不加载任何音频文件
     ============================================================ */
  const audio = {
    ctx: null,
    muted: readStore(STORAGE.muted) === '1',

    /* 浏览器要求首次发声必须在用户手势里解锁 */
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },

    /* 单个合成音：频率 / 时长 / 波形 / 音量 / 滑音终点 / 延迟 */
    tone(freq, dur, opts) {
      if (this.muted || !this.ctx) return;
      const o = opts || {};
      const type = o.type || 'square';
      const gain = o.gain == null ? 0.05 : o.gain;
      const delay = o.delay || 0;
      const t0 = this.ctx.currentTime + delay;

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (o.slideTo) {
        osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
      }

      /* 指数包络：起音 12ms，随后自然衰减 */
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    },

    eat() {
      this.tone(620, 0.07, { gain: 0.045 });
      this.tone(930, 0.1, { gain: 0.04, delay: 0.055 });
    },

    bonus() {
      [660, 880, 1320].forEach((f, i) => {
        this.tone(f, 0.1, { type: 'triangle', gain: 0.055, delay: i * 0.06 });
      });
    },

    start() {
      this.tone(440, 0.09, { gain: 0.04 });
      this.tone(660, 0.14, { gain: 0.045, delay: 0.08 });
    },

    pause() {
      this.tone(330, 0.08, { gain: 0.035 });
    },

    die() {
      this.tone(240, 0.42, { type: 'sawtooth', gain: 0.07, slideTo: 62 });
      this.tone(120, 0.3, { type: 'square', gain: 0.04, slideTo: 50, delay: 0.08 });
    },
  };

  /* ============================================================
     五、状态
     ============================================================ */
  const game = {
    state: 'ready',      // ready | running | paused | over
    snake: [],           // 蛇身格子（索引 0 为头），逻辑位置
    prevSnake: [],       // 上一步的蛇身，用于插值渲染
    dir: { x: 1, y: 0 }, // 当前前进方向
    queue: [],           // 转向缓冲（最多 2 个），防止快速连按丢方向
    food: null,          // 普通光点 { x, y }
    bonus: null,         // 奖励光点 { x, y, ttl }
    score: 0,
    eaten: 0,
    best: 0,
    interval: BASE_INTERVAL,
    acc: 0,              // 步进累积时间（ms），acc / interval 即插值进度
    newBest: false,
    particles: [],
    floats: [],
  };

  game.best = Number(readStore(STORAGE.best)) || 0;

  let lastTs = 0;            // 上一帧时间戳
  let deathTimer = 0;        // 死亡后延迟弹出结算的定时器
  let swipeStart = null;     // 触屏滑动起点

  /* ============================================================
     六、规则
     ============================================================ */
  function levelOf(eaten) {
    return 1 + Math.floor(eaten / EATEN_PER_LEVEL);
  }

  function intervalOf(eaten) {
    return Math.max(MIN_INTERVAL, BASE_INTERVAL - (levelOf(eaten) - 1) * STEP_GAIN);
  }

  /* 收集所有被占用的格子（蛇身 + 光点），返回索引集合 */
  function occupiedSet() {
    const set = new Set();
    for (const s of game.snake) set.add(s.y * COLS + s.x);
    if (game.food) set.add(game.food.y * COLS + game.food.x);
    if (game.bonus) set.add(game.bonus.y * COLS + game.bonus.x);
    return set;
  }

  /* 随机取一个空格 */
  function randomFreeCell() {
    const taken = occupiedSet();
    const free = [];
    const total = COLS * ROWS;
    for (let i = 0; i < total; i++) {
      if (!taken.has(i)) free.push(i);
    }
    if (!free.length) return null;
    const idx = free[(Math.random() * free.length) | 0];
    return { x: idx % COLS, y: (idx / COLS) | 0 };
  }

  /* 重置为一局新游戏的数据（不改变 state） */
  function resetBoard() {
    const cx = (COLS / 2) | 0;
    const cy = (ROWS / 2) | 0;

    game.snake = [
      { x: cx, y: cy },
      { x: cx - 1, y: cy },
      { x: cx - 2, y: cy },
      { x: cx - 3, y: cy },
    ];
    game.prevSnake = game.snake.map((s) => ({ x: s.x, y: s.y }));
    game.dir = { x: 1, y: 0 };
    game.queue = [];
    game.score = 0;
    game.eaten = 0;
    game.interval = BASE_INTERVAL;
    game.acc = 0;
    game.newBest = false;
    game.bonus = null;
    game.particles = [];
    game.floats = [];

    game.food = null;
    game.food = randomFreeCell() || { x: cx + 4, y: cy };
  }

  function spawnBonus() {
    const cell = randomFreeCell();
    if (!cell) return;
    game.bonus = { x: cell.x, y: cell.y, ttl: BONUS_TTL };
  }

  /* 开始 / 重开一局 */
  function beginRun() {
    if (deathTimer) {
      window.clearTimeout(deathTimer);
      deathTimer = 0;
    }
    audio.unlock();
    resetBoard();
    game.state = 'running';
    audio.start();
    syncUI();
    announce('游戏开始');
  }

  function togglePause() {
    if (game.state === 'running') {
      game.state = 'paused';
      audio.pause();
      syncUI();
      announce('游戏已暂停');
    } else if (game.state === 'paused') {
      game.state = 'running';
      audio.unlock();
      audio.pause();
      syncUI();
      announce('继续游戏');
    }
  }

  /* 主按钮：随状态切换语义 */
  function primaryAction() {
    if (game.state === 'running' || game.state === 'paused') {
      togglePause();
    } else {
      beginRun();
    }
  }

  function toggleMute() {
    audio.muted = !audio.muted;
    writeStore(STORAGE.muted, audio.muted ? '1' : '0');
    if (!audio.muted) {
      audio.unlock();
      audio.tone(660, 0.08, { gain: 0.04 });
    }
    syncMuteButton();
    announce(audio.muted ? '音效已关闭' : '音效已开启');
  }

  function die() {
    game.state = 'over';
    /* 定格在碰撞瞬间的视觉位置 */
    game.acc = game.interval;

    if (game.score > game.best) {
      game.best = game.score;
      game.newBest = true;
      writeStore(STORAGE.best, String(game.best));
    }

    audio.die();
    burst(game.snake[0], '#ff5d6c', 24);

    /* 屏幕震动 + 红色内闪，500ms 后复位以允许下次触发 */
    screenEl.dataset.dead = 'true';
    window.setTimeout(() => {
      screenEl.dataset.dead = 'false';
    }, 540);

    if (navigator.vibrate) {
      try {
        navigator.vibrate(60);
      } catch (err) {
        /* 部分环境禁止震动，忽略 */
      }
    }

    syncHud();
    btnPrimary.textContent = PRIMARY_LABEL.over;
    announce('游戏结束，得分 ' + game.score);

    /* 延迟弹出结算面板，先让撞击动画播完 */
    deathTimer = window.setTimeout(() => {
      deathTimer = 0;
      if (game.state !== 'over') return;
      overScore.textContent = pad(game.score, 4);
      overBadge.hidden = !game.newBest;
      overlay.dataset.state = 'over';
      announce(
        game.newBest
          ? '新纪录！得分 ' + game.score
          : '得分 ' + game.score + '，最高分 ' + game.best
      );
    }, 420);
  }

  /* 前进一步（一个格子的逻辑推进） */
  function step() {
    if (game.queue.length) {
      game.dir = game.queue.shift();
    }

    const head = game.snake[0];
    const nx = head.x + game.dir.x;
    const ny = head.y + game.dir.y;

    /* 撞墙 */
    if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
      die();
      return;
    }

    const eatsFood = !!game.food && nx === game.food.x && ny === game.food.y;
    const eatsBonus = !!game.bonus && nx === game.bonus.x && ny === game.bonus.y;
    const grows = eatsFood || eatsBonus;

    /* 自撞判定：不吃东西时，尾巴这一格会刚好让开，因此不参与判定 */
    const limit = grows ? game.snake.length : game.snake.length - 1;
    for (let i = 0; i < limit; i++) {
      const s = game.snake[i];
      if (s.x === nx && s.y === ny) {
        die();
        return;
      }
    }

    /* 记录旧位置用于插值渲染 */
    game.prevSnake = game.snake.map((s) => ({ x: s.x, y: s.y }));
    game.snake.unshift({ x: nx, y: ny });
    if (!grows) {
      game.snake.pop();
    }

    if (eatsFood) {
      const eatenAt = game.food;
      game.eaten += 1;
      game.score += SCORE_FOOD;
      burst(eatenAt, '#ffb020', 14);
      addFloat(eatenAt, '+' + SCORE_FOOD);
      audio.eat();

      game.food = null;
      game.food = randomFreeCell();
      game.interval = intervalOf(game.eaten);

      if (game.eaten % BONUS_EVERY === 0 && !game.bonus) {
        spawnBonus();
      }

      bump(hud.score);
      syncHud();
    }

    if (eatsBonus) {
      const eatenAt = game.bonus;
      game.score += SCORE_BONUS;
      burst(eatenAt, '#ffe08a', 22);
      addFloat(eatenAt, '+' + SCORE_BONUS);
      audio.bonus();
      game.bonus = null;

      bump(hud.score);
      syncHud();
    }
  }

  /* 奖励光点倒计时 */
  function updateBonus(dt) {
    if (!game.bonus) return;
    game.bonus.ttl -= dt;
    if (game.bonus.ttl <= 0) {
      burst(game.bonus, 'rgba(255, 224, 138, 0.55)', 6);
      game.bonus = null;
    }
  }

  /* ---------- 粒子与飘字 ---------- */
  function burst(cell, color, count) {
    if (!cell) return;
    const cx = (cell.x + 0.5) * CELL;
    const cy = (cell.y + 0.5) * CELL;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const speed = 40 + Math.random() * 150;
      game.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        decay: 0.9 + Math.random() * 1.2,
        r: 1.6 + Math.random() * 2.4,
        color,
      });
    }
    if (game.particles.length > 240) {
      game.particles.splice(0, game.particles.length - 240);
    }
  }

  function addFloat(cell, text) {
    game.floats.push({
      x: (cell.x + 0.5) * CELL,
      y: (cell.y + 0.15) * CELL,
      text,
      life: 1,
    });
  }

  function updateEffects(dt) {
    const s = dt / 1000;

    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.x += p.vx * s;
      p.y += p.vy * s;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= s * p.decay;
      if (p.life <= 0) game.particles.splice(i, 1);
    }

    for (let i = game.floats.length - 1; i >= 0; i--) {
      const f = game.floats[i];
      f.y -= 36 * s;
      f.life -= s * 1.15;
      if (f.life <= 0) game.floats.splice(i, 1);
    }
  }

  /* ============================================================
     七、渲染
     ============================================================ */
  /* 静态底图（棋盘底色 + 星点网格）预渲染到离屏画布，每帧只 drawImage 一次 */
  const gridCanvas = document.createElement('canvas');
  const gctx = gridCanvas.getContext('2d');
  let dprNow = 0;

  function fitCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (dpr === dprNow) return;
    dprNow = dpr;

    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    buildGridLayer(dpr);
  }

  function buildGridLayer(dpr) {
    gridCanvas.width = Math.round(W * dpr);
    gridCanvas.height = Math.round(H * dpr);
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* 底色：深墨绿 */
    gctx.fillStyle = '#06110c';
    gctx.fillRect(0, 0, W, H);

    /* 中心径向微光 */
    const glow = gctx.createRadialGradient(W / 2, H / 2, CELL, W / 2, H / 2, W * 0.72);
    glow.addColorStop(0, 'rgba(61, 255, 158, 0.085)');
    glow.addColorStop(0.55, 'rgba(61, 255, 158, 0.02)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    gctx.fillStyle = glow;
    gctx.fillRect(0, 0, W, H);

    /* 网格发丝线 */
    gctx.strokeStyle = 'rgba(147, 232, 194, 0.045)';
    gctx.lineWidth = 1;
    gctx.beginPath();
    for (let i = 0; i <= COLS; i++) {
      gctx.moveTo(i * CELL + 0.5, 0);
      gctx.lineTo(i * CELL + 0.5, H);
    }
    for (let i = 0; i <= ROWS; i++) {
      gctx.moveTo(0, i * CELL + 0.5);
      gctx.lineTo(W, i * CELL + 0.5);
    }
    gctx.stroke();

    /* 交点星点：外圈略亮 */
    for (let y = 0; y <= ROWS; y++) {
      for (let x = 0; x <= COLS; x++) {
        const edge = x === 0 || y === 0 || x === COLS || y === ROWS;
        gctx.fillStyle = edge ? 'rgba(147, 232, 194, 0.22)' : 'rgba(147, 232, 194, 0.14)';
        gctx.beginPath();
        gctx.arc(x * CELL, y * CELL, edge ? 1.8 : 1, 0, Math.PI * 2);
        gctx.fill();
      }
    }
  }

  /* 蛇身渐变色：头段近白 → 霓虹绿 → 尾部深绿；死亡时转为红色系 */
  function segmentColor(k, dead) {
    if (dead) return mixHex('#ffd4d9', '#7a1f2b', k);
    if (k < 0.18) return mixHex('#f2fff8', '#5dffb4', k / 0.18);
    return mixHex('#5dffb4', '#0d7d57', (k - 0.18) / 0.82);
  }

  function drawSnake() {
    const snake = game.snake;
    const n = snake.length;
    if (!n) return;

    const dead = game.state === 'over';
    const t = clamp(game.acc / game.interval, 0, 1);

    /* 每节中心点：在上一步位置与当前位置之间线性插值，产生连续滑行感 */
    const pts = new Array(n);
    for (let i = 0; i < n; i++) {
      const cur = snake[i];
      const from = game.prevSnake[i] || cur;
      pts[i] = {
        x: (lerp(from.x, cur.x, t) + 0.5) * CELL,
        y: (lerp(from.y, cur.y, t) + 0.5) * CELL,
      };
    }

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    /* 1) 背脊光管：把整条蛇连成一条发光的能量线，从体节缝隙里透出来 */
    if (n > 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < n; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.strokeStyle = dead ? 'rgba(255, 93, 108, 0.6)' : 'rgba(61, 255, 158, 0.6)';
      ctx.lineWidth = CELL * 0.5;
      ctx.shadowColor = dead ? 'rgba(255, 93, 108, 0.9)' : 'rgba(61, 255, 158, 0.95)';
      ctx.shadowBlur = 22;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    /* 2) 体节：从尾到头绘制圆角方块，头部压在最上层 */
    const size = CELL * 0.84;
    const radius = size * 0.3;
    for (let i = n - 1; i >= 0; i--) {
      const k = n === 1 ? 0 : i / (n - 1);
      const p = pts[i];
      ctx.fillStyle = segmentColor(k, dead);

      if (i === 0) {
        ctx.shadowColor = dead ? 'rgba(255, 93, 108, 0.95)' : 'rgba(61, 255, 158, 0.95)';
        ctx.shadowBlur = 18;
      }
      roundRectPath(ctx, p.x - size / 2, p.y - size / 2, size, size, radius);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    /* 3) 头部眼睛：朝行进方向看，随插值位置同步移动 */
    const head = pts[0];
    const dir = game.dir;
    const perp = { x: -dir.y, y: dir.x };
    const forward = CELL * 0.13;
    const side = CELL * 0.18;
    const eyeR = CELL * 0.082;

    for (const sign of [1, -1]) {
      const ex = head.x + dir.x * forward + perp.x * side * sign;
      const ey = head.y + dir.y * forward + perp.y * side * sign;

      ctx.fillStyle = dead ? '#4a0d15' : '#04241a';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = dead ? '#ff9aa4' : '#b9ffd9';
      ctx.beginPath();
      ctx.arc(ex - eyeR * 0.28, ey - eyeR * 0.28, eyeR * 0.36, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawFood(ts) {
    if (!game.food) return;
    const cx = (game.food.x + 0.5) * CELL;
    const cy = (game.food.y + 0.5) * CELL;
    const pulse = 1 + 0.09 * Math.sin(ts / 170);
    const r = CELL * 0.28 * pulse;

    ctx.save();

    /* 外圈光晕 */
    const halo = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, CELL * 0.88);
    halo.addColorStop(0, 'rgba(255, 190, 60, 0.5)');
    halo.addColorStop(0.45, 'rgba(255, 176, 32, 0.15)');
    halo.addColorStop(1, 'rgba(255, 176, 32, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.88, 0, Math.PI * 2);
    ctx.fill();

    /* 果核：带高光的琥珀能量球 */
    const core = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    core.addColorStop(0, '#fff7dc');
    core.addColorStop(0.45, '#ffc94d');
    core.addColorStop(1, '#e07b00');
    ctx.fillStyle = core;
    ctx.shadowColor = 'rgba(255, 176, 32, 0.9)';
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawBonus(ts) {
    const b = game.bonus;
    if (!b) return;

    const cx = (b.x + 0.5) * CELL;
    const cy = (b.y + 0.5) * CELL;
    const ratio = clamp(b.ttl / BONUS_TTL, 0, 1);
    const size = CELL * 0.36 * (1 + 0.06 * Math.sin(ts / 120));

    ctx.save();

    /* 快消失时闪烁提醒 */
    if (ratio < 0.28) {
      ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(ts / 95));
    }

    /* 倒计时环：随剩余时间收短 */
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
    ctx.strokeStyle = ratio < 0.28 ? 'rgba(255, 93, 108, 0.9)' : 'rgba(255, 217, 138, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.stroke();

    /* 旋转的菱形星辉 */
    ctx.translate(cx, cy);
    ctx.rotate(ts / 420);
    ctx.shadowColor = 'rgba(255, 224, 138, 0.95)';
    ctx.shadowBlur = 24;

    const star = ctx.createLinearGradient(-size, -size, size, size);
    star.addColorStop(0, '#fffdf2');
    star.addColorStop(0.5, '#ffd98a');
    star.addColorStop(1, '#ffb020');
    ctx.fillStyle = star;

    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.72, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.72, 0);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawEffects() {
    ctx.save();

    for (const p of game.particles) {
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * p.life), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.font = '700 19px "Orbitron", "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const f of game.floats) {
      ctx.globalAlpha = clamp(f.life, 0, 1);
      ctx.fillStyle = '#ffe08a';
      ctx.shadowColor = 'rgba(255, 176, 32, 0.85)';
      ctx.shadowBlur = 12;
      ctx.fillText(f.text, f.x, f.y);
    }

    ctx.restore();
  }

  function draw(ts) {
    ctx.drawImage(gridCanvas, 0, 0, W, H);
    drawFood(ts);
    drawBonus(ts);
    drawSnake();
    drawEffects();
  }

  /* ============================================================
     八、界面同步
     ============================================================ */
  const PRIMARY_LABEL = {
    ready: '开始游戏',
    running: '暂停',
    paused: '继续游戏',
    over: '再来一局',
  };

  function syncHud() {
    hud.score.textContent = pad(game.score, 4);
    hud.best.textContent = pad(Math.max(game.best, game.score), 4);
    hud.level.textContent = pad(levelOf(game.eaten), 2);
    hud.speed.textContent = (BASE_INTERVAL / game.interval).toFixed(1) + '×';
  }

  function syncMuteButton() {
    btnMute.setAttribute('aria-pressed', String(audio.muted));
    btnMute.textContent = audio.muted ? '♪ 音效 关' : '♪ 音效 开';
  }

  function syncUI() {
    syncHud();
    btnPrimary.textContent = PRIMARY_LABEL[game.state];
    /* over 状态的浮层由 die() 里的延时定时器接管，避免和撞击动画抢拍 */
    if (game.state !== 'over') {
      overlay.dataset.state = game.state;
    }
  }

  /* 分数变化时让数字弹一下 */
  function bump(el) {
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
  }

  /* 读屏播报：先清空再写入，保证同一句话也会被再次朗读 */
  function announce(msg) {
    live.textContent = '';
    window.setTimeout(() => {
      live.textContent = msg;
    }, 30);
  }

  /* ============================================================
     九、输入
     ============================================================ */
  /* 尝试转向：过滤反向与重复方向，最多缓存 2 个待转方向 */
  function queueDirection(dir) {
    if (!dir) return;

    if (game.state === 'ready') {
      beginRun();
    }
    if (game.state !== 'running') return;

    const last = game.queue.length ? game.queue[game.queue.length - 1] : game.dir;
    if (dir.x === last.x && dir.y === last.y) return;        // 同方向忽略
    if (dir.x === -last.x && dir.y === -last.y) return;      // 反向忽略
    if (game.queue.length < 2) {
      game.queue.push({ x: dir.x, y: dir.y });
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = e.key.toLowerCase();
    const target = e.target;
    const tag = (target && target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable)) return;

    /* 焦点在按钮 / 链接上时，Enter 和空格交还给控件本身 */
    const onControl =
      target instanceof Element && !!target.closest('button, a, input, select, textarea');
    if (onControl && (key === 'enter' || key === ' ' || key === 'spacebar')) return;

    if (KEY_DIRS[key]) {
      e.preventDefault();
      queueDirection(KEY_DIRS[key]);
      return;
    }

    if (key === ' ' || key === 'spacebar') {
      e.preventDefault();
      if (game.state === 'ready' || game.state === 'over') {
        beginRun();
      } else {
        togglePause();
      }
      return;
    }

    if (key === 'enter') {
      e.preventDefault();
      if (game.state === 'over' || game.state === 'ready') {
        beginRun();
      } else if (game.state === 'paused') {
        togglePause();
      }
      return;
    }

    if (key === 'p') {
      togglePause();
      return;
    }

    if (key === 'escape' && game.state === 'running') {
      togglePause();
      return;
    }

    if (key === 'm') {
      toggleMute();
    }
  });

  /* 按钮统一走事件委托 */
  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-action]') : null;
    if (!btn) return;

    const action = btn.dataset.action;
    if (action === 'start' || action === 'restart') {
      beginRun();
    } else if (action === 'resume') {
      togglePause();
    } else if (action === 'primary') {
      primaryAction();
    } else if (action === 'mute') {
      toggleMute();
    }

    /* 浮层关闭后按钮会被隐藏，主动移走焦点，避免焦点留在不可见元素上 */
    if (btn.closest('.overlay')) {
      btn.blur();
    }
  });

  /* 触屏方向键：pointerdown 立即响应 */
  const DPAD_DIRS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };

  dpad.addEventListener('pointerdown', (e) => {
    const key = e.target instanceof Element ? e.target.closest('[data-dir]') : null;
    if (!key) return;
    e.preventDefault();
    if (game.state === 'paused' || game.state === 'over') return;
    queueDirection(DPAD_DIRS[key.dataset.dir]);
  });

  /* 在屏幕上滑动：位移超过阈值判为滑动，否则忽略（点按交给按钮处理） */
  screenEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    swipeStart = { x: e.clientX, y: e.clientY };
  });

  screenEl.addEventListener('pointerup', (e) => {
    if (!swipeStart || e.pointerType === 'mouse') return;
    const dx = e.clientX - swipeStart.x;
    const dy = e.clientY - swipeStart.y;
    swipeStart = null;

    if (Math.hypot(dx, dy) < SWIPE_MIN) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      queueDirection({ x: dx > 0 ? 1 : -1, y: 0 });
    } else {
      queueDirection({ x: 0, y: dy > 0 ? 1 : -1 });
    }
  });

  screenEl.addEventListener('pointercancel', () => {
    swipeStart = null;
  });

  /* 切走标签页或窗口失焦时自动暂停，回来不至于已经撞墙 */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'running') togglePause();
  });

  window.addEventListener('blur', () => {
    if (game.state === 'running') togglePause();
  });

  window.addEventListener('resize', fitCanvas);

  /* ============================================================
     十、主循环
     ============================================================ */
  function frame(ts) {
    window.requestAnimationFrame(frame);

    if (!lastTs) lastTs = ts;
    const dt = Math.min(50, ts - lastTs);   // 限制单帧步长，切后台回来不会瞬移
    lastTs = ts;

    if (game.state === 'running') {
      game.acc += dt;

      /* 单帧最多追 4 步，防止极端卡顿后一口吞掉多步 */
      let guard = 0;
      while (game.acc >= game.interval && game.state === 'running' && guard < 4) {
        game.acc -= game.interval;
        guard += 1;
        step();
      }

      if (game.state === 'running') {
        updateBonus(dt);
      }
    }

    updateEffects(dt);
    draw(ts);
  }

  /* ============================================================
     启动
     ============================================================ */
  fitCanvas();
  resetBoard();
  game.state = 'ready';
  syncUI();
  syncMuteButton();
  window.requestAnimationFrame(frame);
})();
