// The demo of the sidebar (gdocs/demo.html, preview builds only): google.script.run over a document of paragraphs held
// in the page beside it, with Code.gs's logic for select and replace.
(function () {
  var docEl = parent.document.getElementById('doc');
  var paras = function () { return [].map.call(docEl.querySelectorAll('p'), function (p) { return p.textContent; }); };
  function runner(h) {
    var later = function (v) { setTimeout(function () { h.s && h.s(v); }, 60); };
    return {
      withFailureHandler: function (f) { h.f = f; return runner(h); },
      withSuccessHandler: function (s) { h.s = s; return runner(h); },
      getParagraphs: function () { later(paras()); },
      selectSpan: function (i, s, e, x) {
        var p = docEl.querySelectorAll('p')[i];
        var ok = !!p && p.textContent.slice(s, e) === x;
        if (ok) {
          var r = parent.document.createRange(); r.setStart(p.firstChild, s); r.setEnd(p.firstChild, e);
          var sel = parent.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        }
        later(ok);
      },
      replaceSpans: function (ed) {
        ed = ed.slice().sort(function (a, b) { return b.i - a.i || b.start - a.start; });
        var done = 0, skipped = 0, ps = docEl.querySelectorAll('p');
        ed.forEach(function (e) {
          var t = ps[e.i].textContent;
          if (t.slice(e.start, e.end) !== e.from) { skipped++; return; }
          ps[e.i].textContent = t.slice(0, e.start) + e.to + t.slice(e.end); done++;
        });
        later({ done: done, skipped: skipped });
      }
    };
  }
  window.google = { script: { get run() { return runner({}); } } };
})();
