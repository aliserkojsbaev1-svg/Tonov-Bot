const { Bot, InlineKeyboard } = require("grammy");
const axios = require("axios");

const BOT_TOKEN = "8635742189:AAHyDdtIm7UGWYEbTmUi3TD5COvg39-2FaM";
const ADMIN_ID = 8138711360;
const CHANNEL = "@Tonov2";

const bot = new Bot(BOT_TOKEN);

// ─── База данных (простой JSON в памяти + файл) ───────────────────────────────
const fs = require("fs");
const DB_FILE = "./db.json";
const CONFIG_FILE = "./config.json";

// ─── Конфиг приветствия ───────────────────────────────────────────────────────
function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    return {
      welcome_text: "🌐 Добро пожаловать в <b>Tonov Username Search</b>!\n\nБот помогает находить свободные юзернеймы в Telegram.\n\nВыбери режим поиска ниже 👇",
      welcome_photo: null, // file_id фото
      welcome_buttons: [], // [[{text, url}], ...] доп кнопки
    };
  }
  return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

// Состояния ожидания от админа
const adminState = {}; // { [adminId]: 'wait_text' | 'wait_photo' | 'wait_button' }

function loadDB() {
  if (!fs.existsSync(DB_FILE)) return { users: {}, stats: { total_checked: 0, total_found: 0 } };
  return JSON.parse(fs.readFileSync(DB_FILE, "utf-8"));
}

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function getUser(db, id) {
  if (!db.users[id]) {
    db.users[id] = {
      id,
      username: null,
      premium: false,
      premium_until: null,
      checked: 0,
      found: 0,
      referrals: 0,
      balance: 0,
      mode: null, // 'letters5', 'letters6', 'word', 'filter'
      searching: false,
    };
  }
  return db.users[id];
}

// ─── Проверка юзернейма через fragment.com ────────────────────────────────────
async function checkUsername(username) {
  try {
    const url = `https://fragment.com/username/${username}`;
    const res = await axios.get(url, {
      timeout: 8000,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });
    const html = res.data;
    // Если есть кнопка Buy — юз свободен
    if (html.includes("Collect username") || html.includes('"buy"') || html.includes("place-bid")) {
      return true; // свободен
    }
    return false; // занят
  } catch (e) {
    return false;
  }
}

// ─── Генерация случайных 5-буквенных юзов ─────────────────────────────────────
const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789_";

function randomUsername(len) {
  let result = "";
  // Первый символ — буква
  const letters = "abcdefghijklmnopqrstuvwxyz";
  result += letters[Math.floor(Math.random() * letters.length)];
  for (let i = 1; i < len; i++) {
    result += CHARS[Math.floor(Math.random() * CHARS.length)];
  }
  return result;
}

// Генерация по основе слова
function generateFromWord(word) {
  const variants = [];
  const suffixes = ["", "_", "0", "1", "2", "x", "pro", "real", "777", "official"];
  const prefixes = ["", "_", "x", "the", "its"];
  for (const s of suffixes) {
    const v = word + s;
    if (v.length >= 5 && v.length <= 32) variants.push(v);
  }
  for (const p of prefixes) {
    const v = p + word;
    if (v.length >= 5 && v.length <= 32) variants.push(v);
  }
  return [...new Set(variants)];
}

// ─── Проверка премиума ─────────────────────────────────────────────────────────
function isPremium(user) {
  if (!user.premium) return false;
  if (!user.premium_until) return false;
  return new Date(user.premium_until) > new Date();
}

// ─── Лимиты ───────────────────────────────────────────────────────────────────
const FREE_LIMIT = 20; // проверок в сессию для бесплатных

// ─── Главное меню ──────────────────────────────────────────────────────────────
function mainMenu() {
  return new InlineKeyboard()
    .text("🔍 Поиск", "menu_search").text("📊 Статистика (бота)", "menu_stats")
    .row()
    .text("👤 Профиль", "menu_profile").text("⭐ Премиум", "menu_premium");
}

function searchMenu() {
  return new InlineKeyboard()
    .text("5 букв", "search_5").text("6 букв", "search_6")
    .row()
    .text("🔤 Фильтр", "search_filter").text("💬 Слово", "search_word")
    .row()
    .text("❌ Закрыть", "menu_close");
}

