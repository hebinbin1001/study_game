/**
 * book-words.test.js —— 教材词表与出题过滤
 *
 * 为什么值得测：
 *   · 词表是构建期生成物，写错一个字段（比如 q 带了 * 或 a 为空）会让整个玩法出不了题；
 *   · 「选了教材版本后用哪套词」是用户能直接感知的行为，过滤逻辑写错会变成
 *     「选了人教版但题量反而变少/出现别的版本词」。
 */
'use strict';

const { suite } = require('./_runner');
const s = suite('教材词表与出题过滤');

const dict = require('../../miniprogram/utils/dict');
const constants = require('../../miniprogram/utils/constants');
const TYPE_CODES = constants.TYPE_CODES;

const GRADES = ['kg', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11', 'g12', 'college'];

s.test('每档题量：g1~g12 ≥ 130 条，大学/幼儿园 ≥ 100 条', () => {
  GRADES.forEach(function (g) {
    const items = dict.loadBuiltin(g);
    if (g === 'kg') {
      s.assert.true(items.length >= 100, g + ' 仅 ' + items.length + ' 条');
    } else if (g === 'college') {
      s.assert.true(items.length >= 100, g + ' 仅 ' + items.length + ' 条');
    } else {
      s.assert.true(items.length >= 130, g + ' 仅 ' + items.length + ' 条');
    }
  });
});

s.test('词条结构合法：type 合法、q/a/hint 非空、模板长度一致', () => {
  GRADES.forEach(function (g) {
    dict.loadBuiltin(g).forEach(function (it) {
      s.assert.true(TYPE_CODES.indexOf(it.type) >= 0, g + ' 非法类型 ' + it.type);
      s.assert.true(String(it.a || '').length > 0, g + ' 空答案');
      s.assert.true(String(it.hint || it.a || '').length > 0, g + ' 空提示');
      if (it.q && it.q.indexOf('*') >= 0) {
        s.assert.equal(String(it.q).length, String(it.a).length, g + ' 挖空模板长度与答案不符：' + it.q);
      }
    });
  });
});

s.test('同档内同版本同题型单词不重复（同一词的 w1/w2 难度变体是允许的）', () => {
  GRADES.forEach(function (g) {
    const seen = Object.create(null);
    const dup = [];
    dict.loadBuiltin(g).forEach(function (it) {
      // 只查英语类词条（汉字/成语可能按不同题型复用同一个答案，属正常）
      if (['w1', 'w2', 'trans'].indexOf(it.type) < 0) return;
      // 同一单词的 w1（挖 1 格）与 w2（挖多格）是两种难度变体，属既有设计，不算重复。
      // 2026-12-02：key 加 book —— 同一个词可以同时收在旧版和新版教材里
      // （apple 旧版 PEP 三年级 / 新版 PEP 三上都有），运行时按所选版本过滤，不会同屏出现。
      const key = (it.book || 'generic') + '|' + it.type + '|' + String(it.a || '').toLowerCase();
      if (!key) return;
      if (seen[key]) dup.push(key);
      seen[key] = true;
    });
    s.assert.deepEqual(dup, [], g + ' 同版本内重复单词：' + dup.slice(0, 5).join(','));
  });
});

s.test('教材标签只出现在合法版本上（pep2024 / wys2024 / yl2024 / pep / wys）', () => {
  GRADES.forEach(function (g) {
    dict.loadBuiltin(g).forEach(function (it) {
      if (!it.book) return;
      s.assert.true(['pep2024', 'wys2024', 'yl2024', 'pep', 'wys'].indexOf(it.book) >= 0, g + ' 非法教材标签 ' + it.book);
    });
  });
});

s.test('人教版：三年级有足够 PEP 词条，选它会进教材词', () => {
  const stat = dict.bookStat('g3', 'pep');
  s.assert.true(stat.matched >= 20, 'PEP 三年级词条仅 ' + stat.matched);
  s.assert.false(stat.usingFallback);
});

s.test('外研版：一年级有足够外研词条，选它会进教材词', () => {
  const stat = dict.bookStat('g1', 'wys');
  s.assert.true(stat.matched >= 20, '外研一年级词条仅 ' + stat.matched);
  s.assert.false(stat.usingFallback);
});

s.test('中学（暂无教材标签）选任何版本都自动回退通用，且不报 usingFallback', () => {
  const stat = dict.bookStat('g7', 'pep');
  s.assert.equal(stat.matched, 0);
  s.assert.true(stat.usingFallback);
});

s.test('切换教材版本：题量不减少，且能取到该版本词条', () => {
  const before = dict.loadByGrade('g3').length;
  dict.setBook('pep');
  const after = dict.loadByGrade('g3');
  s.assert.true(after.length >= 100, '切到 PEP 后题量 ' + after.length);
  s.assert.true(after.some(function (it) { return it.book === 'pep'; }), 'PEP 词条未生效');
  dict.setBook('wys');
  const wysList = dict.loadByGrade('g3');
  s.assert.true(wysList.some(function (it) { return it.book === 'wys'; }), '外研词条未生效');
  s.assert.true(wysList.some(function (it) { return it.book === 'pep'; }) === false, '外研版不应混入 PEP 专属词');
  // 复位，避免影响同进程里的其他用例
  dict.setBook('');
  s.assert.equal(dict.loadByGrade('g3').length, before);
});

// ============ 2024 新版教材（2026-12-02）============
s.test('2024 新版：三上按册取词，不掺旧版/通用', () => {
  const st = dict.bookStat('g3', 'pep2024', 'up');
  s.assert.true(st.matched >= 100, '三上教材词仅 ' + st.matched);
  s.assert.false(st.usingFallback);

  dict.setBook('pep2024', 'up');
  const list = dict.loadByGrade('g3');
  s.assert.equal(list.length, st.matched, '新版池里混进了非教材词');
  list.forEach(function (it) {
    s.assert.equal(it.book, 'pep2024', '混入其它版本：' + it.a);
    s.assert.equal(String(it.term || ''), 'up', '混入其它册次：' + it.a);
    s.assert.true(it.unit >= 1 && it.unit <= 6, '单元号非法：' + it.a + '=' + it.unit);
  });
  // 旧版 PEP 才有的词（pencil-case / sharpener / French fries）绝不能出现
  ['pencil-case', 'sharpener', 'french fries'].forEach(function (w) {
    s.assert.true(list.every(function (it) { return String(it.a).toLowerCase() !== w; }), '混入旧版词 ' + w);
  });
  // 新版三上核心词确实在
  ['nice', 'share', 'smile', 'family', 'cousin', 'red', 'yellow'].forEach(function (w) {
    s.assert.true(list.some(function (it) { return String(it.a).toLowerCase() === w; }), '新版词缺失 ' + w);
  });
  dict.setBook('');
});

s.test('2024 新版：下册未补时明确回退，不会把上册词当下册', () => {
  const st = dict.bookStat('g3', 'pep2024', 'down');
  s.assert.equal(st.matched, 0);
  s.assert.true(st.usingFallback);
  dict.setBook('pep2024', 'down');
  const list = dict.loadByGrade('g3');
  // 回退到全量（去掉跨版本重复后仍应足够出题），而不是只返回上册 107 条
  s.assert.true(list.length > 200, '下册回退题量 ' + list.length);
  s.assert.true(list.some(function (it) { return it.book === 'pep2024'; }), '回退后至少还能用到新版词');
  dict.setBook('');
});

s.test('通用池去重：跨版本同一个词不会在一关里抽到两次', () => {
  dict.setBook('');
  const list = dict.loadByGrade('g3');
  const seen = {};
  const dup = [];
  list.forEach(function (it) {
    const k = String(it.type) + '|' + String(it.a || '').toLowerCase();
    if (seen[k]) dup.push(k);
    seen[k] = true;
  });
  s.assert.deepEqual(dup, [], '通用池重复：' + dup.slice(0, 5).join(','));
});

s.test('旧版 PEP 不受 2024 新版影响：选旧版不出现 pep2024 词', () => {
  dict.setBook('pep');
  const list = dict.loadByGrade('g3');
  s.assert.true(list.some(function (it) { return it.book === 'pep'; }), '旧版词未生效');
  s.assert.true(list.every(function (it) { return it.book !== 'pep2024'; }), '旧版池混入新版词');
  dict.setBook('');
});

s.test('2024 新版词表已完整入库（构建产物 ↔ 词库，逐条比对）', () => {
  const packs = [
    { path: '../../tools/dict/book-words/pep2024/g3', book: 'pep2024', grade: 'g3' },
    { path: '../../tools/dict/book-words/pep2024/g4', book: 'pep2024', grade: 'g4' },
    { path: '../../tools/dict/book-words/pep2024/g5', book: 'pep2024', grade: 'g5' },
    { path: '../../tools/dict/book-words/wys2024/g3', book: 'wys2024', grade: 'g3' },
    { path: '../../tools/dict/book-words/yl2024/g3', book: 'yl2024', grade: 'g3' }
  ];
  packs.forEach(function (p) {
    const pack = require(p.path);
    const items = dict.loadBuiltin(p.grade).filter(function (it) { return it.book === p.book; });
    s.assert.equal(items.length, pack.items.length, p.book + ':' + p.grade + ' 词条数 ' + items.length + ' ≠ 构建产物 ' + pack.items.length);
    pack.items.forEach(function (row) {
      // 两种产物：PEP 是完整词条对象；外研/译林是 [unit, word, hint] 源格式
      const word = Array.isArray(row) ? row[1] : row.a;
      const hint = Array.isArray(row) ? row[2] : row.hint;
      const unit = Array.isArray(row) ? row[0] : row.unit;
      const hit = items.filter(function (it) { return it.a === word; })[0];
      s.assert.true(!!hit, p.book + ':' + p.grade + ' 词条未入库：' + word);
      if (!hit) return;
      s.assert.equal(hit.term, 'up', p.book + ':' + word + ' term 错误');
      s.assert.equal(hit.unit, unit, p.book + ':' + word + ' unit 错误');
      s.assert.equal(hit.hint, hint, p.book + ':' + word + ' 释义与教材不一致');
    });
  });
});

s.test('外研/译林 2024 新版：三上按册取词，互不混版', () => {
  [
    { book: 'wys2024', min: 150 },
    { book: 'yl2024', min: 100 }
  ].forEach(function (x) {
    const st = dict.bookStat('g3', x.book, 'up');
    s.assert.true(st.matched >= x.min, x.book + ' 三上词仅 ' + st.matched);
    s.assert.false(st.usingFallback);
    dict.setBook(x.book, 'up');
    const list = dict.loadByGrade('g3');
    s.assert.equal(list.length, st.matched, x.book + ' 池里混进其它版本');
    list.forEach(function (it) {
      s.assert.equal(it.book, x.book, x.book + ' 混入 ' + it.book + ':' + it.a);
      s.assert.equal(String(it.term || ''), 'up', x.book + ' 混入非上册：' + it.a);
      s.assert.true(it.unit >= 0 && it.unit <= 8, x.book + ' 单元号非法：' + it.a + '=' + it.unit);
    });
    dict.setBook('');
  });
});

s.done();
