// 移动端触控：长按加速 + 左右半屏转向；含阴影、发光、粒子尾迹
if ('serviceWorker' in navigator) {
  // SW 需要在 http(s) 环境下，本地可用简单静态服务器
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  });
}

const cvs = document.getElementById('gameCanvas');
const ctx = cvs.getContext('2d', { alpha: false });

// DPR 缩放 & 视觉视口修正
function resize(){
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const vw = document.getElementById('gameLayer').clientWidth;
  const vh = document.getElementById('gameLayer').clientHeight;
  cvs.width = Math.round(vw * dpr);
  cvs.height = Math.round(vh * dpr);
  cvs.style.width = vw + 'px';
  cvs.style.height = vh + 'px';
  ctx.setTransform(dpr,0,0,dpr,0,0);
}
window.addEventListener('resize', resize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', resize, {passive:true});
resize();

// 状态 UI
const statusEl = document.getElementById('status');

// 玩家/场景
const player = {
  x: 0, y: 0, a: 0, // 角度弧度
  speed: 0
};
let lastNow = performance.now();

// 控制
const CTRL = {
  active: false,
  pointerId: null,
  pressStart: 0,
  turn: 0,          // -1 左转, +1 右转
  accel01: 0,       // 0..1
  touchX: 0, touchY: 0
};

// 可调参数
const SPEED_MIN = 60;
const SPEED_MAX = 540;
const ACCEL_TIME = 1200;
const TURN_RATE = 2.8;
const FRICTION = 3.2;   // 松手速度衰减强度
const GRID_SCALE = 64;  // 地面网格间距

// 粒子尾迹
const particles = [];
function spawnExhaust(px, py, pa, v){
  // 在玩家后方随机偏移一点生成
  const d = 18 + Math.random()*6;
  const ang = pa + Math.PI + (Math.random()-.5)*0.35;
  particles.push({
    x: px - Math.cos(pa)*d + (Math.random()-0.5)*4,
    y: py - Math.sin(pa)*d + (Math.random()-0.5)*4,
    vx: Math.cos(ang) * (50 + Math.random()*60 + v*0.25),
    vy: Math.sin(ang) * (50 + Math.random()*60 + v*0.25),
    life: 0.35 + Math.random()*0.25,
    r: 3 + Math.random()*3
  });
  if (particles.length > 200) particles.shift();
}

// 将世界坐标映射到屏幕中心
function worldToScreen(x,y){
  const cx = cvs.clientWidth/2;
  const cy = cvs.clientHeight/2;
  return [x + cx, y + cy];
}

// 绘制背景网格 + 远景辉光
function drawBackground(dt){
  const w = cvs.clientWidth, h = cvs.clientHeight;

  // 背景渐变
  const g = ctx.createRadialGradient(w*0.5, h*0.65, 10, w*0.5, h*0.65, Math.max(w,h)*0.9);
  g.addColorStop(0, '#0f1320');
  g.addColorStop(1, '#05070b');
  ctx.fillStyle = g;
  ctx.fillRect(0,0,w,h);

  // 星点轻微闪烁
  const starCount = 60;
  ctx.save();
  ctx.globalAlpha = 0.25;
  for (let i=0;i<starCount;i++){
    const sx = (i*97) % w;
    const sy = (i*53 + (performance.now()*0.01)%h) % h;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.restore();

  // 视差网格（随玩家移动）
  const [cx, cy] = [w/2, h/2];
  const ox = -player.x * 0.4;
  const oy = -player.y * 0.4;

  ctx.save();
  ctx.translate((ox % GRID_SCALE + GRID_SCALE)%GRID_SCALE - GRID_SCALE, (oy % GRID_SCALE + GRID_SCALE)%GRID_SCALE - GRID_SCALE);
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  for (let x=0; x < w + GRID_SCALE*2; x+=GRID_SCALE){
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y=0; y < h + GRID_SCALE*2; y+=GRID_SCALE){
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.restore();
}

// 绘制玩家（带阴影与发光）
function drawPlayer(){
  const [sx, sy] = worldToScreen(player.x, player.y);

  // 地面投影（柔和椭圆）
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#000';
  ctx.filter = 'blur(12px)';
  ctx.beginPath();
  ctx.ellipse(sx + 0, sy + 18, 22, 10, 0, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();

  // 发光外圈
  ctx.save();
  const glow = ctx.createRadialGradient(sx, sy, 6, sx, sy, 46);
  glow.addColorStop(0, 'rgba(62,150,255,0.8)');
  glow.addColorStop(1, 'rgba(62,150,255,0.0)');
  ctx.fillStyle = glow;
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  ctx.arc(sx, sy, 36, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();

  // 机体（带阴影）
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(player.a);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;

  // 机身：前尖三角
  const grd = ctx.createLinearGradient(0,-22,0,18);
  grd.addColorStop(0,'#a8d0ff');
  grd.addColorStop(1,'#4b83ff');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(-18, -14);
  ctx.lineTo(-8, 0);
  ctx.lineTo(-18, 14);
  ctx.closePath();
  ctx.fill();

  // 轮廓高光
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.stroke();

  // 引擎喷口
  const thrust = Math.min(1, player.speed / SPEED_MAX);
  ctx.globalAlpha = 0.8 * thrust;
  const flame = ctx.createLinearGradient(-18,0,-36,0);
  flame.addColorStop(0,'#ffe28a');
  flame.addColorStop(1,'#ff6b6b');
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.moveTo(-18, -6);
  ctx.lineTo(-18, 6);
  ctx.lineTo(-18 - 20*thrust, 0);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// 加速环（按住位置的视觉反馈）
function drawAccelerateRing(){
  if (!CTRL.active) return;
  const w = cvs.clientWidth, h = cvs.clientHeight;
  const x = CTRL.touchX, y = CTRL.touchY;
  const r = 18 + 28 * CTRL.accel01;

  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.strokeStyle = 'rgba(120,200,255,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI*2); ctx.stroke();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = 'rgba(120,200,255,0.25)';
  ctx.beginPath(); ctx.arc(x, y, r*0.6, 0, Math.PI*2); ctx.fill();
  ctx.restore();
}

// 粒子渲染
function drawParticles(dt){
  ctx.save();
  for (let i=particles.length-1; i>=0; i--){
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0){ particles.splice(i,1); continue; }
    p.x += p.vx * dt * 0.2;
    p.y += p.vy * dt * 0.2;
    const [sx, sy] = worldToScreen(p.x, p.y);
    ctx.globalAlpha = Math.max(0, p.life * 1.8);
    ctx.filter = 'blur(2px)';
    ctx.fillStyle = 'rgba(255,210,140,1)';
    ctx.beginPath(); ctx.arc(sx, sy, p.r, 0, Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

// 控制绑定
function startControl(e){
  if (CTRL.active) return;
  CTRL.active = true;
  CTRL.pointerId = e.pointerId ?? 1;
  CTRL.pressStart = performance.now();
  CTRL.touchX = e.clientX; CTRL.touchY = e.clientY;
  updateTurnByX(e.clientX);
  e.target.setPointerCapture?.(CTRL.pointerId);
}
function moveControl(e){
  if (!CTRL.active || (e.pointerId ?? 1) !== CTRL.pointerId) return;
  CTRL.touchX = e.clientX; CTRL.touchY = e.clientY;
  updateTurnByX(e.clientX);
}
function endControl(e){
  if (!CTRL.active || (e.pointerId ?? 1) !== CTRL.pointerId) return;
  CTRL.active = false; CTRL.pointerId = null;
  CTRL.turn = 0; CTRL.accel01 = 0;
}
function updateTurnByX(x){
  CTRL.turn = (x < window.innerWidth/2) ? -1 : 1;
}

const layer = document.getElementById('gameLayer');
const opts = {passive:false};
layer.addEventListener('pointerdown', e => { e.preventDefault(); startControl(e); }, opts);
layer.addEventListener('pointermove', e => { e.preventDefault(); moveControl(e); }, opts);
layer.addEventListener('pointerup',   e => { e.preventDefault(); endControl(e); }, opts);
layer.addEventListener('pointercancel',e=> { e.preventDefault(); endControl(e); }, opts);

// 桌面支持（鼠标）
layer.addEventListener('mousedown', e => startControl({clientX:e.clientX, clientY:e.clientY}));
window.addEventListener('mousemove', e => moveControl({clientX:e.clientX, clientY:e.clientY}));
window.addEventListener('mouseup',   e => endControl({}));

function update(dt){
  if (CTRL.active){
    const now = performance.now();
    const held = Math.max(0, now - CTRL.pressStart);
    CTRL.accel01 = Math.min(1, held / ACCEL_TIME);
    const targetSpeed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * CTRL.accel01;
    // 直接到达目标速度（也可做缓动）
    player.speed = targetSpeed;

    player.a += CTRL.turn * TURN_RATE * dt;
    // 前进
    player.x += Math.cos(player.a) * player.speed * dt;
    player.y += Math.sin(player.a) * player.speed * dt;

    // 生成尾迹
    spawnExhaust(player.x, player.y, player.a, player.speed);
  } else {
    // 松手阻尼
    if (player.speed > 0){
      player.speed = Math.max(0, player.speed - (SPEED_MAX * FRICTION) * dt * 0.2);
      player.x += Math.cos(player.a) * player.speed * dt;
      player.y += Math.sin(player.a) * player.speed * dt;
      spawnExhaust(player.x, player.y, player.a, player.speed*0.6);
    }
  }
  statusEl.textContent = `速度: ${player.speed.toFixed(0)}  转向: ${CTRL.turn===0?'无':(CTRL.turn<0?'左':'右')}`;
}

function frame(now){
  const dt = Math.min(0.05, (now - lastNow)/1000);
  lastNow = now;

  // 渲染
  ctx.clearRect(0,0,cvs.clientWidth, cvs.clientHeight);
  drawBackground(dt);
  drawParticles(dt);
  drawPlayer();
  drawAccelerateRing();

  update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
