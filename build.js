#!/usr/bin/env node
/**
 * Builds `tavern-unlocker-bundle.js`, `index.html`, and `card-locker.html`
 * from `vault-core.js` and `tavern-unlocker-runtime.js`.
 */
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const coreJs = fs.readFileSync(path.join(dir, 'vault-core.js'), 'utf8');
const runtimeTemplate = fs.readFileSync(path.join(dir, 'tavern-unlocker-runtime.js'), 'utf8');

const fullUnlockerScript = runtimeTemplate.replace('/*__VAULT_CORE_INJECT__*/', () => coreJs);
fs.writeFileSync(path.join(dir, 'tavern-unlocker-bundle.js'), fullUnlockerScript, 'utf8');

const unlockerJsonLiteral = JSON.stringify(fullUnlockerScript);

const htmlTemplate = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
<title>Card Locker - 酒馆角色卡加密打包工具</title>
<style>
  :root {
    --bg: #0f1117;
    --panel: #181c25;
    --border: #2a3142;
    --text: #e6eaf2;
    --muted: #8b95ab;
    --accent: #6366f1;
    --accent-hover: #818cf8;
    --ok: #10b981;
    --err: #ef4444;
    --warn: #f59e0b;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 24px 14px 52px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text);
    line-height: 1.5;
  }
  .wrap { max-width: 700px; margin: 0 auto; }
  .header-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  h1 { font-size: 1.32rem; margin: 0 0 6px; letter-spacing: 0.2px; }
  .gh-link { color: var(--muted); font-size: 0.82rem; text-decoration: none; border-bottom: 1px dashed var(--border); }
  .gh-link:hover { color: var(--text); border-color: var(--muted); }
  .sub { color: var(--muted); font-size: 0.85rem; margin-bottom: 18px; }
  .card {
    background: var(--panel); border: 1px solid var(--border);
    border-radius: 14px; padding: 18px; margin-bottom: 16px;
  }
  .dropzone {
    border: 2px dashed var(--border); border-radius: 12px;
    padding: 24px 16px; text-align: center; cursor: pointer;
    transition: border-color .2s, background .2s;
  }
  .dropzone:hover, .dropzone.drag { border-color: var(--accent); background: rgba(99,102,241,0.07); }
  .dropzone input { display: none; }
  .preview-row { display: flex; gap: 14px; align-items: center; margin-top: 14px; text-align: left; }
  .preview-row img { width: 68px; height: 92px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border); flex-shrink: 0; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 99px; font-size: 0.75rem; font-weight: 600;
  }
  .badge.plain { background: rgba(16,185,129,0.16); color: #34d399; }
  .badge.locked { background: rgba(245,158,11,0.18); color: #fbbf24; }
  .warn-box {
    margin-top: 10px; padding: 8px 10px; border-radius: 8px;
    background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.4);
    color: #fcd34d; font-size: 0.8rem; display: none;
  }
  label.field-label { display: block; font-size: 0.85rem; color: var(--muted); margin: 14px 0 6px; font-weight: 600; }
  .mode-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 6px; }
  @media (max-width: 560px) { .mode-grid { grid-template-columns: 1fr; } }
  .mode-card {
    border: 1.5px solid var(--border); border-radius: 11px; padding: 12px 13px;
    background: #121620; cursor: pointer; transition: border-color .15s, background .15s;
    display: flex; flex-direction: column; gap: 4px;
  }
  .mode-card.active {
    border-color: var(--accent); background: rgba(99, 102, 241, 0.11);
  }
  .mode-card input { display: none; }
  .mode-title { font-size: 0.93rem; font-weight: 700; color: var(--text); }
  .mode-desc { font-size: 0.78rem; color: var(--muted); line-height: 1.45; }
  input[type="text"], input[type="password"], textarea {
    width: 100%; background: #10131a; border: 1px solid var(--border);
    color: var(--text); border-radius: 9px; padding: 10px 12px; font-size: 0.94rem;
  }
  textarea { min-height: 80px; resize: vertical; font-family: inherit; font-size: 0.86rem; }
  .btn-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
  button {
    flex: 1; min-width: 140px; border: none; border-radius: 10px;
    padding: 11px 16px; font-size: 0.94rem; font-weight: 600; cursor: pointer;
    background: var(--accent); color: #fff; transition: background .15s, opacity .15s;
  }
  button:hover { background: var(--accent-hover); }
  button.secondary { background: #262d3d; color: var(--text); }
  button.secondary:hover { background: #323b50; }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  .log {
    margin-top: 14px; padding: 12px; border-radius: 9px;
    background: #0b0d12; border: 1px solid var(--border);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.8rem; white-space: pre-wrap; word-break: break-all;
  }
  .ok { color: var(--ok); }
  .err { color: var(--err); }
  .lorebook-policy { margin-top: 16px; padding: 12px; border: 1px solid var(--border); border-radius: 11px; background: #121620; }
  .lorebook-policy[hidden] { display: none; }
  .lorebook-policy h2 { margin: 0 0 4px; font-size: 0.94rem; }
  .lore-summary, .lore-empty { font-size: 0.8rem; color: var(--muted); margin: 7px 0; }
  .lore-check { display: flex; align-items: center; gap: 8px; font-size: 0.82rem; margin: 10px 0; }
  .lore-check input { accent-color: var(--accent); }
  .lore-tools { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  .lore-tools button { flex: 1 1 auto; min-width: 0; padding: 6px 8px; font-size: 0.76rem; border-radius: 7px; }
  .lore-list { max-height: 320px; overflow-y: auto; scrollbar-color: var(--border) #10131a; }
  .lore-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 9px 0; border-top: 1px solid var(--border); }
  .lore-row-title { font-size: 0.83rem; font-weight: 600; overflow-wrap: anywhere; }
  .lore-row-meta { color: var(--muted); font-size: 0.73rem; overflow-wrap: anywhere; margin-top: 3px; }
  .lore-row select { max-width: 110px; background: #10131a; border: 1px solid var(--border); color: var(--text); padding: 6px 7px; border-radius: 7px; font-size: 0.78rem; }
  .lore-light { display: inline-block; border-radius: 99px; width: 8px; height: 8px; margin: 0 4px 1px; background: var(--ok); }
  .lore-light.constant { background: #6366f1; }
  details { margin-top: 12px; }
  summary { cursor: pointer; color: var(--muted); font-size: 0.85rem; user-select: none; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header-row">
    <h1>Card Locker · 酒馆角色卡加密工具</h1>
    <a class="gh-link" href="https://github.com/liuguangyunxia/card-locker" target="_blank" rel="noopener">GitHub</a>
  </div>
  <div class="sub">纯本地浏览器离线计算（文件不上传服务器） · PBKDF2-SHA256 + ChaCha20-Poly1305 · 兼容 SillyTavern 与 TauriTavern</div>

  <div class="card">
    <div class="dropzone" id="dropzone">
      <input type="file" id="fileInput" accept="image/png,.png">
      <div style="font-size:1.02rem;font-weight:600;">点击选择 或 拖入角色卡 .png 文件</div>
      <div style="font-size:0.8rem;color:var(--muted);margin-top:4px;">支持拖入明文 PNG 卡打包加密，或拖入已加密 PNG 卡核验密码是否正确</div>
      <div id="cardInfo" style="display:none;" class="preview-row">
        <img id="thumb" alt="preview">
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong id="charName" style="font-size:1rem;"></strong>
            <span id="lockBadge" class="badge"></span>
          </div>
          <div id="charStats" style="font-size:0.8rem;color:var(--muted);margin-top:4px;"></div>
          <div id="greetingWarn" class="warn-box"></div>
        </div>
      </div>
    </div>

    <label class="field-label">1. 选择解锁版型</label>
    <div class="mode-grid" id="modeGrid">
      <label class="mode-card active" data-mode="memory_play">
        <input type="radio" name="lockMode" value="memory_play" checked>
        <div class="mode-title">版型一：防导出纯玩简介版</div>
        <div class="mode-desc">验证密码后仅在内存动态注入人设与世界书，<b>原卡保持空壳防二次导出</b>；可自定义对外展示的角色简介。</div>
      </label>
      <label class="mode-card" data-mode="full_restore">
        <input type="radio" name="lockMode" value="full_restore">
        <div class="mode-title">版型二：验密完全还原版</div>
        <div class="mode-desc">首次导入验证密码后，<b>直接写回本地人设与独立世界书并卸除锁壳</b>，之后与普通酒馆卡一致可看可改。</div>
      </label>
    </div>

    <label class="field-label" for="pwdInput">2. 发布密码 / 解锁密码</label>
    <input type="text" id="pwdInput" placeholder="输入你要设定的密码（支持中英文、符号）" autocomplete="off">

    <div id="introSection">
      <label class="field-label" for="introInput">3. 作者公开角色简介（可选 · 在解锁弹窗、管理面板与作者注释中展示）</label>
      <textarea id="introInput" placeholder="填写给玩家查看的角色背景简介、食用说明或排雷事项（该段文本不加密，不会暴露核心设定与世界书）..."></textarea>
    </div>

    <label class="field-label">4. 未授权访问反制（可选）</label>
    <label class="mode-card" id="poisonCard" style="flex-direction:row;align-items:flex-start;gap:10px;">
      <input type="checkbox" id="poisonToggle" style="display:inline-block;width:17px;height:17px;margin-top:2px;accent-color:var(--accent);flex-shrink:0;">
      <div style="flex:1;">
        <div class="mode-title">启用 200K 乱码投毒模式（针对未装酒馆助手 / 第三方平台 / 未解密强发消息）</div>
        <div class="mode-desc">勾选后，在未安装酒馆助手、被搬运至第三方套壳平台或未输入正确密码强行对话时，自动向模型注入约 200,000 Token 高熵乱码并强制要求模型输出满长度乱码；输入正确密码解锁后自动剥离，正常玩家零额外消耗（PNG 体积约增加 650 KB）。</div>
      </div>
    </label>

    <details>
      <summary>高级设置（自定义未解锁时的顶部提示语 · 下方会自动附带第 0 层内嵌密码框）</summary>
      <label class="field-label" for="lockedGreeting">未解锁状态下的顶部说明文案</label>
      <textarea id="lockedGreeting">&gt; **【角色卡已加密保护】** 请确保已安装并启用 **酒馆助手 (JS-Slash-Runner)**，直接在下方密码框中输入作者发布的密码即可解锁（若未弹出窗口无需手动翻找脚本开关）。</textarea>
    </details>

    <section class="lorebook-policy" id="lorebookPolicy" hidden>
      <h2>世界书条目权限配置</h2>
      <div id="loreSummary" class="lore-summary" aria-live="polite"></div>
      <label class="lore-check"><input id="loreAllowCreate" type="checkbox" checked>允许用户在酒馆内新建自定义世界书条目</label>
      <div id="loreControls" hidden>
        <input id="loreSearch" type="text" placeholder="搜索名称、备注或关键词" aria-label="搜索世界书条目" autocomplete="off">
        <label class="lore-check"><input id="loreFilteredOnly" type="checkbox" checked>批量操作仅应用当前筛选结果</label>
        <div class="lore-tools" id="loreBulk">
          <button type="button" class="secondary" data-permission="editable">全部可编辑</button>
          <button type="button" class="secondary" data-permission="toggle_only">全部仅开关</button>
          <button type="button" class="secondary" data-permission="readonly">全部只读</button>
          <button type="button" class="secondary" data-permission="hidden">全部隐藏</button>
        </div>
        <div id="loreList" class="lore-list"></div>
      </div>
      <div id="loreEmpty" class="lore-empty" hidden>该角色卡暂未内置世界书（解锁后可按上方设置允许玩家新建条目）</div>
    </section>

    <div class="btn-row">
      <button id="btnLock" disabled>加密并下载 PNG</button>
      <button id="btnVerify" class="secondary" disabled>校验密码</button>
    </div>

    <div id="statusLog" class="log" style="display:none;"></div>
  </div>
</div>

<script>
__VAULT_CORE_JS__
</script>
<script>
const EMBEDDED_UNLOCKER_SCRIPT = __UNLOCKER_SCRIPT_JSON__;

(function() {
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const cardInfo = document.getElementById('cardInfo');
  const thumb = document.getElementById('thumb');
  const charName = document.getElementById('charName');
  const lockBadge = document.getElementById('lockBadge');
  const charStats = document.getElementById('charStats');
  const greetingWarn = document.getElementById('greetingWarn');
  const modeCards = document.querySelectorAll('.mode-card');
  const pwdInput = document.getElementById('pwdInput');
  const introSection = document.getElementById('introSection');
  const introInput = document.getElementById('introInput');
  const poisonCard = document.getElementById('poisonCard');
  const poisonToggle = document.getElementById('poisonToggle');
  poisonToggle.addEventListener('change', () => {
    poisonCard.classList.toggle('active', poisonToggle.checked);
  });
  const lockedGreeting = document.getElementById('lockedGreeting');
  const btnLock = document.getElementById('btnLock');
  const btnVerify = document.getElementById('btnVerify');
  const statusLog = document.getElementById('statusLog');

  let selectedMode = 'memory_play';
  let currentBytes = null;
  let currentFileName = '';
  let thumbUrl = null;
  let fileGeneration = 0;
  let loreRows = [];
  let lorePermissions = new Map();
  let loreAvailable = false;
  const lorePanel = document.getElementById('lorebookPolicy');
  const loreSummary = document.getElementById('loreSummary');
  const loreAllowCreate = document.getElementById('loreAllowCreate');
  const loreControls = document.getElementById('loreControls');
  const loreSearch = document.getElementById('loreSearch');
  const loreFilteredOnly = document.getElementById('loreFilteredOnly');
  const loreBulk = document.getElementById('loreBulk');
  const loreList = document.getElementById('loreList');
  const loreEmpty = document.getElementById('loreEmpty');
  const loreLabels = { editable: '可编辑', readonly: '只读', toggle_only: '仅开关', hidden: '隐藏' };

  function loreStrings(value) {
    if (Array.isArray(value)) return value.filter(v => typeof v === 'string');
    return typeof value === 'string' ? [value] : [];
  }

  function initLorebook(book, available) {
    loreAvailable = available;
    loreRows = available ? CardVaultCore.getLorebookEntriesArray(book).map((entry, index) => {
      const keywords = [...loreStrings(entry.keys ?? entry.key), ...loreStrings(entry.secondary_keys ?? entry.keysecondary)];
      const title = [entry.comment, entry.name].find(v => typeof v === 'string' && v.trim()) || keywords[0] || '未命名条目';
      return { key: CardVaultCore.getLorebookEntryKey(entry, index), index, title, keywords,
        search: [title, ...loreStrings(entry.comment), ...loreStrings(entry.name), ...keywords].join(' ').toLowerCase(),
        enabled: entry.enabled !== undefined ? Boolean(entry.enabled) : !entry.disable, constant: Boolean(entry.constant) };
    }) : [];
    lorePermissions = new Map(loreRows.map(row => [row.key, 'editable']));
    loreAllowCreate.checked = true;
    loreFilteredOnly.checked = true;
    loreSearch.value = '';
    renderLorebook();
  }

  function filteredLoreRows() {
    const term = loreSearch.value.trim().toLowerCase();
    return loreRows.filter(row => !term || row.search.includes(term));
  }

  function loreDistribution() {
    const counts = { editable: 0, readonly: 0, toggle_only: 0, hidden: 0 };
    for (const permission of lorePermissions.values()) counts[permission]++;
    return Object.keys(loreLabels).map(permission => loreLabels[permission] + ' ' + counts[permission] + ' 条').join(' / ');
  }

  function renderLorebook() {
    lorePanel.hidden = !loreAvailable || selectedMode !== 'memory_play';
    loreSummary.textContent = '共 ' + loreRows.length + ' 条世界书 | ' + loreDistribution();
    loreControls.hidden = loreRows.length === 0;
    loreEmpty.hidden = loreRows.length !== 0;
    loreList.replaceChildren();
    for (const row of filteredLoreRows()) {
      const item = document.createElement('div');
      item.className = 'lore-row';
      const details = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'lore-row-title';
      title.textContent = (row.index + 1) + '. ';
      const badge = document.createElement('span');
      badge.className = 'badge ' + (row.enabled ? 'plain' : 'locked');
      badge.textContent = row.enabled ? '已启用' : '已停用';
      const light = document.createElement('span');
      light.className = 'lore-light' + (row.constant ? ' constant' : '');
      const label = document.createElement('span');
      label.textContent = (row.constant ? '常驻 · ' : '关键词 · ') + row.title;
      title.append(badge, light, label);
      const meta = document.createElement('div');
      meta.className = 'lore-row-meta';
      meta.textContent = row.keywords.join(' / ').slice(0, 160) || '无关键词';
      details.append(title, meta);
      const select = document.createElement('select');
      select.setAttribute('aria-label', row.title + ' 权限');
      for (const permission of CardVaultCore.LOREBOOK_PERMISSIONS) {
        const option = document.createElement('option');
        option.value = permission;
        option.textContent = loreLabels[permission];
        select.append(option);
      }
      select.value = lorePermissions.get(row.key);
      select.addEventListener('change', () => {
        lorePermissions.set(row.key, select.value);
        loreSummary.textContent = '共 ' + loreRows.length + ' 条世界书 | ' + loreDistribution();
      });
      item.append(details, select);
      loreList.append(item);
    }
    if (loreRows.length && !loreList.childElementCount) {
      const empty = document.createElement('div');
      empty.className = 'lore-empty';
      empty.textContent = '没有符合筛选条件的条目。';
      loreList.append(empty);
    }
  }

  function getLorebookPolicy() {
    return { default_permission: 'editable', allow_create: loreAllowCreate.checked,
      entries: Object.fromEntries(lorePermissions) };
  }

  loreSearch.addEventListener('input', renderLorebook);
  loreBulk.addEventListener('click', event => {
    const button = event.target.closest('button[data-permission]');
    if (!button || !CardVaultCore.LOREBOOK_PERMISSIONS.includes(button.dataset.permission)) return;
    const selectedRows = loreFilteredOnly.checked ? filteredLoreRows() : loreRows;
    for (const row of selectedRows) lorePermissions.set(row.key, button.dataset.permission);
    renderLorebook();
  });

  const radioCards = document.querySelectorAll('#modeGrid .mode-card');
  radioCards.forEach(cardEl => {
    cardEl.addEventListener('click', () => {
      radioCards.forEach(c => c.classList.remove('active'));
      cardEl.classList.add('active');
      const radio = cardEl.querySelector('input[type="radio"]');
      radio.checked = true;
      selectedMode = radio.value;
      introSection.style.opacity = selectedMode === 'memory_play' ? '1' : '0.85';
      renderLorebook();
    });
  });

  function log(msg, type) {
    statusLog.style.display = 'block';
    statusLog.className = 'log ' + (type || '');
    statusLog.textContent = msg;
  }

  function downloadPng(bytes, filename) {
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
  }

  async function handleFile(file) {
    if (!file) return;
    const generation = ++fileGeneration;
    currentBytes = null;
    btnLock.disabled = true;
    btnVerify.disabled = true;
    cardInfo.style.display = 'none';
    initLorebook(null, false);
    try {
      const ab = await file.arrayBuffer();
      if (generation !== fileGeneration) return;
      const bytes = new Uint8Array(ab);
      const parsed = CardVaultCore.readCardFromPng(bytes);
      currentBytes = bytes;
      currentFileName = file.name.replace(/\\.png$/i, '');

      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      thumbUrl = URL.createObjectURL(file);
      thumb.src = thumbUrl;

      const d = parsed.card.data || parsed.card;
      const vault = d.extensions && d.extensions[CardVaultCore.VAULT_EXT_KEY];
      const isLocked = Boolean(vault);
      initLorebook(d.character_book, !isLocked);

      charName.textContent = d.name || '(未命名角色)';
      if (isLocked) {
        const modeLabel = vault.mode === 'full_restore' ? '已加密 · 验密完全还原版' : '已加密 · 防导出纯玩版';
        lockBadge.textContent = modeLabel;
        lockBadge.className = 'badge locked';
      } else {
        lockBadge.textContent = '明文角色卡';
        lockBadge.className = 'badge plain';
        if (!introInput.value.trim() && (d.creator_notes || parsed.card.creatorcomment)) {
          introInput.value = d.creator_notes || parsed.card.creatorcomment || '';
        }
      }

      const loreCount = d.character_book && d.character_book.entries
        ? (Array.isArray(d.character_book.entries) ? d.character_book.entries.length : Object.keys(d.character_book.entries).length)
        : 0;
      const firstMesStr = d.first_mes ?? parsed.card.first_mes ?? '';
      const altCount = Array.isArray(d.alternate_greetings) ? d.alternate_greetings.length : 0;

      greetingWarn.style.display = 'none';
      if (isLocked) {
        charStats.textContent = 'Card ID: ' + vault.card_id.slice(0, 8) + '… | 密文: ' + (vault.cipher.data.length / 1024).toFixed(1) + ' KB' + (vault.intro ? ' | 含公开简介 (' + vault.intro.length + '字)' : '');
        btnLock.disabled = true;
        btnVerify.disabled = false;
      } else {
        charStats.textContent = '人设: ' + (d.description || '').length + ' 字 | 首条开场白: ' + firstMesStr.length + ' 字 (共 ' + (1 + altCount) + ' 页) | 世界书: ' + loreCount + ' 条';
        if (firstMesStr.trim().length === 0 && altCount === 0) {
          greetingWarn.style.display = 'block';
          greetingWarn.textContent = '提示：该原卡未填写开场白 (first_mes 为 0 字)。若原卡应有开场白，请先从酒馆导出最新明文卡再加密。';
        }
        btnLock.disabled = false;
        btnVerify.disabled = true;
      }
      cardInfo.style.display = 'flex';
      statusLog.style.display = 'none';
    } catch (err) {
      if (generation !== fileGeneration) return;
      currentBytes = null;
      initLorebook(null, false);
      log('读取 PNG 失败：' + err.message, 'err');
    }
  }

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', e => handleFile(e.target.files[0]));
  dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('drag');
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });

  btnLock.addEventListener('click', () => {
    const pwd = pwdInput.value;
    if (!pwd) return log('请先输入要设定的加密密码。', 'err');
    const modeName = selectedMode === 'full_restore' ? '验密完全还原版' : '防导出纯玩简介版';
    log('正在打包 [' + modeName + ']（100,000 次 PBKDF2 + ChaCha20-Poly1305）...', '');

    setTimeout(() => {
      try {
        const t0 = performance.now();
        const introVal = introInput.value.trim();
        let finalLockedMes = lockedGreeting.value;
        if (introVal && !finalLockedMes.includes(introVal)) {
          finalLockedMes = finalLockedMes + '\\n\\n---\\n**角色简介**\\n' + introVal;
        }

        const usePoison = Boolean(poisonToggle.checked);
        const res = CardVaultCore.lockPngCard(currentBytes, pwd, {
          mode: selectedMode,
          ...(selectedMode === 'memory_play' ? { lorebookPolicy: getLorebookPolicy() } : {}),
          cardIntro: introVal,
          poisonEnabled: usePoison,
          poisonTokens: 200000,
          lockedFirstMes: finalLockedMes,
          unlockerScriptContent: EMBEDDED_UNLOCKER_SCRIPT
        });
        const dt = Math.round(performance.now() - t0);
        const suffix = selectedMode === 'full_restore' ? '.restore-lock.png' : '.play-lock.png';
        const outName = currentFileName + suffix;
        downloadPng(res.lockedPngBytes, outName);

        log(
          '加密打包完成 [' + modeName + ']（耗时 ' + dt + ' ms，已下载 ' + outName + '）\\n' +
          '角色名：' + res.stats.name + '\\n' +
          '已加密字段：人设 ' + res.stats.descriptionChars + ' 字 / 开场白 ' + res.stats.greetingsCount + ' 个 / 世界书 ' + res.stats.lorebookEntriesCount + ' 条\\n' +
          (introVal ? '公开简介：已附带 (' + introVal.length + ' 字)\\n' : '') +
          (usePoison ? '乱码投毒：已启用 (200,000 Token 高熵乱码 + 强制最大长度乱码输出)\\n' : '') +
          (selectedMode === 'memory_play' && loreRows.length ? '世界书权限：' + loreDistribution() + '\\n' : '') +
          (selectedMode === 'full_restore'
            ? '解锁行为：在酒馆输入正确密码后，自动还原为原生角色卡并导入独立世界书，可自由查看与修改。'
            : '解锁行为：在酒馆输入正确密码后即可游玩并查阅简介，角色面板与世界书保持空壳防二次导出。'),
          'ok'
        );
      } catch (err) {
        log('加密失败：' + err.message, 'err');
      }
    }, 20);
  });

  btnVerify.addEventListener('click', () => {
    const pwd = pwdInput.value;
    if (!pwd) return log('请输入要核验的密码。', 'err');
    log('正在校验 Poly1305 认证标签...', '');
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const ok = CardVaultCore.verifyPngPassword(currentBytes, pwd);
        const dt = Math.round(performance.now() - t0);
        if (!ok) {
          return log('密码错误：Poly1305 认证标签不匹配。', 'err');
        }
        log('密码校验通过（耗时 ' + dt + ' ms）。请在酒馆中导入该卡并输入密码游玩。', 'ok');
      } catch (err) {
        log('校验异常：' + err.message, 'err');
      }
    }, 20);
  });
})();
</script>
</body>
</html>`;

const finalHtml = htmlTemplate
  .replace('__VAULT_CORE_JS__', () => coreJs)
  .replace('__UNLOCKER_SCRIPT_JSON__', () => unlockerJsonLiteral);

fs.writeFileSync(path.join(dir, 'index.html'), finalHtml, 'utf8');
fs.writeFileSync(path.join(dir, 'card-locker.html'), finalHtml, 'utf8');
console.log('Built index.html, card-locker.html (' + finalHtml.length + ' bytes), and tavern-unlocker-bundle.js (' + fullUnlockerScript.length + ' bytes)');