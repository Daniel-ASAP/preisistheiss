// ---------- Constants ----------
const STORAGE_KEY = "pmt_state_v1";
const BOX_HOURS = [0.05, 4, 20, 48, 96, 168]; // index = box (0 = "new/again", learn immediately)
const MAX_BOX = BOX_HOURS.length - 1;
const NEW_CARDS_PER_SESSION = 15;
const DEFAULT_EXAM_DATE = "2026-07-21";

const LE_LABELS = {
  LE1: "LE1 · Grundlagen",
  LE2: "LE2 · Verhaltenswissenschaft",
  LE3: "LE3 · Preisanalyse & -strategie",
  LE4: "LE4 · Differenzierung & Festlegung",
  LE5: "LE5 · Durchsetzung, Controlling, Anpassung",
  LE6: "LE6 · Zusammenfassung & Klausur"
};
const LE_ORDER = ["LE1", "LE2", "LE3", "LE4", "LE5", "LE6"];

// ---------- State ----------
let QUESTIONS = [];
let STATE = null;
let currentView = "home";
let session = null; // active learn/mc/open/exam session state

// ---------- Persistence ----------
function loadState() {
  let raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  return { progress: {}, examDate: DEFAULT_EXAM_DATE };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE));
}

function getProgress(id) {
  return STATE.progress[id] || null;
}

function now() { return Date.now(); }

function examDeadline() {
  let d = new Date(STATE.examDate + "T08:00:00");
  return d.getTime();
}

// ---------- SRS logic ----------
function scheduleNext(id, rating) {
  let p = STATE.progress[id] || { box: 0, due: now(), reviews: 0 };
  let box = p.box;

  if (rating === "again") {
    box = 0;
  } else if (rating === "hard") {
    box = box; // stay
  } else if (rating === "good") {
    box = Math.min(box + 1, MAX_BOX);
  } else if (rating === "easy") {
    box = Math.min(box + 2, MAX_BOX);
  }

  let hours = BOX_HOURS[box];
  if (rating === "hard") hours = hours * 0.6;
  if (rating === "easy") hours = hours * 1.3;
  if (rating === "again") hours = 0.15; // ~9 minutes

  let due = now() + hours * 3600 * 1000;
  let cap = examDeadline() - 24 * 3600 * 1000; // don't schedule after exam-eve
  if (cap > now() && due > cap) due = cap;

  STATE.progress[id] = {
    box,
    due,
    reviews: (p.reviews || 0) + 1,
    lastRating: rating
  };
  saveState();
}

function isMastered(p) { return p && p.box >= 4; }
function isNew(id) { return !STATE.progress[id]; }
function isDue(p) { return p && p.due <= now(); }

function getDueList(leFilter) {
  return QUESTIONS.filter(q => {
    if (leFilter && q.le !== leFilter) return false;
    let p = getProgress(q.id);
    return isDue(p);
  }).sort((a, b) => getProgress(a.id).due - getProgress(b.id).due);
}

function getNewList(leFilter, limit) {
  let list = QUESTIONS.filter(q => (!leFilter || q.le === leFilter) && isNew(q.id));
  return list.slice(0, limit || NEW_CARDS_PER_SESSION);
}

function computeStats() {
  let dueNow = getDueList(null).length;
  let perLe = {};
  for (let le of LE_ORDER) {
    let qs = QUESTIONS.filter(q => q.le === le);
    let neu = 0, learning = 0, mastered = 0;
    for (let q of qs) {
      let p = getProgress(q.id);
      if (!p) neu++;
      else if (isMastered(p)) mastered++;
      else learning++;
    }
    perLe[le] = { total: qs.length, neu, learning, mastered };
  }
  let totalMastered = Object.values(perLe).reduce((s, x) => s + x.mastered, 0);
  return { dueNow, perLe, totalMastered, total: QUESTIONS.length };
}

