/* The /byok page's switch. The page is server-rendered and readable without
   this script: signed out, the sign-in line stays; signed in, the switch
   appears with the key in use. The key is entered on /account#ai-key only. */
(function () {
  "use strict";
  var root = document.querySelector("[data-byok-controls]");
  if (!root) return;
  var quiet = root.querySelector("[data-byok-signed-out]");
  var panel = root.querySelector("[data-byok-signed-in]");
  var msg = root.querySelector("[data-byok-msg]");
  var NAMES = { openrouter: "OpenRouter", anthropic: "Anthropic", "openai-compat": "OpenAI-compatible" };

  function say(text, bad) {
    msg.textContent = text;
    msg.className = "byok-msg" + (bad ? " bad" : "");
    msg.hidden = !text;
  }

  function call(method, path, body) {
    var opts = { method: method, credentials: "same-origin", headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { status: res.status, data: data || {} };
      });
    }, function () {
      return { status: 0, data: {} };
    });
  }

  function fail(r) {
    if (r.status === 404) { // switched off on this server since the tab loaded
      panel.hidden = true;
      quiet.hidden = false;
    }
    say(r.status === 0 ? "The server is out of reach just now. Nothing has changed — try again in a moment."
      : r.status === 404 ? "BYOK is not available here just now. Nothing has changed."
      : r.status === 401 ? "You are signed out. Sign in again from the studio to use this page."
      : r.data.error || "That did not go through (" + r.status + ").", true);
  }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function render(status) {
    panel.textContent = "";
    var row = el("div", { "class": "byok-row" });
    var cb = el("input", { type: "checkbox", id: "byok-on" });
    cb.checked = !!status.optedIn;
    row.appendChild(cb);
    row.appendChild(el("label", { "for": "byok-on" }, "Use my AI key in the studio"));
    panel.appendChild(row);
    cb.addEventListener("change", function () {
      cb.disabled = true;
      call("PUT", "/api/aris/settings", { optedIn: cb.checked }).then(function (r) {
        if (r.status === 200) { render(r.data); say(r.data.optedIn ? "BYOK is on in your studio." : "BYOK is off. No call will be made."); }
        else { cb.checked = !cb.checked; cb.disabled = false; fail(r); }
      });
    });
    var k = status.inUse;
    var p = el("p", {}, k
      ? "Your " + (NAMES[k.provider] || k.provider) + " key …" + k.last4 + " is in use" + (k.models.write ? ", writing with " + k.models.write + ". " : ". It has no model yet. ")
      : "You have no key saved yet. ");
    p.appendChild(el("a", { href: "/account#ai-key" }, k ? "Test it, change it, or see when it was used" : "Add your key on your account page"));
    panel.appendChild(p);
  }

  call("GET", "/api/aris/status").then(function (r) {
    if (r.status !== 200) return; /* 401 (signed out) and anything else: the sign-in line stays. */
    quiet.hidden = true;
    panel.hidden = false;
    render(r.data);
  });
})();
