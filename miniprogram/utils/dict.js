/**
 * utils/dict.js —— 词库装载与抽题
 *
 * 职责：按学段装载内置 JSON 词库，提供随机抽题能力。
 *       内置 JSON 与 parser/validator 产出的词条共用统一 WordItem 结构。
 *
 * 关联需求：REQ-DICT-3（统一结构）、REQ-DICT-4（本地装载）、REQ-DICT-5（可扩展）
 *
 * 统一 WordItem 结构：{ type, q, a, hint, d?, ex?, ipa?, book?, term?, unit? }
 *   - type: 类型码（w1/w2/c1/c2/xhy/zc/fill/trans）
 *   - q:    题目（挖空位置用 * 标记）
 *   - a:    答案
 *   - hint: 提示/释义
 *   - d:    干扰项数组（可选，缺省由出题层补齐）
 *   - ex:   例句（可选，集中在 data/examples.js，见下方 attachExamples）
 *   - book: 教材版本（可选；pep2024 = 人教版 2024 新版 / pep = 旧版 / wys = 外研）
 *   - term: 册次（可选；up 上册 / down 下册，仅教材词条）
 *   - unit: 教材单元号（可选；仅教材词条，1 起）
 *
 * 内置 JSON 文件结构（data/<grade>.json）：
 *   {
 *     "grade": "kg",
 *     "label": "幼儿园",
 *     "items": [ { type, q, a, hint, d? }, ... ]
 *   }
 *
 * 扩展约定（REQ-DICT-5）：新增学段/题型仅改 data/ JSON 与 constants.js 枚举，
 *   不改本文件与出题逻辑。
 */

var constants = require('./constants');
var bank = require('./bank');
var EXAMPLES = require('../data/examples');

var GRADES = constants.GRADES;

// ============ 一、词库装载与缓存 ============

// 学段 → items 数组的内存缓存（避免重复 require/解析）
var gradeCache = {};
// 学段 → 纯内置 items 缓存（不含用户覆盖层；loadBuiltin 用）
var builtinCache = {};

// 用户题库覆盖层（2026-09-18）：由页面/启动时 setOverrides() 注入；
// 为空时 loadByGrade 等价于纯内置词库（测试与离线场景零影响）。
var overrideMap = null;
// 自建题库（挂在学段下作为附加题源）；同样由 setBanks() 注入
var bankMap = null;

// 当前教材版本（2026-10-08 二期：教材对接；2026-12-02 加 2024 新版 + 册次）。
// '' = 通用词表；pep2024 = 人教版 2024 审定版；pep / wys = 旧版。
// 由 app.js 启动时 setBook(storage.getBook(), storage.getBookTerm()) 注入。
var currentBook = '';
// 当前册次：up 上册 / down 下册 / '' 不分册（旧版词表按年级不分册）。
// 新版教材各地进度不同，按册对齐比按年级更稳（详见 constants.BOOKS 注释）。
var currentTerm = '';
// 「该版本词条至少要有这么多条才敢用它出题」——太少会让同一批词反复出现，
// 不足时自动回退到该学段的通用词表（规划文档 5.3：不能让用户看到空白）。
var MIN_BOOK_ITEMS = 20;

// 学段 key → 静态 require 的 JS 词库模块。
// 重要：微信小程序不支持 require .json 文件（会把路径解析成 .json.js 而失败），
// 动态拼接路径也无法被打包分析。故词库以 data/*.js 模块形式（module.exports = {...}）
// 静态引用，key 与 GRADES.key 一一对应。
var GRADE_DATA = {
  // 2026-10-08：学段按年级细分，从 7 档扩到 14 档。
  // ⚠️ 必须逐个静态 require（小程序不支持动态拼接路径，那样打不进包）。
  kg: require('../data/kg.js'),
  g1: require('../data/g1.js'),
  g2: require('../data/g2.js'),
  g3: require('../data/g3.js'),
  g4: require('../data/g4.js'),
  g5: require('../data/g5.js'),
  g6: require('../data/g6.js'),
  g7: require('../data/g7.js'),
  g8: require('../data/g8.js'),
  g9: require('../data/g9.js'),
  g10: require('../data/g10.js'),
  g11: require('../data/g11.js'),
  g12: require('../data/g12.js'),
  college: require('../data/college.js')
};