// ---------- Utility ----------
function shuffle(arr) {
  let a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function daysUntilExam() {
  let diff = examDeadline() - now();
  return Math.ceil(diff / (24 * 3600 * 1000));
}

function el(html) {
  let div = document.createElement("div");
  div.innerHTML = html.trim();
  return div.firstElementChild;
}

// ---------- Rendering: shell ----------
function setView(view) {
  currentView = view;
  session = null;
  document.querySelectorAll(".tab-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.view === view);
  });
  render();
}

function render() {
  let app = document.getElementById("app");
  app.innerHTML = "";
  let stats = computeStats();
  document.getElementById("due-badge").textContent = stats.dueNow + " fällig";

  if (currentView === "home") app.appendChild(renderHome(stats));
  else if (currentView === "learn") app.appendChild(renderLearn(stats));
  else if (currentView === "mc") app.appendChild(renderMcPractice());
  else if (currentView === "open") app.appendChild(renderOpenPractice());
  else if (currentView === "exam") app.appendChild(renderExam());
  else if (currentView === "settings") app.appendChild(renderSettings());
}

// ---------- Home ----------
function renderHome(stats) {
  let days = daysUntilExam();
  let container = el(`<div></div>`);
  container.appendChild(el(`
    <div class="card center">
      <div class="chip">Klausur: ${STATE.examDate}</div>
      <h1>${days >= 0 ? days + " Tage bis zur Klausur" : "Klausur war bereits"}</h1>
      <div class="muted">${stats.dueNow} Karte(n) jetzt fällig · ${stats.totalMastered}/${stats.total} gemeistert</div>
      <button class="btn" id="start-learn-btn">Jetzt lernen</button>
    </div>
  `));

  let leCard = el(`<div class="card"><h2>Fortschritt je Lerneinheit</h2></div>`);
  for (let le of LE_ORDER) {
    let s = stats.perLe[le];
    let pct = s.total ? Math.round((s.mastered / s.total) * 100) : 0;
    leCard.appendChild(el(`
      <div class="le-row">
        <div style="flex:1">
          <div>${LE_LABELS[le]}</div>
          <div class="progress-bar"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
        </div>
        <div class="muted" style="margin-left:10px; white-space:nowrap;">${s.mastered}/${s.total}</div>
      </div>
    `));
  }
  container.appendChild(leCard);

  container.appendChild(el(`
    <div class="stat-grid">
      <div class="stat-tile"><div class="num">${stats.total}</div><div class="label">Fragen gesamt</div></div>
      <div class="stat-tile"><div class="num">${stats.dueNow}</div><div class="label">jetzt fällig</div></div>
      <div class="stat-tile"><div class="num">${stats.totalMastered}</div><div class="label">gemeistert</div></div>
    </div>
  `));

  container.querySelector("#start-learn-btn").addEventListener("click", () => setView("learn"));
  return container;
}

// ---------- Learn (adaptive SRS queue) ----------
function buildLearnQueue(leFilter) {
  let due = getDueList(leFilter);
  let neu = getNewList(leFilter, NEW_CARDS_PER_SESSION);
  return shuffle(due.concat(neu));
}

function renderLearn(stats) {
  if (!session || session.mode !== "learn") {
    let queue = buildLearnQueue(null);
    session = { mode: "learn", queue, index: 0, revealed: false, selected: {} };
  }
  return renderSessionCard();
}

function renderSessionCard() {
  let container = el(`<div></div>`);
  if (!session.queue.length) {
    container.appendChild(el(`
      <div class="card center">
        <h2>Nichts zu tun!</h2>
        <div class="muted">Aktuell sind keine Karten fällig und keine neuen verfügbar. Schau später wieder vorbei.</div>
        <button class="btn secondary" id="back-home">Zur Übersicht</button>
      </div>
    `));
    container.querySelector("#back-home").addEventListener("click", () => setView("home"));
    return container;
  }
  if (session.index >= session.queue.length) {
    container.appendChild(el(`
      <div class="card center">
        <h2>Session abgeschlossen 🎉</h2>
        <div class="muted">${session.queue.length} Karte(n) wiederholt.</div>
        <button class="btn" id="again-btn">Weitere Karten laden</button>
        <button class="btn secondary" id="back-home">Zur Übersicht</button>
      </div>
    `));
    container.querySelector("#back-home").addEventListener("click", () => setView("home"));
    container.querySelector("#again-btn").addEventListener("click", () => {
      session = null;
      render();
    });
    return container;
  }

  let q = session.queue[session.index];
  container.appendChild(renderProgressLine(session.index, session.queue.length));
  container.appendChild(renderQuestionCard(q, {
    onRated: () => {
      session.index++;
      render();
    }
  }));
  return container;
}

