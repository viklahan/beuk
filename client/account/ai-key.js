/* "Your AI key" on the account page: the one place a writer enters, tests,
   chooses and removes the key the studio's AI tools call with, and reads when it was used.
   Everything comes from /api/aris (src/aris/routes.ts), which never sends
   a key back: the last four characters are all this page can show. */
(function () {
  "use strict";
  var root = document.querySelector("[data-ai-key]");
  if (!root) return;
  var msg = document.querySelector("[data-ai-key-msg]");

  var PROVIDERS = [["openrouter", "OpenRouter"], ["anthropic", "Anthropic"], ["openai-compat", "OpenAI-compatible (Google Gemini and others)"]];
  var NAMES = { openrouter: "OpenRouter", anthropic: "Anthropic", "openai-compat": "OpenAI-compatible" };
  var JOBS = [["write", "Writing from the / menu"], ["rewrite", "Rewriting a selection"], ["summarize", "Summarizing a section"], ["editorial", "Editorial read"]];
  var ACTIONS = {
    beat: "Wrote a beat", "continue": "Continued the story", fill: "Bridged a gap", summarize: "Summarized a section",
    rewrite: "Rewrote a selection", expand: "Expanded a selection", condense: "Condensed a selection", editorial: "Editorial read, one section"
  };
  var OUTCOMES = { answered: "answered", refused: "did not answer", stopped: "stopped by you", started: "no answer recorded" };
  var UNREACHABLE = "The server is out of reach just now. Nothing has changed — try again in a moment.";

  /* The models each key's last test found, for this visit. */
  var found = {};

  function say(text, bad) {
    msg.textContent = text;
    msg.className = "portal-msg" + (bad ? " bad" : "");
    msg.hidden = !text;
  }

  function call(method, path, body) {
    var opts = { method: method, credentials: "same-origin", headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch("/api/aris" + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        return { status: res.status, data: data || {} };
      });
    }, function () {
      return { status: 0, data: {} };
    });
  }

  function fail(r) {
    say(r.status === 0 ? UNREACHABLE
      : r.status === 401 ? "You are signed out. Sign in again from the studio to use this page."
      : r.data.error || "That did not go through (" + r.status + ").", true);
  }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]);
    return parent;
  }
  function labelled(text, input) {
    return add(el("label", {}, text + " "), input);
  }
  function keyName(k) { return (NAMES[k.provider] || k.provider) + " key …" + k.last4; }

  function refresh() {
    return Promise.all([call("GET", "/status"), call("GET", "/uses")]).then(function (r) {
      if (r[0].status !== 200) return fail(r[0]);
      render(r[0].data, r[1].status === 200 ? r[1].data : null);
    });
  }

  function test(k) {
    say("Testing your " + keyName(k) + "…");
    return call("POST", "/key/" + encodeURIComponent(k.provider) + "/test").then(function (r) {
      if (r.status !== 200) return fail(r);
      if (!r.data.ok) {
        return say("Your " + keyName(k) + " did not pass. " + (NAMES[k.provider] || k.provider) + " said: " + r.data.detail, true);
      }
      var models = r.data.models || [];
      found[k.provider] = models;
      return refresh().then(function () {
        say((r.data.keyChecked
          ? "Your " + keyName(k) + " works."
          : "The address answered, but this service does not say whether the key itself is good. The first call will tell.") +
          (models.length ? " It offers " + models.length + (models.length === 1 ? " model" : " models") + ", listed under Models." : ""));
      });
    });
  }

  function modelsForm(k, status) {
    var box = el("details", { "class": "portal-more" });
    var fallback = (status.defaultModels || {})[k.provider];
    var hold = fallback ? "Default: " + fallback : "Needed for this provider";
    var listId = "ai-models-" + k.provider;
    var form = el("form", { "class": "portal-form", autocomplete: "off" });
    var list = el("datalist", { id: listId });
    (found[k.provider] || []).forEach(function (m) { list.appendChild(el("option", { value: m.id, label: m.name || m.id })); });
    function input(name, value, placeholder) {
      var i = el("input", { type: "text", name: name, list: listId, maxlength: "200", spellcheck: "false", autocomplete: "off", placeholder: placeholder });
      i.value = value || "";
      return i;
    }
    var main = input("model", k.model, hold);
    add(form, list, labelled("Model for everything", main));
    var per = {};
    var more = el("details", { "class": "portal-more" });
    add(more, el("summary", {}, "A different model for one kind of work"));
    JOBS.forEach(function (j) {
      per[j[0]] = input(j[0], (k.models || {})[j[0]], "Same as above");
      add(more, labelled(j[1], per[j[0]]));
    });
    if (k.models) more.open = true;
    var save = el("button", { type: "submit" }, "Save models");
    add(form, more, save, el("p", { "class": "muted small" }, found[k.provider]
      ? "Click a field to pick from the models your key offers, or type a name."
      : "Test the key to pick from the models it offers, or type a name as your provider writes it."));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var models = {};
      Object.keys(per).forEach(function (j) { if (per[j].value.trim()) models[j] = per[j].value.trim(); });
      save.disabled = true;
      call("PUT", "/key/" + encodeURIComponent(k.provider) + "/models", { model: main.value, models: models }).then(function (r) {
        save.disabled = false;
        if (r.status !== 200) return fail(r);
        refresh().then(function () { say("Saved the models for your " + keyName(k) + "."); });
      });
    });
    if (found[k.provider]) box.open = true;
    return add(box, el("summary", {}, "Models"), form);
  }

  function button(text, act) {
    var b = el("button", { type: "button", "class": "linkish" }, text);
    b.addEventListener("click", function () {
      b.disabled = true;
      Promise.resolve(act()).then(function () { b.disabled = false; });
    });
    return b;
  }

  function keyRow(k, status) {
    var used = status.inUse && status.inUse.provider === k.provider;
    var li = el("li", { "data-key": k.provider });
    var words = el("div");
    var title = el("span", { "class": "item-title" }, keyName(k) + " ");
    if (used) title.appendChild(el("span", { "class": "this-device" }, "in use"));
    add(words, title);
    var model = used ? status.inUse.models.write : k.model || (status.defaultModels || {})[k.provider];
    add(words, el("span", { "class": "item-meta" }, (model ? "Writes with " + model : "No model chosen yet: this key cannot be used until you choose one") + (k.baseUrl ? " · " + k.baseUrl : "")));
    var acts = el("div", { "class": "ai-key-acts" });
    if (!used) {
      add(acts, button("Use this key", function () {
        return call("PUT", "/settings", { keyInUse: k.provider }).then(function (r) {
          if (r.status !== 200) return fail(r);
          return refresh().then(function () { say("Your " + keyName(k) + " is now the one in use."); });
        });
      }));
    }
    add(acts, button("Test", function () { return test(k); }));
    add(acts, button("Remove", function () {
      return call("DELETE", "/key/" + encodeURIComponent(k.provider)).then(function (r) {
        if (r.status !== 204) return fail(r);
        delete found[k.provider];
        return refresh().then(function () {
          say("Your " + keyName(k) + " is gone from Beuk. To stop it everywhere, revoke it at the provider too.");
        });
      });
    }));
    return add(li, words, acts, modelsForm(k, status));
  }

  function keyForm(has) {
    var box = el("details", { "class": "portal-more" });
    var form = el("form", { "class": "portal-form", autocomplete: "off" });
    var provider = el("select", { name: "provider" });
    PROVIDERS.forEach(function (p) { provider.appendChild(el("option", { value: p[0] }, p[1])); });
    var secret = el("input", { type: "password", name: "apiKey", autocomplete: "off", spellcheck: "false", required: "" });
    var base = el("input", { type: "url", name: "baseUrl", placeholder: "https://generativelanguage.googleapis.com/v1beta/openai" });
    var model = el("input", { type: "text", name: "model", maxlength: "200", spellcheck: "false", autocomplete: "off" });
    var compat = el("div", { "class": "ai-key-compat" });
    add(compat, labelled("Base URL", base), labelled("Model", model),
      el("p", { "class": "muted small" }, "For Google Gemini, the base URL is the one shown in the field, and the model is a current Gemini model’s name."));
    compat.hidden = true;
    provider.addEventListener("change", function () { compat.hidden = provider.value !== "openai-compat"; });
    var save = el("button", { type: "submit" }, "Save and test");
    add(form, labelled("Provider", provider), labelled("API key", secret), compat, save,
      el("p", { "class": "muted small" }, "Beuk encrypts the key and never shows it again beyond its last four characters. The test asks the provider about the key and its models; it writes nothing. A key you save for a provider you already have replaces the old one."));
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var body = { provider: provider.value, apiKey: secret.value };
      if (provider.value === "openai-compat") {
        if (base.value.trim()) body.baseUrl = base.value.trim();
        if (model.value.trim()) body.model = model.value.trim();
      }
      save.disabled = true;
      call("PUT", "/key", body).then(function (r) {
        save.disabled = false;
        if (r.status !== 200) return fail(r);
        secret.value = "";
        delete found[r.data.provider];
        refresh().then(function () { return test(r.data); });
      });
    });
    box.open = !has;
    return add(box, el("summary", {}, has ? "Add or replace a key" : "Add your key"), form);
  }

  function usesList(uses) {
    var box = el("div", { "class": "portal-sub", "data-ai-uses": "" });
    add(box, el("h3", {}, "When your key was used"));
    if (!uses) return add(box, el("p", { "class": "muted" }, "The record could not be read just now. Reload the page to try again."));
    if (!uses.recent.length) return add(box, el("p", { "class": "muted" }, "Never yet. Every call made with your key will be listed here."));
    add(box, el("p", {}, uses.last30Days + (uses.last30Days === 1 ? " call" : " calls") + " in the last 30 days. Your provider’s own page shows what they cost."));
    var ul = el("ul", { "class": "portal-list" });
    uses.recent.forEach(function (u) {
      var words = el("div");
      add(words, el("span", { "class": "item-title" }, (ACTIONS[u.action] || u.action) + (u.book ? " · " + u.book : "")),
        el("span", { "class": "item-meta" }, new Date(u.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" }) + " · " + (NAMES[u.provider] || u.provider) + " · " + u.model + " · " + (OUTCOMES[u.outcome] || u.outcome)));
      add(ul, add(el("li"), words));
    });
    return add(box, ul);
  }

  function render(status, uses) {
    root.textContent = "";
    var p = el("p", { "class": status.optedIn ? "ok-line" : "muted" }, status.optedIn
      ? "BYOK is on in your studio. "
      : "BYOK is off, so your key is not used for writing. ");
    add(p, el("a", { href: "/byok#turn-on" }, status.optedIn ? "Turn it off, or see what it uses your key for" : "See what it does and turn it on"));
    root.appendChild(p);
    if (status.keys.length) {
      var ul = el("ul", { "class": "portal-list ai-keys" });
      status.keys.forEach(function (k) { ul.appendChild(keyRow(k, status)); });
      root.appendChild(ul);
    }
    add(root, keyForm(status.keys.length > 0), usesList(uses));
  }

  refresh();
})();
