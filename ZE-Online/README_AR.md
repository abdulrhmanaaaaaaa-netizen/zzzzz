# ZE Online — حزمة الإطلاق التجريبية الشاملة

**الإصدار:** 1.2.0 · **النوع:** لعبة أكشن RPG متعددة اللاعبين عبر المتصفح · **اللغة:** واجهة عربية مع أسماء عناصر إنجليزية

للبداية السريعة، افتح `START_HERE_AR.md` أولًا.

> هذه حزمة لعب موسعة وقابلة للنشر بعد إعداد حساباتك وخدماتك. ليست إصدار MMO تجاريًا مكتملًا بعد: قتال الزعماء الجماعي وغرفهم، التنقل الفعلي بين خرائط الممالك، النقابات الكاملة، وPvP ما زالت تحتاج تنفيذًا واختبارًا. لم أضع مفاتيح Supabase أو كلمات مرور داخل الملفات.

## ماذا تحتوي النسخة؟

- شاشة ترحيب وتسجيل ودخول بالبريد، تسجيل Google، واستعادة كلمة المرور عبر Supabase Auth.
- الشخصيات الأربع المستقلة: Wizard / Guardian / Ninja / Samurai، ولكل فئة صورة وSprite Sheet خاص.
- منطقة Meadowvale قابلة للعب مع حركة لوحة المفاتيح واللمس، ووحوش مشتركة بين الجلسات المتصلة بنفس خادم اللعبة.
- EXP، المستويات حتى 120، نقطة تطوير لكل مستوى، وتوزيع Health / Agility / Power / Protection.
- كتالوج محتوى: 6 مناطق، 30 وحشًا، 6 زعماء، 102 عنصرًا (أسلحة ودروع وأزياء وإكسسوارات وجرعات ومواد)، 12 وصفة، و18 مهمة.
- مخزون سحابي، موارد من الوحوش، سوق NPC للشراء والبيع، حدادة ووصفات صناعة، وتجهيز عناصر يتحقق منه الخادم.
- قبول المهمات وتقدم مهام قتل الوحوش وجمع الموارد واستلام المكافآت.
- تصنيف عالمي عام وتصنيفات بحسب الفئة.
- موجز إعلانات دائم وإشعارات فورية داخل اللعبة عبر Supabase Realtime.
- إشعارات متصفح Web Push اختيارية للأعضاء الذين يفعّلونها، بعد إعداد VAPID.
- لوحة مطورين محمية على الخادم، وإشعار عام لا يستطيع إرساله إلا حساب developer.
- PWA وملف Service Worker ليُثبت الموقع كتطبيق ويب على الأجهزة المتوافقة.

## حسابات المطورين

تتضمن قاعدة البيانات قائمة السماح التالية، وتُقارن الأحرف دون حساسية لحالة الأحرف:

- `Haider@gmail.com`
- `Omar@gmail.com`
- `Huang@gmail.com`

**لا توجد كلمات مرور مُنشأة مسبقًا.** أنشئ كل حساب من شاشة التسجيل في اللعبة أو من Supabase Auth باستخدام البريد نفسه، ثم أكمل تأكيد البريد/تسجيل Google حسب إعدادات مشروعك. بعد ذلك يسند التريغر دور `developer` تلقائيًا.

حساب المطور يحصل تلقائيًا على:

- Level 120.
- 999 نقطة في كل واحدة من الخصائص الأربع.
- 999,999,999 Gold.
- كمية 9,999 من كل عنصر في كتالوج اللعبة.
- معدات من أعلى درجة تناسب الفئة المختارة.
- الوصول إلى لوحة المطور وإرسال الإعلانات العامة.

صلاحيات المطور لا تُمنح من واجهة المتصفح ولا من `user_metadata`؛ تُمنح بواسطة قائمة بريد خاصة وتريغر داخل قاعدة البيانات. لا تضف بريدًا جديدًا إلى القائمة إلا إذا كنت تملك الحساب وتثق بصاحبه.

## إعداد Supabase

### الأسهل: ملف واحد