function renderProgressLine(i, total) {
  return el(`<div class="muted" style="margin-bottom:8px;">Karte ${i + 1} / ${total}</div>`);
}

// Renders a full question card with answer + reveal + SRS rating buttons.
// options.onRated(rating) called after user rates the card (learn mode only, optional).
// options.gradeOnly (bool) -> for MC/exam practice: no SRS rating, just show correct/incorrect + "Weiter" button; caller supplies onNext(wasCorrect).
function renderQuestionCard(q, options) {
  options = options || {};
  let card = el(`<div class="card"></div>`);
  card.appendChild(el(`<div class="chip">${LE_LABELS[q.le]} · ${q.topic}</div>`));
  card.appendChild(el(`<h2>${escapeHtml(q.question)}</h2>`));

  if (q.type === "mc") {
    renderMcBody(card, q, options);
  } else {
    renderOpenBody(card, q, options);
  }
  return card;
}

function escapeHtml(s) {
  let d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

function renderMcBody(card, q, options) {
  let selected = new Set();
  let answered = false;
  let optionsWrap = el(`<div></div>`);
  q.options.forEach((opt, i) => {
    let row = el(`
      <label class="option">
        <input type="checkbox" data-i="${i}">
        <span>${escapeHtml(opt.text)}</span>
      </label>
    `);
    row.querySelector("input").addEventListener("change", (e) => {
      if (e.target.checked) selected.add(i); else selected.delete(i);
    });
    optionsWrap.appendChild(row);
  });
  card.appendChild(optionsWrap);

  let checkBtn = el(`<button class="btn">Prüfen</button>`);
  card.appendChild(checkBtn);
  let resultArea = el(`<div></div>`);
  card.appendChild(resultArea);

  checkBtn.addEventListener("click", () => {
    if (answered) return;
    answered = true;
    let correctSet = new Set(q.options.map((o, i) => o.correct ? i : null).filter(i => i !== null));
    let isCorrect = correctSet.size === selected.size && [...correctSet].every(i => selected.has(i));

    optionsWrap.querySelectorAll(".option").forEach((row, i) => {
      row.querySelector("input").disabled = true;
      if (correctSet.has(i)) row.classList.add("correct");
      else if (selected.has(i)) row.classList.add("incorrect");
    });

    resultArea.appendChild(el(`
      <div class="result-banner ${isCorrect ? "correct" : "incorrect"}">
        ${isCorrect ? "Richtig! ✓" : "Nicht ganz richtig ✗"}
      </div>
    `));
    if (q.explanation) {
      resultArea.appendChild(el(`<div class="muted">${escapeHtml(q.explanation)}</div>`));
    }
    checkBtn.remove();

    if (options.gradeOnly) {
      let nextBtn = el(`<button class="btn">Weiter</button>`);
      nextBtn.addEventListener("click", () => options.onNext(isCorrect));
      resultArea.appendChild(nextBtn);
    } else {
      resultArea.appendChild(renderRatingRow(q.id, options));
    }
  });
}

function renderOpenBody(card, q, options) {
  card.appendChild(el(`<div class="muted">${q.points ? q.points + " Punkte" : ""}</div>`));
  let revealBtn = el(`<button class="btn secondary">Antwort anzeigen</button>`);
  card.appendChild(revealBtn);
  let answerArea = el(`<div></div>`);
  card.appendChild(answerArea);

  revealBtn.addEventListener("click", () => {
    revealBtn.remove();
    let kp = "";
    if (q.keyPoints && q.keyPoints.length) {
      kp = `<ul class="keypoints">${q.keyPoints.map(k => `<li>${escapeHtml(k)}</li>`).join("")}</ul>`;
    }
    answerArea.appendChild(el(`
      <div>
        <div class="chip">Musterantwort</div>
        <div>${escapeHtml(q.modelAnswer || "")}</div>
        ${kp}
      </div>
    `));

    if (options.gradeOnly) {
      let nextBtn = el(`<button class="btn" style="margin-top:12px;">Weiter</button>`);
      nextBtn.addEventListener("click", () => options.onNext(null));
      answerArea.appendChild(nextBtn);
    } else {
      answerArea.appendChild(renderRatingRow(q.id, options));
    }
  });
}

function renderRatingRow(id, options) {
  let wrap = el(`
    <div>
      <div class="muted" style="margin-top:10px;">Wie gut wusstest du es?</div>
      <div class="btn-row">
        <button class="btn rate-again" data-r="again">Nochmal</button>
        <button class="btn rate-hard" data-r="hard">Schwer</button>
        <button class="btn rate-good" data-r="good">Gut</button>
        <button class="btn rate-easy" data-r="easy">Easy</button>
      </div>
    </div>
  `);
  wrap.querySelectorAll("[data-r]").forEach(btn => {
    btn.addEventListener("click", () => {
      scheduleNext(id, btn.dataset.r);
      if (options.onRated) options.onRated(btn.dataset.r);
    });
  });
  return wrap;
}

// ---------- MC Practice (no SRS effect, just drilling) ----------
function renderMcPractice() {
  if (!session || session.mode !== "mc") {
    return renderPracticeSetup("mc");
  }
  return renderPracticeSession();
}

function renderOpenPractice() {
  if (!session || session.mode !== "open") {
    return renderPracticeSetup("open");
  }
  return renderPracticeSession();
}

function renderPracticeSetup(mode) {
  let container = el(`<div></div>`);
  let title = mode === "mc" ? "Multiple-Choice-Übung" : "Offene Fragen üben";
  container.appendChild(el(`<div class="card"><h2>${title}</h2><div class="muted">Wähle eine Lerneinheit oder übe alle zusammen.</div></div>`));

  let filterCard = el(`<div class="card"></div>`);
  let chips = el(`<div class="filter-row"></div>`);
  let allChip = el(`<div class="filter-chip active" data-le="">Alle</div>`);
  chips.appendChild(allChip);
  LE_ORDER.forEach(le => chips.appendChild(el(`<div class="filter-chip" data-le="${le}">${le}</div>`)));
  filterCard.appendChild(chips);
  let selectedLe = "";
  chips.querySelectorAll(".filter-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      chips.querySelectorAll(".filter-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      selectedLe = chip.dataset.le;
    });
  });
  let startBtn = el(`<button class="btn">Starten</button>`);
  filterCard.appendChild(startBtn);
  container.appendChild(filterCard);

  startBtn.addEventListener("click", () => {
    let pool = QUESTIONS.filter(q => q.type === mode && (!selectedLe || q.le === selectedLe));
    let queue = shuffle(pool).slice(0, mode === "mc" ? 15 : 8);
    session = { mode, queue, index: 0, correctCount: 0 };
    render();
  });

  return container;
}