/**
 * 根据学段 key 查找 GRADES 中的配置项。
 * @param {string} grade 学段 key，如 'g3'
 * @returns {Object|null} GRADES 中的配置项，未找到返回 null
 */
function findGradeConfig(grade) {
  for (var i = 0; i < GRADES.length; i++) {
    if (GRADES[i].key === grade) {
      return GRADES[i];
    }
  }
  return null;
}

/**
 * 按学段装载对应内置 JSON 词库。
 *
 * 关联需求：REQ-DICT-4（本地装载，断网可加载）
 * @param {string} grade 学段 key，如 'kg'、'g3'
 * @returns {Array<Object>} 该学段的 WordItem 数组；学段不存在或文件缺失返回 []
 */
function loadByGrade(grade) {
  var key = cacheKeyOf(grade);
  // 命中缓存直接返回
  if (gradeCache.hasOwnProperty(key)) {
    return gradeCache[key];
  }

  var builtinItems = rawByGrade(grade);
  // 套上「用户题库覆盖层」（2026-09-18）：内置 ⊕ 新增 ⊕ 修改 − 停用。
  // 合并放在 dict 出口，凡是走 dict 取题的地方（字母射击 / 拼词 / 成语 / 贪吃蛇 /
  // 连连看 / 每日一题 / 关卡页题量统计）都自动跟着用户题库走，无需各自改代码。
  var merged = bank.applyOverrides(builtinItems, grade, overrideMap, bankMap);
  // 教材版本过滤：选了版本且该学段有足够该版本词条 → 只用该版本；否则回退通用。
  // 2026-12-02：新版按「版本 + 册次」精确匹配；旧版词表没有册次，忽略 term。
  var finalItems = filterByBook(merged, currentBook, currentTerm);

  // 缓存（覆盖层变化时由 setOverrides/refreshOverrides 统一清缓存）
  gradeCache[key] = finalItems;
  return finalItems;
}

/** 缓存 key：学段 + 教材版本 + 册次（换版本/册次要重新过滤，不能共用一份缓存） */
function cacheKeyOf(grade) {
  return String(grade || '') + '|' + currentBook + '|' + currentTerm;
}

/**
 * 同名同题型去重（跨教材版本会各有一条，例如 apple 同时属于旧版 PEP 与 2024 新版）。
 *
 * 只在「没选版本（通用）」与「版本词表不足回退」时使用：这两种情况会把所有版本
 * 混在一个池子里，没有去重的话同一关可能抽到两次 apple。
 * 选了具体版本时不需要它 —— 该版本内部本身是唯一的（构建时已去重）。
 *
 * @param {Array<Object>} items
 * @returns {Array<Object>}
 */
function dedupeByWord(items) {
  if (!items || !items.length) return items;
  var seen = Object.create(null);   // key -> 首次出现的 book
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) continue;
    var key = String(it.type || '') + '|' + String(it.a || it.q || '').toLowerCase();
    var b = String(it.book || '');
    if (Object.prototype.hasOwnProperty.call(seen, key)) {
      // 只去掉「同一个词出现在不同教材版本」的重复；同版本内已有的重复保持原样
      // （历史数据里有 4 条 g2 重复，删掉会让题量跌破既有下限，属另一件事）
      if (seen[key] !== b) continue;
      out.push(it);   // 同版本重复：保留（不改变既有行为）
      continue;
    }
    seen[key] = b;
    out.push(it);
  }
  return out;
}

/**
 * 按教材版本过滤词条。
 *
 * 口径（2026-12-02 起，分两套）：
 *   · **2024 新版（pep2024）**：严格按「版本 + 册次」取词，**不掺通用词** ——
 *     教材同步的意义就是这一册学什么就考什么；旧版/通用词里有一批旧教材才有的词
 *     （pencil-case / sharpener / French fries…），掺进来就又对不上教材了；
 *     该册词表不足 MIN_BOOK_ITEMS 条时整体回退（下册还没补），界面提示「先用通用词表」。
 *   · **旧版（pep / wys）**：维持 2026-10-08 的「通用 + 该版本」口径 ——
 *     旧版词表本身按年级、不分册，且只覆盖部分词，掺通用词是当时的既定行为。
 *
 * @param {Array<Object>} items 已套过用户覆盖层的词条
 * @param {string} book 教材版本 key（空 = 不过滤）
 * @param {string} [term] 册次（up/down；仅 pep2024 生效）
 * @returns {Array<Object>}
 */
