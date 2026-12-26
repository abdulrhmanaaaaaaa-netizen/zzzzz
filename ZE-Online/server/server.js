import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import webpush from "web-push";

dotenv.config();
const { SUPABASE_URL } = process.env;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const PORT = Number(process.env.PORT || 8080);
const ALLOWED_ORIGINS = (process.env.CLIENT_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173").split(",").map(x => x.trim()).filter(Boolean);
const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:security@example.com";

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY. Copy server/.env.example to server/.env.");
  process.exit(1);
}
const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
const pushEnabled = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
if (pushEnabled) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const sessions = new Map();
const WORLD = { width: 2200, height: 1500 };
function createMonsters() {
  return Array.from({ length: 12 }, (_, i) => ({
    id: `meadowvale-slime-${i + 1}`, kind: i % 4 === 0 ? "blue_slime" : "green_slime",
    x: 300 + (i % 4) * 330 + Math.random() * 55,
    y: 270 + Math.floor(i / 4) * 300 + Math.random() * 45,
    hp: i % 4 === 0 ? 60 : 40, max_hp: i % 4 === 0 ? 60 : 40, alive: true, respawn_at: 0,
  }));
}
const sharedMonsters = createMonsters();

function send(ws, payload) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload)); }
function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-credentials", "true");
  }
  res.setHeader("access-control-allow-headers", "authorization,content-type");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
}
async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 32768) throw new Error("Request body is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
async function authenticateRequest(req) {
  const authorization = req.headers.authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) throw Object.assign(new Error("Sign-in required."), { status: 401 });
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw Object.assign(new Error("Invalid or expired session."), { status: 401 });
  const { data: roleRow, error: roleError } = await admin.from("user_roles").select("role").eq("user_id", data.user.id).maybeSingle();
  if (roleError) throw Object.assign(new Error("Could not verify account permissions. Run migration 002."), { status: 503 });
  return { user: data.user, role: roleRow?.role || "player" };
}
function requireDeveloper(account) {
  if (account.role !== "developer") throw Object.assign(new Error("Developer permission required."), { status: 403 });
}
async function loadEquipmentStats(characterId) {
  const totals = { power: 0, agility: 0, protection: 0, health: 0 };
  const { data, error } = await admin.from("character_equipment").select("item_catalog(stats)").eq("character_id", characterId);
  if (error) return totals;
  for (const row of data || []) {
    const stats = row.item_catalog?.stats || {};
    for (const key of Object.keys(totals)) totals[key] += Number(stats[key] || 0);
  }
  return totals;
}
function withEquipmentBonuses(character, stats) {
  return { ...character, bonus_power: stats.power || 0, bonus_agility: stats.agility || 0,
    bonus_protection: stats.protection || 0, bonus_health: stats.health || 0 };
}

