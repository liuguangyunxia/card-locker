#!/usr/bin/env node
/**
 * 命令行一键加密 / 密码校验 PNG 角色卡工具
 * 用法：
 *   1) 防导出纯玩简介版 (默认)：
 *      node card-locker-cli.js lock <原卡.png> <密码> --mode=memory_play --intro="角色简介"
 *   2) 验密完全还原版：
 *      node card-locker-cli.js lock <原卡.png> <密码> --mode=full_restore
 *   3) 核验加密卡密码：
 *      node card-locker-cli.js verify <加密卡.png> <密码>
 *   4) 查看卡片加密状态：
 *      node card-locker-cli.js inspect <角色卡.png>
 */
const fs = require('fs');
const path = require('path');
const core = require('./vault-core.js');

const unlockerScriptContent = fs.readFileSync(path.join(__dirname, 'tavern-unlocker-bundle.js'), 'utf8');
const args = process.argv.slice(2);
const positional = args.filter(a => !a.startsWith('--'));
const flags = Object.fromEntries(
  args
    .filter(a => a.startsWith('--'))
    .map(a => {
      const eq = a.indexOf('=');
      return eq === -1 ? [a.slice(2), 'true'] : [a.slice(2, eq), a.slice(eq + 1)];
    })
);

const [cmd, inputPath, password, customOut] = positional;

if (!cmd || !inputPath) {
  console.log(`用法:
  加密 (防导出纯玩简介版): node card-locker-cli.js lock <原卡.png> <密码> [--intro="简介"]
  加密 (验密完全还原版):   node card-locker-cli.js lock <原卡.png> <密码> --mode=full_restore
  校验已加密卡密码:        node card-locker-cli.js verify <加密卡.png> <密码>
  查看卡片加密状态:        node card-locker-cli.js inspect <角色卡.png>`);
  process.exit(1);
}

const pngBuf = new Uint8Array(fs.readFileSync(inputPath));

if (cmd === 'inspect') {
  const { card, hasCcv3, hasChara } = core.readCardFromPng(pngBuf);
  const d = card.data || card;
  const vault = d.extensions && d.extensions[core.VAULT_EXT_KEY];
  const thScripts = (d.extensions && d.extensions.tavern_helper && d.extensions.tavern_helper.scripts) || [];
  console.log(JSON.stringify({
    name: d.name,
    chunks: { chara: hasChara, ccv3: hasCcv3 },
    isLocked: Boolean(vault),
    mode: vault ? (vault.mode || 'memory_play') : null,
    intro: vault ? (vault.intro || '') : null,
    hasEmbeddedUnlocker: thScripts.some(s => s && String(s.id).startsWith('card_vault_unlocker_')),
    plaintextDescriptionLength: (d.description || '').length,
    hasPlaintextLorebook: Boolean(d.character_book),
    vaultMeta: vault ? { v: vault.v, card_id: vault.card_id, kdf: vault.kdf.alg, iter: vault.kdf.iter, cipher: vault.cipher.alg } : null
  }, null, 2));
  process.exit(0);
}

if (!password) {
  console.error('错误：请提供密码。');
  process.exit(1);
}

if (cmd === 'lock') {
  const mode = flags.mode === 'full_restore' ? 'full_restore' : 'memory_play';
  const cardIntro = flags.intro || '';
  const poisonEnabled = flags.poison === 'true' || Boolean(flags['poison-tokens']);
  const poisonTokens = Number(flags['poison-tokens']) || 200000;
  const t0 = Date.now();
  const res = core.lockPngCard(pngBuf, password, {
    mode,
    cardIntro,
    poisonEnabled,
    poisonTokens,
    unlockerScriptContent
  });
  const suffix = mode === 'full_restore' ? '.restore-lock.png' : '.play-lock.png';
  const outPath = customOut || inputPath.replace(/\.png$/i, '') + suffix;
  fs.writeFileSync(outPath, Buffer.from(res.lockedPngBytes));
  console.log(`加密完成 [${mode === 'full_restore' ? '验密完全还原版' : '防导出纯玩简介版'}] (${Date.now() - t0}ms)`);
  console.log(`  角色名称: ${res.stats.name}`);
  console.log(`  加密字段: 人设 ${res.stats.descriptionChars} 字 | 开场白 ${res.stats.greetingsCount} 个 | 世界书条目 ${res.stats.lorebookEntriesCount} 条`);
  if (cardIntro) console.log(`  公开简介: ${cardIntro.length} 字`);
  console.log(`  输出文件: ${path.resolve(outPath)}`);
} else if (cmd === 'verify') {
  const t0 = Date.now();
  const ok = core.verifyPngPassword(pngBuf, password);
  if (!ok) {
    console.error('密码错误：Poly1305 认证标签不匹配。');
    process.exit(2);
  }
  console.log(`密码校验通过 (${Date.now() - t0}ms) | 模式: ${ok.mode} | Card ID: ${ok.card_id}`);
} else {
  console.error(`未知子命令: ${cmd}`);
  process.exit(1);
}