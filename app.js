(() => {
  'use strict';

  const KEYS = {
    schema: 'adhd_schema_version',
    tasks: 'adhd_tasks',
    focusId: 'adhd_focus_id',
    wins: 'adhd_wins',
    dumps: 'adhd_brain_dumps',
    reminders: 'adhd_reminders',
    aiProvider: 'adhd_ai_provider',
    aiConfig: 'adhd_ai_config',
    sprint: 'adhd_sprint_state',
    installedVersion: 'adhd_installed_version'
  };

  const APP_VERSION = '1.0.0';
  const SCHEMA_VERSION = 1;

  const priorities = ['critical', 'high', 'medium', 'low'];
  const priorityLabel = {
    critical: 'CRITICAL',
    high: 'HIGH',
    medium: 'MEDIUM',
    low: 'LOW'
  };

  const affirmations = [
    'Discomfort is not danger. Keep moving.',
    'You do not need perfect clarity to do the next step.',
    'A short finish beats a long delay.',
    'One completed action beats ten planned actions.',
    'Fear talks loudest before momentum starts.',
    'Starting small is still starting.',
    'You can be overwhelmed and still execute one thing.',
    'Avoidance feels safe and costs more later.',
    'Action creates certainty faster than rumination.',
    'Your brain wants escape. Give it progress instead.',
    'Done earns trust in yourself.',
    'You are not behind. You are in motion now.'
  ];

  const reminderTimeouts = {};
  const state = {
    tasks: [],
    focusId: null,
    wins: [],
    dumps: [],
    reminders: [],
    aiProvider: 'auto',
    aiConfig: {
      ollamaUrl: 'http://localhost:11434',
      ollamaModel: 'llama3.1:8b',
      cloudUrl: 'https://api.groq.com/openai/v1',
      cloudKey: '',
      cloudModel: 'llama-3.3-70b-versatile'
    },
    sprint: {
      sprintMinutes: 25,
      breakMinutes: 5,
      phase: 'idle',
      endAt: null,
      pausedRemainingMs: null
    },
    updateMeta: null,
    activeReminderTaskId: null,
    activeTab: 'mission',
    breath: {
      timerId: null,
      currentPattern: null
    }
  };

  function lsGet(key, def) {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? JSON.parse(v) : def;
    } catch (_e) {
      return def;
    }
  }

  function lsSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (_e) {
      // noop
    }
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function sprintCountKey() {
    return `adhd_sprints_${todayKey()}`;
  }

  function sanitizeText(v) {
    return String(v || '').trim().slice(0, 300);
  }

  function compareVersions(a, b) {
    const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function runMigrations() {
    const schema = lsGet(KEYS.schema, 0);
    if (schema >= SCHEMA_VERSION) return;

    const tasks = lsGet(KEYS.tasks, []).map((t) => ({
      id: t.id || uid(),
      text: sanitizeText(t.text),
      priority: priorities.includes(t.priority) ? t.priority : 'medium',
      dueDate: t.dueDate || null,
      dueTime: t.dueTime || null,
      estimatedMinutes: Number.isFinite(t.estimatedMinutes) ? t.estimatedMinutes : null,
      estimatedLabel: t.estimatedLabel || null
    })).filter((t) => t.text);

    lsSet(KEYS.tasks, tasks);
    lsSet(KEYS.schema, SCHEMA_VERSION);
  }

  function loadState() {
    runMigrations();
    state.tasks = lsGet(KEYS.tasks, []);
    state.focusId = lsGet(KEYS.focusId, null);
    state.wins = lsGet(KEYS.wins, []);
    state.dumps = lsGet(KEYS.dumps, []);
    state.reminders = lsGet(KEYS.reminders, []);
    state.aiProvider = lsGet(KEYS.aiProvider, 'auto');
    state.aiConfig = Object.assign({}, state.aiConfig, lsGet(KEYS.aiConfig, {}));
    state.sprint = Object.assign({}, state.sprint, lsGet(KEYS.sprint, {}));
  }

  function persistMain() {
    lsSet(KEYS.tasks, state.tasks);
    lsSet(KEYS.focusId, state.focusId);
    lsSet(KEYS.wins, state.wins);
    lsSet(KEYS.dumps, state.dumps);
    lsSet(KEYS.reminders, state.reminders);
    lsSet(KEYS.aiProvider, state.aiProvider);
    lsSet(KEYS.aiConfig, state.aiConfig);
    lsSet(KEYS.sprint, state.sprint);
  }

  function $id(id) {
    return document.getElementById(id);
  }

  function openOverlay(id) {
    const overlay = $id(id);
    if (!overlay) return;
    overlay.style.display = 'flex';
    overlay.style.flexDirection = 'column';
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const panel = overlay.querySelector('.settings-panel');
      if (panel) panel.style.transform = 'translateY(0)';
    }));
  }

  function closeOverlay(id) {
    const overlay = $id(id);
    if (!overlay) return;
    const panel = overlay.querySelector('.settings-panel');
    if (panel) panel.style.transform = 'translateY(100%)';
    setTimeout(() => {
      overlay.style.display = 'none';
      const anyOpen = Array.from(document.querySelectorAll('.settings-overlay')).some((el) => el.style.display !== 'none');
      if (!anyOpen) document.body.style.overflow = 'hidden';
    }, 300);
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    const panel = document.querySelector(`[data-panel="${tab}"]`);
    const btn = document.querySelector(`.nav-btn[data-tab="${tab}"]`);
    if (panel) panel.classList.add('active');
    if (btn) btn.classList.add('active');
  }

  function priorityClass(p) {
    return `p-${p}`;
  }

  function formatDue(task) {
    if (!task.dueDate) return '';
    const d = new Date(`${task.dueDate}T${task.dueTime || '12:00'}`);
    const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const tm = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day} ${tm}`;
  }

  function renderFocus() {
    const zone = $id('focus-zone');
    const t = state.tasks.find((x) => x.id === state.focusId);
    if (!t) {
      zone.innerHTML = '';
      const msg = document.createElement('div');
      msg.className = 'sub';
      msg.style.margin = '0';
      msg.textContent = 'Pick a task below and hit Focus to lock in.';
      zone.appendChild(msg);
      return;
    }

    zone.innerHTML = '';
    const heading = document.createElement('div');
    heading.className = 'badge p-medium';
    heading.textContent = 'ACTIVE FOCUS';

    const text = document.createElement('h1');
    text.style.marginTop = '8px';
    text.textContent = t.text;

    const est = document.createElement('div');
    est.className = 'sub';
    est.textContent = t.estimatedLabel ? `Estimate: ${t.estimatedLabel}` : 'Estimate: not set';

    const actions = document.createElement('div');
    actions.className = 'row wrap';

    const doneBtn = document.createElement('button');
    doneBtn.className = 'btn good';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', () => completeTask(t.id));

    const backBtn = document.createElement('button');
    backBtn.className = 'btn secondary';
    backBtn.textContent = 'Back to List';
    backBtn.addEventListener('click', () => {
      state.focusId = null;
      persistMain();
      renderTasks();
    });

    actions.append(doneBtn, backBtn);
    zone.append(heading, text, est, actions);
  }

  function setTaskReminderAt(task, reminderDate) {
    cancelTaskReminder(task.id, false);
    const reminder = {
      id: uid(),
      taskId: task.id,
      taskText: task.text,
      reminderAt: reminderDate.toISOString(),
      fired: false
    };
    state.reminders.push(reminder);
    persistMain();
    scheduleReminderTimeout(reminder);
  }

  function cancelTaskReminder(taskId, persist = true) {
    const rem = state.reminders.find((r) => r.taskId === taskId && !r.fired);
    if (rem && reminderTimeouts[rem.id]) {
      clearTimeout(reminderTimeouts[rem.id]);
      delete reminderTimeouts[rem.id];
    }
    state.reminders = state.reminders.filter((r) => !(r.taskId === taskId && !r.fired));
    if (persist) persistMain();
  }

  function fireReminder(reminderId, taskText, taskId) {
    const rem = state.reminders.find((r) => r.id === reminderId);
    if (rem) rem.fired = true;
    persistMain();
    if (reminderTimeouts[reminderId]) {
      clearTimeout(reminderTimeouts[reminderId]);
      delete reminderTimeouts[reminderId];
    }

    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('ADHD Command Center', { body: taskText });
      }
    } catch (_e) {
      // noop
    }

    state.activeReminderTaskId = taskId || null;
    showReminderBanner(taskText);
    renderTasks();
  }

  function showReminderBanner(text) {
    const b = $id('reminder-banner');
    $id('reminder-text').textContent = text;
    b.classList.add('show');
    setTimeout(() => b.classList.remove('show'), 8000);
  }

  function scheduleReminderTimeout(reminder) {
    const ms = new Date(reminder.reminderAt).getTime() - Date.now();
    if (ms <= 0) {
      fireReminder(reminder.id, reminder.taskText, reminder.taskId);
      return;
    }

    const cap = 2147483000;
    if (ms > cap) return;
    reminderTimeouts[reminder.id] = setTimeout(() => {
      fireReminder(reminder.id, reminder.taskText, reminder.taskId);
    }, ms);
  }

  function loadPendingReminders() {
    const now = Date.now();
    state.reminders.filter((r) => !r.fired).forEach((rem) => {
      const at = new Date(rem.reminderAt).getTime();
      if (at <= now) fireReminder(rem.id, rem.taskText, rem.taskId);
      else scheduleReminderTimeout(rem);
    });
  }

  function reminderRescan() {
    const now = Date.now();
    let changed = false;
    state.reminders.filter((r) => !r.fired).forEach((rem) => {
      const at = new Date(rem.reminderAt).getTime();
      if (at <= now) {
        fireReminder(rem.id, rem.taskText, rem.taskId);
        changed = true;
      } else if (!reminderTimeouts[rem.id]) {
        scheduleReminderTimeout(rem);
      }
    });
    if (changed) persistMain();
  }

  function renderTasks() {
    renderFocus();
    const list = $id('task-list');
    list.innerHTML = '';

    if (!state.tasks.length) {
      const empty = document.createElement('div');
      empty.className = 'card sub';
      empty.textContent = 'No tasks yet. Add one target and move.';
      list.appendChild(empty);
      return;
    }

    state.tasks.forEach((task, idx) => {
      const card = document.createElement('div');
      card.className = 'card task-item';

      const top = document.createElement('div');
      top.className = 'task-top';

      const title = document.createElement('div');
      title.className = 'task-text';
      title.textContent = task.text;

      const p = document.createElement('button');
      p.className = `badge ${priorityClass(task.priority)}`;
      p.textContent = priorityLabel[task.priority];
      p.addEventListener('click', () => {
        const i = priorities.indexOf(task.priority);
        task.priority = priorities[(i + 1) % priorities.length];
        persistMain();
        renderTasks();
      });

      top.append(title, p);

      const meta = document.createElement('div');
      meta.className = 'row wrap';
      if (task.dueDate) {
        const due = document.createElement('span');
        due.className = 'badge p-medium';
        due.textContent = `Date ${formatDue(task)}`;
        meta.appendChild(due);
      }
      if (task.estimatedLabel) {
        const est = document.createElement('span');
        est.className = 'badge p-low';
        est.textContent = `Time ${task.estimatedLabel}`;
        meta.appendChild(est);
      }
      const activeRem = state.reminders.find((r) => r.taskId === task.id && !r.fired);
      if (activeRem) {
        const rr = document.createElement('span');
        rr.className = 'badge p-medium';
        rr.textContent = `Bell ${new Date(activeRem.reminderAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
        meta.appendChild(rr);
      }

      const actions = document.createElement('div');
      actions.className = 'task-actions';
      const btn = (text, cls, onClick) => {
        const b = document.createElement('button');
        b.className = `btn small ${cls || 'secondary'}`;
        b.textContent = text;
        b.addEventListener('click', onClick);
        return b;
      };

      actions.append(
        btn('Up', 'secondary', () => {
          if (idx === 0) return;
          [state.tasks[idx - 1], state.tasks[idx]] = [state.tasks[idx], state.tasks[idx - 1]];
          persistMain();
          renderTasks();
        }),
        btn('Down', 'secondary', () => {
          if (idx >= state.tasks.length - 1) return;
          [state.tasks[idx + 1], state.tasks[idx]] = [state.tasks[idx], state.tasks[idx + 1]];
          persistMain();
          renderTasks();
        }),
        btn('Focus', '', () => {
          state.focusId = task.id;
          persistMain();
          renderTasks();
        }),
        btn('Time', 'secondary', () => togglePicker(card, 'estimate')),
        btn('Date', 'secondary', () => togglePicker(card, 'calendar')),
        btn('Bell', 'secondary', () => togglePicker(card, 'reminder')),
        btn('Done', 'good', () => completeTask(task.id)),
        btn('Delete', 'danger', () => deleteTask(task.id))
      );

      card.append(top, meta, actions, buildEstimatePicker(task), buildCalendarPicker(task), buildReminderPicker(task));
      list.appendChild(card);
    });
  }

  function togglePicker(card, type) {
    card.querySelectorAll('.picker').forEach((el) => {
      if (el.dataset.type === type) el.classList.toggle('open');
      else el.classList.remove('open');
    });
  }

  function buildEstimatePicker(task) {
    const wrap = document.createElement('div');
    wrap.className = 'picker card';
    wrap.dataset.type = 'estimate';

    const chips = document.createElement('div');
    chips.className = 'chips';
    [10, 15, 25, 30, 45, 60, 90, 120, 180, 240].forEach((mins) => {
      const c = document.createElement('button');
      c.className = 'chip';
      c.textContent = mins >= 60 ? `${mins / 60}h` : `${mins}m`;
      c.addEventListener('click', () => {
        task.estimatedMinutes = mins;
        task.estimatedLabel = mins >= 60 ? `${mins / 60} hr` : `${mins} min`;
        persistMain();
        renderTasks();
      });
      chips.appendChild(c);
    });

    const row = document.createElement('div');
    row.className = 'row';
    row.style.marginTop = '8px';

    const input = document.createElement('input');
    input.className = 'input';
    input.type = 'number';
    input.min = '1';
    input.placeholder = 'Custom minutes';

    const save = document.createElement('button');
    save.className = 'btn small secondary';
    save.textContent = 'Set';
    save.addEventListener('click', () => {
      const v = parseInt(input.value, 10);
      if (!Number.isFinite(v) || v < 1) return;
      task.estimatedMinutes = v;
      task.estimatedLabel = `${v} min`;
      persistMain();
      renderTasks();
    });

    const ai = document.createElement('button');
    ai.className = 'btn small';
    ai.style.marginTop = '8px';
    ai.textContent = 'AI Estimate';
    ai.addEventListener('click', async () => {
      ai.disabled = true;
      ai.textContent = 'Estimating...';
      const prompt = `Estimate this task for someone with ADHD.\nTask: ${task.text}\nPriority: ${task.priority}\nRespond exactly:\nESTIMATE: ...\nCHUNK: ...\nTIP: ...`;
      const fallback = 'ESTIMATE: 20-40 min\nCHUNK: 25 min\nTIP: Start with 5 minutes and keep momentum.';
      const result = await aiChat(prompt, fallback);
      const match = result.match(/ESTIMATE:\s*(.+)/i);
      task.estimatedLabel = match ? match[1].trim() : '25 min';
      persistMain();
      renderTasks();
    });

    row.append(input, save);
    wrap.append(chips, row, ai);
    return wrap;
  }

  function buildCalendarPicker(task) {
    const wrap = document.createElement('div');
    wrap.className = 'picker card';
    wrap.dataset.type = 'calendar';

    const row = document.createElement('div');
    row.className = 'row wrap';

    const date = document.createElement('input');
    date.className = 'input';
    date.type = 'date';
    date.value = task.dueDate || '';

    const time = document.createElement('input');
    time.className = 'input';
    time.type = 'time';
    time.value = task.dueTime || '';

    const save = document.createElement('button');
    save.className = 'btn small secondary';
    save.textContent = 'Save Date';
    save.addEventListener('click', () => {
      task.dueDate = date.value || null;
      task.dueTime = time.value || null;
      persistMain();
      renderTasks();
    });

    const ics = document.createElement('button');
    ics.className = 'btn small';
    ics.textContent = 'Add To Calendar';
    ics.addEventListener('click', () => {
      task.dueDate = date.value || task.dueDate;
      task.dueTime = time.value || task.dueTime;
      persistMain();
      generateICS(task);
      renderTasks();
    });

    row.append(date, time, save, ics);
    wrap.append(row);
    return wrap;
  }

  function buildReminderPicker(task) {
    const wrap = document.createElement('div');
    wrap.className = 'picker card';
    wrap.dataset.type = 'reminder';

    const chips = document.createElement('div');
    chips.className = 'chips';

    [5, 10, 15, 30, 60, 120].forEach((mins) => {
      const c = document.createElement('button');
      c.className = 'chip';
      c.textContent = `+${mins}m`;
      c.addEventListener('click', async () => {
        await askNotificationOnce();
        const at = new Date(Date.now() + mins * 60000);
        setTaskReminderAt(task, at);
        renderTasks();
      });
      chips.appendChild(c);
    });

    const row = document.createElement('div');
    row.className = 'row';
    row.style.marginTop = '8px';

    const time = document.createElement('input');
    time.className = 'input';
    time.type = 'time';

    const set = document.createElement('button');
    set.className = 'btn small secondary';
    set.textContent = 'Set Time';
    set.addEventListener('click', async () => {
      if (!time.value) return;
      await askNotificationOnce();
      const [hh, mm] = time.value.split(':').map((x) => parseInt(x, 10));
      const dt = new Date();
      dt.setHours(hh, mm, 0, 0);
      if (dt.getTime() < Date.now()) dt.setDate(dt.getDate() + 1);
      setTaskReminderAt(task, dt);
      renderTasks();
    });

    const cancel = document.createElement('button');
    cancel.className = 'btn small danger';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
      cancelTaskReminder(task.id);
      renderTasks();
    });

    row.append(time, set, cancel);
    wrap.append(chips, row);
    return wrap;
  }

  function deleteTask(taskId) {
    state.tasks = state.tasks.filter((t) => t.id !== taskId);
    if (state.focusId === taskId) state.focusId = null;
    cancelTaskReminder(taskId, false);
    persistMain();
    renderTasks();
  }

  async function completeTask(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;

    deleteTask(taskId);
    state.wins.unshift({
      id: uid(),
      text: task.text,
      createdAt: new Date().toISOString(),
      aiText: null
    });
    persistMain();
    renderWins();
    spawnConfetti();

    openOverlay('win-modal');
    $id('win-modal-text').textContent = 'Grounding message loading...';

    const prompt = `Jason has ADHD and just completed: ${task.text}. Give a direct 2-3 sentence grounding message about momentum and fear of success.`;
    const fallback = 'You finished the hard part: starting and staying with it. Momentum is evidence, not luck. Keep stacking one clear action at a time.';
    const msg = await aiChat(prompt, fallback);
    $id('win-modal-text').textContent = msg;
  }

  function spawnConfetti() {
    const palette = ['#8a5cff', '#00e5ff', '#00ffbc', '#ffb020', '#ff2bd6'];
    for (let i = 0; i < 60; i += 1) {
      const d = document.createElement('div');
      d.className = 'confetti';
      d.style.left = `${Math.random() * 100}vw`;
      d.style.background = palette[Math.floor(Math.random() * palette.length)];
      d.style.animationDelay = `${Math.random() * 0.4}s`;
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 3600);
    }
  }

  function sortByPriority() {
    const rank = { critical: 0, high: 1, medium: 2, low: 3 };
    state.tasks.sort((a, b) => rank[a.priority] - rank[b.priority]);
    persistMain();
    renderTasks();
  }

  async function aiPrioritize() {
    const box = $id('ai-priority-box');
    box.style.display = 'block';
    box.textContent = 'Analyzing priorities...';

    const list = state.tasks.map((t, i) => `${i + 1}. ${t.text} (${t.priority})`).join('\n');
    const prompt = `Jason has ADHD and tends to fear success and self-sabotage.\nTasks:\n${list}\nRank them by what he should tackle first and why. Give numbered list with one short reason.`;
    const fallback = 'Pick the task haunting you the most first. It is usually the biggest source of friction.';
    box.textContent = await aiChat(prompt, fallback);
  }

  function renderDumps() {
    const list = $id('dump-list');
    list.innerHTML = '';
    state.dumps.forEach((d) => {
      const item = document.createElement('div');
      item.className = 'card';
      const head = document.createElement('div');
      head.className = 'item-head';
      const ts = document.createElement('span');
      ts.className = 'sub';
      ts.textContent = new Date(d.createdAt).toLocaleString();
      const del = document.createElement('button');
      del.className = 'btn small danger';
      del.textContent = 'Delete';
      del.addEventListener('click', () => {
        state.dumps = state.dumps.filter((x) => x.id !== d.id);
        persistMain();
        renderDumps();
      });
      head.append(ts, del);
      const body = document.createElement('div');
      body.textContent = d.text;
      item.append(head, body);
      list.appendChild(item);
    });
  }

  function renderWins() {
    $id('win-count').textContent = `${state.wins.length} wins`;
    const list = $id('win-list');
    list.innerHTML = '';
    state.wins.forEach((w) => {
      const item = document.createElement('div');
      item.className = 'card';
      const h = document.createElement('div');
      h.className = 'item-head';
      const ts = document.createElement('span');
      ts.className = 'sub';
      ts.textContent = new Date(w.createdAt).toLocaleString();
      const del = document.createElement('button');
      del.className = 'btn small danger';
      del.textContent = 'Delete';
      del.addEventListener('click', () => {
        state.wins = state.wins.filter((x) => x.id !== w.id);
        persistMain();
        renderWins();
      });
      h.append(ts, del);
      const text = document.createElement('div');
      text.textContent = w.text;
      item.append(h, text);
      if (w.aiText) {
        const ai = document.createElement('div');
        ai.className = 'sub';
        ai.style.marginTop = '6px';
        ai.textContent = w.aiText;
        item.appendChild(ai);
      }
      list.appendChild(item);
    });
  }

  async function aiPatternCheck() {
    const box = $id('ai-pattern-box');
    box.style.display = 'block';
    box.textContent = 'Reviewing win patterns...';
    const list = state.wins.slice(0, 20).map((w) => `- ${w.text}`).join('\n');
    const prompt = `Jason has ADHD and fears success. Recent wins:\n${list}\nIdentify the pattern and give a direct 2-3 sentence reality check.`;
    const fallback = 'You consistently finish meaningful work when you choose one clear target. Your wins are not random; they are repeatable behavior under pressure.';
    box.textContent = await aiChat(prompt, fallback);
  }

  function getAIProvider() {
    return state.aiProvider;
  }

  function getAIConfig() {
    return state.aiConfig;
  }

  async function aiChat(prompt, fallback) {
    const provider = getAIProvider();
    const config = getAIConfig();

    if (provider === 'ollama' || (provider === 'auto' && !config.cloudKey)) {
      return _fetchOllama(config.ollamaUrl, config.ollamaModel, prompt, fallback);
    }
    if (provider === 'cloud' || (provider === 'auto' && config.cloudKey)) {
      return _fetchOpenAICompat(config.cloudUrl, config.cloudKey, config.cloudModel, prompt, fallback);
    }
    return fallback;
  }

  async function _fetchOpenAICompat(baseUrl, apiKey, model, prompt, fallback) {
    if (!apiKey) return fallback;
    try {
      const res = await fetch(baseUrl.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + apiKey
        },
        body: JSON.stringify({
          model: model || 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 500,
          temperature: 0.7
        })
      });
      if (!res.ok) return fallback;
      const data = await res.json();
      return data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content.trim() : fallback;
    } catch (_e) {
      return fallback;
    }
  }

  async function _fetchOllama(baseUrl, model, prompt, fallback) {
    try {
      const res = await fetch((baseUrl || 'http://localhost:11434').replace(/\/$/, '') + '/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model || 'llama3.1:8b',
          messages: [{ role: 'user', content: prompt }],
          stream: false
        })
      });
      if (!res.ok) return 'Ollama error. Is it running?';
      const data = await res.json();
      return data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content.trim() : fallback;
    } catch (_e) {
      return 'Cannot reach Ollama. Start with OLLAMA_ORIGINS=* ollama serve';
    }
  }

  function generateICS(task) {
    const now = new Date();
    const datePart = task.dueDate || now.toISOString().slice(0, 10);
    const timePart = task.dueTime || '12:00';
    const start = new Date(`${datePart}T${timePart}:00`);
    const end = new Date(start.getTime() + 60 * 60000);

    const fmt = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const esc = (s) => String(s || '').replace(/\n/g, ' ').replace(/,/g, '\\,').replace(/;/g, '\\;');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Zentinel//ADHD Command Center//EN',
      'BEGIN:VEVENT',
      `UID:${uid()}@zentinel-adhd`,
      `DTSTAMP:${fmt(new Date())}`,
      `DTSTART:${fmt(start)}`,
      `DTEND:${fmt(end)}`,
      `SUMMARY:${esc(task.text)}`,
      'DESCRIPTION:Created by ADHD Command Center',
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'ACTION:DISPLAY',
      'DESCRIPTION:ADHD task reminder',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `task-${Date.now()}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function askNotificationOnce() {
    if (!('Notification' in window)) return Promise.resolve();
    if (Notification.permission === 'default') return Notification.requestPermission();
    return Promise.resolve(Notification.permission);
  }

  function setAffirmation() {
    const d = new Date();
    const idx = (d.getFullYear() * 1000 + (d.getMonth() + 1) * 50 + d.getDate()) % affirmations.length;
    $id('affirmation-text').textContent = affirmations[idx];
  }

  function renderSprintCount() {
    const c = lsGet(sprintCountKey(), 0);
    $id('sprint-count').textContent = `Sprints today: ${c}`;
  }

  function updateTimerRing(remainMs, totalMs, phase) {
    const circle = $id('timer-progress');
    const r = 100;
    const c = 2 * Math.PI * r;
    circle.style.strokeDasharray = String(c);
    const ratio = Math.max(0, Math.min(1, remainMs / totalMs));
    circle.style.strokeDashoffset = String(c * ratio);
    circle.style.stroke = phase === 'break' ? '#00e5ff' : '#8a5cff';
  }

  function formatClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function sprintTick() {
    if (state.sprint.phase === 'idle' || state.sprint.phase === 'paused') return;
    const remain = state.sprint.endAt - Date.now();
    const total = (state.sprint.phase === 'sprint' ? state.sprint.sprintMinutes : state.sprint.breakMinutes) * 60000;

    if (remain <= 0) {
      if (state.sprint.phase === 'sprint') {
        lsSet(sprintCountKey(), lsGet(sprintCountKey(), 0) + 1);
        renderSprintCount();
        startBreak();
      } else {
        state.sprint.phase = 'idle';
        state.sprint.endAt = null;
        persistMain();
        renderSprint();
      }
      return;
    }

    $id('timer-time').textContent = formatClock(remain);
    updateTimerRing(remain, total, state.sprint.phase);
    persistMain();
  }

  function startSprint() {
    state.sprint.phase = 'sprint';
    state.sprint.endAt = Date.now() + state.sprint.sprintMinutes * 60000;
    state.sprint.pausedRemainingMs = null;
    persistMain();
    renderSprint();
  }

  function startBreak() {
    state.sprint.phase = 'break';
    state.sprint.endAt = Date.now() + state.sprint.breakMinutes * 60000;
    state.sprint.pausedRemainingMs = null;
    persistMain();
    renderSprint();
  }

  function pauseSprint() {
    if (state.sprint.phase === 'idle') return;
    if (state.sprint.phase === 'paused') {
      const before = lsGet(KEYS.sprint, state.sprint);
      const lastPhase = before.lastPhase || 'sprint';
      state.sprint.phase = lastPhase;
      state.sprint.endAt = Date.now() + (state.sprint.pausedRemainingMs || 0);
      state.sprint.pausedRemainingMs = null;
    } else {
      state.sprint.lastPhase = state.sprint.phase;
      state.sprint.pausedRemainingMs = Math.max(0, state.sprint.endAt - Date.now());
      state.sprint.phase = 'paused';
      state.sprint.endAt = null;
    }
    persistMain();
    renderSprint();
  }

  function endSprint() {
    state.sprint.phase = 'idle';
    state.sprint.endAt = null;
    state.sprint.pausedRemainingMs = null;
    persistMain();
    renderSprint();
  }

  function renderSprint() {
    const phaseMap = { idle: 'READY', sprint: 'SPRINTING', paused: 'PAUSED', break: 'RECHARGING' };
    $id('timer-state').textContent = phaseMap[state.sprint.phase] || 'READY';
    $id('sprint-mins-label').textContent = `${state.sprint.sprintMinutes} min`;
    $id('break-mins-label').textContent = `${state.sprint.breakMinutes} min`;

    if (state.sprint.phase === 'idle') {
      const total = state.sprint.sprintMinutes * 60000;
      $id('timer-time').textContent = formatClock(total);
      updateTimerRing(total, total, 'sprint');
    } else if (state.sprint.phase === 'paused') {
      const total = (state.sprint.lastPhase === 'break' ? state.sprint.breakMinutes : state.sprint.sprintMinutes) * 60000;
      const remain = state.sprint.pausedRemainingMs || total;
      $id('timer-time').textContent = formatClock(remain);
      updateTimerRing(remain, total, state.sprint.lastPhase || 'sprint');
    } else {
      sprintTick();
    }
  }

  function startBreathMode(mode) {
    stopBreathing();
    const patterns = {
      '478': [['Inhale', 4, 1.16], ['Hold', 7, 1.16], ['Exhale', 8, 0.86]],
      box: [['Inhale', 4, 1.16], ['Hold', 4, 1.16], ['Exhale', 4, 0.86], ['Hold', 4, 0.86]],
      '44': [['Inhale', 4, 1.16], ['Exhale', 4, 0.86]]
    };
    const seq = patterns[mode] || patterns['44'];
    state.breath.currentPattern = seq;

    let i = 0;
    let left = seq[0][1];
    const circle = $id('breath-circle');
    const phaseEl = $id('breath-phase');
    const countEl = $id('breath-count');

    const tick = () => {
      const [name, dur, scale] = seq[i];
      phaseEl.textContent = name;
      countEl.textContent = String(left);
      circle.style.transform = `scale(${scale})`;
      left -= 1;
      if (left < 0) {
        i = (i + 1) % seq.length;
        left = seq[i][1];
      }
    };

    tick();
    state.breath.timerId = setInterval(tick, 1000);
  }

  function stopBreathing() {
    if (state.breath.timerId) {
      clearInterval(state.breath.timerId);
      state.breath.timerId = null;
    }
    $id('breath-phase').textContent = 'Ready';
    $id('breath-count').textContent = 'Tap a mode';
    $id('breath-circle').style.transform = 'scale(1)';
  }

  async function fearCheck(kind) {
    const map = {
      'self-sabotage': 'self-sabotage',
      avoidance: 'avoidance',
      overwhelm: 'overwhelm'
    };
    const k = map[kind] || 'overwhelm';
    const prompt = `Jason has ADHD and is struggling with ${k}. Give one direct grounding 2-3 sentence interrupt, practical and real.`;
    const fallback = 'Pick one visible action that takes under 5 minutes and start it now. Momentum lowers threat faster than thinking about momentum.';
    $id('fear-result').textContent = 'Thinking...';
    $id('fear-result').textContent = await aiChat(prompt, fallback);
  }

  function exportData() {
    const payload = {
      schema: lsGet(KEYS.schema, 1),
      tasks: state.tasks,
      focusId: state.focusId,
      wins: state.wins,
      dumps: state.dumps,
      reminders: state.reminders,
      aiProvider: state.aiProvider,
      aiConfig: state.aiConfig,
      sprint: state.sprint,
      sprintToday: lsGet(sprintCountKey(), 0),
      exportedAt: new Date().toISOString(),
      appVersion: APP_VERSION
    };
    $id('data-io').value = JSON.stringify(payload, null, 2);
  }

  function importData() {
    const raw = $id('data-io').value;
    if (!raw.trim()) return;
    try {
      const obj = JSON.parse(raw);
      if (obj.tasks) lsSet(KEYS.tasks, obj.tasks);
      if (obj.focusId !== undefined) lsSet(KEYS.focusId, obj.focusId);
      if (obj.wins) lsSet(KEYS.wins, obj.wins);
      if (obj.dumps) lsSet(KEYS.dumps, obj.dumps);
      if (obj.reminders) lsSet(KEYS.reminders, obj.reminders);
      if (obj.aiProvider) lsSet(KEYS.aiProvider, obj.aiProvider);
      if (obj.aiConfig) lsSet(KEYS.aiConfig, obj.aiConfig);
      if (obj.sprint) lsSet(KEYS.sprint, obj.sprint);
      loadState();
      renderAll();
      $id('data-io').value = 'Import successful.';
    } catch (_e) {
      $id('data-io').value = 'Import failed. Invalid JSON.';
    }
  }

  function clearAllData() {
    const yes = window.confirm('This clears all app data. Continue?');
    if (!yes) return;
    const yes2 = window.confirm('Final confirmation: clear everything?');
    if (!yes2) return;
    [
      KEYS.schema,
      KEYS.tasks,
      KEYS.focusId,
      KEYS.wins,
      KEYS.dumps,
      KEYS.reminders,
      KEYS.aiProvider,
      KEYS.aiConfig,
      KEYS.sprint,
      KEYS.installedVersion,
      sprintCountKey()
    ].forEach((k) => localStorage.removeItem(k));
    location.reload();
  }

  function downloadAsHtml() {
    const blob = new Blob([document.documentElement.outerHTML], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'adhd-command-center-zentinel.html';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function checkVersion(showUpToDate = false) {
    const status = $id('version-status');
    try {
      status.textContent = 'Checking remote version...';
      const res = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const meta = await res.json();
      state.updateMeta = meta;

      const local = lsGet(KEYS.installedVersion, APP_VERSION);
      const remote = meta.version || APP_VERSION;
      if (compareVersions(remote, local) > 0) {
        status.textContent = `Update available: ${remote} (installed ${local})`;
        showUpdateBanner(meta.updateMessage || 'A newer version is available.');
      } else {
        status.textContent = `Current version: ${local}`;
        if (showUpToDate) alert('You are on the latest version.');
      }
    } catch (_e) {
      status.textContent = 'Version check unavailable offline.';
    }
  }

  function showUpdateBanner(msg) {
    $id('update-message').textContent = msg;
    $id('update-banner').classList.add('show');
  }

  function hideUpdateBanner() {
    $id('update-banner').classList.remove('show');
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBanner('Fresh build downloaded. Tap Update to apply.');
          }
        });
      });
    }).catch(() => {
      // noop
    });

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      lsSet(KEYS.installedVersion, state.updateMeta && state.updateMeta.version ? state.updateMeta.version : APP_VERSION);
      location.reload();
    });
  }

  function applyUpdate() {
    if (!navigator.serviceWorker) {
      location.reload();
      return;
    }
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      else location.reload();
    });
  }

  function bindEvents() {
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });

    $id('add-task-btn').addEventListener('click', () => {
      const input = $id('task-input');
      const text = sanitizeText(input.value);
      if (!text) return;
      state.tasks.unshift({
        id: uid(),
        text,
        priority: 'medium',
        dueDate: null,
        dueTime: null,
        estimatedMinutes: null,
        estimatedLabel: null
      });
      input.value = '';
      persistMain();
      renderTasks();
    });

    $id('task-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $id('add-task-btn').click();
    });

    $id('sort-priority-btn').addEventListener('click', sortByPriority);
    $id('ai-priority-btn').addEventListener('click', aiPrioritize);

    $id('capture-dump-btn').addEventListener('click', () => {
      const input = $id('dump-input');
      const text = sanitizeText(input.value);
      if (!text) return;
      state.dumps.unshift({ id: uid(), text, createdAt: new Date().toISOString() });
      input.value = '';
      persistMain();
      renderDumps();
    });

    $id('ai-sort-btn').addEventListener('click', async () => {
      const box = $id('ai-sort-box');
      box.style.display = 'block';
      box.textContent = 'Sorting thoughts...';
      const prompt = `Jason has ADHD. Thoughts:\n${state.dumps.map((d) => '- ' + d.text).join('\n')}\nSort into: Urgent Actions, Worries to Release, Ideas to Park, Emotional Noise. Be brief.`;
      const fallback = 'Urgent Actions: pick one practical next step. Worries to Release: what you cannot control today. Ideas to Park: keep later. Emotional Noise: name it and move.';
      box.textContent = await aiChat(prompt, fallback);
    });

    $id('add-win-btn').addEventListener('click', () => {
      const input = $id('win-input');
      const text = sanitizeText(input.value);
      if (!text) return;
      state.wins.unshift({ id: uid(), text, createdAt: new Date().toISOString(), aiText: null });
      input.value = '';
      persistMain();
      renderWins();
    });

    $id('ai-pattern-btn').addEventListener('click', aiPatternCheck);

    document.querySelectorAll('[data-fear]').forEach((b) => {
      b.addEventListener('click', () => fearCheck(b.dataset.fear));
    });

    document.querySelectorAll('[data-breath]').forEach((b) => {
      b.addEventListener('click', () => startBreathMode(b.dataset.breath));
    });

    $id('stop-breath-btn').addEventListener('click', stopBreathing);

    $id('sprint-minus-btn').addEventListener('click', () => {
      state.sprint.sprintMinutes = Math.max(5, state.sprint.sprintMinutes - 5);
      persistMain();
      renderSprint();
    });

    $id('sprint-plus-btn').addEventListener('click', () => {
      state.sprint.sprintMinutes = Math.min(90, state.sprint.sprintMinutes + 5);
      persistMain();
      renderSprint();
    });

    $id('break-minus-btn').addEventListener('click', () => {
      state.sprint.breakMinutes = Math.max(3, state.sprint.breakMinutes - 1);
      persistMain();
      renderSprint();
    });

    $id('break-plus-btn').addEventListener('click', () => {
      state.sprint.breakMinutes = Math.min(30, state.sprint.breakMinutes + 1);
      persistMain();
      renderSprint();
    });

    $id('start-sprint-btn').addEventListener('click', startSprint);
    $id('pause-sprint-btn').addEventListener('click', pauseSprint);
    $id('end-sprint-btn').addEventListener('click', endSprint);
    $id('skip-break-btn').addEventListener('click', () => {
      if (state.sprint.phase === 'break') endSprint();
    });

    setInterval(sprintTick, 250);

    $id('open-settings-btn').addEventListener('click', () => openOverlay('settings-overlay'));
    $id('close-settings-btn').addEventListener('click', () => closeOverlay('settings-overlay'));
    $id('settings-close-backdrop').addEventListener('click', () => closeOverlay('settings-overlay'));

    $id('close-win-modal-btn').addEventListener('click', () => closeOverlay('win-modal'));
    $id('win-close-backdrop').addEventListener('click', () => closeOverlay('win-modal'));

    document.querySelectorAll('.ai-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiProvider = btn.dataset.mode;
        persistMain();
      });
    });

    $id('save-ai-btn').addEventListener('click', () => {
      state.aiConfig.ollamaUrl = sanitizeText($id('ai-ollama-url').value) || 'http://localhost:11434';
      state.aiConfig.ollamaModel = sanitizeText($id('ai-ollama-model').value) || 'llama3.1:8b';
      state.aiConfig.cloudUrl = sanitizeText($id('ai-cloud-url').value) || 'https://api.groq.com/openai/v1';
      state.aiConfig.cloudKey = String($id('ai-cloud-key').value || '').trim();
      state.aiConfig.cloudModel = sanitizeText($id('ai-cloud-model').value) || 'llama-3.3-70b-versatile';
      persistMain();
      $id('ai-test-result').textContent = 'Saved.';
    });

    $id('test-ai-btn').addEventListener('click', async () => {
      $id('ai-test-result').textContent = 'Testing...';
      const msg = await aiChat('Reply with: ZENTINEL_OK', 'AI unavailable right now.');
      $id('ai-test-result').textContent = msg;
    });

    $id('export-data-btn').addEventListener('click', exportData);
    $id('import-data-btn').addEventListener('click', importData);
    $id('clear-data-btn').addEventListener('click', clearAllData);

    $id('manual-version-check-btn').addEventListener('click', () => checkVersion(true));
    $id('download-html-btn').addEventListener('click', downloadAsHtml);

    $id('update-later-btn').addEventListener('click', hideUpdateBanner);
    $id('update-now-btn').addEventListener('click', applyUpdate);

    $id('close-reminder-btn').addEventListener('click', () => $id('reminder-banner').classList.remove('show'));
    $id('snooze-10-btn').addEventListener('click', () => {
      if (!state.activeReminderTaskId) return;
      const task = state.tasks.find((t) => t.id === state.activeReminderTaskId);
      if (!task) return;
      const at = new Date(Date.now() + 10 * 60000);
      setTaskReminderAt(task, at);
      $id('reminder-banner').classList.remove('show');
      renderTasks();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        reminderRescan();
        sprintTick();
      }
    });
  }

  function hydrateSettingsUI() {
    $id('ai-ollama-url').value = state.aiConfig.ollamaUrl;
    $id('ai-ollama-model').value = state.aiConfig.ollamaModel;
    $id('ai-cloud-url').value = state.aiConfig.cloudUrl;
    $id('ai-cloud-key').value = state.aiConfig.cloudKey;
    $id('ai-cloud-model').value = state.aiConfig.cloudModel;
    $id('version-status').textContent = `Installed: ${lsGet(KEYS.installedVersion, APP_VERSION)}`;
  }

  function renderAll() {
    renderTasks();
    renderWins();
    renderDumps();
    renderSprint();
    renderSprintCount();
    setAffirmation();
    hydrateSettingsUI();
  }

  function init() {
    loadState();
    bindEvents();
    renderAll();
    loadPendingReminders();
    reminderRescan();
    setInterval(reminderRescan, 60000);
    registerSW();
    checkVersion(false);
    if (!lsGet(KEYS.installedVersion, null)) lsSet(KEYS.installedVersion, APP_VERSION);
  }

  init();
})();
