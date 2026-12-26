// ============================================================
// DS部運動会 ロゲイニングクイズ
// ・マップ縮尺は minZoom/maxZoom で適度に固定（初心者にも見やすく）
// ・現在地の青い丸は非表示
// ・裏側GPSで半径内に入ったらクイズを自動表示
// ・クイズは「問題 → 答える → ポイント表示＋一言解説」
// ============================================================

const STORAGE_KEY = "ds_undokai_rogaining_v1";
const CONFIG_OVERRIDE_KEY = "ds_undokai_config_override_v5";

let activeConfig = { ...APP_CONFIG };
let activeTeams = TEAMS;
let activeSpots = SPOTS;
let activeQuizzes = QUIZZES;

(function applyAdminOverrides() {
  try {
    const raw = localStorage.getItem(CONFIG_OVERRIDE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed.config) {
      const merged = { ...activeConfig, ...parsed.config };
      if (!merged.sheetWebhookUrl && APP_CONFIG.sheetWebhookUrl) {
        merged.sheetWebhookUrl = APP_CONFIG.sheetWebhookUrl;
      }
      if (!merged.ntfyTopic && APP_CONFIG.ntfyTopic) {
        merged.ntfyTopic = APP_CONFIG.ntfyTopic;
      }
      const hasNewAssign = parsed.config.teamAssignments && Object.keys(parsed.config.teamAssignments).length > 0;
      const hasBaseAssign = APP_CONFIG.teamAssignments && Object.keys(APP_CONFIG.teamAssignments).length > 0;
      if (!hasNewAssign && hasBaseAssign) {
        merged.teamAssignments = APP_CONFIG.teamAssignments;
      }
      activeConfig = merged;
    }
    if (Array.isArray(parsed.teams) && parsed.teams.length > 0) activeTeams = parsed.teams;
    if (Array.isArray(parsed.spots)) activeSpots = parsed.spots;
    if (parsed.quizzes) activeQuizzes = parsed.quizzes;
  } catch (e) {
    console.warn(e);
  }
})();

let state = {
  teamId: null,
  score: 0,
  answered: {}, // { spotId: { earned, comment } }
  remainingSec: activeConfig.durationMinutes * 60,
  timerRunning: false,
  arrivedSpotIds: [],
};

let map = null;
let markerLayer = null;
let meetingLayer = null;
let timerInterval = null;
let gpsWatchId = null;
let lastCoords = null;
let autoOpenedSpotIds = new Set();
let currentOpenSpotId = null;
let fiveMinAlerted = false;
let controlPollTimer = null;
let eventControl = {
  status: "idle", // "idle" | "waiting" | "running" | "ended"
  startedAt: null,
  endsAt: null,
  showRanking: false,
};
let rankingOverlayDismissed = false;

async function openPublicRankingBoard() {
  const url = (activeConfig.sheetWebhookUrl || "").trim();
  const ov = document.getElementById("result-overlay");
  const board = document.getElementById("public-ranking-board");
  if (!ov || !board || !url) return;
  ov.classList.remove("hidden");
  board.innerHTML = `<div style="font-size:13px;font-weight:700;text-align:center;color:#666;">集計中…</div>`;
  try {
    const res = await fetch(url);
    const json = await res.json();
    const rows = Array.isArray(json.rows) ? json.rows : [];
    const totals = {};
    activeTeams.forEach((t) => (totals[t.id] = { id: t.id, name: t.name, score: 0 }));
    rows.forEach((r) => {
      const team = activeTeams.find((t) => t.id === r.teamId || t.name === r.teamName);
      if (team) totals[team.id].score += Number(r.earned) || 0;
    });
    const list = Object.values(totals).sort((a, b) => b.score - a.score);
    let rank = 1;
    const ranked = list.map((item, idx) => {
      if (idx > 0 && item.score < list[idx - 1].score) rank = idx + 1;
      return { ...item, rank };
    });

    // 3 → 2 → 1 カウントダウン演出（紙吹雪なし・シャープ）
    for (const num of ["3", "2", "1"]) {
      board.innerHTML = `<div class="pub-countdown">${num}</div>`;
      if (navigator.vibrate) navigator.vibrate(40);
      await new Promise((r) => setTimeout(r, 620));
    }
    if (navigator.vibrate) navigator.vibrate([120, 60, 180]);

    const myEntry = ranked.find((x) => x.id === state.teamId);
    const heroHtml = myEntry
      ? `
        <div class="my-rank-hero">
          <div class="my-rank-hero-label">${myEntry.rank === 1 ? "WINNER / YOUR TEAM" : "YOUR TEAM"}</div>
          <div class="my-rank-hero-val">第${myEntry.rank}位<span>${myEntry.score} PT</span></div>
        </div>`
      : "";

    const rowsHtml = ranked
      .map((item, idx) => {
        const delay = (ranked.length - 1 - idx) * 140;
        const isMe = item.id === state.teamId;
        return `
          <div class="pub-rank-row animated ${item.rank === 1 ? "first" : ""} ${isMe ? "is-me" : ""}" style="animation-delay:${delay}ms;">
            <div class="pub-rank-num">${item.rank}</div>
            <div class="pub-rank-team">${item.name}</div>
            <div class="pub-rank-score">${item.score}<span>PT</span></div>
          </div>`;
      })
      .join("");

    board.innerHTML = heroHtml + rowsHtml;
  } catch (e) {
    board.innerHTML = `<div style="font-size:13px;font-weight:700;text-align:center;color:#dc2626;">読み込みに失敗しました</div>`;
  }
}

