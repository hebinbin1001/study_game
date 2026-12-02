/**
 * server/book-keys.js —— 教材版本 key 白名单（服务端校验用）
 *
 * 与前端 miniprogram/utils/constants.js 的 BOOKS 一一对应，
 * 由 tests/unit/book-keys-parity.test.js 守着。
 *
 * 2026-10-18：删除 'bjb'（部编版）。语文全国统一、本就不分版本，
 * 这个 key 存了也不改变出题结果，属于假选项；初高中也不细分版本
 * （中考/高考词汇统一）。
 * 2026-12-02：加 'pep2024'（人教版 2024 审定新版）、'wys2024'（外研 2024 新版）、
 * 'yl2024'（译林 2024 新版），旧版 'pep' / 'wys' 保留给仍在使用旧教材的地区；
 * 新版按「版本 + 册次」出题，册次目前只存本地。
 */
'use strict';

var BOOK_KEYS = ['', 'pep2024', 'wys2024', 'yl2024', 'pep', 'wys'];

function isValidBook(key) {
  return BOOK_KEYS.indexOf(String(key === undefined || key === null ? '' : key)) >= 0;
}

module.exports = { BOOK_KEYS: BOOK_KEYS, isValidBook: isValidBook };
