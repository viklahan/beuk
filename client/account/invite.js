/* The owner's invite page (/account/invite, src/routes/invite.ts): keeps the
   email beside the form in step with what is typed, and sends it. The page's
   words come from the server in #invite-words. */
(function () {
  "use strict";
  var form = document.getElementById("invite-form");
  var frame = document.getElementById("invite-preview");
  var wordsEl = document.getElementById("invite-words");
  if (!form || !frame || !wordsEl) return;
  var W = JSON.parse(wordsEl.textContent);
  var msg = document.getElementById("invite-msg");
  var sentCard = document.getElementById("invite-sent");
  var buttons = form.querySelectorAll("button");
  var mailOff = form.querySelector("[data-send]").disabled;

  function value(name) { return form.elements[name].value.trim(); }
  function say(text, kind) {
    msg.textContent = text;
    msg.className = "invite-msg" + (kind ? " " + kind : "");
  }
  function post(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data || {} }; });
    }, function () { return { status: 0, data: {} }; });
  }
  /* Why a request did not work, in the page's words. The API answers 404 to anyone who is not a signed-in admin. */
  function trouble(r, otherwise) {
    if (r.status === 0) return W.offline;
    if (r.status === 404) return W.signedOut;
    return r.data.error || otherwise;
  }

  /* ---- the preview: the newest answer wins, and the frame is as tall as the email ---- */
  var asked = 0;
  var timer = 0;
  function fit() {
    var doc = frame.contentDocument;
    if (doc && doc.body) frame.style.height = doc.body.scrollHeight + "px";
  }
  frame.addEventListener("load", fit);
  window.addEventListener("resize", fit);
  function preview() {
    var mine = ++asked;
    post("/api/invite/preview", { name: value("name"), message: value("message") }).then(function (r) {
      if (mine !== asked) return;
      if (r.status !== 200) { say(trouble(r, W.previewFailed), "bad"); return; }
      frame.srcdoc = r.data.html;
    });
  }
  form.addEventListener("input", function (e) {
    if (e.target.name === "email") return;
    clearTimeout(timer);
    timer = setTimeout(preview, 300);
  });
  preview();

  /* ---- sending ---- */
  function busy(on) {
    buttons.forEach(function (b) { b.disabled = on || mailOff; });
  }
  function need(name, words) {
    if (value(name)) return true;
    say(words, "bad");
    form.elements[name].focus();
    return false;
  }
  function remember(name, email) {
    var li = document.createElement("li");
    var who = document.createElement("span");
    who.className = "item-title";
    who.textContent = name;
    var where = document.createElement("span");
    where.className = "item-meta";
    where.textContent = email;
    li.append(who, where);
    sentCard.querySelector("ul").prepend(li);
    sentCard.hidden = false;
  }
  function send(toMe) {
    if (!need("name", W.addName)) return;
    if (!toMe && !need("email", W.addEmail)) return;
    var name = value("name");
    busy(true);
    say(W.sending);
    post("/api/invite", { name: name, email: value("email"), message: value("message"), toMe: toMe }).then(function (r) {
      busy(false);
      if (r.status !== 200 || !r.data.ok) { say(trouble(r, W.notSent), "bad"); return; }
      say((toMe ? W.sentToMe : W.sent).split("{email}").join(r.data.sent), "ok");
      if (toMe) return;
      remember(name, r.data.sent);
      form.reset();
      preview();
      form.elements.name.focus();
    });
  }
  form.addEventListener("submit", function (e) { e.preventDefault(); send(false); });
  form.querySelector("[data-send-me]").addEventListener("click", function () { send(true); });
})();