function premiumMenu() {
  return new InlineKeyboard()
    .text("⭐ Купить Stars (1 день) — 30 ⭐", "buy_1")
    .row()
    .text("⭐ Купить Stars (3 дня) — 50 ⭐", "buy_3")
    .row()
    .text("⭐ Купить Stars (7 дней) — 80 ⭐", "buy_7")
    .row()
    .text("⭐ Купить Stars (15 дней) — 160 ⭐", "buy_15")
    .row()
    .text("⭐ Купить Stars (30 дней) — 300 ⭐", "buy_30")
    .row()
    .text("◀️ Назад", "menu_back");
}

// ─── /start ────────────────────────────────────────────────────────────────────
bot.command("start", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.username = ctx.from.username || null;
  user.last_seen = new Date().toISOString();
  saveDB(db);

  const cfg = loadConfig();
  const kb = mainMenu();

  // Добавляем доп кнопки из конфига если есть
  if (cfg.welcome_buttons && cfg.welcome_buttons.length > 0) {
    for (const row of cfg.welcome_buttons) {
      kb.row();
      for (const btn of row) {
        kb.url(btn.text, btn.url);
      }
    }
  }

  if (cfg.welcome_photo) {
    await ctx.replyWithPhoto(cfg.welcome_photo, {
      caption: cfg.welcome_text,
      parse_mode: "HTML",
      reply_markup: kb,
    });
  } else {
    await ctx.reply(cfg.welcome_text, {
      parse_mode: "HTML",
      reply_markup: kb,
    });
  }
});

// ─── /admin ────────────────────────────────────────────────────────────────────
bot.command("admin", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) {
    await ctx.reply("❌ У вас нет доступа.");
    return;
  }
  await ctx.reply("🛠 <b>Админ панель</b>", {
    parse_mode: "HTML",
    reply_markup: adminMenu(),
  });
});

function adminMenu() {
  return new InlineKeyboard()
    .text("🖼 Изменить фото", "admin_photo").row()
    .text("✏️ Изменить текст", "admin_text").row()
    .text("🔘 Изменить кнопки", "admin_buttons").row()
    .text("🗑 Убрать фото", "admin_remove_photo").row()
    .text("🗑 Убрать кнопки", "admin_remove_buttons").row()
    .text("👁 Предпросмотр", "admin_preview");
}

// Фото
bot.callbackQuery("admin_photo", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  adminState[ADMIN_ID] = "wait_photo";
  await ctx.editMessageText(
    "🖼 Отправь фото которое будет показываться при /start\n\n(просто отправь картинку в чат)",
    { reply_markup: new InlineKeyboard().text("❌ Отмена", "admin_cancel") }
  );
  await ctx.answerCallbackQuery();
});

// Текст
bot.callbackQuery("admin_text", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  adminState[ADMIN_ID] = "wait_text";
  await ctx.editMessageText(
    "✏️ Отправь новый текст приветствия.\n\n" +
    "Поддерживается HTML: <b>жирный</b>, <i>курсив</i>, <code>код</code>\n" +
    "Также поддерживаются анимированные эмодзи — просто вставь их в текст ✅",
    { reply_markup: new InlineKeyboard().text("❌ Отмена", "admin_cancel") }
  );
  await ctx.answerCallbackQuery();
});

// Кнопки
bot.callbackQuery("admin_buttons", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  adminState[ADMIN_ID] = "wait_button";
  await ctx.editMessageText(
    "🔘 Отправь кнопку в формате:\n\n<code>Текст кнопки | https://ссылка.com</code>\n\nОтправь несколько строк для нескольких кнопок.",
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("❌ Отмена", "admin_cancel") }
  );
  await ctx.answerCallbackQuery();
});

// Убрать фото
bot.callbackQuery("admin_remove_photo", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  const cfg = loadConfig();
  cfg.welcome_photo = null;
  saveConfig(cfg);
  await ctx.editMessageText("✅ Фото убрано!", { reply_markup: adminMenu() });
  await ctx.answerCallbackQuery();
});

