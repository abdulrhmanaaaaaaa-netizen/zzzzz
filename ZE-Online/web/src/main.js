import { CONFIG, isSupabaseConfigured } from "./config.js";
import { CLASSES, ITEMS } from "./catalog.js";
import { GameWorld } from "./game.js";
import { REGIONS, BOSSES, ITEMS_CATALOG, RECIPES, QUESTS } from "./world-data.js";

const $ = (selector) => document.querySelector(selector);
const screens = { auth: $("#auth-screen"), classes: $("#class-screen"), game: $("#game-screen") };
const authMessage = $("#auth-message");
let supabase = null;
let currentUser = null;
let character = null;
let game = null;
let authMode = "login";
let demoMode = false;
let accessToken = null;
let currentRole = "player";
let announcementChannel = null;

if (isSupabaseConfigured()) {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.121.0");
  supabase = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") {
      $("#auth-form").classList.add("hidden"); $("#password-update-form").classList.remove("hidden");
      setAuthMessage("أدخل كلمة مرور جديدة لحسابك.");
    }
  });
  const { data: { session } } = await supabase.auth.getSession();
  const recoveryMode = window.location.hash.includes("type=recovery") || new URLSearchParams(window.location.search).get("type") === "recovery";
  if (recoveryMode && session?.user) {
    $("#auth-form").classList.add("hidden"); $("#password-update-form").classList.remove("hidden");
    setAuthMessage("أدخل كلمة مرور جديدة لحسابك.");
  } else if (session?.user) await openAccount(session.user, session.access_token);
} else {
  authMessage.textContent = "Supabase غير مُعد بعد. يمكنك تجربة اللعبة محليًا، أو أضف مفاتيح مشروعك في src/config.js لتفعيل تسجيل الدخول والحفظ السحابي.";
}

function showScreen(name) {
  Object.entries(screens).forEach(([key, node]) => node.classList.toggle("hidden", key !== name));
}

function setAuthMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("toast-error", isError);
}

document.querySelectorAll("[data-auth-tab]").forEach((button) => button.addEventListener("click", () => {
  authMode = button.dataset.authTab;
  document.querySelectorAll("[data-auth-tab]").forEach((item) => item.classList.toggle("active", item === button));
  $("#auth-submit").textContent = authMode === "login" ? "تسجيل الدخول" : "إنشاء الحساب";
  $("#password").autocomplete = authMode === "login" ? "current-password" : "new-password";
}));

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return setAuthMessage("إعداد Supabase مطلوب لتسجيل الدخول. استخدم وضع التجربة أو أكمل ملف الإعدادات.", true);
  const email = $("#email").value.trim();
  const password = $("#password").value;
  const submit = $("#auth-submit");
  submit.disabled = true;
  try {
    const result = authMode === "login"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { display_name: email.split("@")[0] } } });
    if (result.error) throw result.error;
    if (authMode === "signup" && !result.data.session) {
      setAuthMessage("تم إنشاء الحساب. افتح رسالة التأكيد التي وصلتك إلى بريدك الإلكتروني، ثم ارجع وسجل الدخول.");
    } else if (result.data.user) {
      await openAccount(result.data.user, result.data.session?.access_token || null);
    }
  } catch (error) {
    setAuthMessage(error.message || "تعذر تسجيل الدخول.", true);
  } finally { submit.disabled = false; }
});

$("#google-login").addEventListener("click", async () => {
  if (!supabase) return setAuthMessage("أضف بيانات Supabase أولًا لتفعيل تسجيل Google.", true);
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
  if (error) setAuthMessage(error.message, true);
});

$("#forgot-password").addEventListener("click", async () => {
  if (!supabase) return setAuthMessage("أضف بيانات Supabase أولًا لتفعيل استعادة كلمة المرور.", true);
  const email = $("#email").value.trim();
  if (!email) return setAuthMessage("اكتب بريدك الإلكتروني أولًا.", true);
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
  if (error) setAuthMessage(error.message, true);
  else setAuthMessage("تم إرسال رابط الاستعادة إلى بريدك الإلكتروني. افتحه للعودة وتعيين كلمة مرور جديدة.");
});

$("#password-update-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  const password = $("#new-password").value;
  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) return setAuthMessage(error.message, true);
  $("#auth-form").classList.remove("hidden"); $("#password-update-form").classList.add("hidden");
  window.history.replaceState({}, document.title, window.location.pathname);
  if (data.user) await openAccount(data.user, (await supabase.auth.getSession()).data.session?.access_token || null);
});

