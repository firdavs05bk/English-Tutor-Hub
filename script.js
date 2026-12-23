(function () {
  'use strict';

  /* ========================================================================
     1. UTILS
     ======================================================================== */
  const KEYS = {
    users: 'eth_users',
    words: 'eth_words',
    tasks: 'eth_tasks',
    submissions: 'eth_submissions',
    session: 'eth_session',
    token: 'eth_token',
    settings: 'eth_settings',
    meta: 'eth_meta'
  };

  const AVATARS = ['🦊', '🐼', '🐸', '🦉', '🐯', '🐨', '🦁', '🐙', '🦄', '🐧', '🐳', '🦋'];

  const BADGES = [
    { id: 'first_step', icon: '🐣', title: 'Первые шаги', desc: 'Выполни 1 задание' },
    { id: 'excellent', icon: '✏️', title: 'Отличник', desc: 'Выполни 5 заданий' },
    { id: 'vocab_10', icon: '📚', title: 'Словарный запас', desc: 'Выучи 10 слов (box 5)' },
    { id: 'lexicon_25', icon: '🧠', title: 'Лексикон', desc: 'Выучи 25 слов (box 5)' },
    { id: 'marathon', icon: '🔥', title: 'Марафон', desc: 'Стрик 3 дня подряд' },
    { id: 'level_5', icon: '🏅', title: 'Уровень 5', desc: 'Достигни 5 уровня' },
    { id: 'bonus_hunter', icon: '⭐', title: 'Бонус-хантер', desc: '2 одобренных бонуса' },
    { id: 'no_miss', icon: '🎯', title: 'Без промаха', desc: 'Идеальный тест 10/10' }
  ];

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHTML(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeAnswer(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .replace(/[’`]/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/[.!?;]+$/g, '')
      .trim();
  }

  function dateKey(offsetDays = 0) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function todayKey() {
    return dateKey(0);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function plural(n, forms) {
    const abs = Math.abs(n) % 100;
    const n1 = abs % 10;
    if (abs > 10 && abs < 20) return forms[2];
    if (n1 > 1 && n1 < 5) return forms[1];
    if (n1 === 1) return forms[0];
    return forms[2];
  }

  function getLevel(xp) {
    return Math.floor((xp || 0) / 100) + 1;
  }

  function getGreeting() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Доброе утро';
    if (h >= 12 && h < 18) return 'Добрый день';
    if (h >= 18 && h < 23) return 'Добрый вечер';
    return 'Доброй ночи';
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /* ========================================================================
     2. STORE & SEED
     ======================================================================== */
  const Store = {
    isRemote: window.location.protocol.startsWith('http'),
    _hydrating: false,

    load(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        return JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },

    getToken() {
      try { return localStorage.getItem(KEYS.token) || ''; } catch (e) { return ''; }
    },

    setToken(token) {
      try {
        if (token) localStorage.setItem(KEYS.token, token);
        else localStorage.removeItem(KEYS.token);
      } catch (e) {}
    },

    save(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch (e) {
        UI.toast('Ошибка сохранения: недостаточно места в хранилище', { type: 'error' });
        return false;
      }
      if (this.isRemote && !this._hydrating && key !== KEYS.session && key !== KEYS.meta && key !== KEYS.token) {
        const fieldMap = {
          [KEYS.users]: 'users',
          [KEYS.words]: 'words',
          [KEYS.tasks]: 'tasks',
          [KEYS.submissions]: 'submissions',
          [KEYS.settings]: 'settings'
        };
        const field = fieldMap[key];
        const token = this.getToken();
        if (field && token) {
          fetch('/api/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ [field]: val })
          }).catch(() => {});
        }
      }
      return true;
    },

    async hydrateFromServer() {
      if (!this.isRemote) return false;
      const token = this.getToken();
      if (!token) return false;
      try {
        const res = await fetch('/api/bootstrap', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) {
          this.setToken('');
          try { localStorage.removeItem(KEYS.session); } catch (e) {}
          return false;
        }
        if (!res.ok) return false;
        const data = await res.json();
        if (!data || !Array.isArray(data.users) || !data.currentUser) return false;
        this._hydrating = true;
        this.save(KEYS.users, data.users);
        this.save(KEYS.words, data.words || []);
        this.save(KEYS.tasks, data.tasks || []);
        this.save(KEYS.submissions, data.submissions || []);
        if (data.settings) this.save(KEYS.settings, data.settings);
        this.save(KEYS.session, { userId: data.currentUser.id });
        this.save(KEYS.meta, { version: 1 });
        this._hydrating = false;
        return true;
      } catch (e) {
        this._hydrating = false;
        return false;
      }
    },

    ensureSeeded() {
      const meta = this.load(KEYS.meta, null);
      const users = this.load(KEYS.users, null);
      const words = this.load(KEYS.words, null);
      const tasks = this.load(KEYS.tasks, null);
      if (!meta || !Array.isArray(users) || !Array.isArray(words) || !Array.isArray(tasks) || users.length === 0) {
        this.seed();
      }
      const settings = this.load(KEYS.settings, null);
      if (!settings || typeof settings !== 'object') {
        this.save(KEYS.settings, { theme: 'paper', sound: true, dailyGoal: 30 });
      }
    },

    seed() {
      const today = todayKey();
      const yesterday = dateKey(-1);

      const words = [
        // Food
        { id: 'w1', word: 'apple', translation: 'яблоко', category: 'Food', difficulty: 1 },
        { id: 'w2', word: 'bread', translation: 'хлеб', category: 'Food', difficulty: 1 },
        { id: 'w3', word: 'cheese', translation: 'сыр', category: 'Food', difficulty: 2 },
        { id: 'w4', word: 'honey', translation: 'мёд', category: 'Food', difficulty: 2 },
        { id: 'w5', word: 'breakfast', translation: 'завтрак', category: 'Food', difficulty: 3 },
        // Travel
        { id: 'w6', word: 'journey', translation: 'путешествие', category: 'Travel', difficulty: 1 },
        { id: 'w7', word: 'ticket', translation: 'билет', category: 'Travel', difficulty: 1 },
        { id: 'w8', word: 'luggage', translation: 'багаж', category: 'Travel', difficulty: 2 },
        { id: 'w9', word: 'departure', translation: 'отправление', category: 'Travel', difficulty: 3 },
        { id: 'w10', word: 'destination', translation: 'пункт назначения', category: 'Travel', difficulty: 3 },
        // School
        { id: 'w11', word: 'homework', translation: 'домашнее задание', category: 'School', difficulty: 1 },
        { id: 'w12', word: 'mistake', translation: 'ошибка', category: 'School', difficulty: 1 },
        { id: 'w13', word: 'knowledge', translation: 'знание', category: 'School', difficulty: 2 },
        { id: 'w14', word: 'effort', translation: 'усилие', category: 'School', difficulty: 2 },
        { id: 'w15', word: 'improve', translation: 'улучшать', category: 'School', difficulty: 3 },
        // Verbs
        { id: 'w16', word: 'remember', translation: 'помнить', category: 'Verbs', difficulty: 1 },
        { id: 'w17', word: 'forget', translation: 'забывать', category: 'Verbs', difficulty: 1 },
        { id: 'w18', word: 'suggest', translation: 'предлагать', category: 'Verbs', difficulty: 2 },
        { id: 'w19', word: 'borrow', translation: 'брать взаймы', category: 'Verbs', difficulty: 2 },
        { id: 'w20', word: 'achieve', translation: 'достигать', category: 'Verbs', difficulty: 3 },
        // Adjectives
        { id: 'w21', word: 'brave', translation: 'смелый', category: 'Adjectives', difficulty: 1 },
        { id: 'w22', word: 'tired', translation: 'усталый', category: 'Adjectives', difficulty: 1 },
        { id: 'w23', word: 'curious', translation: 'любопытный', category: 'Adjectives', difficulty: 2 },
        { id: 'w24', word: 'proud', translation: 'гордый', category: 'Adjectives', difficulty: 2 }
      ];

      const tasks = [
        {
          id: 't1', type: 'choice', question: 'I ___ a student.',
          options: ['am', 'is', 'are', 'be'], answers: ['am'],
          hint: 'Форма глагола to be для местоимения I', category: 'Grammar',
          difficulty: 1, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 1
        },
        {
          id: 't2', type: 'choice', question: 'She ___ to school every day.',
          options: ['go', 'goes', 'going', 'gone'], answers: ['goes'],
          hint: 'Present Simple для 3-го лица ед. ч. (she)', category: 'Grammar',
          difficulty: 1, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 2
        },
        {
          id: 't3', type: 'choice', question: 'We have lived here ___ 2015.',
          options: ['from', 'since', 'for', 'at'], answers: ['since'],
          hint: 'С точкой отсчёта времени используется since', category: 'Grammar',
          difficulty: 2, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 3
        },
        {
          id: 't4', type: 'fill', question: 'He is interested ___ music.',
          answers: ['in'],
          hint: 'Предлог после interested', category: 'Prepositions',
          difficulty: 1, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 4
        },
        {
          id: 't5', type: 'fill', question: 'If it rains, we ___ (stay) at home.',
          answers: ['will stay', "'ll stay"],
          hint: 'First Conditional: If + Present Simple, will + V1', category: 'Conditionals',
          difficulty: 2, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 5
        },
        {
          id: 't6', type: 'fill', question: "This is the ___ (interesting) book I've ever read.",
          answers: ['most interesting'],
          hint: 'Превосходная степень длинного прилагательного', category: 'Superlatives',
          difficulty: 3, xp: 10, isExtra: false, minLevel: 1, requiresReview: false, order: 6
        },
        {
          id: 't7', type: 'translate', question: 'Я люблю читать книги по вечерам.',
          answers: ['i like to read books in the evening', 'i love reading books in the evening'],
          hint: 'Используйте in the evening', category: 'Translation',
          difficulty: 2, xp: 15, isExtra: false, minLevel: 1, requiresReview: false, order: 7
        },
        {
          id: 't8', type: 'translate', question: 'Она никогда не была в Лондоне.',
          answers: ['she has never been to london'],
          hint: 'Present Perfect: has never been to...', category: 'Present Perfect',
          difficulty: 3, xp: 15, isExtra: false, minLevel: 1, requiresReview: false, order: 8
        },
        {
          id: 't9', type: 'translate', question: 'Мы друзья с детства.',
          answers: ['we have been friends since childhood'],
          hint: 'Present Perfect + since childhood', category: 'Present Perfect',
          difficulty: 3, xp: 15, isExtra: false, minLevel: 1, requiresReview: false, order: 9
        },
        {
          id: 't10', type: 'choice', question: 'By next year, I ___ here for a decade.',
          options: ['will work', 'will have worked', 'work', 'am working'], answers: ['will have worked'],
          hint: 'Future Perfect: действие завершится к моменту в будущем', category: 'Tenses',
          difficulty: 3, xp: 50, isExtra: true, minLevel: 2, requiresReview: false, order: 10
        },
        {
          id: 't11', type: 'fill', question: 'Hardly ___ I entered the room when the phone rang.',
          answers: ['had'],
          hint: 'Инверсия с Hardly ... when требует Past Perfect', category: 'Inversion',
          difficulty: 3, xp: 50, isExtra: true, minLevel: 2, requiresReview: false, order: 11
        },
        {
          id: 't12', type: 'translate', question: 'Напиши 3 предложения о планах на лето с конструкцией “going to”.',
          answers: [],
          hint: 'Например: I am going to travel...', category: 'Writing',
          difficulty: 3, xp: 50, isExtra: true, minLevel: 2, requiresReview: true, order: 12
        }
      ];

      const mariaWordProgress = {};
      ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8', 'w13', 'w12', 'w14', 'w20'].forEach((wid) => {
        mariaWordProgress[wid] = { box: 5, mastered: true };
      });
      mariaWordProgress.w10 = { box: 3, mastered: false };

      const users = [
        {
          id: 'u_teacher', name: 'Учитель', avatar: '🧑‍🏫', role: 'teacher',
          xp: 0, completedTasks: [], attempts: {}, wordProgress: {},
          badges: [], streak: 0, lastActiveDay: '', dailyXp: 0, dailyDay: today,
          hasPerfectTest: false, createdAt: yesterday
        },
        {
          id: 'u_maria', name: 'Мария', avatar: '🦊', role: 'student',
          xp: 320, completedTasks: ['t1', 't2', 't3', 't4', 't7'],
          attempts: { t1: 1, t2: 1, t3: 1, t4: 1, t7: 1 },
          wordProgress: mariaWordProgress,
          badges: ['first_step', 'excellent', 'vocab_10', 'marathon'],
          streak: 4, lastActiveDay: yesterday, dailyXp: 0, dailyDay: today,
          hasPerfectTest: false, createdAt: yesterday
        },
        {
          id: 'u_ivan', name: 'Иван', avatar: '🐼', role: 'student',
          xp: 150, completedTasks: ['t1', 't2', 't4'],
          attempts: { t1: 1, t2: 1, t4: 2 },
          wordProgress: {
            w1: { box: 5, mastered: true },
            w2: { box: 3, mastered: false },
            w13: { box: 2, mastered: false }
          },
          badges: ['first_step'],
          streak: 2, lastActiveDay: yesterday, dailyXp: 0, dailyDay: today,
          hasPerfectTest: false, createdAt: yesterday
        },
        {
          id: 'u_alex', name: 'Алекс', avatar: '🐸', role: 'student',
          xp: 60, completedTasks: ['t1'],
          attempts: { t1: 1 },
          wordProgress: {},
          badges: ['first_step'],
          streak: 1, lastActiveDay: yesterday, dailyXp: 0, dailyDay: today,
          hasPerfectTest: false, createdAt: yesterday
        }
      ];

      const submissions = [
        {
          id: 's1', taskId: 't12', userId: 'u_ivan',
          answer: 'I am going to visit my grandmother. I am going to swim in the river. I am going to read three books.',
          status: 'pending', comment: '',
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          reviewedAt: null
        }
      ];

      this.save(KEYS.words, words);
      this.save(KEYS.tasks, tasks);
      this.save(KEYS.users, users);
      this.save(KEYS.submissions, submissions);
      this.save(KEYS.settings, { theme: 'paper', sound: true, dailyGoal: 30 });
      this.save(KEYS.meta, { version: 1 });
    },

    exportAll() {
      const payload = {};
      Object.values(KEYS).forEach((k) => {
        payload[k] = this.load(k, null);
      });
      return JSON.stringify(payload, null, 2);
    },

    importAll(jsonText) {
      let data;
      try {
        data = JSON.parse(jsonText);
      } catch (e) {
        return { ok: false, error: 'Файл повреждён: некорректный JSON' };
      }
      if (!data || typeof data !== 'object') {
        return { ok: false, error: 'Файл повреждён: неверный формат' };
      }
      const requiredArrays = [KEYS.users, KEYS.words, KEYS.tasks, KEYS.submissions];
      for (const k of requiredArrays) {
        if (!Array.isArray(data[k])) {
          return { ok: false, error: `Файл повреждён: отсутствует массив ${k}` };
        }
      }
      if (!data[KEYS.settings] || typeof data[KEYS.settings] !== 'object') {
        return { ok: false, error: 'Файл повреждён: отсутствуют настройки' };
      }
      Object.values(KEYS).forEach((k) => {
        if (data[k] !== undefined && data[k] !== null) {
          this.save(k, data[k]);
        } else if (k === KEYS.session) {
          localStorage.removeItem(KEYS.session);
        }
      });
      return { ok: true };
    }
  };

  /* ========================================================================
     3. STATE & GAMIFICATION
     ======================================================================== */
  const State = {
    route: '#/login',
    params: {},
    timers: [],
    userMenuOpen: false,

    // Login / Register UI state
    authTab: 'login', // login | register
    loginRole: 'student',
    loginAvatar: AVATARS[0],
    loginError: '',

    // Tasks filters
    taskSearch: '',
    taskFilter: 'all', // all | main | extra | done | pending
    taskSort: 'order', // order | xp_desc | diff_asc

    // Runner state
    runner: null, // { taskId, attempt, hintUsed, status:'idle'|'wrong1'|'wrong2'|'correct'|'submitted', selectedOption:'', inputVal:'', sessionQueue:[], sessionStats:{total,firstTry,xp} }

    // Vocab state
    vocabTab: 'cards', // cards | test | bank
    vocabCategory: 'All',
    vocabSearch: '',
    vocabSession: null,

    // Tests state
    testsTab: 'vocab', // vocab | grammar
    quizSession: null,

    // Teacher state
    teacherTab: 'tasks', // tasks | vocab | review | students
    teacherSearch: '',
    teacherTypeFilter: 'all',
    teacherSort: 'order',
    teacherSelectedTasks: [],
    teacherVocabCat: 'All',
    teacherVocabSort: 'az',
    teacherSelectedWords: [],
    dragTaskId: null,
    returningSubId: null,

    getSettings() {
      return Store.load(KEYS.settings, { theme: 'paper', sound: true, dailyGoal: 30 });
    },
    saveSettings(patch) {
      const next = Object.assign({}, this.getSettings(), patch);
      Store.save(KEYS.settings, next);
      applySettings(next);
    },
    getUsers() {
      return Store.load(KEYS.users, []);
    },
    saveUsers(users) {
      Store.save(KEYS.users, users);
    },
    getTasks() {
      return Store.load(KEYS.tasks, []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    },
    saveTasks(tasks) {
      Store.save(KEYS.tasks, tasks);
    },
    getWords() {
      return Store.load(KEYS.words, []);
    },
    saveWords(words) {
      Store.save(KEYS.words, words);
    },
    getSubmissions() {
      return Store.load(KEYS.submissions, []);
    },
    saveSubmissions(subs) {
      Store.save(KEYS.submissions, subs);
    },
    getSessionUserId() {
      const s = Store.load(KEYS.session, null);
      return s && s.userId ? s.userId : null;
    },
    setSessionUserId(userId) {
      if (userId) {
        Store.save(KEYS.session, { userId });
      } else {
        try { localStorage.removeItem(KEYS.session); } catch (e) {}
      }
    },
    getCurrentUser() {
      const id = this.getSessionUserId();
      if (!id) return null;
      return this.getUsers().find((u) => u.id === id) || null;
    },
    updateUser(userId, mutator) {
      const users = this.getUsers();
      const idx = users.findIndex((u) => u.id === userId);
      if (idx === -1) return null;
      const copy = JSON.parse(JSON.stringify(users[idx]));
      mutator(copy);
      users[idx] = copy;
      this.saveUsers(users);
      return copy;
    },
    clearTimers() {
      this.timers.forEach((id) => clearTimeout(id));
      this.timers = [];
    },
    addTimer(fn, ms) {
      const id = setTimeout(fn, ms);
      this.timers.push(id);
      return id;
    }
  };

  function applySettings(settings) {
    document.documentElement.setAttribute('data-theme', settings.theme === 'night' ? 'night' : 'paper');
  }

  function touchStreakAndDaily(user) {
    const today = todayKey();
    const yesterday = dateKey(-1);
    if (user.dailyDay !== today) {
      user.dailyDay = today;
      user.dailyXp = 0;
    }
    if (user.lastActiveDay !== today) {
      if (user.lastActiveDay === yesterday) {
        user.streak = (user.streak || 0) + 1;
      } else {
        user.streak = 1;
      }
      user.lastActiveDay = today;
    }
  }

  function evaluateBadges(user) {
    const subs = State.getSubmissions();
    const approvedBonus = subs.filter((s) => s.userId === user.id && s.status === 'approved').length;
    const masteredCount = Object.values(user.wordProgress || {}).filter((wp) => wp && wp.mastered).length;
    const lvl = getLevel(user.xp);

    const earned = new Set(user.badges || []);
    const rules = {
      first_step: (user.completedTasks || []).length >= 1,
      excellent: (user.completedTasks || []).length >= 5,
      vocab_10: masteredCount >= 10,
      lexicon_25: masteredCount >= 25,
      marathon: (user.streak || 0) >= 3,
      level_5: lvl >= 5,
      bonus_hunter: approvedBonus >= 2,
      no_miss: Boolean(user.hasPerfectTest)
    };

    const newlyEarned = [];
    BADGES.forEach((b) => {
      if (rules[b.id] && !earned.has(b.id)) {
        earned.add(b.id);
        newlyEarned.push(b);
      }
    });
    user.badges = Array.from(earned);
    return newlyEarned;
  }

  function awardStudentXp(userId, amount, anchorEl) {
    let oldLevel = 1;
    let newLevel = 1;
    let newBadges = [];

    const updated = State.updateUser(userId, (u) => {
      oldLevel = getLevel(u.xp);
      touchStreakAndDaily(u);
      if (amount > 0) {
        u.xp = (u.xp || 0) + amount;
        u.dailyXp = (u.dailyXp || 0) + amount;
      }
      newLevel = getLevel(u.xp);
      newBadges = evaluateBadges(u);
    });

    if (amount > 0 && anchorEl) {
      UI.flyXp(amount, anchorEl);
    }
    if (userId === State.getSessionUserId()) {
      if (updated && newLevel > oldLevel) {
        UI.levelUpOverlay(newLevel);
      }
      if (newBadges.length > 0) {
        newBadges.forEach((b) => {
          UI.toast(`Новая наклейка: ${b.icon} ${b.title}!`, { type: 'success' });
        });
        AudioFX.play('ding');
      }
    }
    return updated;
  }

  /* ========================================================================
     4. AUDIO (WebAudio, lazy init)
     ======================================================================== */
  const AudioFX = {
    ctx: null,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        try { this.ctx = new AC(); } catch (e) {}
      }
    },
    play(type) {
      const settings = State.getSettings();
      if (!settings.sound) return;
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const now = this.ctx.currentTime;
      const master = this.ctx.createGain();
      master.gain.value = 0.16;
      master.connect(this.ctx.destination);

      if (type === 'ding') {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.12);
        g.gain.setValueAtTime(0.6, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.16);
        osc.connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (type === 'buzz') {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(160, now);
        g.gain.setValueAtTime(0.22, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.18);
        osc.connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.19);
      } else if (type === 'flip') {
        const len = Math.floor(this.ctx.sampleRate * 0.08);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = 0.35;
        src.connect(g).connect(master);
        src.start(now);
      } else if (type === 'levelup') {
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'triangle';
          const t = now + i * 0.1;
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.5, t);
          g.gain.exponentialRampToValueAtTime(0.01, t + 0.18);
          osc.connect(g).connect(master);
          osc.start(t);
          osc.stop(t + 0.2);
        });
      } else if (type === 'click') {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(600, now);
        g.gain.setValueAtTime(0.25, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 0.02);
        osc.connect(g).connect(master);
        osc.start(now);
        osc.stop(now + 0.025);
      }
    }
  };

  /* ========================================================================
     5. UI HELPERS (Toast, Modal, Drawer, Confetti, FlyXP)
     ======================================================================== */
  const UI = {
    _undoMap: new Map(),
    _modalOk: null,
    _confettiRaf: null,
    _particles: [],

    toast(msg, opts = {}) {
      const container = document.getElementById('toast-container');
      if (!container) return;
      const type = opts.type || 'info';
      const duration = opts.duration || (opts.action ? 6000 : 4000);
      const el = document.createElement('div');
      el.className = `toast toast--${type}`;
      let actionHtml = '';
      if (opts.action && typeof opts.action.onClick === 'function') {
        const aid = uid('undo');
        this._undoMap.set(aid, opts.action.onClick);
        actionHtml = `<button class="btn btn--sm btn--secondary" data-action="toast-action" data-aid="${aid}">${escapeHTML(opts.action.label || 'Отменить')}</button>`;
      }
      el.innerHTML = `<span>${escapeHTML(msg)}</span>${actionHtml}`;
      container.appendChild(el);

      setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, duration);
    },

    flyXp(amount, anchorEl) {
      if (!anchorEl) return;
      const rect = anchorEl.getBoundingClientRect();
      const pill = document.createElement('div');
      pill.className = 'flying-xp';
      pill.textContent = `+${amount} XP ⭐`;
      pill.style.left = `${rect.left + rect.width / 2}px`;
      pill.style.top = `${rect.top}px`;
      document.body.appendChild(pill);
      setTimeout(() => {
        if (pill.parentNode) pill.parentNode.removeChild(pill);
      }, 650);
    },

    confirmModal({ title, text, okLabel = 'Подтвердить', danger = false, onOk }) {
      const root = document.getElementById('modal-root');
      this._modalOk = onOk;
      root.setAttribute('aria-hidden', 'false');
      root.innerHTML = `
        <div class="overlay-scrim" data-action="close-modal-backdrop">
          <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <h2 id="modal-title">${escapeHTML(title)}</h2>
            <p class="text-soft">${escapeHTML(text)}</p>
            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:20px;">
              <button class="btn btn--ghost" data-action="close-modal">Отмена</button>
              <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-action="confirm-modal-ok">${escapeHTML(okLabel)}</button>
            </div>
          </div>
        </div>`;
      const btn = root.querySelector('[data-action="confirm-modal-ok"]');
      if (btn) btn.focus();
    },

    levelUpOverlay(level) {
      AudioFX.play('levelup');
      this.confetti();
      const root = document.getElementById('modal-root');
      root.setAttribute('aria-hidden', 'false');
      root.innerHTML = `
        <div class="overlay-scrim" data-action="close-modal-backdrop">
          <div class="modal-box levelup-box" role="dialog" aria-modal="true">
            <div style="font-size:52px;margin-bottom:8px;">🏅</div>
            <div class="tag tag--gold" style="margin-bottom:8px;">Новый уровень!</div>
            <h2>Уровень ${level}</h2>
            <p class="text-soft">Отличная работа! Твоя тетрадь пополняется новыми достижениями.</p>
            <button class="btn btn--primary" style="margin-top:12px;" data-action="close-modal">Продолжить</button>
          </div>
        </div>`;
    },

    closeModal() {
      const root = document.getElementById('modal-root');
      if (!root) return;
      root.innerHTML = '';
      root.setAttribute('aria-hidden', 'true');
      this._modalOk = null;
    },

    openDrawer(html) {
      const root = document.getElementById('drawer-root');
      root.setAttribute('aria-hidden', 'false');
      root.innerHTML = `
        <div class="overlay-scrim overlay-scrim--drawer" data-action="close-drawer-backdrop">
          <div class="drawer-panel" role="dialog" aria-modal="true">
            ${html}
          </div>
        </div>`;
      const firstInput = root.querySelector('input, select, textarea, button');
      if (firstInput) firstInput.focus();
    },

    closeDrawer() {
      const root = document.getElementById('drawer-root');
      if (!root) return;
      root.innerHTML = '';
      root.setAttribute('aria-hidden', 'true');
    },

    confetti() {
      if (prefersReducedMotion()) return;
      const canvas = document.getElementById('confetti-canvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      const colors = ['#D7263D', '#FFB627', '#1E9E5A', '#2D7DD2', '#C2418F'];

      for (let i = 0; i < 65; i++) {
        this._particles.push({
          x: canvas.width * (0.2 + Math.random() * 0.6),
          y: canvas.height * 0.35,
          vx: (Math.random() - 0.5) * 10,
          vy: -Math.random() * 11 - 3,
          w: 7 + Math.random() * 6,
          h: 5 + Math.random() * 5,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.25,
          color: colors[i % colors.length],
          life: 1
        });
      }

      if (this._confettiRaf) return;
      const step = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        this._particles.forEach((p) => {
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.34;
          p.rot += p.vrot;
          p.life -= 0.012;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        });
        this._particles = this._particles.filter((p) => p.life > 0 && p.y < canvas.height + 20);
        if (this._particles.length > 0) {
          this._confettiRaf = requestAnimationFrame(step);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          this._confettiRaf = null;
        }
      };
      this._confettiRaf = requestAnimationFrame(step);
    }
  };

  /* ========================================================================
     6. ROUTER
     ======================================================================== */
  const Router = {
    go(hash) {
      if (window.location.hash !== hash) {
        window.location.hash = hash;
      } else {
        this.resolve();
      }
    },

    resolve() {
      State.clearTimers();
      State.userMenuOpen = false;
      const user = State.getCurrentUser();
      let hash = window.location.hash || '#/login';

      if (!user) {
        if (hash !== '#/login') {
          window.location.hash = '#/login';
          return;
        }
        State.route = '#/login';
        render();
        return;
      }

      if (hash === '#/login' || hash === '#' || hash === '') {
        hash = user.role === 'teacher' ? '#/teacher' : '#/home';
        window.location.hash = hash;
        return;
      }

      if (hash.startsWith('#/teacher') && user.role !== 'teacher') {
        UI.toast('Доступно только преподавателю', { type: 'info' });
        window.location.hash = '#/home';
        return;
      }

      if (hash === '#/home' && user.role === 'teacher') {
        window.location.hash = '#/teacher';
        return;
      }

      const taskMatch = hash.match(/^#\/task\/([^/]+)$/);
      if (taskMatch) {
        State.route = '#/task';
        State.params = { id: decodeURIComponent(taskMatch[1]) };
        initRunnerIfNeeded(State.params.id);
        render();
        return;
      }

      const known = ['#/home', '#/tasks', '#/tests', '#/vocab', '#/analytics', '#/achievements', '#/rating', '#/teacher', '#/settings'];
      if (!known.includes(hash)) {
        window.location.hash = user.role === 'teacher' ? '#/teacher' : '#/home';
        return;
      }

      State.route = hash;
      State.params = {};
      if (hash === '#/vocab' && !State.vocabSession) {
        startVocabSession();
      }
      if (hash === '#/tests') {
        if (State.testsTab === 'vocab' && (!State.vocabSession || State.vocabSession.mode !== 'test')) {
          State.vocabTab = 'test';
          startVocabSession();
        } else if (State.testsTab === 'grammar' && !State.quizSession) {
          startGrammarQuiz();
        }
      }
      render();
    }
  };

  /* ========================================================================
     7. VIEWS
     ======================================================================== */
  function renderShell(user, contentHtml) {
    const settings = State.getSettings();
    const pendingCount = State.getSubmissions().filter((s) => s.status === 'pending').length;
    const level = getLevel(user.xp);
    const isTeacher = user.role === 'teacher';

    const navItems = isTeacher
      ? [
          { hash: '#/teacher', icon: '🧑‍🏫', label: 'Панель учителя', badge: pendingCount },
          { hash: '#/analytics', icon: '📊', label: 'Аналитика' },
          { hash: '#/rating', icon: '🏆', label: 'Рейтинг' },
          { hash: '#/settings', icon: '⚙️', label: 'Настройки' }
        ]
      : [
          { hash: '#/home', icon: '🏠', label: 'Главная' },
          { hash: '#/tasks', icon: '📝', label: 'Задания' },
          { hash: '#/tests', icon: '⚡', label: 'Тесты' },
          { hash: '#/vocab', icon: '🃏', label: 'Словарь' },
          { hash: '#/analytics', icon: '📊', label: 'Аналитика' },
          { hash: '#/achievements', icon: '🏅', label: 'Достижения' },
          { hash: '#/rating', icon: '🏆', label: 'Рейтинг' },
          { hash: '#/settings', icon: '⚙️', label: 'Настройки' }
        ];

    const sidebarHtml = navItems.map((item) => `
      <a class="nav-item ${State.route === item.hash ? 'is-active' : ''}" href="${item.hash}">
        <span>${item.icon}</span>
        <span>${item.label}</span>
        ${item.badge ? `<span class="nav-badge">${item.badge}</span>` : ''}
      </a>
    `).join('');

    const tabbarHtml = navItems.slice(0, 5).map((item) => `
      <a class="tabbar__item ${State.route === item.hash || (item.hash === '#/tasks' && State.route === '#/task') ? 'is-active' : ''}" href="${item.hash}">
        <span class="tabbar__icon">${item.icon}</span>
        <span>${item.label.split(' ')[0]}</span>
        ${item.badge ? `<span class="tabbar__badge">${item.badge}</span>` : ''}
      </a>
    `).join('');

    return `
      <div class="app-shell">
        <header class="topbar">
          <a class="topbar__logo" href="${isTeacher ? '#/teacher' : '#/home'}">
            <span class="logo-dot">✦</span>
            <span class="logo-full">English Tutor Hub</span>
            <span class="logo-short">ETH</span>
          </a>
          <div class="topbar__actions">
            ${!isTeacher ? `<div class="xp-pill" title="Уровень ${level}">⭐ ${user.xp} XP · Ур.${level}</div>` : `<div class="tag tag--sky">Преподаватель</div>`}
            <button class="icon-btn" data-action="toggle-sound" aria-label="${settings.sound ? 'Выключить звук' : 'Включить звук'}" title="Звук">
              ${settings.sound ? '🔊' : '🔇'}
            </button>
            <button class="icon-btn" data-action="toggle-theme" aria-label="Переключить тему" title="Тема">
              ${settings.theme === 'night' ? '☀️' : '🌙'}
            </button>
            <div class="user-menu-wrap">
              <button class="user-chip-btn" data-action="toggle-user-menu" aria-expanded="${State.userMenuOpen}">
                <span>${escapeHTML(user.avatar)}</span>
                <span class="user-chip-btn__name">${escapeHTML(user.name)}</span>
              </button>
              ${State.userMenuOpen ? `
                <div class="user-dropdown" role="menu">
                  ${!isTeacher ? `
                    <a class="user-dropdown__item" href="#/achievements" style="text-decoration:none;">🏅 Достижения</a>
                    <a class="user-dropdown__item" href="#/rating" style="text-decoration:none;">🏆 Рейтинг</a>
                  ` : ''}
                  <button class="user-dropdown__item" data-action="go-settings">⚙️ Настройки</button>
                  <button class="user-dropdown__item user-dropdown__item--danger" data-action="logout">🚪 Выйти</button>
                </div>
              ` : ''}
            </div>
          </div>
        </header>

        <div class="app-body">
          <aside class="sidebar" aria-label="Навигация">${sidebarHtml}</aside>
          <main class="main-content">${contentHtml}</main>
        </div>

        <nav class="tabbar" aria-label="Нижняя навигация">${tabbarHtml}</nav>
      </div>`;
  }

  async function performRemoteAuth(endpoint, payload) {
    State.loginError = '';
    if (!Store.isRemote) {
      // Offline file:// fallback
      const users = State.getUsers();
      const uname = String(payload.username || '').toLowerCase();
      let user = users.find((u) => (u.username || u.name).toLowerCase() === uname);
      if (endpoint.includes('register')) {
        if (user) { State.loginError = 'Этот логин уже занят'; render(); return; }
        user = {
          id: uid('u'), name: payload.name, username: uname, avatar: payload.avatar || '🦊',
          role: payload.role || 'student', xp: 0, completedTasks: [], attempts: {},
          wordProgress: {}, badges: [], streak: 0, lastActiveDay: '', dailyXp: 0,
          dailyDay: todayKey(), hasPerfectTest: false, createdAt: todayKey()
        };
        users.push(user);
        State.saveUsers(users);
      } else if (!user) {
        State.loginError = 'Пользователь не найден';
        render();
        return;
      }
      State.setSessionUserId(user.id);
      Router.go(user.role === 'teacher' ? '#/teacher' : '#/home');
      return;
    }

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        State.loginError = data.error || 'Ошибка авторизации';
        render();
        const form = document.querySelector('.login-grid');
        if (form) form.classList.add('is-shaking');
        return;
      }
      Store.setToken(data.token);
      State.setSessionUserId(data.user.id);
      await Store.hydrateFromServer();
      applySettings(State.getSettings());
      Router.go(data.user.role === 'teacher' ? '#/teacher' : '#/home');
    } catch (e) {
      State.loginError = 'Ошибка соединения с сервером';
      render();
    }
  }

  function renderLogin() {
    const isReg = State.authTab === 'register';
    const demoAccounts = [
      { username: 'maria', avatar: '🦊', name: 'Мария', roleLabel: 'студент' },
      { username: 'ivan', avatar: '🐼', name: 'Иван', roleLabel: 'студент' },
      { username: 'alex', avatar: '🐸', name: 'Алекс', roleLabel: 'студент' },
      { username: 'teacher', avatar: '🧑‍🏫', name: 'Учитель', roleLabel: 'учитель' }
    ];

    return `
      <div class="login-page">
        <div class="login-grid stagger-item">
          <div class="login-brand">
            <div>
              <div class="tag tag--gold" style="margin-bottom:14px;background:rgba(255,255,255,.22);color:#fff;">Student App · Turso SQLite</div>
              <h1 style="font-size:34px;color:#FFFDF7;">English Tutor Hub ✦</h1>
              <p style="opacity:.92;font-size:16px;">Личный кабинет ученика и учителя: задания, карточки Лейтнера, тесты и живая аналитика.</p>
            </div>
            <div class="login-brand__cards">
              <div class="float-word-card"><span>apple</span><span>→ яблоко 🍎</span></div>
              <div class="float-word-card"><span>brave</span><span>→ смелый 🦁</span></div>
            </div>
          </div>

          <div class="login-form-wrap">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
              <h2 style="margin:0;">${isReg ? 'Регистрация' : 'Вход в аккаунт'}</h2>
              <div class="segment">
                <button type="button" class="segment__btn ${!isReg ? 'is-active' : ''}" data-action="set-auth-tab" data-tab="login">Вход</button>
                <button type="button" class="segment__btn ${isReg ? 'is-active' : ''}" data-action="set-auth-tab" data-tab="register">Регистрация</button>
              </div>
            </div>

            ${!isReg ? `
              <form id="login-form" data-action="login-submit" novalidate>
                <div class="field">
                  <label class="field__label" for="login-username">Логин</label>
                  <input id="login-username" name="username" class="input" type="text" placeholder="Например, ivan или maria" autocomplete="username">
                </div>
                <div class="field">
                  <label class="field__label" for="login-password">Пароль</label>
                  <input id="login-password" name="password" class="input" type="password" placeholder="••••••" autocomplete="current-password">
                </div>
                ${State.loginError ? `<div class="field-error" style="margin-bottom:10px;">${escapeHTML(State.loginError)}</div>` : ''}
                <button type="submit" class="btn btn--primary" style="width:100%;margin-top:4px;">Войти →</button>
              </form>
            ` : `
              <form id="register-form" data-action="register-submit" novalidate>
                <div class="field">
                  <label class="field__label" for="reg-name">Имя</label>
                  <input id="reg-name" class="input" type="text" placeholder="Например, Анна" maxlength="24" autocomplete="name">
                </div>
                <div class="field">
                  <label class="field__label" for="reg-username">Логин (латиница/цифры)</label>
                  <input id="reg-username" class="input" type="text" placeholder="Например, anna_01" maxlength="24" autocomplete="username">
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                  <div class="field">
                    <label class="field__label" for="reg-password">Пароль</label>
                    <input id="reg-password" class="input" type="password" placeholder="Мин. 4 символа" autocomplete="new-password">
                  </div>
                  <div class="field">
                    <label class="field__label" for="reg-password2">Повтор пароля</label>
                    <input id="reg-password2" class="input" type="password" placeholder="Повторите пароль" autocomplete="new-password">
                  </div>
                </div>
                <div class="field">
                  <span class="field__label">Роль</span>
                  <div class="segment">
                    <button type="button" class="segment__btn ${State.loginRole === 'student' ? 'is-active' : ''}" data-action="set-login-role" data-role="student">🎓 Студент</button>
                    <button type="button" class="segment__btn ${State.loginRole === 'teacher' ? 'is-active' : ''}" data-action="set-login-role" data-role="teacher">🧑‍🏫 Преподаватель</button>
                  </div>
                </div>
                <div class="field">
                  <span class="field__label">Аватар</span>
                  <div class="avatar-grid">
                    ${AVATARS.map((av) => `
                      <button type="button" class="avatar-btn ${State.loginAvatar === av ? 'is-selected' : ''}" data-action="set-login-avatar" data-avatar="${av}">${av}</button>
                    `).join('')}
                  </div>
                </div>
                ${State.loginError ? `<div class="field-error" style="margin-bottom:10px;">${escapeHTML(State.loginError)}</div>` : ''}
                <button type="submit" class="btn btn--primary" style="width:100%;margin-top:4px;">Создать аккаунт →</button>
              </form>
            `}

            <div style="margin-top:20px;padding-top:16px;border-top:1px dashed var(--line);">
              <div class="text-xs text-soft" style="font-weight:700;text-transform:uppercase;">Демо-аккаунты (пароль: 123456)</div>
              <div class="demo-chips">
                ${demoAccounts.map((u) => `
                  <button type="button" class="chip" data-action="demo-login" data-username="${escapeHTML(u.username)}">
                    <span>${escapeHTML(u.avatar)}</span>
                    <span>${escapeHTML(u.name)}</span>
                    <span class="text-xs text-soft">${escapeHTML(u.roleLabel)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  function renderHome(user) {
    const tasks = State.getTasks();
    const subs = State.getSubmissions();
    const settings = State.getSettings();
    const lvl = getLevel(user.xp);
    const xpInLevel = user.xp % 100;
    const circ = 2 * Math.PI * 35;
    const lvlOffset = circ * (1 - xpInLevel / 100);

    const dailyGoal = settings.dailyGoal || 30;
    const todayXp = user.dailyDay === todayKey() ? (user.dailyXp || 0) : 0;
    const dailyPct = clamp(todayXp / dailyGoal, 0, 1);
    const dCirc = 2 * Math.PI * 20;
    const dOffset = dCirc * (1 - dailyPct);

    const masteredCount = Object.values(user.wordProgress || {}).filter((w) => w && w.mastered).length;
    const attemptVals = Object.values(user.attempts || {});
    const firstTryCount = attemptVals.filter((a) => a === 1).length;
    const accuracy = attemptVals.length ? Math.round((firstTryCount / attemptVals.length) * 100) : 100;

    const students = State.getUsers().filter((u) => u.role === 'student').sort((a, b) => b.xp - a.xp);
    const rank = students.findIndex((u) => u.id === user.id) + 1;

    const pendingIds = new Set(subs.filter((s) => s.userId === user.id && s.status === 'pending').map((s) => s.taskId));
    const nextTask = tasks.find((t) => !(user.completedTasks || []).includes(t.id) && !pendingIds.has(t.id) && lvl >= (t.minLevel || 1));

    const recentEvents = [];
    (user.completedTasks || []).slice(-3).reverse().forEach((tid) => {
      const t = tasks.find((x) => x.id === tid);
      if (t) recentEvents.push(`✓ Задание «${t.question.slice(0, 32)}${t.question.length > 32 ? '…' : ''}» · +${t.xp} XP`);
    });
    subs.filter((s) => s.userId === user.id && s.status === 'approved').slice(-2).forEach((s) => {
      const t = tasks.find((x) => x.id === s.taskId);
      if (t) recentEvents.push(`⭐ Бонус одобрен: «${t.category}» · +${t.xp} XP`);
    });

    const doneCount = (user.completedTasks || []).length;
    const hwPct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

    return `
      <div class="in-profile-bar stagger-item" style="--stagger:0;">
        <div class="in-profile-left">
          <div class="in-avatar">${escapeHTML(user.avatar)}</div>
          <div>
            <h2 style="margin:0;">${escapeHTML(user.name)}</h2>
            <div class="text-small text-soft">Уровень ${lvl} · Цель дня ${todayXp}/${dailyGoal} XP</div>
          </div>
        </div>
        <a class="btn btn--secondary btn--sm" href="#/achievements">🏅 ${(user.badges || []).length}/${BADGES.length}</a>
      </div>

      <div class="in-stories stagger-item" style="--stagger:1;">
        <a class="in-story-card" href="#/tasks">
          <div class="in-story-inner">
            <span class="tag tag--pen">Урок</span>
            <div>
              <div style="font-weight:800;font-size:13px;">Grammar</div>
              <div class="text-xs text-soft">${doneCount}/${tasks.length} решено</div>
            </div>
          </div>
        </a>
        <a class="in-story-card" href="#/vocab">
          <div class="in-story-inner">
            <span class="tag tag--sky">Слова</span>
            <div>
              <div style="font-weight:800;font-size:13px;">Лейтнер</div>
              <div class="text-xs text-soft">${masteredCount} выучено</div>
            </div>
          </div>
        </a>
        <a class="in-story-card" href="#/tests">
          <div class="in-story-inner">
            <span class="tag tag--berry">Тест</span>
            <div>
              <div style="font-weight:800;font-size:13px;">Квиз 10</div>
              <div class="text-xs text-soft">Бонус +10 XP</div>
            </div>
          </div>
        </a>
        <a class="in-story-card" href="#/analytics">
          <div class="in-story-inner">
            <span class="tag tag--correct">Прогресс</span>
            <div>
              <div style="font-weight:800;font-size:13px;">Точность</div>
              <div class="text-xs text-soft">${accuracy}%</div>
            </div>
          </div>
        </a>
      </div>

      <div class="in-bento stagger-item" style="--stagger:2;">
        <div class="in-bento-left">
          <div class="in-metric-card">
            <div class="in-metric-item">
              <div class="in-metric-icon" style="background:rgba(255,184,0,.18);">🪙</div>
              <div style="font-weight:800;font-size:18px;">${user.xp}</div>
              <div class="text-xs text-soft">XP / Coins</div>
            </div>
            <div class="in-metric-item">
              <div class="in-metric-icon" style="background:rgba(255,149,0,.18);">⭐</div>
              <div style="font-weight:800;font-size:18px;">${user.streak || 0} дн.</div>
              <div class="text-xs text-soft">Стрик</div>
            </div>
          </div>

          <a class="in-rank-card" href="#/rating">
            <div class="in-metric-icon" style="background:rgba(34,181,93,.15);margin:0;">🏆</div>
            <div>
              <div style="font-weight:800;font-size:16px;">${rank ? `${rank}-е место` : 'Рейтинг'}</div>
              <div class="text-xs text-soft">Общий рейтинг</div>
            </div>
          </a>
        </div>

        <a class="in-homework-card" href="#/tasks">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;">
            <div>
              <div style="font-weight:800;font-size:17px;">Мои задания</div>
              <div style="opacity:.88;font-size:13px;">Уровень ${lvl} · ${xpInLevel}/100 XP</div>
            </div>
            <span style="font-size:18px;">→</span>
          </div>
          <div class="in-homework-pct">${hwPct}%</div>
          <div class="in-homework-wm">🏠</div>
        </a>
      </div>

      <div class="in-promo-banner stagger-item" style="--stagger:3;">
        <div style="min-width:0;">
          <div class="tag tag--gold" style="background:rgba(255,184,0,.22);color:#FFD966;margin-bottom:6px;">
            ${nextTask ? escapeHTML(nextTask.category) : 'Отлично!'}
          </div>
          <div style="font-weight:800;font-size:16px;">
            ${nextTask ? escapeHTML(nextTask.question) : 'Все доступные задания выполнены'}
          </div>
        </div>
        ${nextTask
          ? `<button class="btn btn--primary btn--sm" style="flex-shrink:0;" data-action="start-task" data-id="${escapeHTML(nextTask.id)}">Решать →</button>`
          : `<a class="btn btn--primary btn--sm" style="flex-shrink:0;" href="#/vocab">Словарь →</a>`}
      </div>

      <div class="stagger-item" style="--stagger:4;">
        <h3 style="margin-bottom:12px;">Библиотека и разделы</h3>
        <div class="in-library-grid">
          <a class="in-lib-card" href="#/vocab">
            <div>
              <div style="font-weight:800;">Карточки</div>
              <div class="text-xs text-soft">${masteredCount} слов выучено</div>
            </div>
            <div class="in-lib-badge" style="background:var(--sky);">🃏</div>
          </a>
          <a class="in-lib-card" href="#/tests">
            <div>
              <div style="font-weight:800;">Тесты</div>
              <div class="text-xs text-soft">Словарь и квиз</div>
            </div>
            <div class="in-lib-badge" style="background:var(--berry);">▶</div>
          </a>
          <a class="in-lib-card" href="#/analytics">
            <div>
              <div style="font-weight:800;">Аналитика</div>
              <div class="text-xs text-soft">Точность ${accuracy}%</div>
            </div>
            <div class="in-lib-badge" style="background:var(--correct);">📊</div>
          </a>
          <a class="in-lib-card" href="#/achievements">
            <div>
              <div style="font-weight:800;">Стикеры</div>
              <div class="text-xs text-soft">${(user.badges || []).length} из ${BADGES.length}</div>
            </div>
            <div class="in-lib-badge" style="background:var(--pen);">🏅</div>
          </a>
        </div>
      </div>`;
  }

  function renderTasks(user) {
    const allTasks = State.getTasks();
    const subs = State.getSubmissions().filter((s) => s.userId === user.id);
    const lvl = getLevel(user.xp);
    const completedSet = new Set(user.completedTasks || []);

    const subByTask = {};
    subs.forEach((s) => { subByTask[s.taskId] = s; });

    const q = normalizeAnswer(State.taskSearch);
    let filtered = allTasks.filter((t) => {
      if (q && !normalizeAnswer(t.question).includes(q) && !normalizeAnswer(t.category).includes(q)) return false;
      const sub = subByTask[t.id];
      const isDone = completedSet.has(t.id);
      const isPending = sub && sub.status === 'pending';
      if (State.taskFilter === 'main') return !t.isExtra;
      if (State.taskFilter === 'extra') return t.isExtra;
      if (State.taskFilter === 'done') return isDone;
      if (State.taskFilter === 'pending') return isPending;
      return true;
    });

    if (State.taskSort === 'xp_desc') filtered.sort((a, b) => b.xp - a.xp);
    else if (State.taskSort === 'diff_asc') filtered.sort((a, b) => a.difficulty - b.difficulty);
    else filtered.sort((a, b) => (a.order || 0) - (b.order || 0));

    const doneCount = completedSet.size;
    const pct = allTasks.length ? Math.round((doneCount / allTasks.length) * 100) : 0;

    const filterChips = [
      { id: 'all', label: 'Все' },
      { id: 'main', label: 'Основные' },
      { id: 'extra', label: '⭐ Бонус' },
      { id: 'done', label: '✓ Выполненные' },
      { id: 'pending', label: '⏳ На проверке' }
    ];

    const typeIcon = { choice: '🔘 выбор', fill: '✍️ пропуск', translate: '🌐 перевод' };

    return `
      <div class="stagger-item" style="--stagger:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
        <div>
          <h1>Задания 📝</h1>
          <div class="text-small text-soft">Выполнено ${doneCount} из ${allTasks.length}</div>
        </div>
        <div style="width:200px;max-width:100%;">
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
        </div>
      </div>

      <div class="toolbar stagger-item" style="--stagger:1;">
        <input type="search" class="input toolbar__search" placeholder="Поиск по вопросу или теме..." value="${escapeHTML(State.taskSearch)}" data-action="task-search">
        <select class="select" style="width:auto;" data-action="task-sort">
          <option value="order" ${State.taskSort === 'order' ? 'selected' : ''}>По порядку</option>
          <option value="xp_desc" ${State.taskSort === 'xp_desc' ? 'selected' : ''}>По XP ↓</option>
          <option value="diff_asc" ${State.taskSort === 'diff_asc' ? 'selected' : ''}>По сложности ↑</option>
        </select>
      </div>

      <div class="chips stagger-item" style="--stagger:2;margin-bottom:16px;">
        ${filterChips.map((c) => `
          <button class="chip ${State.taskFilter === c.id ? 'is-active' : ''}" data-action="task-filter" data-filter="${c.id}">${c.label}</button>
        `).join('')}
      </div>

      ${filtered.length === 0 ? `
        <div class="card" style="text-align:center;padding:36px;">
          <div style="font-size:44px;margin-bottom:8px;">🔍</div>
          <h3>Ничего не нашлось</h3>
          <p class="text-soft">Попробуй изменить фильтры или строку поиска.</p>
          <button class="btn btn--secondary" data-action="task-reset-filters">Сбросить фильтры</button>
        </div>
      ` : `
        <div class="tasks-grid">
          ${filtered.map((t, idx) => {
            const isDone = completedSet.has(t.id);
            const sub = subByTask[t.id];
            const isPending = sub && sub.status === 'pending';
            const isReturned = sub && sub.status === 'returned';
            const isLocked = lvl < (t.minLevel || 1);
            const dots = '●'.repeat(t.difficulty) + '○'.repeat(3 - t.difficulty);

            let actionHtml = '';
            if (isLocked) {
              actionHtml = `<span class="text-small text-soft">🔒 Откроется на уровне ${t.minLevel}</span>`;
            } else if (isPending) {
              actionHtml = `<span class="tag tag--sky">⏳ На проверке у учителя</span>`;
            } else if (isReturned) {
              actionHtml = `<button class="btn btn--sm btn--primary" data-action="start-task" data-id="${escapeHTML(t.id)}">Исправить</button>`;
            } else if (isDone) {
              actionHtml = `
                <span class="stamp" style="font-size:12px;">ВЕРНО ✓</span>
                <button class="btn btn--sm btn--secondary" data-action="start-task" data-id="${escapeHTML(t.id)}">Повторить <span class="text-xs text-soft">(тренировка)</span></button>`;
            } else {
              actionHtml = `<button class="btn btn--sm btn--primary" data-action="start-task" data-id="${escapeHTML(t.id)}">Решать →</button>`;
            }

            return `
              <div class="card card--hover task-card stagger-item ${t.isExtra ? 'card--margin' : ''} ${isLocked ? 'card--muted' : ''}" style="--stagger:${Math.min(idx + 3, 10)};">
                <div>
                  <div class="task-card__top">
                    <span class="text-xs text-soft">${typeIcon[t.type] || ''}</span>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <span class="tag tag--sky">${escapeHTML(t.category)}</span>
                      ${t.isExtra ? '<span class="tag tag--berry">⭐ Бонус</span>' : ''}
                      <span class="tag tag--gold">+${t.xp} XP</span>
                    </div>
                  </div>
                  <h3 style="margin-top:10px;">${escapeHTML(t.question)}</h3>
                  ${isReturned && sub.comment ? `
                    <p class="hand" style="color:var(--pen-deep);font-size:13px;margin-top:6px;">
                      ↩ Учитель: «${escapeHTML(sub.comment)}»
                    </p>
                  ` : ''}
                </div>
                <div class="task-card__foot">
                  <span class="text-xs text-soft" title="Сложность">Сложность: ${dots}</span>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    ${actionHtml}
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>
      `}`;
  }

  function initRunnerIfNeeded(taskId) {
    if (State.runner && State.runner.taskId === taskId) return;
    const tasks = State.getTasks();
    const user = State.getCurrentUser();
    const lvl = getLevel(user ? user.xp : 0);
    const queue = tasks.filter((t) => !t.isExtra && lvl >= (t.minLevel || 1)).map((t) => t.id);

    State.runner = {
      taskId,
      attempt: 1,
      hintUsed: false,
      status: 'idle',
      selectedOption: '',
      inputVal: '',
      sessionQueue: queue,
      sessionStats: State.runner && State.runner.sessionStats ? State.runner.sessionStats : { solved: 0, firstTry: 0, xp: 0 },
      showSummary: false
    };
  }

  function renderRunner(user) {
    const r = State.runner;
    const tasks = State.getTasks();
    const task = tasks.find((t) => t.id === r.taskId);
    if (!task) {
      return `<div class="card"><h3>Задание не найдено</h3><a class="btn btn--secondary" href="#/tasks">← К списку</a></div>`;
    }

    if (r.showSummary) {
      const acc = r.sessionStats.solved ? Math.round((r.sessionStats.firstTry / r.sessionStats.solved) * 100) : 100;
      if (acc >= 80) UI.confetti();
      return `
        <div class="runner-wrap stagger-item">
          <div class="card card--margin" style="text-align:center;padding:32px;">
            <div style="font-size:48px;margin-bottom:8px;">🎉</div>
            <h1>Сессия завершена!</h1>
            <p class="text-soft">Решено заданий: ${r.sessionStats.solved} · С 1-й попытки: ${r.sessionStats.firstTry} (${acc}%)</p>
            <div class="xp-pill" style="margin:12px auto;">⭐ Заработано: +${r.sessionStats.xp} XP</div>
            <div style="display:flex;justify-content:center;gap:12px;margin-top:20px;flex-wrap:wrap;">
              <a class="btn btn--primary" href="#/vocab">К словарю 🃏</a>
              <a class="btn btn--secondary" href="#/home">На главную</a>
            </div>
          </div>
        </div>`;
    }

    const isPractice = (user.completedTasks || []).includes(task.id);
    const lvl = getLevel(user.xp);
    if (lvl < (task.minLevel || 1)) {
      return `
        <div class="runner-wrap">
          <div class="card" style="text-align:center;padding:32px;">
            <div style="font-size:42px;">🔒</div>
            <h2>Откроется на уровне ${task.minLevel}</h2>
            <a class="btn btn--secondary" href="#/tasks" style="margin-top:12px;">← К заданиям</a>
          </div>
        </div>`;
    }

    const taskIdx = tasks.findIndex((t) => t.id === task.id);
    const dotsHtml = tasks.map((t, i) => `
      <span class="runner-dot ${t.id === task.id ? 'is-current' : (user.completedTasks || []).includes(t.id) ? 'is-done' : ''}" title="Задание ${i + 1}"></span>
    `).join('');

    let bodyHtml = '';
    if (task.requiresReview) {
      if (r.status === 'submitted') {
        bodyHtml = `
          <div style="text-align:center;padding:24px 0;">
            <div style="font-size:52px;margin-bottom:8px;">📮</div>
            <h2>Отправлено учителю!</h2>
            <p class="text-soft">Учитель проверит работу и начислит до ${task.xp} XP.</p>
            <a class="btn btn--primary" href="#/tasks" style="margin-top:10px;">К заданиям</a>
          </div>`;
      } else {
        bodyHtml = `
          <div class="runner-question">${escapeHTML(task.question)}</div>
          <div class="field">
            <label class="field__label" for="review-answer">Твой ответ (минимум 20 символов)</label>
            <textarea id="review-answer" class="textarea textarea--mono" rows="5" placeholder="Напиши предложения на английском..." data-action="runner-input">${escapeHTML(r.inputVal)}</textarea>
            <div class="text-xs text-soft">Символов: ${r.inputVal.trim().length} / 20</div>
          </div>
          <button class="btn btn--primary" data-action="submit-review">Отправить учителю</button>`;
      }
    } else if (task.type === 'choice') {
      bodyHtml = `
        <div class="runner-question">${escapeHTML(task.question)}</div>
        <div class="options-grid">
          ${(task.options || []).map((opt, i) => {
            const isSel = r.selectedOption === opt;
            let cls = '';
            if (r.status === 'correct' && isSel) cls = 'is-correct';
            else if ((r.status === 'wrong1' || r.status === 'wrong2') && isSel) cls = 'is-wrong';
            else if (r.status === 'wrong2' && normalizeAnswer(opt) === normalizeAnswer(task.answers[0])) cls = 'is-correct';
            else if (isSel) cls = 'is-selected';
            return `
              <button type="button" class="option-btn ${cls}" data-action="runner-select-opt" data-opt="${escapeHTML(opt)}" ${r.status === 'correct' || r.status === 'wrong2' ? 'disabled' : ''}>
                <span class="option-key">${i + 1}</span>
                <span>${escapeHTML(opt)}</span>
              </button>`;
          }).join('')}
        </div>`;
    } else if (task.type === 'fill') {
      const parts = task.question.split('___');
      const inputHtml = `<input id="runner-fill-input" class="inline-fill-input ${r.status === 'wrong1' ? 'wavy-wrong' : ''}" type="text" value="${escapeHTML(r.inputVal)}" placeholder="..." data-action="runner-input" ${r.status === 'correct' || r.status === 'wrong2' ? 'disabled' : ''}>`;
      const qHtml = parts.length > 1
        ? parts.map((p) => escapeHTML(p)).join(inputHtml)
        : `${escapeHTML(task.question)}<div style="margin-top:14px;">${inputHtml}</div>`;
      bodyHtml = `<div class="runner-question">${qHtml}</div>`;
    } else {
      bodyHtml = `
        <div class="runner-question">${escapeHTML(task.question)}</div>
        <div class="field">
          <textarea id="runner-translate-input" class="textarea textarea--mono ${r.status === 'wrong1' ? 'wavy-wrong' : ''}" rows="3" placeholder="Введи перевод на английском (Ctrl+Enter — проверить)..." data-action="runner-input" ${r.status === 'correct' || r.status === 'wrong2' ? 'disabled' : ''}>${escapeHTML(r.inputVal)}</textarea>
        </div>`;
    }

    const expectedXp = isPractice
      ? 0
      : Math.floor((r.attempt === 1 ? task.xp : Math.floor(task.xp * 0.5)) * (r.hintUsed ? 0.5 : 1));

    return `
      <div class="runner-wrap stagger-item">
        <div class="runner-header">
          <div style="display:flex;align-items:center;gap:12px;">
            <a class="icon-btn" href="#/tasks" aria-label="Выйти к списку">✕</a>
            <div>
              <div class="text-small" style="font-weight:700;">Задание ${taskIdx + 1} из ${tasks.length}</div>
              <div class="runner-dots" style="margin-top:4px;">${dotsHtml}</div>
            </div>
          </div>
          ${!task.requiresReview ? `
            <button class="btn btn--sm btn--secondary" data-action="runner-hint" ${r.hintUsed ? 'disabled' : ''}>
              💡 Подсказка ${r.hintUsed ? '(открыта)' : ''}
            </button>
          ` : ''}
        </div>

        <div id="runner-card" class="card card--margin runner-card ${r.status === 'correct' ? 'is-flash-correct' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;gap:8px;">
              <span class="tag tag--sky">${escapeHTML(task.category)}</span>
              ${isPractice ? '<span class="tag tag--correct">Тренировка (0 XP)</span>' : `<span class="tag tag--gold">+${expectedXp} XP${r.attempt === 2 ? ' (2-я попытка)' : ''}</span>`}
            </div>
            ${r.status === 'correct' ? '<span class="stamp stamp--slam">ВЕРНО ✓</span>' : ''}
          </div>

          ${r.hintUsed && task.hint ? `
            <div class="hand" style="margin-top:12px;padding:8px 12px;border-radius:8px;background:var(--paper-deep);font-size:14px;">
              💡 Подсказка: ${escapeHTML(task.hint)}
            </div>
          ` : ''}

          ${bodyHtml}

          ${r.status === 'wrong1' ? `
            <div style="color:var(--pen-deep);font-weight:700;margin-bottom:12px;">
              ✗ Не совсем так — попробуй ещё раз! (осталась 1 попытка, 50% XP)
            </div>
          ` : ''}

          ${r.status === 'wrong2' ? `
            <div class="teacher-answer-note">
              <div class="hand" style="color:var(--pen-deep);font-weight:700;">Правильный ответ (0 XP):</div>
              <div class="mono" style="font-size:17px;font-weight:800;margin-top:4px;">${escapeHTML((task.answers || [])[0] || '')}</div>
            </div>
          ` : ''}

          ${!task.requiresReview ? `
            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
              ${(r.status === 'idle' || r.status === 'wrong1') ? `
                <button class="btn btn--primary" data-action="runner-check">Проверить</button>
              ` : `
                <button class="btn btn--correct" data-action="runner-next">Далее →</button>
              `}
            </div>
          ` : ''}
        </div>
      </div>`;
  }

  function startVocabSession() {
    const user = State.getCurrentUser();
    if (!user) return;
    const words = State.getWords();
    const cat = State.vocabCategory;
    const pool = cat === 'All' ? words : words.filter((w) => w.category === cat);
    const wp = user.wordProgress || {};

    if (State.vocabTab === 'cards') {
      const unmastered = pool.filter((w) => !(wp[w.id] && wp[w.id].mastered));
      unmastered.sort((a, b) => {
        const ba = (wp[a.id] && wp[a.id].box) || 1;
        const bb = (wp[b.id] && wp[b.id].box) || 1;
        return ba - bb;
      });
      State.vocabSession = {
        mode: 'cards',
        items: unmastered.slice(0, 10),
        index: 0,
        flipped: false,
        xpEarned: 0,
        remembered: 0,
        finished: false
      };
    } else if (State.vocabTab === 'test') {
      const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, 10);
      const questions = shuffled.map((w) => {
        const sameCat = words.filter((x) => x.id !== w.id && x.category === w.category);
        const otherCat = words.filter((x) => x.id !== w.id && x.category !== w.category);
        const distractors = sameCat.sort(() => Math.random() - 0.5)
          .concat(otherCat.sort(() => Math.random() - 0.5))
          .map((x) => x.translation)
          .filter((tr, i, arr) => tr !== w.translation && arr.indexOf(tr) === i)
          .slice(0, 3);
        const options = [w.translation].concat(distractors).sort(() => Math.random() - 0.5);
        return { word: w, options };
      });
      State.vocabSession = {
        mode: 'test',
        items: questions,
        index: 0,
        streak: 0,
        correct: 0,
        xpEarned: 0,
        answered: null,
        finished: false
      };
    }
  }

  function renderVocab(user) {
    const words = State.getWords();
    const categories = ['All'].concat(Array.from(new Set(words.map((w) => w.category))));
    const wp = user.wordProgress || {};
    const pool = State.vocabCategory === 'All' ? words : words.filter((w) => w.category === State.vocabCategory);

    let newCnt = 0, learningCnt = 0, masteredCnt = 0;
    pool.forEach((w) => {
      const p = wp[w.id];
      if (!p) newCnt++;
      else if (p.mastered) masteredCnt++;
      else learningCnt++;
    });

    if (!State.vocabSession || State.vocabSession.mode !== State.vocabTab) {
      if (State.vocabTab !== 'bank') startVocabSession();
    }

    let bodyHtml = '';
    if (State.vocabTab === 'cards') {
      const s = State.vocabSession;
      if (!s || s.items.length === 0) {
        bodyHtml = `
          <div class="card" style="text-align:center;padding:36px;">
            <div style="font-size:44px;margin-bottom:8px;">🎉</div>
            <h3>В этой категории все слова выучены!</h3>
            <p class="text-soft">Выбери другую категорию или сбрось прогресс слова в Банке слов.</p>
          </div>`;
      } else if (s.finished) {
        bodyHtml = `
          <div class="card card--margin" style="text-align:center;padding:32px;max-width:480px;margin:0 auto;">
            <div style="font-size:44px;margin-bottom:8px;">🃏</div>
            <h2>Сессия карточек завершена!</h2>
            <p class="text-soft">Вспомнил: ${s.remembered} из ${s.items.length} · Заработано +${s.xpEarned} XP</p>
            <button class="btn btn--primary" data-action="vocab-restart">Ещё 10 карточек</button>
          </div>`;
      } else {
        const w = s.items[s.index];
        const box = (wp[w.id] && wp[w.id].box) || 1;
        bodyHtml = `
          <div style="text-align:center;margin-bottom:8px;" class="text-small text-soft">
            Карточка ${s.index + 1} из ${s.items.length} · Box ${box}/5 · (Пробел — перевернуть)
          </div>
          <div class="flashcard-stage">
            <div id="vocab-flashcard" class="flashcard ${s.flipped ? 'is-flipped' : ''}" data-action="vocab-flip">
              <div class="flashcard__face">
                <span class="tag tag--sky">${escapeHTML(w.category)}</span>
                <div class="flashcard-word">${escapeHTML(w.word)}</div>
                <span class="text-xs text-soft">Нажми, чтобы увидеть перевод</span>
              </div>
              <div class="flashcard__face flashcard__face--back">
                <span class="tag tag--correct">${escapeHTML(w.category)}</span>
                <div class="flashcard-word" style="font-size:28px;">${escapeHTML(w.translation)}</div>
                <span class="text-xs text-soft">${escapeHTML(w.word)}</span>
              </div>
            </div>
          </div>
          <div style="display:flex;justify-content:center;gap:14px;margin-top:16px;">
            <button class="btn btn--danger" data-action="vocab-card-answer" data-known="0">✗ Не помню</button>
            <button class="btn btn--correct" data-action="vocab-card-answer" data-known="1">✓ Помню (+2 XP)</button>
          </div>`;
      }
    } else if (State.vocabTab === 'test') {
      const s = State.vocabSession;
      if (!s || s.items.length === 0) {
        bodyHtml = `<div class="card" style="text-align:center;padding:32px;">Нет слов в выбранной категории.</div>`;
      } else if (s.finished) {
        bodyHtml = `
          <div class="card card--margin" style="text-align:center;padding:32px;max-width:480px;margin:0 auto;">
            <div style="font-size:46px;margin-bottom:8px;">${s.correct === s.items.length ? '🎯' : '⚡'}</div>
            <h2>Тест завершён: ${s.correct} / ${s.items.length}</h2>
            <p class="text-soft">Заработано +${s.xpEarned} XP ${s.correct === 10 ? '(включая бонус +10 XP!)' : ''}</p>
            <button class="btn btn--primary" data-action="vocab-restart">Пройти ещё</button>
          </div>`;
      } else {
        const q = s.items[s.index];
        bodyHtml = `
          <div class="card card--margin" style="max-width:560px;margin:0 auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span class="text-small text-soft">Вопрос ${s.index + 1} из ${s.items.length}</span>
              <span class="tag tag--gold">🔥 серия ${s.streak}</span>
            </div>
            <div class="flashcard-word" style="font-size:32px;margin-bottom:18px;">${escapeHTML(q.word.word)}</div>
            <div class="options-grid">
              ${q.options.map((opt, i) => {
                let cls = '';
                if (s.answered !== null) {
                  if (opt === q.word.translation) cls = 'is-correct';
                  else if (opt === s.answered) cls = 'is-wrong';
                }
                return `
                  <button class="option-btn ${cls}" data-action="vocab-test-opt" data-opt="${escapeHTML(opt)}" ${s.answered !== null ? 'disabled' : ''}>
                    <span class="option-key">${i + 1}</span>
                    <span>${escapeHTML(opt)}</span>
                  </button>`;
              }).join('')}
            </div>
          </div>`;
      }
    } else {
      const q = normalizeAnswer(State.vocabSearch);
      const bankList = pool.filter((w) => !q || normalizeAnswer(w.word).includes(q) || normalizeAnswer(w.translation).includes(q));
      bodyHtml = `
        <div class="card">
          <div class="toolbar">
            <input type="search" class="input toolbar__search" placeholder="Поиск слова или перевода..." value="${escapeHTML(State.vocabSearch)}" data-action="vocab-bank-search">
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Слово</th><th>Перевод</th><th>Категория</th><th>Прогресс</th><th></th></tr></thead>
              <tbody>
                ${bankList.map((w) => {
                  const p = wp[w.id];
                  const box = p ? p.box : 0;
                  const pips = [1, 2, 3, 4, 5].map((n) => `<span class="leitner-pip ${n <= box ? 'is-filled' : ''}"></span>`).join('');
                  return `
                    <tr>
                      <td><strong>${escapeHTML(w.word)}</strong></td>
                      <td>${escapeHTML(w.translation)}</td>
                      <td><span class="tag tag--sky">${escapeHTML(w.category)}</span></td>
                      <td><div class="leitner-boxes" title="Box ${box}/5">${pips}</div></td>
                      <td>
                        ${p && p.mastered ? `<button class="btn btn--sm btn--ghost" data-action="vocab-reset-word" data-id="${escapeHTML(w.id)}">↺ Сбросить</button>` : ''}
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    return `
      <div class="stagger-item" style="--stagger:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
        <h1>Словарь 🃏</h1>
        <div class="segment">
          <button class="segment__btn ${State.vocabTab === 'cards' ? 'is-active' : ''}" data-action="vocab-tab" data-tab="cards">🃏 Карточки</button>
          <button class="segment__btn ${State.vocabTab === 'test' ? 'is-active' : ''}" data-action="vocab-tab" data-tab="test">⚡ Тест</button>
          <button class="segment__btn ${State.vocabTab === 'bank' ? 'is-active' : ''}" data-action="vocab-tab" data-tab="bank">📖 Банк слов</button>
        </div>
      </div>

      <div class="chips stagger-item" style="--stagger:1;margin-bottom:12px;">
        ${categories.map((c) => `
          <button class="chip ${State.vocabCategory === c ? 'is-active' : ''}" data-action="vocab-cat" data-cat="${escapeHTML(c)}">${c === 'All' ? 'Все' : escapeHTML(c)}</button>
        `).join('')}
      </div>

      <div class="deck-stats stagger-item" style="--stagger:2;">
        <span><span class="dot dot--sky"></span>Новые ${newCnt}</span>
        <span><span class="dot dot--gold"></span>Учу ${learningCnt}</span>
        <span><span class="dot dot--correct"></span>Знаю ${masteredCnt}</span>
      </div>

      <div class="stagger-item" style="--stagger:3;">${bodyHtml}</div>`;
  }

  function startGrammarQuiz() {
    const tasks = State.getTasks().filter((t) => t.type === 'choice' && Array.isArray(t.options) && t.options.length > 0);
    const items = tasks.slice().sort(() => Math.random() - 0.5).slice(0, 5);
    State.quizSession = {
      items,
      index: 0,
      correct: 0,
      xpEarned: 0,
      answered: null,
      finished: false
    };
  }

  function renderTests(user) {
    const words = State.getWords();
    const categories = ['All'].concat(Array.from(new Set(words.map((w) => w.category))));
    let bodyHtml = '';

    if (State.testsTab === 'vocab') {
      if (!State.vocabSession || State.vocabSession.mode !== 'test') {
        State.vocabTab = 'test';
        startVocabSession();
      }
      const s = State.vocabSession;
      if (!s || s.items.length === 0) {
        bodyHtml = `<div class="card" style="text-align:center;padding:32px;">Нет слов в выбранной категории.</div>`;
      } else if (s.finished) {
        bodyHtml = `
          <div class="card card--margin" style="text-align:center;padding:32px;max-width:520px;margin:0 auto;">
            <div style="font-size:46px;margin-bottom:8px;">${s.correct === s.items.length ? '🎯' : '⚡'}</div>
            <h2>Тест по словарю завершён: ${s.correct} / ${s.items.length}</h2>
            <p class="text-soft">Заработано +${s.xpEarned} XP ${s.correct === 10 ? '(включая бонус +10 XP!)' : ''}</p>
            <button class="btn btn--primary" data-action="vocab-restart">Пройти ещё</button>
          </div>`;
      } else {
        const q = s.items[s.index];
        bodyHtml = `
          <div class="card card--margin" style="max-width:560px;margin:0 auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span class="text-small text-soft">Вопрос ${s.index + 1} из ${s.items.length}</span>
              <span class="tag tag--gold">🔥 серия ${s.streak}</span>
            </div>
            <div class="flashcard-word" style="font-size:32px;margin-bottom:18px;">${escapeHTML(q.word.word)}</div>
            <div class="options-grid">
              ${q.options.map((opt, i) => {
                let cls = '';
                if (s.answered !== null) {
                  if (opt === q.word.translation) cls = 'is-correct';
                  else if (opt === s.answered) cls = 'is-wrong';
                }
                return `
                  <button class="option-btn ${cls}" data-action="vocab-test-opt" data-opt="${escapeHTML(opt)}" ${s.answered !== null ? 'disabled' : ''}>
                    <span class="option-key">${i + 1}</span>
                    <span>${escapeHTML(opt)}</span>
                  </button>`;
              }).join('')}
            </div>
          </div>`;
      }
    } else {
      if (!State.quizSession) startGrammarQuiz();
      const qz = State.quizSession;
      if (!qz || qz.items.length === 0) {
        bodyHtml = `<div class="card" style="text-align:center;padding:32px;">Нет доступных вопросов с выбором ответа.</div>`;
      } else if (qz.finished) {
        bodyHtml = `
          <div class="card card--margin" style="text-align:center;padding:32px;max-width:520px;margin:0 auto;">
            <div style="font-size:46px;margin-bottom:8px;">📝</div>
            <h2>Грамматический квиз: ${qz.correct} / ${qz.items.length}</h2>
            <p class="text-soft">Заработано +${qz.xpEarned} XP</p>
            <button class="btn btn--primary" data-action="quiz-restart">Новый квиз</button>
          </div>`;
      } else {
        const task = qz.items[qz.index];
        bodyHtml = `
          <div class="card card--margin" style="max-width:580px;margin:0 auto;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span class="text-small text-soft">Вопрос ${qz.index + 1} из ${qz.items.length}</span>
              <span class="tag tag--sky">${escapeHTML(task.category)}</span>
            </div>
            <div class="runner-question" style="margin-top:8px;">${escapeHTML(task.question)}</div>
            <div class="options-grid">
              ${task.options.map((opt, i) => {
                let cls = '';
                if (qz.answered !== null) {
                  if (normalizeAnswer(opt) === normalizeAnswer(task.answers[0])) cls = 'is-correct';
                  else if (opt === qz.answered) cls = 'is-wrong';
                }
                return `
                  <button class="option-btn ${cls}" data-action="quiz-opt" data-opt="${escapeHTML(opt)}" ${qz.answered !== null ? 'disabled' : ''}>
                    <span class="option-key">${i + 1}</span>
                    <span>${escapeHTML(opt)}</span>
                  </button>`;
              }).join('')}
            </div>
          </div>`;
      }
    }

    return `
      <div class="stagger-item" style="--stagger:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
        <h1>Тесты ⚡</h1>
        <div class="segment">
          <button class="segment__btn ${State.testsTab === 'vocab' ? 'is-active' : ''}" data-action="tests-tab" data-tab="vocab">⚡ Тест по словарю</button>
          <button class="segment__btn ${State.testsTab === 'grammar' ? 'is-active' : ''}" data-action="tests-tab" data-tab="grammar">🎯 Грамматический квиз</button>
        </div>
      </div>

      ${State.testsTab === 'vocab' ? `
        <div class="chips stagger-item" style="--stagger:1;margin-bottom:14px;">
          ${categories.map((c) => `
            <button class="chip ${State.vocabCategory === c ? 'is-active' : ''}" data-action="vocab-cat" data-cat="${escapeHTML(c)}">${c === 'All' ? 'Все' : escapeHTML(c)}</button>
          `).join('')}
        </div>
      ` : ''}

      <div class="stagger-item" style="--stagger:2;">${bodyHtml}</div>`;
  }

  function renderAnalytics(user) {
    const tasks = State.getTasks();
    const words = State.getWords();
    const users = State.getUsers();
    const subs = State.getSubmissions();

    if (user.role === 'teacher') {
      const students = users.filter((u) => u.role === 'student');
      const avgXp = students.length ? Math.round(students.reduce((s, u) => s + (u.xp || 0), 0) / students.length) : 0;
      const totalCompleted = students.reduce((s, u) => s + (u.completedTasks || []).length, 0);
      const pendingCount = subs.filter((s) => s.status === 'pending').length;

      return `
        <h1 class="stagger-item" style="--stagger:0;margin-bottom:16px;">Аналитика класса 📊</h1>
        <div class="stats-grid stagger-item" style="--stagger:1;">
          <div class="card stat-tile"><div class="stat-tile__val">${students.length}</div><div class="text-xs text-soft">Студентов</div></div>
          <div class="card stat-tile"><div class="stat-tile__val">${avgXp}</div><div class="text-xs text-soft">Средний XP</div></div>
          <div class="card stat-tile"><div class="stat-tile__val">${totalCompleted}</div><div class="text-xs text-soft">Решено заданий</div></div>
          <div class="card stat-tile"><div class="stat-tile__val">${pendingCount}</div><div class="text-xs text-soft">На проверке</div></div>
        </div>
        <div class="card stagger-item" style="--stagger:2;">
          <h3>Прогресс студентов</h3>
          ${students.map((st) => {
            const pct = tasks.length ? Math.round(((st.completedTasks || []).length / tasks.length) * 100) : 0;
            return `
              <div style="margin:12px 0;">
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;">
                  <span>${escapeHTML(st.avatar)} ${escapeHTML(st.name)} (Ур.${getLevel(st.xp)})</span>
                  <span>${(st.completedTasks || []).length}/${tasks.length} заданий · ${st.xp} XP</span>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
              </div>`;
          }).join('')}
        </div>`;
    }

    const completedSet = new Set(user.completedTasks || []);
    const wp = user.wordProgress || {};
    const masteredCount = Object.values(wp).filter((w) => w && w.mastered).length;
    const attemptEntries = Object.entries(user.attempts || {});
    const firstTry = attemptEntries.filter(([, a]) => a === 1).length;
    const accuracy = attemptEntries.length ? Math.round((firstTry / attemptEntries.length) * 100) : 100;
    const students = users.filter((u) => u.role === 'student').sort((a, b) => b.xp - a.xp);
    const rank = students.findIndex((u) => u.id === user.id) + 1;

    const taskCats = Array.from(new Set(tasks.map((t) => t.category)));
    const wordCats = Array.from(new Set(words.map((w) => w.category)));

    return `
      <h1 class="stagger-item" style="--stagger:0;margin-bottom:16px;">Аналитика прогресса 📊</h1>

      <div class="stats-grid stagger-item" style="--stagger:1;">
        <div class="card stat-tile"><div class="stat-tile__val">${completedSet.size}/${tasks.length}</div><div class="text-xs text-soft">Заданий</div></div>
        <div class="card stat-tile"><div class="stat-tile__val">${masteredCount}/${words.length}</div><div class="text-xs text-soft">Слов выучено</div></div>
        <div class="card stat-tile"><div class="stat-tile__val">${accuracy}%</div><div class="text-xs text-soft">Точность (1-я попытка)</div></div>
        <div class="card stat-tile"><div class="stat-tile__val">#${rank || '—'}</div><div class="text-xs text-soft">Место в рейтинге</div></div>
      </div>

      <div class="home-two-col">
        <div class="card card--margin stagger-item" style="--stagger:2;">
          <h3>Темы заданий</h3>
          ${taskCats.map((cat) => {
            const catTasks = tasks.filter((t) => t.category === cat);
            const done = catTasks.filter((t) => completedSet.has(t.id)).length;
            const pct = catTasks.length ? Math.round((done / catTasks.length) * 100) : 0;
            return `
              <div style="margin:10px 0;">
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;">
                  <span>${escapeHTML(cat)}</span>
                  <span>${done}/${catTasks.length}</span>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
              </div>`;
          }).join('')}
        </div>

        <div class="card stagger-item" style="--stagger:3;">
          <h3>Словарь по категориям</h3>
          ${wordCats.map((cat) => {
            const catWords = words.filter((w) => w.category === cat);
            const m = catWords.filter((w) => wp[w.id] && wp[w.id].mastered).length;
            const pct = catWords.length ? Math.round((m / catWords.length) * 100) : 0;
            return `
              <div style="margin:10px 0;">
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;">
                  <span>${escapeHTML(cat)}</span>
                  <span>${m}/${catWords.length} выучено</span>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:var(--correct);"></div></div>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card stagger-item" style="--stagger:4;">
        <h3>История попыток</h3>
        ${attemptEntries.length === 0 ? `<p class="text-soft text-small">Пока нет завершённых попыток.</p>` : `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Задание</th><th>Тема</th><th>Попытка</th><th>Статус</th></tr></thead>
              <tbody>
                ${attemptEntries.map(([tid, att]) => {
                  const t = tasks.find((x) => x.id === tid);
                  if (!t) return '';
                  const isDone = completedSet.has(tid);
                  return `
                    <tr>
                      <td>${escapeHTML(t.question)}</td>
                      <td><span class="tag tag--sky">${escapeHTML(t.category)}</span></td>
                      <td>${att}-я</td>
                      <td>${isDone ? '<span class="tag tag--correct">Верно</span>' : '<span class="tag tag--pen">Не решено</span>'}</td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>`;
  }

  function renderAchievements(user) {
    const lvl = getLevel(user.xp);
    const xpInLevel = user.xp % 100;
    const unlockedCount = (user.badges || []).length;

    return `
      <h1 class="stagger-item" style="--stagger:0;margin-bottom:16px;">Достижения и уровни 🏅</h1>

      <div class="card card--margin stagger-item" style="--stagger:1;margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div>
            <h2 style="margin:0;">Полка стикеров (${unlockedCount}/${BADGES.length})</h2>
            <p class="text-soft text-small" style="margin:4px 0 0;">Открывай наклейки за задания, слова и серию дней.</p>
          </div>
          <span class="tag tag--gold">🔥 Стрик: ${user.streak || 0} ${plural(user.streak || 0, ['день', 'дня', 'дней'])}</span>
        </div>
        <div class="stickers-shelf" style="margin-top:16px;">
          ${BADGES.map((b) => {
            const unlocked = (user.badges || []).includes(b.id);
            return `
              <div class="sticker-badge ${unlocked ? '' : 'is-locked'}" title="${escapeHTML(b.title)}: ${escapeHTML(b.desc)}">
                <div class="sticker-circle">
                  <span>${b.icon}</span>
                  ${!unlocked ? '<span class="sticker-lock">🔒</span>' : ''}
                </div>
                <span class="text-xs" style="font-weight:700;">${escapeHTML(b.title)}</span>
                <span class="text-xs text-soft">${escapeHTML(b.desc)}</span>
              </div>`;
          }).join('')}
        </div>
      </div>

      <div class="card stagger-item" style="--stagger:2;">
        <h3>Карта уровней (сейчас: Уровень ${lvl})</h3>
        <p class="text-soft text-small">Каждые 100 XP открывают новый уровень. На 2-м уровне открываются ⭐ бонусные задания!</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:12px;">
          ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
            const reached = lvl >= n;
            const isCur = lvl === n;
            return `
              <div class="card" style="padding:12px;text-align:center;${isCur ? 'border:2px solid var(--pen);' : reached ? 'background:var(--paper-deep);' : 'opacity:.55;'}">
                <div style="font-weight:800;">Уровень ${n}</div>
                <div class="text-xs text-soft">${(n - 1) * 100} XP</div>
                <div class="text-xs" style="margin-top:4px;">${n === 2 ? '⭐ Бонусы' : reached ? '✓ Открыт' : '🔒 Закрыт'}</div>
              </div>`;
          }).join('')}
        </div>
        <div class="progress-track" style="margin-top:14px;">
          <div class="progress-fill" style="width:${xpInLevel}%;"></div>
        </div>
        <div class="text-xs text-soft" style="margin-top:6px;">${xpInLevel}/100 XP до уровня ${lvl + 1}</div>
      </div>`;
  }

  function renderRating(user) {
    const students = State.getUsers().filter((u) => u.role === 'student').sort((a, b) => b.xp - a.xp);
    if (students.length === 0) {
      return `
        <div class="card" style="text-align:center;padding:40px;">
          <div style="font-size:44px;margin-bottom:8px;">🏆</div>
          <h2>Рейтинг пока пуст</h2>
          <p class="text-soft">Когда появятся студенты с XP, здесь откроется подиум.</p>
        </div>`;
    }

    const top3 = students.slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];

    return `
      <h1 class="stagger-item" style="--stagger:0;margin-bottom:18px;">Рейтинг студентов 🏆</h1>

      <div class="podium stagger-item" style="--stagger:1;">
        ${top3.map((s, i) => `
          <div class="podium__col podium__col--${i + 1}">
            <div style="font-size:28px;">${medals[i]}</div>
            <div style="font-size:32px;margin:4px 0;">${escapeHTML(s.avatar)}</div>
            <div style="font-weight:800;">${escapeHTML(s.name)}</div>
            <div class="text-small" style="font-weight:700;">${s.xp} XP · Ур.${getLevel(s.xp)}</div>
          </div>
        `).join('')}
      </div>

      <div class="card stagger-item" style="--stagger:2;">
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>#</th><th>Студент</th><th>Уровень</th><th>XP</th><th>✓ Заданий</th><th>📚 Слов</th></tr></thead>
            <tbody>
              ${students.map((s, i) => {
                const mastered = Object.values(s.wordProgress || {}).filter((w) => w && w.mastered).length;
                const isMe = s.id === user.id;
                return `
                  <tr class="${isMe ? 'is-me' : ''}">
                    <td><strong>${i + 1}</strong></td>
                    <td>${escapeHTML(s.avatar)} <strong>${escapeHTML(s.name)}</strong> ${isMe ? '<span class="tag tag--pen">это ты</span>' : ''}</td>
                    <td>Ур.${getLevel(s.xp)}</td>
                    <td><strong>${s.xp}</strong></td>
                    <td>${(s.completedTasks || []).length}</td>
                    <td>${mastered}</td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderTeacher() {
    const tasks = State.getTasks();
    const words = State.getWords();
    const subs = State.getSubmissions();
    const users = State.getUsers();
    const pendingSubs = subs.filter((s) => s.status === 'pending');

    let tabHtml = '';

    if (State.teacherTab === 'tasks') {
      const q = normalizeAnswer(State.teacherSearch);
      let list = tasks.filter((t) => {
        if (State.teacherTypeFilter !== 'all' && t.type !== State.teacherTypeFilter) return false;
        if (q && !normalizeAnswer(t.question).includes(q) && !normalizeAnswer(t.category).includes(q)) return false;
        return true;
      });
      if (State.teacherSort === 'xp_desc') list.sort((a, b) => b.xp - a.xp);
      const selSet = new Set(State.teacherSelectedTasks);

      tabHtml = `
        <div class="toolbar">
          <input type="search" class="input toolbar__search" placeholder="Поиск задания..." value="${escapeHTML(State.teacherSearch)}" data-action="t-task-search">
          <select class="select" style="width:auto;" data-action="t-task-type">
            <option value="all">Все типы</option>
            <option value="choice" ${State.teacherTypeFilter === 'choice' ? 'selected' : ''}>Выбор</option>
            <option value="fill" ${State.teacherTypeFilter === 'fill' ? 'selected' : ''}>Пропуск</option>
            <option value="translate" ${State.teacherTypeFilter === 'translate' ? 'selected' : ''}>Перевод</option>
          </select>
          <select class="select" style="width:auto;" data-action="t-task-sort">
            <option value="order" ${State.teacherSort === 'order' ? 'selected' : ''}>По порядку (drag)</option>
            <option value="xp_desc" ${State.teacherSort === 'xp_desc' ? 'selected' : ''}>По XP ↓</option>
          </select>
          <button class="btn btn--primary" data-action="open-task-drawer">+ Новое задание</button>
        </div>

        ${selSet.size > 0 ? `
          <div class="bulk-bar">
            <span>Выбрано: ${selSet.size}</span>
            <button class="btn btn--sm btn--danger" data-action="bulk-delete-tasks">Удалить ${selSet.size}</button>
          </div>
        ` : ''}

        <div id="teacher-tasks-list">
          ${list.map((t) => `
            <div class="teacher-row" draggable="true" data-task-id="${escapeHTML(t.id)}">
              <span class="drag-handle" title="Перетащить для сортировки">⠿</span>
              <input type="checkbox" ${selSet.has(t.id) ? 'checked' : ''} data-action="t-select-task" data-id="${escapeHTML(t.id)}" aria-label="Выбрать задание">
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(t.question)}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
                  <span class="tag tag--sky">${escapeHTML(t.type)}</span>
                  <span class="tag tag--sky">${escapeHTML(t.category)}</span>
                  ${t.isExtra ? '<span class="tag tag--berry">⭐ Бонус</span>' : ''}
                  <span class="tag tag--gold">${t.xp} XP</span>
                </div>
              </div>
              <button class="icon-btn" data-action="open-task-drawer" data-id="${escapeHTML(t.id)}" aria-label="Редактировать">✏️</button>
              <button class="icon-btn" data-action="delete-task" data-id="${escapeHTML(t.id)}" aria-label="Удалить">🗑</button>
            </div>
          `).join('')}
        </div>`;
    } else if (State.teacherTab === 'vocab') {
      const cats = ['All'].concat(Array.from(new Set(words.map((w) => w.category))));
      const q = normalizeAnswer(State.teacherSearch);
      let list = words.filter((w) => {
        if (State.teacherVocabCat !== 'All' && w.category !== State.teacherVocabCat) return false;
        if (q && !normalizeAnswer(w.word).includes(q) && !normalizeAnswer(w.translation).includes(q)) return false;
        return true;
      });
      if (State.teacherVocabSort === 'diff') list.sort((a, b) => a.difficulty - b.difficulty);
      else list.sort((a, b) => a.word.localeCompare(b.word));
      const selSet = new Set(State.teacherSelectedWords);

      tabHtml = `
        <div class="toolbar">
          <input type="search" class="input toolbar__search" placeholder="Поиск слова..." value="${escapeHTML(State.teacherSearch)}" data-action="t-task-search">
          <select class="select" style="width:auto;" data-action="t-vocab-cat">
            ${cats.map((c) => `<option value="${escapeHTML(c)}" ${State.teacherVocabCat === c ? 'selected' : ''}>${c === 'All' ? 'Все категории' : escapeHTML(c)}</option>`).join('')}
          </select>
          <select class="select" style="width:auto;" data-action="t-vocab-sort">
            <option value="az" ${State.teacherVocabSort === 'az' ? 'selected' : ''}>А–Я</option>
            <option value="diff" ${State.teacherVocabSort === 'diff' ? 'selected' : ''}>По сложности</option>
          </select>
          <button class="btn btn--primary" data-action="open-word-drawer">+ Слово</button>
        </div>

        ${selSet.size > 0 ? `
          <div class="bulk-bar">
            <span>Выбрано слов: ${selSet.size}</span>
            <button class="btn btn--sm btn--danger" data-action="bulk-delete-words">Удалить ${selSet.size}</button>
          </div>
        ` : ''}

        <div class="card" style="margin-bottom:16px;">
          <h3>Быстрый импорт слов</h3>
          <p class="text-small text-soft">По одному на строке в формате <code>word — перевод</code></p>
          <textarea id="quick-import-text" class="textarea textarea--mono" rows="3" placeholder="sunset — закат&#10;notebook — тетрадь"></textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:8px;">
            <button class="btn btn--secondary btn--sm" data-action="quick-import-words">Добавить слова</button>
          </div>
        </div>

        ${list.map((w) => `
          <div class="teacher-row">
            <input type="checkbox" ${selSet.has(w.id) ? 'checked' : ''} data-action="t-select-word" data-id="${escapeHTML(w.id)}" aria-label="Выбрать слово">
            <div style="flex:1;">
              <strong>${escapeHTML(w.word)}</strong> — ${escapeHTML(w.translation)}
              <span class="tag tag--sky" style="margin-left:8px;">${escapeHTML(w.category)}</span>
              <span class="text-xs text-soft" style="margin-left:6px;">d${w.difficulty}</span>
            </div>
            <button class="icon-btn" data-action="delete-word" data-id="${escapeHTML(w.id)}" aria-label="Удалить слово">🗑</button>
          </div>
        `).join('')}`;
    } else if (State.teacherTab === 'review') {
      tabHtml = pendingSubs.length === 0 ? `
        <div class="card" style="text-align:center;padding:36px;">
          <div style="font-size:44px;margin-bottom:8px;">🎉</div>
          <h3>Всё проверено!</h3>
          <p class="text-soft">Новых письменных работ пока нет.</p>
        </div>
      ` : pendingSubs.map((s) => {
        const student = users.find((u) => u.id === s.userId) || { name: 'Студент', avatar: '🎓' };
        const task = tasks.find((t) => t.id === s.taskId) || { question: 'Задание', xp: 50 };
        const isReturning = State.returningSubId === s.id;
        return `
          <div class="card card--margin" style="margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <div><strong>${escapeHTML(student.avatar)} ${escapeHTML(student.name)}</strong></div>
              <span class="text-xs text-soft">${new Date(s.createdAt).toLocaleDateString('ru-RU')}</span>
            </div>
            <div class="text-small text-soft" style="margin-bottom:8px;">${escapeHTML(task.question)}</div>
            <div class="mono" style="padding:14px;border-radius:10px;background:var(--paper-deep);white-space:pre-wrap;margin-bottom:12px;">${escapeHTML(s.answer)}</div>
            ${isReturning ? `
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input id="return-comment-${escapeHTML(s.id)}" class="input" style="flex:1;min-width:200px;" placeholder="Комментарий студенту (обязательно)...">
                <button class="btn btn--danger btn--sm" data-action="confirm-return-sub" data-id="${escapeHTML(s.id)}">Отправить возврат</button>
                <button class="btn btn--ghost btn--sm" data-action="cancel-return-sub">Отмена</button>
              </div>
            ` : `
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button class="btn btn--correct btn--sm" data-action="approve-sub" data-id="${escapeHTML(s.id)}">✓ Зачесть (+${task.xp} XP)</button>
                <button class="btn btn--secondary btn--sm" data-action="start-return-sub" data-id="${escapeHTML(s.id)}">↩ Вернуть</button>
              </div>
            `}
          </div>`;
      }).join('');
    } else {
      const students = users.filter((u) => u.role === 'student');
      tabHtml = `
        <div class="tasks-grid">
          ${students.map((st) => {
            const attempts = Object.values(st.attempts || {});
            const acc = attempts.length ? Math.round((attempts.filter((a) => a === 1).length / attempts.length) * 100) : 100;
            return `
              <div class="card">
                <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">
                  <span style="font-size:32px;">${escapeHTML(st.avatar)}</span>
                  <div>
                    <h3 style="margin:0;">${escapeHTML(st.name)}</h3>
                    <div class="text-small text-soft">Ур.${getLevel(st.xp)} · ${st.xp} XP · Точность ${acc}% · 🔥 ${st.streak || 0}</div>
                  </div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button class="btn btn--secondary btn--sm" data-action="reset-student" data-id="${escapeHTML(st.id)}">Сбросить прогресс</button>
                  <button class="btn btn--danger btn--sm" data-action="delete-student" data-id="${escapeHTML(st.id)}">Удалить профиль</button>
                </div>
              </div>`;
          }).join('')}
        </div>`;
    }

    return `
      <div class="stagger-item" style="--stagger:0;margin-bottom:14px;">
        <h1>Панель учителя 🧑‍🏫</h1>
      </div>

      <div class="segment stagger-item" style="--stagger:1;margin-bottom:16px;">
        <button class="segment__btn ${State.teacherTab === 'tasks' ? 'is-active' : ''}" data-action="teacher-tab" data-tab="tasks">Задания</button>
        <button class="segment__btn ${State.teacherTab === 'vocab' ? 'is-active' : ''}" data-action="teacher-tab" data-tab="vocab">Словарь</button>
        <button class="segment__btn ${State.teacherTab === 'review' ? 'is-active' : ''}" data-action="teacher-tab" data-tab="review">
          Проверка ${pendingSubs.length ? `<span class="nav-badge" style="margin-left:4px;">${pendingSubs.length}</span>` : ''}
        </button>
        <button class="segment__btn ${State.teacherTab === 'students' ? 'is-active' : ''}" data-action="teacher-tab" data-tab="students">Студенты</button>
      </div>

      <div class="stagger-item" style="--stagger:2;">${tabHtml}</div>`;
  }

  function renderSettings(user) {
    const settings = State.getSettings();
    return `
      <h1 class="stagger-item" style="--stagger:0;margin-bottom:16px;">Настройки ⚙️</h1>

      <div class="tasks-grid">
        <div class="card stagger-item" style="--stagger:1;">
          <h3>Оформление и звук</h3>
          <div class="field">
            <span class="field__label">Тема тетради</span>
            <div class="segment">
              <button class="segment__btn ${settings.theme === 'paper' ? 'is-active' : ''}" data-action="set-theme" data-theme="paper">📒 Тетрадь</button>
              <button class="segment__btn ${settings.theme === 'night' ? 'is-active' : ''}" data-action="set-theme" data-theme="night">🌙 Ночная</button>
            </div>
          </div>

          <div class="field">
            <span class="field__label">Звуковые эффекты</span>
            <button class="btn btn--secondary" data-action="toggle-sound">${settings.sound ? '🔊 Звук включён' : '🔇 Звук выключен'}</button>
          </div>

          <div class="field" style="margin-bottom:0;">
            <span class="field__label">Дневная цель (XP)</span>
            <div class="segment">
              ${[20, 30, 50, 100].map((g) => `
                <button class="segment__btn ${settings.dailyGoal === g ? 'is-active' : ''}" data-action="set-daily-goal" data-goal="${g}">${g} XP</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="card stagger-item" style="--stagger:2;">
          <h3>Данные и резервная копия</h3>
          <p class="text-small text-soft">Все данные хранятся локально в браузере (localStorage).</p>
          <div style="display:flex;flex-direction:column;gap:10px;">
            <button class="btn btn--secondary" data-action="export-data">⬇ Экспорт JSON</button>
            <label class="btn btn--secondary" style="cursor:pointer;">
              ⬆ Импорт JSON
              <input type="file" accept=".json,application/json" style="display:none;" data-action="import-data">
            </label>
            ${user.role === 'student' ? `<button class="btn btn--danger" data-action="reset-my-progress">Сбросить мой прогресс</button>` : ''}
            <button class="btn btn--ghost" data-action="logout">🚪 Выйти из профиля</button>
          </div>
        </div>

        <div class="card stagger-item" style="--stagger:3;">
          <h3>О приложении</h3>
          <p class="text-small text-soft">English Tutor Hub v1.0 — офлайн-тренажёр без внешних зависимостей. Открывается локально из файла <code>index.html</code>.</p>
        </div>
      </div>`;
  }

  function render() {
    const app = document.getElementById('app');
    const user = State.getCurrentUser();
    if (!user || State.route === '#/login') {
      app.innerHTML = renderLogin();
      return;
    }

    let content = '';
    if (State.route === '#/home') content = renderHome(user);
    else if (State.route === '#/tasks') content = renderTasks(user);
    else if (State.route === '#/task') content = renderRunner(user);
    else if (State.route === '#/tests') content = renderTests(user);
    else if (State.route === '#/vocab') content = renderVocab(user);
    else if (State.route === '#/analytics') content = renderAnalytics(user);
    else if (State.route === '#/achievements') content = renderAchievements(user);
    else if (State.route === '#/rating') content = renderRating(user);
    else if (State.route === '#/teacher') content = renderTeacher(user);
    else if (State.route === '#/settings') content = renderSettings(user);

    app.innerHTML = renderShell(user, content);
  }

  /* ========================================================================
     8. TEACHER DRAWERS (Task & Word CRUD)
     ======================================================================== */
  function openTaskDrawer(taskId) {
    const task = taskId ? State.getTasks().find((t) => t.id === taskId) : null;
    const t = task || {
      id: '', type: 'choice', question: '', options: ['', '', '', ''],
      answers: [''], hint: '', category: 'Grammar', difficulty: 1,
      xp: 10, isExtra: false, minLevel: 1, requiresReview: false
    };

    UI.openDrawer(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h2>${task ? 'Редактировать задание' : 'Новое задание'}</h2>
        <button class="icon-btn" data-action="close-drawer" aria-label="Закрыть">✕</button>
      </div>
      <form id="task-drawer-form" data-action="save-task-form" data-id="${escapeHTML(t.id)}" novalidate>
        <div class="field">
          <label class="field__label" for="td-type">Тип</label>
          <select id="td-type" class="select" data-action="td-type-change">
            <option value="choice" ${t.type === 'choice' ? 'selected' : ''}>Выбор (4 варианта)</option>
            <option value="fill" ${t.type === 'fill' ? 'selected' : ''}>Пропуск (___)</option>
            <option value="translate" ${t.type === 'translate' ? 'selected' : ''}>Перевод / Письмо</option>
          </select>
        </div>

        <div class="field">
          <label class="field__label" for="td-question">Вопрос</label>
          <textarea id="td-question" class="textarea" rows="2">${escapeHTML(t.question)}</textarea>
        </div>

        <div id="td-choice-box" style="display:${t.type === 'choice' ? 'block' : 'none'};">
          <div class="field">
            <span class="field__label">Варианты (отметьте правильный)</span>
            ${[0, 1, 2, 3].map((i) => {
              const val = (t.options && t.options[i]) || '';
              const checked = val && (t.answers || [])[0] === val;
              return `
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                  <input type="radio" name="td-correct-idx" value="${i}" ${checked || (i === 0 && !task) ? 'checked' : ''}>
                  <input type="text" class="input td-opt-input" value="${escapeHTML(val)}" placeholder="Вариант ${i + 1}">
                </div>`;
            }).join('')}
          </div>
        </div>

        <div id="td-answers-box" style="display:${t.type !== 'choice' ? 'block' : 'none'};">
          <div class="field">
            <span class="field__label">Допустимые ответы (через запятую)</span>
            <input id="td-answers" class="input input--mono" value="${escapeHTML((t.answers || []).join(', '))}" placeholder="например: will stay, 'll stay">
          </div>
        </div>

        <div class="field">
          <label class="field__label" for="td-hint">Подсказка</label>
          <input id="td-hint" class="input" value="${escapeHTML(t.hint || '')}">
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div class="field">
            <label class="field__label" for="td-cat">Категория</label>
            <input id="td-cat" class="input" value="${escapeHTML(t.category || 'Grammar')}">
          </div>
          <div class="field">
            <label class="field__label" for="td-xp">XP (5–100)</label>
            <input id="td-xp" type="number" min="5" max="100" step="5" class="input" value="${t.xp || 10}">
          </div>
        </div>

        <div class="field">
          <label class="field__label" for="td-diff">Сложность (1–3)</label>
          <select id="td-diff" class="select">
            <option value="1" ${t.difficulty === 1 ? 'selected' : ''}>1 — Лёгкое</option>
            <option value="2" ${t.difficulty === 2 ? 'selected' : ''}>2 — Среднее</option>
            <option value="3" ${t.difficulty === 3 ? 'selected' : ''}>3 — Сложное</option>
          </select>
        </div>

        <div class="field">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input id="td-extra" type="checkbox" ${t.isExtra ? 'checked' : ''} data-action="td-extra-change">
            <span>⭐ Бонусное задание</span>
          </label>
        </div>

        <div id="td-extra-box" style="display:${t.isExtra ? 'block' : 'none'};">
          <div class="field">
            <label class="field__label" for="td-minlvl">Мин. уровень (1–5)</label>
            <input id="td-minlvl" type="number" min="1" max="5" class="input" value="${t.minLevel || 2}">
          </div>
        </div>

        <div id="td-review-box" style="display:${t.type === 'translate' ? 'block' : 'none'};">
          <div class="field">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
              <input id="td-review" type="checkbox" ${t.requiresReview ? 'checked' : ''}>
              <span>Требует ручной проверки учителем</span>
            </label>
          </div>
        </div>

        <div id="td-error" class="field-error" style="margin-bottom:10px;"></div>
        <button type="submit" class="btn btn--primary" style="width:100%;">Сохранить задание</button>
      </form>
    `);
  }

  function openWordDrawer() {
    UI.openDrawer(`
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h2>Новое слово</h2>
        <button class="icon-btn" data-action="close-drawer" aria-label="Закрыть">✕</button>
      </div>
      <form id="word-drawer-form" data-action="save-word-form" novalidate>
        <div class="field">
          <label class="field__label" for="wd-word">Слово (English)</label>
          <input id="wd-word" class="input" placeholder="apple">
        </div>
        <div class="field">
          <label class="field__label" for="wd-trans">Перевод</label>
          <input id="wd-trans" class="input" placeholder="яблоко">
        </div>
        <div class="field">
          <label class="field__label" for="wd-cat">Категория</label>
          <input id="wd-cat" class="input" value="Food" placeholder="Food / Travel / ...">
        </div>
        <div class="field">
          <label class="field__label" for="wd-diff">Сложность (1–3)</label>
          <select id="wd-diff" class="select">
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3">3</option>
          </select>
        </div>
        <div id="wd-error" class="field-error" style="margin-bottom:10px;"></div>
        <button type="submit" class="btn btn--primary" style="width:100%;">Добавить слово</button>
      </form>
    `);
  }

  /* ========================================================================
     9. RUNNER LOGIC
     ======================================================================== */
  function checkRunnerAnswer(anchorEl) {
    const r = State.runner;
    const user = State.getCurrentUser();
    const task = State.getTasks().find((t) => t.id === r.taskId);
    if (!r || !user || !task) return;

    const given = task.type === 'choice' ? r.selectedOption : r.inputVal;
    if (!String(given || '').trim()) {
      UI.toast('Введи или выбери ответ', { type: 'info' });
      return;
    }

    const normGiven = normalizeAnswer(given);
    const isCorrect = (task.answers || []).some((a) => normalizeAnswer(a) === normGiven);

    if (isCorrect) {
      AudioFX.play('ding');
      r.status = 'correct';
      const isPractice = (user.completedTasks || []).includes(task.id);
      const base = r.attempt === 1 ? task.xp : Math.floor(task.xp * 0.5);
      const earned = isPractice ? 0 : Math.floor(base * (r.hintUsed ? 0.5 : 1));

      if (!isPractice) {
        State.updateUser(user.id, (u) => {
          if (!u.completedTasks.includes(task.id)) u.completedTasks.push(task.id);
          u.attempts[task.id] = r.attempt;
        });
        awardStudentXp(user.id, earned, anchorEl);
      }

      r.sessionStats.solved++;
      if (r.attempt === 1) r.sessionStats.firstTry++;
      r.sessionStats.xp += earned;

      render();
      State.addTimer(() => {
        if (State.route === '#/task' && State.runner && State.runner.status === 'correct') {
          goNextRunnerTask();
        }
      }, 1400);
    } else {
      AudioFX.play('buzz');
      if (r.attempt === 1) {
        r.attempt = 2;
        r.status = 'wrong1';
        r.inputVal = '';
        r.selectedOption = '';
        render();
        const card = document.getElementById('runner-card');
        if (card) card.classList.add('is-shaking');
        const inp = document.getElementById('runner-fill-input') || document.getElementById('runner-translate-input');
        if (inp) inp.focus();
      } else {
        r.status = 'wrong2';
        const isPractice = (user.completedTasks || []).includes(task.id);
        if (!isPractice) {
          State.updateUser(user.id, (u) => {
            u.attempts[task.id] = 2;
            touchStreakAndDaily(u);
          });
        }
        r.sessionStats.solved++;
        render();
      }
    }
  }

  function goNextRunnerTask() {
    const r = State.runner;
    if (!r) return;
    const q = r.sessionQueue || [];
    const idx = q.indexOf(r.taskId);
    if (idx !== -1 && idx + 1 < q.length) {
      const nextId = q[idx + 1];
      State.runner.taskId = nextId;
      State.runner.attempt = 1;
      State.runner.hintUsed = false;
      State.runner.status = 'idle';
      State.runner.selectedOption = '';
      State.runner.inputVal = '';
      Router.go(`#/task/${nextId}`);
    } else if (idx === q.length - 1 && q.length > 0) {
      r.showSummary = true;
      render();
    } else {
      Router.go('#/tasks');
    }
  }

  /* ========================================================================
     10. EVENT DELEGATION
     ======================================================================== */
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) {
      if (State.userMenuOpen && !e.target.closest('.user-menu-wrap')) {
        State.userMenuOpen = false;
        render();
      }
      return;
    }

    const action = target.getAttribute('data-action');
    const user = State.getCurrentUser();

    if (action === 'toast-action') {
      const aid = target.getAttribute('data-aid');
      const fn = UI._undoMap.get(aid);
      if (fn) {
        UI._undoMap.delete(aid);
        fn();
        const t = target.closest('.toast');
        if (t && t.parentNode) t.parentNode.removeChild(t);
      }
      return;
    }

    if (action === 'close-modal') { UI.closeModal(); return; }
    if (action === 'close-modal-backdrop') {
      if (e.target === target) UI.closeModal();
      return;
    }
    if (action === 'confirm-modal-ok') {
      const fn = UI._modalOk;
      UI.closeModal();
      if (fn) fn();
      return;
    }
    if (action === 'close-drawer') { UI.closeDrawer(); return; }
    if (action === 'close-drawer-backdrop') {
      if (e.target === target) UI.closeDrawer();
      return;
    }

    // Global shell actions
    if (action === 'toggle-sound') {
      const cur = State.getSettings().sound;
      State.saveSettings({ sound: !cur });
      if (!cur) AudioFX.play('click');
      render();
      return;
    }
    if (action === 'toggle-theme') {
      const cur = State.getSettings().theme;
      State.saveSettings({ theme: cur === 'night' ? 'paper' : 'night' });
      AudioFX.play('click');
      render();
      return;
    }
    if (action === 'toggle-user-menu') {
      State.userMenuOpen = !State.userMenuOpen;
      render();
      return;
    }
    if (action === 'go-settings') {
      State.userMenuOpen = false;
      Router.go('#/settings');
      return;
    }
    if (action === 'logout') {
      const token = Store.getToken();
      if (Store.isRemote && token) {
        fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => {});
      }
      Store.setToken('');
      State.setSessionUserId(null);
      State.authTab = 'login';
      State.loginError = '';
      State.runner = null;
      State.vocabSession = null;
      State.quizSession = null;
      Router.go('#/login');
      return;
    }

    // Login & Register actions
    if (action === 'set-auth-tab') {
      State.authTab = target.getAttribute('data-tab') || 'login';
      State.loginError = '';
      render();
      return;
    }
    if (action === 'set-login-role') {
      State.loginRole = target.getAttribute('data-role');
      render();
      return;
    }
    if (action === 'set-login-avatar') {
      State.loginAvatar = target.getAttribute('data-avatar');
      render();
      return;
    }
    if (action === 'demo-login') {
      const uname = target.getAttribute('data-username');
      performRemoteAuth('/api/auth/login', { username: uname, password: '123456' });
      return;
    }

    // Tasks list
    if (action === 'task-filter') {
      State.taskFilter = target.getAttribute('data-filter');
      render();
      return;
    }
    if (action === 'task-reset-filters') {
      State.taskSearch = '';
      State.taskFilter = 'all';
      render();
      return;
    }
    if (action === 'start-task') {
      const tid = target.getAttribute('data-id');
      State.runner = null;
      Router.go(`#/task/${tid}`);
      return;
    }

    // Runner
    if (action === 'runner-hint') {
      if (State.runner && !State.runner.hintUsed) {
        State.runner.hintUsed = true;
        UI.toast('Подсказка открыта (−50% XP)', { type: 'info' });
        render();
      }
      return;
    }
    if (action === 'runner-select-opt') {
      if (State.runner && (State.runner.status === 'idle' || State.runner.status === 'wrong1')) {
        State.runner.selectedOption = target.getAttribute('data-opt');
        AudioFX.play('click');
        render();
      }
      return;
    }
    if (action === 'runner-check') {
      State.clearTimers();
      checkRunnerAnswer(target);
      return;
    }
    if (action === 'runner-next') {
      State.clearTimers();
      goNextRunnerTask();
      return;
    }
    if (action === 'submit-review') {
      const r = State.runner;
      if (!r || !user) return;
      const text = r.inputVal.trim();
      if (text.length < 20) {
        UI.toast('Напиши минимум 20 символов', { type: 'error' });
        return;
      }
      const subs = State.getSubmissions();
      const existingIdx = subs.findIndex((s) => s.taskId === r.taskId && s.userId === user.id && s.status === 'returned');
      if (existingIdx !== -1) {
        subs[existingIdx].answer = text;
        subs[existingIdx].status = 'pending';
        subs[existingIdx].createdAt = new Date().toISOString();
      } else {
        subs.push({
          id: uid('sub'), taskId: r.taskId, userId: user.id,
          answer: text, status: 'pending', comment: '',
          createdAt: new Date().toISOString(), reviewedAt: null
        });
      }
      State.saveSubmissions(subs);
      r.status = 'submitted';
      AudioFX.play('ding');
      render();
      return;
    }

    // Tests
    if (action === 'tests-tab') {
      State.testsTab = target.getAttribute('data-tab');
      if (State.testsTab === 'vocab') {
        State.vocabTab = 'test';
        startVocabSession();
      } else {
        startGrammarQuiz();
      }
      render();
      return;
    }
    if (action === 'quiz-restart') {
      startGrammarQuiz();
      render();
      return;
    }
    if (action === 'quiz-opt') {
      const qz = State.quizSession;
      if (!qz || !user || qz.answered !== null) return;
      const opt = target.getAttribute('data-opt');
      const task = qz.items[qz.index];
      qz.answered = opt;
      const isRight = normalizeAnswer(opt) === normalizeAnswer(task.answers[0]);
      if (isRight) {
        qz.correct++;
        qz.xpEarned += 5;
        AudioFX.play('ding');
        awardStudentXp(user.id, 5, target);
      } else {
        AudioFX.play('buzz');
      }
      render();
      State.addTimer(() => {
        if (qz.index + 1 < qz.items.length) {
          qz.index++;
          qz.answered = null;
        } else {
          qz.finished = true;
        }
        render();
      }, 850);
      return;
    }

    // Vocab
    if (action === 'vocab-tab') {
      State.vocabTab = target.getAttribute('data-tab');
      State.vocabSession = null;
      if (State.vocabTab !== 'bank') startVocabSession();
      render();
      return;
    }
    if (action === 'vocab-cat') {
      State.vocabCategory = target.getAttribute('data-cat');
      State.vocabSession = null;
      if (State.vocabTab !== 'bank') startVocabSession();
      render();
      return;
    }
    if (action === 'vocab-restart') {
      startVocabSession();
      render();
      return;
    }
    if (action === 'vocab-flip') {
      if (State.vocabSession && State.vocabSession.mode === 'cards') {
        State.vocabSession.flipped = !State.vocabSession.flipped;
        AudioFX.play('flip');
        const card = document.getElementById('vocab-flashcard');
        if (card) card.classList.toggle('is-flipped', State.vocabSession.flipped);
      }
      return;
    }
    if (action === 'vocab-card-answer') {
      const s = State.vocabSession;
      if (!s || !user || s.finished) return;
      const known = target.getAttribute('data-known') === '1';
      const w = s.items[s.index];
      let xpGain = 0;

      State.updateUser(user.id, (u) => {
        if (!u.wordProgress) u.wordProgress = {};
        const cur = u.wordProgress[w.id] || { box: 1, mastered: false };
        if (known) {
          cur.box = clamp((cur.box || 1) + 1, 1, 5);
          xpGain += 2;
          if (cur.box === 5 && !cur.mastered) {
            cur.mastered = true;
            xpGain += 5;
          }
        } else {
          cur.box = 1;
          cur.mastered = false;
        }
        u.wordProgress[w.id] = cur;
      });

      if (known) {
        s.remembered++;
        s.xpEarned += xpGain;
        AudioFX.play('ding');
        awardStudentXp(user.id, xpGain, target);
      } else {
        AudioFX.play('buzz');
      }

      const card = document.getElementById('vocab-flashcard');
      if (card) card.classList.add(known ? 'is-leave-right' : 'is-leave-left');

      State.addTimer(() => {
        if (s.index + 1 < s.items.length) {
          s.index++;
          s.flipped = false;
        } else {
          s.finished = true;
        }
        render();
      }, 220);
      return;
    }
    if (action === 'vocab-test-opt') {
      const s = State.vocabSession;
      if (!s || !user || s.answered !== null) return;
      const opt = target.getAttribute('data-opt');
      const q = s.items[s.index];
      s.answered = opt;
      const isRight = opt === q.word.translation;

      if (isRight) {
        s.correct++;
        s.streak++;
        let xpGain = 2;
        if (s.index === s.items.length - 1 && s.correct === 10) {
          xpGain += 10;
          State.updateUser(user.id, (u) => { u.hasPerfectTest = true; });
          UI.confetti();
        }
        s.xpEarned += xpGain;
        AudioFX.play('ding');
        awardStudentXp(user.id, xpGain, target);
      } else {
        s.streak = 0;
        AudioFX.play('buzz');
      }
      render();

      State.addTimer(() => {
        if (s.index + 1 < s.items.length) {
          s.index++;
          s.answered = null;
        } else {
          s.finished = true;
        }
        render();
      }, 850);
      return;
    }
    if (action === 'vocab-reset-word') {
      const wid = target.getAttribute('data-id');
      UI.confirmModal({
        title: 'Сбросить прогресс слова?',
        text: 'Слово вернётся в box 1. Начисленный ранее XP сохранится.',
        onOk: () => {
          State.updateUser(user.id, (u) => {
            if (u.wordProgress) u.wordProgress[wid] = { box: 1, mastered: false };
          });
          render();
        }
      });
      return;
    }

    // Teacher
    if (action === 'teacher-tab') {
      State.teacherTab = target.getAttribute('data-tab');
      State.teacherSearch = '';
      render();
      return;
    }
    if (action === 'open-task-drawer') {
      openTaskDrawer(target.getAttribute('data-id') || null);
      return;
    }
    if (action === 'open-word-drawer') {
      openWordDrawer();
      return;
    }
    if (action === 'delete-task') {
      const tid = target.getAttribute('data-id');
      const prev = State.getTasks();
      const next = prev.filter((t) => t.id !== tid);
      State.saveTasks(next);
      render();
      UI.toast('Задание удалено', {
        type: 'info',
        action: { label: 'Отменить', onClick: () => { State.saveTasks(prev); render(); } }
      });
      return;
    }
    if (action === 'bulk-delete-tasks') {
      const ids = State.teacherSelectedTasks.slice();
      UI.confirmModal({
        title: `Удалить ${ids.length} заданий?`,
        text: 'Их можно будет вернуть кнопкой «Отменить».',
        danger: true,
        onOk: () => {
          const prev = State.getTasks();
          State.saveTasks(prev.filter((t) => !ids.includes(t.id)));
          State.teacherSelectedTasks = [];
          render();
          UI.toast(`Удалено заданий: ${ids.length}`, {
            type: 'info',
            action: { label: 'Отменить', onClick: () => { State.saveTasks(prev); render(); } }
          });
        }
      });
      return;
    }
    if (action === 'delete-word') {
      const wid = target.getAttribute('data-id');
      const prev = State.getWords();
      State.saveWords(prev.filter((w) => w.id !== wid));
      render();
      UI.toast('Слово удалено', {
        type: 'info',
        action: { label: 'Отменить', onClick: () => { State.saveWords(prev); render(); } }
      });
      return;
    }
    if (action === 'bulk-delete-words') {
      const ids = State.teacherSelectedWords.slice();
      UI.confirmModal({
        title: `Удалить ${ids.length} слов?`,
        text: 'Их можно будет вернуть кнопкой «Отменить».',
        danger: true,
        onOk: () => {
          const prev = State.getWords();
          State.saveWords(prev.filter((w) => !ids.includes(w.id)));
          State.teacherSelectedWords = [];
          render();
          UI.toast(`Удалено слов: ${ids.length}`, {
            type: 'info',
            action: { label: 'Отменить', onClick: () => { State.saveWords(prev); render(); } }
          });
        }
      });
      return;
    }
    if (action === 'quick-import-words') {
      const ta = document.getElementById('quick-import-text');
      const lines = (ta ? ta.value : '').split('\n').map((l) => l.trim()).filter(Boolean);
      const parsed = [];
      lines.forEach((line) => {
        const m = line.split(/\s*[—-]\s*/);
        if (m.length >= 2 && m[0].trim() && m[1].trim()) {
          parsed.push({
            id: uid('w'), word: m[0].trim(), translation: m.slice(1).join(' - ').trim(),
            category: State.teacherVocabCat === 'All' ? 'General' : State.teacherVocabCat, difficulty: 1
          });
        }
      });
      if (parsed.length === 0) {
        UI.toast('Не найдено строк формата "word — перевод"', { type: 'error' });
        return;
      }
      const words = State.getWords().concat(parsed);
      State.saveWords(words);
      UI.toast(`Добавлено слов: ${parsed.length}`, { type: 'success' });
      render();
      return;
    }
    if (action === 'approve-sub') {
      const sid = target.getAttribute('data-id');
      const subs = State.getSubmissions();
      const sub = subs.find((s) => s.id === sid);
      if (!sub) return;
      const task = State.getTasks().find((t) => t.id === sub.taskId);
      const xp = task ? task.xp : 50;
      sub.status = 'approved';
      sub.reviewedAt = new Date().toISOString();
      State.saveSubmissions(subs);

      State.updateUser(sub.userId, (u) => {
        if (!u.completedTasks.includes(sub.taskId)) u.completedTasks.push(sub.taskId);
        u.attempts[sub.taskId] = 1;
      });
      awardStudentXp(sub.userId, xp, null);
      UI.toast(`Работа зачтена (+${xp} XP студенту)`, { type: 'success' });
      render();
      return;
    }
    if (action === 'start-return-sub') {
      State.returningSubId = target.getAttribute('data-id');
      render();
      return;
    }
    if (action === 'cancel-return-sub') {
      State.returningSubId = null;
      render();
      return;
    }
    if (action === 'confirm-return-sub') {
      const sid = target.getAttribute('data-id');
      const inp = document.getElementById(`return-comment-${sid}`);
      const comment = inp ? inp.value.trim() : '';
      if (!comment) {
        UI.toast('Укажи комментарий для студента', { type: 'error' });
        return;
      }
      const subs = State.getSubmissions();
      const sub = subs.find((s) => s.id === sid);
      if (sub) {
        sub.status = 'returned';
        sub.comment = comment;
        sub.reviewedAt = new Date().toISOString();
        State.saveSubmissions(subs);
      }
      State.returningSubId = null;
      UI.toast('Работа возвращена на доработку', { type: 'info' });
      render();
      return;
    }
    if (action === 'reset-student') {
      const sid = target.getAttribute('data-id');
      UI.confirmModal({
        title: 'Сбросить прогресс студента?',
        text: 'XP, задания, слова и стикеры будут обнулены.',
        danger: true,
        onOk: () => {
          const prevUsers = State.getUsers();
          State.updateUser(sid, (u) => {
            u.xp = 0; u.completedTasks = []; u.attempts = {};
            u.wordProgress = {}; u.badges = []; u.streak = 0; u.dailyXp = 0;
          });
          render();
          UI.toast('Прогресс сброшен', {
            type: 'info',
            action: { label: 'Отменить', onClick: () => { State.saveUsers(prevUsers); render(); } }
          });
        }
      });
      return;
    }
    if (action === 'delete-student') {
      const sid = target.getAttribute('data-id');
      UI.confirmModal({
        title: 'Удалить профиль студента?',
        text: 'Профиль будет удалён без возможности восстановления.',
        danger: true,
        onOk: () => {
          State.saveUsers(State.getUsers().filter((u) => u.id !== sid));
          if (State.getSessionUserId() === sid) {
            State.setSessionUserId(null);
            Router.go('#/login');
          } else {
            render();
          }
        }
      });
      return;
    }

    // Settings
    if (action === 'set-theme') {
      State.saveSettings({ theme: target.getAttribute('data-theme') });
      render();
      return;
    }
    if (action === 'set-daily-goal') {
      State.saveSettings({ dailyGoal: Number(target.getAttribute('data-goal')) || 30 });
      render();
      return;
    }
    if (action === 'export-data') {
      const blob = new Blob([Store.exportAll()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `english-tutor-backup-${todayKey()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      UI.toast('Резервная копия скачана ✓', { type: 'success' });
      return;
    }
    if (action === 'reset-my-progress') {
      UI.confirmModal({
        title: 'Сбросить весь твой прогресс?',
        text: 'Обнулятся XP, выполненные задания, слова и стикеры.',
        danger: true,
        onOk: () => {
          const prevUsers = State.getUsers();
          State.updateUser(user.id, (u) => {
            u.xp = 0; u.completedTasks = []; u.attempts = {};
            u.wordProgress = {}; u.badges = []; u.streak = 0; u.dailyXp = 0;
          });
          render();
          UI.toast('Прогресс сброшен', {
            type: 'info',
            action: { label: 'Отменить', onClick: () => { State.saveUsers(prevUsers); render(); } }
          });
        }
      });
      return;
    }
  });

  // Input & Change delegation
  document.addEventListener('input', (e) => {
    const action = e.target.getAttribute('data-action');
    if (!action) return;
    if (action === 'task-search') {
      State.taskSearch = e.target.value;
      render();
      const inp = document.querySelector('[data-action="task-search"]');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (action === 'runner-input') {
      if (State.runner) State.runner.inputVal = e.target.value;
    } else if (action === 'vocab-bank-search') {
      State.vocabSearch = e.target.value;
      render();
      const inp = document.querySelector('[data-action="vocab-bank-search"]');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    } else if (action === 't-task-search') {
      State.teacherSearch = e.target.value;
      render();
      const inp = document.querySelector('[data-action="t-task-search"]');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    }
  });

  document.addEventListener('change', (e) => {
    const action = e.target.getAttribute('data-action');
    if (!action) return;
    if (action === 'task-sort') { State.taskSort = e.target.value; render(); }
    else if (action === 't-task-type') { State.teacherTypeFilter = e.target.value; render(); }
    else if (action === 't-task-sort') { State.teacherSort = e.target.value; render(); }
    else if (action === 't-vocab-cat') { State.teacherVocabCat = e.target.value; render(); }
    else if (action === 't-vocab-sort') { State.teacherVocabSort = e.target.value; render(); }
    else if (action === 't-select-task') {
      const id = e.target.getAttribute('data-id');
      if (e.target.checked) State.teacherSelectedTasks.push(id);
      else State.teacherSelectedTasks = State.teacherSelectedTasks.filter((x) => x !== id);
      render();
    } else if (action === 't-select-word') {
      const id = e.target.getAttribute('data-id');
      if (e.target.checked) State.teacherSelectedWords.push(id);
      else State.teacherSelectedWords = State.teacherSelectedWords.filter((x) => x !== id);
      render();
    } else if (action === 'td-type-change') {
      const v = e.target.value;
      document.getElementById('td-choice-box').style.display = v === 'choice' ? 'block' : 'none';
      document.getElementById('td-answers-box').style.display = v !== 'choice' ? 'block' : 'none';
      document.getElementById('td-review-box').style.display = v === 'translate' ? 'block' : 'none';
    } else if (action === 'td-extra-change') {
      document.getElementById('td-extra-box').style.display = e.target.checked ? 'block' : 'none';
    } else if (action === 'import-data') {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        UI.confirmModal({
          title: 'Заменить текущие данные?',
          text: 'Текущие профили, задания и прогресс будут заменены данными из файла.',
          onOk: () => {
            const res = Store.importAll(text);
            if (!res.ok) {
              UI.toast(res.error, { type: 'error' });
            } else {
              applySettings(State.getSettings());
              UI.toast('Данные успешно импортированы ✓', { type: 'success' });
              Router.resolve();
            }
          }
        });
      };
      reader.readAsText(file);
    }
  });

  // Form submissions
  document.addEventListener('submit', (e) => {
    const action = e.target.getAttribute('data-action');
    if (!action) return;
    e.preventDefault();

    if (action === 'login-submit') {
      const username = (document.getElementById('login-username')?.value || '').trim();
      const password = document.getElementById('login-password')?.value || '';
      if (!username || !password) {
        State.loginError = 'Введите логин и пароль';
        render();
        const form = document.querySelector('.login-grid');
        if (form) form.classList.add('is-shaking');
        return;
      }
      performRemoteAuth('/api/auth/login', { username, password });
      return;
    }
    if (action === 'register-submit') {
      const name = (document.getElementById('reg-name')?.value || '').trim();
      const username = (document.getElementById('reg-username')?.value || '').trim();
      const password = document.getElementById('reg-password')?.value || '';
      const password2 = document.getElementById('reg-password2')?.value || '';
      if (name.length < 2 || name.length > 24) {
        State.loginError = 'Имя должно быть от 2 до 24 символов';
        render();
        return;
      }
      if (!/^[a-z0-9_.-]{3,24}$/i.test(username)) {
        State.loginError = 'Логин: 3–24 символа (латиница, цифры, _ . -)';
        render();
        return;
      }
      if (password.length < 4) {
        State.loginError = 'Пароль должен быть не короче 4 символов';
        render();
        return;
      }
      if (password !== password2) {
        State.loginError = 'Пароли не совпадают';
        render();
        return;
      }
      performRemoteAuth('/api/auth/register', {
        name,
        username,
        password,
        role: State.loginRole,
        avatar: State.loginAvatar
      });
      return;
    } else if (action === 'save-task-form') {
      const editId = e.target.getAttribute('data-id');
      const type = document.getElementById('td-type').value;
      const question = document.getElementById('td-question').value.trim();
      const hint = document.getElementById('td-hint').value.trim();
      const category = document.getElementById('td-cat').value.trim() || 'Grammar';
      const xp = clamp(Number(document.getElementById('td-xp').value) || 10, 5, 100);
      const difficulty = clamp(Number(document.getElementById('td-diff').value) || 1, 1, 3);
      const isExtra = document.getElementById('td-extra').checked;
      const minLevel = isExtra ? clamp(Number(document.getElementById('td-minlvl').value) || 2, 1, 5) : 1;
      const requiresReview = type === 'translate' && document.getElementById('td-review').checked;
      const errEl = document.getElementById('td-error');

      if (!question) { errEl.textContent = 'Введите текст вопроса'; return; }

      let options = [];
      let answers = [];
      if (type === 'choice') {
        options = Array.from(document.querySelectorAll('.td-opt-input')).map((el) => el.value.trim());
        if (options.some((o) => !o)) { errEl.textContent = 'Заполните все 4 варианта ответа'; return; }
        const checkedRadio = document.querySelector('input[name="td-correct-idx"]:checked');
        const idx = checkedRadio ? Number(checkedRadio.value) : 0;
        answers = [options[idx]];
      } else if (!requiresReview) {
        answers = document.getElementById('td-answers').value.split(',').map((s) => s.trim()).filter(Boolean);
        if (answers.length === 0) { errEl.textContent = 'Укажите хотя бы один правильный ответ'; return; }
      }

      const tasks = State.getTasks();
      if (editId) {
        const idx = tasks.findIndex((t) => t.id === editId);
        if (idx !== -1) {
          tasks[idx] = Object.assign({}, tasks[idx], {
            type, question, options, answers, hint, category, difficulty, xp, isExtra, minLevel, requiresReview
          });
        }
      } else {
        const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order || 0), 0);
        tasks.push({
          id: uid('t'), type, question, options, answers, hint, category,
          difficulty, xp, isExtra, minLevel, requiresReview, order: maxOrder + 1
        });
      }
      State.saveTasks(tasks);
      UI.closeDrawer();
      UI.toast('Сохранено ✓', { type: 'success' });
      render();
    } else if (action === 'save-word-form') {
      const word = document.getElementById('wd-word').value.trim();
      const translation = document.getElementById('wd-trans').value.trim();
      const category = document.getElementById('wd-cat').value.trim() || 'General';
      const difficulty = Number(document.getElementById('wd-diff').value) || 1;
      const errEl = document.getElementById('wd-error');
      if (!word || !translation) { errEl.textContent = 'Заполните слово и перевод'; return; }
      const words = State.getWords();
      words.push({ id: uid('w'), word, translation, category, difficulty });
      State.saveWords(words);
      UI.closeDrawer();
      UI.toast('Слово добавлено ✓', { type: 'success' });
      render();
    }
  });

  // Drag & Drop for Teacher task reorder
  document.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.teacher-row[data-task-id]');
    if (!row) return;
    State.dragTaskId = row.getAttribute('data-task-id');
    e.dataTransfer.effectAllowed = 'move';
  });

  document.addEventListener('dragover', (e) => {
    const row = e.target.closest('.teacher-row[data-task-id]');
    if (!row || !State.dragTaskId) return;
    e.preventDefault();
    row.classList.add('is-drag-over');
  });

  document.addEventListener('dragleave', (e) => {
    const row = e.target.closest('.teacher-row[data-task-id]');
    if (row) row.classList.remove('is-drag-over');
  });

  document.addEventListener('drop', (e) => {
    const row = e.target.closest('.teacher-row[data-task-id]');
    if (!row || !State.dragTaskId) return;
    e.preventDefault();
    row.classList.remove('is-drag-over');
    const targetId = row.getAttribute('data-task-id');
    if (targetId === State.dragTaskId) return;

    const tasks = State.getTasks();
    const fromIdx = tasks.findIndex((t) => t.id === State.dragTaskId);
    const toIdx = tasks.findIndex((t) => t.id === targetId);
    if (fromIdx !== -1 && toIdx !== -1) {
      const [moved] = tasks.splice(fromIdx, 1);
      tasks.splice(toIdx, 0, moved);
      tasks.forEach((t, i) => { t.order = i + 1; });
      State.saveTasks(tasks);
      State.dragTaskId = null;
      render();
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modalRoot = document.getElementById('modal-root');
      const drawerRoot = document.getElementById('drawer-root');
      if (modalRoot && modalRoot.innerHTML) { UI.closeModal(); return; }
      if (drawerRoot && drawerRoot.innerHTML) { UI.closeDrawer(); return; }
    }

    const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);

    if (State.route === '#/task' && State.runner && !State.runner.showSummary) {
      const task = State.getTasks().find((t) => t.id === State.runner.taskId);
      if (!task) return;
      if (!inInput && task.type === 'choice' && ['1', '2', '3', '4'].includes(e.key)) {
        const opt = (task.options || [])[Number(e.key) - 1];
        if (opt && (State.runner.status === 'idle' || State.runner.status === 'wrong1')) {
          State.runner.selectedOption = opt;
          render();
        }
      } else if (e.key === 'Enter' && (task.type !== 'translate' || e.ctrlKey || e.metaKey)) {
        if (State.runner.status === 'idle' || State.runner.status === 'wrong1') {
          e.preventDefault();
          checkRunnerAnswer(document.querySelector('[data-action="runner-check"]'));
        } else if (State.runner.status === 'correct' || State.runner.status === 'wrong2') {
          e.preventDefault();
          goNextRunnerTask();
        }
      }
    } else if ((State.route === '#/vocab' || State.route === '#/tests') && !inInput) {
      if (State.route === '#/vocab' && State.vocabTab === 'cards' && e.code === 'Space' && State.vocabSession) {
        e.preventDefault();
        State.vocabSession.flipped = !State.vocabSession.flipped;
        AudioFX.play('flip');
        const card = document.getElementById('vocab-flashcard');
        if (card) card.classList.toggle('is-flipped', State.vocabSession.flipped);
      } else if ((State.vocabTab === 'test' || (State.route === '#/tests' && State.testsTab === 'vocab')) && ['1', '2', '3', '4'].includes(e.key)) {
        const btns = document.querySelectorAll('[data-action="vocab-test-opt"]');
        const btn = btns[Number(e.key) - 1];
        if (btn && !btn.disabled) btn.click();
      } else if (State.route === '#/tests' && State.testsTab === 'grammar' && ['1', '2', '3', '4'].includes(e.key)) {
        const btns = document.querySelectorAll('[data-action="quiz-opt"]');
        const btn = btns[Number(e.key) - 1];
        if (btn && !btn.disabled) btn.click();
      }
    }
  });

  /* ========================================================================
     11. BOOTSTRAP
     ======================================================================== */
  (async function bootstrap() {
    if (Store.isRemote) {
      const hydrated = await Store.hydrateFromServer();
      if (!hydrated) {
        State.setSessionUserId(null);
      }
    } else {
      Store.ensureSeeded();
    }
    applySettings(State.getSettings());
    window.addEventListener('hashchange', () => Router.resolve());
    Router.resolve();
  })();
})();