async function ensureDeveloperLoadout(userId, characterRow) {
  const { data: roleRow } = await admin.from("user_roles").select("role").eq("user_id", userId).maybeSingle();
  if (roleRow?.role !== "developer") return characterRow;
  const { data: fresh, error: updateError } = await admin.from("characters").update({
    level: 120, xp: 0, stat_points: 0, health_stat: 999, agility_stat: 999,
    power_stat: 999, protection_stat: 999, ranking_points: 999999999, boss_kills: 999999,
  }).eq("id", characterRow.id).eq("user_id", userId).select().single();
  if (updateError) throw updateError;
  const { data: catalog, error: catalogError } = await admin.from("item_catalog").select("item_id");
  if (!catalogError && catalog?.length) {
    const rows = catalog.map(item => ({ character_id: characterRow.id, item_id: item.item_id, quantity: 9999 }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await admin.from("inventory_items").upsert(rows.slice(i, i + 100), { onConflict: "character_id,item_id" });
      if (error) throw error;
    }
  }
  await admin.from("game_wallets").upsert({ character_id: characterRow.id, gold: 999999999 }, { onConflict: "character_id" });
  const weapon = ({ wizard: "weapon_wizard_6", guardian: "weapon_guardian_6", ninja: "weapon_ninja_6", samurai: "weapon_samurai_6" })[fresh.class_id] || "weapon_samurai_6";
  const equip = [
    ["weapon", weapon], ["helmet", "armor_helmet_6"], ["chest", "armor_chest_6"], ["gloves", "armor_gloves_6"],
    ["boots", "armor_boots_6"], ["outfit", "outfit_7"], ["accessory", "astral_seal"],
  ].map(([slot, item_id]) => ({ character_id: fresh.id, slot, item_id }));
  await admin.from("character_equipment").upsert(equip, { onConflict: "character_id,slot" });
  return fresh;
}

async function handleApi(req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/health" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, service: "ZE Online Server", players: sessions.size, push: pushEnabled, version: "1.2.0" });
  }
  try {
    if (url.pathname === "/api/announcements" && req.method === "GET") {
      await authenticateRequest(req);
      const { data, error } = await admin.from("announcements").select("id,author_label,title,body,created_at").order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return sendJson(res, 200, { announcements: data || [] });
    }
    if (url.pathname === "/api/notifications/subscribe" && req.method === "POST") {
      if (!pushEnabled) return sendJson(res, 503, { error: "Browser push is not configured. Add VAPID keys to the server and public key to the web config." });
      const account = await authenticateRequest(req); const body = await readJson(req);
      const sub = body.subscription;
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return sendJson(res, 400, { error: "Invalid push subscription." });
      const { error } = await admin.from("push_subscriptions").upsert({ user_id: account.user.id, endpoint: sub.endpoint, subscription: sub }, { onConflict: "endpoint" });
      if (error) throw error;
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === "/api/notifications/unsubscribe" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { error } = await admin.from("push_subscriptions").delete().eq("user_id", account.user.id).eq("endpoint", body.endpoint || "");
      if (error) throw error;
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === "/api/game/craft" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { data, error } = await admin.rpc("ze_craft_item", { p_user_id: account.user.id, p_recipe_id: String(body.recipeId || "") });
      if (error) throw error;
      return sendJson(res, 200, data);
    }
    if (url.pathname === "/api/game/trade" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { data, error } = await admin.rpc("ze_vendor_trade", { p_user_id: account.user.id, p_item_id: String(body.itemId || ""), p_quantity: Math.max(1, Math.min(999, Number(body.quantity) || 1)), p_action: String(body.action || "") });
      if (error) throw error;
      return sendJson(res, 200, data);
    }
    if (url.pathname === "/api/game/equip" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { data, error } = await admin.rpc("ze_equip_item", { p_user_id: account.user.id, p_item_id: String(body.itemId || ""), p_slot: String(body.slot || "") });
      if (error) throw error;
      for (const session of sessions.values()) if (session.userId === account.user.id) {
        session.equipmentStats = await loadEquipmentStats(session.character.id);
        session.character = withEquipmentBonuses(session.character, session.equipmentStats);
      }
      return sendJson(res, 200, data);
    }
    if (url.pathname === "/api/game/quest/start" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { data, error } = await admin.rpc("ze_start_quest", { p_user_id: account.user.id, p_quest_id: String(body.questId || "") });
      if (error) throw error;
      return sendJson(res, 200, data);
    }
    if (url.pathname === "/api/game/quest/claim" && req.method === "POST") {
      const account = await authenticateRequest(req); const body = await readJson(req);
      const { data, error } = await admin.rpc("ze_claim_quest", { p_user_id: account.user.id, p_quest_id: String(body.questId || "") });
      if (error) throw error;
      return sendJson(res, 200, data);
    }
    if (url.pathname === "/api/developer/overview" && req.method === "GET") {
      const account = await authenticateRequest(req); requireDeveloper(account);
      const [users, characters, announcements] = await Promise.all([
        admin.from("player_profiles").select("user_id", { count: "exact", head: true }),
        admin.from("characters").select("id", { count: "exact", head: true }),
        admin.from("announcements").select("id", { count: "exact", head: true }),
      ]);
      return sendJson(res, 200, { users: users.count || 0, characters: characters.count || 0, announcements: announcements.count || 0, online: sessions.size, pushEnabled });
    }
    if (url.pathname === "/api/developer/announcement" && req.method === "POST") {
      const account = await authenticateRequest(req); requireDeveloper(account);
      const body = await readJson(req);
      const title = String(body.title || "").trim().slice(0, 90);
      const message = String(body.body || "").trim().slice(0, 1200);
      if (!title || !message) return sendJson(res, 400, { error: "اكتب عنوان الإشعار ونصه." });
      const { data: row, error } = await admin.from("announcements").insert({
        author_user_id: account.user.id,
        author_label: String(account.user.email || "ZE Developer").slice(0, 120), title, body: message,
      }).select("id,author_label,title,body,created_at").single();
      if (error) throw error;
      let pushSent = 0, pushFailed = 0;
      if (pushEnabled) {
        const { data: subs } = await admin.from("push_subscriptions").select("id,endpoint,subscription");
        const payload = JSON.stringify({ title: `ZE · ${title}`, body: message, url: "/" });
        const results = await Promise.allSettled((subs || []).map(async s => {
          try { await webpush.sendNotification(s.subscription, payload); pushSent++; }
          catch (err) {
            pushFailed++;
            if ([404, 410].includes(err.statusCode)) await admin.from("push_subscriptions").delete().eq("id", s.id);
          }
        }));
      }
      return sendJson(res, 201, { ok: true, announcement: row, pushSent, pushFailed, pushEnabled });
    }
    return sendJson(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("API error:", error.message);
    return sendJson(res, error.status || 500, { error: error.message || "Server error" });
  }
}

const httpServer = http.createServer((req, res) => { void handleApi(req, res); });
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
httpServer.on("upgrade", (request, socket, head) => {
  const origin = request.headers.origin;
  if (origin && !ALLOWED_ORIGINS.includes(origin)) { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
  if (request.url !== "/game") { socket.destroy(); return; }
  wss.handleUpgrade(request, socket, head, ws => wss.emit("connection", ws, request));
});
function xpForNext(level) { return Math.floor(45 + level * level * 2.5); }
function safeCharacter(row, equipmentStats = { power:0, agility:0, protection:0, health:0 }) {
  return withEquipmentBonuses({ id: row.id, user_id: row.user_id, display_name: row.display_name, class_id: row.class_id,
    level: row.level, xp: row.xp, stat_points: row.stat_points, health_stat: row.health_stat,
    agility_stat: row.agility_stat, power_stat: row.power_stat, protection_stat: row.protection_stat,
    ranking_points: row.ranking_points, boss_kills: row.boss_kills, region_id: row.region_id || "meadowvale" }, equipmentStats);
}
async function persistCharacter(session) {
  const { error } = await admin.from("characters").update({
    level: session.character.level, xp: session.character.xp, stat_points: session.character.stat_points,
    health_stat: session.character.health_stat, agility_stat: session.character.agility_stat,
    power_stat: session.character.power_stat, protection_stat: session.character.protection_stat,
    ranking_points: session.character.ranking_points, boss_kills: session.character.boss_kills,
  }).eq("id", session.character.id).eq("user_id", session.userId);
  if (error) console.error("Character save failed:", error.message);
}
async function addItem(characterId, itemId, amount) {
  if (amount < 1) return;
  const { data: existing, error: readError } = await admin.from("inventory_items").select("id,quantity").eq("character_id", characterId).eq("item_id", itemId).maybeSingle();
  if (readError) throw readError;
  const { error } = await admin.from("inventory_items").upsert({ character_id: characterId, item_id: itemId, quantity: (existing?.quantity || 0) + amount }, { onConflict: "character_id,item_id" });
  if (error) throw error;
}

async function progressPlayerQuests(characterId, kills = 0, gathered = 0) {
  const { data: rows, error } = await admin.from("player_quests")
    .select("quest_id,progress,quests(objective,objective_target)")
    .eq("character_id", characterId).eq("status", "active");
  if (error || !rows?.length) return;
  for (const row of rows) {
    const objective = row.quests?.objective || "";
    const amount = objective.includes("اهزم") ? kills : objective.includes("اجمع") ? gathered : 0;
    if (!amount) continue;
    const target = row.quests?.objective_target || 1;
    const progress = Math.min(target, row.progress + amount);
    await admin.from("player_quests").update({ progress, status: progress >= target ? "completed" : "active" })
      .eq("character_id", characterId).eq("quest_id", row.quest_id).eq("status", "active");
  }
}

wss.on("connection", ws => {
  let session = null, authPending = false;
  const authTimeout = setTimeout(() => { if (!session) ws.close(4401, "Authentication required"); }, 7000);
  ws.on("message", async raw => {
    let message;
    try { message = JSON.parse(raw.toString()); } catch { return send(ws, { type: "error", message: "Invalid message" }); }
    if (!session) {
      if (authPending || message.type !== "auth" || typeof message.token !== "string") return ws.close(4401, "Authenticate first");
      authPending = true;
      try {
        const { data: authData, error: authError } = await admin.auth.getUser(message.token);
        if (authError || !authData.user) throw new Error("Invalid session. Please sign in again.");
        const user = authData.user;
        let { data: character, error } = await admin.from("characters").select("*").eq("user_id", user.id).single();
        if (error || !character) throw new Error("No ZE character was found for this account.");
        const { data: roleRow } = await admin.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
        const role = roleRow?.role || "player";
        if (role === "developer") character = await ensureDeveloperLoadout(user.id, character);
        const equipmentStats = await loadEquipmentStats(character.id);
        session = { ws, userId: user.id, role, equipmentStats, character: safeCharacter(character, equipmentStats), x: 620, y: 460, facing: 1, moving: false,
          keys: { left: false, right: false, up: false, down: false }, monsters: sharedMonsters, lastAttack: 0 };
        sessions.set(ws, session); clearTimeout(authTimeout);
        send(ws, { type: "authenticated", role, character: session.character });
      } catch (error) {
        send(ws, { type: "error", message: error.message || "Authentication failed" });
        ws.close(4403, "Authentication failed");
      }
      return;
    }
    if (message.type === "input") {
      const k = message.keys || {};
      session.keys = { left: !!k.left, right: !!k.right, up: !!k.up, down: !!k.down };
    } else if (message.type === "attack") {
      const now = Date.now();
      if (now - session.lastAttack < 450) return;
      session.lastAttack = now;
      const monster = sharedMonsters.find(m => m.id === message.target_id && m.alive && m.hp > 0);
      if (!monster) return;
      if (Math.hypot(monster.x - session.x, monster.y - session.y) > 125) {
        send(ws, { type: "event", event: "error", message: "اقترب أكثر من الوحش." }); return;
      }
      const classDamage = { wizard: 12, guardian: 10, ninja: 11, samurai: 13 }[session.character.class_id] || 10;
      monster.hp -= session.role === "developer" ? 999999 : classDamage + (session.character.power_stat + (session.equipmentStats?.power || 0)) * 2;
      if (monster.hp <= 0) {
        monster.hp = 0; monster.alive = false; monster.respawn_at = now + 10000;
        const xp = session.character.level >= 120 ? 0 : 30;
        session.character.xp += xp; session.character.ranking_points += session.role === "developer" ? 0 : 1;
        while (session.character.level < 120 && session.character.xp >= xpForNext(session.character.level)) {
          session.character.xp -= xpForNext(session.character.level); session.character.level += 1; session.character.stat_points += 1;
        }
        const gel = Math.random() < .72 ? 1 + Math.floor(Math.random() * 2) : 0;
        const herb = Math.random() < .12 ? 1 : 0; const ore = Math.random() < .035 ? 1 : 0;
        const hide = Math.random() < .055 ? 1 : 0; const wood = Math.random() < .045 ? 1 : 0; const mana = Math.random() < .025 ? 1 : 0;
        try {
          if (gel) await addItem(session.character.id, "slime_gel", gel);
          if (herb) await addItem(session.character.id, "green_herb", herb);
          if (ore) await addItem(session.character.id, "iron_ore", ore);
          if (hide) await addItem(session.character.id, "beast_hide", hide);
          if (wood) await addItem(session.character.id, "hardwood", wood);
          if (mana) await addItem(session.character.id, "mana_dust", mana);
        } catch (err) { console.error("Inventory save failed:", err.message); }
        await progressPlayerQuests(session.character.id, 1, gel + herb + ore + hide + wood + mana);
        await persistCharacter(session);
        const drops = [gel ? `Slime Gel ×${gel}` : "", herb ? "Green Herb ×1" : "", ore ? "Iron Ore ×1" : "", hide ? "Beast Hide ×1" : "", wood ? "Hardwood ×1" : "", mana ? "Mana Dust ×1" : ""].filter(Boolean);
        send(ws, { type: "event", event: "monster_killed", xp, drop: drops.join(" · ") || "لا توجد موارد", character: session.character });
      }
    } else if (message.type === "allocate_stat") {
      const valid = ["health_stat", "agility_stat", "power_stat", "protection_stat"];
      if (!valid.includes(message.stat) || session.character.stat_points < 1) {
        send(ws, { type: "event", event: "error", message: "لا توجد نقطة تطوير متاحة." }); return;
      }
      session.character[message.stat] += 1; session.character.stat_points -= 1;
      await persistCharacter(session);
      send(ws, { type: "event", event: "stat_allocated", character: session.character });
    }
  });
  ws.on("close", () => { clearTimeout(authTimeout); sessions.delete(ws); });
  ws.on("error", error => console.error("WebSocket error:", error.message));
});

let lastTick = Date.now();
setInterval(() => {
  const now = Date.now(); const dt = Math.min(.1, (now - lastTick) / 1000); lastTick = now;
  for (const session of sessions.values()) {
    const k = session.keys; const dx = (k.right ? 1 : 0) - (k.left ? 1 : 0); const dy = (k.down ? 1 : 0) - (k.up ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1; session.moving = Boolean(dx || dy);
    if (dx) session.facing = dx > 0 ? 1 : -1;
    const speed = 180 + (session.character.agility_stat + (session.equipmentStats?.agility || 0)) * 3;
    session.x = Math.max(55, Math.min(WORLD.width - 55, session.x + dx / len * speed * dt));
    session.y = Math.max(65, Math.min(WORLD.height - 65, session.y + dy / len * speed * dt));
  }
  for (const monster of sharedMonsters) if (!monster.alive && monster.respawn_at && now >= monster.respawn_at) {
    monster.alive = true; monster.hp = monster.max_hp; monster.respawn_at = 0;
  }
  const allPlayers = [...sessions.values()];
  for (const session of allPlayers) {
    const players = allPlayers.filter(p => p !== session).map(p => ({ id: p.userId, x: p.x, y: p.y, facing: p.facing,
      moving: p.moving, class_id: p.character.class_id, display_name: p.character.display_name, role: p.role }));
    send(session.ws, { type: "state", self: { id: session.userId, x: session.x, y: session.y, facing: session.facing, moving: session.moving },
      players, monsters: sharedMonsters.map(m => ({ id: m.id, kind: m.kind, x: m.x, y: m.y, hp: m.hp, max_hp: m.max_hp, alive: m.alive })), character: session.character });
  }
}, 100);

httpServer.listen(PORT, () => console.log(`ZE Online Server 1.2 listening on :${PORT} (push: ${pushEnabled ? "on" : "off"})`));
