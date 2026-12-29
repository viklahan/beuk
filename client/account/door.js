/* The invitation page (src/door/page.ts): sign in, create an account, the
   two-step code, a password reset, and the "check your inbox" step. It calls
   the same endpoints as the studio's own sign-in. The page stands at the
   address that was asked for, so letting someone in is loading it again. */
(function () {
  "use strict";
  var wordsEl = document.getElementById("door-words");
  var card = document.querySelector(".door-card");
  if (!wordsEl || !card) return;
  var W = JSON.parse(wordsEl.textContent);
  var msg = card.querySelector(".door-msg");
  var views = card.querySelectorAll("[data-view]");
  var challenge = null;

  function say(text, bad) {
    msg.textContent = text || "";
    msg.className = "door-msg" + (bad ? " bad" : "");
  }
  function show(name) {
    views.forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    say("");
    var first = card.querySelector('[data-view="' + name + '"] input');
    if (first) first.focus();
  }
  function post(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) { return { status: r.status, data: data || {} }; });
    }, function () { return { status: 0, data: {} }; });
  }
  /* The front page and the studio's sign-in links lead to the studio; any other address is where they were going. */
  function enter() {
    var q = new URLSearchParams(location.search);
    var studio = /^\/studio\/?$/i.test(location.pathname);
    if (location.pathname === "/" || (studio && !q.has("then") && (q.has("signin") || q.has("signup")))) location.assign("/studio");
    else location.reload();
  }
  function value(form, name) { return form.elements[name].value.trim(); }

  var send = {
    signin: function (form) {
      return post("/api/auth/login", { email: value(form, "email"), password: form.elements.password.value }).then(function (r) {
        if (r.status === 200 && r.data.twoStep) { challenge = r.data.challenge; show("code"); return true; }
        if (r.status === 200) { enter(); return true; }
        return r.status === 401 ? W.wrong : r;
      });
    },
    code: function (form) {
      return post("/api/auth/login/code", { challenge: challenge, code: value(form, "code") }).then(function (r) {
        if (r.status === 200) { enter(); return true; }
        if (r.status === 410) { show("signin"); return W.expired; }
        return r.status === 401 ? W.wrongCode : r;
      });
    },
    signup: function (form) {
      return post("/api/auth/register", { email: value(form, "email"), password: form.elements.password.value }).then(function (r) {
        if (r.status === 201) { enter(); return true; }
        if (r.status === 403) return W.notInvited;
        return r.status === 409 ? W.already : r;
      });
    },
    forgot: function (form) {
      return post("/api/auth/forgot", { email: value(form, "email") }).then(function (r) {
        if (r.status !== 200) return r;
        say(r.data.emailDelivery === "email" ? W.resetSent : W.resetNoMail, r.data.emailDelivery !== "email");
        return true;
      });
    }
  };
  function trouble(out) {
    if (typeof out === "string") return out;
    if (out.status === 0) return W.offline;
    return out.data.error || W.failed;
  }
  views.forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var button = form.querySelector('[type="submit"]');
      button.disabled = true;
      say(W.busy);
      send[form.getAttribute("data-view")](form).then(function (out) {
        button.disabled = false;
        if (out !== true) say(trouble(out), true);
        else if (msg.textContent === W.busy) say("");
      });
    });
  });
  card.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-show")) show(b.getAttribute("data-show"));
    else if (b.hasAttribute("data-go")) enter();
    else if (b.hasAttribute("data-sign-out")) post("/api/auth/logout").then(function (r) { if (r.status === 0) say(W.offline, true); else location.reload(); });
    else if (b.hasAttribute("data-resend")) {
      b.disabled = true;
      say(W.busy);
      post("/api/account/confirm/resend").then(function (r) {
        b.disabled = false;
        if (r.status === 200 && r.data.alreadyConfirmed) enter();
        else if (r.status === 200 && r.data.sent) say(W.linkSent);
        else say(r.status === 200 ? W.linkNotSent : trouble(r), true);
      });
    }
  });
  if (views.length && /[?&]signup\b/.test(location.search) && card.querySelector('[data-view="signup"]')) show("signup");
})();