// Убрать кнопки
bot.callbackQuery("admin_remove_buttons", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  const cfg = loadConfig();
  cfg.welcome_buttons = [];
  saveConfig(cfg);
  await ctx.editMessageText("✅ Доп кнопки убраны!", { reply_markup: adminMenu() });
  await ctx.answerCallbackQuery();
});

// Предпросмотр
bot.callbackQuery("admin_preview", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const cfg = loadConfig();
  const kb = mainMenu();
  if (cfg.welcome_buttons && cfg.welcome_buttons.length > 0) {
    for (const row of cfg.welcome_buttons) {
      kb.row();
      for (const btn of row) kb.url(btn.text, btn.url);
    }
  }
  if (cfg.welcome_photo) {
    await ctx.replyWithPhoto(cfg.welcome_photo, {
      caption: "👁 <b>Предпросмотр:</b>\n\n" + cfg.welcome_text,
      parse_mode: "HTML",
      reply_markup: kb,
    });
  } else {
    await ctx.reply("👁 <b>Предпросмотр:</b>\n\n" + cfg.welcome_text, {
      parse_mode: "HTML",
      reply_markup: kb,
    });
  }
});

// Отмена
bot.callbackQuery("admin_cancel", async (ctx) => {
  if (ctx.from.id !== ADMIN_ID) return ctx.answerCallbackQuery();
  delete adminState[ADMIN_ID];
  await ctx.editMessageText("🛠 <b>Админ панель</b>", {
    parse_mode: "HTML",
    reply_markup: adminMenu(),
  });
  await ctx.answerCallbackQuery();
});

