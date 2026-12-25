// ============================================================
// DS部運動会 開発者・運営ページ ロジック
// ============================================================

const CONFIG_OVERRIDE_KEY = "ds_undokai_config_override_v5";
const ADMIN_PASSCODE = "dsundokai2026";
const ADMIN_UNLOCK_KEY = "ds_undokai_admin_unlocked_v1";

let editData = loadInitialData();
let adminMap = null;
let adminMarkerLayer = null;

function initAdminLock() {
  const lockScreen = document.getElementById("admin-lock-screen");
  const form = document.getElementById("admin-lock-form");
  const input = document.getElementById("admin-pass-input");
  const errEl = document.getElementById("admin-lock-err");
  const unlock = () => {
    document.body.classList.remove("admin-locked");
    if (lockScreen) lockScreen.style.display = "none";
    try { sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1"); } catch (e) {}
  };
  try {
    if (sessionStorage.getItem(ADMIN_UNLOCK_KEY) === "1") {
      unlock();
      return;
    }
  } catch (e) {}
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if ((input ? input.value.trim() : "") === ADMIN_PASSCODE) {
        if (errEl) errEl.textContent = "";
        unlock();
      } else {
        if (errEl) errEl.textContent = "合言葉がちがいます";
        if (input) {
          input.value = "";
          input.focus();
        }
      }
    });
  }
}

function loadInitialData() {
  try {
    const raw = localStorage.getItem(CONFIG_OVERRIDE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const mergedCfg = { ...APP_CONFIG, ...(parsed.config || {}) };
      if (!mergedCfg.sheetWebhookUrl && APP_CONFIG.sheetWebhookUrl) {
        mergedCfg.sheetWebhookUrl = APP_CONFIG.sheetWebhookUrl;
      }
      if (!mergedCfg.ntfyTopic && APP_CONFIG.ntfyTopic) {
        mergedCfg.ntfyTopic = APP_CONFIG.ntfyTopic;
      }
      return {
        config: mergedCfg,
        teams: parsed.teams || structuredClone(TEAMS),
        spots: parsed.spots || structuredClone(SPOTS),
        quizzes: parsed.quizzes || structuredClone(QUIZZES),
      };
    }
  } catch (e) {
    console.warn("保存済み設定の読み込み失敗:", e);
  }
  return {
    config: structuredClone(APP_CONFIG),
    teams: structuredClone(TEAMS),
    spots: structuredClone(SPOTS),
    quizzes: structuredClone(QUIZZES),
  };
}

document.addEventListener("DOMContentLoaded", () => {
  initAdminLock();
  bindTabs();
  renderAll();
  bindActions();
  renderGasCodePreview();
  refreshRescueSelectors();
});

function bindTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "spots") {
        initAdminMap();
        setTimeout(() => adminMap.invalidateSize(), 120);
      } else if (btn.dataset.tab === "assign") {
        renderAssignMatrix();
        renderAssignPreview();
      } else if (btn.dataset.tab === "logs") {
        renderGasCodePreview();
        refreshRescueSelectors();
        fetchSheetLogs();
      }
    });
  });
}

function renderAll() {
  renderSettings();
  renderTeams();
  renderSpots();
  renderQuizzes();
}

function renderSettings() {
  document.getElementById("cfg-title").value = editData.config.eventTitle || "";
  document.getElementById("cfg-duration").value = editData.config.durationMinutes || 30;
  document.getElementById("cfg-radius").value = editData.config.arrivalRadiusMeters || 30;
  document.getElementById("cfg-tile").value = editData.config.mapTile || "gsi_pale";
  document.getElementById("cfg-lat").value = editData.config.mapCenter[0];
  document.getElementById("cfg-lng").value = editData.config.mapCenter[1];
  document.getElementById("cfg-sheet-url").value = editData.config.sheetWebhookUrl || "";
  const ntfyEl = document.getElementById("cfg-ntfy-topic");
  if (ntfyEl) ntfyEl.value = editData.config.ntfyTopic || "";
  const reqEl = document.getElementById("cfg-require-start");
  if (reqEl) reqEl.checked = Boolean(editData.config.requireAdminStart);
  document.getElementById("cfg-manual").checked = Boolean(editData.config.allowManualArrivalInSheet);
}

function syncSettingsFromDOM() {
  editData.config.eventTitle = document.getElementById("cfg-title").value.trim() || "DS部運動会 ロゲイニングクイズ";
  editData.config.durationMinutes = Math.max(5, Number(document.getElementById("cfg-duration").value) || 30);
  editData.config.arrivalRadiusMeters = Math.max(5, Number(document.getElementById("cfg-radius").value) || 30);
  editData.config.mapTile = document.getElementById("cfg-tile").value;
  const lat = parseFloat(document.getElementById("cfg-lat").value);
  const lng = parseFloat(document.getElementById("cfg-lng").value);
  if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
    editData.config.mapCenter = [lat, lng];
  }
  editData.config.sheetWebhookUrl = document.getElementById("cfg-sheet-url").value.trim();
  const ntfyEl = document.getElementById("cfg-ntfy-topic");
  if (ntfyEl) editData.config.ntfyTopic = ntfyEl.value.trim();
  const reqEl = document.getElementById("cfg-require-start");
  if (reqEl) editData.config.requireAdminStart = reqEl.checked;
  editData.config.allowManualArrivalInSheet = document.getElementById("cfg-manual").checked;
}

function renderTeams() {
  const container = document.getElementById("teams-container");
  container.innerHTML = "";

  editData.teams.forEach((team, idx) => {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <h3>
        <span>チーム ${idx + 1}（ID: <code>${team.id}</code>）</span>
        <button class="btn btn-danger" data-del-team="${idx}">削除</button>
      </h3>
      <div class="grid-2">
        <div class="field">
          <label>チーム名</label>
          <input type="text" value="${escapeAttr(team.name)}" data-team-idx="${idx}" data-field="name">
        </div>
        <div class="field">
          <label>チームカラー</label>
          <input type="color" value="${escapeAttr(team.color)}" data-team-idx="${idx}" data-field="color" style="height:40px;width:100%;border:1px solid #e5e7eb;border-radius:10px;padding:3px;">
        </div>
      </div>
      <div class="field">
        <label>メンバー名（カンマ「,」または改行区切り）</label>
        <textarea data-team-idx="${idx}" data-field="members">${escapeHtml(team.members.join("\n"))}</textarea>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll("[data-team-idx]").forEach((el) => {
    el.addEventListener("input", () => {
      const idx = Number(el.dataset.teamIdx);
      const field = el.dataset.field;
      if (field === "members") {
        editData.teams[idx].members = el.value
          .split(/[\n,、]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        editData.teams[idx][field] = el.value;
      }
    });
  });

  container.querySelectorAll("[data-del-team]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (editData.teams.length <= 1) {
        showToast("チームは最低1つ必要です");
        return;
      }
      const idx = Number(btn.dataset.delTeam);
      const removedId = editData.teams[idx].id;
      editData.teams.splice(idx, 1);
      editData.spots.forEach((s) => {
        s.assignedTeams = (s.assignedTeams || []).filter((id) => id !== removedId);
      });
      renderTeams();
      renderSpots();
    });
  });
}

