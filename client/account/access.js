/* The owner's page for who can come in (/account/access, src/routes/door.ts):
   the two switches and the list. The server draws every line and row; this
   sends a change and puts back what the server answers. */
(function () {
  "use strict";
  var wordsEl = document.getElementById("access-words");
  var list = document.getElementById("access-list");
  var form = document.getElementById("access-add");
  var msg = document.getElementById("access-msg");
  if (!wordsEl || !list || !form) return;
  var W = JSON.parse(wordsEl.textContent);

  function say(text, bad) {
    msg.textContent = text;
    msg.hidden = !text;
    msg.className = "portal-msg" + (bad ? " bad" : "");
  }
  function send(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data || {} }; });
    }, function () { return { status: 0, data: {} }; });
  }
  /* True when it was saved; the page then shows what the server now holds. */
  function took(r) {
    if (r.status !== 200) {
      say(r.status === 0 ? W.offline : r.status === 404 ? W.signedOut : r.data.error || W.failed, true);
      return false;
    }
    document.querySelector('[data-line="inviteOnly"]').textContent = r.data.lines.door;
    document.querySelector('[data-line="blogPrivate"]').textContent = r.data.lines.blog;
    document.querySelector('[data-line="count"]').textContent = r.data.lines.count;
    list.innerHTML = r.data.rowsHtml; /* the server's own markup, every address escaped there */
    return true;
  }
  document.querySelectorAll("[data-switch]").forEach(function (box) {
    box.addEventListener("change", function () {
      var body = {};
      var want = box.checked;
      body[box.getAttribute("data-switch")] = want;
      box.disabled = true;
      send("/api/access/switches", body).then(function (r) {
        box.disabled = false;
        if (took(r)) say(W.saved);
        else box.checked = !want;
      });
    });
  });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    var button = form.querySelector("button");
    button.disabled = true;
    send("/api/access/add", { emails: form.elements.emails.value }).then(function (r) {
      button.disabled = false;
      if (!took(r)) return;
      var bad = r.data.bad;
      form.elements.emails.value = bad.join("\n");
      var said = r.data.added || !bad.length ? (r.data.added ? W.added.split("{n}").join(r.data.added) : W.addedNone) : "";
      say((said + (bad.length ? " " + W.bad.split("{list}").join(bad.join(", ")) : "")).trim(), bad.length > 0);
    });
  });
  /* Removing asks once, in the row itself. */
  list.addEventListener("click", function (e) {
    var b = e.target.closest("[data-remove]");
    if (!b) return;
    var email = b.getAttribute("data-remove");
    var ask = document.createElement("span");
    ask.className = "access-ask";
    var q = document.createElement("span");
    q.textContent = W.sure.split("{email}").join(email);
    var yes = document.createElement("button");
    var no = document.createElement("button");
    [yes, no].forEach(function (x) { x.type = "button"; x.className = "linkish"; });
    yes.textContent = W.yes;
    no.textContent = W.no;
    ask.append(q, yes, no);
    b.replaceWith(ask);
    no.focus();
    no.addEventListener("click", function () { ask.replaceWith(b); b.focus(); });
    yes.addEventListener("click", function () {
      yes.disabled = no.disabled = true;
      send("/api/access/remove", { email: email }).then(function (r) {
        if (took(r)) say(W.saved);
        else ask.replaceWith(b);
      });
    });
  });
})();