function filterByBook(items, book, term) {
  if (!book || !items || !items.length) return dedupeByWord(items);
  var b = String(book || '');
  var t = String(term || '');
  if (constants.isNewBook(b) && !t) t = 'up'; // 新版默认上册（当前只补了上册）

  var matched = [];
  var generic = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var ib = String(it.book || '');
    if (ib === b && (!constants.isNewBook(b) || !t || String(it.term || '') === t)) {
      matched.push(it);
    } else if (!ib) {
      generic.push(it);
    }
  }

  if (matched.length >= MIN_BOOK_ITEMS) {
    // 新版严格只用教材册次词；旧版仍掺通用词（见上方口径）
    return constants.isNewBook(b) ? matched : generic.concat(matched);
  }
  return dedupeByWord(items);
}

/**
 * 设置当前教材版本 + 册次（''=通用 / pep2024 / pep / wys）。
 *
 * 2026-12-02：新版教材按册对齐（三上/四上/五上…），所以 term 必须一起传；
 * 旧版词表没有册次概念，切到旧版时 term 自动清空。
 * 会清空出题缓存，下一次取题立即生效。
 *
 * @param {string} book
 * @param {string} [term] up 上册 / down 下册 / '' 不分册
 * @returns {string} 生效后的版本 key
 */
function setBook(book, term) {
  var k = String(book || '');
  var t = String(term === undefined || term === null ? '' : term);
  if (constants.isNewBook(k) && !t) t = 'up';   // 新版默认上册（目前只补了上册）
  if (!constants.isNewBook(k)) t = '';           // 旧版/通用没有册次
  if (k === currentBook && t === currentTerm) return currentBook;
  currentBook = k;
  currentTerm = t;
  clearCache();
  return currentBook;
}

/** 读当前教材版本 */
function getBook() {
  return currentBook;
}

/** 读当前册次（up/down/''） */
function getTerm() {
  return currentTerm;
}

/**
 * 某学段某教材版本的词条覆盖情况（端上提示「该版本词表正在补充」用）。
 * @param {string} grade
 * @param {string} [book] 省略则用当前版本
 * @param {string} [term] 册次；仅 pep2024 生效
 * @returns {{total:number, matched:number, usingFallback:boolean}}
 */
function bookStat(grade, book, term) {
  var b = book === undefined || book === null ? currentBook : String(book || '');
  var t = term === undefined || term === null ? currentTerm : String(term || '');
  if (constants.isNewBook(b) && !t) t = 'up';
  var items = rawByGrade(grade);
  var matched = 0;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (String(it.book || '') !== b) continue;
    if (constants.isNewBook(b) && t && String(it.term || '') !== t) continue;
    matched++;
  }
  return {
    total: items.length,
    matched: matched,
    usingFallback: !!b && matched < MIN_BOOK_ITEMS
  };
}

/**
 * 取「纯内置」词条（不套用户覆盖层）。
 *
 * 题库页需要它来展示「被停用的内置条目」（合并结果里这些已经不在），
 * 以及判断某条到底是不是内置的。
 * @param {string} grade 学段 key
 * @returns {Array<Object>}
 */
function loadBuiltin(grade) {
  return rawByGrade(grade);
}

/** 内部：读 data/*.js 里的原始内置词条（带缓存） */
function rawByGrade(grade) {
  if (builtinCache.hasOwnProperty(grade)) return builtinCache[grade];

  var config = findGradeConfig(grade);
  if (!config) {
    builtinCache[grade] = [];
    return [];
  }

  // 从静态映射取内置 JS 词库模块（见 GRADE_DATA 说明）。
  var dict = GRADE_DATA[grade];
  var items = [];
  // 兼容两种 JSON 结构：{ items: [] } 或直接为数组
  if (Array.isArray(dict)) {
    items = dict;
  } else if (dict && Array.isArray(dict.items)) {
    items = dict.items;
  } else {
    items = [];
  }

  // 例句在「原始内置」这一层补，见下方 attachExamples 的说明
  items = attachExamples(items, grade);

  builtinCache[grade] = items;
  return items;
}