async function openAccount(user, token) {
  currentUser = user;
  accessToken = token;
  demoMode = false;
  currentRole = "player";
  try {
    const { data: roleData } = await supabase.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
    currentRole = roleData?.role === "developer" ? "developer" : "player";
  } catch { currentRole = "player"; }
  $("#developer-action").classList.toggle("hidden", currentRole !== "developer");
  setupAnnouncementRealtime();
  const { data, error } = await supabase.from("characters").select("*").eq("user_id", user.id).maybeSingle();
  if (error) {
    setAuthMessage(`تعذر قراءة الشخصية: ${error.message}. تأكد من تشغيل الملف supabase/migrations/001_ze_core.sql.`, true);
    showScreen("auth");
    return;
  }
  if (data) {
    character = data;
    enterGame();
  } else {
    showScreen("classes");
    $("#class-message").textContent = "اختر فئتك. الاختيار مرتبط بالشخصية ولا يمكن تغييره بعد الإنشاء.";
  }
}

document.querySelectorAll(".class-card").forEach((button) => button.addEventListener("click", async () => {
  const classId = button.dataset.class;
  const def = CLASSES[classId];
  if (!def) return;
  document.querySelectorAll(".class-card").forEach((card) => card.classList.toggle("selected", card === button));
  $("#class-message").textContent = "جارٍ إنشاء الشخصية...";
  if (demoMode) {
    character = demoCharacter(classId);
    localStorage.setItem("ze_demo_character", JSON.stringify(character));
    enterGame();
    return;
  }
  const displayName = currentUser.user_metadata?.display_name || currentUser.email?.split("@")[0] || "Adventurer";
  const { data, error } = await supabase.from("characters").insert({
    user_id: currentUser.id, display_name: displayName, class_id: classId,
    level: 1, xp: 0, stat_points: 0, health_stat: 0, agility_stat: 0,
    power_stat: 0, protection_stat: 0, ranking_points: 0, boss_kills: 0,
  }).select().single();
  if (error) {
    $("#class-message").textContent = error.code === "23505" ? "لديك شخصية بالفعل. أعد تحميل الصفحة." : `تعذر إنشاء الشخصية: ${error.message}`;
    return;
  }
  character = data;
  enterGame();
}));

function demoCharacter(classId) {
  const saved = localStorage.getItem("ze_demo_character");
  if (saved) {
    try { const parsed = JSON.parse(saved); if (parsed.class_id === classId) return parsed; } catch { /* reset invalid demo save */ }
  }
  return {
    id: "demo-character", user_id: "guest", display_name: "مغامر تجريبي", class_id: classId,
    level: 1, xp: 0, stat_points: 0, health_stat: 0, agility_stat: 0,
    power_stat: 0, protection_stat: 0, ranking_points: 0, boss_kills: 0,
  };
}

$("#demo-login").addEventListener("click", () => {
  demoMode = true; currentUser = { id: "guest", email: "guest@local", user_metadata: { display_name: "مغامر تجريبي" } };
  const saved = localStorage.getItem("ze_demo_character");
  if (saved) {
    try { character = JSON.parse(saved); enterGame(); return; } catch { localStorage.removeItem("ze_demo_character"); }
  }
  showScreen("classes");
  $("#class-message").textContent = "وضع تجريبي محلي: تقدمك محفوظ على هذا المتصفح فقط.";
});

$("#back-auth").addEventListener("click", () => { demoMode = false; showScreen("auth"); });

function enterGame() {
  showScreen("game");
  $("#footer-user").textContent = demoMode ? "GUEST DEMO" : `${currentUser.email || "PLAYER"}${currentRole === "developer" ? " · DEVELOPER" : ""}`;
  $("#connection-state").textContent = demoMode ? "● تجريبي محلي" : "● جارٍ الاتصال";
  $("#connection-state").className = demoMode ? "status-dot offline" : "status-dot";
  if (game) game.destroy();
  game = new GameWorld($("#world"), character, {
    demoMode,
    accessToken,
    onCharacterUpdate: (nextCharacter) => {
      character = { ...character, ...nextCharacter };
      if (demoMode) localStorage.setItem("ze_demo_character", JSON.stringify(character));
      renderCharacter();
    },
    onConnection: (online, text) => {
      $("#connection-state").textContent = online ? "● متصل" : `● ${text || "غير متصل"}`;
      $("#connection-state").className = `status-dot ${online ? "online" : "offline"}`;
    },
    onToast: showToast,
  });
  game.start();
  renderCharacter();
}

