// ============================================================
// DS部運動会 ロゲイニングクイズ
// ・マップ縮尺は minZoom/maxZoom で適度に固定（初心者にも見やすく）
// ・現在地の青い丸は非表示
// ・裏側GPSで半径内に入ったらクイズを自動表示
// ・クイズは「問題 → 答える → ポイント表示＋一言解説」
// ============================================================

const STORAGE_KEY = "ds_undokai_rogaining_v1";
const CONFIG_OVERRIDE_KEY = "ds_undokai_config_override_v1";

let activeConfig = { ...APP_CONFIG };
let activeTeams = TEAMS;
let activeSpots = SPOTS;
let activeQuizzes = QUIZZES;

(function applyAdminOverrides() {
  try {
    const raw = localStorage.getItem(CONFIG_OVERRIDE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed.config) activeConfig = { ...activeConfig, ...parsed.config };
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
let fiveMinAlerted = false;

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
  return activeSpots.filter((s) => !s.assignedTeams?.length || s.assignedTeams.includes(state.teamId));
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
  updateScoreUI();
  updateTimerUI();
  initMap();
  renderMapMarkers();
  renderSpotList();
  renderSummary();
  if (showWelcome) showToast(`${team.name} スタート！`);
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
        ${spot.hintImage ? `<img src="${spot.hintImage}" alt="${spot.name}">` : CAMERA_ICON_SVG}
      </div>
      <div class="spot-meta">
        <div class="spot-card-name">${spot.name}</div>
        <div class="spot-card-row">
          <span class="pill-pts">${spot.points}pt</span>
          <span class="pill-status ${done ? "done" : ""}">${done ? "クリア済み" : "未クリア"}</span>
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
        <span>${spot ? spot.name : spotId}</span>
        <span class="history-pts">+${h.earned}PT</span>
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
  const spot = activeSpots.find((s) => s.id === spotId);
  if (!spot) return;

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
      <div class="hint-photo-box" id="hint-photo-box" ${spot.hintImage ? 'style="cursor:zoom-in;"' : ""}>
        ${spot.hintImage ? `<img src="${spot.hintImage}" alt="${spot.name}">` : `${CAMERA_ICON_SVG}<div style="margin-top:6px;">写真未設定</div>`}
      </div>
      ${spot.hintText ? `<p style="font-size:14px;font-weight:700;margin:0 0 14px;line-height:1.5;">${spot.hintText}</p>` : ""}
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
  if (!state.answered[spot.id]) {
    state.score += earned;
    state.answered[spot.id] = { earned, comment, detail };
    saveState();
    updateScoreUI();
    renderMapMarkers();
    renderSpotList();
    renderSummary();
  }
  const html = `
    <div class="result-card ${isGood ? "" : "wrong"}">
      <div class="result-pts">+${earned}PT</div>
      ${comment ? `<div class="result-comment">${comment}</div>` : ""}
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
  document.getElementById("reset-btn").addEventListener("click", () => resetProgress(true));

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