function renderPracticeSession() {
  let container = el(`<div></div>`);
  if (!session.queue.length) {
    container.appendChild(el(`<div class="card center"><div class="muted">Keine Fragen für diese Auswahl.</div><button class="btn secondary" id="back">Zurück</button></div>`));
    container.querySelector("#back").addEventListener("click", () => { session = null; render(); });
    return container;
  }
  if (session.index >= session.queue.length) {
    let pct = session.mode === "mc" ? Math.round((session.correctCount / session.queue.length) * 100) : null;
    container.appendChild(el(`
      <div class="card center">
        <h2>Fertig!</h2>
        ${pct !== null ? `<div class="muted">${session.correctCount}/${session.queue.length} richtig (${pct}%)</div>` : `<div class="muted">${session.queue.length} Frage(n) geübt.</div>`}
        <button class="btn" id="again">Neue Runde</button>
        <button class="btn secondary" id="back">Zur Übersicht</button>
      </div>
    `));
    container.querySelector("#back").addEventListener("click", () => { session = null; setView("home"); });
    container.querySelector("#again").addEventListener("click", () => { session = null; render(); });
    return container;
  }

  let q = session.queue[session.index];
  container.appendChild(renderProgressLine(session.index, session.queue.length));
  container.appendChild(renderQuestionCard(q, {
    gradeOnly: true,
    onNext: (wasCorrect) => {
      if (wasCorrect) session.correctCount++;
      session.index++;
      render();
    }
  }));
  return container;
}

