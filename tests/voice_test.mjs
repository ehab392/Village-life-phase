// Proximity voice: signalling choreography with fake WebRTC/WebAudio + the real server relay function.
import fs from "node:fs"; import vm from "node:vm";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const srvSrc = fs.readFileSync("server.mjs", "utf8");
const relaySrc = srvSrc.slice(srvSrc.indexOf("var VOICE_SIGNAL_RANGE"), srvSrc.indexOf("// server/src/game/gameServer.ts"));
const { rtcRelay } = vm.runInNewContext(relaySrc.replace(/process\.env\.ICE_SERVERS/, "undefined") + "; ({rtcRelay})");
// ---- fakes
const el = () => new Proxy(function () { }, { get: (t, k) => k === "classList" ? { toggle() { } } : k === "style" ? {} : k === "dataset" ? {} : k === "querySelector" ? () => el() : (k === "addEventListener" || k === "appendChild") ? () => { } : k === "closest" ? () => null : k === "setAttribute" ? () => { } : t[k], set: (t, k, v) => { t[k] = v; return true } });
globalThis.document = { createElement: () => el(), head: el(), body: el() };
globalThis.localStorage = { getItem: () => null, setItem() { } };
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
globalThis.Audio = class { play() { return Promise.resolve() } };
globalThis.MediaStream = class { constructor(t) { this.t = t } };
const pcs = [];
class PC {
  constructor() { this.signalingState = "stable"; this.connectionState = "new"; pcs.push(this); this.sender = { track: null, replaceTrack: async (t) => { this.sender.track = t; } }; }
  addTransceiver() { return { sender: this.sender } }
  async createOffer() { return { type: "offer", sdp: "o" } } async createAnswer() { return { type: "answer", sdp: "a" } }
  async setLocalDescription(d) { this.localDescription = d; this.signalingState = d.type === "offer" ? "have-local-offer" : d.type === "rollback" ? "stable" : "stable" }
  async setRemoteDescription(d) { this.remote = d; if (d.type === "answer") { this.signalingState = "stable"; this.connectionState = "connected"; this.onconnectionstatechange && this.onconnectionstatechange() } else { this.signalingState = "have-remote-offer" } }
  async addIceCandidate() { } close() { this.closed = true }
}
globalThis.RTCPeerConnection = PC;
const mkParam = () => ({ value: 0, setValueAtTime() { } });
globalThis.AudioContext = class { constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; this.listener = { positionX: mkParam(), positionY: mkParam(), positionZ: mkParam(), forwardX: mkParam(), forwardY: mkParam(), forwardZ: mkParam(), upX: mkParam(), upY: mkParam(), upZ: mkParam() } }
  createMediaStreamSource() { return { connect() { }, disconnect() { } } } createAnalyser() { return { fftSize: 512, getFloatTimeDomainData() { } } }
  createPanner() { return { connect() { }, disconnect() { }, positionX: mkParam(), positionY: mkParam(), positionZ: mkParam() } } createGain() { return { gain: { value: 1 }, connect() { }, disconnect() { } } } close() { } resume() { return Promise.resolve() } };