function renderSpots() {
  const container = document.getElementById("spots-container");
  container.innerHTML = "";
  const quizIds = Object.keys(editData.quizzes);

  editData.spots.forEach((spot, idx) => {
    const card = document.createElement("div");
    card.className = "card";
    card.id = `spot-card-${idx}`;
    const gmapsUrl = `https://www.google.com/maps?q=${spot.lat},${spot.lng}`;
    card.innerHTML = `
      <h3>
        <span>${idx + 1}. ${escapeHtml(spot.name)}（<code>${spot.id}</code>）</span>
        <span style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-gps-spot="${idx}">現在地をセット</button>
          <a class="btn btn-light" id="spot-gmaps-${idx}" href="${gmapsUrl}" target="_blank" rel="noopener">Googleマップで確認</a>
          <button type="button" class="btn btn-danger" data-del-spot="${idx}">削除</button>
        </span>
      </h3>
      <div class="grid-2">
        <div class="field">
          <label>スポット名</label>
          <input type="text" value="${escapeAttr(spot.name)}" data-spot-idx="${idx}" data-field="name">
        </div>
        <div class="field">
          <label>配点（pt）</label>
          <input type="number" value="${spot.points}" data-spot-idx="${idx}" data-field="points">
        </div>
        <div class="field">
          <label>緯度（lat）</label>
          <input type="number" step="0.00001" value="${spot.lat}" id="spot-lat-${idx}" data-spot-idx="${idx}" data-field="lat">
        </div>
        <div class="field">
          <label>経度（lng）</label>
          <input type="number" step="0.00001" value="${spot.lng}" id="spot-lng-${idx}" data-spot-idx="${idx}" data-field="lng">
        </div>
        <div class="field">
          <label>紐づけるクイズ</label>
          <select data-spot-idx="${idx}" data-field="quizId">
            ${quizIds.map((qid) => {
              const qObj = editData.quizzes[qid];
              const label = qObj.title || `${qid}（${qObj.category || ""}）`;
              return `<option value="${qid}" ${spot.quizId === qid ? "selected" : ""}>${escapeHtml(label)}</option>`;
            }).join("")}
          </select>
        </div>
        <div class="field">
          <label>ヒント写真パス（例: photos/arena.jpg）</label>
          <input type="text" value="${escapeAttr(spot.hintImage && !spot.hintImage.startsWith("data:") ? spot.hintImage : "")}" placeholder="${spot.hintImage && spot.hintImage.startsWith("data:") ? "アップロード済み画像を使用中" : "photos/arena.jpg"}" data-spot-idx="${idx}" data-field="hintImage">
        </div>
      </div>
      <div class="field">
        <label>または写真ファイルを直接選択（自動で軽くリサイズして保存）</label>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <input type="file" accept="image/*" data-spot-file="${idx}" style="font-size:12px;">
          ${spot.hintImage ? `<button type="button" class="btn btn-light" data-clear-img="${idx}">写真クリア</button>` : ""}
        </div>
        ${
          spot.hintImage
            ? `<div style="margin-top:8px;"><img src="${escapeAttr(spot.hintImage)}" alt="プレビュー" style="max-width:220px;max-height:130px;object-fit:cover;border:1px solid #e5e7eb;border-radius:6px;"></div>`
            : ""
        }
      </div>
      <div class="field">
        <label>場所のヒント文</label>
        <input type="text" value="${escapeAttr(spot.hintText || "")}" data-spot-idx="${idx}" data-field="hintText">
      </div>
      <div class="field">
        <label>このスポットを割り当てるチーム</label>
        <div class="check-row">
          ${editData.teams
            .map(
              (t) => `
            <label class="check-chip">
              <input type="checkbox" data-spot-team="${idx}" value="${t.id}" ${(spot.assignedTeams || []).includes(t.id) ? "checked" : ""}>
              ${escapeHtml(t.name)}
            </label>`
            )
            .join("")}
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll("[data-spot-idx]").forEach((el) => {
    el.addEventListener("input", () => {
      const idx = Number(el.dataset.spotIdx);
      const field = el.dataset.field;
      if (field === "points" || field === "lat" || field === "lng") {
        editData.spots[idx][field] = parseFloat(el.value) || 0;
      } else {
        editData.spots[idx][field] = el.value;
      }
      if (field === "lat" || field === "lng") {
        const gmapsEl = document.getElementById(`spot-gmaps-${idx}`);
        if (gmapsEl) {
          gmapsEl.href = `https://www.google.com/maps?q=${editData.spots[idx].lat},${editData.spots[idx].lng}`;
        }
      }
      if (adminMap && (field === "lat" || field === "lng" || field === "name")) {
        renderAdminMarkers();
      }
    });
  });

  // 写真ファイル選択（最大幅800pxに自動リサイズしてData URL化）
  container.querySelectorAll("[data-spot-file]").forEach((input) => {
    input.addEventListener("change", (e) => {
      const idx = Number(input.dataset.spotFile);
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 800;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          editData.spots[idx].hintImage = canvas.toDataURL("image/jpeg", 0.75);
          renderSpots();
          showToast("写真を読み込みました（「このブラウザに保存」を忘れずに！）");
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  });

  container.querySelectorAll("[data-clear-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.clearImg);
      editData.spots[idx].hintImage = "";
      renderSpots();
      showToast("写真をクリアしました");
    });
  });

  container.querySelectorAll("[data-gps-spot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.gpsSpot);
      if (!navigator.geolocation) {
        showToast("この端末では位置情報を取得できません");
        return;
      }
      const orig = btn.textContent;
      btn.disabled = true;
      btn.textContent = "取得中…";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          editData.spots[idx].lat = lat;
          editData.spots[idx].lng = lng;
          const latEl = document.getElementById(`spot-lat-${idx}`);
          const lngEl = document.getElementById(`spot-lng-${idx}`);
          if (latEl) latEl.value = lat;
          if (lngEl) lngEl.value = lng;
          const gmapsEl = document.getElementById(`spot-gmaps-${idx}`);
          if (gmapsEl) gmapsEl.href = `https://www.google.com/maps?q=${lat},${lng}`;
          if (adminMap) {
            renderAdminMarkers();
            adminMap.setView([lat, lng], 18);
          }
          btn.disabled = false;
          btn.textContent = orig;
          showToast(`現在地をセットしました（精度 ±${Math.round(pos.coords.accuracy)}m）。最後に「全員に即時反映」を押してね`);
        },
        () => {
          btn.disabled = false;
          btn.textContent = orig;
          showToast("現在地を取得できませんでした（位置情報の許可を確認してね）");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  });

  container.querySelectorAll("[data-del-spot]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.delSpot);
      const target = editData.spots[idx];
      if (!target) return;
      if (!confirm(`「${target.name}」を削除しますか？`)) return;
      editData.spots.splice(idx, 1);
      renderSpots();
      if (adminMap) renderAdminMarkers();
      showToast("スポットを削除しました");
    });
  });

  container.querySelectorAll("[data-spot-team]").forEach((cb) => {
    cb.addEventListener("change", () => {
      const idx = Number(cb.dataset.spotTeam);
      const teamId = cb.value;
      const set = new Set(editData.spots[idx].assignedTeams || []);
      if (cb.checked) set.add(teamId);
      else set.delete(teamId);
      editData.spots[idx].assignedTeams = Array.from(set);
    });
  });
}

function fmtTimePreview(val, unit) {
  if (unit !== "時") return "";
  const num = parseFloat(val);
  if (Number.isNaN(num)) return "";
  const h = Math.floor(num);
  const m = Math.round((num - h) * 60);
  return `（表示: ${h}:${String(m).padStart(2, "0")}）`;
}

function refreshNewQuizSpotOptions() {
  const sel = document.getElementById("new-quiz-spot");
  if (!sel) return;
  const currentVal = sel.value;
  sel.innerHTML = `<option value="">あとでスポットに紐づける</option>` +
    editData.spots.map((s, idx) => `<option value="${s.id}">${idx + 1}. ${escapeHtml(s.name)}</option>`).join("");
  if (currentVal && editData.spots.some((s) => s.id === currentVal)) {
    sel.value = currentVal;
  }
}