const CAMERA_ICON_SVG = `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;

document.addEventListener("DOMContentLoaded", () => {
  loadState();
  renderTeamSelector();
  bindEvents();
  if (state.teamId && getTeam()) {
    startAppWithTeam(state.teamId, false);
  }
});

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch (e) {
    console.warn(e);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn(e);
  }
}

function getTeam() {
  return activeTeams.find((t) => t.id === state.teamId) || null;
}

function getAssignedSpots() {
  if (!state.teamId) return [];
  const assignments = activeConfig.teamAssignments && activeConfig.teamAssignments[state.teamId];
  if (Array.isArray(assignments) && assignments.length > 0) {
    return assignments
      .map((item) => {
        const baseSpot = activeSpots.find((s) => s.id === item.spotId);
        if (!baseSpot) return null;
        return { ...baseSpot, quizId: item.quizId };
      })
      .filter(Boolean);
  }
  return activeSpots.filter((s) => !s.assignedTeams?.length || s.assignedTeams.includes(state.teamId));
}

function getAssignedSpotById(spotId) {
  return getAssignedSpots().find((s) => s.id === spotId) || activeSpots.find((s) => s.id === spotId) || null;
}

function isWithinPlayTime() {
  if (activeConfig.requireAdminStart && (activeConfig.sheetWebhookUrl || "").trim()) {
    if (eventControl.status !== "running") return false;
    if (eventControl.endsAt && Date.now() > eventControl.endsAt) return false;
  }
  if (state.remainingSec <= 0) return false;
  return true;
}

function updateTimeupBar() {
  const bar = document.getElementById("timeup-bar");
  if (!bar) return;
  const out = !isWithinPlayTime() && !(activeConfig.requireAdminStart && (activeConfig.sheetWebhookUrl || "").trim() && eventControl.status === "waiting");
  bar.classList.toggle("hidden", !out);
}

function renderTeamSelector() {
  const grid = document.getElementById("team-grid");
  grid.innerHTML = "";
  activeTeams.forEach((team) => {
    const btn = document.createElement("button");
    btn.className = "team-btn";
    btn.innerHTML = `
      <span class="team-btn-left">
        <span class="team-dot" style="background:${team.color}"></span>
        <span>${team.name}</span>
      </span>
      <span class="team-members-preview">${team.members.length}人</span>
    `;
    btn.addEventListener("click", () => {
      if (state.teamId && state.teamId !== team.id) {
        if (!confirm(`${team.name}に切り替えますか？（スコアはリセットされます）`)) return;
        resetProgress(false);
      }
      state.teamId = team.id;
      saveState();
      startAppWithTeam(team.id, true);
    });
    grid.appendChild(btn);
  });
}

function startAppWithTeam(teamId, showWelcome) {
  document.getElementById("team-overlay").classList.add("hidden");
  const team = getTeam();
  document.getElementById("team-pill-dot").style.background = team.color;
  document.getElementById("team-pill-name").textContent = team.name;
  document.getElementById("score-team-label").textContent = team.name;
  const waitName = document.getElementById("waiting-team-name");
  if (waitName) waitName.textContent = team.name;
  updateScoreUI();
  updateTimerUI();
  initMap();
  renderMapMarkers();
  renderSpotList();
  renderSummary();
  setupAdminControlPolling();
  updateTimeupBar();
  if (showWelcome) showToast(`${team.name} スタート！`);
}

let ntfyEventSource = null;
let ntfyPollTimer = null;
const processedNtfyIds = new Set();

function stopNtfyListen() {
  if (ntfyEventSource) {
    try { ntfyEventSource.close(); } catch (e) {}
    ntfyEventSource = null;
  }
  if (ntfyPollTimer) {
    clearInterval(ntfyPollTimer);
    ntfyPollTimer = null;
  }
}

async function catchUpRecentNtfy(since = "30m") {
  const topic = (activeConfig.ntfyTopic || "").trim();
  if (!topic) return;
  try {
    const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}/json?poll=1&since=${since}`, { cache: "no-store" });
    const text = await res.text();
    if (!text.trim()) return;
    text.trim().split("\n").forEach((line) => {
      try {
        const outer = JSON.parse(line);
        if (outer.event !== "message" || !outer.message || processedNtfyIds.has(outer.id)) return;
        processedNtfyIds.add(outer.id);
        const msg = JSON.parse(outer.message);
        if (msg.action === "unlock_spot" || msg.action === "manual_score") {
          handleRealtimeControl(msg, true);
        }
      } catch (e) {}
    });
  } catch (e) {}
}

function startNtfyListen() {
  stopNtfyListen();
  const topic = (activeConfig.ntfyTopic || "").trim();
  if (!topic) return;
  catchUpRecentNtfy("30m");
  ntfyPollTimer = setInterval(() => catchUpRecentNtfy("10m"), 3000);
  if (!("EventSource" in window)) return;
  try {
    ntfyEventSource = new EventSource(`https://ntfy.sh/${encodeURIComponent(topic)}/sse`);
    ntfyEventSource.onmessage = (ev) => {
      try {
        const outer = JSON.parse(ev.data);
        if (outer.event !== "message" || !outer.message || processedNtfyIds.has(outer.id)) return;
        processedNtfyIds.add(outer.id);
        const msg = JSON.parse(outer.message);
        handleRealtimeControl(msg, false);
      } catch (e) {}
    };
  } catch (e) {}
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.teamId) catchUpRecentNtfy();
});

function handleRealtimeControl(msg, isCatchUp = false) {
  if (!msg || !msg.action) return;
  const waitEl = document.getElementById("waiting-overlay");
  if (msg.action === "start") {
    const mins = Math.max(1, Number(msg.durationMinutes) || activeConfig.durationMinutes || 30);
    eventControl.status = "running";
    eventControl.startedAt = Number(msg.startedAt) || Date.now();
    eventControl.endsAt = Number(msg.endsAt) || (Date.now() + mins * 60 * 1000);
    eventControl.showRanking = false;
    const startKey = String(eventControl.startedAt || "running");
    const shouldCountdown = !isCatchUp && startKey !== lastPlayedStartKey;
    const left = Math.max(0, Math.round((eventControl.endsAt - Date.now()) / 1000));
    state.remainingSec = left;
    if (!state.timerRunning && left > 0) toggleTimer();
    updateTimerUI();
    updateTimeupBar();
    if (shouldCountdown) {
      lastPlayedStartKey = startKey;
      playStartCountdown(() => {
        if (waitEl) waitEl.classList.add("hidden");
        if (map) setTimeout(() => map.invalidateSize(), 120);
      });
    } else {
      if (waitEl) waitEl.classList.add("hidden");
      if (map) setTimeout(() => map.invalidateSize(), 120);
      showToast("スタート！");
    }
  } else if (msg.action === "stop") {
    eventControl.status = "ended";
    state.remainingSec = 0;
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
      state.timerRunning = false;
    }
    if (waitEl) waitEl.classList.add("hidden");
    updateTimerUI();
    updateTimeupBar();
    showToast("終了！お疲れさまでした！");
  } else if (msg.action === "reset") {
    eventControl.status = "waiting";
    eventControl.showRanking = false;
    if (activeConfig.requireAdminStart && waitEl) waitEl.classList.remove("hidden");
    updateTimeupBar();
  } else if (msg.action === "full_reset") {
    eventControl.status = "waiting";
    eventControl.showRanking = false;
    if (msg.resetId) state.lastResetId = String(msg.resetId);
    rankingOverlayDismissed = false;
    resetProgress(false);
    if (activeConfig.requireAdminStart && waitEl) waitEl.classList.remove("hidden");
    showToast("ゲームがリセットされました");
  } else if (msg.action === "show_ranking") {
    eventControl.showRanking = true;
    if (!window.location.search.includes("no_redirect=1")) {
      window.location.href = "ranking.html?from=app";
    }
  } else if (msg.action === "hide_ranking") {
    eventControl.showRanking = false;
    rankingOverlayDismissed = false;
    const resOv = document.getElementById("result-overlay");
    if (resOv) resOv.classList.add("hidden");
  } else if (msg.action === "unlock_spot") {
    const targetMatch = msg.teamId === "all" || msg.teamId === state.teamId;
    if (targetMatch && msg.spotId) {
      const newlyArrived = !state.arrivedSpotIds.includes(msg.spotId);
      if (newlyArrived) {
        state.arrivedSpotIds.push(msg.spotId);
        saveState();
        renderMapMarkers();
        renderSpotList();
        if (!isCatchUp && navigator.vibrate) navigator.vibrate([150, 80, 150]);
      }
      if (!isCatchUp || newlyArrived) {
        const sp = getAssignedSpotById(msg.spotId);
        showToast(`「${sp ? sp.name : "スポット"}」が到着済みになりました！`);
      }
      if (!state.answered[msg.spotId] && (!isCatchUp || currentOpenSpotId === msg.spotId)) {
        openSpotSheet(msg.spotId);
      }
    }
  } else if (msg.action === "manual_score") {
    if (msg.teamId === state.teamId && Number.isFinite(Number(msg.points))) {
      const pts = Number(msg.points);
      const memo = msg.memo || "運営による調整";
      const key = `manual_${msg.txId || Date.now()}`;
      if (!state.answered[key]) {
        state.score += pts;
        state.answered[key] = { earned: pts, comment: memo, detail: memo, label: "運営付与" };
        saveState();
        updateScoreUI();
        renderSummary();
        showToast(`運営から ${pts >= 0 ? "+" : ""}${pts}PT が反映されました！`);
      }
    }
  }
}