globalThis.window = globalThis; globalThis.isSecureContext = true;
// ---- load two independent copies of the module (one per simulated browser)
const src = fs.readFileSync("voice_chat.js", "utf8");
function client(id) { const ctxWin = Object.create(globalThis); ctxWin.window = ctxWin; vm.runInNewContext(src, Object.assign(ctxWin, { addEventListener() { }, removeEventListener() { }, setInterval: () => 0, clearInterval() { } })); return ctxWin.PG_Voice }
const world = { A: { x: 0, y: 0, z: 0, yaw: 0 }, B: { x: 10, y: 0, z: 0, yaw: 0 }, C: { x: 500, y: 0, z: 0, yaw: 0 } };
const room = { world: { settings: {} }, players: new Map() };
const V = {}; const inbox = [];
for (const id of ["A", "B", "C"]) {
  const p = { userId: id, get x() { return world[id].x }, get z() { return world[id].z }, conn: { closed: false, send: (m) => inbox.push([id, JSON.parse(m)]) } };
  room.players.set(id, p); V[id] = client(id);
}
const pump = async () => { for (let i = 0; i < 20; i++) { while (inbox.length) { const [to, m] = inbox.shift(); if (m.t === "rtc") await V[to].onSignal(m.from, m.d); } await new Promise((r) => setImmediate(r)); } };
for (const id of ["A", "B", "C"]) {
  V[id].start({ send: (m) => rtcRelay(room, room.players.get(id), m), selfId: id, ice: null,
    self: () => world[id], peers: () => Object.entries(world).filter(([k]) => k !== id).map(([k, v]) => [k, v]) });
  V[id].setName("A", "Ali"); V[id].setName("B", "Bassam"); V[id].setName("C", "Carl");
}
const st = (id) => V[id]._state();
V.A._tick(); V.B._tick(); V.C._tick(); await pump();
ok(st("A").peers.has("B") && st("B").peers.has("A"), "A and B (10 m apart) connected");
ok(st("A").peers.get("B").connected, "A<->B reached the connected state");
ok(!st("A").peers.has("C") && !st("C").peers.has("A") && st("B").peers.size === 1, "C (500 m away) gets no connection");
// the smaller id initiates exactly once
ok(pcs.length === 2, "exactly two RTCPeerConnections created (one per side), got " + pcs.length);
// server relay refuses far-away signalling and bad payloads
ok(rtcRelay(room, room.players.get("A"), { to: "C", d: { k: "offer", sdp: "x" } }) === false, "relay: offer to a far player refused");
ok(rtcRelay(room, room.players.get("A"), { to: "B", d: { k: "evil" } }) === false, "relay: unknown kind refused");
ok(rtcRelay(room, room.players.get("A"), { to: "B", d: { k: "offer", sdp: "x".repeat(9000) } }) === false, "relay: oversized payload refused");
ok(rtcRelay(room, room.players.get("A"), { to: "A", d: { k: "offer", sdp: "x" } }) === false, "relay: cannot signal yourself");
ok(rtcRelay(room, room.players.get("A"), { to: "nobody", d: { k: "offer", sdp: "x" } }) === false, "relay: unknown target refused");
ok(rtcRelay(room, room.players.get("A"), { to: "B", d: { k: "ice", c: {} } }) === true, "relay: valid ICE message delivered");
inbox.length = 0;
// moving apart: hysteresis then drop
world.B.x = 55; V.A._tick(); V.B._tick(); await pump();
ok(st("A").peers.has("B"), "at 55 m the link is kept (hysteresis)");
world.B.x = 80; V.A._tick(); V.B._tick(); await pump();
ok(!st("A").peers.has("B") && !st("B").peers.has("A"), "at 80 m both sides hang up");
// coming back after the retry back-off
world.B.x = 12; V.A._tick(); await pump(); ok(!st("A").peers.has("B"), "no instant reconnect (back-off)");
st("A").backoff.clear(); st("B").backoff.clear(); V.A._tick(); V.B._tick(); await pump();
ok(st("A").peers.has("B") && st("A").peers.get("B").connected, "reconnects after the back-off");
// mute persists in the gain value
V.A.drop("B"); ok(!st("A").peers.has("B"), "drop() closes the peer");
// max peers
for (let i = 0; i < 12; i++) { world["P" + i] = { x: 5 + i, y: 0, z: 1, yaw: 0 }; room.players.set("P" + i, { userId: "P" + i, get x() { return world["P" + i].x }, get z() { return world["P" + i].z }, conn: { closed: false, send() { } } }); }
V.A.start; st("A").peers.clear?.call(st("A").peers); // fresh
const before = pcs.length; st("A").backoff.clear(); V.A._tick();
ok(st("A").peers.size <= 8, "never more than 8 simultaneous peers (" + st("A").peers.size + ")");
V.A.stop(); ok(V.A._state() === null, "stop() releases the session");
console.log(fails ? "FAILED " + fails : "ALL OK"); process.exit(fails ? 1 : 0);
