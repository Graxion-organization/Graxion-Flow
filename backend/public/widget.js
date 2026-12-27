(function () {
  'use strict';

  var currentScript = document.currentScript;
  if (!currentScript) return;

  var publicKey = (currentScript.getAttribute('data-key') || '').trim();
  if (!/^gw_[a-f0-9]{32}$/.test(publicKey)) {
    return;
  }

  // Prevent duplicate widget initialization if embedded twice
  var hostId = 'graxion-web-widget-' + publicKey.slice(3, 11);
  if (document.getElementById(hostId)) return;

  function resolveBaseUrl() {
    var override = currentScript.getAttribute('data-api');
    if (override) {
      try {
        var parsedOverride = new URL(override);
        if (parsedOverride.protocol === 'https:' || parsedOverride.protocol === 'http:') {
          return parsedOverride.origin;
        }
      } catch (e) {}
    }
    try {
      return new URL(currentScript.src).origin;
    } catch (e) {
      return '';
    }
  }

  var apiBase = resolveBaseUrl();
  if (!apiBase) return;

  function safeHttpUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
      var u = new URL(raw);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
    } catch (e) {
      return '';
    }
  }

  function safeHex(raw) {
    return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#FF6A00';
  }

  function getVisitorId() {
    var storageKey = 'gx_widget_vid_' + publicKey;
    try {
      var existing = localStorage.getItem(storageKey);
      if (existing && /^wv_[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
        return existing;
      }
    } catch (e) {}

    var randBytes = new Uint8Array(12);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(randBytes);
    } else {
      for (var i = 0; i < randBytes.length; i += 1) {
        randBytes[i] = Math.floor(Math.random() * 256);
      }
    }
    var hex = '';
    for (var j = 0; j < randBytes.length; j += 1) {
      hex += ('0' + randBytes[j].toString(16)).slice(-2);
    }
    var id = 'wv_' + hex;
    try {
      localStorage.setItem(storageKey, id);
    } catch (e) {}
    return id;
  }

  function createChatSvg(size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z');
    svg.appendChild(path);
    return svg;
  }

  function createCloseSvg(size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    var l1 = document.createElementNS(ns, 'line');
    l1.setAttribute('x1', '18'); l1.setAttribute('y1', '6');
    l1.setAttribute('x2', '6'); l1.setAttribute('y2', '18');
    var l2 = document.createElementNS(ns, 'line');
    l2.setAttribute('x1', '6'); l2.setAttribute('y1', '6');
    l2.setAttribute('x2', '18'); l2.setAttribute('y2', '18');
    svg.appendChild(l1);
    svg.appendChild(l2);
    return svg;
  }

  function createSendSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '22'); line.setAttribute('y1', '2');
    line.setAttribute('x2', '11'); line.setAttribute('y2', '13');
    var poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', '22 2 15 22 11 13 2 9 22 2');
    svg.appendChild(line);
    svg.appendChild(poly);
    return svg;
  }

  function mountWidget(config) {
    var visitorId = getVisitorId();
    var color = safeHex(config.brandColor);
    var iconUrl = safeHttpUrl(config.iconUrl);
    var isLeft = config.position === 'bottom-left';
    var btnSizePx = config.buttonSize === 'lg' ? 64 : config.buttonSize === 'sm' ? 48 : 56;
    var isOpen = false;
    var historyLoaded = false;
    var isSending = false;

    var host = document.createElement('div');
    host.id = hostId;
    host.style.position = 'fixed';
    host.style.bottom = '20px';
    host.style[isLeft ? 'left' : 'right'] = '20px';
    host.style.zIndex = '2147483000';
    host.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    document.body.appendChild(host);

    var shadow = host.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent =
      '*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
      '.gx-wrap{position:relative;display:flex;flex-direction:column;align-items:' + (isLeft ? 'flex-start' : 'flex-end') + ';gap:12px}' +
      '.gx-btn{width:' + btnSizePx + 'px;height:' + btnSizePx + 'px;border-radius:9999px;border:none;background:' + color + ';color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 28px rgba(15,23,42,.24);overflow:hidden;transition:transform .16s ease,box-shadow .16s ease;padding:0}' +
      '.gx-btn:hover{transform:scale(1.06);box-shadow:0 14px 34px rgba(15,23,42,.3)}' +
      '.gx-btn:focus-visible{outline:3px solid #111827;outline-offset:2px}' +
      '.gx-btn img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.gx-panel{width:360px;max-width:calc(100vw - 32px);height:520px;max-height:calc(100vh - 110px);background:#fff;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 20px 50px rgba(15,23,42,.22);display:none;flex-direction:column;overflow:hidden}' +
      '.gx-panel.open{display:flex}' +
      '.gx-head{background:' + color + ';color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px}' +
      '.gx-head-info{display:flex;align-items:center;gap:10px;min-width:0}' +
      '.gx-avatar{width:34px;height:34px;border-radius:9999px;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0}' +
      '.gx-avatar img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.gx-title{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.gx-close{background:rgba(255,255,255,.18);border:none;color:#fff;width:30px;height:30px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}' +
      '.gx-close:hover{background:rgba(255,255,255,.3)}' +
      '.gx-msgs{flex:1;overflow-y:auto;padding:14px;background:#f9fafb;display:flex;flex-direction:column;gap:10px}' +
      '.gx-msg{max-width:82%;padding:9px 12px;border-radius:12px;font-size:13.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word}' +
      '.gx-msg.assistant{align-self:flex-start;background:#fff;color:#111827;border:1px solid #e5e7eb;border-bottom-left-radius:4px}' +
      '.gx-msg.user{align-self:flex-end;background:' + color + ';color:#fff;border-bottom-right-radius:4px}' +
      '.gx-msg.typing{color:#6b7280;font-style:italic}' +
      '.gx-prompts{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px 4px;background:#f9fafb;border-top:1px solid #f1f5f9}' +
      '.gx-prompt{background:#fff;border:1px solid #d1d5db;color:#1f2937;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;transition:border-color .15s ease,color .15s ease}' +
      '.gx-prompt:hover{border-color:' + color + ';color:' + color + '}' +
      '.gx-form{display:flex;gap:8px;padding:10px 12px;background:#fff;border-top:1px solid #e5e7eb;align-items:center}' +
      '.gx-input{flex:1;border:1px solid #d1d5db;border-radius:10px;padding:9px 12px;font-size:13.5px;color:#111827;outline:none}' +
      '.gx-input:focus{border-color:' + color + '}' +
      '.gx-send{width:38px;height:38px;border-radius:10px;border:none;background:' + color + ';color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}' +
      '.gx-send:disabled{opacity:.5;cursor:not-allowed}';
    shadow.appendChild(style);

    var wrap = document.createElement('div');
    wrap.className = 'gx-wrap';

    // Panel
    var panel = document.createElement('div');
    panel.className = 'gx-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', config.botName || 'Store Assistant');

    var head = document.createElement('div');
    head.className = 'gx-head';

    var headInfo = document.createElement('div');
    headInfo.className = 'gx-head-info';

    var avatar = document.createElement('div');
    avatar.className = 'gx-avatar';
    if (iconUrl) {
      var headImg = document.createElement('img');
      headImg.src = iconUrl;
      headImg.alt = config.botName || 'Bot';
      headImg.referrerPolicy = 'no-referrer';
      headImg.onerror = function () {
        avatar.textContent = '';
        avatar.appendChild(createChatSvg(18));
      };
      avatar.appendChild(headImg);
    } else {
      avatar.appendChild(createChatSvg(18));
    }

    var title = document.createElement('div');
    title.className = 'gx-title';
    title.textContent = config.botName || 'Store Assistant';

    headInfo.appendChild(avatar);
    headInfo.appendChild(title);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gx-close';
    closeBtn.setAttribute('aria-label', 'Close chat');
    closeBtn.appendChild(createCloseSvg(16));

    head.appendChild(headInfo);
    head.appendChild(closeBtn);

    var msgs = document.createElement('div');
    msgs.className = 'gx-msgs';

    var promptsBar = document.createElement('div');
    promptsBar.className = 'gx-prompts';

    var form = document.createElement('form');
    form.className = 'gx-form';

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'gx-input';
    input.maxLength = 1000;
    input.placeholder = config.placeholder || 'Type your message...';

    var sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'gx-send';
    sendBtn.setAttribute('aria-label', 'Send message');
    sendBtn.appendChild(createSendSvg());

    form.appendChild(input);
    form.appendChild(sendBtn);

    panel.appendChild(head);
    panel.appendChild(msgs);
    panel.appendChild(promptsBar);
    panel.appendChild(form);

    // Launcher button with custom icon
    var launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'gx-btn';
    launcher.setAttribute('aria-label', 'Open chat');

    function renderLauncherIcon() {
      launcher.textContent = '';
      if (isOpen) {
        launcher.appendChild(createCloseSvg(22));
        return;
      }
      if (iconUrl) {
        var img = document.createElement('img');
        img.src = iconUrl;
        img.alt = config.botName || 'Chat';
        img.referrerPolicy = 'no-referrer';
        img.onerror = function () {
          launcher.textContent = '';
          launcher.appendChild(createChatSvg(24));
        };
        launcher.appendChild(img);
      } else {
        launcher.appendChild(createChatSvg(24));
      }
    }
    renderLauncherIcon();

    function appendMessage(role, text, extraClass) {
      var bubble = document.createElement('div');
      bubble.className = 'gx-msg ' + (role === 'user' ? 'user' : 'assistant') + (extraClass ? ' ' + extraClass : '');
      bubble.textContent = String(text || '');
      msgs.appendChild(bubble);
      msgs.scrollTop = msgs.scrollHeight;
      return bubble;
    }

    function renderWelcomeAndPrompts() {
      if (msgs.children.length === 0 && config.welcomeMessage) {
        appendMessage('assistant', config.welcomeMessage);
      }
      promptsBar.textContent = '';
      var prompts = Array.isArray(config.quickPrompts) ? config.quickPrompts.slice(0, 5) : [];
      if (prompts.length === 0) {
        promptsBar.style.display = 'none';
        return;
      }
      promptsBar.style.display = 'flex';
      prompts.forEach(function (label) {
        var clean = String(label || '').trim();
        if (!clean) return;
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'gx-prompt';
        chip.textContent = clean;
        chip.addEventListener('click', function () {
          sendMessage(clean);
        });
        promptsBar.appendChild(chip);
      });
    }

    function loadHistory() {
      if (historyLoaded) return;
      historyLoaded = true;
      fetch(apiBase + '/api/widget/history/' + encodeURIComponent(publicKey) + '?visitorId=' + encodeURIComponent(visitorId), {
        method: 'GET',
        credentials: 'omit',
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (json) {
          var list = json && json.data && Array.isArray(json.data.messages) ? json.data.messages : [];
          if (list.length > 0) {
            msgs.textContent = '';
            list.forEach(function (m) {
              appendMessage(m.role, m.content);
            });
            promptsBar.style.display = 'none';
          } else {
            renderWelcomeAndPrompts();
          }
        })
        .catch(function () {
          renderWelcomeAndPrompts();
        });
    }

    function sendMessage(rawText) {
      var text = String(rawText || '').trim();
      if (!text || isSending) return;
      isSending = true;
      sendBtn.disabled = true;
      input.value = '';
      promptsBar.style.display = 'none';

      appendMessage('user', text);
      var typingEl = appendMessage('assistant', 'Typing...', 'typing');

      fetch(apiBase + '/api/widget/message/' + encodeURIComponent(publicKey), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: visitorId, message: text }),
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
        .then(function (res) {
          if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
          if (!res.ok) {
            appendMessage('assistant', (res.data && res.data.message) || 'Could not send message right now.');
            return;
          }
          if (res.data && res.data.data && res.data.data.reply) {
            appendMessage('assistant', res.data.data.reply);
          } else if (res.data && res.data.data && res.data.data.handoff) {
            appendMessage('assistant', 'Our team has received your message and will reply shortly.');
          }
        })
        .catch(function () {
          if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
          appendMessage('assistant', 'Connection issue. Please try again in a moment.');
        })
        .finally(function () {
          isSending = false;
          sendBtn.disabled = false;
          input.focus();
        });
    }

    function toggleOpen(nextState) {
      isOpen = typeof nextState === 'boolean' ? nextState : !isOpen;
      if (isOpen) {
        panel.classList.add('open');
        loadHistory();
        setTimeout(function () { input.focus(); }, 60);
      } else {
        panel.classList.remove('open');
      }
      renderLauncherIcon();
    }

    launcher.addEventListener('click', function () { toggleOpen(); });
    closeBtn.addEventListener('click', function () { toggleOpen(false); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      sendMessage(input.value);
    });
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') toggleOpen(false);
    });

    wrap.appendChild(panel);
    wrap.appendChild(launcher);
    shadow.appendChild(wrap);
  }

  fetch(apiBase + '/api/widget/config/' + encodeURIComponent(publicKey), {
    method: 'GET',
    credentials: 'omit',
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (json) {
      if (json && json.status === 'success' && json.data) {
        mountWidget(json.data);
      }
    })
    .catch(function () {});
})();
