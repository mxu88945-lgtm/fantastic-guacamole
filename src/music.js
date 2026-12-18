/*
 * 顾祁砚端口的听歌房。
 *
 * The UI is intentionally separate from the chat state. It consumes the small
 * HTTP API exposed by eryu (MIT), while keeping the endpoint and token local
 * to this browser origin.
 */
import { findTrackByTitle, buildSongPickNote } from "./song-pick.js";
import { EQ_PRESETS, EQ_FLAT, loadEqMode, saveEqMode, normalizeEqMode, wantsCors, isRemoteSrc, applyPresetToNodes, makeContext, buildGraph, resumeContext } from "./music-eq.js";
import { guessLyricMeta, lyricQueryPairs, rankLyrics, mergeCandidates, nextCandidateIndex, shiftLyricLines } from "./music-lyrics.js";

(() => {
  const CONFIG_KEY = "jyc_music_config_v1";
  const PLAYER_KEY = "jyc_music_player_v1";
  const LIBRARY_KEY = "jyc_music_library_v1";
  const LOCAL_KEY = "jyc_music_local_v1";
  const DEFAULT_BASE_URL = "https://music.zhouweiweihome.top";
  const $ = (id) => document.getElementById(id);
  // 1.0.61：仍然只有一个正在用的 <audio>；只有「音效图要拆掉 / 跨域回退」时才换成一个干净的新元素
  let audio = new Audio();
  audio.preload = "metadata";

  const state = {
    config: loadConfig(),
    connected: false,
    connecting: false,
    open: false,
    openedFromDashboard: false,
    activeTab: "search",
    query: "",
    searching: false,
    error: "",
    searchResults: [],
    liked: [],
    recent: [],
    queue: [],
    history: [],
    song: null,
    playing: false,
    progress: 0,
    currentTime: 0,
    duration: 0,
    roam: false,
    lyrics: [],
    lyricsBase: [],
    lyricTranslations: new Map(),
    lyricIndex: -1,
    lyricsOpen: false,
    lyricsLoading: false,
    sharedWithCompanion: false,
    local: [],
    lyricHint: "",
    localManage: false,
    localSelected: new Set(),
  };
  let localUrl = "";
  /* v347：后台连播——提前把下一首本地歌读进内存，放完时同步换源，不等 IndexedDB；并接入锁屏/控制中心 */
  let prefetched = null; // { songId, blob }
  async function prefetchNextLocal() {
    try {
      const nxt = state.queue[0] || localNeighbor(1);
      if (!nxt || !isLocal(nxt) || prefetched?.songId === nxt.songId) return;
      const blob = await localGet(`audio:${nxt.songId}`);
      if (blob) prefetched = { songId: nxt.songId, blob };
    } catch (_) {}
  }
  function updateMediaSession(song) {
    const ms = typeof navigator !== "undefined" && navigator.mediaSession;
    if (!ms || !song) return;
    try {
      ms.metadata = new MediaMetadata({ title: song.name, artist: song.artist, album: song.album || "", artwork: song.cover ? [{ src: song.cover, sizes: "512x512" }] : [] });
    } catch (_) {}
  }
  function bindMediaSession() {
    const ms = typeof navigator !== "undefined" && navigator.mediaSession;
    if (!ms) return;
    const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch (_) {} };
    set("play", () => { togglePlay(); });
    set("pause", () => { audio.pause(); });
    set("previoustrack", () => { playPrevious(); });
    set("nexttrack", () => { playNext(); });
    set("seekto", (d) => { if (d && Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
  }

  // ---- 本地歌曲（v341）：音频/歌词存在独立的 IndexedDB，只在这台设备 ----
  let localDb = null;
  function openLocalDb() {
    if (localDb) return Promise.resolve(localDb);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("jyc_music_local", 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("files")) req.result.createObjectStore("files"); };
      req.onsuccess = () => { localDb = req.result; resolve(localDb); };
      req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    });
  }
  async function localGet(key) {
    const db = await openLocalDb();
    return new Promise((resolve, reject) => { const r = db.transaction("files", "readonly").objectStore("files").get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  }
  async function localPut(key, value) {
    const db = await openLocalDb();
    return new Promise((resolve, reject) => { const tx = db.transaction("files", "readwrite"); tx.objectStore("files").put(value, key); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error("写入被中止（空间可能不够）")); });
  }
  async function localDel(key) {
    const db = await openLocalDb();
    return new Promise((resolve) => { const tx = db.transaction("files", "readwrite"); tx.objectStore("files").delete(key); tx.oncomplete = () => resolve(); tx.onerror = () => resolve(); });
  }
  function isLocal(song) { return !!song && String(song.songId).startsWith("local:"); }
  function saveLocalList() { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state.local)); } catch (_) {} }
  function restoreLocalList() {
    try { const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]"); state.local = Array.isArray(raw) ? raw.map(normalizeSong).filter(Boolean) : []; } catch (_) { state.local = []; }
  }
  /** 「阿梨粤-偏偏喜欢你(女声版).mp3」→ { title: "偏偏喜欢你", artist: "阿梨粤" } */
  function guessSongMeta(name) {
    let s = String(name || "").replace(/\.[a-z0-9]{2,4}$/i, "").trim();
    let artist = "";
    const m = s.match(/^(.+?)\s*[-–—]\s*(.+)$/);
    if (m) { artist = m[1].trim(); s = m[2]; }
    const title = s.replace(/[（(【[].*?[）)】\]]/g, "").replace(/[-–—]+$/, "").trim();
    return { title: title || s.trim(), artist, display: (m ? m[2] : s).trim() };
  }
  /* v361：lrclib 候选按「时长最接近这首歌」排好，本次打开期间留着，「换一版歌词」在里面轮换（同惟境） */
  const lyricCands = new Map(); // songId -> { list: string[], idx: number }
  async function waitDuration(song, ms = 3000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (state.song?.songId !== song.songId) return 0;
      if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
      await new Promise((r) => setTimeout(r, 200));
    }
    return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  }
  async function fetchLyricCandidates(song) {
    const known = song.artist && song.artist !== "本地音乐" && song.artist !== "未知歌手" ? song.artist : "";
    const { pairs, query } = lyricQueryPairs(song.name, known);
    if (!pairs.length) return [];
    const dur = await waitDuration(song);
    const get = async (q) => { try { const r = await fetch(`https://lrclib.net/api/search?${q}`); return r.ok ? r.json() : []; } catch (_) { return []; } };
    const enc = encodeURIComponent;
    // v409：歌手-歌名 / 歌名-歌手 两种顺序都搜，再用整串关键词兜底
    const byArtist = await Promise.all(pairs.filter((p) => p.artist).map(async (p) => rankLyrics(await get(`track_name=${enc(p.title)}&artist_name=${enc(p.artist)}`), p.title, dur)));
    const free = query ? await get(`q=${enc(query)}`) : [];
    const byQuery = pairs.map((p) => rankLyrics(free, p.title, dur));
    const found = [...byArtist, ...byQuery].reduce((acc, list) => mergeCandidates(acc, list), []);
    if (found.length) return found;
    // 都没搜到才只按歌名搜（容易搜到同名别的歌，放最后）
    const alls = await Promise.all(pairs.map(async (p) => rankLyrics(await get(`track_name=${enc(p.title)}`), p.title, dur)));
    return alls.reduce((acc, list) => mergeCandidates(acc, list), []);
  }
  async function fetchOnlineLyrics(song) {
    const list = await fetchLyricCandidates(song);
    lyricCands.set(song.songId, { list, idx: 0 });
    return list[0] || "";
  }
  // 歌词时间轴微调（秒，正数 = 歌词晚一点出现），每首歌单独记
  const offsetKey = (id) => `jyc_music_lyric_offset:${id}`;
  function getOffset(id) { const v = Number(localStorage.getItem(offsetKey(id))); return Number.isFinite(v) ? v : 0; }
  function setOffset(id, v) { try { if (v) localStorage.setItem(offsetKey(id), String(v)); else localStorage.removeItem(offsetKey(id)); } catch (_) {} }
  function applyLyrics(base, songId) {
    state.lyricsBase = (base || []).map((l) => ({ ...l, t0: l.t0 ?? l.time }));
    state.lyrics = shiftLyricLines(state.lyricsBase, getOffset(songId));
    state.lyricIndex = -1;
  }
  function isTimedLyrics() { return state.lyrics.length > 0 && state.lyrics[0].time >= 0; }
  function nudgeLyrics(delta) {
    const song = state.song;
    if (!song || !isTimedLyrics()) return;
    const next = Math.round((getOffset(song.songId) + delta) * 10) / 10;
    setOffset(song.songId, next);
    state.lyrics = shiftLyricLines(state.lyricsBase, next);
    state.lyricIndex = -2;
    updateLyricProgress();
    renderLyricTools();
  }
  let versionBusy = false;
  async function nextLyricVersion() {
    const song = state.song;
    if (!song || versionBusy) return;
    versionBusy = true;
    renderLyricTools();
    try {
      let c = lyricCands.get(song.songId);
      if (!c) {
        showToast("正在找别的版本…");
        const list = await fetchLyricCandidates(song);
        const saved = await localGet(`lyric:${song.songId}`).catch(() => "");
        c = { list, idx: saved ? list.indexOf(saved) : -1 };
        if (list.length) lyricCands.set(song.songId, c);
      }
      if (!c.list.length) { showToast("网上没找到这首的歌词"); return; }
      c.idx = nextCandidateIndex(c);
      await localPut(`lyric:${song.songId}`, c.list[c.idx]);
      setOffset(song.songId, 0);
      if (state.song?.songId === song.songId) await loadLyrics(true);
      showToast(`第 ${c.idx + 1}/${c.list.length} 版歌词`);
    } catch (_) {
      showToast("网络不通，没找到别的版本");
    } finally {
      versionBusy = false;
      renderLyricTools();
    }
  }
  function renderLyricTools() {
    const has = !!state.song;
    ["music-version-btn", "music-lyrics-version"].forEach((id) => { const b = $(id); if (b) { b.disabled = !has || versionBusy; b.textContent = versionBusy ? "找歌词中…" : "换一版歌词"; } });
    const tools = $("music-lyric-tools");
    if (tools) tools.hidden = !has;
    const timed = has && isTimedLyrics();
    ["music-offset-minus", "music-offset-plus"].forEach((id) => { const b = $(id); if (b) b.hidden = !timed; });
    const val = $("music-offset-value");
    if (val) { const o = has ? getOffset(state.song.songId) : 0; val.hidden = !timed; val.textContent = `${o > 0 ? "+" : ""}${o.toFixed(1)}s`; }
  }
  /** 纯文本歌词也能显示：没有时间轴的行按顺序排，不跟随进度 */
  function parseAnyLyrics(text) {
    const timed = parseLrc(text);
    if (timed.length) return timed;
    return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((t) => ({ time: -1, text: t }));
  }
  async function importLocalFiles(files) {
    const all = Array.from(files || []);
    if (!all.length) return [];
    const isLyricFile = (f) => /\.(lrc|txt)$/i.test(f.name);
    const base = (n) => n.replace(/\.[^.]+$/, "");
    const lyricFiles = all.filter(isLyricFile);
    const added = [];
    try {
      for (const f of all) {
        if (isLyricFile(f) || /^(image|video)\//.test(f.type)) continue;
        const id = `local:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        await localPut(`audio:${id}`, f);
        const meta = guessSongMeta(f.name);
        const lrc = lyricFiles.find((l) => base(l.name) === base(f.name));
        if (lrc) await localPut(`lyric:${id}`, await lrc.text());
        added.push({ songId: id, name: meta.display || base(f.name), artist: meta.artist || "本地音乐", album: "", cover: "" });
      }
      if (!added.length && lyricFiles.length && isLocal(state.song)) {
        await localPut(`lyric:${state.song.songId}`, await lyricFiles[0].text());
        await loadLyrics(true);
        showToast("已给这首歌配上歌词");
        return [];
      }
      if (!added.length) { showToast("没有选到音乐文件"); return []; }
      state.local = [...state.local, ...added];
      saveLocalList();
      state.activeTab = "local";
      render();
      showToast(`已导入 ${added.length} 首`);
      notifyMusicChanged();
      return added;
    } catch (error) {
      showToast(`导入失败：${error.message || error}`);
      return [];
    }
  }
  let afterLocalImport = null;
  function pickLocalFiles(onDone) {
    afterLocalImport = typeof onDone === "function" ? onDone : null;
    let input = $("music-local-file");
    if (!input) {
      input = document.createElement("input");
      input.type = "file"; input.multiple = true; input.id = "music-local-file"; input.hidden = true;
      // 不设 accept：iOS 上混入 .lrc 会把 mp3 全部置灰
      input.addEventListener("change", async () => {
        const done = afterLocalImport; afterLocalImport = null;
        const added = await importLocalFiles(input.files); input.value = "";
        if (done) { try { await done(added || []); } catch (_) {} }
      });
      document.body.appendChild(input);
    }
    input.click();
  }
  async function removeLocal(index) {
    const song = state.local[index];
    if (!song || !confirm(`删除「${song.name}」？`)) return;
    state.local.splice(index, 1);
    saveLocalList();
    localDel(`audio:${song.songId}`); localDel(`lyric:${song.songId}`);
    forgetLocalExtras(song.songId);
    state.queue = state.queue.filter((item) => item.songId !== song.songId);
    renderView(); notifyMusicChanged();
  }
  function forgetLocalExtras(id) {
    lyricCands.delete(id);
    setOffset(id, 0);
    state.localSelected.delete(id);
    if (prefetched?.songId === id) prefetched = null;
  }
  /* v361：本地歌「管理」多选删除——每首的音频和歌词都从 IndexedDB 删掉，和单首 × 一样 */
  async function removeLocalSelected() {
    const ids = state.local.filter((s) => state.localSelected.has(s.songId)).map((s) => s.songId);
    if (!ids.length || !confirm(`删除选中的 ${ids.length} 首？音频和歌词都会从这台设备删掉。`)) return;
    const gone = new Set(ids);
    state.local = state.local.filter((s) => !gone.has(s.songId));
    saveLocalList();
    for (const id of ids) { localDel(`audio:${id}`); localDel(`lyric:${id}`); forgetLocalExtras(id); }
    state.queue = state.queue.filter((item) => !gone.has(item.songId));
    state.localSelected.clear();
    if (!state.local.length) state.localManage = false;
    renderView(); notifyMusicChanged();
    showToast(`已删除 ${ids.length} 首`);
  }

  function loadConfig() {
    try {
      const raw = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}");
      const legacy = /eryu-cloud-functions\.vercel\.app/.test(String(raw.baseUrl || ""));
      return { baseUrl: cleanBase(legacy ? DEFAULT_BASE_URL : (raw.baseUrl || DEFAULT_BASE_URL)), token: String(raw.token || "") };
    } catch (_) {
      return { baseUrl: DEFAULT_BASE_URL, token: "" };
    }
  }

  function cleanBase(value) {
    return String(value || "").trim().replace(/\/+$/, "");
  }

  function saveConfig(config) {
    state.config = { baseUrl: cleanBase(config.baseUrl), token: String(config.token || "").trim() };
    localStorage.setItem(CONFIG_KEY, JSON.stringify(state.config));
  }

  function savePlayerState() {
    try {
      localStorage.setItem(PLAYER_KEY, JSON.stringify({ song: state.song, queue: state.queue.slice(0, 30), roam: state.roam }));
    } catch (_) {}
  }

  function saveLibrary() {
    try {
      localStorage.setItem(LIBRARY_KEY, JSON.stringify({ liked: state.liked.slice(0, 200), recent: state.recent.slice(0, 30) }));
    } catch (_) {}
  }

  function restoreLibrary() {
    try {
      const raw = JSON.parse(localStorage.getItem(LIBRARY_KEY) || "{}");
      state.liked = Array.isArray(raw.liked) ? raw.liked.map(normalizeSong).filter(Boolean) : [];
      state.recent = Array.isArray(raw.recent) ? raw.recent.map(normalizeSong).filter(Boolean) : [];
    } catch (_) {}
  }

  function restorePlayerState() {
    try {
      const raw = JSON.parse(localStorage.getItem(PLAYER_KEY) || "{}");
      state.song = normalizeSong(raw.song);
      state.queue = Array.isArray(raw.queue) ? raw.queue.map(normalizeSong).filter(Boolean) : [];
      state.roam = !!raw.roam;
    } catch (_) {}
  }

  function authHeaders(json = false) {
    const headers = {};
    if (state.config.token) headers["X-Auth-Token"] = state.config.token;
    if (json) headers["Content-Type"] = "application/json";
    return headers;
  }

  async function api(path, options = {}) {
    if (!state.config.baseUrl) throw new Error("还没有配置 Eryu 服务地址");
    const response = await fetch(`${state.config.baseUrl}${path}`, {
      ...options,
      headers: { ...authHeaders(options.body != null), ...(options.headers || {}) },
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { ok: false, error: text || `HTTP ${response.status}` }; }
    if (!response.ok) throw new Error(data.error || `服务返回 ${response.status}`);
    return data;
  }

  function apiPost(path, body) {
    return api(path, { method: "POST", body: JSON.stringify(body) });
  }

  function resolveUrl(value) {
    try { return new URL(String(value || ""), `${state.config.baseUrl}/`).toString(); } catch (_) { return String(value || ""); }
  }

  function normalizeSong(raw) {
    if (!raw) return null;
    const songId = raw.songId ?? raw.id;
    if (songId == null || songId === "") return null;
    return {
      songId: String(songId),
      name: String(raw.name || "未命名歌曲"),
      artist: String(raw.artist || raw.artists || "未知歌手"),
      album: String(raw.album || ""),
      cover: String(raw.cover || raw.picUrl || ""),
    };
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }

  function fmt(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  }

  function parseLrc(value) {
    const result = [];
    for (const line of String(value || "").split(/\r?\n/)) {
      const matches = [...line.matchAll(/\[(\d+):(\d+)(?:\.(\d+))?\]/g)];
      const text = line.replace(/(?:\[\d+:\d+(?:\.\d+)?\])+/, "").trim();
      if (!text) continue;
      for (const match of matches) {
        const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
        result.push({ time: Number(match[1]) * 60 + Number(match[2]) + fraction, text });
      }
    }
    return result.sort((a, b) => a.time - b.time);
  }

  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
  }

  function setStatus(message, error = false) {
    state.error = error ? message : "";
    const status = $("music-connect-status");
    if (status) { status.textContent = message || ""; status.classList.toggle("error", error); }
    const head = $("music-connection-status");
    if (head) head.textContent = state.connected ? "已连接 Eryu" : "未连接音乐服务";
  }

  function notifyMusicChanged() {
    window.dispatchEvent(new CustomEvent("jyc:music-updated"));
  }

  async function testConnection(config, persist = true) {
    const next = { baseUrl: cleanBase(config.baseUrl), token: String(config.token || "").trim() };
    if (!next.baseUrl) throw new Error("请先填写 Eryu 服务地址");
    if (!next.token) throw new Error("请填写服务 token");
    const previous = state.config;
    state.config = next;
    try {
      await api("/health");
      const playlist = await api("/music/playlist");
      if (persist) saveConfig(next);
      state.connected = true;
      const remoteLiked = Array.isArray(playlist.songs) ? playlist.songs.map(normalizeSong).filter(Boolean) : [];
      state.liked = [...remoteLiked, ...state.liked.filter((local) => !remoteLiked.some((remote) => remote.songId === local.songId))];
      await loadRecent();
      saveLibrary();
      setStatus("连接成功");
      refreshNetease();
      state.error = "";
      render();
      notifyMusicChanged();
      return true;
    } catch (error) {
      state.config = previous;
      state.connected = false;
      setStatus(error.message || "无法连接音乐服务", true);
      render();
      return false;
    }
  }

  async function connectFromForm() {
    if (state.connecting) return;
    state.connecting = true;
    const button = $("music-connect-btn");
    if (button) { button.disabled = true; button.textContent = "连接中…"; }
    const ok = await testConnection({ baseUrl: $("music-base-url")?.value, token: $("music-token")?.value });
    state.connecting = false;
    if (button) { button.disabled = false; button.textContent = "连接并保存"; }
    if (ok) showToast("听歌房连接成功");
  }

  /* 1.0.19：自建音乐服务 + 网易云扫码登录 */
  function sharedKey() {
    try { return String((typeof settings !== "undefined" && (settings.toolsKey || settings.relayKey)) || "").trim(); } catch (_) { return ""; }
  }
  async function autofillConnect() {
    const base = $("music-base-url"), token = $("music-token");
    if (base) base.value = DEFAULT_BASE_URL;
    const key = sharedKey();
    if (!key) { setStatus("设置里还没填「工具密钥」，先填那个，或者把它粘到 token 这里", true); return; }
    if (token) token.value = key;
    await connectFromForm();
  }
  let neteasePoll = null;
  async function refreshNetease() {
    const box = $("music-netease");
    if (!box) return;
    box.hidden = !state.connected;
    if (!state.connected) return;
    const info = await api("/health").catch(() => ({}));
    const status = $("music-netease-status");
    if (status) status.textContent = info.loggedIn ? `网易云：已登录（${info.nickname}）` : "网易云：未登录（只能放免费歌）";
    const login = $("music-netease-login"), logout = $("music-netease-logout");
    if (login) login.textContent = info.loggedIn ? "换个号重新扫码" : "扫码登录网易云";
    if (logout) logout.hidden = !info.loggedIn;
  }
  async function startNeteaseLogin() {
    clearInterval(neteasePoll);
    const wrap = $("music-netease-qr"), img = $("music-netease-qr-img"), status = $("music-netease-status");
    try {
      const data = await api("/login/qr", { method: "POST" });
      if (img) img.innerHTML = data.svg || "";
      if (wrap) wrap.hidden = false;
      if (status) status.textContent = "等你扫码…";
      const started = Date.now();
      neteasePoll = setInterval(async () => {
        if (Date.now() - started > 180000) { clearInterval(neteasePoll); if (status) status.textContent = "二维码过期了，再点一次"; if (wrap) wrap.hidden = true; return; }
        const r = await api(`/login/qr/check?key=${encodeURIComponent(data.key)}`).catch(() => ({}));
        if (r.code === 802 && status) status.textContent = "扫到了，在网易云 App 里点确认登录";
        if (r.code === 800) { clearInterval(neteasePoll); if (status) status.textContent = "二维码过期了，再点一次"; if (wrap) wrap.hidden = true; }
        if (r.code === 803) { clearInterval(neteasePoll); if (wrap) wrap.hidden = true; showToast(r.message || "网易云登录成功"); refreshNetease(); }
      }, 2500);
    } catch (error) { if (status) status.textContent = error.message || "拿不到二维码"; }
  }
  async function neteaseLogout() {
    await api("/login/logout", { method: "POST" }).catch(() => {});
    showToast("已退出网易云"); refreshNetease();
  }

  function openConfig() {
    const card = $("music-connect-card");
    if (!card) return;
    card.hidden = false;
    const base = $("music-base-url");
    const token = $("music-token");
    if (base) base.value = state.config.baseUrl;
    if (token) token.value = state.config.token;
    refreshNetease();
    if (!state.connected) requestAnimationFrame(() => base?.focus());
  }

  function closeConfig() {
    const card = $("music-connect-card");
    if (card && (state.connected || state.local.length)) card.hidden = true;
  }

  async function loadRemoteState() {
    if (!state.connected) return;
    try {
      const [playlist, recent] = await Promise.all([
        api("/music/playlist").catch(() => ({})),
        api("/music/recent").catch(() => ({})),
      ]);
      if (Array.isArray(playlist.songs)) {
        const remoteLiked = playlist.songs.map(normalizeSong).filter(Boolean);
        state.liked = [...remoteLiked, ...state.liked.filter((local) => !remoteLiked.some((remote) => remote.songId === local.songId))];
      }
      if (Array.isArray(recent.songs)) {
        const remoteRecent = recent.songs.map(normalizeSong).filter(Boolean);
        state.recent = [...remoteRecent, ...state.recent.filter((local) => !remoteRecent.some((remote) => remote.songId === local.songId))].slice(0, 30);
      }
      saveLibrary();
      render();
    } catch (_) {}
  }

  async function loadRecent() {
    const recent = await api("/music/recent").catch(() => ({}));
    if (Array.isArray(recent.songs)) {
      const remoteRecent = recent.songs.map(normalizeSong).filter(Boolean);
      state.recent = [...remoteRecent, ...state.recent.filter((local) => !remoteRecent.some((remote) => remote.songId === local.songId))].slice(0, 30);
      saveLibrary();
    }
  }

  async function searchSongs(query = state.query) {
    const value = String(query || "").trim();
    if (!value || state.searching || !state.connected) return;
    state.query = value;
    state.searching = true;
    state.error = "";
    renderView();
    try {
      const data = await api(`/music/search?q=${encodeURIComponent(value)}`);
      state.searchResults = Array.isArray(data.songs) ? data.songs.map(normalizeSong).filter(Boolean) : [];
      if (!state.searchResults.length) state.error = "没有找到匹配歌曲";
    } catch (error) {
      state.searchResults = [];
      state.error = error.message || "搜索失败";
    } finally {
      state.searching = false;
      renderView();
    }
  }

  async function playSong(song, rest = [], opts = {}) {
    const next = normalizeSong(song);
    if (!next) return false;
    primeEqContext();
    state.blocked = false;
    if (state.song && state.song.songId !== next.songId) state.history.push(state.song);
    state.song = next;
    state.queue = rest.map(normalizeSong).filter(Boolean);
    state.currentTime = 0;
    state.duration = 0;
    state.progress = 0;
    state.lyrics = [];
    state.lyricsBase = [];
    state.lyricTranslations = new Map();
    state.lyricIndex = -1;
    state.sharedWithCompanion = false;
    if (!isLocal(next)) state.recent = [next, ...state.recent.filter((item) => item.songId !== next.songId)].slice(0, 30);
    saveLibrary();
    savePlayerState();
    notifyMusicChanged();
    renderCurrent();
    renderMiniPlayer();
    loadLyrics();
    if (isLocal(next)) {
      try {
        const ready = prefetched?.songId === next.songId ? prefetched.blob : null;
        prefetched = null;
        const blob = ready || await localGet(`audio:${next.songId}`);
        if (!blob) throw new Error("这首本地歌的文件找不到了，重新导入一下");
        if (localUrl) URL.revokeObjectURL(localUrl);
        localUrl = URL.createObjectURL(blob);
        state.error = "";
        updateMediaSession(next);
        await loadAndPlay(localUrl, false);
        prefetchNextLocal();
        return true;
      } catch (error) {
        return playFailed(error, opts, false);
      }
    }
    try {
      const data = await api(`/music/url?id=${encodeURIComponent(next.songId)}`);
      if (!data.url) throw new Error(data.error || "这首歌暂时没有可用音源");
      updateMediaSession(next);
      await loadAndPlay(resolveUrl(data.url), true);
      apiPost("/music/recent/add", { song: next }).catch(() => {});
      return true;
    } catch (error) {
      return playFailed(error, opts, true);
    }
  }
  /* v359：iOS 没有手势时 play() 会被拒（NotAllowedError）——安静失败，留给点歌卡片「点一下播放」 */
  function playFailed(error, opts, remote) {
    state.playing = false;
    if (error && error.name === "NotAllowedError") {
      state.blocked = true; state.error = "";
      renderCurrent(); renderMiniPlayer();
      if (!opts.quiet) showToast("点一下播放键开始");
      return false;
    }
    state.error = (error && error.message) || "播放失败";
    if (remote) setStatus(state.error, true);
    renderCurrent();
    if (!opts.quiet) showToast(state.error);
    return false;
  }

  // ---- v359 他自己点歌：歌单 = 本地 + 喜欢 + 队列 ----
  function pickPool() {
    const seen = new Set();
    return [...state.local, ...state.liked, ...state.queue].filter((s) => s && !seen.has(s.songId) && seen.add(s.songId));
  }
  function songPickNote() {
    const base = buildSongPickNote(pickPool().map((s) => s.name));
    if (!state.connected) return base;
    const online = "她连着网易云，你也可以点歌单外的歌：在回复最末尾单独一行写 `[点歌:歌名 歌手]`，应用会去网易云搜到直接放（偶尔点，别每轮都点，正文不用解释）。";
    return base ? base + "\n" + online : "【自己点歌】" + online;
  }
  function findPickSong(title, pool = pickPool()) {
    const tracks = pool.map((s) => ({ id: s.songId, name: s.name, artist: s.artist === "本地音乐" || s.artist === "未知歌手" ? "" : s.artist }));
    const hit = findTrackByTitle(tracks, title);
    return hit ? pool.find((s) => s.songId === hit.id) || null : null;
  }
  function isSongPlaying(song) {
    return !!song && !!state.song && state.song.songId === song.songId && !!audio.src && !audio.paused;
  }
  /** 返回 "playing" | "already" | "missing" | "blocked" | "error" */
  async function playPicked(title, opts = {}) {
    let song = findPickSong(title);
    if (!song && state.connected && String(title || "").trim()) {
      try { const d = await api(`/music/search?q=${encodeURIComponent(title)}`); song = (d.songs || [])[0] || null; } catch (_) { song = null; }
    }
    if (!song) return "missing";
    state.lastPicked = { title: String(title || ""), songId: song.songId, name: song.name };
    if (isSongPlaying(song)) return "already";
    const ok = await playSong(song, state.queue.filter((s) => s.songId !== song.songId), { quiet: !!opts.auto });
    return ok ? "playing" : (state.blocked ? "blocked" : "error");
  }
  /** 点歌卡片：歌单里没有这首 → 打开导入；导入后歌名对得上就直接放 */
  function importForPick(title, onDone) {
    pickLocalFiles(async (added) => {
      let status = "missing";
      const song = (added.length && findPickSong(title, added)) || (added.length ? findPickSong(title) : null);
      if (song) {
        const ok = await playSong(song, [], { quiet: true });
        status = ok ? "playing" : (state.blocked ? "blocked" : "error");
      }
      if (typeof onDone === "function") onDone(status);
    });
  }

  /** 1.0.120 小手机音乐卡片：点一下放这首（有 id 直接放，没有就按 歌名+歌手 搜）；正在放的再点 = 暂停/继续。
   *  返回 "playing" | "paused" | "unconfigured" | "offline" | "missing" | "blocked" | "error" */
  function isReady() { return !!(state.config.baseUrl && state.config.token) || state.local.length > 0; }
  async function playCard(card = {}) {
    const name = String(card.name || "").trim(), artist = String(card.artist || "").trim(), id = String(card.songId || "").trim();
    const pool = [...pickPool(), ...state.recent, ...(state.song ? [state.song] : [])];
    let song = id ? pool.find((s) => s.songId === id) || null : null;
    // 只认同名（再看歌手）：模糊匹配会把「稻香 周杰伦」配成同歌手的别的歌
    const norm = (v) => String(v || "").toLowerCase().replace(/[\s·・()（）\[\]【】《》"'“”-]+/g, "");
    if (!song && name) {
      const same = pool.filter((s) => norm(s.name) === norm(name));
      song = same.find((s) => !artist || norm(s.artist).includes(norm(artist)) || norm(artist).includes(norm(s.artist))) || same[0] || null;
    }
    if (song && state.song && song.songId === state.song.songId && audio.src) {
      primeEqContext();
      if (!audio.paused) { audio.pause(); return "paused"; }
      try { await audio.play(); return "playing"; } catch (error) { playFailed(error, { quiet: true }, false); return state.blocked ? "blocked" : "error"; }
    }
    const online = !!(state.config.baseUrl && state.config.token);
    if (!song || !isLocal(song)) {
      if (!online) return song ? "unconfigured" : (state.local.length ? "missing" : "unconfigured");
      if (!state.connected) { try { await testConnection(state.config, false); } catch (_) {} }
      if (!state.connected) return "offline";
    }
    if (!song && id && !id.startsWith("local:")) song = normalizeSong({ songId: id, name, artist });
    if (!song && name) {
      try { const d = await api(`/music/search?q=${encodeURIComponent(artist ? name + " " + artist : name)}`); song = (Array.isArray(d.songs) ? d.songs : []).map(normalizeSong).filter(Boolean)[0] || null; } catch (_) { song = null; }
    }
    if (!song) return "missing";
    const ok = await playSong(song, state.queue.filter((s) => s.songId !== song.songId), { quiet: true });
    return ok ? "playing" : (state.blocked ? "blocked" : "error");
  }

  function togglePlay() {
    if (!state.song) return;
    primeEqContext();
    if (!audio.src) { playSong(state.song, state.queue); return; }
    if (audio.src && !audio.paused) audio.pause();
    else audio.play().catch(() => showToast("请先点击歌曲开始播放"));
  }

  /* v345：本地歌按「本地歌曲」列表顺序循环上下首，不依赖队列（刷新/暂停后队列可能被清空） */
  function localNeighbor(step) {
    if (!isLocal(state.song) || !state.local.length) return null;
    const i = state.local.findIndex((x) => x.songId === state.song.songId);
    const n = state.local.length;
    return state.local[((i < 0 ? -1 : i) + step + n * 2) % n] || null;
  }

  async function playNext() {
    if (state.queue.length) {
      await playSong(state.queue.shift(), state.queue);
      return;
    }
    const localNext = localNeighbor(1);
    if (localNext) { await playSong(localNext); return; }
    if (state.roam && state.song && state.connected && !isLocal(state.song)) {
      try {
        const data = await api(`/music/roam?id=${encodeURIComponent(state.song.songId)}`);
        if (data.song) { await playSong(data.song); return; }
      } catch (_) {}
    }
    // 1.0.39：队列空、没开漫游时也要有反应——按「喜欢/本地」顺序放下一首
    const pool = pickPool();
    if (pool.length && !(pool.length === 1 && state.song && pool[0].songId === state.song.songId)) {
      const i = state.song ? pool.findIndex((x) => x.songId === state.song.songId) : -1;
      const nextSong = pool[(i + 1 + pool.length) % pool.length];
      if (nextSong) { await playSong(nextSong); return; }
    }
    if (state.song && state.connected && !isLocal(state.song)) {
      try {
        const data = await api(`/music/roam?id=${encodeURIComponent(state.song.songId)}`);
        if (data.song) { await playSong(data.song); return; }
      } catch (_) {}
    }
    showToast("没有下一首了，先加几首到队列或喜欢");
    renderQueue();
  }

  function playPrevious() {
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    const localPrev = localNeighbor(-1);
    if (localPrev) { playSong(localPrev, state.queue); return; }
    const previous = state.history.pop();
    if (previous) playSong(previous, state.queue);
  }

  function addQueue(song) {
    const next = normalizeSong(song);
    if (!next) return;
    state.queue.push(next);
    savePlayerState();
    renderQueue();
    showToast("已加入播放队列");
  }

  async function toggleLike(song) {
    const next = normalizeSong(song);
    if (!next || !state.connected || isLocal(next)) return;
    const index = state.liked.findIndex((item) => item.songId === next.songId);
    try {
      if (index >= 0) {
        await apiPost("/music/playlist/remove", { songId: next.songId });
        state.liked.splice(index, 1);
        showToast("已移出喜欢");
      } else {
        await apiPost("/music/playlist/add", { song: next, by: "user" });
        state.liked.unshift(next);
        showToast("已加入喜欢");
      }
      saveLibrary();
      renderView(); renderCurrent(); notifyMusicChanged();
    } catch (error) { showToast(error.message || "歌单操作失败"); }
  }

  async function toggleRoam() {
    state.roam = !state.roam;
    savePlayerState();
    renderView();
    if (state.roam && !state.song) showToast("先播放一首歌，播完后会自动漫游");
  }

  async function loadLyrics(force = false) {
    if (!state.song) return;
    if (isLocal(state.song)) {
      const song = state.song;
      state.lyricHint = "";
      state.lyricsLoading = true;
      if (state.lyricsOpen) renderLyrics();
      try {
        let text = await localGet(`lyric:${song.songId}`).catch(() => "");
        if (!text && !force) {
          state.lyricHint = "正在网上找歌词…";
          if (state.lyricsOpen) renderLyrics();
          text = await fetchOnlineLyrics(song).catch(() => "");
          if (text) await localPut(`lyric:${song.songId}`, text).catch(() => {});
        }
        if (state.song?.songId !== song.songId) return;
        applyLyrics(parseAnyLyrics(text || ""), song.songId);
        state.lyricTranslations = new Map();
        state.lyricHint = state.lyrics.length ? "" : "没找到歌词，可以点「贴歌词」自己粘贴，或点「换一版歌词」再找";
      } finally {
        state.lyricsLoading = false;
        if (state.lyricsOpen) renderLyrics();
        renderCurrent();
        renderLyricTools();
      }
      return;
    }
    if (!state.connected) return;
    const songId = state.song.songId;
    state.lyricsLoading = true;
    if (state.lyricsOpen) renderLyrics();
    const song = state.song;
    try {
      // v361：在线歌也能「换一版歌词」——换过的版本存在 lyric:<id>，优先用它
      const saved = await localGet(`lyric:${songId}`).catch(() => "");
      if (saved) {
        if (state.song?.songId !== songId) return;
        applyLyrics(parseAnyLyrics(saved), songId);
        state.lyricTranslations = new Map();
      } else {
        const data = await api(`/music/lyric?id=${encodeURIComponent(songId)}`).catch(() => ({}));
        if (state.song?.songId !== songId) return;
        let lines = parseLrc(data.lrc || "");
        state.lyricTranslations = new Map(parseLrc(data.tlyric || "").map((line) => [Math.round(line.time * 100), line.text]));
        // 音源没给歌词 → 和本地歌一样去 lrclib 找一次（不存，下次仍先问音源）
        if (!lines.length && !force) {
          const text = await fetchOnlineLyrics(song).catch(() => "");
          if (state.song?.songId !== songId) return;
          lines = parseAnyLyrics(text);
          state.lyricTranslations = new Map();
        }
        applyLyrics(lines, songId);
      }
    } catch (_) {
      applyLyrics([], songId);
      state.lyricTranslations = new Map();
    } finally {
      state.lyricsLoading = false;
      if (state.lyricsOpen) renderLyrics();
      renderLyricTools();
    }
  }

  function openLyrics() {
    if (!state.song) return;
    state.lyricsOpen = true;
    renderLyrics();
    if (!state.lyrics.length && !state.lyricsLoading) loadLyrics();
  }

  function closeLyrics() {
    state.lyricsOpen = false;
    const sheet = $("music-lyrics");
    if (sheet) sheet.hidden = true;
  }

  function shareWithCompanion() {
    if (!state.song) return;
    const line = currentLyric()?.text;
    const message = [
      `【一起听歌】我现在在听《${state.song.name}》— ${state.song.artist}。`,
      line ? `此刻的歌词：${line}` : "陪我一起听一会儿。",
    ].join("\n");
    const input = $("input");
    if (input) {
      input.value = message;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    }
    state.sharedWithCompanion = true;
    if (state.connected && !isLocal(state.song)) apiPost("/music/listen-together", { ...state.song, roam: state.roam }).catch(() => {});
    close();
    showToast("已把这首歌放进聊天输入框");
  }

  function currentLyric() {
    if (state.lyricIndex < 0 || !state.lyrics[state.lyricIndex]) return null;
    return state.lyrics[state.lyricIndex];
  }

  function updateLyricProgress() {
    if (!state.lyrics.length || state.lyrics[0].time < 0) return;
    let index = -1;
    for (let i = state.lyrics.length - 1; i >= 0; i -= 1) {
      if (state.currentTime >= state.lyrics[i].time) { index = i; break; }
    }
    if (index === state.lyricIndex) return;
    state.lyricIndex = index;
    const lines = document.querySelectorAll(".music-lyric-line");
    lines.forEach((line, i) => line.classList.toggle("active", i === index));
    const active = lines[index];
    const container = $("music-lyrics-lines");
    if (active && container) container.scrollTo({ top: active.offsetTop - container.clientHeight / 2, behavior: "smooth" });
  }

  function renderCurrent() {
    const song = state.song;
    const cover = $("music-cover");
    const name = $("music-current-name");
    const artist = $("music-current-artist");
    const album = $("music-current-album");
    const seek = $("music-seek");
    const current = $("music-time-current");
    const total = $("music-time-total");
    const play = $("music-play-btn");
    const like = $("music-like-btn");
    if (!song) {
      if (cover) { cover.removeAttribute("src"); cover.classList.add("music-cover-placeholder"); cover.textContent = "♪"; }
      if (name) name.textContent = "选一首歌开始";
      if (artist) artist.textContent = "和顾祁砚一起听点什么";
      if (album) album.textContent = "";
      if (play) play.textContent = "▶";
      if (like) like.disabled = true;
    } else {
      if (cover) {
        cover.classList.remove("music-cover-placeholder");
        cover.textContent = "";
        cover.src = resolveUrl(song.cover);
        cover.onerror = () => { cover.removeAttribute("src"); cover.classList.add("music-cover-placeholder"); cover.textContent = "♪"; };
      }
      if (name) name.textContent = song.name;
      if (artist) artist.textContent = isLocal(song) && state.lyricHint ? `${song.artist} · ${state.lyricHint}` : song.artist;
      if (album) album.textContent = song.album ? `专辑 · ${song.album}` : "";
      if (play) play.textContent = state.playing ? "Ⅱ" : "▶";
      if (like && isLocal(song)) { like.disabled = true; like.textContent = "♡"; like.classList.remove("liked"); }
      else if (like) { like.disabled = false; like.textContent = isLiked(song) ? "♥" : "♡"; like.classList.toggle("liked", isLiked(song)); }
    }
    if (seek) seek.value = String(Math.round(state.progress * 1000));
    if (current) current.textContent = fmt(state.currentTime);
    if (total) total.textContent = fmt(state.duration);
    const versionBtn = $("music-version-btn");
    if (versionBtn) versionBtn.disabled = !song || versionBusy;
    const error = $("music-inline-error");
    if (error) { error.textContent = state.error || ""; error.hidden = !state.error; }
    const annotations = $("music-annotations");
    if (annotations && annotations.dataset.songId !== String(song?.songId || "")) renderAnnotations();
  }

  // 1.0.58：小浮窗 ✕——停歌、唱片收起；下次点歌（重新开始播放）再出来。
  let miniDismissed = false;
  function closeMiniPlayer() {
    try { audio.pause(); } catch (_) {}
    miniDismissed = true;
    renderMiniPlayer();
  }

  function renderMiniPlayer() {
    const mini = $("music-mini-player");
    if (!mini) return;
    if (miniDismissed && !audio.paused) miniDismissed = false;
    if (miniDismissed) { mini.hidden = true; return; }
    // v342：有歌在放（或放到一半暂停）才自动出现
    if (!state.song || (!state.connected && !isLocal(state.song)) || (!state.playing && !(state.currentTime > 0))) { mini.hidden = true; return; }
    mini.hidden = false;
    mini.classList.toggle("playing", !!state.playing);
    mini.classList.toggle("collapsed", localStorage.getItem("jyc_music_mini") === "collapsed");
    mini.style.setProperty("--music-progress", `${state.progress * 100}%`);
    const cover = $("music-mini-cover");
    if (cover) {
      const src = state.song.cover ? resolveUrl(state.song.cover) : "";
      if (!src) cover.removeAttribute("src");
      else if (cover.getAttribute("src") !== src) { cover.src = src; cover.onerror = () => cover.removeAttribute("src"); }
    }
    const lineText = currentLyric()?.text || state.song.name;
    const name = $("music-mini-name");
    if (name.textContent !== lineText) name.textContent = lineText;
    $("music-mini-artist").textContent = state.song.artist;
    $("music-mini-play").textContent = state.playing ? "Ⅱ" : "▶";
  }

  function renderAnnotations() {
    const box = $("music-annotations");
    if (!box) return;
    const song = state.song;
    if (!song || !window.JYCSongAnnotationBridge) { box.hidden = true; box.innerHTML = ""; box.dataset.songId = ""; return; }
    const notes = window.JYCSongAnnotationBridge.list(song) || [];
    box.hidden = false;
    box.dataset.songId = String(song.songId);
    box.innerHTML = `<div class="music-annotations-head"><span>✦ 这首歌的批注</span><small>${notes.length ? `${notes.length} 条` : "还没有"}</small></div>
      ${notes.length ? `<div class="music-annotation-list">${notes.map(note => `<div class="music-annotation"><div class="music-annotation-date">${esc(note.date || "")}</div><div class="music-annotation-text">${esc(note.text || "")}</div><button type="button" class="music-annotation-remove" data-music-annotation-remove="${esc(note.id)}" aria-label="删除批注">×</button></div>`).join("")}</div>` : `<p class="music-annotations-empty">记下一句只属于你们的时刻。</p>`}
      <form class="music-annotation-form" id="music-annotation-form"><input id="music-annotation-date" type="date" value="${new Date().toISOString().slice(0, 10)}" aria-label="批注日期"><input id="music-annotation-text" type="text" maxlength="240" placeholder="写一句此刻的心情或共同记忆" autocomplete="off"><button type="submit">添加</button></form>`;
    box.querySelector("#music-annotation-form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = box.querySelector("#music-annotation-text");
      const text = input?.value.trim();
      if (!text) return;
      window.JYCSongAnnotationBridge.add(song, text, box.querySelector("#music-annotation-date")?.value);
      renderAnnotations();
    });
    box.querySelectorAll("[data-music-annotation-remove]").forEach((button) => button.addEventListener("click", () => {
      window.JYCSongAnnotationBridge.remove(button.dataset.musicAnnotationRemove);
      renderAnnotations();
    }));
  }
  function isLiked(song) { return !!song && state.liked.some((item) => item.songId === song.songId); }

  function songRow(song, index, options = {}) {
    const liked = isLiked(song);
    const current = state.song?.songId === song.songId;
    const remove = options.remove ? `<button class="music-song-action danger" data-music-remove="${index}" title="移除">×</button>` : "";
    const queue = options.queue === false ? "" : `<button class="music-song-action" data-music-queue="${index}" title="加入队列">＋</button>`;
    return `<div class="music-song-row" data-music-song="${index}">
      ${song.cover ? `<img class="music-song-cover" src="${esc(resolveUrl(song.cover))}" alt="" loading="lazy">` : `<span class="music-song-cover empty">♪</span>`}
      <div class="music-song-info"><div class="music-song-name">${esc(song.name)}${current ? `<span class="music-current-badge">正在播放</span>` : ""}</div><div class="music-song-artist">${esc(song.artist)}${song.album ? ` · ${esc(song.album)}` : ""}</div></div>
      <div class="music-song-actions"><button class="music-song-action ${liked ? "liked" : ""}" data-music-like="${index}" title="喜欢">${liked ? "♥" : "♡"}</button>${queue}${remove}</div>
    </div>`;
  }

  function bindSongRows(container, songs, options = {}) {
    container.querySelectorAll("[data-music-song]").forEach((row) => {
      const index = Number(row.dataset.musicSong);
      row.querySelector(".music-song-cover")?.addEventListener("click", () => playSong(songs[index], options.playRest ? songs.slice(index + 1) : []));
      row.querySelector(".music-song-info")?.addEventListener("click", () => playSong(songs[index], options.playRest ? songs.slice(index + 1) : []));
    });
    container.querySelectorAll("[data-music-like]").forEach((button) => button.addEventListener("click", (event) => { event.stopPropagation(); toggleLike(songs[Number(button.dataset.musicLike)]); }));
    container.querySelectorAll("[data-music-queue]").forEach((button) => button.addEventListener("click", (event) => { event.stopPropagation(); addQueue(songs[Number(button.dataset.musicQueue)]); }));
    container.querySelectorAll("[data-music-remove]").forEach((button) => button.addEventListener("click", (event) => { event.stopPropagation(); removeQueue(Number(button.dataset.musicRemove)); }));
  }

  function renderDiscover() {
    const view = $("music-view");
    if (!view) return;
    const results = state.searchResults;
    const recent = state.recent;
    view.innerHTML = `<div class="music-discover-head">
      <form class="music-search-form" id="music-search-form"><span>⌕</span><input id="music-search-input" value="${esc(state.query)}" placeholder="在网易云搜歌曲或歌手" autocomplete="off"><button type="submit">${state.searching ? "…" : "搜索"}</button></form>
      <button type="button" class="music-roam-btn ${state.roam ? "active" : ""}" id="music-roam-btn">✦ ${state.roam ? "已开启漫游" : "播完漫游"}</button>
    </div>
    ${state.error ? `<div class="music-error">${esc(state.error)}</div>` : ""}
    ${results.length ? `<div class="music-section-label">搜索结果</div><div class="music-song-list" id="music-result-list">${results.map((song, i) => songRow(song, i, { playRest: true })).join("")}</div>` : ""}
    ${!results.length && recent.length ? `<div class="music-section-label">最近听过</div><div class="music-song-list" id="music-recent-list">${recent.slice(0, 5).map((song, i) => songRow(song, i, { playRest: false })).join("")}</div>` : ""}
    ${!results.length ? homeDiscoverHtml() : ""}`;
    $("music-search-form")?.addEventListener("submit", (event) => { event.preventDefault(); searchSongs($("music-search-input")?.value); });
    $("music-roam-btn")?.addEventListener("click", toggleRoam);
    if (results.length) bindSongRows($("music-result-list"), results, { playRest: true });
    else if (recent.length) bindSongRows($("music-recent-list"), recent, { playRest: false });
    if (!results.length) bindHomeDiscover(view);
  }

  /* 1.0.34：「搜索」首页直接逛网易云 —— 推荐 / 排行榜 / 热门分类，点进去整单播放 */
  const HOME_SRC = [["rec", "推荐"], ["top", "排行榜"], ["hot", "热门"]];
  function homeDiscoverHtml() {
    const key = keyOf(ne.home, ne.homeCat, "");
    if (!ne.lists[key] && !ne.loading) setTimeout(() => loadDiscover(false, ne.home, ne.homeCat, ""), 0);
    const list = ne.lists[key] || [];
    return `<div class="music-section-label" style="margin-top:14px">逛逛网易云歌单</div>
      <div class="music-ne-chips">${HOME_SRC.map(([k, t]) => `<button type="button" class="music-ne-chip${ne.home === k ? " on" : ""}" data-home-src="${k}">${t}</button>`).join("")}</div>
      ${ne.home === "hot" ? `<div class="music-ne-chips cats">${NE_CATS.map((c) => `<button type="button" class="music-ne-chip small${ne.homeCat === c ? " on" : ""}" data-home-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
      ${list.length ? `<div id="music-home-pl">${plRows(list, ne.home)}</div>` : `<div class="music-empty"><div>${ne.loading ? "读取中…" : (ne.error ? esc(ne.error) : "这里没找到歌单")}</div></div>`}
      ${list.length && ne.moreOf[key] ? `<button type="button" class="music-ne-more" id="music-home-more">${ne.loading ? "读取中…" : "加载更多"}</button>` : ""}`;
  }
  function bindHomeDiscover(view) {
    const key = keyOf(ne.home, ne.homeCat, "");
    const list = ne.lists[key] || [];
    view.querySelectorAll("[data-home-src]").forEach((b) => b.addEventListener("click", () => { ne.home = b.dataset.homeSrc; ne.error = ""; renderView(); }));
    view.querySelectorAll("[data-home-cat]").forEach((b) => b.addEventListener("click", () => { ne.homeCat = b.dataset.homeCat; ne.error = ""; renderView(); }));
    $("music-home-more")?.addEventListener("click", () => loadDiscover(true, ne.home, ne.homeCat, ""));
    $("music-home-pl")?.querySelectorAll("[data-ne-pl]").forEach((row) => row.addEventListener("click", () => { ne.back = "search"; state.activeTab = "netease"; openNeteasePlaylist(list[Number(row.dataset.nePl)]); }));
  }

  /* 1.0.20 网易云歌单：读她网易云账号里的歌单（含「我喜欢的音乐」），点进去整单播放
     1.0.33：还能逛公开歌单 —— 推荐 / 排行榜 / 热门（按分类）/ 搜歌单 */
  const NE_CATS = ["全部", "华语", "流行", "欧美", "粤语", "日语", "韩语", "民谣", "R&B/Soul", "说唱", "摇滚", "电子", "轻音乐", "古风", "影视原声", "ACG", "治愈", "伤感", "浪漫", "夜晚", "学习", "放松", "怀旧"];
  const NE_SRC = [["mine", "我的"], ["rec", "推荐"], ["top", "排行榜"], ["hot", "热门"]];
  const ne = { playlists: null, open: null, songs: [], loading: false, error: "", src: "mine", cat: "全部", q: "", lists: {}, moreOf: {}, home: "rec", homeCat: "全部", back: "" };
  const keyOf = (src, cat, q) => src === "hot" ? "hot:" + cat : src === "search" ? "search:" + q : src;
  const neKey = () => keyOf(ne.src, ne.cat, ne.q);
  async function loadNeteasePlaylists(force = false) {
    if (ne.loading || (ne.playlists && !force)) return;
    ne.loading = true; ne.error = ""; renderView();
    try { const d = await api("/music/netease/playlists"); ne.playlists = d.playlists || []; ne.error = d.error || ""; }
    catch (e) { ne.error = e?.message || "歌单读不到"; ne.playlists = ne.playlists || []; }
    ne.loading = false; renderView();
  }
  async function loadDiscover(more = false, src = ne.src, cat = ne.cat, q = ne.q) {
    if (ne.loading) return;
    const key = keyOf(src, cat, q);
    const prev = ne.lists[key] || [];
    if (!more && ne.lists[key]) return;
    ne.loading = true; ne.error = ""; renderView();
    try {
      const qs = new URLSearchParams({ type: src, offset: String(more ? prev.length : 0) });
      if (src === "hot") qs.set("cat", cat);
      if (src === "search") qs.set("q", q);
      const d = await api("/music/netease/discover?" + qs.toString());
      const got = d.playlists || [];
      ne.lists[key] = more ? prev.concat(got.filter((x) => !prev.some((y) => y.id === x.id))) : got;
      ne.moreOf[key] = (src === "hot" || src === "search") && got.length >= 30;
      if (d.error) ne.error = d.error;
    } catch (e) { ne.error = e?.message || "歌单读不到"; ne.lists[key] = prev; }
    ne.loading = false; renderView();
  }
  async function openNeteasePlaylist(pl) {
    ne.open = pl; ne.songs = []; ne.loading = true; ne.error = ""; renderView();
    try { const d = await api("/music/netease/playlist?id=" + encodeURIComponent(pl.id)); ne.songs = d.songs || []; }
    catch (e) { ne.error = e?.message || "这个歌单读不到"; }
    ne.loading = false; renderView();
  }
  const fmtPlays = (n) => n >= 1e8 ? (n / 1e8).toFixed(1) + "亿次" : n >= 1e4 ? Math.round(n / 1e4) + "万次" : n ? n + "次" : "";
  function plRows(list, src = ne.src) {
    return `<div class="music-song-list">${list.map((pl, i) => `<div class="music-song-row" data-ne-pl="${i}">
        ${pl.cover ? `<img class="music-song-cover" src="${esc(pl.cover)}" alt="" loading="lazy">` : `<span class="music-song-cover empty">♪</span>`}
        <div class="music-song-info"><div class="music-song-name">${pl.liked ? "♥ " : ""}${esc(pl.name)}</div><div class="music-song-artist">${[pl.count ? pl.count + " 首" : "", src === "mine" ? (pl.mine ? "" : "收藏的") : fmtPlays(pl.plays), pl.note || ""].filter(Boolean).map(esc).join(" · ")}</div></div></div>`).join("")}</div>`;
  }
  function renderNetease() {
    const view = $("music-view");
    if (!view) return;
    if (ne.open) {
      view.innerHTML = `<div class="music-queue-head"><button type="button" id="music-ne-back">← ${ne.back === "search" ? "返回" : "歌单"}</button><div class="music-section-label">${esc(ne.open.name)} · ${ne.loading ? "读取中…" : ne.songs.length + " 首"}</div>${ne.songs.length ? `<button type="button" id="music-ne-playall">全部播放</button>` : ""}</div>
        ${ne.error ? `<div class="music-error">${esc(ne.error)}</div>` : ""}
        ${ne.songs.length ? `<div class="music-song-list" id="music-ne-list">${ne.songs.map((song, i) => songRow(song, i, { playRest: true })).join("")}</div>` : ""}`;
      $("music-ne-back")?.addEventListener("click", () => { ne.open = null; ne.songs = []; ne.error = ""; if (ne.back) { state.activeTab = ne.back; ne.back = ""; } renderView(); });
      $("music-ne-playall")?.addEventListener("click", () => playSong(ne.songs[0], ne.songs.slice(1)));
      if (ne.songs.length) bindSongRows($("music-ne-list"), ne.songs, { playRest: true });
      return;
    }
    if (ne.src === "mine" && !ne.playlists && !ne.loading) { loadNeteasePlaylists(); return; }
    if (ne.src !== "mine" && !ne.lists[neKey()] && !ne.loading) { loadDiscover(); return; }
    const list = ne.src === "mine" ? (ne.playlists || []) : (ne.lists[neKey()] || []);
    const label = ne.src === "mine" ? "我的歌单" : ne.src === "rec" ? "推荐歌单" : ne.src === "top" ? "排行榜" : ne.src === "hot" ? "热门 · " + ne.cat : "「" + ne.q + "」的歌单";
    // 1.0.32：顶部搜索框；1.0.33：可以搜歌，也可以搜歌单
    view.innerHTML = `<form class="music-search-form" id="music-ne-search-form"><span>⌕</span><input id="music-ne-search-input" placeholder="搜歌曲、歌手或歌单" autocomplete="off" value="${esc(ne.src === "search" ? ne.q : "")}"><button type="submit">搜歌</button><button type="button" id="music-ne-search-pl">搜歌单</button></form>
      <div class="music-ne-chips">${NE_SRC.map(([k, t]) => `<button type="button" class="music-ne-chip${ne.src === k ? " on" : ""}" data-ne-src="${k}">${t}</button>`).join("")}</div>
      ${ne.src === "hot" ? `<div class="music-ne-chips cats">${NE_CATS.map((c) => `<button type="button" class="music-ne-chip small${ne.cat === c ? " on" : ""}" data-ne-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
      <div class="music-queue-head"><div class="music-section-label">${esc(label)}${list.length ? " · " + list.length + " 个" : ""}</div><button type="button" id="music-ne-refresh">${ne.loading ? "…" : "刷新"}</button></div>
      ${ne.error ? `<div class="music-error">${esc(ne.error)}</div>` : ""}
      ${list.length ? plRows(list) : (!ne.loading && !ne.error ? `<div class="music-empty"><div><strong>${ne.src === "mine" ? "还没有歌单" : "这里没找到歌单"}</strong>${ne.src === "mine" ? "在网易云里建的歌单、收藏的歌单都会出现在这里。" : "换个分类或关键词试试。"}</div></div>` : (ne.loading ? `<div class="music-empty"><div>读取中…</div></div>` : ""))}
      ${list.length && ne.src !== "mine" && ne.moreOf[neKey()] ? `<button type="button" class="music-ne-more" id="music-ne-more">${ne.loading ? "读取中…" : "加载更多"}</button>` : ""}`;
    $("music-ne-search-form")?.addEventListener("submit", (event) => { event.preventDefault(); const q = $("music-ne-search-input")?.value; if (!String(q || "").trim()) return; state.activeTab = "search"; searchSongs(q); });
    $("music-ne-search-pl")?.addEventListener("click", () => { const q = String($("music-ne-search-input")?.value || "").trim(); if (!q) return; ne.src = "search"; ne.q = q; delete ne.lists[neKey()]; ne.error = ""; loadDiscover(); });
    view.querySelectorAll("[data-ne-src]").forEach((b) => b.addEventListener("click", () => { ne.src = b.dataset.neSrc; ne.error = ""; renderView(); }));
    view.querySelectorAll("[data-ne-cat]").forEach((b) => b.addEventListener("click", () => { ne.cat = b.dataset.neCat; ne.error = ""; renderView(); }));
    $("music-ne-refresh")?.addEventListener("click", () => { if (ne.src === "mine") loadNeteasePlaylists(true); else { delete ne.lists[neKey()]; loadDiscover(); } });
    $("music-ne-more")?.addEventListener("click", () => loadDiscover(true));
    view.querySelectorAll("[data-ne-pl]").forEach((row) => row.addEventListener("click", () => { ne.back = ""; openNeteasePlaylist(list[Number(row.dataset.nePl)]); }));
  }

  function renderLiked() {
    const view = $("music-view");
    if (!view) return;
    view.innerHTML = state.liked.length
      ? `<div class="music-section-label">我的喜欢 · ${state.liked.length} 首</div><div class="music-song-list" id="music-liked-list">${state.liked.map((song, i) => songRow(song, i, { playRest: true })).join("")}</div>`
      : `<div class="music-empty"><div><strong>喜欢列表还是空的</strong>在发现页给歌曲点一下 ♡，它会留在这里。</div></div>`;
    if (state.liked.length) bindSongRows($("music-liked-list"), state.liked, { playRest: true });
  }

  function removeQueue(index) {
    state.queue.splice(index, 1);
    savePlayerState();
    renderQueue();
  }

  function renderQueue() {
    if (state.activeTab !== "queue") return;
    const view = $("music-view");
    if (!view) return;
    view.innerHTML = `<div class="music-queue-head"><div class="music-section-label">待播队列 · ${state.queue.length} 首</div><button type="button" id="music-clear-queue">清空</button></div>
      ${state.queue.length ? `<div class="music-song-list" id="music-queue-list">${state.queue.map((song, i) => songRow(song, i, { queue: false, remove: true })).join("")}</div>` : `<div class="music-empty"><div><strong>队列是空的</strong>在搜索结果里点 ＋，把想听的歌排进来。</div></div>`}`;
    $("music-clear-queue")?.addEventListener("click", () => { state.queue = []; savePlayerState(); renderQueue(); });
    if (state.queue.length) bindSongRows($("music-queue-list"), state.queue, { queue: false, remove: true });
  }

  function renderLocal() {
    const view = $("music-view");
    if (!view) return;
    const songs = state.local;
    if (!songs.length) state.localManage = false;
    const manage = state.localManage;
    const picked = songs.filter((s) => state.localSelected.has(s.songId)).length;
    const allOn = songs.length > 0 && picked === songs.length;
    const head = manage
      ? `<div class="music-queue-head"><div class="music-section-label">管理 · 已选 ${picked} / ${songs.length} 首</div><div class="music-head-actions"><button type="button" id="music-local-selall">${allOn ? "取消全选" : "全选"}</button><button type="button" class="danger" id="music-local-delsel"${picked ? "" : " disabled"}>删除选中（${picked}）</button><button type="button" class="strong" id="music-local-done">完成</button></div></div>`
      : `<div class="music-queue-head"><div class="music-section-label">本地歌曲 · ${songs.length} 首</div><div class="music-head-actions">${songs.length ? `<button type="button" id="music-local-manage">管理</button>` : ""}<button type="button" id="music-local-import">＋ 导入</button></div></div>`;
    view.innerHTML = `${head}
      ${songs.length ? `<div class="music-song-list${manage ? " managing" : ""}" id="music-local-list">${songs.map((song, i) => {
        const current = state.song?.songId === song.songId;
        const sel = state.localSelected.has(song.songId);
        const actions = manage
          ? `<span class="music-check${sel ? " on" : ""}" role="checkbox" aria-checked="${sel}" aria-label="选中">${sel ? "✓" : ""}</span>`
          : `<button class="music-song-action" data-music-lyricfile="${i}" title="配歌词">词</button><button class="music-song-action danger" data-music-local-del="${i}" title="删除">×</button>`;
        return `<div class="music-song-row${manage && sel ? " selected" : ""}" ${manage ? `data-music-pick="${i}"` : `data-music-song="${i}"`}><span class="music-song-cover empty">♪</span><div class="music-song-info"><div class="music-song-name">${esc(song.name)}${current ? `<span class="music-current-badge">正在播放</span>` : ""}</div><div class="music-song-artist">${esc(song.artist)}</div></div><div class="music-song-actions">${actions}</div></div>`;
      }).join("")}</div>` : `<div class="music-empty"><div><strong>还没有本地歌</strong>点「＋ 导入」从「文件」里选 mp3，可以连同同名 .lrc 歌词一起选；没歌词会自动上网找。</div></div>`}`;
    $("music-local-import")?.addEventListener("click", () => pickLocalFiles());
    $("music-local-manage")?.addEventListener("click", () => { state.localManage = true; state.localSelected.clear(); renderLocal(); });
    $("music-local-done")?.addEventListener("click", () => { state.localManage = false; state.localSelected.clear(); renderLocal(); });
    $("music-local-selall")?.addEventListener("click", () => {
      if (allOn) state.localSelected.clear(); else songs.forEach((s) => state.localSelected.add(s.songId));
      renderLocal();
    });
    $("music-local-delsel")?.addEventListener("click", removeLocalSelected);
    if (!songs.length) return;
    if (manage) {
      view.querySelectorAll("[data-music-pick]").forEach((row) => row.addEventListener("click", () => {
        const song = songs[Number(row.dataset.musicPick)];
        if (!song) return;
        if (state.localSelected.has(song.songId)) state.localSelected.delete(song.songId); else state.localSelected.add(song.songId);
        renderLocal();
      }));
      return;
    }
    bindSongRows($("music-local-list"), songs, { playRest: true });
    view.querySelectorAll("[data-music-local-del]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); removeLocal(Number(b.dataset.musicLocalDel)); }));
    view.querySelectorAll("[data-music-lyricfile]").forEach((b) => b.addEventListener("click", async (e) => {
      e.stopPropagation();
      const song = songs[Number(b.dataset.musicLyricfile)];
      if (!song) return;
      const input = document.createElement("input");
      input.type = "file";
      input.addEventListener("change", async () => {
        const f = input.files?.[0];
        if (!f) return;
        const text = await f.text();
        if (!parseAnyLyrics(text).length) { showToast("这个歌词文件是空的"); return; }
        await localPut(`lyric:${song.songId}`, text);
        lyricCands.delete(song.songId);
        setOffset(song.songId, 0);
        if (state.song?.songId === song.songId) await loadLyrics(true);
        showToast("歌词已保存");
      });
      input.click();
    }));
  }

  function renderView() {
    const view = $("music-view");
    if (!view) return;
    if (!state.connected && state.activeTab !== "local") state.activeTab = "local";
    document.querySelectorAll("[data-music-tab]").forEach((tab) => { if (tab.dataset.musicTab !== "local") tab.style.display = state.connected ? "" : "none"; });
    const localCount = $("music-local-count");
    if (localCount) localCount.textContent = String(state.local.length);
    if (state.activeTab === "local") { renderLocal(); document.querySelectorAll("[data-music-tab]").forEach((tab) => tab.classList.toggle("active", tab.dataset.musicTab === "local")); return; }
    if (!state.connected) return;
    if (state.activeTab === "netease") renderNetease();
    else if (state.activeTab === "liked") renderLiked();
    else if (state.activeTab === "queue") renderQueue();
    else renderDiscover();
    document.querySelectorAll("[data-music-tab]").forEach((tab) => tab.classList.toggle("active", tab.dataset.musicTab === state.activeTab));
    const likedCount = $("music-liked-count");
    const queueCount = $("music-queue-count");
    if (likedCount) likedCount.textContent = String(state.liked.length);
    if (queueCount) queueCount.textContent = String(state.queue.length);
  }

  /** 自己贴歌词：在线歌和本地歌都存进 lyric:<id>，之后优先用它（支持带时间轴的 LRC 或纯文本） */
  function pasteLyrics() {
    const song = state.song;
    if (!song) return;
    const wrap = document.createElement("div");
    wrap.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:20px;";
    wrap.innerHTML = `<div style="background:var(--card,#fff);color:inherit;border-radius:16px;padding:16px;width:100%;max-width:420px;box-shadow:0 10px 40px rgba(0,0,0,.2);"><div style="font-weight:600;margin-bottom:6px;">给《${esc(song.name)}》贴歌词</div><div style="font-size:12px;opacity:.7;margin-bottom:8px;">纯文字或带时间的 LRC 都行，留空保存就恢复自动找。</div><textarea style="width:100%;height:240px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(0,0,0,.15);padding:10px;font-size:14px;" placeholder="把歌词粘贴到这里"></textarea><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:10px;"><button type="button" data-act="cancel">取消</button><button type="button" data-act="save" style="font-weight:600;">保存</button></div></div>`;
    document.body.appendChild(wrap);
    const ta = wrap.querySelector("textarea");
    localGet(`lyric:${song.songId}`).then((t) => { if (t && !ta.value) ta.value = t; }).catch(() => {});
    const close = () => wrap.remove();
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });
    wrap.querySelector('[data-act="cancel"]').addEventListener("click", close);
    wrap.querySelector('[data-act="save"]').addEventListener("click", async () => {
      const text = ta.value.trim();
      if (text && !parseAnyLyrics(text).length) { showToast("没认出歌词内容"); return; }
      if (text) await localPut(`lyric:${song.songId}`, text).catch(() => {});
      else await localDel(`lyric:${song.songId}`);
      lyricCands.delete(song.songId);
      setOffset(song.songId, 0);
      close();
      if (state.song?.songId === song.songId) await loadLyrics(!!text);
      showToast(text ? "歌词已保存" : "已恢复自动找歌词");
    });
    setTimeout(() => ta.focus(), 50);
  }

  function renderLyrics() {
    const sheet = $("music-lyrics");
    if (!sheet || !state.song) return;
    sheet.hidden = false;
    $("music-lyrics-name").textContent = state.song.name;
    $("music-lyrics-artist").textContent = state.song.artist;
    const cover = $("music-lyrics-cover");
    if (cover) { cover.src = resolveUrl(state.song.cover); cover.onerror = () => cover.removeAttribute("src"); }
    renderLyricTools();
    const lines = $("music-lyrics-lines");
    if (!lines) return;
    if (state.lyricsLoading && !state.lyrics.length) { lines.innerHTML = `<div class="music-empty">歌词加载中…</div>`; return; }
    if (!state.lyrics.length) { lines.innerHTML = `<div class="music-empty">${esc(state.lyricHint || "这首歌暂时没有同步歌词")}</div>`; return; }
    lines.innerHTML = state.lyrics.map((line, index) => {
      const translated = state.lyricTranslations.get(Math.round((line.t0 ?? line.time) * 100));
      return `<div class="music-lyric-line ${index === state.lyricIndex ? "active" : ""}" data-music-lyric="${index}">${esc(line.text)}${translated ? `<div class="music-lyric-trans">${esc(translated)}</div>` : ""}</div>`;
    }).join("");
    lines.querySelectorAll("[data-music-lyric]").forEach((line) => line.addEventListener("click", () => { const item = state.lyrics[Number(line.dataset.musicLyric)]; if (item && item.time >= 0) audio.currentTime = item.time; }));
  }

  function render() {
    const panel = $("music-panel");
    if (!panel) return;
    if (!state.connected) {
      $("music-connect-card").hidden = !!state.local.length && !$("music-connect-card").dataset.editing;
      $("music-app").hidden = !state.local.length && !isLocal(state.song);
      const base = $("music-base-url");
      const token = $("music-token");
      if (base && document.activeElement !== base) base.value = state.config.baseUrl;
      if (token && document.activeElement !== token) token.value = state.config.token;
      if (!$("music-app").hidden) renderView();
    } else {
      $("music-app").hidden = false;
      if (!$("music-connect-card").dataset.editing) $("music-connect-card").hidden = true;
      renderView();
    }
    renderCurrent();
    renderMiniPlayer();
    renderQueue();
    setStatus(state.connected ? "已连接 Eryu" : (state.error || "未连接音乐服务"), !!state.error);
  }

  async function open() {
    state.open = true;
    state.openedFromDashboard = !!window.JYCDashboard?.isOpen?.();
    const panel = $("music-panel");
    if (!panel) return;
    panel.classList.add("open");
    panel.hidden = false;
    document.body.classList.add("music-open");
    if (!state.song) restorePlayerState();
    render();
    if (state.config.baseUrl && state.config.token && !state.connected) {
      setStatus("正在连接…");
      await testConnection(state.config, false);
    }
  }

  /** 1.0.44：唱片机上的搜索按钮 → 打开播放器直接到网易云搜歌 */
  async function openSearch() {
    state.activeTab = "search";
    await open();
    // 刚打开时还没连上会被切到「本地」，连上后再切回搜索
    if (state.connected && state.activeTab !== "search") { state.activeTab = "search"; renderView(); }
    setTimeout(() => { const input = $("music-search-input"); if (input) { input.focus(); input.select?.(); } }, 60);
  }

  function close() {
    state.open = false;
    closeLyrics();
    const panel = $("music-panel");
    if (panel) { panel.classList.remove("open"); panel.hidden = true; }
    document.body.classList.remove("music-open");
    if (state.openedFromDashboard) window.dispatchEvent(new CustomEvent("jyc:dashboard-open"));
    window.dispatchEvent(new CustomEvent("jyc:music-closed"));   // 1.0.120 小手机「听歌」：关掉听歌房后问要不要分享
  }

  /** v343：一起听歌——每轮注入系统提示，让 TA 知道正在放什么、唱到哪句、歌单里有什么 */
  function promptNote(opts = {}) {
    const song = state.song;
    if (!song || !state.playing) return "";
    const artistPart = song.artist && song.artist !== "本地音乐" && song.artist !== "未知歌手" ? `— ${song.artist}` : "";
    // 1.0.36 剧场里这首歌是这一幕的背景配乐：只烘托氛围，不让角色跳出戏去聊「一起听歌」
    if (opts.theater) return `【背景配乐】这一幕正响着《${song.name}》${artistPart}。它只是剧情的背景音乐，用来烘托氛围；剧中人物不一定听得到，不要跳出剧情去聊放歌这件事，除非剧情里本来就在放音乐。`;
    const parts = [`【一起听歌】她正在放《${song.name}》${artistPart}，放到 ${fmt(state.currentTime)}${state.duration ? ` / ${fmt(state.duration)}` : ""}。你们像是在一起听。`];
    const lines = state.lyrics || [];
    if (lines.length && lines[0].time >= 0) {
      const i = state.lyricIndex;
      if (i < 0) parts.push("前奏中，还没唱到歌词。");
      else {
        const from = Math.max(0, i - 2), to = Math.min(lines.length, i + 3);
        parts.push("现在唱到（▶ 是这一句）：\n" + lines.slice(from, to).map((l, k) => (from + k === i ? "▶ " : "  ") + l.text).join("\n"));
      }
    } else if (lines.length) {
      let text = lines.map((l) => l.text).join(" / ");
      if (text.length > 600) text = text.slice(0, 600) + "…";
      parts.push("这首歌的歌词：" + text);
    }
    const list = (isLocal(song) ? state.local : state.queue).map((x) => x.name).filter(Boolean);
    if (list.length) parts.push(`${isLocal(song) ? "她的本地歌单" : "接下来的队列"}（${list.length} 首）：${list.slice(0, 20).join("、")}${list.length > 20 ? "…" : ""}`);
    parts.push("可以自然地聊这首歌、顺着歌词说点什么，别每条都提，别编造没给你的歌词，不要提“系统”“注入”“字段”。");
    return parts.join("\n");
  }

  function summary() {
    return { connected: state.connected, song: state.song, queueCount: state.queue.length, likedCount: state.liked.length, localCount: state.local.length };
  }

  /* ---- 1.0.61 音效（EQ）----
   * 原声 = 不建 AudioContext、不带 crossOrigin，和以前一模一样。
   * 选了别的模式才建图；把元素接进 Web Audio 不可逆，所以只在 context 已 running、
   * 且远程音源是带 crossOrigin 成功加载的（readyState ≥ 1）时才接，绝不把一首歌接成静音。 */
  let eqMode = loadEqMode();
  let eqCtx = null;
  let eqGraph = null;
  let eqQuiet = false;
  let eqGestureArmed = false;
  function eqResume() {
    if (eqCtx && eqCtx.state !== "running" && eqCtx.state !== "closed") eqCtx.resume().catch(() => {});
  }
  function ensureEqContext() {
    if (eqCtx && eqCtx.state !== "closed") return eqCtx;
    eqCtx = makeContext();
    if (eqCtx) {
      eqCtx.onstatechange = () => {
        // iOS 来电/锁屏会把 context 挂起（suspended / interrupted）；歌还在放就试着叫醒
        if (eqCtx && eqGraph && !audio.paused && (eqCtx.state === "suspended" || eqCtx.state === "interrupted")) eqResume();
      };
    }
    return eqCtx;
  }
  /** 在用户手势的同步部分调用：iOS 只允许手势里创建/恢复的 context 出声 */
  function primeEqContext() {
    if (eqMode === EQ_FLAT && !eqGraph) return;
    ensureEqContext();
    eqResume();
  }
  function armEqGesture() {
    if (eqGestureArmed) return;
    eqGestureArmed = true;
    const kinds = ["pointerdown", "touchend", "keydown"];
    const handler = () => {
      eqGestureArmed = false;
      kinds.forEach((k) => document.removeEventListener(k, handler, true));
      primeEqContext();
      attachEq().catch(() => {});
    };
    kinds.forEach((k) => document.addEventListener(k, handler, true));
  }
  async function attachEq() {
    if (eqGraph) { applyPresetToNodes(eqGraph, eqMode, eqGraph.ctx.currentTime); eqResume(); return true; }
    if (eqMode === EQ_FLAT || !audio.src) return false;
    if (isRemoteSrc(audio.src) && (audio.crossOrigin !== "anonymous" || audio.readyState < 1)) return false;
    const ctx = ensureEqContext();
    if (!ctx) { showToast("这个浏览器不支持音效，先用原声"); return false; }
    if (!(await resumeContext(ctx))) { armEqGesture(); return false; }
    if (eqGraph) return true;
    try { eqGraph = buildGraph(ctx, audio, eqMode); return true; }
    catch (_) { return false; }
  }
  /** 拆掉音效图：换一个干净的 <audio>（元素一旦接进 Web Audio 就拆不回来） */
  function dropEqGraph() {
    const old = audio;
    audio = new Audio();
    audio.preload = "metadata";
    wireAudio(audio);
    try { old.pause(); old.removeAttribute("src"); old.load(); } catch (_) {}
    try { eqGraph?.ctx.close(); } catch (_) {}
    eqGraph = null;
    eqCtx = null;
  }
  function waitLoaded(el, ms = 15000) {
    return new Promise((resolve, reject) => {
      if (el.readyState >= 1) { resolve(); return; }
      const done = (ok) => { clearTimeout(timer); el.removeEventListener("loadedmetadata", onOk); el.removeEventListener("error", onErr); ok ? resolve() : reject(new Error("load failed")); };
      const onOk = () => done(true), onErr = () => done(false);
      const timer = setTimeout(() => done(false), ms);
      el.addEventListener("loadedmetadata", onOk);
      el.addEventListener("error", onErr);
    });
  }
  /** 换源并播放；开着音效时远程源带 crossOrigin，不通就退回原声 */
  async function loadAndPlay(url, remote) {
    // 回到原声后，下一首在前台换回干净元素，恢复默认路径（后台不换，免得 iOS 拒绝新元素播放）
    if (eqGraph && eqMode === EQ_FLAT && document.visibilityState === "visible") dropEqGraph();
    const cors = wantsCors({ mode: eqMode, graphAttached: !!eqGraph, remote });
    if (cors) audio.crossOrigin = "anonymous"; else audio.removeAttribute("crossorigin");
    audio.src = url;
    try {
      await audio.play();
    } catch (error) {
      if (!cors || !error || error.name === "NotAllowedError" || error.name === "AbortError") throw error;
      await corsFallback(url);
      return;
    }
    if (eqMode !== EQ_FLAT) attachEq().catch(() => {});
  }
  async function corsFallback(url, at = 0, resume = true) {
    eqQuiet = true;
    try {
      if (eqGraph) dropEqGraph();
      audio.removeAttribute("crossorigin");
      audio.src = url;
      if (at) { await waitLoaded(audio).catch(() => {}); try { audio.currentTime = at; } catch (_) {} }
      if (resume) await audio.play();
      state.error = "";
      renderCurrent();
      showToast("这首歌的音源不支持音效，已用原声播放");
    } finally { eqQuiet = false; }
  }
  /** 正在放的远程歌没带 crossOrigin：原地重载一次（同位置），能过 CORS 才接音效 */
  async function reloadWithCors() {
    const url = audio.src, at = audio.currentTime || 0, wasPlaying = !audio.paused;
    eqQuiet = true;
    try {
      audio.crossOrigin = "anonymous";
      audio.src = url;
      await waitLoaded(audio);
      try { audio.currentTime = at; } catch (_) {}
      if (wasPlaying) await audio.play();
      return true;
    } catch (_) {
      await corsFallback(url, at, wasPlaying).catch(() => {});
      return false;
    } finally { eqQuiet = false; }
  }
  async function setEqMode(mode) {
    eqMode = normalizeEqMode(mode);
    saveEqMode(eqMode);
    renderEq();
    if (eqGraph) { applyPresetToNodes(eqGraph, eqMode, eqGraph.ctx.currentTime); eqResume(); return; }
    if (eqMode === EQ_FLAT) return;
    primeEqContext(); // 还在点击手势里
    if (audio.src && isRemoteSrc(audio.src) && audio.crossOrigin !== "anonymous") {
      if (!(await reloadWithCors())) return;
    }
    await attachEq();
  }
  function renderEq() {
    const row = $("music-eq-row");
    if (!row) return;
    const html = `<span class="music-eq-label">音效</span>${EQ_PRESETS.map((p) => `<button type="button" class="music-ne-chip small${p.id === eqMode ? " on" : ""}" data-music-eq="${p.id}" role="radio" aria-checked="${p.id === eqMode}">${esc(p.label)}</button>`).join("")}`;
    if (row.innerHTML !== html) row.innerHTML = html;
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && eqGraph) eqResume(); });
  }

  function wireAudio(el) {
    el.addEventListener("timeupdate", () => {
      if (el !== audio) return;
      state.currentTime = audio.currentTime || 0;
      state.duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      state.progress = state.duration ? state.currentTime / state.duration : 0;
      updateLyricProgress();
      renderCurrent(); renderMiniPlayer();
      if (state.lyricsOpen) {
        const seek = $("music-lyrics-seek");
        if (seek) seek.value = String(Math.round(state.progress * 1000));
      }
    });
    el.addEventListener("play", () => { if (el !== audio) return; eqResume(); if (typeof navigator !== "undefined" && navigator.mediaSession) navigator.mediaSession.playbackState = "playing"; state.playing = true; renderCurrent(); renderMiniPlayer(); });
    el.addEventListener("pause", () => { if (el !== audio) return; if (typeof navigator !== "undefined" && navigator.mediaSession) navigator.mediaSession.playbackState = "paused"; state.playing = false; renderCurrent(); renderMiniPlayer(); });
    el.addEventListener("ended", () => {
      if (el !== audio) return;
      state.playing = false;
      if (state.song && state.sharedWithCompanion) apiPost("/music/listen-complete", { songId: state.song.songId, source: "together" }).catch(() => {});
      playNext();
    });
    el.addEventListener("error", () => { if (el !== audio || !audio.src || eqQuiet) return; state.error = isLocal(state.song) ? "本地文件读不出来，可能格式不支持" : "音频加载失败，这首歌可能需要 VIP 或已失效"; renderCurrent(); });
  }
  wireAudio(audio);
  bindMediaSession();

  function bind() {
    $("music-close")?.addEventListener("click", close);
    $("music-config-btn")?.addEventListener("click", () => {
      const card = $("music-connect-card");
      if (card?.hidden) { card.dataset.editing = "1"; openConfig(); }
      else if (state.connected || state.local.length) { delete card.dataset.editing; closeConfig(); }
    });
    $("music-connect-btn")?.addEventListener("click", connectFromForm);
    $("music-autofill-btn")?.addEventListener("click", autofillConnect);
    $("music-netease-login")?.addEventListener("click", startNeteaseLogin);
    $("music-netease-logout")?.addEventListener("click", neteaseLogout);
    $("music-local-import-btn")?.addEventListener("click", () => pickLocalFiles());
    $("music-cancel-config")?.addEventListener("click", () => { delete $("music-connect-card").dataset.editing; closeConfig(); });
    $("music-logout-btn")?.addEventListener("click", () => {
      state.connected = false; state.config = { baseUrl: "", token: "" }; localStorage.removeItem(CONFIG_KEY); render(); showToast("已断开音乐服务");
    });
    $("music-search-input")?.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); searchSongs(event.currentTarget.value); } });
    $("music-play-btn")?.addEventListener("click", togglePlay);
    $("music-prev-btn")?.addEventListener("click", playPrevious);
    $("music-next-btn")?.addEventListener("click", playNext);
    $("music-like-btn")?.addEventListener("click", () => toggleLike(state.song));
    $("music-lyrics-btn")?.addEventListener("click", openLyrics);
    $("music-version-btn")?.addEventListener("click", nextLyricVersion);
    $("music-lyrics-version")?.addEventListener("click", nextLyricVersion);
    $("music-lyrics-paste")?.addEventListener("click", pasteLyrics);
    $("music-offset-minus")?.addEventListener("click", () => nudgeLyrics(-0.5));
    $("music-offset-plus")?.addEventListener("click", () => nudgeLyrics(0.5));
    $("music-share-btn")?.addEventListener("click", shareWithCompanion);
    $("music-seek")?.addEventListener("input", (event) => { if (state.duration) audio.currentTime = Number(event.currentTarget.value) / 1000 * state.duration; });
    $("music-lyrics-back")?.addEventListener("click", closeLyrics);
    $("music-lyrics-play")?.addEventListener("click", togglePlay);
    $("music-lyrics-prev")?.addEventListener("click", playPrevious);
    $("music-lyrics-next")?.addEventListener("click", playNext);
    $("music-lyrics-seek")?.addEventListener("input", (event) => { if (state.duration) audio.currentTime = Number(event.currentTarget.value) / 1000 * state.duration; });
    document.querySelectorAll("[data-music-tab]").forEach((tab) => tab.addEventListener("click", () => { state.activeTab = tab.dataset.musicTab; state.localManage = false; state.localSelected.clear(); renderView(); }));
    $("music-mini-player")?.addEventListener("click", (event) => { if (event.target.closest("button")) return; open(); });
    $("music-mini-play")?.addEventListener("click", (event) => { event.stopPropagation(); togglePlay(); });
    $("music-mini-next")?.addEventListener("click", (event) => { event.stopPropagation(); playNext(); });
    $("music-mini-prev")?.addEventListener("click", (event) => { event.stopPropagation(); playPrevious(); });
    $("music-mini-close")?.addEventListener("click", (event) => { event.stopPropagation(); closeMiniPlayer(); });
    $("music-mini-disc")?.addEventListener("click", (event) => {
      event.stopPropagation();
      const collapsed = localStorage.getItem("jyc_music_mini") === "collapsed";
      try { localStorage.setItem("jyc_music_mini", collapsed ? "open" : "collapsed"); } catch (_) {}
      renderMiniPlayer();
    });
    $("music-eq-row")?.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-music-eq]");
      if (chip) setEqMode(chip.dataset.musicEq).catch(() => {});
    });
    window.addEventListener("jyc:role-changed", () => { if (state.open) render(); });
    window.addEventListener("jyc:song-annotations-updated", () => { if (state.open) renderAnnotations(); });
  }

  restoreLibrary();
  restoreLocalList();
  restorePlayerState();
  window.JYCMusic = { open, openSearch, close, summary, promptNote, playlistNames: () => pickPool().map((s) => s.name), togglePlay, playNext, songPickNote, findPickSong, playPicked, importForPick, isSongPlaying, playCard, isReady, nextLyricVersion, eqMode: () => eqMode, setEqMode, getState: () => ({ ...state, lyrics: undefined, lyricTranslations: undefined }) };
  bind();
  renderEq();
  renderMiniPlayer();
})();
