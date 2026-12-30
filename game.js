const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const W = 800, H = 600;
canvas.width = W; canvas.height = H;

// ---- Audio (Web Audio API) ----
const AudioCtx = window.AudioContext || window.webkitAudioContext;
const audio = new AudioCtx();
let audioStarted = false;
function ensureAudio(){ if(!audioStarted){ audio.resume(); audioStarted = true; } }

function playTone(freq, type, dur, vol=0.08, when=0){
  if(!audioStarted) return;
  const t = audio.currentTime + when;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(audio.destination);
  o.start(t); o.stop(t + dur);
}
function sfxPlow(){ ensureAudio(); playTone(400,'square',0.06,0.06); playTone(450,'square',0.06,0.06,0.06); }
function sfxDrift(){ ensureAudio(); playTone(220,'sawtooth',0.2,0.07); playTone(260,'sawtooth',0.2,0.05,0.08); }
function sfxCoin(){ ensureAudio(); playTone(900,'sine',0.12,0.1); playTone(1100,'sine',0.12,0.1,0.08); playTone(1400,'sine',0.15,0.12,0.16); }
function sfxBuy(){ ensureAudio(); playTone(600,'square',0.1,0.1); playTone(900,'square',0.15,0.12,0.1); }
function sfxError(){ ensureAudio(); playTone(150,'square',0.3,0.1); playTone(120,'square',0.3,0.1,0.15); }
function sfxLevel(){ ensureAudio(); [262,330,392,523].forEach((f,i)=>playTone(f,'sine',0.15,0.1,i*0.1)); }

// ---- Game constants ----
const ISO_X = 24, ISO_Y = 14;
const TILE = 40;
const MAP = 14;
const SNOW_MAX = 100;
const FRICTION = 0.96;
const DRIFT_FRICTION = 0.985;
const ACCEL = 0.18;
const MAX_SPEED = 4.2;
const TURN_SPEED = 0.055;
const DRIFT_TURN = 0.09;
const HANDBRAKE_TURN = 0.075;
const DRIFT_ANGLE_THRESHOLD = 0.35;

// ---- Map & snow ----
let snow = [];
function initMap(){
  snow = [];
  for(let x=0;x<MAP;x++){
    snow[x]=[];
    for(let y=0;y<MAP;y++){
      let d = Math.random()*SNOW_MAX*0.6 + 20;
      if(x===0||x===MAP-1||y===0||y===MAP-1) d = SNOW_MAX;
      snow[x][y] = d;
    }
  }
}

// ---- Plow state ----
const plow = {
  x: TILE*6 + TILE/2, y: TILE*6 + TILE/2,
  angle: 0, speed: 0, vx: 0, vy: 0,
  width: 26, length: 40,
  plowWidth: 46,
  combo: 0, comboTimer: 0,
  money: 0, level: 1, snowCleared: 0,
  speedMult: 1, plowWidthMult: 1, moneyMult: 1
};

const SHOP = [
  { id:'speed', name:'Motore più veloce', cost:[100,250,500,1000], effect:'+15% velocità', max:4,
    apply:p=>{ p.speedMult = 1 + 0.15*(p.levelData.speed||0); } },
  { id:'width', name:'Lama più larga', cost:[120,300,600,1200], effect:'+20% larghezza lama', max:4,
    apply:p=>{ p.plowWidthMult = 1 + 0.20*(p.levelData.width||0); } },
  { id:'money', name:'Guadagno extra', cost:[150,400,900,1600], effect:'+25% denaro per m²', max:4,
    apply:p=>{ p.moneyMult = 1 + 0.25*(p.levelData.money||0); } }
];
plow.levelData = { speed:0, width:0, money:0 };
SHOP.forEach(s=>s.apply(plow));

// ---- Input ----
const keys = {};
window.addEventListener('keydown',e=>{ keys[e.code]=true; if(e.code==='Enter') toggleShop(); if(e.code==='Space') e.preventDefault(); });
window.addEventListener('keyup',e=>{ keys[e.code]=false; });

let gameStarted = false;
canvas.addEventListener('mousedown',()=>{ gameStarted = true; ensureAudio(); });

function toggleShop(){
  const panel = document.getElementById('shop-panel');
  const hidden = panel.style.display === 'none';
  panel.style.display = hidden ? 'block' : 'none';
  if(hidden) renderShop();
}