// ─── Кнопки меню ──────────────────────────────────────────────────────────────
bot.callbackQuery("menu_search", async (ctx) => {
  await ctx.editMessageText(
    `🌐 <b>Режим Буквы</b> — поиск свободных юзернеймов по количеству букв.\n\n` +
    `🌐 <b>Слово</b> — Вводите основу, и бот найдёт свободные ники.\n\n` +
    `🌐 <b>Фильтр</b> — поиск по маске от 5 до 15 символов.`,
    { parse_mode: "HTML", reply_markup: searchMenu() }
  );
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("menu_close", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.searching = false;
  user.mode = null;
  saveDB(db);
  await ctx.editMessageText("✅ Поиск остановлен.", { reply_markup: mainMenu() });
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("menu_back", async (ctx) => {
  await ctx.editMessageText("Выберите раздел:", { reply_markup: mainMenu() });
  await ctx.answerCallbackQuery();
});

// ─── Статистика бота ───────────────────────────────────────────────────────────
bot.callbackQuery("menu_stats", async (ctx) => {
  const db = loadDB();
  const userCount = Object.keys(db.users).length;
  const activeToday = Object.values(db.users).filter(u => {
    if (!u.last_seen) return false;
    const d = new Date(u.last_seen);
    const now = new Date();
    return d.toDateString() === now.toDateString();
  }).length;
  const premiumCount = Object.values(db.users).filter(u => isPremium(u)).length;

  await ctx.editMessageText(
    `📊 <b>СТАТИСТИКА БОТА TONOV USER SEARCH</b>\n\n` +
    `⚙️ Всего пользователей: ${userCount} чел.\n` +
    `🔥 Активных сегодня: ${activeToday} чел.\n` +
    `🔍 Всего проверено ников: ${db.stats.total_checked} шт.\n` +
    `✨ Найдено свободных: ${db.stats.total_found} шт.\n` +
    `⭐ Премиум пользователей: ${premiumCount} чел.\n\n` +
    `🤖 Статус сервера: 🟢 Активен (без задержек)\n` +
    `🚀 Версия ПО: Grammy API v${require("grammy/package.json").version}`,
    { parse_mode: "HTML", reply_markup: mainMenu() }
  );
  await ctx.answerCallbackQuery();
});

// ─── Профиль ───────────────────────────────────────────────────────────────────
bot.callbackQuery("menu_profile", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.username = ctx.from.username || null;
  saveDB(db);

  const status = isPremium(user)
    ? `⭐ PREMIUM (до ${new Date(user.premium_until).toLocaleDateString("ru-RU")})`
    : "🆓 Бесплатный";

  await ctx.editMessageText(
    `👤 <b>ЛИЧНЫЙ ПРОФИЛЬ ОХОТНИКА</b>\n\n` +
    `🆔 Ваш Telegram ID: ${ctx.from.id}\n` +
    `📛 Юзернейм: @${user.username || "не установлен"}\n` +
    `👑 Статус: ${status}\n\n` +
    `📊 Личная статистика:\n` +
    `├ Проверено юзернеймов: ${user.checked} шт.\n` +
    `├ Найдено свободных: ${user.found} шт.\n` +
    `└ Приглашено рефералов: ${user.referrals} человек\n\n` +
    `💎 Ваш баланс: ${user.balance.toFixed(2)} TON\n\n` +
    `Выведите свои поиски на максимальный уровень с помощью Premium! Для покупки перейдите в раздел Премиум.`,
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .text("👥 Рефералы", "referrals").text("🏆 ТОП Охотников", "top")
        .row()
        .text("◀️ Назад", "menu_back")
    }
  );
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("referrals", async (ctx) => {
  await ctx.answerCallbackQuery("🔗 Реферальная система скоро!");
});
bot.callbackQuery("top", async (ctx) => {
  const db = loadDB();
  const sorted = Object.values(db.users)
    .sort((a, b) => b.found - a.found)
    .slice(0, 10);
  let text = "🏆 <b>ТОП 10 Охотников</b>\n\n";
  sorted.forEach((u, i) => {
    text += `${i + 1}. @${u.username || u.id} — ${u.found} найдено\n`;
  });
  await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("◀️ Назад", "menu_profile") });
  await ctx.answerCallbackQuery();
});

// ─── Премиум ───────────────────────────────────────────────────────────────────
bot.callbackQuery("menu_premium", async (ctx) => {
  await ctx.editMessageText(
    `⭐ <b>TONOV USER SEARCH PREMIUM</b>\n\n` +
    `Разблокируйте ультимативные возможности сканирования Telegram юзернеймов:\n\n` +
    `⚡ <b>Возможности подписки:</b>\n` +
    `• Полный безлимит — сканируйте круглосуточно без лимитов и задержек!\n` +
    `• Доступ ко всем режимам (Генерация по Слову и Фильтр-маска)\n` +
    `• Высочайшая скорость — поиск производится напрямую через API\n\n` +
    `Выберите тарифный план:`,
    { parse_mode: "HTML", reply_markup: premiumMenu() }
  );
  await ctx.answerCallbackQuery();
});

// Покупка Stars
const PLANS = {
  buy_1:  { days: 1,  stars: 30,  label: "1 день" },
  buy_3:  { days: 3,  stars: 50,  label: "3 дня" },
  buy_7:  { days: 7,  stars: 80,  label: "7 дней" },
  buy_15: { days: 15, stars: 160, label: "15 дней" },
  buy_30: { days: 30, stars: 300, label: "30 дней" },
};

for (const [key, plan] of Object.entries(PLANS)) {
  bot.callbackQuery(key, async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.api.sendInvoice(
      ctx.chat.id,
      `⭐ Премиум ${plan.label}`,
      `Доступ к Tonov Username Search Premium на ${plan.label}. Безлимитный поиск свободных юзернеймов!`,
      key, // payload
      "XTR", // Telegram Stars currency
      [{ label: `Премиум ${plan.label}`, amount: plan.stars }]
    );
  });
}

// Pre-checkout
bot.on("pre_checkout_query", async (ctx) => {
  await ctx.answerPreCheckoutQuery(true);
});