function renderCharacter() {
  if (!character) return;
  const def = CLASSES[character.class_id] || CLASSES.wizard;
  const level = character.level || 1;
  const xpNeed = Math.floor(45 + level * level * 2.5);
  $("#player-portrait").src = def.portrait;
  $("#player-name").textContent = `${character.display_name || "مغامر إلدوريا"}${currentRole === "developer" ? " ★" : ""}`;
  $("#player-class").textContent = `${def.name} · ${def.ar}`;
  $("#player-level").textContent = `LEVEL ${level}`;
  $("#top-player-name").textContent = character.display_name || "مغامر";
  $("#top-level").textContent = `LV. ${level}`;
  $("#xp-text").textContent = `${character.xp || 0} / ${xpNeed}`;
  $("#xp-bar").style.width = `${Math.min(100, (character.xp || 0) / xpNeed * 100)}%`;
  const maxHp = 100 + (character.health_stat || 0) * 10 + (character.bonus_health || 0);
  $("#hp-text").textContent = `${maxHp} / ${maxHp}`;
  $("#hp-bar").style.width = "100%";
  $("#power-text").textContent = 12 + ((character.power_stat || 0) + (character.bonus_power || 0)) * 2;
  $("#stat-points").textContent = character.stat_points || 0;
  $("#stat-health").textContent = character.health_stat || 0;
  $("#stat-agility").textContent = character.agility_stat || 0;
  $("#stat-power").textContent = character.power_stat || 0;
  $("#stat-protection").textContent = character.protection_stat || 0;
  document.querySelectorAll(".plus").forEach((btn) => btn.disabled = (character.stat_points || 0) < 1);
}

$(".stat-list").addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-stat]");
  if (!btn || !game || (character.stat_points || 0) < 1) return;
  await game.allocateStat(btn.dataset.stat);
});

$("#modal-close").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (event) => { if (event.target.id === "modal") closeModal(); });
function closeModal() { $("#modal").classList.add("hidden"); }
function showModal(title, html) { $("#modal-title").textContent = title; $("#modal-content").innerHTML = html; $("#modal").classList.remove("hidden"); }