function setupAdminControlPolling() {
  if (controlPollTimer) {
    clearInterval(controlPollTimer);
    controlPollTimer = null;
  }
  startNtfyListen();
  const url = (activeConfig.sheetWebhookUrl || "").trim();
  const waitEl = document.getElementById("waiting-overlay");
  if (!url) {
    if (!activeConfig.requireAdminStart && waitEl) waitEl.classList.add("hidden");
    return;
  }
  if (!activeConfig.requireAdminStart && waitEl) {
    waitEl.classList.add("hidden");
  }
  pollEventControl();
  controlPollTimer = setInterval(pollEventControl, 4000);
}

let lastAppliedLiveConfigVersion = "";
let lastPlayedStartKey = "";
let startCountdownRunning = false;

function playStartTone(freq, dur, vol = 0.1) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!window.__startAudioCtx) window.__startAudioCtx = new AC();
    const ctx = window.__startAudioCtx;
    if (ctx.state === "suspended") ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  } catch (e) {}
}

function playStartCountdown(onDone) {
  const ov = document.getElementById("start-countdown-overlay");
  const textEl = document.getElementById("start-countdown-text");
  const subEl = document.getElementById("start-countdown-sub");
  const ringEl = ov ? ov.querySelector(".start-countdown-ring") : null;
  if (!ov || !textEl || startCountdownRunning) {
    if (typeof onDone === "function") onDone();
    return;
  }
  startCountdownRunning = true;
  ov.classList.remove("hidden", "is-go");
  const steps = [
    { text: "3", sub: "GET READY", go: false, freq: 440, wait: 850 },
    { text: "2", sub: "GET SET", go: false, freq: 440, wait: 850 },
    { text: "1", sub: "ALMOST THERE", go: false, freq: 523.25, wait: 850 },
    { text: "START!", sub: "HAVE FUN!", go: true, freq: 880, wait: 950 },
  ];
  const runStep = (idx) => {
    if (idx >= steps.length) {
      ov.classList.add("hidden");
      ov.classList.remove("is-go");
      textEl.classList.remove("is-go");
      startCountdownRunning = false;
      if (typeof onDone === "function") onDone();
      return;
    }
    const s = steps[idx];
    textEl.textContent = s.text;
    if (subEl) subEl.textContent = s.sub;
    textEl.classList.toggle("is-go", s.go);
    ov.classList.toggle("is-go", s.go);
    textEl.style.animation = "none";
    void textEl.offsetWidth;
    textEl.style.animation = "";
    if (ringEl) {
      ringEl.classList.remove("pulse");
      void ringEl.offsetWidth;
      ringEl.classList.add("pulse");
    }
    if (s.go) {
      playStartTone(523.25, 0.35, 0.12);
      setTimeout(() => playStartTone(659.25, 0.35, 0.12), 70);
      setTimeout(() => playStartTone(783.99, 0.45, 0.14), 140);
      if (navigator.vibrate) navigator.vibrate([120, 60, 200]);
    } else {
      playStartTone(s.freq, 0.18, 0.1);
      if (navigator.vibrate) navigator.vibrate(70);
    }
    setTimeout(() => runStep(idx + 1), s.wait);
  };
  runStep(0);
}

async function fetchAndApplyLiveConfig(url, version) {
  try {
    const res = await fetch(`${url}?action=config&t=${Date.now()}`, { cache: "no-store" });
    const json = await res.json();
    const lc = json && json.liveConfig;
    if (!lc) return;
    const isInitial = !lastAppliedLiveConfigVersion;
    lastAppliedLiveConfigVersion = version;

    if (lc.config && typeof lc.config === "object") {
      if (Number(lc.config.durationMinutes) > 0) activeConfig.durationMinutes = Number(lc.config.durationMinutes);
      if (Number(lc.config.arrivalRadiusMeters) > 0) activeConfig.arrivalRadiusMeters = Number(lc.config.arrivalRadiusMeters);
      if (lc.config.teamAssignments && typeof lc.config.teamAssignments === "object" && Object.keys(lc.config.teamAssignments).length > 0) {
        activeConfig.teamAssignments = lc.config.teamAssignments;
      }
      if (typeof lc.config.allowManualArrivalInSheet === "boolean") {
        activeConfig.allowManualArrivalInSheet = lc.config.allowManualArrivalInSheet;
      }
    }
    if (Array.isArray(lc.teams) && lc.teams.length > 0) activeTeams = lc.teams;
    if (lc.quizzes && typeof lc.quizzes === "object") activeQuizzes = lc.quizzes;
    if (Array.isArray(lc.spots) && lc.spots.length > 0) {
      const oldImgMap = new Map(activeSpots.map((s) => [s.id, s.hintImage || ""]));
      activeSpots = lc.spots.map((s) => ({
        ...s,
        hintImage: s.hintImage || oldImgMap.get(s.id) || "",
      }));
    }
    renderMapMarkers();
    renderSpotList();
    renderSummary();
    if (!isInitial) showToast("運営が場所・設定を更新しました！");
  } catch (e) {}
}