/**
 * 给内置词条补上例句（2026-10-28）。
 *
 * 补在「原始内置」这一层，而不是各个消费方各补一次：结算页错题卡、预习卡、
 * 生词本练习都从 dict 取词，补一次全都拿得到，没有第 N 个页面忘了接的可能。
 *
 * 词条自己带 `ex` 的优先（用户题库 patch 过的条目走这条路），不被这里覆盖 ——
 * 否则家长在题库里改过的例句，一升级就被打回原样。
 *
 * @param {Array<Object>} items data/*.js 的原始词条
 * @param {string} grade 学段 key
 * @returns {Array<Object>} 带 ex 的新数组；一条都没补上时**返回原数组**（不白拷贝）
 */
function attachExamples(items, grade) {
  var table = EXAMPLES[grade];
  if (!table || !items || !items.length) return items;

  var out = [];
  var hit = 0;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it) { out.push(it); continue; }

    var text = it.ex || '';
    if (!text) {
      var a = it.a === undefined || it.a === null ? '' : String(it.a);
      // 词库里的词形大小写不统一（T-shirt / French fries / P.E.），查表补一次小写兜底
      text = table[a] || table[a.toLowerCase()] || '';
    }
    if (!text) { out.push(it); continue; }

    var copy = {};
    for (var k in it) {
      if (Object.prototype.hasOwnProperty.call(it, k)) copy[k] = it[k];
    }
    copy.ex = text;
    out.push(copy);
    hit++;
  }
  // 一条都没补上就原样返回：全站 2400 多条词，为「结构统一」白复制一遍不值
  return hit ? out : items;
}

/**
 * 预装载全部学段词库到缓存（应用启动时可选调用，加速首次出题）。
 * @returns {Object} 各学段 items 数量统计，如 { kg: 100, g1: 75, ... }
 */
function preloadAll() {
  var stats = {};
  for (var i = 0; i < GRADES.length; i++) {
    var items = loadByGrade(GRADES[i].key);
    stats[GRADES[i].key] = items.length;
  }
  return stats;
}

/**
 * 清除指定学段缓存（词库热更新/导入后调用）。
 * @param {string} grade 学段 key，省略则清空全部缓存
 */
function clearCache(grade) {
  if (grade) {
    // 学段可能有多份缓存（每个教材版本一份）→ 按前缀清
    var prefix = String(grade) + '|';
    Object.keys(gradeCache).forEach(function (k) {
      if (k.indexOf(prefix) === 0) delete gradeCache[k];
    });
  } else {
    gradeCache = {};
  }
}

/**
 * 注入/更新「用户题库覆盖层」（2026-09-18）。
 *
 * 题库页拉完云端覆盖记录后调它，随后所有取题自动走合并后的题库；
 * 传空数组 = 恢复纯内置词库。内部会清掉学段缓存，保证立即生效。
 *
 * @param {Array<Object>} list 覆盖记录列表（见 utils/bank.js）
 */
function setOverrides(list) {
  overrideMap = bank.setOverrides(list);
  clearCache();
  return overrideMap;
}

/** 读当前覆盖层（页面渲染来源标签用） */
function getOverrides() {
  return overrideMap || bank.getOverrides();
}

/**
 * 注入/更新「自建题库列表」（2026-09-18）。
 * 自建库挂在某个学段下作为该学段的附加题源；enabled=false 的库不参与出题。
 * @param {Array<Object>} list [{bankId,name,grade,enabled}]
 */
function setBanks(list) {
  bankMap = bank.setBanks(list);
  clearCache();
  return bankMap;
}

/** 读当前自建库列表（题库页渲染用） */
function getBanks() {
  return bankMap || bank.getBanks();
}

/**
 * 本地改完覆盖层后重新读一遍（题库页保存/删除后调）。
 * 与 setOverrides 的差别：数据源是本地缓存而不是服务端返回值，
 * 用于「先本地生效、再异步推云端」的路径。
 */
function refreshOverrides() {
  overrideMap = bank.getOverrides();
  bankMap = bank.getBanks();
  clearCache();
  return overrideMap;
}

// ============ 二、随机抽题 ============