function renderQuizzes() {
  refreshNewQuizSpotOptions();
  const container = document.getElementById("quizzes-container");
  container.innerHTML = "";

  Object.entries(editData.quizzes).forEach(([qid, q]) => {
    const card = document.createElement("div");
    card.className = "card";
    card.id = `quiz-card-${qid}`;
    const displayName = q.title || q.category || qid;
    const linkedSpots = editData.spots.filter((s) => s.quizId === qid).map((s) => s.name);
    let extra = "";

    if (q.type === "estimate") {
      extra = `
        <div class="grid-2">
          <div class="field">
            <label>実際の正解値（actualValue）<span id="q-preview-${qid}" style="color:#2563eb;margin-left:6px;">${fmtTimePreview(q.actualValue, q.unit)}</span></label>
            <input type="number" step="0.1" value="${q.actualValue}" data-qid="${qid}" data-qfield="actualValue">
          </div>
          <div class="field">
            <label>単位（例: 時 / ％ / cm）</label>
            <input type="text" value="${escapeAttr(q.unit || "")}" data-qid="${qid}" data-qfield="unit">
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>最小値 / 最大値（例: 0〜100）</label>
            <div style="display:flex;gap:6px;">
              <input type="number" step="0.5" value="${q.min ?? 0}" data-qid="${qid}" data-qfield="min">
              <input type="number" step="0.5" value="${q.max ?? 100}" data-qid="${qid}" data-qfield="max">
            </div>
          </div>
          <div class="field">
            <label>刻み幅（step） / 初期値</label>
            <div style="display:flex;gap:6px;">
              <input type="number" step="0.1" value="${q.step ?? 1}" data-qid="${qid}" data-qfield="step">
              <input type="number" step="0.5" value="${q.defaultValue ?? 50}" data-qid="${qid}" data-qfield="defaultValue">
            </div>
          </div>
        </div>`;
    } else if (q.type === "choice") {
      extra = `
        <div class="field">
          <label>正解のメンバー名（自チームにいれば自動除外）</label>
          <input type="text" value="${escapeAttr(q.answerMember || "")}" data-qid="${qid}" data-qfield="answerMember">
        </div>
        <div class="field">
          <label>4択の選択肢（改行またはカンマ区切り）</label>
          <textarea data-qid="${qid}" data-qfield="options">${escapeHtml((q.options || []).join("\n"))}</textarea>
        </div>`;
    } else if (q.type === "multi") {
      extra = `
        <div class="field">
          <label>正解の2つ（改行またはカンマ区切り）</label>
          <textarea data-qid="${qid}" data-qfield="answerMembers">${escapeHtml((q.answerMembers || []).join("\n"))}</textarea>
        </div>
        <div class="field">
          <label>選択肢（改行またはカンマ区切り）</label>
          <textarea data-qid="${qid}" data-qfield="options">${escapeHtml((q.options || []).join("\n"))}</textarea>
        </div>`;
    } else if (q.type === "order") {
      extra = `
        <div class="field">
          <label>正しい順番（上から1番目・改行またはカンマ区切り）</label>
          <textarea data-qid="${qid}" data-qfield="correctOrder">${escapeHtml((q.correctOrder || []).join("\n"))}</textarea>
        </div>`;
    }

    card.innerHTML = `
      <h3>
        <span id="q-head-${qid}">${escapeHtml(displayName)}（<code>${qid}</code> / ${q.type}）</span>
        <button type="button" class="btn btn-danger" data-del-quiz="${qid}">削除</button>
      </h3>
      <div style="font-size:12px;color:#6b7280;margin:-6px 0 10px;">
        紐づけ中スポット：${linkedSpots.length ? escapeHtml(linkedSpots.join("・")) : "なし"}
      </div>
      <div class="grid-2">
        <div class="field">
          <label>クイズ名（管理・選択用の名前）</label>
          <input type="text" value="${escapeAttr(q.title || "")}" placeholder="${escapeAttr(q.category || qid)}" data-qid="${qid}" data-qfield="title">
        </div>
        <div class="field">
          <label>カテゴリ（アプリ内のバッジ表示）</label>
          <input type="text" value="${escapeAttr(q.category || "")}" data-qid="${qid}" data-qfield="category">
        </div>
      </div>
      <div class="field">
        <label>問題文</label>
        <textarea data-qid="${qid}" data-qfield="question">${escapeHtml(q.question || "")}</textarea>
      </div>
      ${extra}
      <div class="field">
        <label>解説・補足メモ（回答後に表示）</label>
        <input type="text" value="${escapeAttr(q.comment || "")}" data-qid="${qid}" data-qfield="comment">
      </div>
    `;
    container.appendChild(card);
  });

  container.querySelectorAll("[data-qid]").forEach((el) => {
    el.addEventListener("input", () => {
      const qid = el.dataset.qid;
      const field = el.dataset.qfield;
      if (["actualValue", "min", "max", "step", "defaultValue"].includes(field)) {
        editData.quizzes[qid][field] = parseFloat(el.value) || 0;
      } else if (field === "options" || field === "answerMembers" || field === "correctOrder") {
        editData.quizzes[qid][field] = el.value
          .split(/[\n,、]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        editData.quizzes[qid][field] = el.value;
      }
      if (field === "title" || field === "category") {
        const q = editData.quizzes[qid];
        const head = document.getElementById(`q-head-${qid}`);
        if (head) head.innerHTML = `${escapeHtml(q.title || q.category || qid)}（<code>${qid}</code> / ${q.type}）`;
        renderSpots();
      }
      if (field === "actualValue" || field === "unit") {
        const q = editData.quizzes[qid];
        const prev = document.getElementById(`q-preview-${qid}`);
        if (prev) prev.textContent = fmtTimePreview(q.actualValue, q.unit);
      }
    });
  });

  container.querySelectorAll("[data-del-quiz]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const qid = btn.dataset.delQuiz;
      const q = editData.quizzes[qid];
      if (!q) return;
      if (!confirm(`クイズ「${q.title || q.category || qid}」を削除しますか？`)) return;
      delete editData.quizzes[qid];
      editData.spots.forEach((s) => {
        if (s.quizId === qid) s.quizId = "";
      });
      renderQuizzes();
      renderSpots();
      showToast("クイズを削除しました");
    });
  });
}

let adminBaseLayer = null;

function initAdminMap() {
  if (adminMap) {
    renderAdminMarkers();
    return;
  }
  adminMap = L.map("admin-map").setView(editData.config.mapCenter, editData.config.mapZoom || 16);
  // 運営ページはデフォルトを航空写真（建物・芝生・トラックが一目でわかる）にする
  setAdminBaseLayer("gsi_photo");

  document.querySelectorAll("[data-admin-layer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setAdminBaseLayer(btn.dataset.adminLayer);
    });
  });

  adminMarkerLayer = L.layerGroup().addTo(adminMap);
  renderAdminMarkers();
}

function setAdminBaseLayer(type) {
  if (!adminMap) return;
  if (adminBaseLayer) {
    adminMap.removeLayer(adminBaseLayer);
  }
  adminBaseLayer = L.tileLayer(getTileUrl(type), {
    maxZoom: 18,
    attribution: getTileAttribution(type),
  }).addTo(adminMap);

  document.querySelectorAll("[data-admin-layer]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.adminLayer === type);
  });
}

function renderAdminMarkers() {
  if (!adminMarkerLayer) return;
  adminMarkerLayer.clearLayers();
  editData.spots.forEach((spot, idx) => {
    const marker = L.marker([spot.lat, spot.lng], { draggable: true }).bindTooltip(
      `${idx + 1}. ${spot.name}`,
      { permanent: true, direction: "top", offset: [0, -28], className: "admin-pin-label" }
    );
    marker.on("click", () => {
      const card = document.getElementById(`spot-card-${idx}`);
      if (card) {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        card.classList.add("highlight");
        setTimeout(() => card.classList.remove("highlight"), 1500);
      }
    });
    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      spot.lat = Number(pos.lat.toFixed(6));
      spot.lng = Number(pos.lng.toFixed(6));
      const latEl = document.getElementById(`spot-lat-${idx}`);
      const lngEl = document.getElementById(`spot-lng-${idx}`);
      if (latEl) latEl.value = spot.lat;
      if (lngEl) lngEl.value = spot.lng;
      showToast(`${spot.name} の座標を更新しました`);
    });
    marker.addTo(adminMarkerLayer);
  });
}

function getTileUrl(type) {
  if (type === "gsi_photo") return "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg";
  if (type === "gsi_std") return "https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png";
  if (type === "osm") return "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  return "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png";
}

function getTileAttribution(type) {
  if (type === "osm") return "&copy; OpenStreetMap";
  return '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>';
}

