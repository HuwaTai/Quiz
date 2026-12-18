// ============================================================
// DS部運動会 ロゲイニングクイズラリー データ設定
// ここを書き換えるだけで、スポット・座標・写真・アンケート結果を差し替えられます
// ============================================================

const APP_CONFIG = {
  eventTitle: "DS部運動会 ロゲイニングクイズ",
  parkName: "岡山県総合グラウンド（シゲトーアリーナ岡山周辺）",
  // マップ初期中心（シゲトーアリーナ岡山〜総合グラウンド中心）
  mapCenter: [34.6788, 133.9186],
  mapZoom: 16,
  // 地図タイル: "gsi_pale"（国土地理院 淡色・file://でも表示されやすい） / "gsi_std" / "osm"
  mapTile: "gsi_pale",
  // 制限時間（分）
  durationMinutes: 30,
  // GPS到着判定の半径（メートル）
  arrivalRadiusMeters: 30,
  // テスト/救済モード（trueにすると、GPSで到着しなくても手動ボタンでクイズを開けます）
  allowManualArrivalInSheet: true,
  // 残り5分でマップに表示する集合場所
  meetingPoint: {
    name: "集合場所（シゲトーアリーナ南側）",
    lat: 34.6774,
    lng: 133.9197,
  },
  // Google スプレッドシート連携URL（GASのウェブアプリURL。空欄なら送信しない）
  sheetWebhookUrl: "https://script.google.com/macros/s/AKfycbzT5kwdHak-h1e8fkuDWMKC1ErqR0VUfvoS06epon3TFGDt0qG5wXAERqqsN1QHLU_qvw/exec",
  // trueにすると運営が「スタート」を押すまで地図を見られません（GAS連携時）
  requireAdminStart: false,
  // チームごとのランダム割当結果 { teamId: [{ spotId, quizId }] }（admin.htmlで自動生成）
  teamAssignments: {},
  // リアルタイム即時同期（ntfy.sh の合言葉。アカウント不要・0.2秒で開始／公開／順位めくりを同期）
  ntfyTopic: "ds-undokai-okadai-2026-sync",
};

// チーム一覧（実際のメンバー名に差し替えて使ってください）
// 自チームメンバーが正解（answerMember）の4択問題は自動的にスキップ・非表示になります
const TEAMS = [
  {
    id: "team-a",
    name: "Aチーム",
    color: "#e63946",
    members: ["メンバーA1", "メンバーA2", "メンバーA3", "メンバーA4"],
  },
  {
    id: "team-b",
    name: "Bチーム",
    color: "#2a9d8f",
    members: ["メンバーB1", "メンバーB2", "メンバーB3", "メンバーB4"],
  },
  {
    id: "team-c",
    name: "Cチーム",
    color: "#3b82f6",
    members: ["メンバーC1", "メンバーC2", "メンバーC3", "メンバーC4"],
  },
  {
    id: "team-d",
    name: "Dチーム",
    color: "#f59e0b",
    members: ["メンバーD1", "メンバーD2", "メンバーD3", "メンバーD4"],
  },
  {
    id: "team-e",
    name: "Eチーム",
    color: "#8b5cf6",
    members: ["メンバーE1", "メンバーE2", "メンバーE3", "メンバーE4"],
  },
];