1. أنشئ مشروع Supabase جديدًا.
2. افتح **SQL Editor**.
3. افتح `supabase/SETUP_ALL.sql` وانسخ محتواه كاملًا ثم شغّله مرة واحدة.
4. احتفظ بنسخة من قاعدة البيانات قبل أي ترحيل إن كان لديك مشروع قديم.

يحتوي الملف الموحّد على المخطط الأساسي والأنظمة الإضافية. وملفات `supabase/migrations/001_ze_core.sql` و`002_ze_world_admin.sql` متاحة منفصلة إذا أردت تشغيلهما بالترتيب.

### إعداد مفاتيح Supabase

افتح **Settings → API Keys** في لوحة مشروعك، ثم انسخ:

- Project URL.
- Publishable Key (`sb_publishable_...`) إلى `web/src/config.js`.
- Secret Key (`sb_secret_...`) إلى `server/.env` فقط.

`web/src/config.js`:

```js
export const CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT_ID.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_YOUR_KEY",
  GAME_SERVER_URL: "wss://YOUR_SERVER_DOMAIN/game",
  API_BASE_URL: "https://YOUR_SERVER_DOMAIN",
  VAPID_PUBLIC_KEY: "YOUR_VAPID_PUBLIC_KEY"
};
```

لا تضع `SUPABASE_SECRET_KEY` في ملف الويب أو أي ملف يُرفع للمتصفح. استخدم المفتاح المنشور فقط في الواجهة والمفتاح السري في الخادم. توضح وثائق Supabase أن المفتاح السري يتجاوز RLS ويجب أن يبقى في مكونات الخادم فقط: https://supabase.com/docs/guides/getting-started/api-keys

### تسجيل Google

1. في Supabase افتح **Authentication → Providers → Google**.
2. أضف OAuth Client ID وClient Secret من مشروع Google Cloud الخاص بك.
3. انسخ Callback URL الذي يعرضه Supabase إلى إعدادات OAuth في Google.
4. أضف نطاق اللعبة النهائي ضمن **Authentication → URL Configuration → Redirect URLs**.
5. اختبر الدخول بحساب Google.

## إعداد الخادم

يتطلب Node.js 20 أو أحدث.

```bash
cd server
npm install
cp .env.example .env
```

املأ `server/.env`:

```env
SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
SUPABASE_SECRET_KEY=sb_secret_YOUR_PRIVATE_KEY
PORT=8080
CLIENT_ORIGINS=https://YOUR_WEB_DOMAIN
VAPID_PUBLIC_KEY=YOUR_VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY=YOUR_VAPID_PRIVATE_KEY
VAPID_SUBJECT=mailto:admin@your-domain.example
```

ثم شغّل:

```bash
npm start
```

تحقق من حالة الخادم عبر `https://YOUR_SERVER_DOMAIN/health`.

### تفعيل إشعارات المتصفح

بعد تثبيت الحزم، أنشئ مفتاحي VAPID من مجلد `server`:

```bash
npx web-push generate-vapid-keys
```

ضع المفتاح العام في `VAPID_PUBLIC_KEY` داخل `server/.env` و`VAPID_PUBLIC_KEY` داخل `web/src/config.js`. ضع المفتاح الخاص في `server/.env` فقط. أعد تشغيل الخادم. يحتاج Web Push إلى HTTPS وإذن إشعارات من كل عضو؛ الإعلانات داخل اللعبة تظهر للجميع المسجلين حتى لو لم يفعّلوا Push.

## تشغيل الواجهة محليًا

في Terminal آخر:

```bash
cd web
python -m http.server 5173
```

افتح `http://localhost:5173`. عند استخدام خادم محلي عدّل `CLIENT_ORIGINS` إلى `http://localhost:5173`، واجعل روابط API وWebSocket محلية (`http://localhost:8080` و`ws://localhost:8080/game`). وضع Demo متاح لتجربة الحركة فقط، ولا يشارك في البيانات السحابية.

## النشر على الإنترنت

### خادم اللعبة

يمكن نشر `server/` كخدمة Node على Render أو أي مضيف يدعم WebSocket:

- Build: `npm install`
- Start: `npm start`
- Health check: `/health`
- متغيرات البيئة: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `CLIENT_ORIGINS`, `PORT`, ومفاتيح VAPID.

يوجد `render.yaml` كبداية لإعداد الخدمة.