function bindActions() {
  document.getElementById("add-team-btn").addEventListener("click", () => {
    const nextNum = editData.teams.length + 1;
    const newId = `team-${Date.now().toString(36)}`;
    editData.teams.push({
      id: newId,
      name: `チーム${nextNum}`,
      color: "#0ea5e9",
      members: [`メンバー${nextNum}-1`, `メンバー${nextNum}-2`],
    });
    renderTeams();
    renderSpots();
    showToast("チームを追加しました");
  });

  document.getElementById("add-spot-btn").addEventListener("click", () => {
    const nextNum = editData.spots.length + 1;
    const newId = `spot-${Date.now().toString(36)}`;
    const center = adminMap ? adminMap.getCenter() : { lat: editData.config.mapCenter[0], lng: editData.config.mapCenter[1] };
    const defaultQuizId = Object.keys(editData.quizzes)[0] || "";
    editData.spots.push({
      id: newId,
      name: `新しいスポット ${nextNum}`,
      lat: Number(center.lat.toFixed(6)),
      lng: Number(center.lng.toFixed(6)),
      hintText: "",
      hintImage: "",
      points: 20,
      assignedTeams: editData.teams.map((t) => t.id),
      quizId: defaultQuizId,
    });
    renderSpots();
    if (adminMap) renderAdminMarkers();
    const newIdx = editData.spots.length - 1;
    const card = document.getElementById(`spot-card-${newIdx}`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("highlight");
      setTimeout(() => card.classList.remove("highlight"), 1500);
    }
    showToast("スポットを追加しました（ピンをドラッグして調整できます）");
  });

  document.getElementById("add-quiz-btn").addEventListener("click", () => {
    const titleEl = document.getElementById("new-quiz-title");
    const typeEl = document.getElementById("new-quiz-type");
    const spotEl = document.getElementById("new-quiz-spot");

    const title = titleEl.value.trim() || `新しいクイズ ${Object.keys(editData.quizzes).length + 1}`;
    const type = typeEl.value;
    const spotId = spotEl.value;
    const newQid = `q-${Date.now().toString(36)}`;

    let newQuiz = {
      title,
      type,
      category: title,
      question: "ここに問題文を入力してください",
      comment: "",
    };

    if (type === "choice") {
      newQuiz.answerMember = "選択肢1";
      newQuiz.options = ["選択肢1", "選択肢2", "選択肢3", "選択肢4"];
    } else if (type === "multi") {
      newQuiz.answerMembers = ["選択肢1", "選択肢2"];
      newQuiz.options = ["選択肢1", "選択肢2", "選択肢3", "選択肢4"];
    } else if (type === "order") {
      newQuiz.correctOrder = ["1番目", "2番目", "3番目", "4番目"];
    } else if (type === "estimate") {
      newQuiz.unit = "％";
      newQuiz.min = 0;
      newQuiz.max = 100;
      newQuiz.step = 5;
      newQuiz.defaultValue = 50;
      newQuiz.actualValue = 50;
      newQuiz.maxErrorForScore = 50;
    }

    editData.quizzes[newQid] = newQuiz;
    if (spotId) {
      const spot = editData.spots.find((s) => s.id === spotId);
      if (spot) spot.quizId = newQid;
    }

    titleEl.value = "";
    renderQuizzes();
    renderSpots();
    const card = document.getElementById(`quiz-card-${newQid}`);
    if (card) {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("highlight");
      setTimeout(() => card.classList.remove("highlight"), 1500);
    }
    showToast(`クイズ「${title}」を追加しました`);
  });

  document.getElementById("save-local-btn").addEventListener("click", () => {
    syncSettingsFromDOM();
    localStorage.setItem(CONFIG_OVERRIDE_KEY, JSON.stringify(editData));
    showToast("このブラウザに保存しました！アプリを開くと反映されます");
  });

  document.getElementById("download-data-btn").addEventListener("click", () => {
    syncSettingsFromDOM();
    const content = `// 開発者・運営ページ（admin.html）から書き出したデータ\n\nconst APP_CONFIG = ${JSON.stringify(
      editData.config,
      null,
      2
    )};\n\nconst TEAMS = ${JSON.stringify(editData.teams, null, 2)};\n\nconst SPOTS = ${JSON.stringify(
      editData.spots,
      null,
      2
    )};\n\nconst QUIZZES = ${JSON.stringify(editData.quizzes, null, 2)};\n`;

    const blob = new Blob([content], { type: "text/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "data.js";
    a.click();
    URL.revokeObjectURL(url);
    showToast("data.js をダウンロードしました");
  });

  document.getElementById("reset-default-btn").addEventListener("click", () => {
    if (!confirm("このブラウザに保存した編集内容を消して、data.js の初期状態に戻しますか？")) return;
    localStorage.removeItem(CONFIG_OVERRIDE_KEY);
    editData = {
      config: structuredClone(APP_CONFIG),
      teams: structuredClone(TEAMS),
      spots: structuredClone(SPOTS),
      quizzes: structuredClone(QUIZZES),
    };
    renderAll();
    showToast("初期状態に戻しました");
  });

  const refreshBtn = document.getElementById("logs-refresh-btn");
  if (refreshBtn) refreshBtn.addEventListener("click", fetchSheetLogs);

  const autoCb = document.getElementById("logs-auto-refresh");
  if (autoCb) {
    autoCb.addEventListener("change", () => {
      if (logsAutoTimer) {
        clearInterval(logsAutoTimer);
        logsAutoTimer = null;
      }
      if (autoCb.checked) {
        fetchSheetLogs();
        logsAutoTimer = setInterval(fetchSheetLogs, 10000);
      }
    });
  }

  const copyGasBtn = document.getElementById("copy-gas-btn");
  if (copyGasBtn) {
    copyGasBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(GAS_TEMPLATE)
        .then(() => showToast("GASコードをコピーしました"))
        .catch(() => prompt("下のコードをコピーしてください", GAS_TEMPLATE));
    });
  }

  const ctrlStartBtn = document.getElementById("ctrl-start-btn");
  if (ctrlStartBtn) ctrlStartBtn.addEventListener("click", () => sendControlAction("start"));
  const ctrlStopBtn = document.getElementById("ctrl-stop-btn");
  if (ctrlStopBtn) ctrlStopBtn.addEventListener("click", () => sendControlAction("stop"));
  const ctrlResetBtn = document.getElementById("ctrl-reset-btn");
  if (ctrlResetBtn) ctrlResetBtn.addEventListener("click", () => sendControlAction("reset"));
  const ctrlShowRankBtn = document.getElementById("ctrl-show-rank-btn");
  if (ctrlShowRankBtn) ctrlShowRankBtn.addEventListener("click", () => sendControlAction("show_ranking"));
  const ctrlHideRankBtn = document.getElementById("ctrl-hide-rank-btn");
  if (ctrlHideRankBtn) ctrlHideRankBtn.addEventListener("click", () => sendControlAction("hide_ranking"));
  const ctrlFullResetBtn = document.getElementById("ctrl-full-reset-btn");
  const fullResetInput = document.getElementById("full-reset-confirm-input");
  if (fullResetInput && ctrlFullResetBtn) {
    fullResetInput.addEventListener("input", () => {
      ctrlFullResetBtn.disabled = fullResetInput.value.trim() !== "リセット";
    });
  }
  if (ctrlFullResetBtn) ctrlFullResetBtn.addEventListener("click", () => sendControlAction("full_reset"));
  const overrideLock = document.getElementById("ctrl-override-lock");
  if (overrideLock) {
    overrideLock.addEventListener("change", () => updateControlBadge(lastControlState));
  }
  const helpTeamSel = document.getElementById("help-team-select");
  if (helpTeamSel) helpTeamSel.addEventListener("change", updateHelpSpotOptions);
  const helpUnlockBtn = document.getElementById("help-unlock-btn");
  if (helpUnlockBtn) helpUnlockBtn.addEventListener("click", sendUnlockSpot);
  const awardPtsBtn = document.getElementById("award-pts-btn");
  if (awardPtsBtn) awardPtsBtn.addEventListener("click", sendManualScore);
  const pushLiveBtn = document.getElementById("push-live-config-btn");
  if (pushLiveBtn) pushLiveBtn.addEventListener("click", pushLiveConfigToGas);
  const pushLiveSpotsBtn = document.getElementById("push-live-spots-btn");
  if (pushLiveSpotsBtn) pushLiveSpotsBtn.addEventListener("click", pushLiveConfigToGas);
  setTimeout(() => {
    if ((editData.config.sheetWebhookUrl || "").trim()) fetchSheetLogs();
  }, 250);

  const allOnBtn = document.getElementById("assign-all-on-btn");
  if (allOnBtn) {
    allOnBtn.addEventListener("click", () => {
      document.querySelectorAll("[data-assign-quiz]").forEach((cb) => (cb.checked = true));
    });
  }
  const allOffBtn = document.getElementById("assign-all-off-btn");
  if (allOffBtn) {
    allOffBtn.addEventListener("click", () => {
      document.querySelectorAll("[data-assign-quiz]").forEach((cb) => (cb.checked = false));
    });
  }
  const runRandBtn = document.getElementById("run-random-assign-btn");
  if (runRandBtn) runRandBtn.addEventListener("click", runRandomAssign);

  const clearRandBtn = document.getElementById("clear-random-assign-btn");
  if (clearRandBtn) {
    clearRandBtn.addEventListener("click", () => {
      if (!confirm("ランダム割当をクリアして通常設定に戻しますか？")) return;
      editData.config.teamAssignments = {};
      renderAssignPreview();
      showToast("ランダム割当をクリアしました");
    });
  }
}