function renderShop(){
  const el = document.getElementById('shop-items');
  document.getElementById('shop-money-val').textContent = plow.money;
  el.innerHTML = '';
  SHOP.forEach((s,i)=>{
    const lvl = plow.levelData[s.id];
    const next = lvl < s.max ? s.cost[lvl] : null;
    const canAfford = next !== null && plow.money >= next;
    const item = document.createElement('div');
    item.className = 'shop-item';
    const btn = document.createElement('button');
    btn.className = 'shop-btn';
    btn.disabled = next===null || !canAfford;
    btn.textContent = next===null ? 'MAX' : '$'+next;
    btn.onclick = ()=> buyUpgrade(i);
    item.innerHTML = `<h3>${s.name} (Lv ${lvl}/${s.max})</h3><p>${s.effect}${next? ' • $'+next : ''}</p>`;
    item.appendChild(btn);
    el.appendChild(item);
  });
}
function buyUpgrade(i){
  const s = SHOP[i];
  const lvl = plow.levelData[s.id];
  if(lvl >= s.max) return;
  const cost = s.cost[lvl];
  if(plow.money < cost){ sfxError(); return; }
  plow.money -= cost;
  plow.levelData[s.id]++;
  s.apply(plow);
  sfxBuy();
  renderShop();
  updateHUD();
  showMsg('Upgrade acquistato: '+s.name);
}
function closeShop(){ toggleShop(); }

// ---- Helpers ----
function worldToIso(wx, wy){ return { x: (wx - wy), y: (wx + wy) / 2 }; }
function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }
function angleDiff(a, b){ let d = a - b; while(d > Math.PI) d -= Math.PI*2; while(d < -Math.PI) d += Math.PI*2; return d; }
function getTile(wx, wy){ return { x: Math.floor(wx / TILE), y: Math.floor(wy / TILE) }; }
function inMap(tx, ty){ return tx >= 0 && tx < MAP && ty >= 0 && ty < MAP; }

// ---- Plow physics & plowing ----
function update(){
  if(!gameStarted) return;
  ensureAudio();
  let accel = 0;
  if(keys['ArrowUp'] || keys['KeyW']) accel = 1;
  if(keys['ArrowDown'] || keys['KeyS']) accel = -0.5;
  const turnLeft = keys['ArrowLeft'] || keys['KeyA'];
  const turnRight = keys['ArrowRight'] || keys['KeyD'];
  const brake = keys['Space'];
  if(accel !== 0){ plow.speed += accel * ACCEL * plow.speedMult; }
  else { plow.speed *= brake ? 0.85 : FRICTION; }
  plow.speed = clamp(plow.speed, -MAX_SPEED, MAX_SPEED * plow.speedMult);
  const isDrifting = brake && Math.abs(plow.speed) > 0.5;
  const turnRate = (isDrifting ? DRIFT_TURN : (brake ? HANDBRAKE_TURN : TURN_SPEED)) * (Math.abs(plow.speed)/MAX_SPEED + 0.3);
  if(turnLeft) plow.angle -= turnRate;
  if(turnRight) plow.angle += turnRate;
  plow.vx = Math.sin(plow.angle) * plow.speed;
  plow.vy = -Math.cos(plow.angle) * plow.speed;
  plow.x += plow.vx; plow.y += plow.vy;
  const half = plow.length/2 + 10;
  plow.x = clamp(plow.x, half, TILE*MAP - half);
  plow.y = clamp(plow.y, half, TILE*MAP - half);
  const frontX = plow.x + Math.sin(plow.angle) * (plow.length/2 + plow.plowWidth/4);
  const frontY = plow.y - Math.cos(plow.angle) * (plow.length/2 + plow.plowWidth/4);
  const pw = plow.plowWidth * plow.plowWidthMult;
  let clearedThisFrame = 0;
  const samples = 5;
  for(let i=0;i<samples;i++){
    const t = (i - (samples-1)/2) / (samples-1);
    const sx = frontX + Math.sin(plow.angle + Math.PI/2) * t * pw;
    const sy = frontY - Math.cos(plow.angle + Math.PI/2) * t * pw;
    const tile = getTile(sx, sy);
    if(inMap(tile.x, tile.y) && snow[tile.x][tile.y] > 0){
      const rem = Math.min(snow[tile.x][tile.y], 2.5 * plow.speedMult);
      snow[tile.x][tile.y] -= rem;
      plow.snowCleared += rem;
      clearedThisFrame += rem;
    }
  }
  if(clearedThisFrame > 0){
    plow.money += clearedThisFrame * 0.6 * plow.moneyMult;
    plow.comboTimer = 30;
    if(plow.comboTimer > 0) plow.combo += 0.2;
    if(plow.combo > 1 && Math.random() < 0.05) sfxPlow();
  } else {
    if(plow.comboTimer > 0) plow.comboTimer--;
    else plow.combo = 0;
  }
  if(isDrifting){
    plow.comboTimer = Math.max(plow.comboTimer, 20);
    plow.combo += 0.05;
    if(Math.random() < 0.03) sfxDrift();
  }
  const newLevel = Math.floor(plow.snowCleared / 1000) + 1;
  if(newLevel > plow.level){ plow.level = newLevel; sfxLevel(); showMsg('Livello '+plow.level+' raggiunto!'); }
  updateHUD();
}