function showToast(message, error = false) {
  const toast = $("#toast"); toast.textContent = message; toast.classList.toggle("toast-error", error); toast.classList.add("show");
  clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

document.querySelectorAll("[data-panel]").forEach((button) => button.addEventListener("click", () => openPanel(button.dataset.panel)));
async function openPanel(panel) {
  if (panel === "character") {
    const def = CLASSES[character.class_id];
    showModal("الشخصية", `<div class="detail-row"><span>الاسم</span><b>${escapeHtml(character.display_name || "Adventurer")}</b></div><div class="detail-row"><span>الفئة</span><b>${def.name} — ${def.ar}</b></div><div class="detail-row"><span>المستوى</span><b>${character.level}</b></div><div class="detail-row"><span>نقاط التصنيف</span><b>${character.ranking_points || 0}</b></div><div class="detail-row"><span>هزائم الزعماء</span><b>${character.boss_kills || 0}</b></div><p class="notice">${def.description}</p>`);
  } else if (panel === "inventory") {
    if (demoMode) {
      const items = JSON.parse(localStorage.getItem("ze_demo_inventory") || '{"slime_gel":0,"green_herb":0}');
      showInventory(items);
    } else {
      const { data, error } = await supabase.from("inventory_items").select("item_id,quantity").eq("character_id", character.id).gt("quantity", 0);
      if (error) return showModal("المخزون", `<p class="warning-box">تعذر تحميل المخزون: ${escapeHtml(error.message)}</p>`);
      showInventory(Object.fromEntries((data || []).map((row) => [row.item_id, row.quantity])));
    }
  } else if (panel === "ranking") {
    if (demoMode) return showModal("التصنيف العالمي", `<div class="warning-box">وضع التجربة غير متصل بالتصنيف العالمي. سجّل الدخول باستخدام Supabase للمشاركة في الترتيب الحقيقي.</div>`);
    const classNames = { wizard: "Wizard", guardian: "Guardian", ninja: "Ninja", samurai: "Samurai" };
    showModal("التصنيف العالمي · TOP 100", `<div class="rank-tabs"><button class="active" data-rank-filter="all">العام</button><button data-rank-filter="wizard">السحرة</button><button data-rank-filter="guardian">الحراس</button><button data-rank-filter="ninja">النينجا</button><button data-rank-filter="samurai">الساموراي</button></div><div id="rank-list"><div class="empty-state">جارٍ تحميل التصنيف...</div></div>`);
    const renderRanks = async (filter) => {
      $("#rank-list").innerHTML = `<div class="empty-state">جارٍ تحميل التصنيف...</div>`;
      let query = supabase.from("global_leaderboard").select("display_name,class_id,level,ranking_points,boss_kills").order("ranking_points", { ascending: false }).order("level", { ascending: false }).limit(100);
      if (filter !== "all") query = query.eq("class_id", filter);
      const { data, error } = await query;
      if (error) { $("#rank-list").innerHTML = `<div class="warning-box">${escapeHtml(error.message)}</div>`; return; }
      const rows = data || [];
      $("#rank-list").innerHTML = rows.length ? rows.map((row, index) => `<div class="rank-row"><span class="rank-number">${index + 1}</span><div><b>${escapeHtml(row.display_name || "Player")}</b><small>${classNames[row.class_id] || row.class_id} · LV ${row.level}</small></div><em>${row.ranking_points || 0} PTS</em></div>`).join("") : `<div class="empty-state">لا توجد نتائج في هذا التصنيف بعد.</div>`;
    };
    renderRanks("all");
    document.querySelectorAll("[data-rank-filter]").forEach((button) => button.addEventListener("click", () => {
      document.querySelectorAll("[data-rank-filter]").forEach((item) => item.classList.toggle("active", item === button));
      renderRanks(button.dataset.rankFilter);
    }));
  } else if (panel === "bosses") {
    showModal("زعماء العالم", BOSSES.map(b => `<div class="detail-row"><span>${escapeHtml(b.name)} · ${escapeHtml(b.regionAr)}</span><b>LV ${b.level} · فريق ${b.recommendedParty}</b></div>`).join("") + `<p class="notice">تحديات الزعماء الجماعية مصممة لأربعة لاعبين وبمستوى موصى به 50+. تشغيل غرف الزعماء المتزامنة يحتاج خادم معارك مخصصًا قبل الإطلاق العام.</p>`);
  } else if (panel === "world") {
    showModal("خريطة العالم والممالك", `<div class="content-grid">${REGIONS.map((r,i)=>`<article class="content-card"><div class="content-icon">${r.icon}</div><b>${escapeHtml(r.name)} · ${escapeHtml(r.ar)}</b><small>المستويات ${r.minLevel}–${r.maxLevel}</small><p>${escapeHtml(r.description)}</p><em>الزعيم: ${escapeHtml(r.boss.name)}</em></article>`).join("")}</div><p class="notice">بوابات المناطق ومشاهدها التفصيلية جاهزة كبيانات عالم؛ ربط الانتقال الفعلي بخريطة مستقلة لكل مملكة يحتاج مراحل تطوير لاحقة.</p>`);
  } else if (panel === "codex") {
    renderCodex("all");
  } else if (panel === "forge") {
    renderForge();
  } else if (panel === "market") {
    renderMarket();
  } else if (panel === "quests") {
    await renderQuests();
  } else if (panel === "notifications") {
    await renderNotifications();
  } else if (panel === "guilds") {
    showModal("النقابات Guilds", `<div class="warning-box">تم تجهيز مخطط جداول النقابات والأعضاء والصلاحيات في قاعدة البيانات. إنشاء النقابات وطلبات الانضمام ومحادثة النقابة وإدارتها لم تُفعّل بعد كواجهة لعب.</div>`);
  } else if (panel === "developer") {
    if (currentRole !== "developer" || demoMode) return showToast("هذه اللوحة لحسابات المطورين فقط.", true);
    await renderDeveloperPanel();
  }
}
}

