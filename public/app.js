'use strict';

(() => {
  const STORAGE_KEY = 'breathewise.profile.v1';
  const POLLUTANTS = [
    ['pm25', 'PM2.5', 'µg/m³'],
    ['pm10', 'PM10', 'µg/m³'],
    ['no2', 'NO₂', 'µg/m³'],
    ['o3', 'O₃', 'µg/m³'],
    ['so2', 'SO₂', 'µg/m³'],
    ['co', 'CO', 'µg/m³'],
  ];

  const $ = (id) => document.getElementById(id);
  const form = $('plan-form');
  const cityInput = $('city');
  const submitBtn = $('submit-btn');
  const locateBtn = $('locate-btn');
  const statusEl = $('status');
  const errorEl = $('error');
  const resultsEl = $('results');
  const notesEl = $('notes');
  const chatForm = $('chat-form');
  const chatLog = $('chat-log');
  const questionInput = $('question');
  const chatBtn = $('chat-btn');

  let coords = null;
  let chatContext = null;

  /** Safe DOM builder: all text goes through text nodes, never innerHTML. */
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'className') node.className = value;
      else node.setAttribute(key, value);
    }
    node.append(...children.filter((child) => child !== null && child !== undefined));
    return node;
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function showError(message) {
    errorEl.textContent = message;
    errorEl.hidden = !message;
  }

  function setBusy(button, busy) {
    button.disabled = busy;
    button.setAttribute('aria-busy', String(busy));
  }

  async function postJson(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}). Please try again.`);
    return data;
  }

  function readProfile() {
    const data = new FormData(form);
    return {
      ageGroup: data.get('ageGroup'),
      conditions: data.getAll('conditions'),
      commuteMode: data.get('commuteMode'),
      commuteKm: data.get('commuteKm'),
      exercise: data.get('exercise'),
      cookingFuel: data.get('cookingFuel'),
      heating: data.get('heating'),
      hasPurifier: $('hasPurifier').checked,
      notes: data.get('notes'),
    };
  }

  function saveProfile(city, profile) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ city, ...profile }));
    } catch {
      // Storage can be unavailable (private mode); the app works without it.
    }
  }

  function restoreProfile() {
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    } catch {
      return;
    }
    if (!saved || typeof saved !== 'object') return;

    for (const name of ['city', 'ageGroup', 'commuteMode', 'commuteKm', 'exercise', 'cookingFuel', 'heating', 'notes']) {
      const field = form.elements.namedItem(name);
      if (field && typeof saved[name] === 'string') field.value = saved[name];
    }
    const conditions = Array.isArray(saved.conditions) ? saved.conditions : [];
    for (const box of form.querySelectorAll('input[name="conditions"]')) box.checked = conditions.includes(box.value);
    $('hasPurifier').checked = saved.hasPurifier === true;
    updateNotesCount();
  }

  function updateNotesCount() {
    $('notes-count').textContent = `${notesEl.value.length} / 300 characters`;
  }

  function renderTips(listEl, items) {
    listEl.replaceChildren(
      ...items.map((item) =>
        el(
          'li',
          {},
          el('span', { className: 'tip-title' }, item.title),
          el('span', { className: 'tip-detail' }, item.detail),
          el('span', { className: 'tip-impact' }, `Impact: ${item.impact}`),
        ),
      ),
    );
  }

  function renderAir(air, risk) {
    $('aqi-number').textContent = String(air.aqi);
    const badge = $('aqi-category');
    badge.textContent = risk.aqiCategory;
    badge.dataset.level = risk.aqiCategoryKey;
    $('risk-label').textContent = risk.sensitive ? `${risk.label} (sensitive group)` : risk.label;
    $('updated-at').textContent = `Updated ${air.time.replace('T', ' ')} local time (${air.timezone}).`;

    $('pollutants').replaceChildren(
      ...POLLUTANTS.filter(([key]) => air.pollutants[key] !== null && air.pollutants[key] !== undefined).map(
        ([key, label, unit]) => el('div', {}, el('dt', {}, label), el('dd', {}, `${air.pollutants[key]} ${unit}`)),
      ),
    );

    $('forecast-body').replaceChildren(
      ...air.forecast.map((hour) =>
        el(
          'tr',
          {},
          el('td', {}, hour.time.replace('T', ' ')),
          el('td', {}, String(hour.aqi)),
          el('td', {}, hour.pm25 === null ? '—' : String(hour.pm25)),
          el('td', {}, hour.category),
        ),
      ),
    );
  }

  function renderNarrative(narrative) {
    $('summary').textContent = narrative.summary;
    $('priorities').replaceChildren(
      ...narrative.priorities.map((item) => el('li', {}, el('strong', {}, item.action), ` — ${item.why}`)),
    );
    $('encouragement').textContent = narrative.encouragement || '';
    $('ai-source').textContent =
      narrative.source === 'gemini'
        ? 'Brief written by Google Gemini from live data and our recommendation rules.'
        : 'Brief generated by BreatheWise rules (AI explanation unavailable right now).';
  }

  function renderPlan(plan) {
    const windows = plan.cleanWindows;
    $('windows').replaceChildren(
      ...(windows.length
        ? windows.map((w) => el('li', {}, el('strong', {}, w.label), `: AQI about ${w.avgAqi} (${w.category})`))
        : [el('li', {}, 'No clearly cleaner daytime window in the next 24 hours — keep outdoor time short.')]),
    );

    renderTips($('routine'), plan.routine);
    renderTips($('indoor'), plan.indoor);
    renderTips($('alternatives'), plan.alternatives);

    const { weeklyCo2SavedKg, yearlyCo2SavedKg, treesEquivalent } = plan.impact;
    const trees = treesEquivalent >= 1 ? `, about what ${treesEquivalent} trees absorb in a year` : '';
    $('impact-summary').textContent =
      weeklyCo2SavedKg > 0
        ? `Your best commute swap could save about ${weeklyCo2SavedKg} kg CO₂ a week — roughly ${yearlyCo2SavedKg} kg a year${trees}.`
        : 'Your commute is already low-emission. Here is how you can cut smog further:';
  }

  function render(data) {
    $('place-name').textContent = data.place.name;
    renderAir(data.air, data.plan.risk);
    renderNarrative(data.narrative);
    renderPlan(data.plan);
    chatContext = { place: data.place.name, aqi: data.air.aqi, riskLabel: data.plan.risk.label };
    resultsEl.hidden = false;
    $('results-heading').focus();
  }

  function appendChat(role, text) {
    chatLog.append(el('p', { className: `chat-msg ${role}` }, el('span', { className: 'visually-hidden' }, role === 'user' ? 'You: ' : 'BreatheWise: '), text));
  }

  locateBtn.addEventListener('click', () => {
    showError('');
    if (!('geolocation' in navigator)) {
      showError('Location is not supported by this browser. Please type your city.');
      return;
    }
    setStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        coords = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        cityInput.value = '';
        cityInput.placeholder = 'Using your current location';
        setStatus('Location found. Press "Get my clean-air plan".');
      },
      () => {
        setStatus('');
        showError('We could not access your location. Please type your city instead.');
        cityInput.focus();
      },
      { timeout: 10000, maximumAge: 600000 },
    );
  });

  cityInput.addEventListener('input', () => {
    coords = null;
    cityInput.removeAttribute('aria-invalid');
  });

  notesEl.addEventListener('input', updateNotesCount);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');
    const city = cityInput.value.trim();
    if (!coords && city.length < 2) {
      cityInput.setAttribute('aria-invalid', 'true');
      showError('Please enter your city or use your location.');
      cityInput.focus();
      return;
    }

    const profile = readProfile();
    saveProfile(city, profile);
    setBusy(submitBtn, true);
    setStatus('Checking live air quality and building your plan…');
    try {
      render(await postJson('/api/plan', { location: coords ?? { city }, profile }));
      setStatus('Your plan is ready.');
    } catch (error) {
      setStatus('');
      showError(error.message);
    } finally {
      setBusy(submitBtn, false);
    }
  });

  chatForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const question = questionInput.value.trim();
    if (question.length < 3) {
      questionInput.focus();
      return;
    }
    appendChat('user', question);
    questionInput.value = '';
    setBusy(chatBtn, true);
    try {
      const data = await postJson('/api/chat', { question, context: chatContext ?? {} });
      appendChat('bot', data.answer);
    } catch (error) {
      appendChat('bot', error.message);
    } finally {
      setBusy(chatBtn, false);
      questionInput.focus();
    }
  });

  restoreProfile();
})();
