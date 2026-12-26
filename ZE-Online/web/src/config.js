// ضع بيانات مشروعك هنا. لا تضع Secret Key في هذا الملف مطلقًا.
export const CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT_ID.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_YOUR_KEY_HERE",
  GAME_SERVER_URL: "ws://localhost:8080/game",
  API_BASE_URL: "http://localhost:8080",
  VAPID_PUBLIC_KEY: "PASTE_VAPID_PUBLIC_KEY_HERE",
};

export const isSupabaseConfigured = () =>
  CONFIG.SUPABASE_URL.startsWith("https://") &&
  !CONFIG.SUPABASE_URL.includes("YOUR_PROJECT") &&
  CONFIG.SUPABASE_PUBLISHABLE_KEY.length > 20 &&
  !CONFIG.SUPABASE_PUBLISHABLE_KEY.includes("YOUR_KEY_HERE");

export const isGameServerConfigured = () =>
  CONFIG.GAME_SERVER_URL.startsWith("ws://") || CONFIG.GAME_SERVER_URL.startsWith("wss://");