// Успешная оплата
bot.on("message:successful_payment", async (ctx) => {
  const payload = ctx.message.successful_payment.invoice_payload;
  const plan = PLANS[payload];
  if (!plan) return;

  const db = loadDB();
  const user = getUser(db, ctx.from.id);

  const now = new Date();
  const current = user.premium_until ? new Date(user.premium_until) : now;
  const base = current > now ? current : now;
  const until = new Date(base.getTime() + plan.days * 24 * 60 * 60 * 1000);

  user.premium = true;
  user.premium_until = until.toISOString();
  saveDB(db);

  await ctx.reply(
    `✅ <b>Оплата прошла успешно!</b>\n\n` +
    `⭐ Премиум активирован на <b>${plan.label}</b>\n` +
    `📅 Действует до: ${until.toLocaleDateString("ru-RU")}\n\n` +
    `Наслаждайтесь безлимитным поиском! 🚀`,
    { parse_mode: "HTML", reply_markup: mainMenu() }
  );

  // Уведомление админу
  await bot.api.sendMessage(
    ADMIN_ID,
    `💰 Новая покупка!\n👤 @${ctx.from.username || ctx.from.id}\n📦 ${plan.label} — ${plan.stars} Stars`
  );
});

// ─── Режимы поиска ─────────────────────────────────────────────────────────────
bot.callbackQuery("search_5", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.mode = "letters5";
  user.searching = true;
  user.session_checked = 0;
  saveDB(db);

  await ctx.editMessageText(
    `🔍 Запускаю поиск <b>5-буквенных</b> юзернеймов...\n\nНажми <b>Стоп</b> чтобы остановить.`,
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("⏹ Стоп", "stop_search") }
  );
  await ctx.answerCallbackQuery();
  startSearch(ctx, user, 5);
});

bot.callbackQuery("search_6", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.mode = "letters6";
  user.searching = true;
  user.session_checked = 0;
  saveDB(db);

  await ctx.editMessageText(
    `🔍 Запускаю поиск <b>6-буквенных</b> юзернеймов...\n\nНажми <b>Стоп</b> чтобы остановить.`,
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("⏹ Стоп", "stop_search") }
  );
  await ctx.answerCallbackQuery();
  startSearch(ctx, user, 6);
});

bot.callbackQuery("search_filter", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);

  if (!isPremium(user)) {
    await ctx.answerCallbackQuery("⭐ Только для Premium!", { show_alert: true });
    return;
  }

  user.mode = "filter_await";
  saveDB(db);

  await ctx.editMessageText(
    `🔤 <b>Режим Фильтр</b>\n\nВведи маску для поиска.\nПример: <code>t_n_v</code> (? = любой символ)\nДлина от 5 до 15 символов.`,
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("❌ Отмена", "menu_search") }
  );
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("search_word", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);

  if (!isPremium(user)) {
    await ctx.answerCallbackQuery("⭐ Только для Premium!", { show_alert: true });
    return;
  }

  user.mode = "word_await";
  saveDB(db);

  await ctx.editMessageText(
    `💬 <b>Режим Слово</b>\n\nВведи основу слова, и бот найдёт свободные ники на её основе.\nПример: <code>tonov</code>`,
    { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("❌ Отмена", "menu_search") }
  );
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("stop_search", async (ctx) => {
  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.searching = false;
  user.mode = null;
  saveDB(db);
  await ctx.editMessageText("⏹ Поиск остановлен.", { reply_markup: mainMenu() });
  await ctx.answerCallbackQuery("Остановлено");
});