function showInventory(items) {
  const rows = Object.entries(items).filter(([,qty]) => qty > 0).sort((a,b)=>a[0].localeCompare(b[0]));
  const html = rows.map(([key,qty]) => {
    const item = ITEMS_CATALOG.find(it=>it.id===key) || ITEMS[key] || {ar:key,name:key,rarity:"Common",category:"material"};
    const slot = item.category === "weapon" ? "weapon" : item.category === "outfit" ? "outfit" : item.category === "accessory" ? "accessory" : item.category === "armor" ? key.replace(/^armor_(helmet|chest|gloves|boots)_.*$/, "$1") : "";
    const equip = slot && !demoMode ? `<button class="mini-button" data-game-action="equip" data-item="${escapeHtml(key)}" data-slot="${slot}">تجهيز</button>` : "";
    const sell = !demoMode && ["material","potion","accessory"].includes(item.category) ? `<button class="mini-button" data-game-action="sell" data-item="${escapeHtml(key)}">بيع 1</button>` : "";
    return `<div class="item-card"><span class="item-icon">${item.category === "weapon" ? "⚔️" : item.category === "armor" ? "🛡️" : item.category === "potion" ? "🧪" : item.category === "material" ? "💎" : "✦"}</span><div class="item-meta"><b>${escapeHtml(item.ar)}</b><small>${escapeHtml(item.name)} · ${escapeHtml(item.rarity)} · ${escapeHtml(item.category)}</small></div><strong>× ${qty}</strong>${equip}${sell}</div>`;
  }).join("");
  showModal("المخزون", html ? `<div class="inventory-grid">${html}</div>` : `<div class="empty-state">المخزون فارغ حاليًا. ابدأ بجمع الموارد من الوحوش.</div>`);
}

