// ============================================================
// DS部運動会 開発者・運営ページ ロジック
// ============================================================

const CONFIG_OVERRIDE_KEY = "ds_undokai_config_override_v1";

let editData = loadInitialData();
let adminMap = null;
let adminMarkerLayer = null;

function loadInitialData() {
  try {
    const raw = localStorage.getItem(CONFIG_OVERRIDE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        config: { ...APP_CONFIG, ...(parsed.config || {}) },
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
  bindTabs();
  renderAll();
  bindActions();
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
      } else if (field === "options") {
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
