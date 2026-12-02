/**
 * tools/dict/apply-pep2024.js —— 把「人教版 PEP 2024 新版（上册）」词表合并进内置词库（幂等）
 *
 * 为什么单独一个脚本、不跟着 apply-book-words 一起跑：
 *   · 2024 新版是**按册**的（三上/四上/五上），字段是 book=pep2024 + term=up + unit；
 *     旧版词表是**按年级**的（book=pep/wys），两套口径不能混在一个循环里；
 *   · 新版教材替换旧版是逐年的（2024 三上 → 2025 四上 → 2026 五上），
 *     补一册跑一次，旧版词表保持不动，互不影响。
 *
 * 合并规则（与 2026-12-02 的教材口径一致）：
 *   1. 同年级、同题型、同答案且**已经是 pep2024** 的词条 → 更新（改释义/音标/单元），不重复加；
 *   2. 旧版（pep/wys）或通用里已有的同一个词 → **仍加一条 pep2024**：
 *      两套教材的同一个词可能释义/音标不同（如 orange 旧版「橙子」/新版「橙红色」），
 *      而且删掉旧条目会让「旧版」用户少词。运行时会按所选版本过滤，不会同屏出现；
 *   3. 打包目录只存运行时要用的字段；来源/排除项留在 tools/dict/book-words/pep2024/ 下。
 *
 * 用法：
 *   node tools/dict/apply-pep2024.js --dry   # 只看统计
 *   node tools/dict/apply-pep2024.js         # 写入 miniprogram/data/g*.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'miniprogram', 'data');
const DRY = process.argv.indexOf('--dry') >= 0;
const GRADES = ['g3', 'g4', 'g5'];

function loadGrade(grade) {
  const src = fs.readFileSync(path.join(DATA_DIR, grade + '.js'), 'utf8');
  return JSON.parse(src.replace(/^\s*module\.exports\s*=\s*/, '').replace(/;\s*$/, ''));
}
function saveGrade(grade, obj) {
  obj.count = obj.items.length;
  // 与现有 data/*.js 一致：单行 JSON，减小包体
  fs.writeFileSync(path.join(DATA_DIR, grade + '.js'), 'module.exports=' + JSON.stringify(obj) + ';\n', 'utf8');
}
function keyOf(it) {
  return String(it.type || '') + '|' + String(it.a || it.q || '').toLowerCase();
}

function main() {
  const stat = {};
  GRADES.forEach(function (grade) {
    const obj = loadGrade(grade);
    const pack = require(path.join(__dirname, 'book-words', 'pep2024', grade + '.js'));
    const byKey = {};
    obj.items.forEach(function (it) { byKey[keyOf(it)] = it; });

    let added = 0;
    let updated = 0;
    let kept = 0;
    pack.items.forEach(function (it) {
      const key = keyOf(it);
      const hit = byKey[key];
      if (hit && hit.book === 'pep2024') {
        // 同一条（重跑）：以 pack 为准更新，不新增
        hit.hint = it.hint;
        hit.ipa = it.ipa;
        hit.py = it.py;
        hit.term = it.term;
        hit.unit = it.unit;
        updated++;
        return;
      }
      if (hit) {
        // 同词但属于旧版/通用：保留原条目，再追加一条新版条目（运行期按版本过滤）
        kept++;
      }
      const copy = {};
      Object.keys(it).forEach(function (k) { copy[k] = it[k]; });
      obj.items.push(copy);
      byKey[key] = copy;
      added++;
    });

    if (!DRY) saveGrade(grade, obj);
    stat[grade] = { added: added, updated: updated, sameWordOtherBook: kept, total: obj.items.length };
  });

  console.log(DRY ? '[dry] 未写文件' : '已写入 miniprogram/data/{g3,g4,g5}.js');
  console.log(JSON.stringify(stat, null, 2));
}

main();