function renderAssignMatrix() {
  const container = document.getElementById("assign-matrix");
  if (!container) return;
  const qEntries = Object.entries(editData.quizzes);
  if (qEntries.length === 0 || editData.teams.length === 0) {
    container.innerHTML = `<p style="margin:0;font-size:13px;color:#6b7280;">先に「① 場所指定」「② クイズ作成」「チーム設定」を登録してください。</p>`;
    return;
  }
  const cur = editData.config.teamAssignments || {};
  const hasSaved = Object.keys(cur).length > 0;
  const isChecked = (qid, tid) => {
    if (hasSaved && Array.isArray(cur[tid])) {
      return cur[tid].some((item) => item.quizId === qid);
    }
    return true;
  };
  const tableStyle = "width:100%;border-collapse:collapse;font-size:13px;";
  const thStyle = "text-align:center;padding:8px;border-bottom:2px solid #e5e7eb;background:#f9fafb;white-space:nowrap;";
  const tdStyle = "text-align:center;padding:8px;border-bottom:1px solid #e5e7eb;";
  container.innerHTML = `
    <table style="${tableStyle}">
      <thead>
        <tr>
          <th style="${thStyle}text-align:left;">クイズ</th>
          ${editData.teams.map((t) => `<th style="${thStyle}">${escapeHtml(t.name)}</th>`).join("")}
        </tr>
      </thead>
      <tbody>
        ${qEntries
          .map(
            ([qid, q]) => `
          <tr>
            <td style="${tdStyle}text-align:left;"><strong>${escapeHtml(q.title || q.category || qid)}</strong><div style="font-size:11px;color:#6b7280;">${escapeHtml(q.type || "")}</div></td>
            ${editData.teams
              .map(
                (t) => `
              <td style="${tdStyle}">
                <input type="checkbox" data-assign-quiz="${escapeAttr(qid)}" data-assign-team="${escapeAttr(t.id)}" ${isChecked(qid, t.id) ? "checked" : ""} style="width:18px;height:18px;cursor:pointer;">
              </td>`
              )
              .join("")}
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function calcSpotDistMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function runRandomAssign() {
  if (editData.spots.length === 0) {
    showToast("先に「① 場所指定」でスポットを1つ以上登録してください");
    return;
  }
  // チェック状態を取得 { teamId: [quizId, ...] }
  const wantedByTeam = {};
  editData.teams.forEach((t) => (wantedByTeam[t.id] = []));
  document.querySelectorAll("[data-assign-quiz]").forEach((cb) => {
    if (cb.checked) {
      const tid = cb.dataset.assignTeam;
      const qid = cb.dataset.assignQuiz;
      if (wantedByTeam[tid]) wantedByTeam[tid].push(qid);
    }
  });

  const mp = (editData.config && editData.config.meetingPoint) || null;
  const isNearForPhoto = (spot) => {
    if (/動物園/.test(spot.name || "")) return false;
    if (!mp || typeof mp.lat !== "number" || typeof mp.lng !== "number") return true;
    return calcSpotDistMeters(mp.lat, mp.lng, spot.lat, spot.lng) <= 600;
  };

  // なるべく他チームとスポットが被らないよう、使用回数が最小のスポットからランダム選択
  // 1スポット1問を厳守（スポット数を超えたクイズは割り当てない）
  const spotUseCount = {};
  editData.spots.forEach((s) => (spotUseCount[s.id] = 0));
  const result = {};
  const teamOrder = shuffleArray(editData.teams);
  let skippedTotal = 0;

  teamOrder.forEach((team) => {
    const rawIds = wantedByTeam[team.id] || [];
    // 写真ミッション・ラッキーを先に確保して、上限で落ちないようにする
    const priorityIds = shuffleArray(
      rawIds.filter((qid) => {
        const type = editData.quizzes[qid] && editData.quizzes[qid].type;
        return type === "photo" || type === "lucky";
      })
    );
    const normalIds = shuffleArray(
      rawIds.filter((qid) => {
        const type = editData.quizzes[qid] && editData.quizzes[qid].type;
        return type !== "photo" && type !== "lucky";
      })
    );
    const qIds = [...priorityIds, ...normalIds];

    const usedByThisTeam = new Set();
    result[team.id] = [];

    qIds.forEach((qid) => {
      let candidates = editData.spots.filter((s) => !usedByThisTeam.has(s.id));
      if (candidates.length === 0) {
        skippedTotal++;
        return;
      }
      const q = editData.quizzes[qid] || {};
      if (q.type === "photo") {
        const nearCandidates = candidates.filter(isNearForPhoto);
        if (nearCandidates.length > 0) candidates = nearCandidates;
      }
      const minUse = Math.min(...candidates.map((s) => spotUseCount[s.id] || 0));
      const best = candidates.filter((s) => (spotUseCount[s.id] || 0) === minUse);
      const chosen = best[Math.floor(Math.random() * best.length)];
      usedByThisTeam.add(chosen.id);
      spotUseCount[chosen.id] = (spotUseCount[chosen.id] || 0) + 1;
      result[team.id].push({ spotId: chosen.id, quizId: qid });
    });
  });

  editData.config.teamAssignments = result;
  if (skippedTotal > 0) {
    showToast(`1スポット1問で割当完了（上限超えの計${skippedTotal}件はスキップ）`);
  }

  // スポット側のassignedTeamsも見やすいように同期
  editData.spots.forEach((s) => {
    s.assignedTeams = editData.teams
      .filter((t) => (result[t.id] || []).some((item) => item.spotId === s.id))
      .map((t) => t.id);
  });

  renderAssignPreview();
  showToast("ランダム紐付け完了！（「このブラウザに保存」または「data.js をダウンロード」で反映）");
}

function renderAssignPreview() {
  const container = document.getElementById("assign-preview");
  if (!container) return;
  const assign = editData.config.teamAssignments || {};
  const teamIds = Object.keys(assign).filter((tid) => Array.isArray(assign[tid]) && assign[tid].length > 0);
  if (teamIds.length === 0) {
    container.innerHTML = `<p style="margin:0;font-size:13px;color:#6b7280;">まだランダム紐付けは実行されていません（現在は「① 場所指定」の通常設定を使用中）。</p>`;
    return;
  }

  const spotUse = {};
  teamIds.forEach((tid) => {
    assign[tid].forEach((item) => {
      spotUse[item.spotId] = (spotUse[item.spotId] || 0) + 1;
    });
  });
  const maxOverlap = Math.max(0, ...Object.values(spotUse));
  const overlapNote = `<p style="margin:0 0 10px;font-size:12px;color:#374151;">各スポットの最大チーム重複数：<strong>${maxOverlap} チーム</strong></p>`;

  const tableStyle = "width:100%;border-collapse:collapse;font-size:13px;";
  const thStyle = "text-align:left;padding:8px;border-bottom:2px solid #e5e7eb;background:#f9fafb;white-space:nowrap;";
  const tdStyle = "padding:8px;border-bottom:1px solid #e5e7eb;vertical-align:top;";
  container.innerHTML = overlapNote + `
    <table style="${tableStyle}">
      <thead>
        <tr>
          <th style="${thStyle}">チーム</th>
          <th style="${thStyle}">割り当て（場所 → クイズ）</th>
        </tr>
      </thead>
      <tbody>
        ${editData.teams
          .map((t) => {
            const items = assign[t.id] || [];
            const desc = items
              .map((it) => {
                const s = editData.spots.find((sp) => sp.id === it.spotId);
                const q = editData.quizzes[it.quizId];
                const cnt = spotUse[it.spotId] || 1;
                const badge = cnt > 1 ? ` <span style="font-size:11px;color:#b45309;">(${cnt}チーム)</span>` : "";
                return `・<strong>${escapeHtml(s ? s.name : it.spotId)}</strong>${badge} → ${escapeHtml(q ? q.title || q.category || it.quizId : it.quizId)}`;
              })
              .join("<br>");
            return `
          <tr>
            <td style="${tdStyle}white-space:nowrap;"><strong>${escapeHtml(t.name)}</strong><div style="font-size:11px;color:#6b7280;">${items.length}問</div></td>
            <td style="${tdStyle}">${desc || '<span style="color:#9ca3af;">割り当てなし</span>'}</td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

let logsAutoTimer = null;

const GAS_TEMPLATE = `const SHEET_NAME = "回答ログ";
const CTRL_SHEET_NAME = "制御";
const HEADERS = ["時刻", "チームID", "チーム名", "スポットID", "スポット名", "クイズID", "クイズ名", "回答内容", "獲得PT", "合計PT", "判定"];

function getOrCreateSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function getControlSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CTRL_SHEET_NAME);
  const ctrlHeaders = ["status", "startedAt", "endsAt", "showRanking", "resetId", "revealCount", "unlocksJson"];
  if (!sheet) {
    sheet = ss.insertSheet(CTRL_SHEET_NAME);
    sheet.appendRow(ctrlHeaders);
    sheet.appendRow(["waiting", "", "", false, "", 0, "[]"]);
  } else if (sheet.getLastColumn() < ctrlHeaders.length || !sheet.getRange(1, 7).getValue()) {
    sheet.getRange(1, 1, 1, ctrlHeaders.length).setValues([ctrlHeaders]);
  }
  return sheet;
}

function readControl() {
  const sheet = getControlSheet();
  const row = sheet.getRange(2, 1, 1, 7).getValues()[0];
  let unlocks = [];
  try {
    const parsed = JSON.parse(String(row[6] || "[]"));
    if (Array.isArray(parsed)) unlocks = parsed;
  } catch (e) {}
  return {
    status: String(row[0] || "waiting"),
    startedAt: row[1] ? Number(row[1]) : null,
    endsAt: row[2] ? Number(row[2]) : null,
    showRanking: row[3] === true || row[3] === "true" || row[3] === 1 || row[3] === "1",
    resetId: String(row[4] || ""),
    revealCount: Number(row[5]) || 0,
    unlocks
  };
}

function writeControl(status, startedAt, endsAt, showRanking, resetId, revealCount, unlocks) {
  const sheet = getControlSheet();
  sheet.getRange(2, 1, 1, 7).setValues([[status, startedAt || "", endsAt || "", Boolean(showRanking), resetId || "", Number(revealCount) || 0, JSON.stringify(Array.isArray(unlocks) ? unlocks : [])]]);
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.action === "start") {
      const cur = readControl();
      const now = Date.now();
      const mins = Math.max(1, Number(data.durationMinutes) || 30);
      writeControl("running", now, now + mins * 60 * 1000, false, cur.resetId, 0, cur.unlocks);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "stop") {
      const cur = readControl();
      writeControl("ended", cur.startedAt, Date.now(), cur.showRanking, cur.resetId, cur.revealCount, cur.unlocks);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "reset") {
      const cur = readControl();
      writeControl("waiting", "", "", false, cur.resetId, 0, []);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "full_reset") {
      const logSheet = getOrCreateSheet();
      const lastRow = logSheet.getLastRow();
      if (lastRow > 1) {
        logSheet.getRange(2, 1, lastRow - 1, logSheet.getLastColumn()).clearContent();
      }
      writeControl("waiting", "", "", false, String(Date.now()), 0, []);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "show_ranking") {
      const cur = readControl();
      writeControl(cur.status, cur.startedAt, cur.endsAt, true, cur.resetId, 0, cur.unlocks);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "hide_ranking") {
      const cur = readControl();
      writeControl(cur.status, cur.startedAt, cur.endsAt, false, cur.resetId, 0, cur.unlocks);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "set_reveal") {
      const cur = readControl();
      writeControl(cur.status, cur.startedAt, cur.endsAt, cur.showRanking, cur.resetId, Number(data.revealCount) || 0, cur.unlocks);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "unlock_spot") {
      const cur = readControl();
      const next = Array.isArray(cur.unlocks) ? cur.unlocks.slice() : [];
      const tid = String(data.teamId || "");
      const sid = String(data.spotId || "");
      if (tid && sid && !next.some(function(u) { return u.teamId === tid && u.spotId === sid; })) {
        next.push({ teamId: tid, spotId: sid, at: Date.now() });
      }
      writeControl(cur.status, cur.startedAt, cur.endsAt, cur.showRanking, cur.resetId, cur.revealCount, next);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, control: readControl() }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (data.action === "save_live_config") {
      const cfgSheet = getConfigSheet();
      const ver = String(Date.now());
      cfgSheet.getRange(2, 1, 1, 2).setValues([[JSON.stringify(data.liveConfig || {}), ver]]);
      return ContentService.createTextOutput(JSON.stringify({ ok: true, liveConfigVersion: ver }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ctrl = readControl();
    const outOfTime = (data.requireAdminStart && (ctrl.status !== "running" || (ctrl.endsAt && Date.now() > ctrl.endsAt)));
    const earned = outOfTime ? 0 : (Number(data.earned) || 0);
    const resultLabel = outOfTime ? "OUT_OF_TIME" : (data.result || "");

    const sheet = getOrCreateSheet();
    sheet.appendRow([
      data.timestamp || new Date().toISOString(),
      data.teamId || "",
      data.teamName || "",
      data.spotId || "",
      data.spotName || "",
      data.quizId || "",
      data.quizTitle || "",
      outOfTime ? "【時間外】" + (data.detail || "") : (data.detail || ""),
      earned,
      Number(data.totalScore) || 0,
      resultLabel
    ]);
    return ContentService.createTextOutput(JSON.stringify({ ok: true, outOfTime }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getConfigSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("設定");
  if (!sheet) {
    sheet = ss.insertSheet("設定");
    sheet.appendRow(["liveConfigJson", "updatedAt"]);
    sheet.appendRow(["{}", ""]);
  }
  return sheet;
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || "list";
  const control = readControl();
  const cfgSheet = getConfigSheet();
  const cfgRow = cfgSheet.getRange(2, 1, 1, 2).getValues()[0];
  const liveConfigVersion = String(cfgRow[1] || "");
  if (action === "config") {
    let liveConfig = {};
    try { liveConfig = JSON.parse(String(cfgRow[0] || "{}")); } catch (err) {}
    return ContentService.createTextOutput(JSON.stringify({ ok: true, liveConfigVersion, liveConfig }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  if (action === "status") {
    return ContentService.createTextOutput(JSON.stringify({ ok: true, control, liveConfigVersion }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const sheet = getOrCreateSheet();
  const values = sheet.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[2]) continue;
    rows.push({
      timestamp: r[0],
      teamId: r[1],
      teamName: r[2],
      spotId: r[3],
      spotName: r[4],
      quizId: r[5],
      quizTitle: r[6],
      detail: r[7],
      earned: Number(r[8]) || 0,
      totalScore: Number(r[9]) || 0,
      result: r[10]
    });
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, control, liveConfigVersion, rows }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function renderGasCodePreview() {
  const el = document.getElementById("gas-code-preview");
  if (el) el.textContent = GAS_TEMPLATE;
}

async function pushLiveConfigToGas() {
  syncSettingsFromDOM();
  const url = (editData.config.sheetWebhookUrl || "").trim();
  if (!url) {
    showToast("「基本設定」にGASのウェブアプリURLを設定してください");
    return;
  }
  if (!confirm("今の場所・配点・ヒント・クイズ・チーム割当を参加者全員のスマホに即時反映しますか？（※アップロードした画像ファイルは除外されます）")) return;

  const slimSpots = (editData.spots || []).map((s) => ({
    ...s,
    hintImage: s.hintImage && String(s.hintImage).startsWith("data:") ? "" : (s.hintImage || ""),
  }));
  const liveConfig = {
    config: {
      durationMinutes: editData.config.durationMinutes,
      arrivalRadiusMeters: editData.config.arrivalRadiusMeters,
      allowManualArrivalInSheet: editData.config.allowManualArrivalInSheet,
      teamAssignments: editData.config.teamAssignments || {},
    },
    teams: editData.teams || [],
    spots: slimSpots,
    quizzes: editData.quizzes || {},
  };

  const payload = JSON.stringify({ action: "save_live_config", liveConfig });
  if (payload.length > 48000) {
    showToast("データが大きすぎてスプレッドシートに収まりません（文字数を減らしてね）");
    return;
  }

  try {
    await fetch(url, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: payload,
    });
    showToast("参加者全員に反映しました！（最大4秒でスマホ側も更新されます）");
  } catch (e) {
    showToast("反映に失敗しました（通信状況を確認してね）");
  }
}

let lastControlState = null;
let adminCountdownTimer = null;

function updateAdminTimerDisplay() {
  const timerEl = document.getElementById("ctrl-timer-display");
  if (!timerEl) return;
  if (!lastControlState || lastControlState.status !== "running" || !lastControlState.endsAt) {
    timerEl.textContent = lastControlState && lastControlState.status === "ended" ? "00:00" : "--:--";
    timerEl.style.color = lastControlState && lastControlState.status === "ended" ? "#dc2626" : "#6b7280";
    return;
  }
  const sec = Math.max(0, Math.round((Number(lastControlState.endsAt) - Date.now()) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  timerEl.textContent = `${m}:${s}`;
  timerEl.style.color = sec <= 300 ? "#dc2626" : "#15803d";
}

function updateControlBadge(ctrl) {
  lastControlState = ctrl || null;
  const badge = document.getElementById("ctrl-status-badge");
  const guide = document.getElementById("ctrl-next-guide");
  const override = Boolean(document.getElementById("ctrl-override-lock")?.checked);
  const startBtn = document.getElementById("ctrl-start-btn");
  const stopBtn = document.getElementById("ctrl-stop-btn");
  const showBtn = document.getElementById("ctrl-show-rank-btn");
  const hideBtn = document.getElementById("ctrl-hide-rank-btn");

  const st = ctrl && ctrl.status ? ctrl.status : "unknown";
  const isShowing = Boolean(ctrl && ctrl.showRanking);
  const rankNote = isShowing ? " ／ 結果公開中" : " ／ 結果非公開";
  if (badge) {
    if (st === "running") {
      badge.textContent = "進行中" + rankNote;
      badge.style.background = "#16a34a";
      badge.style.color = "#fff";
    } else if (st === "ended") {
      badge.textContent = "終了" + rankNote;
      badge.style.background = "#dc2626";
      badge.style.color = "#fff";
    } else if (st === "waiting") {
      badge.textContent = "待機中" + rankNote;
      badge.style.background = "#111827";
      badge.style.color = "#fff";
    } else {
      badge.textContent = "未確認";
      badge.style.background = "#e5e7eb";
      badge.style.color = "#111827";
    }
  }
  if (guide) {
    if (isShowing) {
      guide.textContent = "いま結果を公開中です（ランキング集計から順位をめくれます）";
    } else if (st === "waiting") {
      guide.textContent = "次やること：みんな揃ったら「① スタート！」を押す";
    } else if (st === "running") {
      guide.textContent = "競技中です。終わるときは「② 強制終了」を押す";
    } else if (st === "ended") {
      guide.textContent = "次やること：準備ができたら「③ 結果をみんなに公開！」を押す";
    } else {
      guide.textContent = "右の「更新」を押して今の状態を読み込んでね";
    }
  }
  if (!override && st !== "unknown") {
    if (startBtn) startBtn.disabled = st !== "waiting";
    if (stopBtn) stopBtn.disabled = st !== "running";
    if (showBtn) showBtn.disabled = st !== "ended" || isShowing;
    if (hideBtn) hideBtn.disabled = !isShowing;
  } else {
    if (startBtn) startBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = false;
    if (showBtn) showBtn.disabled = false;
    if (hideBtn) hideBtn.disabled = false;
  }
  updateAdminTimerDisplay();
  if (!adminCountdownTimer) {
    adminCountdownTimer = setInterval(updateAdminTimerDisplay, 1000);
  }
}

async function publishNtfyControl(payload) {
  const topic = (editData.config.ntfyTopic || "").trim();
  if (!topic) {
    showToast("「基本設定」の即時同期トピック（ntfy.sh）が空欄です");
    return false;
  }
  const url = `https://ntfy.sh/${encodeURIComponent(topic)}`;
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(url, { method: "POST", body });
    if (!res.ok) {
      showToast(`即時送信エラー（${res.status}）`);
      return false;
    }
    return "ok";
  } catch (e) {
    // ブラウザのCORS制限等で応答だけ読めない場合のフォールバック送信
    try {
      await fetch(url, { method: "POST", mode: "no-cors", body });
      showToast("送信しましたが応答を確認できませんでした（通信環境を確認）");
      return "unconfirmed";
    } catch (e2) {
      showToast(`即時送信に失敗しました（${(e && e.message) || "通信エラー"}）`);
      return false;
    }
  }
}