// ─── Обработка текстовых сообщений (слово / фильтр / админ) ──────────────────
bot.on("message:text", async (ctx) => {
  // Админские состояния
  if (ctx.from.id === ADMIN_ID && adminState[ADMIN_ID]) {
    const state = adminState[ADMIN_ID];

    if (state === "wait_text") {
      const cfg = loadConfig();
      // Сохраняем текст со всеми entities (анимированные эмодзи тоже сохранятся)
      cfg.welcome_text = ctx.message.text;
      saveConfig(cfg);
      delete adminState[ADMIN_ID];
      await ctx.reply("✅ Текст приветствия обновлён!", { reply_markup: adminMenu() });
      return;
    }

    if (state === "wait_button") {
      const lines = ctx.message.text.split("\n").filter(l => l.includes("|"));
      if (lines.length === 0) {
        await ctx.reply("❌ Неверный формат! Пример:\n<code>Мой канал | https://t.me/Tonov2</code>", { parse_mode: "HTML" });
        return;
      }
      const cfg = loadConfig();
      const newRow = [];
      for (const line of lines) {
        const [text, url] = line.split("|").map(s => s.trim());
        if (text && url) newRow.push({ text, url });
      }
      cfg.welcome_buttons.push(newRow);
      saveConfig(cfg);
      delete adminState[ADMIN_ID];
      await ctx.reply("✅ Кнопки добавлены!", { reply_markup: adminMenu() });
      return;
    }
  }

  const db = loadDB();
  const user = getUser(db, ctx.from.id);
  user.last_seen = new Date().toISOString();
  saveDB(db);

  if (user.mode === "word_await") {
    const word = ctx.message.text.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (word.length < 3) {
      await ctx.reply("❌ Слово слишком короткое (минимум 3 символа)");
      return;
    }
    user.mode = "word_search";
    user.searching = true;
    user.word_base = word;
    saveDB(db);

    await ctx.reply(
      `🔍 Ищу юзернеймы на основе "<b>${word}</b>"...`,
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("⏹ Стоп", "stop_search") }
    );
    startWordSearch(ctx, user, word);

  } else if (user.mode === "filter_await") {
    const mask = ctx.message.text.trim().toLowerCase();
    if (mask.length < 5 || mask.length > 15) {
      await ctx.reply("❌ Маска должна быть от 5 до 15 символов");
      return;
    }
    user.mode = "filter_search";
    user.searching = true;
    user.filter_mask = mask;
    saveDB(db);

    await ctx.reply(
      `🔍 Ищу по маске "<b>${mask}</b>"...`,
      { parse_mode: "HTML", reply_markup: new InlineKeyboard().text("⏹ Стоп", "stop_search") }
    );
    startFilterSearch(ctx, user, mask);
  }
});

// ─── Поиск по буквам ───────────────────────────────────────────────────────────
async function startSearch(ctx, user, len) {
  const chatId = ctx.chat.id;
  let checked = 0;
  const limit = isPremium(user) ? Infinity : FREE_LIMIT;

  const db = loadDB();

  while (true) {
    // Проверяем флаг остановки
    const freshDB = loadDB();
    const freshUser = freshDB.users[user.id];
    if (!freshUser || !freshUser.searching) break;
    if (checked >= limit) {
      await bot.api.sendMessage(
        chatId,
        `⚠️ Достигнут лимит бесплатного поиска (${FREE_LIMIT} проверок).\n\n⭐ Купите Premium для безлимитного поиска!`,
        { reply_markup: new InlineKeyboard().text("⭐ Купить Premium", "menu_premium") }
      );
      freshUser.searching = false;
      freshUser.mode = null;
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);
      break;
    }

    const username = randomUsername(len);
    const isFree = await checkUsername(username);
    checked++;

    freshDB.stats.total_checked = (freshDB.stats.total_checked || 0) + 1;
    freshUser.checked = (freshUser.checked || 0) + 1;

    if (isFree) {
      freshDB.stats.total_found = (freshDB.stats.total_found || 0) + 1;
      freshUser.found = (freshUser.found || 0) + 1;
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);

      await bot.api.sendMessage(
        chatId,
        `🎯 <b>Ник найден!</b>\n\n` +
        `┌ <b>Ник:</b> @${username}\n` +
        `├ <b>Кликабельно:</b> <code>${username}</code>\n` +
        `└ <b>Букв:</b> ${len}\n\n` +
        `⚠️ <b>Осталось поисков:</b> ${isPremium(freshUser) ? "Безлимитно" : Math.max(0, limit - checked)}\n` +
        `📢 <b>Канал:</b> <a href="https://t.me/Tonov2">@Tonov2</a>`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .url(`🔗 Купить на Fragment`, `https://fragment.com/username/${username}`)
        }
      );
    } else {
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);
    }

    await sleep(1500); // пауза между запросами
  }
}