// ---------- Mock Exam ----------
function buildExamSet() {
  let mcPool = shuffle(QUESTIONS.filter(q => q.type === "mc")).slice(0, 15);
  let openPool = shuffle(QUESTIONS.filter(q => q.type === "open"));
  let openSet = [];
  let pts = 0;
  for (let q of openPool) {
    if (pts >= 28) break;
    openSet.push(q);
    pts += (q.points || 3);
  }
  return { mc: mcPool, open: openSet };
}

function renderExam() {
  if (!session || session.mode !== "exam") {
    let container = el(`<div></div>`);
    container.appendChild(el(`
      <div class="card">
        <h2>Mock-Klausur</h2>
        <div class="muted">Simuliert die echte Klausur: 15 MC-Fragen (30 Punkte) + offene Fragen (ca. 30 Punkte), 60 Minuten Zeit. MC wird automatisch bewertet, offene Fragen bewertest du selbst anhand der Musterantwort.</div>
        <button class="btn" id="start-exam">Klausur starten (60 Min.)</button>
      </div>
    `));
    container.querySelector("#start-exam").addEventListener("click", () => {
      let set = buildExamSet();
      session = {
        mode: "exam",
        queue: set.mc.concat(set.open),
        mcCount: set.mc.length,
        index: 0,
        mcCorrect: 0,
        openScores: [],
        endTime: now() + 60 * 60 * 1000
      };
      render();
    });
    return container;
  }

  if (session.index >= session.queue.length) {
    return renderExamResult();
  }

  let container = el(`<div></div>`);
  let remaining = Math.max(0, session.endTime - now());
  let mins = Math.floor(remaining / 60000);
  let secs = Math.floor((remaining % 60000) / 1000);
  container.appendChild(el(`
    <div class="muted" style="display:flex; justify-content:space-between;">
      <span>Frage ${session.index + 1} / ${session.queue.length}</span>
      <span class="timer">${mins}:${secs.toString().padStart(2, "0")}</span>
    </div>
  `));

  if (remaining <= 0) {
    session.index = session.queue.length;
    return renderExamResult();
  }

  if (!session._timerStarted) {
    session._timerStarted = true;
    session._interval = setInterval(() => {
      if (currentView !== "exam" || !session || session.mode !== "exam") {
        clearInterval(session && session._interval);
        return;
      }
      if (now() >= session.endTime) {
        clearInterval(session._interval);
        session.index = session.queue.length;
        render();
      } else {
        render();
      }
    }, 1000);
  }

  let q = session.queue[session.index];
  if (q.type === "mc") {
    container.appendChild(renderQuestionCard(q, {
      gradeOnly: true,
      onNext: (wasCorrect) => {
        if (wasCorrect) session.mcCorrect++;
        session.index++;
        render();
      }
    }));
  } else {
    container.appendChild(renderExamOpenCard(q));
  }
  return container;
}

