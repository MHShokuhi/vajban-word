/*
 * Word bridge for the Vajban page.
 * Runs inside the WebView2 task pane of the "Vajban" Word add-in:
 * pulls text from the document, pushes the corrected text back, and drives
 * the add-in settings (enable/disable, tracked changes, release checks).
 */
(function () {
    "use strict";
    var webview = window.chrome && window.chrome.webview;
    if (!webview) return; // plain browser: the page works as usual, no bar

    function post(msg) { webview.postMessage(msg); }
    function byId(id) { return document.getElementById(id); }
    function editor() { return byId("text"); }
    function readText() { var b = editor(); return b ? b.textContent : ""; }
    function setText(t) {
        var b = editor();
        if (!b) return;
        b.textContent = t;
        b.classList.toggle("is-empty", t === "");
        try {
            b.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: t }));
        } catch (e) {
            b.dispatchEvent(new Event("input", { bubbles: true }));
        }
    }

    var state = { enabled: true, tracked: false, version: "", commit: "" };
    var received = null; // {id, mode, text}: the Word snapshot the pane is working on

    function el(tag, attrs, text) {
        var n = document.createElement(tag);
        if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
        if (text != null) n.textContent = text;
        return n;
    }

    var bar = el("div", { id: "vjb-bar", dir: "rtl" });
    var row = el("div", { "class": "vjb-row" });

    var switchLabel = el("label", { id: "vjb-switch", title: "فعال یا غیرفعال کردن افزونهٔ واج‌بان در ورد" });
    var enabledBox = el("input", { type: "checkbox", id: "vjb-enabled" });
    enabledBox.checked = true;
    switchLabel.appendChild(enabledBox);
    switchLabel.appendChild(el("span", { "class": "vjb-track" }));
    switchLabel.appendChild(el("span", null, "فعال"));
    row.appendChild(switchLabel);

    var seg = el("div", { id: "vjb-seg" });
    var getSel = el("button", { id: "vjb-get-sel", title: "متن انتخاب‌شده در ورد را برای بررسی بیاور" }, "از انتخاب");
    var getDoc = el("button", { id: "vjb-get-doc", title: "کل متن سند را برای بررسی بیاور" }, "از سند");
    seg.appendChild(getSel);
    seg.appendChild(getDoc);
    row.appendChild(seg);

    var applyBtn = el("button", { id: "vjb-apply", "class": "vjb-primary", disabled: "" }, "به ورد بده");
    row.appendChild(applyBtn);

    var settingsBtn = el("button", { id: "vjb-settings", "class": "vjb-icon", title: "تنظیمات", "aria-label": "تنظیمات" }, "⚙");
    row.appendChild(settingsBtn);

    bar.appendChild(row);
    var statusEl = el("div", { id: "vjb-status", "aria-live": "polite", role: "status" });
    bar.appendChild(statusEl);

    var pop = el("div", { id: "vjb-pop", hidden: "" });
    var trackedLabel = el("label", { title: "اصلاح‌ها به‌صورت تغییرات ردیابی در ورد ثبت شوند" });
    var trackedBox = el("input", { type: "checkbox", id: "vjb-tracked" });
    trackedLabel.appendChild(trackedBox);
    trackedLabel.appendChild(el("span", null, "ثبت اصلاح‌ها به‌صورت تغییرات ردیابی"));
    pop.appendChild(trackedLabel);
    var meta = el("div", { "class": "vjb-meta", id: "vjb-version" }, "");
    pop.appendChild(meta);
    var checkReleaseBtn = el("button", { id: "vjb-check-release" }, "بررسی نسخهٔ تازه");
    pop.appendChild(checkReleaseBtn);
    var releaseStatus = el("div", { id: "vjb-release-status" });
    pop.appendChild(releaseStatus);
    var releaseOpen = el("button", { id: "vjb-release-open", "class": "vjb-primary", hidden: "" }, "صفحهٔ انتشار");
    pop.appendChild(releaseOpen);
    bar.appendChild(pop);

    // floating «قبلی/بعدی» for very long documents, with Alt+Arrow shortcuts
    var navBar = el("div", { id: "vjb-nav", dir: "rtl" });
    var prevBtn = el("button", { id: "vjb-prev", title: "ایراد قبلی (Alt+بالا)" }, "قبلی");
    var navCount = el("span", { id: "vjb-count" }, "");
    var nextBtn = el("button", { id: "vjb-next", title: "ایراد بعدی (Alt+پایین)" }, "بعدی");
    navBar.appendChild(prevBtn);
    navBar.appendChild(navCount);
    navBar.appendChild(nextBtn);

    function popoverEl() { return byId("popover"); }
    function faNum(n) { return String(n).replace(/[0-9]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹"[Number(d)]; }); }

    // The marked spans in reading order, taken from the CSS highlights the page paints.
    // null when this engine has no Highlight API (then the page's own note is driven).
    var MARK_NAMES = ["vb-red", "vb-yellow", "vb-blue", "vb-red-open", "vb-yellow-open", "vb-blue-open", "vb-sentence", "vb-sentence-open"];
    function highlightSpans() {
        if (!window.CSS || !CSS.highlights || typeof Highlight !== "function") return null;
        var list = [];
        var seen = {};
        MARK_NAMES.forEach(function (name) {
            var set = CSS.highlights.get(name);
            if (!set) return;
            var sentence = name.indexOf("sentence") >= 0;
            var each = function (r) {
                var key = r.startOffset + ":" + r.endOffset;
                if (seen[key]) return;
                seen[key] = true;
                list.push({ s: r.startOffset, e: r.endOffset, sentence: sentence, range: r });
            };
            if (set.forEach) set.forEach(each);
            else Array.prototype.forEach.call(set, each);
        });
        list.sort(function (a, b) { return a.s - b.s || (b.sentence ? 1 : 0) - (a.sentence ? 1 : 0); });
        return list;
    }

    var navOffset = null; // text offset of the last visited span start

    function showCount(spans) {
        if (spans === undefined) spans = highlightSpans();
        if (spans === null) {
            // no Highlight API: mirror the page's own note counter
            var pop = popoverEl();
            var label = pop && !pop.hidden ? pop.querySelector(".pop-nav span") : null;
            navCount.textContent = label ? label.textContent : "";
            return;
        }
        if (!spans.length) { navCount.textContent = ""; return; }
        var idx = -1;
        for (var i = 0; i < spans.length; i++) {
            if (navOffset !== null && spans[i].s >= navOffset) { idx = i; break; }
        }
        navCount.textContent = idx >= 0 ? faNum(idx + 1) + " از " + faNum(spans.length) : "";
    }

    // Open the page's own note on one mark by clicking it (same as a tap on the word).
    function openSpan(sp) {
        var rects = sp.range.getClientRects();
        var r = rects.length ? rects[0] : sp.range.getBoundingClientRect();
        if (!r || (!r.width && !r.height)) return false;
        var dy = 0;
        if (r.top < 90) dy = r.top - 90;
        else if (r.bottom > window.innerHeight - 70) dy = r.bottom - (window.innerHeight - 70);
        if (dy) {
            window.scrollBy(0, dy);
            rects = sp.range.getClientRects();
            r = rects.length ? rects[0] : sp.range.getBoundingClientRect();
        }
        var x = r.left + Math.min(Math.max(r.width / 2, 2), 40);
        var y = r.top + r.height / 2;
        var sel = window.getSelection();
        if (sel && !sel.isCollapsed) sel.collapse(editor(), 0);
        editor().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
        return true;
    }

    function navStep(dir) {
        var spans = highlightSpans();
        if (spans && spans.length) {
            var target = null;
            if (navOffset === null) target = dir > 0 ? spans[0] : spans[spans.length - 1];
            else if (dir > 0) {
                for (var i = 0; i < spans.length; i++) if (spans[i].s > navOffset) { target = spans[i]; break; }
            } else {
                for (var j = spans.length - 1; j >= 0; j--) if (spans[j].s < navOffset) { target = spans[j]; break; }
            }
            if (!target || !openSpan(target)) return false;
            navOffset = target.s;
            showCount(spans);
            return true;
        }
        // fallback: drive the page's note
        var pop = popoverEl();
        if (pop && !pop.hidden) {
            var btn = pop.querySelector('[data-nav="' + dir + '"]');
            if (btn && !btn.disabled) { btn.click(); return true; }
            return false;
        }
        var review = byId("review");
        if (review && !review.disabled) {
            review.click();
            if (dir < 0) {
                // the note opens on the first issue: step back once for «قبلی»
                var back = pop && !pop.hidden ? pop.querySelector('[data-nav="-1"]') : null;
                if (back && !back.disabled) back.click();
            }
            return true;
        }
        return false;
    }
    prevBtn.onclick = function (ev) { if (ev) ev.stopPropagation(); navStep(-1); };
    nextBtn.onclick = function (ev) { if (ev) ev.stopPropagation(); navStep(1); };
    document.addEventListener("keydown", function (ev) {
        if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
        if (ev.key === "ArrowDown") { ev.preventDefault(); ev.stopPropagation(); navStep(1); }
        else if (ev.key === "ArrowUp") { ev.preventDefault(); ev.stopPropagation(); navStep(-1); }
    }, true);

    var popWatch = popoverEl();
    if (popWatch && window.MutationObserver) {
        new MutationObserver(function () { showCount(); }).observe(popWatch, { attributes: true, childList: true, subtree: true });
    }

    var statusTimer = null;
    function status(text, kind) {
        statusEl.textContent = text || "";
        statusEl.className = kind ? "vjb-" + kind : "";
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (text && kind !== "err") statusTimer = setTimeout(function () { statusEl.textContent = ""; }, 9000);
    }

    function renderState() {
        enabledBox.checked = !!state.enabled;
        trackedBox.checked = !!state.tracked;
        getSel.disabled = getDoc.disabled = !state.enabled;
        applyBtn.disabled = !state.enabled || !received;
        var v = "نسخهٔ افزونه " + (state.version || "?");
        if (state.commit) v += " — تعهد واج‌بان " + state.commit;
        meta.textContent = v;
    }

    getSel.onclick = function () { post({ type: "get-text", mode: "selection" }); };
    getDoc.onclick = function () { post({ type: "get-text", mode: "document" }); };
    applyBtn.onclick = function () {
        if (!received) { status("اول متن را از ورد بگیرید.", "warn"); return; }
        post({ type: "apply-text", id: received.id, mode: received.mode, text: readText() });
        status("در حال اعمال در ورد…");
    };
    settingsBtn.onclick = function () { pop.hidden = !pop.hidden; };
    enabledBox.onchange = function () {
        post({ type: "set-enabled", enabled: enabledBox.checked });
        if (!enabledBox.checked) status("افزونه غیرفعال شد؛ از نوار «واج‌بان» در ورد دوباره فعال کنید.", "warn");
    };
    trackedBox.onchange = function () { post({ type: "set-tracked", tracked: trackedBox.checked }); };
    var releaseUrl = "";
    checkReleaseBtn.onclick = function () {
        releaseUrl = "";
        releaseOpen.hidden = true;
        releaseStatus.className = "";
        releaseStatus.textContent = "در حال بررسی…";
        post({ type: "check-release" });
    };
    releaseOpen.onclick = function () {
        if (releaseUrl) post({ type: "open-url", url: releaseUrl });
    };

    function handle(msg) {
        if (!msg || typeof msg !== "object") return;
        switch (msg.type) {
            case "state":
                if (typeof msg.enabled === "boolean") state.enabled = msg.enabled;
                if (typeof msg.tracked === "boolean") state.tracked = msg.tracked;
                if (typeof msg.version === "string") state.version = msg.version;
                if (typeof msg.commit === "string") state.commit = msg.commit;
                renderState();
                break;
            case "word-text":
                // never silently discard edits made in the pane
                if (received && readText() !== received.text &&
                        !window.confirm("متن پنل ویرایش شده است. با خواندن دوباره از ورد، تغییرهای پنل از دست می‌رود. ادامه داده شود؟")) {
                    status("خواندن متن از ورد لغو شد.", "warn");
                    break;
                }
                received = { id: msg.id, mode: msg.mode, text: msg.text || "" };
                navOffset = null;
                setText(received.text);
                renderState();
                showCount();
                status((msg.mode === "selection" ? "متن انتخاب‌شده" : "متن اصلی سند") + " از ورد خوانده شد.", "ok");
                post({ type: "debug", event: "word-text-received", length: received.text.length });
                break;
            case "applied":
                if (msg.ok) {
                    // the snapshot is consumed: further edits need a fresh pull from Word
                    received = null;
                    renderState();
                    status(msg.message || "در ورد اعمال شد.", "ok");
                }
                else status(msg.message || "اعمال در ورد انجام نشد.", "err");
                post({ type: "debug", event: "applied-shown", ok: !!msg.ok });
                break;
            case "status":
                status(msg.text || "", msg.kind || "");
                break;
            case "release-status":
                releaseStatus.className = msg.kind ? "vjb-" + msg.kind : "";
                releaseStatus.textContent = msg.message || "";
                break;
            case "release":
                releaseUrl = msg.url || "";
                releaseOpen.hidden = !releaseUrl;
                releaseOpen.textContent = "دریافت نسخهٔ " + (msg.version || "تازه");
                releaseStatus.className = "vjb-ok";
                releaseStatus.textContent = "نسخهٔ " + (msg.version || "تازه") + " منتشر شده است. برای به‌روزرسانی، ورد را ببندید، بستهٔ تازه را از صفحهٔ انتشار بگیرید و install.ps1 را اجرا کنید.";
                break;
            case "request-apply":
                if (!received) { status("اول متن را از ورد بگیرید.", "warn"); post({ type: "debug", event: "request-apply-no-snapshot" }); break; }
                post({ type: "debug", event: "request-apply", hasSnapshot: true });
                post({ type: "apply-text", id: received.id, mode: received.mode, text: readText() });
                status("در حال اعمال در ورد…");
                break;
        }
    }
    webview.addEventListener("message", function (ev) { handle(ev.data); });

    function mount() {
        document.body.insertBefore(bar, document.body.firstChild);
        document.body.appendChild(navBar);
        document.body.classList.add("vjb-has-bar");
        // editing shifts every mark: forget the visited offset (deferred so the
        // page's own input handler has repainted the highlights first)
        var ed = editor();
        if (ed) ed.addEventListener("input", function () {
            navOffset = null;
            setTimeout(showCount, 0);
        });
        renderState();
        showCount();
        post({ type: "ready" });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
})();