async function pollEventControl() {
  const url = (activeConfig.sheetWebhookUrl || "").trim();
  const waitEl = document.getElementById("waiting-overlay");
  const waitText = document.getElementById("waiting-text");
  if (!url) {
    if (waitEl) waitEl.classList.add("hidden");
    return;
  }
  try {
    const res = await fetch(`${url}?action=status&t=${Date.now()}`, { cache: "no-store" });
    const json = await res.json();
    const ctrl = json.control || {};
    eventControl.status = ctrl.status || "waiting";
    eventControl.startedAt = ctrl.startedAt ? Number(ctrl.startedAt) : null;
    eventControl.endsAt = ctrl.endsAt ? Number(ctrl.endsAt) : null;
    eventControl.showRanking = Boolean(ctrl.showRanking);

    // 運営が「ゲーム完全リセット」を押したら、端末内のテストスコアも自動クリア
    if (ctrl.resetId && state.lastResetId !== ctrl.resetId) {
      const hadOldData = state.score > 0 || Object.keys(state.answered || {}).length > 0 || (state.arrivedSpotIds || []).length > 0;
      state.lastResetId = ctrl.resetId;
      rankingOverlayDismissed = false;
      resetProgress(false);
      if (hadOldData) showToast("ゲームがリセットされました");
    }

    // GAS保存済みの遠隔到着開放（ntfy.shが届かない環境でも確実に反映）
    if (Array.isArray(ctrl.unlocks)) {
      ctrl.unlocks.forEach((u) => {
        if (!u || !u.spotId) return;
        const match = u.teamId === "all" || u.teamId === state.teamId;
        if (match && !state.arrivedSpotIds.includes(u.spotId)) {
          handleRealtimeControl({ action: "unlock_spot", teamId: u.teamId, spotId: u.spotId }, true);
        }
      });
    }

    // 運営がスマホ等から場所・配点・ヒントを変更したら自動反映（GitHub更新不要）
    if (json.liveConfigVersion && String(json.liveConfigVersion) !== String(lastAppliedLiveConfigVersion)) {
      await fetchAndApplyLiveConfig(url, String(json.liveConfigVersion));
    }

    if (eventControl.showRanking) {
      if (!window.location.search.includes("no_redirect=1")) {
        window.location.href = "ranking.html?from=app";
        return;
      }
    } else {
      rankingOverlayDismissed = false;
      const resOv = document.getElementById("result-overlay");
      if (resOv) resOv.classList.add("hidden");
    }

    if (activeConfig.requireAdminStart) {
      if (eventControl.status === "running") {
        const wasWaiting = waitEl && !waitEl.classList.contains("hidden");
        const startKey = String(eventControl.startedAt || "running");
        if (wasWaiting && startKey !== lastPlayedStartKey) {
          lastPlayedStartKey = startKey;
          playStartCountdown(() => {
            if (waitEl) waitEl.classList.add("hidden");
            if (map) setTimeout(() => map.invalidateSize(), 120);
          });
        } else {
          if (waitEl) waitEl.classList.add("hidden");
          if (map) setTimeout(() => map.invalidateSize(), 120);
        }
        if (eventControl.endsAt) {
          const left = Math.max(0, Math.round((eventControl.endsAt - Date.now()) / 1000));
          state.remainingSec = left;
          if (!state.timerRunning && left > 0) toggleTimer();
          updateTimerUI();
        }
      } else if (eventControl.status === "ended") {
        if (waitEl) waitEl.classList.add("hidden");
        state.remainingSec = 0;
        if (timerInterval) {
          clearInterval(timerInterval);
          timerInterval = null;
          state.timerRunning = false;
        }
        updateTimerUI();
      } else {
        if (waitEl) waitEl.classList.remove("hidden");
        if (waitText) waitText.textContent = "運営がスタートを押すと、自動でマップが開きます。";
      }
    } else if (waitEl) {
      waitEl.classList.add("hidden");
    }
    updateTimeupBar();
  } catch (e) {
    if (activeConfig.requireAdminStart && eventControl.status === "idle") {
      eventControl.status = "waiting";
      if (waitEl) waitEl.classList.remove("hidden");
      if (waitText) waitText.textContent = "開始状態を確認中…電波のいいところで「状態を更新」を押してください。";
    }
  }
}

function initMap() {
  if (map) {
    setTimeout(() => map.invalidateSize(), 120);
    return;
  }
  map = L.map("map", {
    zoomControl: false,
    minZoom: 15, // 離れすぎ防止（ロゲイニング感）
    maxZoom: 18, // 初心者でも建物が見える程度に拡大OK
  }).setView(activeConfig.mapCenter, activeConfig.mapZoom || 16);

  const tileType = activeConfig.mapTile || "gsi_pale";
  const tileUrl =
    tileType === "gsi_std"
      ? "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png"
      : tileType === "osm"
      ? "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      : "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png";
  const tileAttr =
    tileType === "osm"
      ? "&copy; OpenStreetMap"
      : '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>';

  L.tileLayer(tileUrl, { maxZoom: 18, attribution: tileAttr }).addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  meetingLayer = L.layerGroup().addTo(map);
  updateMeetingPin();
}

function fitAllSpots() {
  if (!map) return;
  const spots = getAssignedSpots();
  if (spots.length === 0) {
    map.setView(activeConfig.mapCenter, activeConfig.mapZoom || 16);
    return;
  }
  const bounds = L.latLngBounds(spots.map((s) => [s.lat, s.lng]));
  map.fitBounds(bounds, { padding: [36, 36], maxZoom: 17 });
}

function renderMapMarkers() {
  if (!markerLayer) return;
  markerLayer.clearLayers();
  const team = getTeam();

  getAssignedSpots().forEach((spot) => {
    const done = Boolean(state.answered[spot.id]);
    const arrived = state.arrivedSpotIds.includes(spot.id);
    const fill = done ? "#111111" : arrived ? "#FFFFFF" : "#97DB1D";
    const textColor = done ? "#97DB1D" : "#111111";
    const label = done ? "✓" : `${spot.points}`;

    const icon = L.divIcon({
      className: "",
      html: `
        <div class="map-pin-wrap">
          <svg viewBox="0 0 40 50" width="38" height="48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M20 2C10.06 2 2 10.06 2 20c0 12.6 18 28 18 28s18-15.4 18-28C38 10.06 29.94 2 20 2z" fill="${fill}" stroke="#111111" stroke-width="2.5"/>
          </svg>
          <span class="map-pin-label" style="color:${textColor};">${label}</span>
        </div>`,
      iconSize: [38, 48],
      iconAnchor: [19, 46],
    });
    L.marker([spot.lat, spot.lng], { icon })
      .on("click", () => openSpotSheet(spot.id))
      .addTo(markerLayer);
  });
}

