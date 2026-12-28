/* ===========================================================================
   store_client.js — FARM & ANIMAL SUPPLY STORE (العميل)
   - يقرأ store_layout.js (مولَّد من store_layout.json المشترك مع الخادم)
   - يبني المبنى والساحة وSELL AREA والكشك والـNPC وحظيرة استلام الحيوانات
   - يعرض الحيوانات المشتراة غير المستلمة (مجسمات حقيقية بهيكل وحركات)
   - واجهة الجهاز اللوحي (شراء / بيع / السلة / الاستلام) بالعربية RTL
   كل شيء اختياري: إن فشل تحميل أي ملف يبقى باقي اللعبة يعمل.
   =========================================================================== */
(function () {
  "use strict";
  const L = window.PG_STORE_LAYOUT;
  if (!L) return;
  const A = "store_assets/";
  const PG = (window.PG_Store = { colliders: L.derived.colliders, pos: null, conn: null, money: 0, inv: {}, data: null });

  // ---------- أدوات الإحداثيات ----------
  const yaw = L.root.yaw, YC = Math.round(Math.cos(yaw)), YS = Math.round(Math.sin(yaw));
  const worldOf = (lx, lz) => ({ x: L.root.x + lx * YC + lz * YS, z: L.root.z - lx * YS + lz * YC });
  PG.worldOf = worldOf;

  // ---------- تسوية الأرض تحت الساحة (نفس رياضيات الخادم storePadHeight) ----------
  const pa = worldOf(L.yard.x0, L.yard.z0), pb = worldOf(L.yard.x1, L.yard.z1);
  const PAD = { x0: Math.min(pa.x, pb.x), x1: Math.max(pa.x, pb.x), z0: Math.min(pa.z, pb.z), z1: Math.max(pa.z, pb.z), blend: L.yard.blend, flat: L.yard.flat, padH: L.padH };
  PG.height = function (x, z, h) {
    const dx = Math.max(PAD.x0 - x, 0, x - PAD.x1), dz = Math.max(PAD.z0 - z, 0, z - PAD.z1), d = Math.max(0, Math.hypot(dx, dz) - PAD.flat);
    if (d >= PAD.blend) return h;
    const t = d / PAD.blend, k = t * t * (3 - 2 * t);
    return h + (PAD.padH - h) * (1 - k);
  };

  // ---------- قارئ GLB (يدعم الهيكل العظمي والحركات) ----------
  const glbCache = new Map();
  function fetchGLB(url) {
    if (!glbCache.has(url)) glbCache.set(url, (async () => {
      const r = await fetch(url + "?v=11"); // نسخة الملف: تمنع بقاء نسخة قديمة في ذاكرة المتصفح
      if (!r.ok) throw new Error(url + " " + r.status);
      const buf = await r.arrayBuffer(), dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a glb: " + url);
      const jl = dv.getUint32(12, true);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl)));
      const bo = 20 + jl + 8;
      return { json, bin: buf.slice(bo, bo + dv.getUint32(20 + jl, true)), mats: new Map(), texs: new Map() };
    })());
    return glbCache.get(url);
  }
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function readAcc(g, i) {
    const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView], n = NC[a.type], C = CT[a.componentType];
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0), es = n * C.BYTES_PER_ELEMENT;
    if (bv.byteStride && bv.byteStride !== es) {
      const out = new C(a.count * n), dv = new DataView(g.bin);
      const get = { 5126: "getFloat32", 5123: "getUint16", 5125: "getUint32", 5121: "getUint8" }[a.componentType];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[get](off + k * bv.byteStride + c * C.BYTES_PER_ELEMENT, true);
      return out;
    }
    return new C(g.bin.slice(off, off + a.count * es));
  }
  async function getTexture(g, ti, T) {
    if (g.texs.has(ti)) return g.texs.get(ti);
    const J = g.json, tex = J.textures[ti], img = J.images[tex.source], bv = J.bufferViews[img.bufferView];
    const blob = new Blob([g.bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)], { type: img.mimeType || "image/png" });
    const t = new T.Texture(await createImageBitmap(blob));
    t.flipY = false; t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true;
    g.texs.set(ti, t); return t;
  }
  async function getMaterial(g, mi, T) {
    if (g.mats.has(mi)) return g.mats.get(mi);
    const m = (mi !== undefined && g.json.materials[mi]) || {}, pbr = m.pbrMetallicRoughness || {}, f = pbr.baseColorFactor || [1, 1, 1, 1];
    const mat = new T.MeshLambertMaterial({ color: new T.Color(f[0], f[1], f[2]), side: m.doubleSided ? T.DoubleSide : T.FrontSide });
    mat.name = m.name || "";
    if (f[3] < 1) { mat.transparent = true; mat.opacity = f[3]; }
    if (m.alphaMode === "MASK") mat.alphaTest = m.alphaCutoff ?? 0.5;
    if (pbr.baseColorTexture) mat.map = await getTexture(g, pbr.baseColorTexture.index, T);
    if (/glass/i.test(mat.name)) { mat.transparent = true; mat.opacity = Math.min(mat.opacity, 0.55); }
    if (/^(asphalt|concrete|paint_white|sell_pad|rug_red|wood_floor)$/.test(mat.name)) { mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -4; }
    g.mats.set(mi, mat); return mat;
  }
  async function instantiate(url, T) {
    const g = await fetchGLB(url), J = g.json, nodes = J.nodes || [], objs = [], joints = new Set();
    (J.skins || []).forEach((s) => s.joints.forEach((j) => joints.add(j)));
    nodes.forEach((n, i) => {
      const o = joints.has(i) ? new T.Bone() : new T.Group();
      o.name = n.name || "n" + i;
      if (n.extras && n.extras.defaultVisible === false) o.visible = false; // مثل مناطق صوف النعجة المخفية افتراضياً
      if (n.matrix) { o.matrix.fromArray(n.matrix); o.matrix.decompose(o.position, o.quaternion, o.scale); }
      else { if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); }
      objs[i] = o;
    });
    nodes.forEach((n, i) => (n.children || []).forEach((c) => objs[i].add(objs[c])));
    const skinJobs = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]; if (n.mesh === undefined) continue;
      for (const prim of J.meshes[n.mesh].primitives) {
        if (prim.mode !== undefined && prim.mode !== 4) continue;
        const geo = new T.BufferGeometry(), at = prim.attributes;
        geo.setAttribute("position", new T.BufferAttribute(readAcc(g, at.POSITION), 3));
        if (at.NORMAL !== undefined) geo.setAttribute("normal", new T.BufferAttribute(readAcc(g, at.NORMAL), 3));
        if (at.TEXCOORD_0 !== undefined) geo.setAttribute("uv", new T.BufferAttribute(readAcc(g, at.TEXCOORD_0), 2));
        const skinned = n.skin !== undefined && at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined;
        if (skinned) {
          geo.setAttribute("skinIndex", new T.BufferAttribute(readAcc(g, at.JOINTS_0), 4));
          let w = readAcc(g, at.WEIGHTS_0);
          if (!(w instanceof Float32Array)) w = Float32Array.from(w, (v) => v / (w instanceof Uint8Array ? 255 : 65535));
          geo.setAttribute("skinWeight", new T.BufferAttribute(w, 4));
        }
        if (prim.indices !== undefined) geo.setIndex(new T.BufferAttribute(readAcc(g, prim.indices), 1));
        if (at.NORMAL === undefined) geo.computeVertexNormals();
        const mat = await getMaterial(g, prim.material, T);
        const mesh = skinned ? new T.SkinnedMesh(geo, mat) : new T.Mesh(geo, mat);
        mesh.name = (J.meshes[n.mesh].name || "mesh");
        mesh.castShadow = mesh.receiveShadow = false;
        if (mesh.name === "Wool_Full" && prim.targets && prim.targets.length && prim.targets[0].POSITION !== undefined) {   // المرحلة 7 (معطف الصوف فقط، بقية أهداف التشكيل كالضرع والنمو لم تُستخدم بعد): هدف WoolShrink في مجسم الخروف — يُطبَّق على المعالج المركزي لأن هذا القارئ لا يحمّل أهداف التشكيل
          const pa = geo.attributes.position; mesh.userData.morph = { base: Float32Array.from(pa.array), delta: readAcc(g, prim.targets[0].POSITION), pos: pa, w: 0 };
        }
        objs[i].add(mesh);
        if (skinned) { mesh.frustumCulled = false; skinJobs.push({ mesh, skin: J.skins[n.skin] }); }
      }
    }
    const scene = new T.Group();
    (J.scenes[J.scene || 0].nodes || []).forEach((i) => scene.add(objs[i]));
    scene.updateMatrixWorld(true);
    for (const { mesh, skin } of skinJobs) {
      const bones = skin.joints.map((j) => objs[j]); let ibm;
      if (skin.inverseBindMatrices !== undefined) {
        const arr = readAcc(g, skin.inverseBindMatrices); ibm = bones.map((_, k) => new T.Matrix4().fromArray(arr, k * 16));
      }
      mesh.bind(new T.Skeleton(bones, ibm), mesh.matrixWorld);
    }
    const clips = (J.animations || []).map((a) => {
      const tracks = [];
      for (const ch of a.channels) {
        const smp = a.samplers[ch.sampler], node = objs[ch.target.node]; if (!node) continue;
        const t = readAcc(g, smp.input); let v = readAcc(g, smp.output);
        const prop = { translation: "position", rotation: "quaternion", scale: "scale" }[ch.target.path]; if (!prop) continue;
        if (smp.interpolation === "CUBICSPLINE") { const sz = v.length / t.length / 3, o = new Float32Array(t.length * sz); for (let k = 0; k < t.length; k++) for (let c = 0; c < sz; c++) o[k * sz + c] = v[(k * 3 + 1) * sz + c]; v = o; }
        const interp = smp.interpolation === "STEP" ? T.InterpolateDiscrete : T.InterpolateLinear, name = node.uuid + "." + prop;
        tracks.push(ch.target.path === "rotation" ? new T.QuaternionKeyframeTrack(name, t, v, interp) : new T.VectorKeyframeTrack(name, t, v, interp));
      }
      return new T.AnimationClip(a.name || "clip", -1, tracks);
    });
    return { scene, clips };
  }

  PG._instantiate = instantiate; // للاختبارات

  // ---------- لافتات (Canvas) ----------
  function signTexture(T, lines, opt = {}) {
    const w = opt.w || 512, h = opt.h || 128, c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d");
    x.fillStyle = opt.bg || "#1d3b2a"; x.fillRect(0, 0, w, h);
    x.strokeStyle = opt.border || "#f2c14e"; x.lineWidth = 8; x.strokeRect(6, 6, w - 12, h - 12);
    x.fillStyle = opt.fg || "#ffffff"; x.textAlign = "center"; x.textBaseline = "middle";
    lines.forEach((ln, i) => { x.font = `bold ${ln.size || 44}px Tahoma, Arial, sans-serif`; x.fillStyle = ln.color || opt.fg || "#fff"; x.fillText(ln.t, w / 2, h * ((i + 1) / (lines.length + 1))); });
    const t = new T.CanvasTexture(c); if (opt.gltfUV) t.flipY = false; return t;   // مجسمات glTF تستخدم أصل UV من الأعلى
  }
  PG._signTexture = signTexture; // للاختبارات
  function boardMesh(T, tex, w, h, double) {
    return new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, side: double ? T.DoubleSide : T.FrontSide }));
  }

  // ---------- حظيرة استلام الحيوانات ----------
  function buildPen(T, root) {
    const P = L.animalPen, g = new T.Group(), post = new T.BoxGeometry(0.14, 1.25, 0.14), railX = (len) => new T.BoxGeometry(len, 0.08, 0.06), mat = new T.MeshLambertMaterial({ color: 0x7a5a3a });
    const gmat = new T.MeshLambertMaterial({ color: 0x8a7550, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
    const ground = new T.Mesh(new T.PlaneGeometry(P.x1 - P.x0, P.z1 - P.z0), gmat);
    ground.rotation.x = -Math.PI / 2; ground.position.set((P.x0 + P.x1) / 2, 0.06, (P.z0 + P.z1) / 2); g.add(ground);
    const gate = { z0: 0.5, z1: 3.9 }; // فتحة البوابة في الجهة الداخلية للساحة
    const side = (ax, bx, az, bz, skipGate) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 2.8)), step = len / n, dx = (bx - ax) / len, dz = (bz - az) / len;
      for (let i = 0; i <= n; i++) { const m = new T.Mesh(post, mat); m.position.set(ax + dx * i * step, 0.62, az + dz * i * step); g.add(m); }
      for (let i = 0; i < n; i++) {
        const cx = ax + dx * (i + 0.5) * step, cz = az + dz * (i + 0.5) * step;
        if (skipGate && cz > gate.z0 && cz < gate.z1) continue;
        for (const y of [0.45, 0.95]) { const r = new T.Mesh(railX(step), mat); r.position.set(cx, y, cz); r.rotation.y = -Math.atan2(dz, dx); g.add(r); }
      }
    };
    side(P.x0, P.x0, P.z0, P.z1, true); side(P.x1, P.x1, P.z0, P.z1, false); side(P.x0, P.x1, P.z0, P.z0, false); side(P.x0, P.x1, P.z1, P.z1, false);
    const sign = boardMesh(T, signTexture(T, [{ t: "ANIMAL PICKUP AREA", size: 40 }, { t: "منطقة استلام الحيوانات", size: 38, color: "#f2c14e" }], { w: 512, h: 160 }), 3.0, 0.94, true);
    sign.position.set(P.x0 - 0.1, 2.15, 2.2); sign.rotation.y = -Math.PI / 2; g.add(sign);
    for (const z of [0.7, 3.7]) { const p = new T.Mesh(new T.BoxGeometry(0.16, 2.6, 0.16), mat); p.position.set(P.x0 - 0.1, 1.3, z); g.add(p); }
    root.add(g);
  }
  // ---------- الحيوانات المعروضة في منطقة الاستلام ----------
  const ANIMAL_SCALE = { ram: 1.1 };
  const SPECIES = { cow: "cow", bull: "cow", goat_doe: "goat", goat_buck: "goat", ewe: "sheep", ram: "sheep", hen: "chicken", rooster: "chicken", chick: "chicken" };
  const ADULT_FILE = { cow: "cow", bull: "bull", goat_doe: "goat_doe", goat_buck: "goat_buck", ewe: "ewe", ram: "ram", hen: "hen", rooster: "rooster" };
  const BABY_FILE = { cow: "calf", goat: "kid", sheep: "lamb" };
  // سلوك محيطي بصري فقط (الذكاء الحقيقي في مراحل لاحقة): حركات هادئة متنوعة ومشي قصير داخل الحظيرة
  const AMB_COW = { idle: [/^idle$/i, /^eat_grass/i, /^tail_swish/i, /^chew/i], walk: /^walk/i, speed: 0.55, radius: 0.8 };
  const AMB_SHEEP = { idle: [/^idle$/i, /^head_look/i, /^ear_flick/i, /^eat_grass/i, /^tail_wag/i], walk: /^walk/i, speed: 0.5, radius: 0.9 };
  const AMB_GOAT = { idle: [/^idle/i, /^head_look/i, /^ear_flick/i, /^eat_grass/i, /^tail_wag/i, /^look_head/i, /^graze/i, /^scratch/i], walk: /^walk/i, speed: 0.55, radius: 0.9 };
  const AMB_BIRD = { idle: [/^idle/i, /^head_look/i, /^peck/i, /^lookaround/i, /^peep/i], walk: /^walk/i, speed: 0.4, radius: 1.2 };
  const AMB = { cow: AMB_COW, bull: { ...AMB_COW, idle: [/^idle/i, /^eat_grass/i, /^tail_swish/i, /^head_shake/i] }, calf: AMB_COW, ewe: AMB_SHEEP, ram: AMB_SHEEP, lamb: AMB_SHEEP, goat_doe: AMB_GOAT, goat_buck: AMB_GOAT, kid: AMB_GOAT, hen: AMB_BIRD, rooster: AMB_BIRD, chick1: AMB_BIRD, chick2: AMB_BIRD, chick3: AMB_BIRD };
  PG._AMB = AMB; // للاختبارات
  PG.fade = (o, a) => fade(o, a);   // المرحلة 6: milk_client.js يشغّل حركة الحلب
  // ---------- المرحلة 7: صوف الخراف ----------
  // الصوف مستوى 0..1 على الحيوان (يرسله الخادم مع معدل نموّه woolRate لكل ملّي ثانية). المجسم: Wool_Full + هدف WoolShrink (0 = صوف كامل، 1 = مقصوص جداً فوق Body_Sheared).
  const WOOL_STEPS = 40;
  function setShrink(mesh, w) {
    const m = mesh && mesh.userData && mesh.userData.morph; if (!m) return false;
    w = Math.round(Math.max(0, Math.min(1, w)) * WOOL_STEPS) / WOOL_STEPS; if (w === m.w) return false; m.w = w;
    const a = m.pos.array, b = m.base, d = m.delta; for (let i = 0; i < a.length; i++) a[i] = b[i] + d[i] * w;
    m.pos.needsUpdate = true; return true;
  }
  const woolMeshOf = (scene) => { let f = null; scene.traverse((c) => { if (!f && c.name === "Wool_Full" && c.userData && c.userData.morph) f = c; }); return f; };
  const woolLive = (o, now) => { const m = o.meta; return m && m.wool !== undefined ? Math.min(1, m.wool + (m.woolRate || 0) * Math.max(0, now - o.recv)) : 1; };
  PG.setShrink = setShrink; PG.woolLive = woolLive;
  function updateWool(o, dt, now) {
    if (!o.woolMesh) return;
    const t = woolLive(o, now); if (o.woolShown === undefined) o.woolShown = t;
    const d = t - o.woolShown, step = (o.shearing ? 0.55 : 0.4) * dt;                      // القص يُرى تدريجياً (~2 ث) والنمو يتتبّع الزمن بسلاسة
    o.woolShown += Math.abs(d) <= step ? d : Math.sign(d) * step;
    setShrink(o.woolMesh, 1 - o.woolShown);
  }
  const animals = new Map(); // id -> { wrap, mixer, meta, recv, file, ... }
  PG._animals = animals;     // يستخدمه farm_client.js (أشرطة الجوع والعطش) والاختبارات
  PG.farmObjs = [];          // حافظات الماء وكومات العلف الموضوعة (يملؤها farm_client.js من قائمة الخادم)
  const inv2 = (x, z) => ({ lx: (x - L.root.x) * YC - (z - L.root.z) * YS, lz: (x - L.root.x) * YS + (z - L.root.z) * YC });   // عالم → إحداثيات المتجر المحلية
  PG.localOf = inv2;
  PG.animate = (o, walking) => { const a = (walking && o.walkAct) || (o.idleActs && o.idleActs[0]); if (a) fade(o, a); };
  PG.groundY = (lx, lz) => { if (!PG.heightFn) return 0.06; const c = Math.cos(L.root.yaw), s = Math.sin(L.root.yaw); return PG.heightFn(L.root.x + lx * c + lz * s, L.root.z - lx * s + lz * c) - L.rootY + 0.06; };
  let storeRoot = null, TH = null;
  function slotPos(slot) {
    const P = L.animalPen, col = P.cols[slot % P.cols.length], row = Math.floor(slot / P.cols.length);
    return { x: col, z: P.z_first + row * P.z_step };
  }
  // المجسم والحجم حسب مرحلة النمو (يُحسب من العمر المتوقع بين التحديثات فينمو الحيوان تدريجياً أمام اللاعب)
  const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
  function visualOf(m, ageMs) {
    const F = L.animalCfg.stageFractions, frac = Math.max(0, ageMs) / m.mat, sp = SPECIES[m.type];
    const adultFile = ADULT_FILE[m.type] || ADULT_FILE[{ cow: "cow", goat: "goat_doe", sheep: "ewe", chicken: "hen" }[sp]];
    let file, scale;
    if (sp === "chicken") {
      if (frac < F.young) { file = frac < F.early ? "chick1" : "chick2"; scale = lerp(0.85, 1.0, (frac % F.early) / F.early); }
      else if (frac < F.puberty) { file = "chick3"; scale = lerp(1.0, 1.12, (frac - F.young) / (F.puberty - F.young)); }
      else { file = m.type === "chick" ? "chick3" : adultFile; scale = 1; }
    } else if (frac < F.young) { file = BABY_FILE[sp]; scale = lerp(0.6, 1.0, frac / F.young); }
    else if (frac < F.puberty) { file = adultFile; scale = lerp(0.72, 1.0, (frac - F.young) / (F.puberty - F.young)); }
    else { file = adultFile; scale = 1; }
    return { file, scale: scale * (ANIMAL_SCALE[m.type] || 1) };
  }
  PG._visualOf = visualOf; // للاختبارات
  const liveAge = (o, now) => o.meta.age + (now - o.recv);
  // ---- الشرب والأكل: يمشي الحيوان إلى أقرب حافظة (عند العطش) أو كومة علف (عند الجوع) في الحظيرة، ويقف بجانبها بحركة الشرب/الأكل ----
  const REACH = { cow: 1.15, sheep: 0.85, goat: 0.8, chicken: 0.4 };
  function goalFor(o, now) {
    const m = o.meta, N = L.animalCfg.needs; if (!o.walkAct || m.thirst === undefined || now < (o.goalCool || 0)) return null;
    const mine = (PG.farmObjs || []).filter((b) => b.where === "pickup" && b.level > 0.01);
    const pick = (type) => { let best = null, bd = 1e9; for (const b of mine) { if (b.type !== type) continue; const q = inv2(b.x, b.z), d = Math.hypot(q.lx - o.x, q.lz - o.z); if (d < bd) { bd = d; best = { b, q }; } } return best; };
    const wantW = m.thirst < N.drinkBelow + 15 ? pick("water_bucket") : null, wantF = m.hunger < N.eatBelow + 15 ? pick("feed") : null;
    const useW = wantW && o.drinkAct && (!wantF || m.thirst <= m.hunger || !o.eatAct), c = useW ? wantW : wantF && o.eatAct ? wantF : null; if (!c) return null;
    const P = L.animalPen, reach = (REACH[SPECIES[m.type]] || 0.8) * (useW ? 1.0 : 0.9) * Math.max(0.6, visualOf(m, liveAge(o, now)).scale), dx = o.x - c.q.lx, dz = o.z - c.q.lz, dl = Math.hypot(dx, dz) || 1;
    return { kind: useW ? "water_bucket" : "feed", ox: c.q.lx, oz: c.q.lz, tx: Math.min(P.x1 - 0.7, Math.max(P.x0 + 0.7, c.q.lx + (dx / dl) * reach)), tz: Math.min(P.z1 - 0.7, Math.max(P.z0 + 0.7, c.q.lz + (dz / dl) * reach)) };
  }
  function startUse(o, now) {
    const act = o.goal && (o.goal.kind === "water_bucket" ? o.drinkAct : o.eatAct); if (!act) { o.until = 0; return; }
    o.mode = "use"; o.until = now + 5000 + Math.random() * 4000; o.yaw = Math.atan2(o.goal.ox - o.x, o.goal.oz - o.z); o.wrap.rotation.y = o.yaw; fade(o, act);
  }
  // الراحة بموعد موحّد: يُحسب من ساعة الخادم ومعرّف الحيوان، فتتطابق النتيجة على كل الأجهزة