async function apiRequest(path, method="GET", body=null) {
  if (!accessToken) throw new Error("سجّل الدخول أولًا.");
  const response = await fetch(`${CONFIG.API_BASE_URL.replace(/\/$/, "")}${path}`, {
    method, headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  return result;
}

function renderCodex(filter="all") {
  const categories = [["all","الكل"],["weapon","الأسلحة"],["armor","الدروع"],["outfit","الأزياء"],["accessory","الإكسسوارات"],["potion","الجرعات"],["material","الموارد"]];
  const filtered = filter === "all" ? ITEMS_CATALOG : ITEMS_CATALOG.filter(i=>i.category===filter);
  showModal("دليل عناصر ZE · 102 عنصر", `<div class="rank-tabs">${categories.map(([id,label])=>`<button class="${filter===id?"active":""}" data-content-filter="${id}">${label}</button>`).join("")}</div><div class="inventory-grid">${filtered.map(i=>`<div class="item-card"><span class="item-icon">${i.category==="weapon"?"⚔️":i.category==="armor"?"🛡️":i.category==="potion"?"🧪":i.category==="material"?"💎":"✦"}</span><div class="item-meta"><b>${escapeHtml(i.ar)}</b><small>${escapeHtml(i.name)} · ${escapeHtml(i.rarity)} · LV ${i.level}</small></div><strong>${i.price} G</strong></div>`).join("")}</div>`);
}

function renderForge() {
  const html = RECIPES.map(r=>`<article class="recipe-card"><div><b>${escapeHtml(r.ar)}</b><small>${escapeHtml(r.name)} · ${r.gold} Gold</small><p>المكونات: ${Object.entries(r.ingredients).map(([id,n])=>`${escapeHtml(ITEMS_CATALOG.find(i=>i.id===id)?.ar||id)} ×${n}`).join("، ")}</p></div><button class="mini-button" data-game-action="craft" data-recipe="${r.id}" ${demoMode?"disabled":""}>صناعة</button></article>`).join("");
  showModal("الحداد والصناعة · كتاب الوصفات", `${html}<p class="notice">الصناعة تُنفّذ داخل قاعدة البيانات في معاملة واحدة، وتُخصم المكونات والعملة قبل إضافة الناتج.</p>`);
}

async function renderMarket() {
  if (demoMode) return showModal("السوق", `<div class="warning-box">السوق السحابي يحتاج إلى تسجيل الدخول بحساب Supabase.</div>`);
  const { data: wallet } = await supabase.from("game_wallets").select("gold").eq("character_id", character.id).maybeSingle();
  const goods = ITEMS_CATALOG.filter(i=>["material","potion","accessory"].includes(i.category));
  showModal("سوق إلدوريا", `<div class="wallet-line">رصيدك: <b>${Number(wallet?.gold||0).toLocaleString()} Gold</b></div><div class="inventory-grid">${goods.map(i=>`<div class="item-card"><span class="item-icon">${i.category==="potion"?"🧪":"💎"}</span><div class="item-meta"><b>${escapeHtml(i.ar)}</b><small>${escapeHtml(i.name)} · ${i.price} Gold</small></div><button class="mini-button" data-game-action="buy" data-item="${i.id}">شراء</button></div>`).join("")}</div><p class="notice">أسعار الشراء من المتجر ثابتة حاليًا. البيع يعيد نصف قيمة المتجر. سوق اللاعبين المباشر يحتاج واجهة تداول وإتمام صفقة بين طرفين.</p>`);
}

async function renderQuests() {
  if (demoMode) return showModal("لوحة المهمات", `<div class="warning-box">سجّل الدخول لحفظ تقدم المهمات سحابيًا.</div>`);
  const { data: active, error } = await supabase.from("player_quests").select("quest_id,progress,status").eq("character_id", character.id);
  if (error) return showModal("المهمات", `<div class="warning-box">${escapeHtml(error.message)}</div>`);
  const map = Object.fromEntries((active||[]).map(q=>[q.quest_id,q]));
  showModal("لوحة المهمات", QUESTS.map(q=>{
    const state=map[q.id]; const status=state?.status||"available";
    const action = status==="completed" ? `<button class="mini-button" data-game-action="quest-claim" data-quest="${q.id}">استلام المكافأة</button>` : status==="active" ? `<span class="pill">${state.progress}/${q.target}</span>` : status==="claimed" ? `<span class="pill">تم الاستلام</span>` : `<button class="mini-button" data-game-action="quest-start" data-quest="${q.id}">قبول</button>`;
    return `<article class="recipe-card"><div><b>${escapeHtml(q.ar)}</b><small>${escapeHtml(REGIONS.find(r=>r.id===q.regionId)?.ar||q.regionId)} · مستوى ${q.minLevel}+</small><p>${escapeHtml(q.objective)} · ${q.target} · المكافأة ${q.rewardXp} EXP و${q.rewardGold} Gold</p></div>${action}</article>`;
  }).join(""));
}

async function renderNotifications() {
  if (demoMode) return showModal("إشعارات ZE", `<div class="warning-box">الإشعارات العامة متاحة للحسابات المسجلة فقط.</div>`);
  let announcements=[];
  try { announcements=(await apiRequest("/api/announcements")).announcements||[]; }
  catch(error) { return showModal("إشعارات ZE", `<div class="warning-box">${escapeHtml(error.message)}</div>`); }
  showModal("إعلانات وإشعارات ZE", `<div class="notification-tools"><button class="mini-button" data-game-action="push-enable">تفعيل إشعارات المتصفح</button><small>تصل الإعلانات داخل اللعبة، ويمكن تفعيل إشعارات الجهاز عندما تكون VAPID مهيأة.</small></div>${announcements.length?announcements.map(a=>`<article class="announcement-card"><b>${escapeHtml(a.title)}</b><small>${escapeHtml(a.author_label)} · ${new Date(a.created_at).toLocaleString("ar-EG")}</small><p>${escapeHtml(a.body)}</p></article>`).join(""):`<div class="empty-state">لا توجد إعلانات بعد.</div>`}`);
}

async function renderDeveloperPanel() {
  let stats={users:"—",characters:"—",announcements:"—",online:"—",pushEnabled:false};
  try { stats=await apiRequest("/api/developer/overview"); } catch(error) { showToast(error.message,true); }
  showModal("لوحة المطورين · DEVELOPER", `<div class="admin-stats"><div><b>${stats.users}</b><small>حساب عضو</small></div><div><b>${stats.characters}</b><small>شخصية</small></div><div><b>${stats.online}</b><small>متصل الآن</small></div><div><b>${stats.announcements}</b><small>إعلان منشور</small></div></div><p class="notice">صلاحية المطور: مستوى 120، جميع الخصائص، كل عناصر الكتالوج ×9999، 999,999,999 Gold، ومعدات أسطورية. إرسال إعلان ينشره لكل أعضاء ZE.</p><form id="announcement-form" class="admin-form"><label for="announcement-title">عنوان الإشعار</label><input id="announcement-title" maxlength="90" required placeholder="إعلان من فريق ZE"><label for="announcement-body">رسالة لجميع الأعضاء</label><textarea id="announcement-body" maxlength="1200" rows="4" required placeholder="اكتب الإعلان هنا..."></textarea><button class="btn primary full" type="submit">إرسال لجميع الأعضاء</button></form><div class="detail-row"><span>إشعارات المتصفح</span><b>${stats.pushEnabled?"VAPID مفعّل":"تحتاج إعداد VAPID"}</b></div>`);
}

async function enableBrowserPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("متصفحك لا يدعم إشعارات الويب.");
  if (!CONFIG.VAPID_PUBLIC_KEY || CONFIG.VAPID_PUBLIC_KEY.includes("PASTE_")) throw new Error("أضف VAPID_PUBLIC_KEY في web/src/config.js أولًا.");
  const permission=await Notification.requestPermission();
  if (permission!=="granted") throw new Error("لم يتم منح إذن الإشعارات.");
  const registration=await navigator.serviceWorker.ready;
  const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64ToBytes(CONFIG.VAPID_PUBLIC_KEY)});
  await apiRequest("/api/notifications/subscribe","POST",{subscription:subscription.toJSON()});
  showToast("تم تفعيل إشعارات ZE على هذا الجهاز.");
}
function base64ToBytes(value) { const padding="=".repeat((4-value.length%4)%4); const raw=atob((value+padding).replace(/-/g,"+").replace(/_/g,"/")); return Uint8Array.from([...raw].map(c=>c.charCodeAt(0))); }
function setupAnnouncementRealtime() {
  if (!supabase || announcementChannel) return;
  announcementChannel=supabase.channel("ze-global-announcements").on("postgres_changes",{event:"INSERT",schema:"public",table:"announcements"},payload=>{
    const a=payload.new||{}; showToast(`إعلان ZE: ${a.title||"رسالة جديدة"}`);
  }).subscribe();
}