let comboFloat = 0;
function updateHUD(){
  document.getElementById('stat-snow').textContent = Math.floor(plow.snowCleared);
  document.getElementById('stat-combo').textContent = plow.combo.toFixed(1) + 'x';
  document.getElementById('stat-money').textContent = '$' + Math.floor(plow.money);
  document.getElementById('stat-level').textContent = plow.level;
}
function showMsg(m){
  const el = document.getElementById('msg');
  el.textContent = m; el.classList.add('show');
  setTimeout(()=> el.classList.remove('show'), 1500);
}
function draw(){
  ctx.clearRect(0,0,W,H);
  if(!gameStarted) return;
  const cx = W/2, cy = H/2 - 40;
  const camX = plow.x, camY = plow.y;
  ctx.strokeStyle = 'rgba(100,160,220,0.3)'; ctx.lineWidth = 1;
  for(let i=0;i<=MAP;i++){
    const p1 = worldToIso(i*TILE - camX, 0 - camY);
    const p2 = worldToIso(i*TILE - camX, MAP*TILE - camY);
    ctx.beginPath(); ctx.moveTo(cx+p1.x, cy+p1.y); ctx.lineTo(cx+p2.x, cy+p2.y); ctx.stroke();
    const p3 = worldToIso(0 - camX, i*TILE - camY);
    const p4 = worldToIso(MAP*TILE - camX, i*TILE - camY);
    ctx.beginPath(); ctx.moveTo(cx+p3.x, cy+p3.y); ctx.lineTo(cx+p4.x, cy+p4.y); ctx.stroke();
  }
  for(let x=0;x<MAP;x++){
    for(let y=0;y<MAP;y++){
      const d = snow[x][y];
      if(d <= 0) continue;
      const wx = x*TILE + TILE/2 - camX;
      const wy = y*TILE + TILE/2 - camY;
      const p = worldToIso(wx, wy);
      const alpha = clamp(d / SNOW_MAX, 0.15, 0.9);
      const size = 6 + (d / SNOW_MAX) * 10;
      ctx.fillStyle = `rgba(240,248,255,${alpha})`;
      ctx.beginPath();
      ctx.arc(cx + p.x, cy + p.y - 8, size, 0, Math.PI*2);
      ctx.fill();
    }
  }
  const p = worldToIso(plow.x - camX, plow.y - camY);
  const px = cx + p.x, py = cy + p.y;
  ctx.save();
  ctx.translate(px, py); ctx.rotate(plow.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-plow.length/2+3, -plow.width/2+3, plow.length, plow.width);
  ctx.fillStyle = '#e53935';
  ctx.fillRect(-plow.length/2, -plow.width/2, plow.length, plow.width);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.strokeRect(-plow.length/2, -plow.width/2, plow.length, plow.width);
  ctx.fillStyle = '#ffeb3b';
  const bladeW = plow.plowWidth * plow.plowWidthMult;
  ctx.fillRect(plow.length/2 - 4, -bladeW/2, bladeW/2 + 6, bladeW);
  ctx.strokeStyle = '#b30000';
  ctx.strokeRect(plow.length/2 - 4, -bladeW/2, bladeW/2 + 6, bladeW);
  ctx.fillStyle = '#1e88e5';
  ctx.fillRect(-plow.length/4, -plow.width/2, plow.length/4, plow.width);
  ctx.restore();
  if(Math.abs(plow.speed) > 0.5 && keys['Space']){
    for(let i=0;i<2;i++){
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(px+(Math.random()-0.5)*40, py+20+Math.random()*20, 3, 0, Math.PI*2); ctx.fill();
    }
  }
  if(plow.combo > 1){
    ctx.fillStyle = '#ffeb3b'; ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(plow.combo.toFixed(1)+'x COMBO!', px, py - 50);
  }
}
function loop(){ update(); draw(); requestAnimationFrame(loop); }
initMap();
loop()