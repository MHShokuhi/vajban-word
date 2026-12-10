/**
 * @OnlyCurrentDoc
 *
 * واج‌بان برای گوگل داکس. این کد فقط متن همین سند را می‌خواند و به ستون کنار سند می‌دهد. بررسی در مرورگر خود
 * نویسنده انجام می‌شود (Sidebar.html، با موتوری که از vajban.com بار می‌شود) و متن به هیچ کارگزاری نمی‌رود.
 *
 * The document is read as its paragraphs (list items and table cells included), in order; the sidebar checks them
 * joined by "\n" and calls back with (paragraph, start, end) spans. Before a span is selected or changed, the
 * paragraph's text there must still be what was checked, so an edit made meanwhile is never overwritten.
 */

function onOpen(e) {
  DocumentApp.getUi()
    .createAddonMenu()
    .addItem('بررسی متن', 'showSidebar')
    .addToUi();
}

function onInstall(e) {
  onOpen(e);
}

function showSidebar() {
  var html = HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('واج‌بان');
  DocumentApp.getUi().showSidebar(html);
}

/** The body of the tab the writer is in (documents with tabs), else of the document. */
function body_() {
  var doc = DocumentApp.getActiveDocument();
  try {
    var tab = doc.getActiveTab && doc.getActiveTab();
    if (tab) return tab.asDocumentTab().getBody();
  } catch (err) {}
  return doc.getBody();
}

/** The text of every paragraph, in order. */
function getParagraphs() {
  return body_().getParagraphs().map(function (p) { return p.getText(); });
}

/**
 * The Text child of paragraph `p` holding [start, end) of the paragraph's text, and the offset where it starts;
 * null if the span crosses two of them (an image or a footnote between).
 */
function textAt_(p, start, end) {
  var at = 0;
  for (var k = 0; k < p.getNumChildren(); k++) {
    var c = p.getChild(k);
    if (c.getType() !== DocumentApp.ElementType.TEXT) continue;
    var t = c.asText();
    var len = t.getText().length;
    if (start >= at && end <= at + len) return { text: t, offset: at };
    at += len;
  }
  return null;
}

/** Paragraph `i`, if its text at [start, end) is still `expected`. */
function paragraph_(paras, i, start, end, expected) {
  var p = paras[i];
  if (!p || p.getText().slice(start, end) !== expected) return null;
  return p;
}

/** Select the span in the document, so the writer sees the word. False if the text changed since the check. */
function selectSpan(i, start, end, expected) {
  var p = paragraph_(body_().getParagraphs(), i, start, end, expected);
  if (!p) return false;
  var found = textAt_(p, start, end);
  if (!found) return false;
  var doc = DocumentApp.getActiveDocument();
  var range = doc.newRange();
  if (end > start) range.addElement(found.text, start - found.offset, end - found.offset - 1);
  else range.addElement(found.text);
  doc.setSelection(range.build());
  return true;
}

/**
 * Replace spans: each {i, start, end, from, to}. Only the letters that differ are deleted and inserted, so the
 * formatting of the rest of the word (bold, links, size) stays. Right to left within a paragraph, so the offsets of
 * the others still hold. Returns how many were made and how many were skipped (the text changed meanwhile).
 */
function replaceSpans(edits) {
  var paras = body_().getParagraphs();
  edits = edits.slice().sort(function (a, b) { return b.i - a.i || b.start - a.start; });
  var done = 0, skipped = 0, lastI = -1, lastStart = Infinity;
  for (var n = 0; n < edits.length; n++) {
    var e = edits[n];
    // two spans that overlap in one paragraph: only the first (rightmost) is made
    if (e.i === lastI && e.end > lastStart) { skipped++; continue; }
    var p = paragraph_(paras, e.i, e.start, e.end, e.from);
    var found = p && textAt_(p, e.start, e.end);
    if (!found) { skipped++; continue; }
    var from = e.from, to = e.to;
    var pre = 0;
    while (pre < from.length && pre < to.length && from[pre] === to[pre]) pre++;
    var suf = 0;
    while (suf < from.length - pre && suf < to.length - pre && from[from.length - 1 - suf] === to[to.length - 1 - suf]) suf++;
    var s = e.start - found.offset + pre;
    var delEnd = e.end - found.offset - suf; // exclusive
    var ins = to.slice(pre, to.length - suf);
    if (delEnd > s) found.text.deleteText(s, delEnd - 1);
    if (ins) {
      if (s < found.text.getText().length) found.text.insertText(s, ins);
      else found.text.appendText(ins);
    }
    done++;
    lastI = e.i;
    lastStart = e.start;
  }
  return { done: done, skipped: skipped };
}
