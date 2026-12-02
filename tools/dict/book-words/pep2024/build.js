/**
 * tools/dict/book-words/pep2024/build.js —— 从「新（2024）人教版 PEP 三年级上册 · 四年级上册 · 五年级上册」
 * 单词表整理出教材版词表（**构建期脚本**，产物是同目录下的 g3.js / g4.js / g5.js，入库）。
 *
 * 输入：tools/dict/book-words/pep2024/source-2024-up.txt
 *       （2026-12-02 从公开整理稿逐行摘录的原始文本，随代码入库，便于复核/重建）
 * 来源：21世纪教育网《新（2024）人教版PEP英语【三上、四上、五上、六上】单词表参考(2022新课标)》
 *
 * 口径（2026-12-02 与用户确认）：
 *   1. 只做人教版 PEP 2024 审定版的**上册**（g3/g4/g5），下册等拿到上册线上反馈后再补；
 *   2. 同一年级、同一版本的词表**整体替换**，不与旧版教材词表混用 —— 新版三年级上册的
 *      Unit3「可爱的小动物」、Unit4「植物」在旧版四年级上册里，两边混着出题等于教材对不上；
 *   3. 教材同一单元里重复出现的词（如三上 orange 在 Unit4 / Unit5、四上 cook 在 Unit1 / Unit4）
 *      只保留**第一次出现**的单元，术语用第一次的释义；
 *   4. 词表本身是「英文 + 中文释义」这种事实性内容，不抄教材例句与排版；
 *   5. 本册一个词都不给「通用（无版本）」—— 通用池里的同一个词是按**旧版**编写的
 *      （如 page 表示「页」、在四年级上册；四上新版里没有这个词），留在通用池就等于
 *      把旧版词混进新版词表。被判为「不分版本」的词（人名地名 / 成对短语）直接不进词库，
 *      不塞回通用池。
 *
 * 分类规则（必须可审）：
 *   · 核心词（★，教材单元词汇表中的主词，以及 our/their/whose/which/can/should 这类
 *     教材要求「四会」的功能词与介词）→ 打 `book: 'pep2024'` + `term: 'up'` + `unit`；
 *   · 人名地名（Miss / Ms / Mrs / Sydney / Australia）与成对短语（look after、a lot of）
 *     不属于单词表核心词 → 不分版本（通用）；
 *   · 句子片段（PE）→ 不收录。
 *
 * 读完本文件的人应该能回答：这 3 册每册几个单元、几个词、哪些没进版本词表。
 *
 *   用法：node tools/dict/book-words/pep2024/build.js            # 生成 g3/g4/g5.js
 *        node tools/dict/book-words/pep2024/build.js --check    # 只打印统计
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SRC = path.join(__dirname, 'source-2024-up.txt');
const CHECK = process.argv.indexOf('--check') !== -1;

// 不收录：句子片段/缩写（不是单词）
const SKIP = new Set(['pe']);
// 通用（不进版本词表）：人名地名 + 成对短语
const GENERIC = new Set([
  'miss', 'ms', 'mrs', 'sydney', 'australia',
  'look after', 'bus stop', 'office worker', 'factory worker', 'delivery worker',
  'police officer', 'a lot of', 'make the bed', 'get together', 'take care of',
  'pull up', 'go hiking', 'red panda'
]);
// 功能词：教材单元词汇表里明确要学、要用的（can/should/our/their/whose/which…），算核心词
// （当前分类只按 GENERIC 排除，功能词全部保留；这里保留常量便于以后按需细分）
// 释义里带动作说明的短语，按「单词化」处理（去掉括号里的补充）
function cleanHint(h) {
  return String(h).replace(/\s+/g, ' ').trim();
}

function firstIpa(raw) {
  if (!raw) return '';
  const a = Array.isArray(raw) ? raw : [raw];
  return String(a[0] || '').split(',')[0].trim();
}
function ipa(raw) {
  if (!raw) return '';
  const { normalizeStress, normalizeSymbols } = require('../../ipa-normalize');
  const f = firstIpa(raw);
  return f ? normalizeStress(normalizeSymbols(f)) : '';
}

function parse() {
  if (!fs.existsSync(SRC)) {
    console.error('缺少原始摘录 ' + path.relative(ROOT, SRC) + '（该文件不入库，见本脚本头部说明）');
    process.exit(2);
  }
  const raw = fs.readFileSync(SRC, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const starts = [
    raw.findIndex((l) => /^Unit 1: Making Friends/.test(l)),
    raw.findIndex((l) => /^2024年新人教版PEP英语四年级上册/.test(l)),
    raw.findIndex((l) => /^新（2024）人教版PEP英语五年级上册/.test(l))
  ];
  const ends = [
    raw.findIndex((l) => /^2024年新人教版PEP英语四年级上册/.test(l)),
    raw.findIndex((l) => /^新（2024）人教版PEP英语五年级上册/.test(l)),
    raw.findIndex((l) => /^2026秋六上单词表/.test(l))
  ];
  const grades = ['g3', 'g4', 'g5'];
  const out = {};
  grades.forEach((grade, i) => {
    const list = [];
    let unit = 0;
    for (let j = starts[i]; j < ends[i]; j++) {
      const line = raw[j];
      const um = /^Unit\s*(\d+)\s*[:：]/.exec(line);
      if (um) { unit = Number(um[1]); continue; }
      const wm = /^([^/]+?)\s*\/[^/]*\/\s*(?:\(复数[^)]*\)\s*)?(.+)$/.exec(line);
      if (!wm) continue; // 分隔线、册标题
      let word = wm[1].trim();
      const hint = cleanHint(wm[2]);
      const multi = word.split(/\s*\/\s*/);
      if (multi.length > 1) word = multi[0].trim(); // 「a lot of / lots of」取前者
      const key = word.toLowerCase();
      if (SKIP.has(key)) continue;
      if (list.some((x) => x.word.toLowerCase() === key)) continue; // 同册重复只留首次出现的单元
      list.push({ unit: unit, word: word, hint: hint });
    }
    out[grade] = list;
  });
  return out;
}