// ============================================================
// スポット候補（岡山県総合グラウンドの実在位置をベースにした仮ピン）
// ※当日現地で正確な緯度経度・ヒント写真（photos/spot1.jpg 等）に差し替えてください
// assignedTeams を指定すると「チームごとに違うスポット」になります
// ============================================================
const SPOTS = [
  {
    id: "spot-1",
    name: "シゲトーアリーナ南側",
    lat: 34.6774,
    lng: 133.9197,
    hintText: "アリーナ正面まわりの広い場所。看板や入口が目印！",
    hintImage: "", // 例: "photos/arena.jpg"
    points: 20,
    assignedTeams: ["team-a", "team-b", "team-c", "team-d", "team-e"],
    quizId: "q-wakeup",
  },
  {
    id: "spot-2",
    name: "シゲトーアリーナ北西側",
    lat: 34.6782,
    lng: 133.9191,
    hintText: "クラブハウス方面へ抜ける通路沿いのエリア。",
    hintImage: "",
    points: 25,
    assignedTeams: ["team-a", "team-c", "team-e"],
    quizId: "q-prompt-1",
  },
  {
    id: "spot-3",
    name: "総合グラウンドクラブ付近",
    lat: 34.6787,
    lng: 133.9195,
    hintText: "レンガ調・落ち着いた雰囲気の建物の近く。",
    hintImage: "",
    points: 25,
    assignedTeams: ["team-b", "team-d"],
    quizId: "q-prompt-2",
  },
  {
    id: "spot-4",
    name: "中央広場・園路クロス",
    lat: 34.6793,
    lng: 133.9182,
    hintText: "大きな道が交わるひらけたスペース。",
    hintImage: "",
    points: 20,
    assignedTeams: ["team-a", "team-b", "team-c", "team-d", "team-e"],
    quizId: "q-ai-thanks",
  },
  {
    id: "spot-5",
    name: "多目的広場 南端",
    lat: 34.6790,
    lng: 133.9173,
    hintText: "広いグラウンドの端あたり。見通しのいい場所！",
    hintImage: "",
    points: 20,
    assignedTeams: ["team-a", "team-b", "team-e"],
    quizId: "q-lesson-1",
  },
  {
    id: "spot-6",
    name: "多目的広場 北側",
    lat: 34.6801,
    lng: 133.9172,
    hintText: "広場の北側ベンチ・木陰を目印に探そう。",
    hintImage: "",
    points: 20,
    assignedTeams: ["team-c", "team-d"],
    quizId: "q-dream-1",
  },
  {
    id: "spot-7",
    name: "庭球場（テニスコート）南",
    lat: 34.6778,
    lng: 133.9174,
    hintText: "テニスコートのフェンスが見えるあたり。",
    hintImage: "",
    points: 25,
    assignedTeams: ["team-a", "team-b", "team-d"],
    quizId: "q-shoe",
  },
  {
    id: "spot-8",
    name: "補助陸上競技場 付近",
    lat: 34.6806,
    lng: 133.9185,
    hintText: "トラックの見えるエリアの近く。少し遠めの高得点スポット！",
    hintImage: "",
    points: 30,
    assignedTeams: ["team-a", "team-c", "team-d", "team-e"],
    quizId: "q-longest-1",
  },
  {
    id: "spot-9",
    name: "スタジアム東プロムナード",
    lat: 34.6798,
    lng: 133.9193,
    hintText: "競技場と木立の間を歩く気持ちいい通り。",
    hintImage: "",
    points: 25,
    assignedTeams: ["team-b", "team-c", "team-e"],
    quizId: "q-baito-1",
  },
  {
    id: "spot-10",
    name: "芝生・休憩フォトスポット",
    lat: 34.6785,
    lng: 133.9165,
    hintText: "ここはクイズなし！チーム全員で『DS』ポーズ写真を撮ろう。",
    hintImage: "",
    points: 15,
    assignedTeams: ["team-a", "team-b", "team-c", "team-d", "team-e"],
    quizId: "q-photo-ds",
  },
  {
    id: "spot-11",
    name: "北東ラッキースポット",
    lat: 34.6809,
    lng: 133.9196,
    hintText: "着いたらそのままポイントGET！少し歩くボーナス枠。",
    hintImage: "",
    points: 20,
    assignedTeams: ["team-a", "team-b", "team-c", "team-d", "team-e"],
    quizId: "q-lucky",
  },
  {
    id: "spot-12",
    name: "集合場所そば・ギャップ発表枠",
    lat: 34.6779,
    lng: 133.9204,
    hintText: "序盤でも終盤でもOK。ギャップコメントを読んでみよう！",
    hintImage: "",
    points: 15,
    assignedTeams: ["team-a", "team-b", "team-c", "team-d", "team-e"],
    quizId: "q-gap-1",
  },
];

