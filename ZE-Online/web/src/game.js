import { CONFIG } from "./config.js";
import { CLASSES, xpRequired } from "./catalog.js";

const WORLD = { width: 2200, height: 1500 };
const SLIME_BASE = "./assets/monsters/craftpix-net-424234-free-slime-sprite-sheets-pixel-art/Green_Slime_Idle.png";

export class GameWorld {
  constructor(canvas, character, hooks) {
    this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.character = { ...character };
    this.hooks = hooks; this.demoMode = hooks.demoMode; this.token = hooks.accessToken;
    this.player = { id: character.id, x: 620, y: 460, facing: 1, moving: false };
    this.remotePlayers = []; this.monsters = [];
    this.keys = {}; this.lastInput = 0; this.lastAttack = 0; this.socket = null;
    this.connected = false; this.running = false; this.frame = 0; this.lastTime = 0;
    this.demoInventory = JSON.parse(localStorage.getItem("ze_demo_inventory") || '{"slime_gel":0,"green_herb":0}');
    this.characterImages = {}; this.slimeImage = new Image(); this.slimeImage.src = SLIME_BASE;
    this.loadSprites(); this.seedDemoMonsters();
    this.terrain = document.createElement("canvas"); this.terrain.width = WORLD.width; this.terrain.height = WORLD.height;
    this.drawMeadow(this.terrain.getContext("2d"));
    this.keyDown = (e) => this.handleKey(e, true); this.keyUp = (e) => this.handleKey(e, false);
    this.canvasAttack = () => this.attack();
    this.touchHandlers = [];
  }
  loadSprites() {
    for (const [id, def] of Object.entries(CLASSES)) {
      const idle = new Image(); idle.src = def.idle;
      const run = new Image(); run.src = def.run;
      this.characterImages[id] = { idle, run, idleFrames: def.idleFrames, runFrames: def.runFrames };
    }
  }
  seedDemoMonsters() {
    this.monsters = Array.from({ length: 9 }, (_, i) => ({ id: `demo-slime-${i}`, kind: "green_slime", x: 340 + (i % 3) * 280 + Math.random() * 60, y: 280 + Math.floor(i / 3) * 210 + Math.random() * 40, hp: 40, max_hp: 40, alive: true }));
  }
  start() {
    this.running = true;
    window.addEventListener("keydown", this.keyDown); window.addEventListener("keyup", this.keyUp);
    this.canvas.addEventListener("pointerdown", this.canvasAttack);
    document.querySelectorAll("[data-touch]").forEach((button) => {
      const action = button.dataset.touch;
      const down = (event) => { event.preventDefault(); if (action === "attack") this.attack(); else this.keys[action] = true; };
      const up = (event) => { event.preventDefault(); if (action !== "attack") this.keys[action] = false; };
      button.addEventListener("pointerdown", down); button.addEventListener("pointerup", up);
      button.addEventListener("pointercancel", up); button.addEventListener("pointerleave", up);
      this.touchHandlers.push([button, down, up]);
    });
    if (!this.demoMode && this.token) this.connect();
    this.lastTime = performance.now(); this.loop(this.lastTime);
  }
  destroy() {
    this.running = false; window.removeEventListener("keydown", this.keyDown); window.removeEventListener("keyup", this.keyUp);
    this.canvas.removeEventListener("pointerdown", this.canvasAttack);
    for (const [button, down, up] of this.touchHandlers) { button.removeEventListener("pointerdown", down); button.removeEventListener("pointerup", up); button.removeEventListener("pointercancel", up); button.removeEventListener("pointerleave", up); }
    if (this.socket) { try { this.socket.close(); } catch { /* ignore */ } }
  }
  connect() {
    try {
      this.socket = new WebSocket(CONFIG.GAME_SERVER_URL);
      this.socket.addEventListener("open", () => this.socket.send(JSON.stringify({ type: "auth", token: this.token })));
      this.socket.addEventListener("message", (event) => this.onServerMessage(event.data));
      this.socket.addEventListener("close", () => { this.connected = false; this.hooks.onConnection(false, "الخادم غير متصل"); });
      this.socket.addEventListener("error", () => { this.hooks.onConnection(false, "تعذر الاتصال"); });
    } catch { this.hooks.onConnection(false, "تعذر الاتصال"); }
  }
  onServerMessage(raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "authenticated") {
      this.connected = true; this.hooks.onConnection(true, "متصل");
      if (msg.character) { this.character = { ...this.character, ...msg.character }; this.hooks.onCharacterUpdate(this.character); }
    } else if (msg.type === "state") {
      this.player = { ...this.player, ...msg.self };
      this.remotePlayers = msg.players || []; this.monsters = msg.monsters || [];
      if (msg.character) { this.character = { ...this.character, ...msg.character }; this.hooks.onCharacterUpdate(this.character); }
    } else if (msg.type === "event") {
      if (msg.event === "monster_killed") {
        this.character = { ...this.character, ...msg.character };
        this.hooks.onCharacterUpdate(this.character);
        this.hooks.onToast(`+${msg.xp} EXP · ${msg.drop || "لا توجد موارد"}`);
      } else if (msg.event === "stat_allocated") {
        this.character = { ...this.character, ...msg.character }; this.hooks.onCharacterUpdate(this.character);
        this.hooks.onToast("تم تطوير الخاصية بنجاح");
      } else if (msg.event === "error") this.hooks.onToast(msg.message || "تعذر تنفيذ العملية", true);
    } else if (msg.type === "error") this.hooks.onToast(msg.message || "خطأ في الاتصال", true);
  }
  handleKey(event, down) {
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (key === " " && down && !this.keys.space) this.attack();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) this.keys[key] = down;
    if (key === " ") this.keys.space = down;
  }
  nearestMonster() {
    return this.monsters.filter(m => m.alive !== false && m.hp > 0).map(m => ({ m, d: Math.hypot(m.x - this.player.x, m.y - this.player.y) })).sort((a,b)=>a.d-b.d)[0];
  }
  attack() {
    const now = performance.now(); if (now - this.lastAttack < 480) return; this.lastAttack = now;
    const target = this.nearestMonster();
    if (!target || target.d > 115) { this.hooks.onToast("اقترب من وحش أولًا"); return; }
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: "attack", target_id: target.m.id }));
    } else if (this.demoMode) {
      target.m.hp -= (CLASSES[this.character.class_id]?.damage || 10) + (this.character.power_stat || 0) * 2;
      this.player.facing = target.m.x >= this.player.x ? 1 : -1;
      if (target.m.hp <= 0) {
        target.m.alive = false; target.m.respawn = now + 7000;
        this.addDemoXp(30);
        const gel = Math.random() < .7 ? 1 + Math.floor(Math.random()*2) : 0;
        const herb = Math.random() < .13 ? 1 : 0; const ore = Math.random() < .035 ? 1 : 0;
        if (gel) this.demoInventory.slime_gel += gel;
        if (herb) this.demoInventory.green_herb += herb;
        if (ore) this.demoInventory.iron_ore = (this.demoInventory.iron_ore || 0) + 1;
        localStorage.setItem("ze_demo_inventory", JSON.stringify(this.demoInventory));
        this.hooks.onToast(`هزمت السلايم! +30 EXP · Slime Gel ×${gel}`);
      } else this.hooks.onToast("ضربة ناجحة!");
    }
  }
  addDemoXp(amount) {
    this.character.xp = (this.character.xp || 0) + amount;
    while (this.character.level < 120 && this.character.xp >= xpRequired(this.character.level)) {
      this.character.xp -= xpRequired(this.character.level); this.character.level += 1; this.character.stat_points = (this.character.stat_points || 0) + 1;
      this.hooks.onToast(`LEVEL UP! وصلت للمستوى ${this.character.level}`);
    }
    this.character.ranking_points = (this.character.ranking_points || 0) + 1;
    this.hooks.onCharacterUpdate(this.character);
  }
  async allocateStat(stat) {
    if ((this.character.stat_points || 0) < 1) return;
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: "allocate_stat", stat }));
    } else if (this.demoMode) {
      this.character[stat] = (this.character[stat] || 0) + 1;
      this.character.stat_points -= 1; this.hooks.onCharacterUpdate(this.character);
      this.hooks.onToast("تم توزيع نقطة التطوير");
    } else this.hooks.onToast("خادم اللعبة غير متصل", true);
  }
  update(dt) {
    const left = this.keys.a || this.keys.arrowleft || this.keys.left, right = this.keys.d || this.keys.arrowright || this.keys.right;
    const up = this.keys.w || this.keys.arrowup || this.keys.up, down = this.keys.s || this.keys.arrowdown || this.keys.down;
    const dx = (right?1:0) - (left?1:0), dy = (down?1:0) - (up?1:0);
    this.player.moving = Boolean(dx || dy);
    if (dx) this.player.facing = dx > 0 ? 1 : -1;
    if (this.demoMode || !this.connected) {
      const len = Math.hypot(dx,dy) || 1; const speed = 180 + (this.character.agility_stat || 0)*3;
      this.player.x = Math.max(55,Math.min(WORLD.width-55,this.player.x + dx/len*speed*dt));
      this.player.y = Math.max(65,Math.min(WORLD.height-65,this.player.y + dy/len*speed*dt));
      for (const monster of this.monsters) if (!monster.alive && monster.respawn && performance.now() > monster.respawn) { monster.alive=true; monster.hp=monster.max_hp; monster.respawn=0; }
      const now = performance.now(); if (now - this.lastInput > 50) this.lastInput = now;
    } else if (this.socket?.readyState === WebSocket.OPEN) {
      const now = performance.now(); if (now-this.lastInput>50) {
        this.lastInput=now; this.socket.send(JSON.stringify({type:"input",keys:{left:Boolean(left),right:Boolean(right),up:Boolean(up),down:Boolean(down)}}));
      }
    }
  }
  loop(now) {
    if (!this.running) return;
    const dt = Math.min(.05,(now-this.lastTime)/1000); this.lastTime=now; this.frame += dt*10;
    this.update(dt); this.draw(); requestAnimationFrame((time)=>this.loop(time));
  }
  draw() {
    const ctx=this.ctx, w=this.canvas.width, h=this.canvas.height;
    const cameraX=Math.max(0,Math.min(WORLD.width-w,this.player.x-w/2));
    const cameraY=Math.max(0,Math.min(WORLD.height-h,this.player.y-h/2));
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(this.terrain, cameraX, cameraY, w, h, 0, 0, w, h);
    ctx.save(); ctx.translate(-cameraX,-cameraY);
    for (const m of this.monsters) if(m.alive!==false && m.hp>0) this.drawSlime(ctx,m);
    for (const p of this.remotePlayers) this.drawPlayer(ctx,p,true);
    this.drawPlayer(ctx,this.player,false);
    ctx.restore();
    ctx.fillStyle="rgba(2,12,21,.55)";ctx.fillRect(14,14,180,42);ctx.fillStyle="#d9f5ff";ctx.font="bold 12px Cairo";ctx.fillText("MEADOWVALE",26,31);ctx.fillStyle="#83b4ce";ctx.font="10px Cairo";ctx.fillText("منطقة البداية · المستوى 1–20",26,46);
  }
  drawMeadow(ctx) {
    ctx.fillStyle="#4d9b56";ctx.fillRect(0,0,WORLD.width,WORLD.height);
    // Reproducible pixel-grass texture.
    for(let y=0;y<WORLD.height;y+=28)for(let x=0;x<WORLD.width;x+=28){const n=((x*17+y*31)%23);ctx.fillStyle=n<7?"#55a85b":n<13?"#4b9553":"#509b55";ctx.fillRect(x,y,28,28);if(n<4){ctx.fillStyle="#91cb68";ctx.fillRect(x+7,y+8,4,4);ctx.fillRect(x+18,y+17,3,3);}}
    // Main pale stone path and a small stream.
    ctx.fillStyle="#c9bd8c";ctx.beginPath();ctx.moveTo(0,710);ctx.lineTo(520,640);ctx.lineTo(920,710);ctx.lineTo(1360,680);ctx.lineTo(2200,760);ctx.lineTo(2200,850);ctx.lineTo(1360,770);ctx.lineTo(910,800);ctx.lineTo(500,730);ctx.lineTo(0,800);ctx.closePath();ctx.fill();
    ctx.fillStyle="#62b9d0";ctx.beginPath();ctx.moveTo(0,1120);ctx.bezierCurveTo(420,1000,520,1230,900,1110);ctx.bezierCurveTo(1250,1000,1530,1100,2200,980);ctx.lineTo(2200,1050);ctx.bezierCurveTo(1530,1175,1250,1070,900,1190);ctx.bezierCurveTo(520,1310,420,1080,0,1200);ctx.closePath();ctx.fill();
    ctx.fillStyle="#d5c69a";ctx.fillRect(860,1068,170,20);ctx.fillRect(875,1088,15,65);ctx.fillRect(1000,1088,15,65);
    // Castle ruins in the distance.
    this.drawCastle(ctx,1640,200);
    // Trees and rocks.
    for(let i=0;i<55;i++){const x=(i*317+173)%WORLD.width,y=(i*191+113)%WORLD.height;if((y>680&&y<850)||(y>1040&&y<1240))continue;this.drawTree(ctx,x,y,0.75+(i%4)*.12);}
    for(let i=0;i<28;i++){const x=(i*233+90)%WORLD.width,y=(i*149+90)%WORLD.height;ctx.fillStyle="#87918c";ctx.fillRect(x,y,20,12);ctx.fillStyle="#a9b2a3";ctx.fillRect(x+4,y-4,10,7);}
    // Flowers.
    for(let i=0;i<90;i++){const x=(i*127+47)%WORLD.width,y=(i*211+78)%WORLD.height;ctx.fillStyle="#f6f0d6";ctx.fillRect(x,y,5,5);ctx.fillStyle="#e9bb61";ctx.fillRect(x+2,y+2,2,2);}
  }
  drawTree(ctx,x,y,s=1){ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.fillStyle="#70452e";ctx.fillRect(-6,4,13,38);ctx.fillStyle="#265a3d";ctx.fillRect(-29,-19,58,35);ctx.fillStyle="#327b49";ctx.fillRect(-22,-31,43,37);ctx.fillStyle="#6aaa55";ctx.fillRect(-13,-29,20,9);ctx.fillRect(10,-14,12,9);ctx.restore();}
  drawCastle(ctx,x,y){ctx.fillStyle="#52677f";ctx.fillRect(x,y+40,300,140);ctx.fillStyle="#849eb3";ctx.fillRect(x+20,y+15,50,165);ctx.fillRect(x+110,y-28,62,208);ctx.fillRect(x+215,y+2,52,178);ctx.fillStyle="#324f72";ctx.fillRect(x+20,y,50,16);ctx.fillRect(x+110,y-43,62,18);ctx.fillRect(x+215,y-12,52,18);ctx.fillStyle="#284c72";ctx.fillRect(x+125,y+115,30,65);ctx.fillStyle="#91bdd0";ctx.fillRect(x+38,y+55,12,24);ctx.fillRect(x+132,y+25,14,27);ctx.fillRect(x+230,y+45,12,22);}
  drawSlime(ctx,m){const img=this.slimeImage;const sx=Math.floor(this.frame%8)*128; if(img.complete&&img.naturalWidth>=128){ctx.drawImage(img,sx,0,128,128,m.x-38,m.y-42,76,76);}else{ctx.fillStyle="#66df72";ctx.beginPath();ctx.ellipse(m.x,m.y,25,18,0,0,Math.PI*2);ctx.fill();}ctx.fillStyle="#172c30";ctx.fillRect(m.x-25,m.y-50,50,5);ctx.fillStyle="#76ef85";ctx.fillRect(m.x-25,m.y-50,50*Math.max(0,m.hp/m.max_hp),5);ctx.fillStyle="#f2ffe9";ctx.font="10px Cairo";ctx.textAlign="center";ctx.fillText("Green Slime",m.x,m.y-56);ctx.textAlign="start";}
  drawPlayer(ctx,p,remote){const def=CLASSES[p.class_id||this.character.class_id]||CLASSES.wizard;const sprites=this.characterImages[def.id];const moving=Boolean(p.moving);const img=moving?sprites?.run:sprites?.idle;const total=moving?sprites?.runFrames:sprites?.idleFrames;const frame=Math.floor(this.frame*(moving?1.2:.5))%(total||1);ctx.save();if((p.facing||1)<0){ctx.translate(p.x*2,0);ctx.scale(-1,1);}if(img?.complete&&img.naturalWidth>=128){ctx.drawImage(img,frame*128,0,128,128,p.x-46,p.y-55,92,92);}else{ctx.fillStyle="#d9f1ff";ctx.fillRect(p.x-12,p.y-20,24,35);}ctx.restore();ctx.fillStyle=remote?"#bbd9eb":"#ffffff";ctx.font="bold 11px Cairo";ctx.textAlign="center";ctx.fillText(p.display_name|| (remote?"Player":this.character.display_name||"You"),p.x,p.y-60);ctx.textAlign="start";}
}