function main() {
  const parsed = parse();
  const uk = require(path.join(ROOT, 'node_modules', 'ipa-dict', 'lib', 'en_UK.js'));
  const us = require(path.join(ROOT, 'node_modules', 'ipa-dict', 'lib', 'en_US.js'));
  const stat = {};
  const noIpa = [];

  Object.keys(parsed).forEach((grade) => {
    const list = parsed[grade];
    const tagged = [];
    const generic = [];
    list.forEach((x) => {
      const key = x.word.toLowerCase();
      const item = {
        type: 'w1',
        q: x.word,
        a: x.word,
        hint: x.hint,
        py: key.replace(/[^a-z]/g, '')
      };
      const ip = ipa(uk.get(key)) || ipa(us.get(key));
      if (ip) item.ipa = ip; else noIpa.push(grade + ':' + x.word);
      if (GENERIC.has(key)) {
        generic.push({ unit: x.unit, word: x.word, hint: x.hint });
        return;
      }
      item.book = 'pep2024';
      item.term = 'up';
      item.unit = x.unit;
      tagged.push(item);
    });
    stat[grade] = { total: list.length, tagged: tagged.length, generic: generic.length };
    if (!CHECK) {
      const file = path.join(__dirname, grade + '.js');
      const body = '/**\n'
        + ' * tools/dict/book-words/pep2024/' + grade + '.js —— 由 build.js 生成，勿手改。\n'
        + ' * 来源：人教版 PEP（2024 审定）' + { g3: '三年级上册', g4: '四年级上册', g5: '五年级上册' }[grade] + ' 单元词汇表。\n'
        + ' * 字段：book=pep2024 / term=up / unit=教材单元号；q=a=单词，hint=教材释义，ipa/ py 由脚本补。\n'
        + ' */\n'
        + "'use strict';\n\n"
        + 'module.exports = {\n'
        + "  book: 'pep2024',\n  term: 'up',\n  grade: '" + grade + "',\n"
        // JSON 顶格写（每行以 4 个空格缩进），别用 replace 缩进 —— 那会把字符串里的
        // 中文间距（「(外)祖母」这类括号）一起改掉，释义就悄悄变样了。
        + '  items: ' + JSON.stringify(tagged, null, 2) + ',\n'
        + '  /** 不分版本的同册词（人名地名 / 成对短语）：**不进词库**，留档给审核 */\n'
        + '  excluded: ' + JSON.stringify(generic, null, 2) + '\n'
        + '};\n';
      fs.writeFileSync(file, body, 'utf8');
    }
  });

  console.log('== 人教版 PEP 2024（上册）教材词表');
  Object.keys(stat).forEach((g) => {
    console.log(' ', g, JSON.stringify(stat[g]));
  });
  const units = {};
  parsed.g3.concat(parsed.g4, parsed.g5).forEach((x) => { units[x.unit] = (units[x.unit] || 0) + 1; });
  console.log('  无音标 ' + noIpa.length + ' 条：' + noIpa.join('、'));
  console.log(CHECK ? '(只检查，未写文件)' : '已写入 ' + __dirname);
}

main();