async function sendControlAction(action) {
  syncSettingsFromDOM();
  const url = (editData.config.sheetWebhookUrl || "").trim();
  const topic = (editData.config.ntfyTopic || "").trim();
  if (!url && !topic) {
    showToast("「基本設定」でスプレッドシート連携URLまたは即時同期トピックを設定してください");
    return;
  }
  const msg = action === "start" ? "イベントを開始して参加者の地図を開きますか？"
    : action === "stop" ? "イベントを強制終了してスコア受付を停止しますか？"
    : action === "show_ranking" ? "全員のスマホに最終結果ランキングを公開しますか？"
    : action === "hide_ranking" ? "全員のスマホから結果ランキングを非表示に戻しますか？"
    : action === "full_reset" ? "スプレッドシートの回答ログを全部消し、待機中に戻し、参加者のスマホのテストスコアも自動リセットします。本当によろしいですか？"
    : "「待機中」に戻して参加者の地図を再びロックしますか？";
  if (!confirm(msg)) return;
  if (action === "full_reset") {
    try { localStorage.removeItem("ds_undokai_ranking_v1"); } catch (e) {}
  }

  const mins = Math.max(1, Number(editData.config.durationMinutes) || 30);
  const now = Date.now();
  const payload = {
    action,
    durationMinutes: mins,
    startedAt: action === "start" ? now : undefined,
    endsAt: action === "start" ? now + mins * 60 * 1000 : undefined,
    resetId: action === "full_reset" ? String(now) : undefined,
  };

  // 即時プッシュ（ntfy.sh：0.2秒前後で全端末へ届く）
  publishNtfyControl(payload);

  // スプレッドシート（GAS）にもバックアップ保存
  if (url) {
    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
      });
    } catch (e) {}
  }

  if (action === "show_ranking") {
    showToast("結果を公開しました！ランキング画面へ移動します…");
    setTimeout(() => {
      window.location.href = "ranking.html?admin=1";
    }, 600);
  } else {
    if (action === "full_reset") {
      const inp = document.getElementById("full-reset-confirm-input");
      const btn = document.getElementById("ctrl-full-reset-btn");
      if (inp) inp.value = "";
      if (btn) btn.disabled = true;
    }
    showToast("状態を送信しました（反映確認中…）");
    if (url) {
      setTimeout(fetchSheetLogs, 1500);
      setTimeout(fetchSheetLogs, 3500);
    }
  }
}