// 一覧（写真・名前・点数・クリア済みかだけ）
function renderSpotList() {
  const container = document.getElementById("spot-list");
  container.innerHTML = "";

  getAssignedSpots().forEach((spot) => {
    const done = state.answered[spot.id];
    const btn = document.createElement("button");
    btn.className = `spot-card ${done ? "done" : ""}`;
    btn.innerHTML = `
      <div class="spot-thumb ${spot.hintImage ? "zoomable" : ""}">
        ${
          spot.hintImage
            ? `<img src="${spot.hintImage}" alt="${spot.name}">`
            : `<div style="width:100%;height:100%;background:${done ? "#111111" : "#97DB1D"};color:${done ? "#97DB1D" : "#111111"};display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Josefin Sans',sans-serif;font-weight:700;line-height:1;">${
                done
                  ? '<span style="font-size:24px;">✓</span>'
                  : `<span style="font-size:22px;">${spot.points}</span><span style="font-size:10px;margin-top:2px;">PT</span>`
              }</div>`
        }
      </div>
      <div class="spot-meta">
        <div class="spot-card-name">${spot.name}</div>
        <div class="spot-card-row">
          <span class="pill-pts">${spot.points}pt</span>
          <span class="pill-status ${done ? "done" : ""}">${done ? "クリア済み" : state.arrivedSpotIds.includes(spot.id) ? "到着済み" : "未クリア"}</span>
        </div>
      </div>
    `;
    const thumb = btn.querySelector(".spot-thumb");
    if (spot.hintImage && thumb) {
      thumb.addEventListener("click", (e) => {
        e.stopPropagation();
        openLightbox(spot.hintImage);
      });
    }
    btn.addEventListener("click", () => openSpotSheet(spot.id));
    container.appendChild(btn);
  });
}

// スコア（＋予想vs実際・回答履歴）
function renderSummary() {
  const spots = getAssignedSpots();
  const doneCount = spots.filter((s) => state.answered[s.id]).length;
  document.getElementById("summary-score").innerHTML = `${state.score}<span>PT</span>`;
  document.getElementById("summary-progress").textContent = `クリア ${doneCount} / ${spots.length}`;

  const historyEl = document.getElementById("history-list");
  historyEl.innerHTML = "";
  Object.keys(state.answered).forEach((spotId) => {
    const spot = activeSpots.find((s) => s.id === spotId);
    const h = state.answered[spotId];
    const row = document.createElement("div");
    row.className = "history-row";
    row.innerHTML = `
      <div class="history-main">
        <span>${spot ? spot.name : h.label || "運営付与"}</span>
        <span class="history-pts">${h.earned >= 0 ? "+" : ""}${h.earned}PT</span>
      </div>
      ${h.detail ? `<div class="history-detail">${h.detail}</div>` : ""}
    `;
    historyEl.appendChild(row);
  });
}

function updateScoreUI() {
  document.getElementById("score-badge").innerHTML = `${state.score}<span>PT</span>`;
}

// 残り5分で集合場所ピンを表示
function updateMeetingPin() {
  if (!meetingLayer) return;
  meetingLayer.clearLayers();
  const urgent = state.remainingSec <= 300;
  const alertBar = document.getElementById("alert-bar");
  if (alertBar) alertBar.classList.toggle("hidden", !urgent);

  const mp = activeConfig.meetingPoint;
  if (urgent && mp && typeof mp.lat === "number" && typeof mp.lng === "number") {
    const icon = L.divIcon({
      className: "",
      html: `<div class="meeting-pin">集合</div>`,
      iconSize: [52, 28],
      iconAnchor: [26, 14],
    });
    L.marker([mp.lat, mp.lng], { icon })
      .bindTooltip(mp.name || "集合場所")
      .addTo(meetingLayer);
  }
}

function focusMeetingPoint() {
  const mp = activeConfig.meetingPoint;
  if (!mp || !map) return;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === "map"));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-map"));
  setTimeout(() => {
    map.invalidateSize();
    map.setView([mp.lat, mp.lng], 17);
  }, 100);
}