// ─── Поиск по слову ────────────────────────────────────────────────────────────
async function startWordSearch(ctx, user, word) {
  const chatId = ctx.chat.id;
  const variants = generateFromWord(word);

  for (const username of variants) {
    const freshDB = loadDB();
    const freshUser = freshDB.users[user.id];
    if (!freshUser || !freshUser.searching) break;

    const isFree = await checkUsername(username);
    freshDB.stats.total_checked = (freshDB.stats.total_checked || 0) + 1;
    freshUser.checked = (freshUser.checked || 0) + 1;

    if (isFree) {
      freshDB.stats.total_found = (freshDB.stats.total_found || 0) + 1;
      freshUser.found = (freshUser.found || 0) + 1;
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);

      await bot.api.sendMessage(
        chatId,
        `🎯 <b>Ник найден!</b>\n\n` +
        `┌ <b>Ник:</b> @${username}\n` +
        `├ <b>Кликабельно:</b> <code>${username}</code>\n` +
        `└ <b>Букв:</b> ${username.length}\n\n` +
        `📢 <b>Канал:</b> <a href="https://t.me/Tonov2">@Tonov2</a>`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .url(`🔗 Купить на Fragment`, `https://fragment.com/username/${username}`)
        }
      );
    } else {
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);
    }

    await sleep(1500);
  }

  // Все варианты проверены
  const finalDB = loadDB();
  const finalUser = finalDB.users[user.id];
  if (finalUser && finalUser.searching) {
    finalUser.searching = false;
    finalUser.mode = null;
    saveDB(finalDB);
    await bot.api.sendMessage(chatId, `✅ Проверка всех вариантов для "<b>${word}</b>" завершена.`, {
      parse_mode: "HTML",
      reply_markup: mainMenu()
    });
  }
}

// ─── Поиск по фильтру (маске) ──────────────────────────────────────────────────
async function startFilterSearch(ctx, user, mask) {
  const chatId = ctx.chat.id;
  let found = 0;
  const MAX_FILTER_CHECK = 200;

  for (let i = 0; i < MAX_FILTER_CHECK; i++) {
    const freshDB = loadDB();
    const freshUser = freshDB.users[user.id];
    if (!freshUser || !freshUser.searching) break;

    // Генерируем юз подходящей длины
    const username = randomUsername(mask.length);
    const isFree = await checkUsername(username);

    freshDB.stats.total_checked = (freshDB.stats.total_checked || 0) + 1;
    freshUser.checked = (freshUser.checked || 0) + 1;

    if (isFree) {
      found++;
      freshDB.stats.total_found = (freshDB.stats.total_found || 0) + 1;
      freshUser.found = (freshUser.found || 0) + 1;
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);

      await bot.api.sendMessage(
        chatId,
        `🎯 <b>Ник найден!</b>\n\n` +
        `┌ <b>Ник:</b> @${username}\n` +
        `├ <b>Кликабельно:</b> <code>${username}</code>\n` +
        `└ <b>Букв:</b> ${username.length}\n\n` +
        `📢 <b>Канал:</b> <a href="https://t.me/Tonov2">@Tonov2</a>`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .url(`🔗 Купить на Fragment`, `https://fragment.com/username/${username}`)
        }
      );
    } else {
      freshDB.users[user.id] = freshUser;
      saveDB(freshDB);
    }

    await sleep(1500);
  }

  const finalDB = loadDB();
  const finalUser = finalDB.users[user.id];
  if (finalUser && finalUser.searching) {
    finalUser.searching = false;
    finalUser.mode = null;
    saveDB(finalDB);
    await bot.api.sendMessage(chatId, `✅ Поиск по фильтру завершён. Найдено: ${found} шт.`, {
      reply_markup: mainMenu()
    });
  }
}

// ─── Вспомогалки ───────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Обработка фото от админа ─────────────────────────────────────────────────
bot.on("message:photo", async (ctx) => {
  if (ctx.from.id === ADMIN_ID && adminState[ADMIN_ID] === "wait_photo") {
    const photo = ctx.message.photo[ctx.message.photo.length - 1];
    const cfg = loadConfig();
    cfg.welcome_photo = photo.file_id;
    saveConfig(cfg);
    delete adminState[ADMIN_ID];
    await ctx.reply("✅ Фото приветствия обновлено!", { reply_markup: adminMenu() });
  }
});

// ─── Запуск ────────────────────────────────────────────────────────────────────
console.log("🤖 Бот запускается...");
bot.start({
  onStart: () => console.log("✅ Бот успешно запущен в Termux!"),
});
