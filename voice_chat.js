"use strict";
/* ===========================================================================
   voice_chat.js — proximity voice chat (WebRTC mesh, signalling over the game WebSocket)
   ---------------------------------------------------------------------------
   * You hear only players within ~38 m; the volume falls off linearly with distance
     (full volume inside 3 m) and is panned left/right by where they stand relative to
     the camera (Web Audio PannerNode, HRTF).
   * Listening needs no permission; the microphone is requested only when you switch it on
     (button or key T).  Each player pair connects only while they are within CONNECT_R metres
     (dropped beyond DROP_R), so the number of connections stays small; at most MAX_PEERS.
   * The server only relays small signalling messages {t:"rtc",to,d} between players of the
     same world who are near each other (see rtcRelay in server.mjs). Audio never touches it.
   * Per-player mute (tap a name in the list) and a speaker on/off switch, saved in localStorage.
   * Browsers allow the microphone only on HTTPS (or localhost).
   API: PG_Voice.start({send, selfId, ice, self(), peers()}), .onSignal(from,d), .setName(id,n),
        .drop(id), .stop()
   =========================================================================== */
(function () {
  const CONNECT_R = 45, DROP_R = 62, REF_D = 3, MAX_D = 38, MAX_PEERS = 8;
  const SPEAK_RMS = 0.018, TICK_MS = 400, SPATIAL_MS = 60, RETRY_MS = 6000;
  const T = {
    mic: "الميكروفون", micOn: "الميكروفون يعمل (T)", micOff: "تشغيل الميكروفون (T)",
    spk: "إيقاف/تشغيل صوت اللاعبين", denied: "تعذّر استخدام الميكروفون — اسمح به من إعدادات المتصفح",
    insecure: "الميكروفون يحتاج اتصالاً آمناً (HTTPS)", none: "لا يوجد ميكروفون في هذا الجهاز",
    muted: "مكتوم", you: "أنت", tapMute: "اضغط لكتم/إلغاء كتم",
  };

  let S = null;                     // session state, null when not started
  const names = new Map();
  let muted = new Set();
  let volume = 1;
  try { const x = parseFloat(localStorage.getItem("pg_voice_vol")); if (x >= 0 && x <= 1) volume = x; } catch (e) { /* ignore */ }
  try { muted = new Set(JSON.parse(localStorage.getItem("pg_voice_muted") || "[]")); } catch (e) { /* ignore */ }
  let speakerOn = true;
  try { speakerOn = localStorage.getItem("pg_voice_spk") !== "0"; } catch (e) { /* ignore */ }

  /* ------------------------------------------------------------ UI */
  let ui = null;
  function buildUI() {
    if (ui) return ui;
    const css = document.createElement("style");
    css.textContent = `
#pgv{position:fixed;z-index:40;top:calc(52px + env(safe-area-inset-top,0px));right:max(10px,env(safe-area-inset-right,0px));display:flex;flex-direction:column;align-items:flex-end;gap:8px;pointer-events:none;direction:rtl;font-family:"Noto Sans Arabic","IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif}
#pgv .row{display:flex;gap:8px;pointer-events:auto}
#pgv button{width:46px;height:46px;border-radius:50%;border:1.5px solid rgba(255,255,255,.55);background:rgba(20,28,22,.72);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;backdrop-filter:blur(4px);padding:0;touch-action:manipulation}
#pgv button svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
#pgv button.on{background:rgba(46,160,72,.85);border-color:#9bffb0}
#pgv button.off svg .slash{display:block}#pgv button svg .slash{display:none}
#pgv button.talk{box-shadow:0 0 0 4px rgba(120,255,150,.55)}
#pgv .list{display:flex;flex-direction:column;gap:4px;align-items:flex-end;pointer-events:auto;max-width:60vw}
#pgv .list div{background:rgba(20,28,22,.72);border-radius:999px;padding:3px 11px;font-size:13px;color:#fff;border:1.5px solid transparent;cursor:pointer;backdrop-filter:blur(4px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
#pgv .list div.talk{border-color:#7dff9a;color:#caffd6}
#pgv .list div.mut{opacity:.6;text-decoration:line-through}
#pgv .msg{background:rgba(120,30,30,.85);color:#fff;border-radius:10px;padding:6px 10px;font-size:13px;max-width:70vw;pointer-events:none}
@media (max-width:640px){#pgv{top:calc(104px + env(safe-area-inset-top,0px))}}`;
    document.head.appendChild(css);
    const root = document.createElement("div"); root.id = "pgv"; root.hidden = true;
    const svgMic = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/><path class="slash" d="M4 4l16 16"/></svg>';
    const svgSpk = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="slash" d="M4 4l16 16"/></svg>';
    root.innerHTML = '<div class="row"><button id="pgv-spk" type="button"></button><button id="pgv-mic" type="button"></button></div><div class="list" id="pgv-list"></div><div class="msg" id="pgv-msg" hidden></div>';
    document.body.appendChild(root);
    const vol = document.createElement("input");
    vol.type = "range"; vol.min = "0"; vol.max = "1"; vol.step = "0.05"; vol.value = String(volume);
    vol.title = "مستوى صوت الآخرين"; vol.setAttribute("aria-label", vol.title);
    vol.style.cssText = "width:100px;pointer-events:auto;direction:ltr";
    vol.addEventListener("input", () => { volume = +vol.value; try { localStorage.setItem("pg_voice_vol", vol.value); } catch (e) { /* ignore */ } applyGains(); });
    root.appendChild(vol);
    const mic = root.querySelector("#pgv-mic"), spk = root.querySelector("#pgv-spk");
    mic.innerHTML = svgMic; spk.innerHTML = svgSpk; mic.title = T.micOff; mic.setAttribute("aria-label", T.mic); spk.title = T.spk; spk.setAttribute("aria-label", T.spk);
    ui = { root, mic, spk, list: root.querySelector("#pgv-list"), msg: root.querySelector("#pgv-msg"), msgT: 0 };
    mic.addEventListener("click", () => toggleMic());
    spk.addEventListener("click", () => setSpeaker(!speakerOn));
    ui.list.addEventListener("click", (e) => {
      const el = e.target.closest("[data-id]"); if (!el) return;
      toggleMute(el.dataset.id);
    });
    return ui;
  }
  function flash(text) {
    if (!ui) return;
    ui.msg.textContent = text; ui.msg.hidden = false;
    clearTimeout(ui.msgT); ui.msgT = setTimeout(() => { ui.msg.hidden = true; }, 5000);
  }
  function paintButtons() {
    if (!ui || !S) return;
    ui.mic.classList.toggle("on", S.micOn); ui.mic.classList.toggle("off", !S.micOn);
    ui.mic.title = S.micOn ? T.micOn : T.micOff;
    ui.spk.classList.toggle("off", !speakerOn); ui.spk.classList.toggle("on", speakerOn);
  }
  function paintList() {
    if (!ui || !S) return;
    const rows = [];
    if (S.micOn && S.selfSpeaking) rows.push(`<div class="talk">${T.you} 🎙</div>`);
    for (const [id, p] of S.peers) {
      if (!p.connected) continue;
      const m = muted.has(id), sp = p.speaking && !m && speakerOn;
      if (!sp && !m) continue;                      // list = who is talking (+ muted ones nearby)
      rows.push(`<div data-id="${esc(id)}" class="${sp ? "talk" : ""}${m ? " mut" : ""}" title="${T.tapMute}">${esc(names.get(id) || "؟")}${m ? " · " + T.muted : ""}</div>`);
    }
    const html = rows.join("");
    if (html !== S.listHtml) { ui.list.innerHTML = html; S.listHtml = html; }
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  /* ------------------------------------------------------------ settings */
  function saveMuted() { try { localStorage.setItem("pg_voice_muted", JSON.stringify([...muted])); } catch (e) { /* ignore */ } }
  function toggleMute(id) {
    if (muted.has(id)) muted.delete(id); else muted.add(id);
    saveMuted(); applyGains(); paintList();
  }
  function setSpeaker(on) {
    speakerOn = on;
    try { localStorage.setItem("pg_voice_spk", on ? "1" : "0"); } catch (e) { /* ignore */ }
    applyGains(); paintButtons();
  }
  function applyGains() {
    if (!S) return;
    for (const [id, p] of S.peers) if (p.gain) p.gain.gain.value = speakerOn && !muted.has(id) ? volume : 0;
  }

  /* ------------------------------------------------------------ microphone */
  async function toggleMic() {
    if (!S) return;
    resumeAudio();
    if (S.micOn) return setMic(false);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return flash(window.isSecureContext ? T.none : T.insecure);
    try {
      if (!S.micStream) {
        S.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        const src = S.ac.createMediaStreamSource(S.micStream);
        S.micAnalyser = S.ac.createAnalyser(); S.micAnalyser.fftSize = 512; src.connect(S.micAnalyser);   // not connected to the speakers
      }
      setMic(true);
    } catch (e) {
      flash(e && e.name === "NotFoundError" ? T.none : T.denied);
    }
  }
  function setMic(on) {
    S.micOn = on;
    const track = S.micStream ? S.micStream.getAudioTracks()[0] : null;
    if (track) track.enabled = on;
    for (const p of S.peers.values()) attachMic(p);
    paintButtons();
  }
  function attachMic(p) {
    const track = S.micStream ? S.micStream.getAudioTracks()[0] : null;
    if (p.sender && track && p.sender.track !== track) p.sender.replaceTrack(track).catch(() => { });
  }

  /* ------------------------------------------------------------ audio context */
  function resumeAudio() { if (S && S.ac && S.ac.state === "suspended") S.ac.resume().catch(() => { }); }

  /* ------------------------------------------------------------ peers */
  function sendSig(to, d) { try { S.send({ t: "rtc", to, d }); } catch (e) { /* ignore */ } }

  function makePeer(id) {
    const pc = new RTCPeerConnection({ iceServers: S.ice });
    const p = { id, pc, sender: null, pendingIce: [], remoteSet: false, connected: false, speaking: false, lastTry: performance.now(), panner: null, gain: null, analyser: null, el: null, buf: null };
    const tr = pc.addTransceiver("audio", { direction: "sendrecv" });
    p.sender = tr.sender;
    attachMic(p);
    pc.onicecandidate = (e) => { if (e.candidate) sendSig(id, { k: "ice", c: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e) => hookAudio(p, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") { p.connected = true; paintList(); }
      else if (pc.connectionState === "failed" || pc.connectionState === "closed") closePeer(id, false);   // "disconnected" may recover by itself
    };
    S.peers.set(id, p);
    return p;
  }

  function hookAudio(p, stream) {
    // Chrome only delivers remote WebRTC audio to Web Audio if the stream is also attached to a media element.
    p.el = new Audio(); p.el.srcObject = stream; p.el.muted = true; p.el.play().catch(() => { });
    const src = S.ac.createMediaStreamSource(stream);
    p.analyser = S.ac.createAnalyser(); p.analyser.fftSize = 512; p.buf = new Float32Array(p.analyser.fftSize);
    src.connect(p.analyser);
    p.panner = S.ac.createPanner();
    p.panner.panningModel = "HRTF"; p.panner.distanceModel = "linear";
    p.panner.refDistance = REF_D; p.panner.maxDistance = MAX_D; p.panner.rolloffFactor = 1;
    p.gain = S.ac.createGain(); p.gain.gain.value = speakerOn && !muted.has(p.id) ? volume : 0;
    src.connect(p.panner); p.panner.connect(p.gain); p.gain.connect(S.ac.destination);
    p.src = src;
  }

  function closePeer(id, notify) {
    const p = S && S.peers.get(id); if (!p) return;
    S.peers.delete(id);
    S.backoff.set(id, performance.now());
    try { if (notify) sendSig(id, { k: "bye" }); } catch (e) { /* ignore */ }
    try { p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null; p.pc.close(); } catch (e) { /* ignore */ }
    try { if (p.src) p.src.disconnect(); if (p.panner) p.panner.disconnect(); if (p.gain) p.gain.disconnect(); } catch (e) { /* ignore */ }
    if (p.el) { p.el.srcObject = null; p.el = null; }
    paintList();
  }

  async function makeOffer(p) {
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    sendSig(p.id, { k: "offer", sdp: p.pc.localDescription.sdp });
  }

  async function flushIce(p) {
    p.remoteSet = true;
    for (const c of p.pendingIce.splice(0)) { try { await p.pc.addIceCandidate(c); } catch (e) { /* ignore */ } }
  }

  async function onSignal(from, d) {
    if (!S || typeof from !== "string" || !d || typeof d !== "object") return;
    if (d.k === "bye") return closePeer(from, false);
    let p = S.peers.get(from);
    try {
      if (d.k === "offer" && typeof d.sdp === "string") {
        if (!p) {
          if (S.peers.size >= MAX_PEERS) return;
          p = makePeer(from);
        } else if (p.pc.signalingState !== "stable") {          // glare: the lower id wins, the other side rolls back
          if (S.selfId < from) return;
          await p.pc.setLocalDescription({ type: "rollback" }).catch(() => { });
        }
        await p.pc.setRemoteDescription({ type: "offer", sdp: d.sdp });
        await flushIce(p);
        const ans = await p.pc.createAnswer();
        await p.pc.setLocalDescription(ans);
        sendSig(from, { k: "answer", sdp: p.pc.localDescription.sdp });
      } else if (d.k === "answer" && p && typeof d.sdp === "string") {
        if (p.pc.signalingState === "have-local-offer") { await p.pc.setRemoteDescription({ type: "answer", sdp: d.sdp }); await flushIce(p); }
      } else if (d.k === "ice" && p && d.c) {
        if (p.remoteSet) await p.pc.addIceCandidate(d.c).catch(() => { }); else p.pendingIce.push(d.c);
      }
    } catch (e) { closePeer(from, false); }
  }

  /* ------------------------------------------------------------ periodic work */
  function tick() {
    if (!S) return;
    const me = S.self(), others = S.peers_();
    const near = [];
    for (const [id, o] of others) {
      if (id === S.selfId) continue;
      const d = Math.hypot(o.x - me.x, o.z - me.z);
      near.push([id, d]);
    }
    near.sort((a, b) => a[1] - b[1]);
    const want = new Set();
    for (const [id, d] of near) {
      if (d <= CONNECT_R && want.size < MAX_PEERS) want.add(id);
      else if (d <= DROP_R && S.peers.has(id) && want.size < MAX_PEERS) want.add(id);       // hysteresis
    }
    for (const id of [...S.peers.keys()]) if (!want.has(id)) closePeer(id, true);
    const now = performance.now();
    for (const id of want) {
      if (S.peers.has(id)) continue;
      if (now - (S.backoff.get(id) || -1e9) < RETRY_MS) continue;
      // the player with the smaller id makes the offer; the other one just waits for it
      if (S.selfId < id) {
        const p = makePeer(id);
        makeOffer(p).catch(() => closePeer(id, false));
      }
    }
  }

  function rms(an, buf) {
    an.getFloatTimeDomainData(buf);
    let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }

  function spatial() {
    if (!S) return;
    const me = S.self(), others = S.peers_(), ac = S.ac, L = ac.listener;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), y = me.y + 1.6;
    if (L.positionX) {
      const t = ac.currentTime;
      L.positionX.setValueAtTime(me.x, t); L.positionY.setValueAtTime(y, t); L.positionZ.setValueAtTime(me.z, t);
      L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(0, t); L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else if (L.setPosition) { L.setPosition(me.x, y, me.z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
    let changed = false;
    for (const [id, p] of S.peers) {
      const o = others.get(id);
      if (p.panner && o) {
        const pn = p.panner, t = ac.currentTime;
        if (pn.positionX) { pn.positionX.setValueAtTime(o.x, t); pn.positionY.setValueAtTime(o.y + 1.6, t); pn.positionZ.setValueAtTime(o.z, t); }
        else pn.setPosition(o.x, o.y + 1.6, o.z);
      }
      if (p.analyser) {
        const sp = rms(p.analyser, p.buf) > SPEAK_RMS;
        if (sp !== p.speaking) { p.speaking = sp; changed = true; }
      }
    }
    if (S.micAnalyser) {
      if (!S.micBuf) S.micBuf = new Float32Array(S.micAnalyser.fftSize);
      const sp = S.micOn && rms(S.micAnalyser, S.micBuf) > SPEAK_RMS;
      if (sp !== S.selfSpeaking) { S.selfSpeaking = sp; changed = true; }
      ui.mic.classList.toggle("talk", sp);
    }
    if (changed) paintList();
  }

  /* ------------------------------------------------------------ public API */
  function onKey(e) {
    if (e.code !== "KeyT" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    toggleMic();
  }
  const gestureResume = () => resumeAudio();

  const api = {
    supported: typeof RTCPeerConnection !== "undefined" && (window.AudioContext || window.webkitAudioContext) ? true : false,
    start(o) {
      if (!api.supported || S) return false;
      const AC = window.AudioContext || window.webkitAudioContext;
      S = { send: o.send, selfId: String(o.selfId), ice: Array.isArray(o.ice) && o.ice.length ? o.ice : [{ urls: "stun:stun.l.google.com:19302" }],
        self: o.self, peers_: () => { const m = new Map(); for (const [id, v] of o.peers()) m.set(id, v); return m; },
        ac: new AC(), peers: new Map(), backoff: new Map(), micOn: false, micStream: null, micAnalyser: null, micBuf: null, selfSpeaking: false, listHtml: "" };
      buildUI(); ui.root.hidden = false; paintButtons(); applyGains();
      S.t1 = setInterval(tick, TICK_MS); S.t2 = setInterval(spatial, SPATIAL_MS);
      window.addEventListener("keydown", onKey);
      window.addEventListener("pointerdown", gestureResume); window.addEventListener("keydown", gestureResume);
      resumeAudio();
      return true;
    },
    stop() {
      if (!S) return;
      clearInterval(S.t1); clearInterval(S.t2);
      window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", gestureResume); window.removeEventListener("keydown", gestureResume);
      for (const id of [...S.peers.keys()]) closePeer(id, false);
      if (S.micStream) S.micStream.getTracks().forEach((t) => t.stop());
      try { S.ac.close(); } catch (e) { /* ignore */ }
      if (ui) { ui.root.hidden = true; ui.list.innerHTML = ""; }
      S = null;
    },
    onSignal, setName(id, n) { names.set(String(id), String(n || "")); },
    drop(id) { names.delete(String(id)); if (S) closePeer(String(id), false); },
    // exposed for tests
    _state() { return S; }, _tick: tick,
  };
  window.PG_Voice = api;
})();