// タイマー
function updateTimerUI() {
  const min = Math.floor(state.remainingSec / 60);
  const sec = state.remainingSec % 60;
  const el = document.getElementById("timer-btn");
  el.textContent = `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  el.classList.toggle("urgent", state.remainingSec <= 300 && state.remainingSec > 0);
  updateMeetingPin();
  updateTimeupBar();
}

function toggleTimer() {
  if (state.timerRunning) {
    clearInterval(timerInterval);
    timerInterval = null;
    state.timerRunning = false;
  } else {
    state.timerRunning = true;
    timerInterval = setInterval(() => {
      if (state.remainingSec <= 0) {
        clearInterval(timerInterval);
        timerInterval = null;
        state.timerRunning = false;
        showToast("終了！集合場所へ戻ろう！");
        if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
        updateTimerUI();
        saveState();
        return;
      }
      state.remainingSec -= 1;
      if (state.remainingSec === 300 && !fiveMinAlerted) {
        fiveMinAlerted = true;
        showToast("残り5分！集合場所を表示しました");
        if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
      }
      updateTimerUI();
      if (state.remainingSec % 10 === 0) saveState();
    }, 1000);
  }
  saveState();
}

// GPS（現在地の青い丸は非表示・到着時だけ自動表示）
function toggleGPS() {
  if (gpsWatchId !== null) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
    updateGpsBar("off", "GPS：オフ", "オンにする");
    return;
  }
  if (!("geolocation" in navigator)) {
    updateGpsBar("off", "GPS非対応の端末です", "再試行");
    return;
  }
  updateGpsBar("", "GPS：取得中…", "オフ");
  gpsWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      lastCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      updateGpsBar("ok", "GPS：オン（到着で自動表示）", "オフ");
      checkNearbySpots();
    },
    () => {
      updateGpsBar("off", "GPSを許可してください", "オンにする");
      gpsWatchId = null;
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
  );
}

function updateGpsBar(mode, text, btnText) {
  document.getElementById("gps-bar").className = `gps-bar ${mode}`.trim();
  document.getElementById("gps-text").textContent = text;
  document.getElementById("gps-toggle-btn").textContent = btnText;
}

function checkNearbySpots() {
  if (!lastCoords) return;
  for (const spot of getAssignedSpots()) {
    if (state.answered[spot.id]) continue;
    const dist = haversineMeters(lastCoords.lat, lastCoords.lng, spot.lat, spot.lng);
    if (dist <= activeConfig.arrivalRadiusMeters) {
      if (!state.arrivedSpotIds.includes(spot.id)) {
        state.arrivedSpotIds.push(spot.id);
        saveState();
        renderMapMarkers();
        if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
      }
      if (!autoOpenedSpotIds.has(spot.id)) {
        autoOpenedSpotIds.add(spot.id);
        openSpotSheet(spot.id);
        break;
      }
    }
  }
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isSelfTeamAnswer(quiz) {
  const team = getTeam();
  return Boolean(team && quiz && quiz.type === "choice" && quiz.answerMember && team.members.includes(quiz.answerMember));
}

// スポット／クイズ表示
function openSpotSheet(spotId) {
  const spot = getAssignedSpotById(spotId);
  if (!spot) return;
  currentOpenSpotId = spotId;

  const backdrop = document.getElementById("modal-backdrop");
  const body = document.getElementById("sheet-body");
  document.getElementById("sheet-title").textContent = spot.name;

  const done = state.answered[spot.id];
  const arrived = state.arrivedSpotIds.includes(spot.id);
  const quiz = activeQuizzes[spot.quizId];

  // クリア済み
  if (done) {
    body.innerHTML = `
      <span class="quiz-badge done">クリア済み</span>
      <div class="result-card">
        <div class="result-pts">+${done.earned}pt</div>
        ${done.comment ? `<div class="result-comment">${done.comment}</div>` : ""}
      </div>
      <button class="btn-secondary" id="sheet-close-inner">閉じる</button>
    `;
    document.getElementById("sheet-close-inner").addEventListener("click", closeSheet);
    backdrop.classList.remove("hidden");
    return;
  }

  // 未到着（写真＋ヒントのみ）
  if (!arrived) {
    body.innerHTML = `
      <span class="quiz-badge">${spot.points}pt</span>
      ${
        spot.hintImage
          ? `<div class="hint-photo-box" id="hint-photo-box" style="cursor:zoom-in;"><img src="${spot.hintImage}" alt="${spot.name}"></div>`
          : ""
      }
      ${
        spot.hintText
          ? `<div style="border:2px solid #111111;border-left:6px solid #97DB1D;background:#f7f8f5;padding:12px 14px;margin:0 0 14px;">
              <div style="font-family:'Josefin Sans',sans-serif;font-size:11px;font-weight:700;letter-spacing:0.12em;color:#5B9E18;margin-bottom:4px;">HINT</div>
              <p style="font-size:14px;font-weight:700;margin:0;line-height:1.5;color:#111111;">${spot.hintText}</p>
            </div>`
          : `<p style="font-size:13px;font-weight:700;margin:0 0 14px;color:#666;">マップのピンを頼りにこの場所を探そう！</p>`
      }
      ${activeConfig.allowManualArrivalInSheet ? `<button class="btn-primary" id="manual-arrive-btn">到着した！</button>` : ""}
    `;
    const photoBox = document.getElementById("hint-photo-box");
    if (spot.hintImage && photoBox) {
      photoBox.addEventListener("click", () => openLightbox(spot.hintImage));
    }
    const btn = document.getElementById("manual-arrive-btn");
    if (btn) {
      btn.addEventListener("click", () => {
        if (!state.arrivedSpotIds.includes(spot.id)) {
          state.arrivedSpotIds.push(spot.id);
          saveState();
          renderMapMarkers();
        }
        openSpotSheet(spot.id);
      });
    }
    backdrop.classList.remove("hidden");
    return;
  }

  // 到着済み → 問題 → 答える → ポイント表示＋一言解説
  renderQuiz(spot, quiz, body);
  backdrop.classList.remove("hidden");
}

function renderQuiz(spot, quiz, body) {
  if (!quiz) return;

  if (isSelfTeamAnswer(quiz)) {
    const bonusPts = Math.round(spot.points * 0.8);
    body.innerHTML = `
      <span class="quiz-badge">ボーナス</span>
      <div class="quiz-question">自チームが答えの問題だったので、ボーナスポイント！</div>
      <button class="btn-primary" id="bonus-btn">${bonusPts}pt をゲット</button>
    `;
    document.getElementById("bonus-btn").addEventListener("click", () => {
      finishQuestion(spot, bonusPts, "次のスポットへ行こう！", true, body);
    });
    return;
  }

  if (quiz.type === "choice") {
    body.innerHTML = `
      <span class="quiz-badge">${quiz.category}｜正解 +${spot.points}PT ／ ハズレ +5PT</span>
      <div class="quiz-question">${quiz.question}</div>
      <div class="choice-list" id="choice-list"></div>
      <div id="result-area"></div>
    `;
    const listEl = document.getElementById("choice-list");
    quiz.options.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "choice-btn";
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        listEl.querySelectorAll("button").forEach((b) => (b.disabled = true));
        const ok = opt === quiz.answerMember;
        btn.classList.add(ok ? "correct" : "wrong");
        if (!ok) {
          listEl.querySelectorAll("button").forEach((b) => {
            if (b.textContent === quiz.answerMember) b.classList.add("correct");
          });
        }
        const earned = ok ? spot.points : 5;
        const msg = ok ? (quiz.comment || `正解は ${quiz.answerMember}！`) : `正解は ${quiz.answerMember}！${quiz.comment ? " " + quiz.comment : ""}`;
        const detail = `選択: ${opt} ／ 正解: ${quiz.answerMember}`;
        finishQuestion(spot, earned, msg, ok, body, true, detail);
      });
      listEl.appendChild(btn);
    });
    return;
  }

  if (quiz.type === "multi") {
    const answers = Array.isArray(quiz.answerMembers) ? quiz.answerMembers : [];
    const pickCount = answers.length > 0 ? answers.length : 2;
    const selected = new Set();
    body.innerHTML = `
      <span class="quiz-badge">${quiz.category}｜${pickCount}つ選択・全正解 +${spot.points}PT ／ 1つ正解 +${Math.max(5, Math.round(spot.points * 0.5))}PT</span>
      <div class="quiz-question">${quiz.question}</div>
      <div class="choice-list" id="choice-list"></div>
      <button class="btn-primary" id="multi-submit-btn" disabled style="margin-top:10px;">あと ${pickCount} つ選択してね</button>
      <div id="result-area"></div>
    `;
    const listEl = document.getElementById("choice-list");
    const submitBtn = document.getElementById("multi-submit-btn");
    const updateSubmitBtn = () => {
      const rem = pickCount - selected.size;
      if (rem === 0) {
        submitBtn.disabled = false;
        submitBtn.textContent = `この ${pickCount} つで答える`;
      } else {
        submitBtn.disabled = true;
        submitBtn.textContent = `あと ${rem} つ選択してね`;
      }
    };
    (quiz.options || []).forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn";
      btn.textContent = opt;
      btn.addEventListener("click", () => {
        if (submitBtn.dataset.done === "1") return;
        if (selected.has(opt)) {
          selected.delete(opt);
          btn.classList.remove("selected");
        } else {
          if (selected.size >= pickCount) return;
          selected.add(opt);
          btn.classList.add("selected");
        }
        updateSubmitBtn();
      });
      listEl.appendChild(btn);
    });
    submitBtn.addEventListener("click", () => {
      if (selected.size !== pickCount) return;
      submitBtn.dataset.done = "1";
      submitBtn.disabled = true;
      submitBtn.classList.add("hidden");
      listEl.querySelectorAll("button").forEach((b) => {
        b.disabled = true;
        const val = b.textContent;
        b.classList.remove("selected");
        const isAns = answers.includes(val);
        const isPicked = selected.has(val);
        if (isAns) b.classList.add("correct");
        else if (isPicked) b.classList.add("wrong");
      });
      const hitCount = Array.from(selected).filter((v) => answers.includes(v)).length;
      const isPerfect = hitCount === pickCount;
      const isPartial = hitCount > 0 && !isPerfect;
      const earned = isPerfect ? spot.points : (isPartial ? Math.max(5, Math.round(spot.points * 0.5)) : 5);
      const ansText = answers.join("・");
      const pickText = Array.from(selected).join("・");
      const msg = isPerfect
        ? (quiz.comment || `全正解！答えは ${ansText}！`)
        : isPartial
          ? `${hitCount}つ正解！答えは ${ansText}！${quiz.comment ? " " + quiz.comment : ""}`
          : `答えは ${ansText}！${quiz.comment ? " " + quiz.comment : ""}`;
      const detail = `選択: ${pickText} ／ 正解: ${ansText}`;
      finishQuestion(spot, earned, msg, hitCount > 0, body, true, detail);
    });
    return;
  }

  if (quiz.type === "order") {
    const correctOrder = Array.isArray(quiz.correctOrder) ? quiz.correctOrder.filter(Boolean) : [];
    const n = correctOrder.length;
    const shuffled = correctOrder.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    if (n > 1 && shuffled.every((v, i) => v === correctOrder[i])) {
      [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
    }
    const picked = [];
    body.innerHTML = `
      <span class="quiz-badge">${quiz.category}｜順番にタップ・全正解 +${spot.points}PT</span>
      <div class="quiz-question">${quiz.question}</div>
      <div class="choice-list" id="choice-list"></div>
      <button class="btn-primary" id="order-submit-btn" disabled style="margin-top:10px;">1番目から順にタップしてね（0/${n}）</button>
      <div id="result-area"></div>
    `;
    const listEl = document.getElementById("choice-list");
    const submitBtn = document.getElementById("order-submit-btn");
    const btns = [];
    const refreshOrderUI = () => {
      btns.forEach(({ btn, label, numEl }) => {
        const pos = picked.indexOf(label);
        if (pos >= 0) {
          btn.classList.add("selected");
          numEl.textContent = String(pos + 1);
          numEl.style.visibility = "visible";
        } else {
          btn.classList.remove("selected");
          numEl.textContent = "";
          numEl.style.visibility = "hidden";
        }
      });
      if (picked.length === n && n > 0) {
        submitBtn.disabled = false;
        submitBtn.textContent = "この順番で答える";
      } else {
        submitBtn.disabled = true;
        submitBtn.textContent = `${picked.length + 1}番目をタップしてね（${picked.length}/${n}）`;
      }
    };
    shuffled.forEach((label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-btn order-item";
      const numEl = document.createElement("span");
      numEl.className = "order-num";
      numEl.style.visibility = "hidden";
      const txtEl = document.createElement("span");
      txtEl.textContent = label;
      btn.appendChild(numEl);
      btn.appendChild(txtEl);
      btn.addEventListener("click", () => {
        if (submitBtn.dataset.done === "1") return;
        const pos = picked.indexOf(label);
        if (pos >= 0) {
          picked.splice(pos, 1);
        } else {
          picked.push(label);
        }
        refreshOrderUI();
      });
      btns.push({ btn, label, numEl });
      listEl.appendChild(btn);
    });
    submitBtn.addEventListener("click", () => {
      if (picked.length !== n) return;
      submitBtn.dataset.done = "1";
      submitBtn.disabled = true;
      submitBtn.classList.add("hidden");
      let hitCount = 0;
      btns.forEach(({ btn, label, numEl }) => {
        btn.disabled = true;
        btn.classList.remove("selected");
        const correctIdx = correctOrder.indexOf(label);
        const pickedIdx = picked.indexOf(label);
        numEl.textContent = String(correctIdx + 1);
        numEl.style.visibility = "visible";
        if (correctIdx === pickedIdx) {
          hitCount++;
          btn.classList.add("correct");
        } else {
          btn.classList.add("wrong");
        }
      });
      const isPerfect = hitCount === n;
      const earned = isPerfect ? spot.points : (hitCount > 0 ? Math.max(5, Math.round(spot.points * (hitCount / n))) : 5);
      const ansText = correctOrder.map((v, i) => `${i + 1}.${v}`).join(" → ");
      const pickText = picked.map((v, i) => `${i + 1}.${v}`).join(" → ");
      const msg = isPerfect
        ? (quiz.comment || `全正解！${ansText}`)
        : `${hitCount}/${n}一致！正解は ${ansText}${quiz.comment ? " " + quiz.comment : ""}`;
      const detail = `回答: ${pickText} ／ 正解: ${ansText}`;
      finishQuestion(spot, earned, msg, hitCount > 0, body, true, detail);
    });
    return;
  }

  if (quiz.type === "estimate") {
    const isTime = quiz.format === "time" || quiz.unit === "時";
    const fmtVal = (v) => {
      const num = parseFloat(v);
      if (!isTime) return `${num}${quiz.unit}`;
      const h = Math.floor(num);
      const m = Math.round((num - h) * 60);
      return `${h}:${String(m).padStart(2, "0")}`;
    };
    const fmtDiff = (d) => {
      if (!isTime) return `${Number(d.toFixed(2))}${quiz.unit}`;
      const totalMin = Math.round(d * 60);
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      if (h > 0 && m > 0) return `${h}時間${m}分`;
      if (h > 0) return `${h}時間`;
      return `${m}分`;
    };

    body.innerHTML = `
      <span class="quiz-badge">${quiz.category}｜ぴったり +${spot.points}PT ／ ハズレ +5PT〜</span>
      <div class="quiz-question">${quiz.question}</div>
      <div class="estimate-box">
        <div class="estimate-value" id="est-val">${fmtVal(quiz.defaultValue)}</div>
        <input type="range" class="estimate-slider" id="est-slider" min="${quiz.min}" max="${quiz.max}" step="${quiz.step}" value="${quiz.defaultValue}">
      </div>
      <button class="btn-primary" id="est-submit">答える</button>
      <div id="result-area"></div>
    `;
    const slider = document.getElementById("est-slider");
    const valEl = document.getElementById("est-val");
    slider.addEventListener("input", () => (valEl.textContent = fmtVal(slider.value)));
    document.getElementById("est-submit").addEventListener("click", (e) => {
      e.target.disabled = true;
      slider.disabled = true;
      const guess = parseFloat(slider.value);
      const diff = Math.abs(guess - quiz.actualValue);
      const ratio = Math.max(0, 1 - diff / quiz.maxErrorForScore);
      const earned = Math.max(5, Math.round(spot.points * ratio));
      const msg = `答えは ${fmtVal(quiz.actualValue)}（ズレ ${fmtDiff(diff)}）`;
      const detail = `予想: ${fmtVal(guess)} ／ 実際: ${fmtVal(quiz.actualValue)}（ズレ ${fmtDiff(diff)}）`;
      finishQuestion(spot, earned, msg, earned >= spot.points * 0.7, body, true, detail);
    });
    return;
  }

  if (quiz.type === "photo" || quiz.type === "lucky") {
    body.innerHTML = `
      <span class="quiz-badge">${quiz.category}・${spot.points}pt</span>
      <div class="quiz-question">${quiz.question}</div>
      <button class="btn-primary" id="simple-done-btn">${quiz.type === "photo" ? "撮れた！" : "ゲット！"}</button>
      <div id="result-area"></div>
    `;
    document.getElementById("simple-done-btn").addEventListener("click", (e) => {
      e.target.disabled = true;
      finishQuestion(spot, spot.points, quiz.comment || "", true, body, true, quiz.category);
    });
  }
}

function finishQuestion(spot, earned, comment, isGood, body, inlineResult = false, detail = "") {
  const within = isWithinPlayTime();
  const actualEarned = within ? earned : 0;
  const resultComment = within ? comment : `時間外のためスコアは入りません（${comment || "終了"}）`;
  if (!within) {
    updateTimeupBar();
    showToast("時間外のためスコアは入りません");
  }
  if (!state.answered[spot.id]) {
    if (within) {
      state.score += actualEarned;
      state.answered[spot.id] = { earned: actualEarned, comment: resultComment, detail };
      saveState();
      updateScoreUI();
      renderMapMarkers();
      renderSpotList();
      renderSummary();
      sendAnswerToSheet(spot, actualEarned, isGood, detail);
    } else {
      sendAnswerToSheet(spot, 0, false, `【時間外】${detail}`);
    }
  }
  const html = `
    <div class="result-card ${within && isGood ? "" : "wrong"}">
      <div class="result-pts">${within ? `+${actualEarned}PT` : "0PT"}</div>
      ${resultComment ? `<div class="result-comment">${resultComment}</div>` : ""}
    </div>
    <button class="btn-secondary" id="sheet-close-after">マップに戻る</button>
  `;

  if (inlineResult) {
    const area = body.querySelector("#result-area");
    if (area) area.innerHTML = html;
  } else {
    body.innerHTML = html;
  }
  const closeBtn = body.querySelector("#sheet-close-after");
  if (closeBtn) closeBtn.addEventListener("click", closeSheet);
}

// 回答と点数のみを Google スプレッドシート（GAS）へ送信（GPS・写真は送らない）
function sendAnswerToSheet(spot, earned, isGood, detail) {
  const url = (activeConfig.sheetWebhookUrl || "").trim();
  if (!url) return;
  const team = getTeam();
  const quiz = activeQuizzes[spot.quizId];
  const payload = {
    timestamp: new Date().toISOString(),
    teamId: team ? team.id : state.teamId || "",
    teamName: team ? team.name : "",
    spotId: spot.id,
    spotName: spot.name,
    quizId: spot.quizId || "",
    quizTitle: (quiz && (quiz.title || quiz.category)) || "",
    detail: detail || "",
    earned,
    totalScore: state.score,
    result: isGood ? "OK" : "MISS",
    requireAdminStart: Boolean(activeConfig.requireAdminStart),
  };
  fetch(url, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

// 写真拡大ライトボックス
function openLightbox(src) {
  const lb = document.getElementById("lightbox");
  const img = document.getElementById("lightbox-img");
  if (!lb || !img || !src) return;
  img.src = src;
  lb.classList.remove("hidden");
}

function closeLightbox() {
  const lb = document.getElementById("lightbox");
  if (lb) lb.classList.add("hidden");
}

// 電池切れ・別端末への引き継ぎ（JSONコピー＆貼付復元）
function exportState() {
  const data = JSON.stringify(state);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(data)
      .then(() => showToast("引き継ぎコードをコピーしました"))
      .catch(() => prompt("下のコードをコピーしてください", data));
  } else {
    prompt("下のコードをコピーしてください", data);
  }
}

function importState() {
  const raw = prompt("コピーした引き継ぎコードを貼り付けてください");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw.trim());
    if (!parsed || typeof parsed !== "object" || !("score" in parsed) || !("answered" in parsed)) {
      showToast("コードの形式が正しくありません");
      return;
    }
    state = { ...state, ...parsed };
    saveState();
    if (state.teamId && getTeam()) {
      startAppWithTeam(state.teamId, false);
    }
    showToast("進捗を復元しました");
  } catch (e) {
    showToast("読み込みに失敗しました");
  }
}

function closeSheet() {
  currentOpenSpotId = null;
  document.getElementById("modal-backdrop").classList.add("hidden");
}

function resetProgress(askConfirm = true) {
  if (askConfirm && !confirm("スコア・タイマーをリセットしますか？")) return;
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  state.score = 0;
  state.answered = {};
  state.arrivedSpotIds = [];
  state.remainingSec = activeConfig.durationMinutes * 60;
  state.timerRunning = false;
  fiveMinAlerted = false;
  autoOpenedSpotIds.clear();
  saveState();
  updateScoreUI();
  updateTimerUI();
  renderMapMarkers();
  renderSpotList();
  renderSummary();
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add("hidden"), 2000);
}

function bindEvents() {
  document.getElementById("team-pill").addEventListener("click", () => {
    document.getElementById("team-overlay").classList.remove("hidden");
  });
  const waitRefresh = document.getElementById("waiting-refresh-btn");
  if (waitRefresh) waitRefresh.addEventListener("click", () => pollEventControl());
  const waitTeam = document.getElementById("waiting-change-team-btn");
  if (waitTeam) {
    waitTeam.addEventListener("click", () => {
      document.getElementById("waiting-overlay").classList.add("hidden");
      document.getElementById("team-overlay").classList.remove("hidden");
    });
  }
  const resClose = document.getElementById("result-overlay-close-btn");
  if (resClose) {
    resClose.addEventListener("click", () => {
      rankingOverlayDismissed = true;
      document.getElementById("result-overlay").classList.add("hidden");
    });
  }
  document.getElementById("timer-btn").addEventListener("click", toggleTimer);
  document.getElementById("gps-toggle-btn").addEventListener("click", toggleGPS);
  document.getElementById("map-reset-btn").addEventListener("click", fitAllSpots);
  document.getElementById("focus-meeting-btn").addEventListener("click", focusMeetingPoint);
  document.getElementById("export-state-btn").addEventListener("click", exportState);
  document.getElementById("import-state-btn").addEventListener("click", importState);
  document.getElementById("lightbox-close").addEventListener("click", closeLightbox);
  document.getElementById("lightbox").addEventListener("click", (e) => {
    if (e.target.id === "lightbox") closeLightbox();
  });
  document.getElementById("sheet-close-btn").addEventListener("click", closeSheet);
  document.getElementById("modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "modal-backdrop") closeSheet();
  });
  const resetBtn = document.getElementById("reset-btn");
  if (resetBtn) resetBtn.addEventListener("click", () => resetProgress(true));

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      document.getElementById(`view-${target}`).classList.add("active");
      if (target === "map" && map) setTimeout(() => map.invalidateSize(), 120);
    });
  });
}
