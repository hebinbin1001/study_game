/**
 * tools/dict/apply-edition-words.js —— 把各主流教材的单元词表合并进内置词库（幂等）
 *
 * 与 apply-pep2024.js 的区别：PEP 2024 的词表是从「一份连续摘录」解析的，
 * 这里直接读各版本自己的源文件（`book-words/<edition>/<grade>.js`），
 * 格式统一为 `[unit, word, hint]`，生成 `book/term/unit` 后合并。
 *
 * 已接入：
 *   · wys2024 —— 外研版（三起，孙有中，2024 新版）三上
 *   · yl2024  —— 译林版（三起，2024 新版）三上
 *
 * 合并规则同 apply-pep2024：同版本同词更新；旧版/通用同词保留并追加新版条目。
 *
 * 用法：
 *   node tools/dict/apply-edition-words.js --dry
 *   node tools/dict/apply-edition-words.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeStress, normalizeSymbols } = require('./ipa-normalize');

const ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'miniprogram', 'data');
const DRY = process.argv.indexOf('--dry') >= 0;
const uk = require(path.join(ROOT, 'node_modules', 'ipa-dict', 'lib', 'en_UK.js'));
const us = require(path.join(ROOT, 'node_modules', 'ipa-dict', 'lib', 'en_US.js'));

const SOURCES = [
  { book: 'wys2024', file: path.join(__dirname, 'book-words', 'wys2024', 'g3.js') },
  { book: 'yl2024', file: path.join(__dirname, 'book-words', 'yl2024', 'g3.js') }
];

function loadGrade(grade) {
  const src = fs.readFileSync(path.join(DATA_DIR, grade + '.js'), 'utf8');
  return JSON.parse(src.replace(/^\s*module\.exports\s*=\s*/, '').replace(/;\s*$/, ''));
}
function saveGrade(grade, obj) {
  obj.count = obj.items.length;
  fs.writeFileSync(path.join(DATA_DIR, grade + '.js'), 'module.exports=' + JSON.stringify(obj) + ';\n', 'utf8');
}
function firstIpa(raw) {
  if (!raw) return '';
  const a = Array.isArray(raw) ? raw : [raw];
  return String(a[0] || '').split(',')[0].trim();
}
function ipaOf(word) {
  const f = firstIpa(uk.get(word)) || firstIpa(us.get(word));
  return f ? normalizeStress(normalizeSymbols(f)) : '';
}
function keyOf(it) {
  return String(it.type || '') + '|' + String(it.a || it.q || '').toLowerCase();
}

const stat = {};
SOURCES.forEach(function (source) {
  const pack = require(source.file);
  const grade = pack.grade;
  const obj = loadGrade(grade);
  const byKey = {};
  obj.items.forEach(function (it) { byKey[keyOf(it)] = it; });

  const seenWord = {};
  let added = 0;
  let updated = 0;
  let kept = 0;
  let dropped = 0;

  pack.items.forEach(function (row) {
    const unit = Number(row[0]);
    const word = String(row[1]).trim();
    const hint = String(row[2]).trim();
    const key = word.toLowerCase();
    if (!word || !hint) { dropped++; return; }
    if (seenWord[key]) { dropped++; return; }   // 同册重复只留首次出现的单元
    seenWord[key] = true;

    const item = {
      type: 'w1',
      q: word,
      a: word,
      hint: hint,
      py: word.toLowerCase().replace(/[^a-z ]/g, ''),
      book: source.book,
      term: pack.term || 'up',
      unit: unit
    };
    const ipa = ipaOf(key);
    if (ipa) item.ipa = ipa;

    const hit = byKey[keyOf(item)];
    if (hit && hit.book === source.book) {
      ['hint', 'ipa', 'py', 'term', 'unit'].forEach(function (k) {
        if (item[k] !== undefined) hit[k] = item[k];
      });
      updated++;
      return;
    }
    if (hit) kept++;   // 旧版/通用同词保留原条目，再追加新版条目
    obj.items.push(item);
    byKey[keyOf(item)] = item;
    added++;
  });

  if (!DRY) saveGrade(grade, obj);
  const k = source.book + ':' + grade;
  stat[k] = { added: added, updated: updated, sameWordOtherBook: kept, dropped: dropped, total: obj.items.length };
});

console.log(DRY ? '[dry] 未写文件' : '已写入 miniprogram/data/*.js');
console.log(JSON.stringify(stat, null, 2));