function refreshRescueSelectors() {
  const ht = document.getElementById("help-team-select");
  const at = document.getElementById("award-team-select");
  const teamOpts = editData.teams
    .map((t) => `<option value="${escapeAttr(t.id)}">${escapeHtml(t.name)}</option>`)
    .join("");
  if (ht) {
    const prevTeam = ht.value;
    ht.innerHTML = `<option value="all">全チーム</option>${teamOpts}`;
    if (prevTeam && Array.from(ht.options).some((o) => o.value === prevTeam)) {
      ht.value = prevTeam;
    }
  }
  if (at) at.innerHTML = teamOpts;
  updateHelpSpotOptions();
}

function updateHelpSpotOptions() {
  const ht = document.getElementById("help-team-select");
  const hs = document.getElementById("help-spot-select");
  if (!hs) return;
  const teamId = ht ? ht.value : "all";
  let list = editData.spots;
  if (teamId && teamId !== "all") {
    const randAssign = editData.config && editData.config.teamAssignments && editData.config.teamAssignments[teamId];
    if (Array.isArray(randAssign) && randAssign.length > 0) {
      const ids = new Set(randAssign.map((a) => a.spotId));
      const filtered = editData.spots.filter((s) => ids.has(s.id));
      if (filtered.length > 0) list = filtered;
    } else {
      const filtered = editData.spots.filter((s) => !Array.isArray(s.assignedTeams) || s.assignedTeams.length === 0 || s.assignedTeams.includes(teamId));
      if (filtered.length > 0) list = filtered;
    }
  }
  const prevSpot = hs.value;
  hs.innerHTML = list
    .map((s) => {
      const idx = editData.spots.indexOf(s);
      return `<option value="${escapeAttr(s.id)}">${idx + 1}. ${escapeHtml(s.name)}</option>`;
    })
    .join("");
  if (prevSpot && Array.from(hs.options).some((o) => o.value === prevSpot)) {
    hs.value = prevSpot;
  }
}