function renderExamOpenCard(q) {
  let card = el(`<div class="card"></div>`);
  card.appendChild(el(`<div class="chip">${LE_LABELS[q.le]} · ${q.points || 3} Punkte</div>`));
  card.appendChild(el(`<h2>${escapeHtml(q.question)}</h2>`));
  card.appendChild(el(`<div class="muted">Überlege deine Antwort, dann Musterantwort anzeigen und selbst bewerten.</div>`));
  let revealBtn = el(`<button class="btn secondary">Musterantwort anzeigen</button>`);
  card.appendChild(revealBtn);
  let answerArea = el(`<div></div>`);
  card.appendChild(answerArea);

  revealBtn.addEventListener("click", () => {
    revealBtn.remove();
    let kp = q.keyPoints && q.keyPoints.length ? `<ul class="keypoints">${q.keyPoints.map(k => `<li>${escapeHtml(k)}</li>`).join("")}</ul>` : "";
    answerArea.appendChild(el(`<div><div class="chip">Musterantwort</div><div>${escapeHtml(q.modelAnswer || "")}</div>${kp}</div>`));
    let maxPts = q.points || 3;
    answerArea.appendChild(el(`<div class="muted" style="margin-top:10px;">Wie viele Punkte (von ${maxPts}) hättest du dir selbst gegeben?</div>`));
    let row = el(`<div class="btn-row"></div>`);
    for (let p = 0; p <= maxPts; p++) {
      let b = el(`<button class="btn secondary" style="flex:1;">${p}</button>`);
      b.addEventListener("click", () => {
        session.openScores.push({ id: q.id, points: p, max: maxPts });
        session.index++;
        render();
      });
      row.appendChild(b);
    }
    answerArea.appendChild(row);
  });
  return card;
}

function renderExamResult() {
  if (session._interval) clearInterval(session._interval);
  let mcTotal = session.mcCount * 2;
  let mcScore = session.mcCorrect * 2;
  let openTotal = session.openScores.reduce((s, o) => s + o.max, 0);
  let openScore = session.openScores.reduce((s, o) => s + o.points, 0);
  let total = mcTotal + openTotal;
  let score = mcScore + openScore;
  let pct = total ? Math.round((score / total) * 100) : 0;

  let container = el(`<div></div>`);
  container.appendChild(el(`
    <div class="card center">
      <h2>Klausur-Ergebnis</h2>
      <div style="font-size:2rem; font-weight:800;">${score} / ${total}</div>
      <div class="muted">${pct}%</div>
    </div>
    <div class="card">
      <div class="le-row"><div>MC-Teil</div><div>${mcScore} / ${mcTotal}</div></div>
      <div class="le-row"><div>Offene Fragen (Selbsteinschätzung)</div><div>${openScore} / ${openTotal}</div></div>
    </div>
  `));
  let backBtn = el(`<button class="btn secondary">Zur Übersicht</button>`);
  backBtn.addEventListener("click", () => { session = null; setView("home"); });
  container.appendChild(backBtn);
  return container;
}

// ---------- Settings ----------
function renderSettings() {
  let container = el(`<div></div>`);
  container.appendChild(el(`
    <div class="card">
      <h2>Klausurtermin</h2>
      <input type="date" id="exam-date" value="${STATE.examDate}">
      <div class="muted">Die Wiederholungsplanung berücksichtigt dieses Datum, damit alle Karten rechtzeitig vorher wiederholt wurden.</div>
    </div>
  `));
  container.querySelector("#exam-date").addEventListener("change", (e) => {
    STATE.examDate = e.target.value;
    saveState();
    render();
  });

  container.appendChild(el(`
    <div class="card">
      <h2>Daten</h2>
      <div class="muted">${QUESTIONS.length} Fragen insgesamt geladen.</div>
      <button class="btn secondary" id="reset-btn">Lernfortschritt zurücksetzen</button>
    </div>
  `));
  container.querySelector("#reset-btn").addEventListener("click", () => {
    if (confirm("Wirklich den gesamten Lernfortschritt zurücksetzen?")) {
      STATE.progress = {};
      saveState();
      setView("home");
    }
  });

  container.appendChild(el(`
    <div class="card">
      <div class="muted">Preismanagement Trainer · funktioniert komplett offline · Fortschritt wird nur lokal auf diesem Gerät gespeichert.</div>
    </div>
  `));

  return container;
}

// ---------- Init ----------
async function init() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  STATE = loadState();

  let res = await fetch("questions.json");
  QUESTIONS = await res.json();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  }

  setView("home");
  setInterval(() => {
    let badge = document.getElementById("due-badge");
    if (badge) badge.textContent = computeStats().dueNow + " fällig";
  }, 30000);
}

init();
