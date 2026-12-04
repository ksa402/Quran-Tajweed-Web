# Quran Tajweed Web — القرآن الكريم بالتجويد الملون (نسخة الويب)

> **Web-Native • On-Device AI Voice Tracking (Tilawa v2 Full via ONNX Runtime Web) • 604 Madinah Mushaf Fonts • 4 Eye-Comfort Themes • Arabic & English (RTL / LTR) • FOSS (MIT)**

- **🌐 جرب نسخة الويب مباشرة / Live Web App:** https://ksa402.github.io/Quran-Tajweed-Web/
- **📱 تطبيق الأندرويد الرسمي / Official Android App:** https://github.com/ksa402/Quran-Tajweed-Android
- **📜 الرخصة / License:** [MIT](./LICENSE)

---

## 📱 هل تريد تطبيق الأندرويد؟ / Want the Android App?

يمكنك تحميل **تطبيق الأندرويد الأصلي** (يعمل 100% بدون إنترنت، متوفر عبر GitHub Releases و Obtainium / Orion) من المستودع الرسمي للتطبيق:
👉 **[تحميل تطبيق الأندرويد — Quran-Tajweed-Android](https://github.com/ksa402/Quran-Tajweed-Android)**

You can download the **native Android application** (100% offline, available via GitHub Releases, Obtainium and Orion) from the official Android repository:
👉 **[Download Android App — Quran-Tajweed-Android](https://github.com/ksa402/Quran-Tajweed-Android)**

---

## العربية

نسخة ويب كاملة ومبنية للويب أساساً لقراءة القرآن الكريم برسم المصحف الشريف (**604 خط أصلي من مجمع الملك فهد لطباعة المصحف الشريف**) مع تلوين أحكام التجويد السبعة بدقة عالية، وميزة **متابعة التلاوة والتمرير بالصوت عبر الذكاء الاصطناعي المحلي (`Tilawa v2 Full`)** داخل المتصفح مباشرة بدون إرسال أي صوت للخوادم.

### المميزات الرئيسية
- **متابعة التلاوة والتمرير بالصوت (ذكاء اصطناعي محلي في المتصفح):**
  - مدمج بمحرك **[Tilawa v2](https://github.com/yazinsai/tilawa)** الكامل (`tilawa-v2-full-c16-l128-int8`) ويعمل محلياً عبر `ONNX Runtime Web` (WebAssembly) — لا يتم رفع أو إرسال أي صوت للإنترنت.
  - يُحمَّل النموذج (65 MB) لمرة واحدة فقط من الإعدادات مع التحقق من بصمة SHA-256 ويُخزَّن محلياً في `Cache API` للعمل بدون إنترنت.
  - يدعم **القراءة المباشرة** من الصفحة الرئيسية (يتعرف على السورة والآية وينقلك إليها تلقائياً مع قفل السورة)، و**التمرير التلقائي بالصوت كلمة بكلمة**، و**الانتقال التلقائي للسورة التالية** (مفعّل افتراضياً، بعد ثانية ونصف من آخر كلمة مع بقاء التتبع شغالاً)، و**تنبيهات الأخطاء والتجاوز** (اختيارية)، وتخصيص شفافية التظليل والاهتزاز.
- **مصحف التجويد الملون والمصحف العادي:**
  - رسم عالي الدقة (HiDPI Canvas) لطبقات ألوان التجويد السبعة مع دليل تفاعلي للألوان، وإمكانية التبديل للمصحف العادي بلون موحد.
  - تحميل متدرج ذكي للسور الطويلة (5 أجزاء متتابعة) مع تمرير افتراضي فائق السرعة وتكبير خط فوري من `18` حتى `120` نقطة بعرض الشاشة الكامل.
- **4 سمات مريحة للعين:** أوليد (أسود عميق)، داكن كحلي، ورق دافئ (Sepia)، وأبيض نهاري.
- **أدوات قراءة متكاملة:** وضع ملء الشاشة (`Fullscreen`)، نزول تلقائي سلس بجميع السرعات (`0.25x` إلى `8.0x`)، إشارات مرجعية، تذكير بسورة الكهف يوم الجمعة، انتقال سريع لأي سورة وآية، بحث سريع بالاسم أو الصفحة أو رقم الآية (مثل `2:255`)، إبقاء الشاشة مضاءة (`Screen Wake Lock API`)، ونسخ احتياطي واستعادة بصيغة **XML** متوافقة 100% مع تطبيق الأندرويد.
- **دعم كامل للغتين العربية (RTL) والإنجليزية (LTR).**

### التشغيل والبناء محلياً
يتطلب Node.js 20 أو أحدث:

```bash
npm install
npm run dev      # تشغيل محلي على http://localhost:5173
npm run build    # بناء نسخة الإنتاج في مجلد dist/
```

---

## English

A fast, web-native edition of **Quran Tajweed** for reading the Noble Quran with authentic Madinah Mushaf calligraphy (**604 per-page King Fahd Complex fonts**), accurate **color-coded Tajweed** layers, and **on-device AI voice recitation tracking (`Tilawa v2 Full`)** running directly inside your browser via `ONNX Runtime Web` — zero audio ever leaves your device.

### Key Features
- **On-Device AI Voice Recitation Tracking:**
  - Powered by **[Tilawa v2](https://github.com/yazinsai/tilawa)** (`tilawa-v2-full-c16-l128-int8`) running locally via `ONNX Runtime Web` (WASM) with SHA-256 verification and `Cache API` offline persistence.
  - Supports **Direct Recitation** from the Home screen, **word-by-word voice-driven scrolling**, **auto-advance to the next surah** (ON by default, 1.5 s after the last word, tracking stays on), optional **mistake & skip highlights**, highlight opacity control, and vibration alerts.
- **Authentic Color-Coded Tajweed & Standard Mode:**
  - Crisp HiDPI HTML5 Canvas rendering of all 7 Tajweed rules + interactive Tajweed Color Guide, plus monochrome Standard Mushaf mode.
  - 5-chunk progressive loading for long Surahs + virtualized scrolling + instant full-width font scaling (`18–120 pt`).
- **4 Eye-Comfort Themes:** OLED Black, Dark Slate, Warm Sepia, and Daylight White.
- **Complete Reader Toolkit:** Fullscreen mode, smooth variable-speed auto-scroll (`0.25x–8.0x`), bookmarks, Friday Al-Kahf reminder, Quick Jump modal, instant search (Surah name, page number, or verse key like `2:255`), Screen Wake Lock, and **XML backup/restore** 100% compatible with the Android app.
- **Full Bilingual UI:** Arabic (RTL) & English (LTR).

### Local Development & Build
Requires Node.js 20+:

```bash
npm install
npm run dev      # Start dev server at http://localhost:5173
npm run build    # Build production bundle into dist/
```

---

## License & Credits / الرخصة والحقوق

- The [MIT License](./LICENSE) covers the application source code.
- The Quran fonts (King Fahd Quran Printing Complex) and Quran text/Tajweed data belong to their respective owners and remain subject to their terms.
- On-device voice recitation tracking uses **[Tilawa](https://github.com/yazinsai/tilawa)** (MIT License) and **ONNX Runtime Web** (MIT License).
- **Support Developer:** https://buymeacoffee.com/ksa402

## ☁️ Cloud sync (Google account) / المزامنة السحابية

Sign in with Google in **Settings → Account & Cloud Sync** to keep your last reading position (kept per device), bookmarks and reading history in sync with the Android app.
سجّل الدخول بحساب جوجل من **الإعدادات ← الحساب والمزامنة السحابية** لمزامنة آخر موضع (لكل جهاز) والعلامات المرجعية وسجل القراءة مع تطبيق الأندرويد.

- Sync is incremental and per record under `users/{uid}/sessions`, `/bookmarks` and `/devices`; only that user can read or write them (`firestore.rules`, with field validation). An old single `users/{uid}` XML document is imported once.
- **Auto-sync** is ON by default: changes are pushed every 30 s while you read (and when the tab is hidden/closed) and pulled every minute. Turn it off to use **Sync now** manually.
- The newest change to each record wins; removals sync too (kept as dated tombstones).
- Firebase is loaded only after you sign in, so the reader stays light for everyone else. It runs on the free Firebase (Spark) plan; no Analytics.
- Deploy rules: `firebase deploy --only firestore` (project `quran-tajweed-7e82f`).

## 🕘 Reading History / سجل القراءة

The clock icon next to Settings opens the Reading History: the surah, verse range and time of each reading session are recorded automatically (a verse counts once it has been in front of you for ~3 seconds). Sessions of the same surah on the same day whose verses connect are merged into one expandable card showing the latest reading time and where it was read (Android / Web); tapping a record opens it at the last verse read. The Continue card on the Home screen shows the last position on each device. Independent of bookmarks and of the "last position" marker; stored in the XML backup and synced to the cloud.

## 🧠 نموذج التتبع الصوتي والترخيص / Voice model & license

التطبيق والموقع يحمّلان نموذج **Tilawa v2** من نسخة منشورة في مستودعنا أولًا ([Release: model-v2-1](https://github.com/ksa402/Quran-Tajweed-Android/releases/tag/model-v2-1))، وإذا تعذّرت يرجعان إلى خادم tilawa.dev، مع التحقق من البصمة (SHA-256) دائمًا.
The app and the website download the **Tilawa v2** model from a mirror release of this project first ([Release: model-v2-1](https://github.com/ksa402/Quran-Tajweed-Android/releases/tag/model-v2-1)) and fall back to tilawa.dev, always checking the SHA-256.

- النموذج من مشروع [Tilawa](https://github.com/yazinsai/tilawa) (yazinsai). الأوزان بترخيص **CC BY 4.0** والكود MIT. النسخة غير معدّلة، والإشارة للمصدر وبياناته في `NOTICE-MODEL.txt` ضمن الإصدار.
- The model is by the [Tilawa](https://github.com/yazinsai/tilawa) project (yazinsai): weights under **CC BY 4.0**, code MIT. The copy is unmodified; attribution and data credits are in `NOTICE-MODEL.txt` in the release.