### واجهة اللعبة

ارفع محتويات `web/` إلى Netlify أو Cloudflare Pages أو استضافة ملفات ثابتة. مجلد النشر هو `web` ولا توجد خطوة build. بعد أن تحصل على نطاق الخادم، عدّل `GAME_SERVER_URL` إلى `wss://.../game` و`API_BASE_URL` إلى `https://...`، وأضف نطاق الواجهة إلى `CLIENT_ORIGINS` على الخادم.

## واجهات الخادم

- `GET /health` — حالة الخدمة وعدد المتصلين.
- `GET /api/announcements` — موجز الإعلانات للمستخدم المسجل.
- `POST /api/notifications/subscribe` و`/unsubscribe` — تسجيل Push على هذا الجهاز.
- `GET /api/developer/overview` — إحصاءات لوحة المطور.
- `POST /api/developer/announcement` — إرسال إعلان عام، ويتطلب دور developer.
- `POST /api/game/craft` — صناعة عنصر عبر معاملة قاعدة بيانات.
- `POST /api/game/trade` — شراء أو بيع عنصر من متجر NPC.
- `POST /api/game/equip` — تجهيز عنصر مع التحقق من الفئة والمستوى.
- `POST /api/game/quest/start` و`/claim` — قبول مهمة واستلام مكافأتها.
- WebSocket `/game` — التحقق من جلسة المستخدم ومزامنة الحالة والحركة والقتال.

جميع مسارات اللعب الإدارية والتحويلات الحساسة تتحقق من جلسة Supabase على الخادم؛ ولا يستطيع اللاعب منح نفسه رتبة مطور من المتصفح.

## ما لم يكتمل بعد — مهم قبل الإطلاق التجاري

- ست مناطق العالم موجودة في الكتالوج وقاعدة البيانات، لكن المشهد القابل للعب الآن هو Meadowvale فقط؛ لم يكتمل نظام بوابات السفر والخرائط الست.
- الوحوش في Meadowvale مشتركة بين اللاعبين على نفس عملية الخادم. لا توجد بعد إدارة غرف/مناطق متعددة الخوادم أو تخزين دائم لصحة الوحش عند إعادة تشغيل الخادم.
- الزعماء الستة موجودون ككتالوج، لكن القتال الجماعي الحقيقي لأربعة لاعبين ومراحل الزعيم ومكافأة الفريق لم يُنفّذ بعد.
- لا توجد بعد هجمات وحوش تؤثر على صحة اللاعب أو نظام موت/إنعاش مكتمل.
- النقابات ومخطط سوق اللاعبين المباشر موجودان كجداول أولية، لكن إنشاء النقابات والطلبات والصفقات بين اللاعبين لم تُفعّل.
- PvP والدردشة والإشراف المتقدم ومواسم التصنيف والنسخ الاحتياطي الآلي واختبارات الضغط والإطلاق متعدد الخوادم تحتاج تطويرًا.
- يجب إجراء مراجعة أمنية واختبار تحميل وتجربة فعلية مع حسابات متعددة قبل فتح اللعبة للجمهور.

## ملفات مهمة

- `web/src/world-data.js` — محتوى المناطق والوحوش والزعماء والعناصر والوصفات والمهمات والمهارات.
- `supabase/SETUP_ALL.sql` — إعداد قاعدة البيانات الكامل.
- `supabase/migrations/` — ملفات SQL المنفصلة.
- `server/server.js` — WebSocket وواجهات API الموثوقة.
- `server/.env.example` — نموذج إعدادات الخادم.
- `web/src/config.js` — بيانات الربط العامة للواجهة.
- `web/sw.js` و`web/manifest.webmanifest` — دعم تطبيق الويب وإشعارات المتصفح.
- `web/assets/LICENSES.txt` — ملاحظات تراخيص الأصول المرفقة.

## الأصول الفنية

الأصول جاءت من حزم CraftPix في ملف ZIP الأصلي الذي رفعته. راجع شروط كل حزمة والرخصة الحالية قبل استخدام اللعبة تجاريًا أو إعادة توزيع الصور. قائمة الحزم وروابط الترخيص موجودة في `web/assets/LICENSES.txt`.