// ============================================================
// クイズ一覧（サンプルデータ）
// type:
//   - "estimate" : テレビ番組風のズレ当て（誤差が小さいほど高得点）
//   - "choice"   : 4択クイズ（answerMember が自チームだと自動除外されます）
//   - "photo"    : 写真ミッション（撮って報告完了ボタンで得点）
//   - "lucky"    : 到着するだけで得点
// ============================================================
const QUIZZES = {
  "q-wakeup": {
    type: "estimate",
    category: "ズレ当て",
    question: "DS部員みんなの『休みの日の平均起床時間』は何時？（0.5時間刻み）",
    unit: "時",
    min: 6,
    max: 14,
    step: 0.5,
    defaultValue: 9.5,
    actualValue: 10.0, // アンケート結果に差し替え
    maxErrorForScore: 3.0, // 誤差3時間以上は最低点
    comment: "※サンプル値：アンケート集計後に data.js の actualValue を書き換えてください",
  },
  "q-ai-thanks": {
    type: "estimate",
    category: "ズレ当て",
    question: "生成AIに『ありがとう』と言ったことがある人の割合は何％？",
    unit: "％",
    min: 0,
    max: 100,
    step: 5,
    defaultValue: 60,
    actualValue: 75, // アンケート結果に差し替え
    maxErrorForScore: 50,
    comment: "※「よくある」「たまにある」「1〜2回ある」の合計割合を想定",
  },
  "q-shoe": {
    type: "estimate",
    category: "ズレ当て",
    question: "DS部員みんなの『靴のサイズ』の平均は何cm？（0.5cm刻み）",
    unit: "cm",
    min: 22,
    max: 29,
    step: 0.5,
    defaultValue: 25.5,
    actualValue: 26.0, // アンケート結果に差し替え
    maxErrorForScore: 3.0,
    comment: "※サンプル値：男女比にも左右されて面白いところ！",
  },
  "q-prompt-1": {
    type: "choice",
    category: "だれのプロンプト？",
    question: "「もう無理、冷蔵庫にある卵と豆腐とマヨネーズだけで俺を救ってくれ」とAIに打ったのは誰？",
    answerMember: "メンバーB1",
    options: ["メンバーB1", "メンバーC2", "メンバーD1", "メンバーE3"],
    comment: "※サンプル問題：自チームに正解者がいる場合は自動でスキップ（ボーナス扱い）になります",
  },
  "q-prompt-2": {
    type: "choice",
    category: "だれのプロンプト？",
    question: "「恐れ入りますが、こちらのバグの原因をご教示いただけますと幸いです。いつも本当にありがとうございます。」と打ったのは誰？",
    answerMember: "メンバーA2",
    options: ["メンバーA2", "メンバーC1", "メンバーD3", "メンバーE2"],
    comment: "※サンプル問題：本番はアンケートQ5の回答に差し替えてください",
  },
  "q-lesson-1": {
    type: "choice",
    category: "小中学生の習い事",
    question: "小中学生の頃、実は『そろばん』と『書道』をガチでやっていたのは誰？",
    answerMember: "メンバーC3",
    options: ["メンバーA1", "メンバーC3", "メンバーD2", "メンバーE4"],
    comment: "※サンプル問題：本番はアンケートQ6の回答に差し替えてください",
  },
  "q-dream-1": {
    type: "choice",
    category: "小さいころの夢",
    question: "小さいころの夢が『電車の運転手』だったのは誰？",
    answerMember: "メンバーB2",
    options: ["メンバーA3", "メンバーB2", "メンバーC4", "メンバーE1"],
    comment: "※サンプル問題：本番はアンケートQ7の回答に差し替えてください",
  },
  "q-longest-1": {
    type: "choice",
    category: "一番長く続けてること",
    question: "人生で一番長く続けていることが『毎朝同じ曲を聴くこと（6年目）』なのは誰？",
    answerMember: "メンバーD4",
    options: ["メンバーA4", "メンバーB3", "メンバーD4", "メンバーC1"],
    comment: "※サンプル問題：本番はアンケートQ8の回答に差し替えてください",
  },
  "q-baito-1": {
    type: "choice",
    category: "バイト経歴",
    question: "『カフェ → やめて塾講師 → 今コンビニと掛け持ち』という経歴の持ち主は誰？",
    answerMember: "メンバーA1",
    options: ["メンバーA1", "メンバーB4", "メンバーC2", "メンバーD3"],
    comment: "※サンプル問題：本番はアンケートQ9の回答に差し替えてください",
  },
  "q-gap-1": {
    type: "choice",
    category: "第一印象とのギャップ",
    question: "「最初はめちゃくちゃクールで無口だと思ってたけど、話すと誰よりボケてて面白かった！」と言われたのは誰？",
    answerMember: "メンバーE2",
    options: ["メンバーA2", "メンバーB1", "メンバーD2", "メンバーE2"],
    comment: "※全体発表タイムで他のギャップコメントもまとめて読むと盛り上がります！",
  },
  "q-photo-ds": {
    type: "photo",
    category: "写真ミッション",
    question: "この場所のあたりで、チーム全員で『DS』っぽいポーズの集合写真を1枚撮ろう！",
    comment: "カメラロールに残して、最後の全体発表タイムで見せ合おう！",
  },
  "q-lucky": {
    type: "lucky",
    category: "ラッキースポット",
    question: "ここまで来ただけでボーナスGET！水分補給して次のスポットへ向かおう。",
    comment: "休憩ついでに他のチームとすれ違ったら手を振ろう！",
  },
};