/**
 * 内部：从候选池中按排除集随机取 1 条（元素 q 字段去重）。
 * @param {Array<Object>} items 候选词条
 * @param {Array<string|Object>} [exclude] 已出题目
 * @returns {Object|null}
 */
function pickRandom(items, exclude) {
  if (!items || items.length === 0) return null;
  var excludeSet = {};
  if (exclude && exclude.length > 0) {
    for (var i = 0; i < exclude.length; i++) {
      var ex = exclude[i];
      var q = (typeof ex === 'string') ? ex : (ex && ex.q);
      if (q) excludeSet[q] = true;
    }
  }
  var available = [];
  for (var j = 0; j < items.length; j++) {
    var it = items[j];
    var key = it && it.q;
    if (!excludeSet[key]) available.push(it);
  }
  if (available.length === 0) return null;
  return available[Math.floor(Math.random() * available.length)];
}

/**
 * 从指定学段按题型分类过滤词条（分类定义见 constants.TYPE_GROUPS）。
 * @param {string} grade 学段 key
 * @param {string} groupKey 分类 key；'all'/空 = 返回全量词条
 * @returns {Array<Object>} 过滤后词条（无则空数组）
 */
function filterByGroup(grade, groupKey) {
  var items = loadByGrade(grade);
  if (!groupKey || groupKey === 'all') return items;
  var out = [];
  for (var i = 0; i < items.length; i++) {
    if (constants.isItemInGroup(items[i], groupKey)) out.push(items[i]);
  }
  return out;
}

/**
 * 从指定学段 + 题型分类随机抽取一条（带已出排重，签名对齐 randomItem）。
 * @param {string} grade 学段 key
 * @param {string} groupKey 分类 key（'all' 等价综合）
 * @param {Array<string|Object>} [exclude] 已出题目
 * @returns {Object|null}
 */
function randomItemByGroup(grade, groupKey, exclude) {
  return pickRandom(filterByGroup(grade, groupKey), exclude);
}

/**
 * 从指定学段随机抽取一条题目，可选排除已出题目。
 *
 * 关联需求：REQ-DICT-3（统一结构）
 * @param {string} grade 学段 key
 * @param {Array<string|Object>} [exclude] 已出题目，元素为题目文本(q)或 item 对象；匹配 q 字段去重
 * @returns {Object|null} WordItem，无可用题目返回 null
 */
function randomItem(grade, exclude) {
  return pickRandom(loadByGrade(grade), exclude);
}

/**
 * 从指定学段批量抽取不重复题目。
 * @param {string} grade 学段 key
 * @param {number} count 需要抽取的题数
 * @returns {Array<Object>} WordItem 数组，不足时返回实际能抽到的数量
 */
function randomItems(grade, count) {
  var items = loadByGrade(grade);
  if (items.length === 0 || count <= 0) {
    return [];
  }

  // 复制后 Fisher-Yates 洗牌取前 count 条
  var pool = items.slice();
  var n = pool.length;
  var max = Math.min(count, n);
  for (var i = 0; i < max; i++) {
    var j = i + Math.floor(Math.random() * (n - i));
    var tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, max);
}

// ============ 三、对外接口 ============

module.exports = {
  loadByGrade: loadByGrade,
  loadBuiltin: loadBuiltin,
  randomItem: randomItem,
  randomItems: randomItems,
  filterByGroup: filterByGroup,
  randomItemByGroup: randomItemByGroup,
  preloadAll: preloadAll,
  clearCache: clearCache,
  // 用户题库覆盖层（2026-09-18）
  setOverrides: setOverrides,
  getOverrides: getOverrides,
  setBanks: setBanks,
  getBanks: getBanks,
  refreshOverrides: refreshOverrides,
  findGradeConfig: findGradeConfig,
  // 教材版本（2026-10-08 二期；2026-12-02 加册次）
  setBook: setBook,
  getBook: getBook,
  getTerm: getTerm,
  bookStat: bookStat,
  MIN_BOOK_ITEMS: MIN_BOOK_ITEMS,
  // 例句补装（2026-10-28）：纯函数，导出只为单测能直接验「自带 ex 优先」这条规则 ——
  // 走 loadBuiltin 验不了，因为 builtinCache 是故意的常驻缓存（clearCache 不清它）
  attachExamples: attachExamples
};