const unlockHistoryItems = [];
function addUnlockHistory(teamLabel, spotLabel) {
  const wrap = document.getElementById("help-unlock-history");
  if (!wrap) return;
  const t = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  unlockHistoryItems.unshift(`${t}  ${teamLabel} → ${spotLabel} ✓`);
  if (unlockHistoryItems.length > 6) unlockHistoryItems.pop();
  wrap.innerHTML = unlockHistoryItems
    .map((txt) => `<div class="unlock-log-item">${escapeHtml(txt)}</div>`)
    .join("");
}

async function sendUnlockSpot() {
  syncSettingsFromDOM();
  const teamId = document.getElementById("help-team-select").value;
  const spotId = document.getElementById("help-spot-select").value;
  const spot = editData.spots.find((s) => s.id === spotId);
  const teamLabel = teamId === "all" ? "全チーム" : (editData.teams.find((t) => t.id === teamId)?.name || teamId);
  if (!confirm(`「${teamLabel}」に対して「${spot ? spot.name : spotId}」を到着済みにしますか？`)) return;

  const url = (editData.config.sheetWebhookUrl || "").trim();
  const ntfyTopic = (editData.config.ntfyTopic || "").trim();
  if (!url && !ntfyTopic) {
    showToast("「基本設定」でスプレッドシート連携URLまたは即時同期トピックを設定してください");
    return;
  }

  let gasSent = false;
  if (url) {
    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "unlock_spot", teamId, spotId }),
      });
      gasSent = true;
    } catch (e) {}
  }

  const ntfyStatus = ntfyTopic ? await publishNtfyControl({ action: "unlock_spot", teamId, spotId }) : false;
  if (ntfyStatus === "ok" || gasSent) {
    addUnlockHistory(teamLabel, spot ? spot.name : spotId);
    showToast(`「${teamLabel}」の「${spot ? spot.name : spotId}」を開放しました！`);
  }
}

async function sendManualScore() {
  syncSettingsFromDOM();
  const teamId = document.getElementById("award-team-select").value;
  const team = editData.teams.find((t) => t.id === teamId);
  const points = Number(document.getElementById("award-pts-input").value);
  const memo = (document.getElementById("award-memo-input").value || "").trim() || "救済・ボーナスポイント";
  if (!Number.isFinite(points) || points === 0) {
    showToast("0以外の点数を入力してください");
    return;
  }
  if (!confirm(`「${team ? team.name : teamId}」に ${points >= 0 ? "+" : ""}${points}PT（${memo}）を付与しますか？`)) return;

  const txId = String(Date.now());
  publishNtfyControl({ action: "manual_score", teamId, points, memo, txId });

  const url = (editData.config.sheetWebhookUrl || "").trim();
  if (url) {
    try {
      await fetch(url, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          timestamp: new Date().toISOString(),
          teamId,
          teamName: team ? team.name : teamId,
          spotId: "manual",
          spotName: "運営付与",
          quizId: "",
          quizTitle: "救済・ボーナス",
          detail: memo,
          earned: points,
          totalScore: 0,
          result: "MANUAL",
        }),
      });
    } catch (e) {}
  }
  document.getElementById("award-memo-input").value = "";
  showToast(`「${team ? team.name : teamId}」に ${points >= 0 ? "+" : ""}${points}PT を付与しました！`);
  if (url) setTimeout(fetchSheetLogs, 1200);
}

async function fetchSheetLogs() {
  syncSettingsFromDOM();
  const url = (editData.config.sheetWebhookUrl || "").trim();
  const statusEl = document.getElementById("logs-status");
  const summaryEl = document.getElementById("logs-summary");
  const tableEl = document.getElementById("logs-table");
  if (!statusEl || !summaryEl || !tableEl) return;

  if (!url) {
    statusEl.textContent = "まだ「基本設定」に Google スプレッドシート連携URL（GASのウェブアプリURL）が設定されていません。下のコードをコピーしてスプレッドシートに貼り付け、発行されたURLを設定してください。";
    summaryEl.innerHTML = "";
    tableEl.innerHTML = "";
    return;
  }

  statusEl.textContent = "読み込み中…";
  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    const json = await res.json();
    const rows = Array.isArray(json.rows) ? json.rows : [];
    if (json.control) updateControlBadge(json.control);
    const nowStr = new Date().toLocaleTimeString("ja-JP");
    statusEl.textContent = `最終更新：${nowStr}（回答 ${rows.length} 件）`;
    renderLogsSummary(summaryEl, rows);
    renderLogsTable(tableEl, rows);
  } catch (e) {
    statusEl.textContent = "読み込みに失敗しました。GASのデプロイ設定（アクセスできるユーザー：全員）とURLを確認してください。";
  }
}

function renderLogsSummary(container, rows) {
  const map = new Map();
  rows.forEach((r) => {
    const key = r.teamName || r.teamId || "不明";
    if (!map.has(key)) map.set(key, { team: key, total: 0, count: 0 });
    const entry = map.get(key);
    entry.total += Number(r.earned) || 0;
    entry.count += 1;
  });
  const list = Array.from(map.values()).sort((a, b) => b.total - a.total);
  if (list.length === 0) {
    container.innerHTML = `<p style="margin:0;font-size:13px;color:#6b7280;">まだ回答データがありません。</p>`;
    return;
  }
  const tableStyle = "width:100%;border-collapse:collapse;font-size:13px;";
  const thStyle = "text-align:left;padding:8px;border-bottom:2px solid #e5e7eb;background:#f9fafb;white-space:nowrap;";
  const tdStyle = "padding:8px;border-bottom:1px solid #e5e7eb;white-space:nowrap;";
  container.innerHTML = `
    <table style="${tableStyle}">
      <thead>
        <tr>
          <th style="${thStyle}">順位</th>
          <th style="${thStyle}">チーム</th>
          <th style="${thStyle}">合計PT</th>
          <th style="${thStyle}">回答数</th>
        </tr>
      </thead>
      <tbody>
        ${list
          .map(
            (item, i) => `
          <tr>
            <td style="${tdStyle}"><strong>${i + 1}位</strong></td>
            <td style="${tdStyle}">${escapeHtml(item.team)}</td>
            <td style="${tdStyle}"><strong>${item.total} PT</strong></td>
            <td style="${tdStyle}">${item.count} 問</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function renderLogsTable(container, rows) {
  if (rows.length === 0) {
    container.innerHTML = `<p style="margin:0;font-size:13px;color:#6b7280;">まだ回答ログがありません。</p>`;
    return;
  }
  const tableStyle = "width:100%;border-collapse:collapse;font-size:13px;";
  const thStyle = "text-align:left;padding:8px;border-bottom:2px solid #e5e7eb;background:#f9fafb;white-space:nowrap;";
  const tdStyle = "padding:8px;border-bottom:1px solid #e5e7eb;vertical-align:top;";
  const reversed = [...rows].reverse();
  container.innerHTML = `
    <table style="${tableStyle}">
      <thead>
        <tr>
          <th style="${thStyle}">時刻</th>
          <th style="${thStyle}">チーム</th>
          <th style="${thStyle}">スポット / クイズ</th>
          <th style="${thStyle}">回答内容</th>
          <th style="${thStyle}">獲得PT</th>
        </tr>
      </thead>
      <tbody>
        ${reversed
          .map((r) => {
            const d = r.timestamp ? new Date(r.timestamp) : null;
            const timeText = d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString("ja-JP") : escapeHtml(r.timestamp || "");
            return `
          <tr>
            <td style="${tdStyle}white-space:nowrap;">${timeText}</td>
            <td style="${tdStyle}white-space:nowrap;">${escapeHtml(r.teamName || r.teamId || "")}</td>
            <td style="${tdStyle}">${escapeHtml(r.spotName || "")}${r.quizTitle ? `<div style="font-size:11px;color:#6b7280;">${escapeHtml(r.quizTitle)}</div>` : ""}</td>
            <td style="${tdStyle}">${escapeHtml(r.detail || "")}</td>
            <td style="${tdStyle}white-space:nowrap;"><strong>+${Number(r.earned) || 0} PT</strong></td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => (el.style.display = "none"), 2600);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll('"', "&quot;");
}