const modalContent=$("#modal-content");
modalContent.addEventListener("click", async event=>{
  const tab=event.target.closest("[data-content-filter]");
  if(tab) return renderCodex(tab.dataset.contentFilter);
  const btn=event.target.closest("[data-game-action]"); if(!btn) return;
  const action=btn.dataset.gameAction; btn.disabled=true;
  try {
    if(action==="push-enable") { await enableBrowserPush(); return; }
    if(action==="craft") { await apiRequest("/api/game/craft","POST",{recipeId:btn.dataset.recipe}); showToast("تمت الصناعة بنجاح."); return renderForge(); }
    if(action==="buy") { await apiRequest("/api/game/trade","POST",{action:"buy",itemId:btn.dataset.item,quantity:1}); showToast("تم الشراء بنجاح."); return renderMarket(); }
    if(action==="sell") { await apiRequest("/api/game/trade","POST",{action:"sell",itemId:btn.dataset.item,quantity:1}); showToast("تم البيع بنجاح."); return renderMarket(); }
    if(action==="equip") { await apiRequest("/api/game/equip","POST",{itemId:btn.dataset.item,slot:btn.dataset.slot}); showToast("تم تجهيز العنصر."); }
    if(action==="quest-start") { await apiRequest("/api/game/quest/start","POST",{questId:btn.dataset.quest}); showToast("تم قبول المهمة."); return renderQuests(); }
    if(action==="quest-claim") { const result=await apiRequest("/api/game/quest/claim","POST",{questId:btn.dataset.quest}); character={...character,level:result.level,xp:result.xp,stat_points:result.stat_points}; renderCharacter(); showToast(`استلمت ${result.reward_xp} EXP و${result.reward_gold} Gold`); return renderQuests(); }
  } catch(error) { showToast(error.message||"تعذر تنفيذ العملية.",true); }
  finally { btn.disabled=false; }
});
modalContent.addEventListener("submit",async event=>{
  if(event.target.id!=="announcement-form") return;
  event.preventDefault();
  const submit=event.target.querySelector("button[type=submit]"); submit.disabled=true;
  try {
    const result=await apiRequest("/api/developer/announcement","POST",{title:$("#announcement-title").value,body:$("#announcement-body").value});
    showToast(`تم إرسال الإعلان. إشعارات الجهاز المرسلة: ${result.pushSent||0}`);
    await renderDeveloperPanel();
  } catch(error) { showToast(error.message,true); }
  finally { submit.disabled=false; }
});

if ("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));

function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]); }

$("#logout").addEventListener("click", async () => {
  if (game) { game.destroy(); game = null; }
  if (!demoMode && supabase) await supabase.auth.signOut();
  currentUser = null; character = null; accessToken = null; demoMode = false; currentRole = "player";
  if (announcementChannel && supabase) { supabase.removeChannel(announcementChannel); announcementChannel=null; }
  $("#developer-action").classList.add("hidden");
  showScreen("auth"); closeModal();
});