const REST_CYCLE = 110000, REST_LEN = 24000;
function restTick(o) {
  if (!o.downAct || !o.upAct) return false;
  let seed = 0; for (const ch of String(o.meta.id)) seed = (seed * 31 + ch.charCodeAt(0)) % REST_CYCLE;
  const t = (Date.now() + (PG.clockSkew || 0) + seed) % REST_CYCLE;
  if (t >= REST_LEN) { if (o.rest) { o.rest = null; o.mode = "idle"; o.until = 0; } return false; }
  const down = o.downAct.getClip().duration * 1000, up = o.upAct.getClip().duration * 1000;
  const rising = t >= REST_LEN - up, lying = !rising && t >= down;
  const act = rising ? o.upAct : lying && o.lieAct ? o.lieAct : o.downAct;
  o.rest = true; o.mode = "idle";
  if (o.cur !== act) {
    const single = act !== o.lieAct;
    act.setLoop(single ? PG.T.LoopOnce : PG.T.LoopRepeat, single ? 1 : Infinity); act.clampWhenFinished = single;
    fade(o, act);
    if (single) act.time = Math.min(act.getClip().duration, (rising ? t - (REST_LEN - up) : t) / 1000);
  }
  return true;
}
// تجوال موحّد: الموضع دالة في ساعة الخادم ومعرّف الحيوان فقط، فيتطابق على كل الأجهزة
const hash01 = (str) => { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
function syncTick(o, dt, now, resting) {
  if (!resting) {   // الأكل والشرب يبقيان على منطقهما الأصلي
    if ((o.mode === "goto" || o.mode === "use") && now < o.until) return false;
    if (o.mode === "goto" || o.mode === "use") { o.goalCool = now + 12000; o.mode = "idle"; }
    if (goalFor(o, now)) { o.until = 0; return false; }
  }
  const id = String(o.meta.id), P = L.animalPen, home = slotPos(o.meta.slot);
  let seed = 0; for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) % REST_CYCLE;   // نفس بذرة الراحة
  const T = Date.now() + (PG.clockSkew || 0) + seed, cycle = Math.floor(T / REST_CYCLE), t = T % REST_CYCLE;
  const STEPS = 7, len = (REST_CYCLE - REST_LEN) / STEPS;
  const point = (c, k) => {
    if (k === 0) { c -= 1; k = STEPS; }
    const a = hash01(id + ":a:" + c + ":" + k) * Math.PI * 2, r = o.amb.radius * (0.3 + 0.7 * hash01(id + ":r:" + c + ":" + k));
    return { x: Math.min(P.x1 - 0.9, Math.max(P.x0 + 0.9, home.x + Math.cos(a) * r)), z: Math.min(P.z1 - 0.9, Math.max(P.z0 + 0.9, home.z + Math.sin(a) * r)) };
  };
  let want = point(cycle, 0), walking = false, k = 0;
  if (t >= REST_LEN) {
    k = Math.min(STEPS, 1 + Math.floor((t - REST_LEN) / len));
    const from = point(cycle, k - 1), to = point(cycle, k), dist = Math.hypot(to.x - from.x, to.z - from.z);
    const f = dist ? Math.min(1, (((t - REST_LEN) % len) / 1000) * o.amb.speed / dist) : 1;
    want = { x: from.x + (to.x - from.x) * f, z: from.z + (to.z - from.z) * f }; walking = f < 1;
  }
  if (o.x === undefined || !o.synced) { o.x = want.x; o.z = want.z; o.synced = true; }
  const dx = want.x - o.x, dz = want.z - o.z, d = Math.hypot(dx, dz), stepMax = o.amb.speed * 1.6 * dt;
  if (d > 0.02) {   // العودة إلى المسار بعد الأكل تكون مشياً لا قفزاً
    const m = resting || d <= stepMax ? 1 : stepMax / d; o.x += dx * m; o.z += dz * m;
    o.yaw = Math.atan2(dx, dz); if (!resting) walking = true;
  } else if (o.yaw === undefined) o.yaw = hash01(id) * 6.28;
  o.wrap.position.set(o.x, 0.06, o.z); o.wrap.rotation.y = o.yaw;
  if (!resting) {
    o.mode = "sync"; o.until = 0;
    const idle = o.idleActs[Math.floor(hash01(id + ":i:" + cycle + ":" + k) * o.idleActs.length)];
    const act = walking && o.walkAct ? o.walkAct : idle;
    if (act) { if (o.cur !== act) act.setLoop(PG.T.LoopRepeat, Infinity); fade(o, act); }
  }
  return true;
}
function ambientPick(o, now) {
    const P = L.animalPen, A_ = o.amb, rnd = Math.random;
    const g = goalFor(o, now);
if (g) { o.goal = g; o.tx = g.tx; o.tz = g.tz; o.mode = "goto"; o.until = now + 14000; fade(o, o.walkAct); return; }
    if (o.walkAct && rnd() < 0.4) {                       // مشي إلى نقطة قريبة داخل الحظيرة
      const ang = rnd() * Math.PI * 2, r = A_.radius * (0.4 + 0.6 * rnd());
      o.tx = Math.min(P.x1 - 0.9, Math.max(P.x0 + 0.9, o.home.x + Math.cos(ang) * r)); o.tz = Math.min(P.z1 - 0.9, Math.max(P.z0 + 0.9, o.home.z + Math.sin(ang) * r));
      o.mode = "walk"; o.until = now + 8000; fade(o, o.walkAct);
    } else {
      const list = o.idleActs.filter((a) => a !== o.cur); const act = (list.length ? list : o.idleActs)[Math.floor(rnd() * (list.length || o.idleActs.length))];
      o.mode = "idle"; o.until = now + Math.min(7000, Math.max(3000, act.getClip().duration * 1000 * (1 + rnd()))); fade(o, act);
    }
  }
  function fade(o, act) { if (o.cur === act) return; act.reset().setEffectiveWeight(1).fadeIn(0.35).play(); if (o.cur) o.cur.fadeOut(0.35); o.cur = act; }
  function ambientTick(o, dt, now) {
  const resting = restTick(o);
  if (syncTick(o, dt, now, resting) || resting) return;
    if (now > o.until) { if (o.mode === "use" || o.mode === "goto") o.goalCool = now + 12000 + Math.random() * 12000; ambientPick(o, now); }
    if (o.mode !== "walk" && o.mode !== "goto") return;
    const dx = o.tx - o.x, dz = o.tz - o.z, d = Math.hypot(dx, dz);
    if (d < 0.12) { if (o.mode === "goto") startUse(o, now); else o.until = 0; return; }
    let dy = Math.atan2(dx, dz) - o.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    o.yaw += Math.max(-2 * dt, Math.min(2 * dt, dy));
    const sp = o.amb.speed * Math.max(0, 1 - Math.abs(dy) / 1.2);
    o.x += Math.sin(o.yaw) * sp * dt; o.z += Math.cos(o.yaw) * sp * dt;
    o.wrap.position.set(o.x, 0.06, o.z); o.wrap.rotation.y = o.yaw;
  }
  // ---- مجسمات حسب الجودة: low/ و high/ إن وُجد الملف في quality.json، وإلا المجسم الحالي ----
  let variants = null;
  const variantsReady = () => variants || (variants = fetch(A + "animals/quality.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  async function modelUrl(file) {
    const v = await variantsReady(), dir = ["low", null, "high"][window.PG_TIER ?? 1];
    return A + "animals/" + (dir && (v[dir] || []).includes(file) ? dir + "/" : "") + file + ".glb";
  }
  async function swapModels() {
    for (const o of [...animals.values()]) {
      if (!o.wrap || o.swapping) continue;
      o.swapping = true;
      try {
        const url = await modelUrl(o.file);
        if (url !== o.url && animals.get(o.meta.id) === o) { const old = o.wrap; await spawnAnimal(o, o.meta, visualOf(o.meta, liveAge(o, performance.now()))); if (o.wrap !== old) storeRoot.remove(old); }
      } catch (e) { console.warn("[store] quality swap failed", o.file, e); }
      o.swapping = false;
    }
  }
  if (window.addEventListener) window.addEventListener("pg-tier", () => { swapModels(); });
  async function spawnAnimal(o, m, vis) {
    const url = await modelUrl(vis.file);
    let model, used = url;
    try { model = await instantiate(url, TH); }
    catch (e) { used = A + "animals/" + vis.file + ".glb"; if (used === url) throw e; console.warn("[store] variant failed", url, e); model = await instantiate(used, TH); }
    if (animals.get(m.id) !== o) return;
    o.url = url;                       // أُزيل أو استُبدل أثناء التحميل
    const wrap = new TH.Group(), sp = slotPos(m.slot);
    if (m.pos) { o.x = m.pos.x; o.z = m.pos.z; }
    wrap.position.set(o.x ?? sp.x, PG.groundY(o.x ?? sp.x, o.z ?? sp.z), o.z ?? sp.z); wrap.rotation.y = o.yaw ?? (Math.random() - 0.5) * 2; wrap.scale.setScalar(vis.scale); wrap.add(model.scene);
    const amb = AMB[vis.file] || AMB.ewe, mixer = new TH.AnimationMixer(model.scene), act = (re) => { const c = model.clips.find((c) => re.test(c.name)); return c ? mixer.clipAction(c) : null; };
    const idleActs = amb.idle.map(act).filter(Boolean);
    Object.assign(o, { wrap, mixer, amb, idleActs: idleActs.length ? idleActs : [mixer.clipAction(model.clips[0])], walkAct: act(amb.walk), rest: null,
downAct: act(/^lie_?down$/i), lieAct: act(/^(lie_idle|lying_idle|sleep|sit_idle)$/i), upAct: act(/^(stand_?up|get_up)$/i), drinkAct: act(/^drink/i), milkAct: act(/^milking/i), eatAct: act(/^(eat_grain|eat_grass|graze|peck_forage|peck|eat)/i), home: sp, x: o.x ?? sp.x, z: o.z ?? sp.z, yaw: o.yaw ?? wrap.rotation.y, mode: "idle", until: 0, cur: null, file: vis.file });
    o.woolMesh = woolMeshOf(model.scene); o.shearAct = act(/^shear/i);
    if (o.woolMesh) { o.woolShown = woolLive(o, performance.now()); setShrink(o.woolMesh, 1 - o.woolShown); }
    wrap.userData = { animalId: m.id, type: m.type }; ambientPick(o, performance.now()); mixer.update(Math.random() * 2);
    storeRoot.add(wrap);
  }
  PG.syncAnimals = async function (list) {
    if (!storeRoot || !TH) return;
    const now = performance.now(), want = new Map(list.map((a) => [a.id, a]));
    for (const [id, o] of animals) if (!want.has(id)) { if (o.wrap) storeRoot.remove(o.wrap); animals.delete(id); }
    for (const m of list) {
      const vis = visualOf(m, m.age), old = animals.get(m.id);
      if (old) {
        const moved = JSON.stringify(old.meta.pos) !== JSON.stringify(m.pos);
        old.meta = m; old.recv = now;
        if (moved && old.wrap) { if (m.pos) { old.x = m.pos.x; old.z = m.pos.z; } old.mode = "idle"; old.until = 0; PG.animate(old, false); old.wrap.position.set(old.x, PG.groundY(old.x, old.z), old.z); }
        if (old.file && old.file !== vis.file) {                // تغيّر المجسم (مرحلة جديدة): نبدّله ونحتفظ بالموضع
          const keep = { x: old.x, z: old.z, yaw: old.yaw }; if (old.wrap) storeRoot.remove(old.wrap); animals.delete(m.id);
          const o = { meta: m, recv: now, ...keep }; animals.set(m.id, o);
          try { await spawnAnimal(o, m, vis); } catch (e) { console.warn("[store] animal model failed", vis.file, e); animals.delete(m.id); }
        }
        continue;
      }
      const o = { meta: m, recv: now }; animals.set(m.id, o);
      try { await spawnAnimal(o, m, vis); } catch (e) { console.warn("[store] animal model failed", vis.file, e); animals.delete(m.id); }
    }
  };
  // ---------- أكياس اللحم على الأرض (المرحلة 5): قطعة لكل وحدة، والحجم حسب نوع اللحم ----------
  const meats = new Map(), meatTpl = {};
  PG.meatObjs = () => [...meats.entries()].map(([id, o]) => ({ id, grp: o.grp, qty: o.qty, item: o.item }));
  // كتلة صوف: لم يُرسَل مجسم صوف منفصل، فتُولَّد كتلة بيضاء بسيطة (كرات مفلطحة) — تُستبدل بمجسمك عند إرساله
  let woolTpl = null;
  function woolTemplate() {
    if (woolTpl) return woolTpl;
    const g = new TH.Group(), mat = new TH.MeshLambertMaterial({ color: 0xf3ecd8 }), geo = new TH.SphereGeometry(0.15, 9, 7);
    [[0, 0.09, 0, 1], [0.17, 0.07, 0.05, 0.82], [-0.16, 0.07, -0.04, 0.86], [0.04, 0.07, 0.17, 0.78], [-0.05, 0.06, -0.17, 0.8], [0.02, 0.19, 0.01, 0.7]].forEach(([x, y, z, k]) => { const p = new TH.Mesh(geo, mat); p.position.set(x, y, z); p.scale.set(k * 1.1, k * 0.78, k); g.add(p); });
    return (woolTpl = g);
  }   // للنقر على أكياس اللحم (tap_client.js)
  PG.syncMeat = function (list) {
    if (!storeRoot || !TH) return;
    const want = new Map(list.map((m) => [m.id, m]));
    for (const [id, o] of meats) if (!want.has(id) || want.get(id).qty !== o.qty) { storeRoot.remove(o.grp); meats.delete(id); }
    for (const m of list) {
      if (meats.has(m.id)) continue;
      const size = /chicken/.test(m.item) ? "chicken" : /beef/.test(m.item) ? "large" : "medium";
      const o = { qty: m.qty, item: m.item, grp: new TH.Group() }; meats.set(m.id, o);
      o.grp.position.set(m.x, PG.groundY(m.x, m.z), m.z); storeRoot.add(o.grp);
      if (m.item === "wool") {                                      // المرحلة 7: كتلة صوف لكل وحدة
        const t = woolTemplate();
        for (let i = 0; i < m.qty; i++) { const c = t.clone(true); c.scale.setScalar(1.25); c.position.set((i % 3 - Math.min(m.qty - 1, 2) / 2) * 0.55, 0, Math.floor(i / 3) * 0.5); c.rotation.y = i * 0.9; o.grp.add(c); }
        continue;
      }
      if (!meatTpl[size]) meatTpl[size] = instantiate(A + "farm/meat_" + size + ".glb", TH);
      meatTpl[size].then((t) => {
        const k = size === "chicken" ? 2.2 : 2.8; // تكبير حتى تُرى من كاميرا اللعبة
        for (let i = 0; i < m.qty; i++) { const c = t.scene.clone(true); c.scale.setScalar(k); c.position.set((i % 4 - Math.min(m.qty - 1, 3) / 2) * 0.32 * k, 0, Math.floor(i / 4) * (size === "chicken" ? 0.42 : 0.24) * k); c.rotation.y = (i % 3 - 1) * 0.3; o.grp.add(c); }
      }).catch((e) => { console.warn("[store] meat model failed", e); delete meatTpl[size]; storeRoot.remove(o.grp); meats.delete(m.id); });
    }
  };
  // ---------- البيض في الحظيرة (يُلمس لجمعه) ----------
  const eggs = new Map(); let eggTpl = null;
  PG.eggObjs = () => [...eggs.values()].map((e) => e.hit);
  PG.syncEggs = async function (list) {
    if (!storeRoot || !TH) return;
    const want = new Set(list.map((e) => e.id));
    for (const [id, o] of eggs) if (!want.has(id)) { storeRoot.remove(o.grp); eggs.delete(id); }
    if (list.some((e) => !eggs.has(e.id)) && !eggTpl) { try { eggTpl = (await instantiate(A + "animals/egg.glb", TH)).scene; } catch (e) { console.warn("[store] egg model failed", e); return; } }
    for (const e of list) {
      if (eggs.has(e.id) || !eggTpl) continue;
      const grp = new TH.Group(), egg = eggTpl.clone(true); egg.scale.setScalar(1.6); grp.add(egg);
      const hit = new TH.Mesh(new TH.SphereGeometry(0.4, 8, 6), new TH.MeshBasicMaterial({ visible: false })); hit.position.y = 0.1; hit.userData.eggId = e.id; grp.add(hit);   // هدف لمس أكبر من البيضة
      grp.position.set(e.x, 0.06, e.z); storeRoot.add(grp); eggs.set(e.id, { grp, hit });
    }
  };
  let last = performance.now(), frame = 0; const tierCount = [0, 0, 0, 0], ticks = [0, 0, 0, 0]; PG._aiStats = { tierCount, ticks };
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!PG.pos) return;
    const far = Math.hypot(PG.pos.x - L.root.x, PG.pos.z - L.root.z);
    if (PG.props) PG.props.visible = far < 60;                  // بضائع الداخل لا تُرسم من بعيد
    if (!animals.size) return;
    // مستويات الذكاء/التحديث حسب المسافة (الحالة والمواقع لا تضيع أبداً؛ يُدمج الزمن غير المحاكى عند التحديث التالي):
    //   0 قريب  (< 35 م)  : محاكاة كاملة كل إطار (حركة + أنيميشن + صوف)
    //   1 متوسط (< 90 م)  : كل 3 إطارات، بالزمن المتراكم (حركة مبسطة)
    //   2 بعيد  (< 260 م) : كل ~30 إطاراً، بلا أنيميشن (وضعية ثابتة) ويُحدَّث القرار والموضع فقط
    //   3 غير مرئي        : مخفي، ويُحدَّث القرار والموضع كل ~120 إطاراً
    const me = inv2(PG.pos.x, PG.pos.z), K = Math.max(0.4, window.PG_AI_SCALE || 1); frame++;
    const NEAR = 35 * K, MID = 90 * K, FAR = 260 * K; tierCount[0] = tierCount[1] = tierCount[2] = tierCount[3] = 0;
    for (const o of animals.values()) {
      if (!o.mixer || !o.wrap) continue;
      const d = Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz), tier = d < NEAR ? 0 : d < MID ? 1 : d < FAR ? 2 : 3;
      o.tier = tier; tierCount[tier]++; o.acc = (o.acc || 0) + dt;
      if (o.wrap.visible !== (tier < 3)) o.wrap.visible = tier < 3;
      if (o.phase === undefined) o.phase = Math.floor(Math.random() * 120);
      const every = tier === 0 ? 1 : tier === 1 ? 3 : tier === 2 ? 30 : 120;
      if (every > 1 && (frame + o.phase) % every !== 0) continue;
      const st = Math.min(o.acc, tier === 0 ? 0.1 : 0.6); o.acc = 0; ticks[tier]++;
      if (tier <= 1) o.mixer.update(st);
      if (tier <= 2) updateWool(o, st, now);
      if (o.amb && !o.ext && !o.milking && !o.shearing && !o.meta.pos) ambientTick(o, st, now);
      if (tier <= 2) { const v = visualOf(o.meta, liveAge(o, now)); o.wrap.scale.setScalar(v.scale); }
    }
  })(last);

  // ---------- تسجيل العناصر الجديدة في جداول العميل (الحقيبة تنهار إن وجدت معرّفاً لا تعرفه) ----------
  PG.registerItems = function (oe, Rt, Uo) {
    for (const [id, name, kind, base, stack, icon, desc] of L.items) if (!oe[id]) oe[id] = { id, name, kind, base, stack, icon, desc };
    for (const [k, [label, col]] of Object.entries(L.kinds)) { if (Rt && !Rt[k]) Rt[k] = label; if (Uo && !Uo[k]) Uo[k] = col; }
  };
  // أول إطار: نحصل على اتصال اللعبة ونطلب قائمة الاستلام (الحيوانات المشتراة تظهر في الحظيرة دون فتح الجهاز)
  PG.hook = function (conn) { if (PG.conn === conn) return; PG.conn = conn; try { conn.send({ t: "store.sync" }); } catch (e) { PG.conn = null; } };


  // ---------- الكاميرا لا تخترق جدران المتجر وسقفه (تبقى داخل الغرفة عندما يدخل اللاعب) ----------
  PG.camBlocked = function (x, y, z) {
    const dx = x - L.root.x, dz = z - L.root.z, lx = dx * YC - dz * YS, lz = dx * YS + dz * YC, rel = y - L.rootY, R = L.room;
    if (lx < R.x0 - 0.3 || lx > R.x1 + 0.3 || lz < R.z0 - 0.3 || lz > R.z1 + 0.3) return false;
    if (lx >= R.x0 && lx <= R.x1 && lz >= R.z0 && lz <= R.z1 && rel > R.roofY0 && rel < R.roofY1) return true;
    for (const c of L.camWalls) if (rel >= c.y0 && rel <= c.y1 && Math.abs(lx - c.lx) <= c.w / 2 + 0.22 && Math.abs(lz - c.lz) <= c.d / 2 + 0.22) return true;
    return false;
  };


  // ---------- رفوف ومنتجات الداخل (من store_props.glb) مدموجة حسب الخامة: عدد قليل من نداءات الرسم ----------
  async function buildProps(T, root) {
    const g = await instantiate(A + "store_props.glb", T), tpl = new Map();
    g.scene.children.forEach((grp) => { const ms = []; grp.traverse((o) => { if (o.isMesh) ms.push(o); }); tpl.set(grp.name, ms); });
    const buckets = new Map();
    for (const p of L.props) {
      const ms = tpl.get(p.n); if (!ms) { console.warn("[store] missing prop", p.n); continue; }
      const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      for (const m of ms) {
        const at = m.geometry.attributes, pos = at.position.array, nor = at.normal.array, uv = at.uv && at.uv.array, idx = m.geometry.index.array;
        let b = buckets.get(m.material); if (!b) buckets.set(m.material, (b = { mat: m.material, pos: [], nor: [], uv: [], idx: [], n: 0 }));
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i], y = pos[i + 1], z = pos[i + 2], nx = nor[i], nz = nor[i + 2];
          b.pos.push(x * c + z * sn + p.lx, y + p.y, -x * sn + z * c + p.lz); b.nor.push(nx * c + nz * sn, nor[i + 1], -nx * sn + nz * c);
        }
        if (uv) for (let i = 0; i < uv.length; i++) b.uv.push(uv[i]);
        for (let i = 0; i < idx.length; i++) b.idx.push(idx[i] + b.n);
        b.n += pos.length / 3;
      }
    }
    const grp = new T.Group();
    for (const b of buckets.values()) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(b.pos, 3)); geo.setAttribute("normal", new T.Float32BufferAttribute(b.nor, 3));
      if (b.uv.length) geo.setAttribute("uv", new T.Float32BufferAttribute(b.uv, 2));
      geo.setIndex(b.n > 65535 ? new T.Uint32BufferAttribute(b.idx, 1) : new T.Uint16BufferAttribute(b.idx, 1)); geo.computeBoundingSphere();
      grp.add(new T.Mesh(geo, b.mat));
    }
    root.add(grp); PG.props = grp; PG.propStats = { instances: L.props.length, drawCalls: buckets.size };
  }

  // ---------- لمس الشاشة لفتح الجهاز (نقرة قصيرة على الكشك، بلا زر) ----------
  let tapStart = null;
  function toast(msg) {
    let e = document.getElementById("pgst-toast");
    if (!e) { e = document.createElement("div"); e.id = "pgst-toast"; e.style.cssText = "position:fixed;left:50%;top:18%;transform:translateX(-50%);background:#000b;color:#fff;padding:10px 18px;border-radius:8px;z-index:9100;font:15px Tahoma,Arial;direction:rtl;pointer-events:none"; document.body.append(e); }
    e.textContent = msg; e.style.display = "block"; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = "none"), 1800);
  }
  // نلتقط الأحداث في طور الالتقاط على window فلا يمنعها أي عنصر في اللعبة (طبقات اللمس، stopPropagation)، ونحدد لوحة اللعبة بأنها أكبر canvas
  const gameCanvas = () => PG.canvas || (PG.canvas = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]);
  const isUi = (el) => !!(el && el.closest && el.closest("button, a, input, select, textarea, label, #pgst, [role=button]"));
  const why = (m) => { if (/[?&]storedebug=1/.test(location.search)) toast("[store] " + m); };
  let lastTap = 0;
  function tryOpenAt(cx, cy) {
    if (UI.open) return;
    if (PG.eggObjs && PG.eggObjs().length && PG.camera && TH && PG.conn && !UI.open) {
      const cv0 = gameCanvas();
      if (cv0) {
        const r0 = cv0.getBoundingClientRect(), n0 = { x: ((cx - r0.left) / r0.width) * 2 - 1, y: -((cy - r0.top) / r0.height) * 2 + 1 }, ray0 = new TH.Raycaster(); ray0.setFromCamera(n0, PG.camera);
        const hit = ray0.intersectObjects(PG.eggObjs(), false)[0];
        if (hit) { lastTap = performance.now(); PG.conn.send({ t: "store.collectEgg", egg: hit.object.userData.eggId }); return; }
      }
    }
    if (!PG.kioskObj) return why("الكشك لم يُحمَّل بعد");
    if (!PG.camera || !TH) return why("الكاميرا غير جاهزة");
    if (!PG.conn) return why("لا اتصال");
    const cv = gameCanvas(); if (!cv) return why("لا canvas");
    const r = cv.getBoundingClientRect(), ndc = { x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1 };
    const ray = new TH.Raycaster(); ray.setFromCamera(ndc, PG.camera);
    if (PG.kioskObj.updateMatrixWorld) PG.kioskObj.updateMatrixWorld(true);
    if (!ray.intersectObject(PG.kioskObj, true).length) return why("اللمسة ليست على الجهاز");
    if (!PG.pos || Math.hypot(PG.pos.x - PG.kioskWorld.x, PG.pos.z - PG.kioskWorld.z) > 4.5) { toast("اقترب من الجهاز لتستخدمه"); return; }
    lastTap = performance.now(); PG.open(PG.conn);
  }
  let downPos = null;
  window.addEventListener("pointerdown", (e) => { downPos = { x: e.clientX, y: e.clientY, t: performance.now() }; tapStart = isUi(e.target) ? null : downPos; }, true);
  window.addEventListener("pointerup", (e) => {
    const s0 = tapStart; tapStart = null;
    if (!s0 || Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 14 || performance.now() - s0.t > 500) return;     // سحب الكاميرا ليس نقرة
    tryOpenAt(e.clientX, e.clientY);
  }, true);
  window.addEventListener("click", (e) => {
    const d = downPos; if (!d || isUi(e.target) || performance.now() - lastTap < 400) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14 || performance.now() - d.t > 700) return;     // السحب ليس نقرة
    tryOpenAt(e.clientX, e.clientY);
  }, true);   // احتياط إن لم تصل pointerup

  // ---------- بناء عالم المتجر ----------
  PG.attach = function (group, T, heightFn) {
    TH = T; PG.T = T; PG.worldGroup = group; PG.heightFn = heightFn;
    storeRoot = new T.Group();
    window.PG_Grass && heightFn && window.PG_Grass.init(group, T, heightFn);
    storeRoot.position.set(L.root.x, L.rootY, L.root.z); storeRoot.rotation.y = yaw;
    group.add(storeRoot);
    PG.root = storeRoot;
    (async () => {
      try {
        const st = await instantiate(A + "GeneralStore_VillageLife_v3.glb", T); storeRoot.add(st.scene);
      } catch (e) { console.warn("[store] building failed", e); }
      try {
        const k = await instantiate(A + "Village_Store_Kiosk.glb", T);
        k.scene.traverse((o) => {
          if (o.isMesh && o.material && o.material.name === "Mat_Screen") {
            o.material = new T.MeshBasicMaterial({ map: signTexture(T, [{ t: "FARM & ANIMAL SUPPLY STORE", size: 30 }, { t: "المس الشاشة", size: 64, color: "#8be28b" }, { t: "للشراء والبيع والاستلام", size: 30 }], { w: 640, h: 400, bg: "#16202a", border: "#4caf50", gltfUV: true }) });
          }
          if (o.name === "Kiosk_ScreenAssembly") { o.scale.setScalar(L.kioskScreen.scale); o.position.y = L.kioskScreen.y; }
        });
        k.scene.position.set(L.kiosk.lx, 0.21, L.kiosk.lz); k.scene.rotation.y = L.kiosk.yaw || 0; storeRoot.add(k.scene);
        PG.kioskObj = k.scene; PG.kioskWorld = worldOf(L.kiosk.lx, L.kiosk.lz);
      } catch (e) { console.warn("[store] kiosk failed", e); }
      try {
        const n = await instantiate(A + "Villager_Male_Shopkeeper.glb", T);
        n.scene.position.set(L.npc.lx, 0.02, L.npc.lz); n.scene.rotation.y = L.npc.yaw || 0; storeRoot.add(n.scene);
        PG.npc = n.scene;
      } catch (e) { console.warn("[store] npc failed", e); }
      try { await buildProps(T, storeRoot); } catch (e) { console.warn("[store] props failed", e); }
      try { buildPen(T, storeRoot); } catch (e) { console.warn("[store] pen failed", e); }
      if (PG.data && PG.data.pickup) PG.syncAnimals(PG.data.pickup.animals);
    })();
  };

  /* ===================== واجهة الجهاز اللوحي ===================== */
  const CATS = [
    { id: "animals", name: "الحيوانات" },
    { id: "tools", name: "الأدوات" },
    { id: "supplies", name: "مستلزمات المزرعة" },
  ];
  const TOOL_IDS = new Set(["egg_basket", "jerrycan", "meat_cooler", "pistol", "pistol_case", "ammo_box", "ammo", "axe", "pickaxe", "shovel", "plow", "shears", "butcher_knife", "milk_bucket_small", "milk_bucket_large"]);
  const catOfItem = (id, meta) => (TOOL_IDS.has(id) ? "tools" : /^seed_|^sapling_/.test(id) ? "seeds" : "supplies");
  const ANIMAL_ICON = { cow: "🐄", bull: "🐂", goat_doe: "🐐", goat_buck: "🐐", ewe: "🐑", ram: "🐏", hen: "🐔", rooster: "🐓", chick: "🐤" };
  const fmt = (n) => new Intl.NumberFormat("ar-EG").format(Math.round(n));
  function quote(base, v, qty, side) {
    let t = 0, a = v;
    for (let i = 0; i < qty; i++) { const l = Math.min(1.6, Math.max(0.6, 1 + a * 0.01)); t += side === "buy" ? Math.max(1, Math.round(base * l)) : Math.max(1, Math.floor(base * l * 0.5)); a += side === "buy" ? 1 : -1; }
    return t;
  }
  const UI = { el: null, tab: "buy", cat: "animals", cart: new Map(), sel: new Map(), status: "", open: false };
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v); }
    for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
    return e;
  };
  const CSS = `
  #pgst{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:none;font-family:Tahoma,Arial,sans-serif;direction:rtl;color:#fff;-webkit-user-select:none;user-select:none}
  #pgst.on{display:flex;align-items:center;justify-content:center}
  #pgst div.win{position:relative;box-sizing:border-box;width:min(1024px,calc(100vw - 12px));height:min(640px,calc(100vh - 12px));height:min(640px,calc(100dvh - 12px));border:9px solid #0b0c0f;border-radius:24px;overflow:hidden;box-shadow:0 0 0 2px #7d828c,0 0 0 3px #2b2d33,0 14px 40px rgba(0,0,0,.6)}
  #pgst div.win::after{content:"";position:absolute;inset:0;z-index:5;pointer-events:none;border-radius:15px;background:linear-gradient(115deg,rgba(255,255,255,.07) 0%,rgba(255,255,255,.025) 32%,transparent 32.5%)}
  #pgst .win{width:min(1024px,100vw);height:min(640px,100vh);background:#1e1f22;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;box-shadow:0 10px 40px #000a}
  #pgst .top{height:56px;flex:none;background:#17181a;display:flex;align-items:center;justify-content:space-between;padding:0 16px;gap:10px}
  #pgst .top h1{font-size:22px;margin:0;white-space:nowrap}
  #pgst .bal{background:#34363a;border-radius:8px;padding:8px 26px;color:#f5c518;font-weight:700;font-size:17px;white-space:nowrap}
  #pgst .x{background:#c62828;color:#fff;border:0;border-radius:6px;width:52px;height:36px;font-size:20px;font-weight:700;cursor:pointer}
  #pgst .body{flex:1;min-height:0;display:flex}
  #pgst .side{width:200px;flex:none;background:#1b1c1e;padding:14px 10px;display:flex;flex-direction:column;gap:10px;overflow:auto}
  #pgst .cat{background:#34363a;border:0;border-radius:6px;color:#fff;padding:14px 8px;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit}
  #pgst .cat.on{background:#4caf50}
  #pgst .main{flex:1;min-width:0;display:flex;flex-direction:column;background:#232427}
  #pgst .tabs{display:flex;gap:12px;padding:12px 16px;flex:none}
  #pgst .tab{background:#34363a;border:0;border-radius:6px;color:#fff;padding:10px 26px;font-size:16px;font-weight:700;cursor:pointer;font-family:inherit}
  #pgst .tab.on{background:#4caf50}
  #pgst .grid{flex:1;overflow:auto;padding:4px 16px 16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;align-content:start}
  #pgst .card{background:#2d2f33;border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:6px}
  #pgst .img{height:84px;border-radius:6px;background:#43464b;display:flex;align-items:center;justify-content:center;font-size:44px}
  #pgst .nm{font-weight:700;font-size:15px}
  #pgst .ds{font-size:11.5px;color:#b9bcc2;min-height:30px;line-height:1.35}
  #pgst .pr{color:#f5c518;font-weight:700;font-size:15px}
  #pgst .btn{background:#4caf50;color:#fff;border:0;border-radius:6px;padding:9px 6px;font-weight:700;font-size:14px;cursor:pointer;font-family:inherit}
  #pgst .btn:disabled{background:#555;color:#999;cursor:default}
  #pgst .cart{width:262px;flex:none;background:#1b1c1e;padding:12px;display:flex;flex-direction:column;gap:8px;overflow:hidden}
  #pgst .cart h2{margin:0 0 4px;font-size:17px}
  #pgst .lines{flex:1;overflow:auto;display:flex;flex-direction:column;gap:8px}
  #pgst .ln{background:#2d2f33;border-radius:6px;padding:8px;display:flex;gap:8px;align-items:center}
  #pgst .ln .t{width:38px;height:38px;border-radius:5px;background:#43464b;display:flex;align-items:center;justify-content:center;font-size:22px;flex:none}
  #pgst .ln .i{flex:1;min-width:0}.ln .i b{display:block;font-size:13px}.ln .i span{color:#f5c518;font-size:12.5px}
  #pgst .q{display:flex;align-items:center;gap:6px;flex:none}
  #pgst .q button{background:#111;color:#fff;border:0;border-radius:4px;width:26px;height:26px;font-size:16px;cursor:pointer}
  #pgst .tot{border-top:1px solid #444;padding-top:10px;display:flex;justify-content:space-between;font-weight:700;font-size:17px}
  #pgst .tot span{color:#f5c518}
  #pgst .msg{flex:none;padding:7px 16px;font-size:13.5px;background:#2b2d31;color:#cfe8cf;min-height:20px}
  #pgst .msg.bad{color:#ffb4b4}
  #pgst .row{background:#2d2f33;border-radius:8px;padding:10px;display:flex;gap:10px;align-items:center;grid-column:1/-1}
  #pgst .row .i{flex:1}.row .i b{display:block}.row .i small{color:#b9bcc2}
  #pgst .empty{grid-column:1/-1;text-align:center;color:#9a9da3;padding:40px 10px;line-height:1.8}
  #pgst .sbar{display:flex;align-items:center;gap:10px;padding:0 16px 10px;flex:none}
  @media (max-width:720px){
    #pgst .win{width:100vw;height:100vh;border-radius:0}
    #pgst .body{flex-direction:column}
    #pgst .side{width:auto;flex-direction:row;padding:8px;overflow-x:auto}
    #pgst .cat{white-space:nowrap;padding:10px 12px}
    #pgst .cart{width:auto;flex-direction:row;align-items:center;padding:8px 12px;gap:10px}
    #pgst .cart h2,#pgst .cart .lines{display:none}
    #pgst .cart .tot{border:0;padding:0;flex:1;font-size:15px;flex-direction:column;gap:2px}
    #pgst .cart .btn{flex:1;padding:12px!important;font-size:15px!important}
    #pgst .main{min-height:0}
    #pgst .tabs{overflow-x:auto;gap:8px;padding:8px 10px}
    #pgst .tab{padding:10px 16px;white-space:nowrap;font-size:15px}
    #pgst .top h1{font-size:16px}#pgst .bal{padding:6px 12px;font-size:14px}
    #pgst .grid{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}
  }`;
  PG.metaOf = (id) => metaOf(id);
  PG.adultFile = (type) => ADULT_FILE[type];
  // صورة الحيوان المرسومة من مجسمه؛ وإن تعذّر تحميلها يظهر الرمز القديم
  function animalPic(type, size) {
    const img = document.createElement("img");
    img.src = "store_assets/thumbs/" + (type === "chick" ? "chick1" : type) + ".webp?v=53"; img.alt = "";
    img.style.cssText = "width:" + size + ";height:" + size + ";max-width:100%;object-fit:contain";
    img.onerror = () => img.replaceWith(document.createTextNode(ANIMAL_ICON[type] || "🐤"));
    return img;
  }
  function itemPic(id, emoji, size) {
    const img = document.createElement("img");
    img.src = "store_assets/thumbs/" + String(id).replace(/^(meat_\w+)_gun$/, "$1_knife") + ".webp?v=53"; img.alt = "";
    img.style.cssText = "width:" + size + ";height:" + size + ";max-width:100%;object-fit:contain";
    img.onerror = () => img.replaceWith(document.createTextNode(emoji || "📦"));
    return img;
  }
  const HAS_MODEL = new Set(["ammo", "ammo_box", "axe", "butcher_knife", "egg", "egg_basket", "feed_bag", "jerrycan", "meat_beef_knife", "meat_chicken_knife", "meat_cooler", "meat_goat_knife", "meat_sheep_knife", "milk_bucket_large", "milk_bucket_small", "milk_cow", "milk_goat", "pickaxe", "pistol", "pistol_case", "shears", "shovel", "water_tank", "meat_beef_gun", "meat_goat_gun", "meat_sheep_gun", "meat_chicken_gun"]);
  function metaOf(id) { return (PG.data && PG.data.meta && PG.data.meta[id]) || { name: id, icon: "📦", desc: "", base: 1 }; }
  function lineInfo(key) {
    if (key.startsWith("a:")) { const type = key.slice(2), a = PG.data.buy.animals.find((x) => x.type === type); return a ? { name: a.name, icon: animalPic(type, "44px"), unit: a.price, total: (q) => a.price * q } : null; }
    const id = key.slice(2), it = PG.data.buy.items.find((x) => x.id === id), m = metaOf(id);
    return it ? { name: m.name, icon: itemPic(id, m.icon, "44px"), unit: it.price, total: (q) => quote(m.base, it.v, q, "buy") } : null;
  }
  const cartTotal = () => { let t = 0; for (const [k, q] of UI.cart) { const li = lineInfo(k); if (li) t += li.total(q); } return t; };
  function addToCart(key, d) {
    const q = (UI.cart.get(key) || 0) + d;
    if (q <= 0) UI.cart.delete(key); else UI.cart.set(key, Math.min(q, key.startsWith("a:") ? 12 : 99));
    render();
  }
  const rid = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const send = (o) => PG.conn && PG.conn.send(o);

  function renderBuy() {
    const g = h("div", { class: "grid" }), d = PG.data;
    if (UI.cat === "animals") {
      for (const a of d.buy.animals) g.append(h("div", { class: "card" },
        h("div", { class: "img" }, animalPic(a.type, "80px")), h("div", { class: "nm" }, a.name), h("div", { class: "ds" }, a.info),
        h("div", { class: "pr" }, fmt(a.price) + " دينار"), h("button", { class: "btn", onclick: () => addToCart("a:" + a.type, 1) }, "أضف إلى السلة")));
    } else {
      for (const it of d.buy.items) {
        if (!HAS_MODEL.has(it.id)) continue; // لا يُعرض للشراء إلا ما له مجسم وصورة
        if (catOfItem(it.id) !== UI.cat) continue; const m = metaOf(it.id);
        g.append(h("div", { class: "card" }, h("div", { class: "img" }, itemPic(it.id, m.icon, "80px")), h("div", { class: "nm" }, m.name), h("div", { class: "ds" }, m.desc),
          h("div", { class: "pr" }, fmt(it.price) + " دينار"), h("button", { class: "btn", onclick: () => addToCart("i:" + it.id, 1) }, "أضف إلى السلة")));
      }
    }
    return g;
  }
  function cartLines(withControls = true) {
    const box = h("div", { class: "lines" });
    if (!UI.cart.size) box.append(h("div", { class: "empty" }, "السلة فارغة"));
    for (const [k, q] of UI.cart) {
      const li = lineInfo(k); if (!li) continue;
      box.append(h("div", { class: "ln" }, h("div", { class: "t" }, li.icon), h("div", { class: "i" }, h("b", {}, li.name), h("span", {}, fmt(li.total(q)) + " دينار")),
        h("div", { class: "q" }, h("button", { onclick: () => addToCart(k, 1) }, "+"), h("b", {}, String(q)), h("button", { onclick: () => addToCart(k, -1) }, "-"))));
    }
    return box;
  }
  function checkout() {
    if (!UI.cart.size) return;
    const lines = [...UI.cart].map(([k, q]) => k.startsWith("a:") ? { kind: "animal", type: k.slice(2), qty: q } : { kind: "item", id: k.slice(2), qty: q });
    send({ t: "store.checkout", rid: rid(), lines });
  }
  function renderSell() {
    const g = h("div", { class: "grid" }), d = PG.data;
    if (!d.sell.length) { g.append(h("div", { class: "empty" }, "منطقة البيع فارغة.", h("br"), "ضع المنتجات (حليب، صوف، بيض، لحوم) داخل منصة SELL AREA بجانب المتجر لتظهر هنا.")); return g; }
    for (const s of d.sell) {
      const m = metaOf(s.id), cur = UI.sel.get(s.id) || 0;
      const q = Math.min(cur, s.qty);
      g.append(h("div", { class: "row" }, h("div", { class: "t", style: "font-size:34px" }, itemPic(s.id, m.icon, "56px")),
        h("div", { class: "i" }, h("b", {}, m.name), h("small", {}, `الكمية ${fmt(s.qty)} · سعر الوحدة ${fmt(s.unit)} · الإجمالي ${fmt(s.total)} دينار`)),
        h("div", { class: "q" }, h("button", { onclick: () => { UI.sel.set(s.id, Math.min(s.qty, q + 1)); render(); } }, "+"), h("b", {}, String(q)), h("button", { onclick: () => { UI.sel.set(s.id, Math.max(0, q - 1)); render(); } }, "-")),
        h("button", { class: "btn", onclick: () => { UI.sel.set(s.id, q === s.qty ? 0 : s.qty); render(); } }, q === s.qty ? "إلغاء التحديد" : "تحديد الكل"),
        h("button", { class: "btn", style: "background:#555", onclick: () => send({ t: "store.sellRemove", item: s.id, qty: s.qty }) }, "إزالة")));
    }
    return g;
  }
  function sellTotal() { let t = 0; for (const s of PG.data.sell) { const q = Math.min(UI.sel.get(s.id) || 0, s.qty); if (q) t += quote(metaOf(s.id).base, s.v, q, "sell"); } return t; }
  function doSell() {
    const selection = PG.data.sell.map((s) => ({ id: s.id, qty: Math.min(UI.sel.get(s.id) || 0, s.qty) })).filter((x) => x.qty > 0);
    if (!selection.length) return;
    send({ t: "store.sellConfirm", rid: rid(), selection }); UI.sel.clear();
  }
  function renderPickup() {
    const g = h("div", { class: "grid" }), d = PG.data;
    if (!d.pickup.items.length && !d.pickup.animals.length) g.append(h("div", { class: "empty" }, "لا توجد منتجات أو حيوانات غير مستلمة."));
    for (const it of d.pickup.items) {
      const m = metaOf(it.id);
      g.append(h("div", { class: "row" }, h("div", { style: "font-size:34px" }, itemPic(it.id, m.icon, "56px")), h("div", { class: "i" }, h("b", {}, m.name), h("small", {}, `المتاح ${fmt(it.available)} · المستلم ${fmt(it.claimed)} · المتبقي ${fmt(it.remaining)}`)),
        h("button", { class: "btn", onclick: () => send({ t: "store.claim", item: it.id, qty: it.remaining }) }, "استلام"),
        h("button", { class: "btn", onclick: () => send({ t: "store.claim", item: it.id, qty: 1 }) }, "استلام 1")));
    }
    const STAGE_AR = { newborn: "مولود", early: "نمو مبكر", young: "صغير", puberty: "بلوغ", adult: "بالغ" };
    if ((d.pickup.eggs || []).length) g.append(h("div", { class: "row" }, h("div", { style: "font-size:30px" }, "🥚"), h("div", { class: "i" }, h("b", {}, "بيض في الحظيرة: " + d.pickup.eggs.length), h("small", {}, "المس البيضة في الحظيرة (وأنت قريب منها) لتجمعها"))));
    for (const a of d.pickup.animals.filter((x) => x.where !== "farm")) {
      const an = d.buy.animals.find((x) => x.type === a.type), nm = an ? an.name : a.type === "chick" ? "كتكوت" : a.type;
      const pct = Math.min(100, Math.round((a.frac || 0) * 100)), sex = a.sex === "f" ? "أنثى" : a.sex === "m" ? "ذكر" : "جنسه لم يتحدد بعد";
      g.append(h("div", { class: "row" }, h("div", { style: "font-size:34px" }, animalPic(a.type, "56px")), h("div", { class: "i" }, h("b", {}, nm + (a.pregnant ? " 🤰 حامل" : "")),
        h("small", {}, `${STAGE_AR[a.stage] || a.stage} · ${sex} · نمو ${pct}% — في الحظيرة خارج المتجر`), a.hunger === undefined ? null : h("small", { style: "display:block;margin-top:3px;color:" + (Math.min(a.hunger, a.thirst) < L.animalCfg.needs.minHunger || a.health < L.animalCfg.needs.minHealth ? "#ff9d9d" : "#b9e6b0") }, `🌾 الجوع ${a.hunger}% · 💧 العطش ${a.thirst}% · ❤️ الصحة ${a.health}%` + (a.hunger < L.animalCfg.needs.minHunger ? " — جائع" : "") + (a.thirst < L.animalCfg.needs.minThirst ? " — عطشان" : "")))));
    }
    return g;
  }
  function render() {
    if (!UI.el || !PG.data) return;
    const d = PG.data, w = UI.el.querySelector(".win"); w.textContent = "";
    const tab = (id, name) => h("button", { class: "tab" + (UI.tab === id ? " on" : ""), onclick: () => { UI.tab = id; render(); } }, name);
    const main = h("div", { class: "main" }, h("div", { class: "tabs" }, tab("buy", "شراء"), tab("sell", "بيع"), tab("cart", `السلة${UI.cart.size ? " (" + UI.cart.size + ")" : ""}`), tab("pickup", `الاستلام${d.pickup.items.length + d.pickup.animals.length + (d.pickup.eggs || []).length ? " ●" : ""}`)));
    if (UI.tab === "buy") main.append(renderBuy());
    else if (UI.tab === "sell") { main.append(renderSell()); const tot = d.sell.length ? sellTotal() : 0; main.append(h("div", { class: "sbar" }, h("button", { class: "btn", disabled: !tot, onclick: doSell }, "Sell — تأكيد البيع"), h("b", { style: "color:#f5c518" }, tot ? `ستحصل على ${fmt(tot)} دينار` : "حدّد منتجاً للبيع"))); }
    else if (UI.tab === "cart") { const box = h("div", { class: "grid", style: "display:block" }, cartLines()); main.append(box); }
    else main.append(renderPickup());
    const cart = h("div", { class: "cart" }, h("h2", {}, "سلة المشتريات"), cartLines(), h("div", { class: "tot" }, "الإجمالي", h("span", {}, fmt(cartTotal()) + " دينار")),
      h("button", { class: "btn", style: "padding:14px;font-size:17px", disabled: !UI.cart.size || cartTotal() > PG.money, onclick: checkout }, cartTotal() > PG.money ? "الرصيد غير كافٍ" : "تأكيد الشراء"));
    const side = h("div", { class: "side" }, CATS.map((c) => h("button", { class: "cat" + (UI.cat === c.id && UI.tab === "buy" ? " on" : ""), onclick: () => { UI.cat = c.id; UI.tab = "buy"; render(); } }, c.name)));
    w.append(h("div", { class: "top" }, h("h1", {}, "متجر القرية · 54"), h("div", { class: "bal" }, "الرصيد: " + fmt(PG.money) + " دينار"), h("button", { class: "x", onclick: () => PG.close() }, "X")),
      h("div", { class: "body" }, side, main, cart), h("div", { class: "msg" + (UI.bad ? " bad" : "") }, UI.status));
  }
  const keyBlock = (e) => { if (!UI.open) return; if (e.key === "Escape") { PG.close(); } e.stopImmediatePropagation(); e.stopPropagation(); };
  PG.open = function (conn) {
    PG.conn = conn;
    if (!UI.el) {
      document.head.append(h("style", {}, CSS));
      UI.el = h("div", { id: "pgst" }, h("div", { class: "win" })); document.body.append(UI.el);
      window.addEventListener("keydown", keyBlock, true); window.addEventListener("keyup", keyBlock, true);
    }
    UI.open = true; UI.el.classList.add("on"); UI.status = "";
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    send({ t: "store.open" }); render();
  };
  PG.close = function () { UI.open = false; if (UI.el) UI.el.classList.remove("on"); };
  PG.onState = function (l) { PG.money = l.money; PG.inv = l.inv; if (UI.open) render(); if (SP && SP.open) sellRender(); };
  PG.onStore = function (l) {
    if (l.now) PG.clockSkew = l.now - Date.now(); PG.data = l; if (PG.onFarm) { try { PG.onFarm(l); } catch (e) { console.warn("[store] farm objects", e); } } PG.syncAnimals(l.pickup.animals); PG.syncEggs(l.pickup.eggs || []); PG.syncMeat(l.pickup.meat || []); try { PG.syncSell(l.sell); } catch (e) { console.warn("[store] sell objects", e); }
    for (const k of [...UI.cart.keys()]) if (!lineInfo(k)) UI.cart.delete(k);
    if (UI.open) render();
    if (SP && SP.open) sellRender();
  };
  PG.onResult = function (l) {
    if (SP && SP.open) { SP.msg = l.message || ""; sellRender(); }
    if (!UI.open) return;
    UI.status = l.message || ""; UI.bad = !l.ok;
    if (l.ok && /تمت عملية الشراء/.test(l.message)) UI.cart.clear();
    render();
  };

  // ---------- منطقة البيع: مجسمات المنتجات الموضوعة في العالم + لوحة وضع المنتجات ----------
  const SZ = L.sellZone, sellObjs = new Map();   // id -> { grp }
  const ITEM_META = Object.fromEntries(L.items.map(([id, name, kind, base, stack, icon]) => [id, { name, kind, icon }]));
  const KIND_COLOR = { product: 0xc9a14a };
  function emojiSprite(T, icon, qty) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 128; const x = c.getContext("2d");
    x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(0, 0, 256, 128); x.font = "64px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(icon, 70, 66);
    x.fillStyle = "#fff"; x.font = "bold 54px Tahoma, Arial"; x.fillText("×" + qty, 180, 68);
    const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c) })); sp.scale.set(1.6, 0.8, 1); return sp;
  }
  PG.syncSell = function (list) {
    if (!storeRoot || !TH) return;
    const seen = new Set(list.map((e) => e.id));
    for (const [id, o] of sellObjs) if (!seen.has(id)) { storeRoot.remove(o.grp); sellObjs.delete(id); }
    list.forEach((e, i) => {
      const old = sellObjs.get(e.id); if (old && old.qty === e.qty) return; if (old) storeRoot.remove(old.grp);
      const grp = new TH.Group(), col = i % 4, row = Math.floor(i / 4), m = ITEM_META[e.id] || { icon: "📦", kind: "product" };
      grp.position.set(SZ.x0 + 1.6 + col * 2.8, 0.02, SZ.z0 + 1.4 + row * 2.4);
      const crate = new TH.Mesh(new TH.BoxGeometry(0.8, 0.5, 0.8), new TH.MeshLambertMaterial({ color: KIND_COLOR[m.kind] || 0xc9a14a })); crate.position.y = 0.25; grp.add(crate);
      const sp = emojiSprite(TH, m.icon, e.qty); sp.position.y = 1.15; grp.add(sp); storeRoot.add(grp); sellObjs.set(e.id, { grp, qty: e.qty });
    });
  };
  const sellRect = L.derived.sellRect;
  const inSellZone = () => !!(PG.pos && PG.pos.x >= sellRect.x0 && PG.pos.x <= sellRect.x1 && PG.pos.z >= sellRect.z0 && PG.pos.z <= sellRect.z1);
  PG.inSellZone = inSellZone;
  const SELLCSS = `
  #pgst-put{position:fixed;left:50%;bottom:110px;transform:translateX(-50%);z-index:8000;background:#4caf50;color:#fff;border:0;border-radius:10px;padding:12px 22px;font:700 16px Tahoma,Arial;direction:rtl;display:none;box-shadow:0 4px 14px #0008}
  #pgst-sell{position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;font-family:Tahoma,Arial;direction:rtl;color:#fff}
  #pgst-sell.on{display:flex}
  #pgst-sell .box{width:min(520px,96vw);max-height:90vh;overflow:auto;background:#1e1f22;border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:10px}
  #pgst-sell h2{margin:0;font-size:19px;display:flex;justify-content:space-between;align-items:center}
  #pgst-sell .r{background:#2d2f33;border-radius:8px;padding:10px;display:flex;gap:10px;align-items:center}
  #pgst-sell .r .i{flex:1}#pgst-sell small{color:#b9bcc2}
  #pgst-sell button{background:#4caf50;color:#fff;border:0;border-radius:6px;padding:8px 12px;font:700 14px Tahoma,Arial;cursor:pointer}
  #pgst-sell .q button{background:#111;width:28px;height:28px;padding:0}
  #pgst-sell .q{display:flex;align-items:center;gap:6px}
  #pgst-sell .m{color:#cfe8cf;font-size:13px;min-height:18px}`;
  const SP = { open: false, el: null, btn: null, qty: {}, msg: "", css: false };
  const ensureSellCss = () => { if (!SP.css) { document.head.append(h("style", {}, SELLCSS)); SP.css = true; } };
  function sellRender() {
    if (!SP.el) return; const box = SP.el.querySelector(".box"); box.textContent = ""; const inv = PG.inv || {}, area = (PG.data && PG.data.sell) || [];
    const mine = Object.keys(inv).filter((id) => (ITEM_META[id] || {}).kind === "product");
    box.append(h("h2", {}, "وضع المنتجات في منطقة البيع", h("button", { style: "background:#c62828", onclick: () => PG.closeSell() }, "X")));
    if (!mine.length) box.append(h("div", { class: "r" }, "لا تملك منتجات (حليب، صوف، بيض، لحوم) في حقيبتك."));
    for (const id of mine) {
      const m = ITEM_META[id], have = inv[id], n = Math.min(SP.qty[id] || have, have);
      box.append(h("div", { class: "r" }, h("div", { style: "font-size:30px" }, m.icon), h("div", { class: "i" }, h("b", {}, m.name), h("br"), h("small", {}, "في الحقيبة: " + fmt(have))),
        h("div", { class: "q" }, h("button", { onclick: () => { SP.qty[id] = Math.min(have, n + 1); sellRender(); } }, "+"), h("b", {}, String(n)), h("button", { onclick: () => { SP.qty[id] = Math.max(1, n - 1); sellRender(); } }, "-")),
        h("button", { onclick: () => send({ t: "store.sellPut", item: id, qty: n }) }, "ضع")));
    }
    if (area.length) box.append(h("b", {}, "الموجود الآن في منطقة البيع"));
    for (const e of area) { const m = ITEM_META[e.id] || { name: e.id, icon: "📦" }; box.append(h("div", { class: "r" }, h("div", { style: "font-size:26px" }, m.icon), h("div", { class: "i" }, h("b", {}, m.name), h("br"), h("small", {}, "الكمية " + fmt(e.qty))), h("button", { style: "background:#555", onclick: () => send({ t: "store.sellRemove", item: e.id, qty: e.qty }) }, "إرجاع"))); }
    box.append(h("div", { class: "m" }, SP.msg), h("small", {}, "لإتمام البيع افتح الجهاز اللوحي داخل المتجر ثم اختر المنتجات من قسم «بيع»."));
  }
  PG.openSell = function () {
    ensureSellCss(); if (!SP.el) { SP.el = h("div", { id: "pgst-sell" }, h("div", { class: "box" })); document.body.append(SP.el); }
    SP.open = true; SP.el.classList.add("on"); SP.msg = ""; send({ t: "store.sync" }); sellRender();
  };
  PG.closeSell = function () { SP.open = false; if (SP.el) SP.el.classList.remove("on"); };
  setInterval(() => {
    if (!SP.btn) { if (!document.body) return; ensureSellCss(); SP.btn = h("button", { id: "pgst-put", onclick: () => PG.openSell() }, "وضع منتجات في منطقة البيع"); document.body.append(SP.btn); }
    const show = !UI.open && !SP.open && inSellZone(); SP.btn.style.display = show ? "block" : "none";
    if (SP.open && !inSellZone()) PG.closeSell();
  }, 400);

  PG.isOpen = () => UI.open;
})();
