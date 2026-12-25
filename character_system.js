/* =====================================================================
 * Village Life & Survival — نظام الشخصية المعياري + تخصيص الملابس
 * يعتمد على three.js r128 (window.THREE) ولا يحتاج GLTFLoader:
 * يحتوي على قارئ GLB خاص (Skin + Animations) يعمل مع ملفات الحزمة.
 *
 * الواجهة العامة (window.PG_Char):
 *   prepare(menuResult)        يُستدعى بعد القائمة الرئيسية: يحدد مظهر اللاعب ويحمّل الجسم وقطعه
 *   createAvatar(kind, app)    kind = "self" | "remote"  -> كائن {root, update(dt,state,speed), dispose()}
 *   menuButton()               زر "تخصيص الشخصية" للقائمة الرئيسية
 *   openCustomizer()           فتح واجهة التخصيص
 * ===================================================================== */
(function () {
  "use strict";
  if (window.PG_Char) return;

  /* ------------------------------ الإعدادات ------------------------------ */
  const SLOTS = [
    { id: "Shirts", label: "القمصان", required: true, focus: { d: 3.0, y: 1.12 } },
    { id: "Undershirts", label: "الملابس الداخلية", required: false, focus: { d: 3.0, y: 1.12 } },
    { id: "Pants", label: "السراويل", required: true, focus: { d: 3.2, y: 0.68 } },
    { id: "Shoes", label: "الأحذية", required: false, focus: { d: 2.1, y: 0.18 } },
    { id: "Hats", label: "القبعات", required: false, focus: { d: 1.9, y: 1.6 } },
    { id: "Gloves", label: "القفازات", required: false, focus: { d: 2.2, y: 0.95 } },
  ];
  const SLOT_IDS = SLOTS.map((s) => s.id);
  const FULL_FOCUS = { d: 4.3, y: 0.92 };
  const DEFAULT_OUTFIT = {
    Shirts: "Shirt_ShortSleeve_Casual_Blue",
    Undershirts: null,
    Pants: "Pants_Jeans_Blue",
    Shoes: "Shoes_Casual_Brown",
    Hats: null,
    Gloves: null,
  };
  const LS_KEY = "vls_outfit_v1";
  const TOKEN_KEY = "vls_token";
  const NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

  // اسم عربي + لون معاينة لكل قطعة (اللون متوسط خامة القطعة نفسها)
  const SWATCH = {"Hat_Cap_Sport_Blue":"#295caf","Pants_Jeans_Blue":"#3c5e8e","Shirt_ShortSleeve_Casual_RedStripe":"#d38f8a","Hat_Beanie_Gray":"#7a7e84","Shirt_LongSleeve_Casual_GreenPlaid":"#779569","Shirt_Formal_LongSleeve_White":"#f0f0ed","Hat_Cap_Black":"#1f1f1f","Undershirt_Sport_Tank_Gray":"#898e93","Hat_Cap_Baseball_Red":"#b22c2c","Shorts_Casual_Beige":"#ccba93","Shirt_Formal_ShortSleeve_Cream":"#e7dbbf","Undershirt_ShortSleeve_White":"#ebebeb","Pants_Casual_Khaki":"#b7a179","Undershirt_ShortSleeve_Black":"#212121","Hat_Bucket_Beige":"#ccba93","Hat_Beanie_Red_Pom":"#a72e34","Hat_Flat_Brown":"#755c3d","Shorts_Sport_Blue":"#2e5ea7","Shirt_LongSleeve_Casual_BrownPlaid":"#9e7650","Pants_Sport_Gray":"#6c6f75","Undershirt_Sport_Red":"#d39089","Shirt_Formal_LongSleeve_LightBlue":"#a8c7e5","Pants_Work_Olive":"#5c633f","Shirt_ShortSleeve_Casual_Blue":"#3a6da4","Pants_Jeans_Black":"#292b2f","Shirt_LongSleeve_Casual_Gray":"#7c8187","Pants_Work_Brown":"#6a4d32","Undershirt_Inner_Tank_White":"#ededed","Shoes_Casual_Brown":"#795131","Sandals_Brown":"#895933","Shoes_Work_Boot_Tan":"#a67a44","Shoes_Sneaker_Red":"#c13939","Boots_Tall_Brown":"#593921","Shoes_Leather_Black":"#1b1b1d","Shoes_Sneaker_White":"#efefef"};
  const AR = {
    Gloves_Work: "قفازات عمل",
    Shirt_ShortSleeve_Casual_Blue: "قميص قصير أزرق",
    Shirt_ShortSleeve_Casual_RedStripe: "قميص قصير مخطّط أحمر",
    Shirt_LongSleeve_Casual_GreenPlaid: "قميص طويل منقّط أخضر",
    Shirt_LongSleeve_Casual_BrownPlaid: "قميص طويل منقّط بني",
    Shirt_LongSleeve_Casual_Gray: "قميص طويل رمادي",
    Shirt_Formal_LongSleeve_White: "قميص رسمي أبيض",
    Shirt_Formal_LongSleeve_LightBlue: "قميص رسمي سماوي",
    Shirt_Formal_ShortSleeve_Cream: "قميص رسمي قصير كريمي",
    Undershirt_Inner_Tank_White: "فانيلة بيضاء",
    Undershirt_ShortSleeve_Black: "داخلي قصير أسود",
    Undershirt_ShortSleeve_White: "داخلي قصير أبيض",
    Undershirt_Sport_Red: "رياضي أحمر",
    Undershirt_Sport_Tank_Gray: "رياضي رمادي بلا أكمام",
    Pants_Casual_Khaki: "بنطال كاكي",
    Pants_Jeans_Blue: "جينز أزرق",
    Pants_Jeans_Black: "جينز أسود",
    Pants_Sport_Gray: "بنطال رياضي رمادي",
    Shorts_Casual_Beige: "شورت بيج",
    Shorts_Sport_Blue: "شورت رياضي أزرق",
    Pants_Work_Brown: "بنطال عمل بني",
    Pants_Work_Olive: "بنطال عمل زيتي",
    Shoes_Sneaker_White: "حذاء رياضي أبيض",
    Shoes_Sneaker_Red: "حذاء رياضي أحمر",
    Shoes_Casual_Brown: "حذاء كاجوال بني",
    Shoes_Leather_Black: "حذاء جلدي أسود",
    Shoes_Work_Boot_Tan: "حذاء عمل رملي",
    Boots_Tall_Brown: "جزمة طويلة بنية",
    Sandals_Brown: "صندل بني",
    Hat_Cap_Baseball_Red: "كاب أحمر",
    Hat_Cap_Sport_Blue: "كاب رياضي أزرق",
    Hat_Cap_Black: "كاب أسود",
    Hat_Flat_Brown: "قبعة مسطحة بنية",
    Hat_Bucket_Beige: "قبعة باكيت بيج",
    Hat_Beanie_Gray: "طاقية رمادية",
    Hat_Beanie_Red_Pom: "طاقية حمراء بكرة",
  };

  const S = {
    manifest: null, // {items:[...]} + فهرس بالاسم
    bodyT: {}, // lod -> قالب الجسم
    clips: null, // مقاطع الحركات المشتركة
    items: new Map(), // "lod|name" -> Promise<قالب القطعة>
    myOutfit: null,
    ready: false,
    ui: null,
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const T = () => window.THREE;

  /* ------------------------- قراءة GLB (بدون مكتبات) ------------------------- */
  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("ملف GLB غير صالح");
    let off = 12, json = null, bin = null;
    while (off + 8 <= buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), s = off + 8;
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, s, len)));
      else if (type === 0x004e4942) bin = buf.slice(s, s + len);
      off = s + len + ((4 - (len % 4)) % 4);
    }
    if (!json || !bin) throw new Error("GLB ناقص");
    return { json, bin };
  }
  const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function readAcc(g, i) {
    const a = g.json.accessors[i], bv = g.json.bufferViews[a.bufferView];
    const C = COMP[a.componentType], n = NCOMP[a.type], es = C.BYTES_PER_ELEMENT;
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const out = new C(a.count * n);
    if (!bv.byteStride || bv.byteStride === n * es) {
      out.set(new C(g.bin.slice(base, base + a.count * n * es)));
    } else {
      const dv = new DataView(g.bin), get = { 5126: "getFloat32", 5123: "getUint16", 5125: "getUint32", 5121: "getUint8", 5122: "getInt16", 5120: "getInt8" }[a.componentType];
      for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = dv[get](base + k * bv.byteStride + c * es, true);
    }
    return out;
  }
  async function fetchGLB(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("تعذّر تحميل " + url + " (" + r.status + ")");
    return parseGLB(await r.arrayBuffer());
  }

  function decodeImage(g, imageIndex) {
    const im = g.json.images[imageIndex], bv = g.json.bufferViews[im.bufferView];
    const bytes = new Uint8Array(g.bin, bv.byteOffset || 0, bv.byteLength);
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(new Blob([bytes], { type: im.mimeType || "image/png" }));
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        // على الهواتف نصغّر الخامات الأكبر من 1024
        if (!(navigator.maxTouchPoints > 0) || Math.max(img.width, img.height) <= 1024) return res(img);
        const c = document.createElement("canvas"); c.width = c.height = 1024;
        c.getContext("2d").drawImage(img, 0, 0, 1024, 1024); res(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("فشل فك الخامة")); };
      img.src = url;
    });
  }

  /* قالب: هيكل عظمي (اختياري) + قطع هندسية + خامات */
  async function buildTemplate(g, { withRig, jointIndexByName }) {
    const THREE = T(), j = g.json;
    const skin = j.skins[0];
    const jointNames = skin.joints.map((n) => j.nodes[n].name);
    const nodeToJoint = new Map(skin.joints.map((n, i) => [n, i]));
    const tpl = { parts: [], extras: (j.scenes[0] && j.scenes[0].extras) || {} };

    if (withRig) {
      const parentOf = new Map();
      j.nodes.forEach((n, i) => (n.children || []).forEach((c) => parentOf.set(c, i)));
      tpl.joints = skin.joints.map((n) => {
        const nd = j.nodes[n], p = parentOf.get(n);
        return {
          name: nd.name,
          parent: nodeToJoint.has(p) ? nodeToJoint.get(p) : -1,
          t: nd.translation || [0, 0, 0], r: nd.rotation || [0, 0, 0, 1], s: nd.scale || [1, 1, 1],
        };
      });
      const root = j.nodes[0];
      tpl.armature = { t: root.translation || [0, 0, 0], r: root.rotation || [0, 0, 0, 1], s: root.scale || [1, 1, 1] };
      tpl.invBinds = readAcc(g, skin.inverseBindMatrices);
      tpl.jointIndexByName = new Map(jointNames.map((n, i) => [n, i]));
    }
    // تحويل فهارس عظام هذه القطعة إلى فهارس عظام الجسم (بحسب الاسم)
    let remap = null;
    if (jointIndexByName) {
      remap = jointNames.map((n) => {
        const k = jointIndexByName.get(n);
        if (k === undefined) throw new Error("عظمة غير موجودة في الجسم: " + n);
        return k;
      });
    }

    // الخامات
    const texCache = new Map();
    const getTex = async (texIndex) => {
      const src = j.textures[texIndex].source;
      if (!texCache.has(src)) {
        texCache.set(src, decodeImage(g, src).then((img) => {
          const t = new THREE.Texture(img);
          t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true;
          return t;
        }));
      }
      return texCache.get(src);
    };
    const mats = [];
    for (const m of j.materials || []) {
      const pbr = m.pbrMetallicRoughness || {};
      const mat = m.normalTexture
        ? new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0, roughness: pbr.roughnessFactor ?? 0.85 })
        : new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
      if (m.normalTexture) mat.normalMap = await getTex(m.normalTexture.index);
      if (pbr.baseColorFactor) mat.color.setRGB(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2]);
      if (pbr.baseColorTexture) mat.map = await getTex(pbr.baseColorTexture.index);
      mat.skinning = true; // مطلوب في three r128
      mat.name = m.name || "";
      mats.push(mat);
    }

    // الشبكات
    for (const node of j.nodes) {
      if (node.mesh === undefined || node.skin === undefined) continue;
      const mesh = j.meshes[node.mesh], prims = [];
      for (const p of mesh.primitives) {
        const A = p.attributes, geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(readAcc(g, A.POSITION), 3));
        geom.setAttribute("normal", new THREE.BufferAttribute(readAcc(g, A.NORMAL), 3));
        if (A.TEXCOORD_0 !== undefined) geom.setAttribute("uv", new THREE.BufferAttribute(readAcc(g, A.TEXCOORD_0), 2));
        // الجذع: نقلّصه 1.2 سم حتى لا يخترق القميص دون ترك فتحة في الرقبة
        if (mesh.name === "Body_Torso") {
          const P = geom.attributes.position.array.slice(), N = geom.attributes.normal.array;
          for (let i = 0; i < P.length; i++) P[i] -= N[i] * 0.012;
          geom.setAttribute("position", new THREE.BufferAttribute(P, 3));
        }
        // القمصان: ننفخها 9 ملم حتى لا يبرز الجلد عند الكتفين والصدر
        if ((mesh.name || "").startsWith("Shirt_")) {
          const P = geom.attributes.position.array.slice(), N = geom.attributes.normal.array;
          for (let i = 0; i < P.length; i++) P[i] += N[i] * 0.009;
          geom.setAttribute("position", new THREE.BufferAttribute(P, 3));
        }
        // القبعات أضيق من رأس المزارع: نوسّعها حول أعلى الرأس
        if ((mesh.name || "").startsWith("Hat_")) {
          const P = geom.attributes.position.array.slice();
          for (let i = 0; i < P.length; i += 3) { // توسيع متدرّج: ضيق عند الحافة وأوسع عند القمة (كي لا تبدو كالدلو)
            const f = Math.min(1, Math.max(0, (P[i + 1] - 1.66) / 0.09));
            P[i] *= 1.12 + 0.24 * f; P[i + 2] *= P[i + 2] > 0.1 ? 1.2 : 1.15 + 0.24 * f; P[i + 1] = 1.7 + (P[i + 1] - 1.7) * 1.08; }
          geom.setAttribute("position", new THREE.BufferAttribute(P, 3));
        }
        // خامة الجسم مرسوم عليها ملابس خضراء: نلوّن الأطراف والجذع من منطقة جلد اليدين
        if (/^Body_(Arms|Legs|Torso|Feet)$/.test(mesh.name) && geom.attributes.uv) {
          const uv = geom.attributes.uv.array.slice();
          for (let i = 0; i < uv.length; i += 2) { uv[i] = 0.625 + (uv[i] - 0.5) * 0.004; uv[i + 1] = 0.4406 + (uv[i + 1] - 0.5) * 0.004; }
          geom.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        }
        const ji = readAcc(g, A.JOINTS_0), jo = new Uint16Array(ji.length);
        for (let i = 0; i < ji.length; i++) jo[i] = remap ? remap[ji[i]] : ji[i];
        geom.setAttribute("skinIndex", new THREE.BufferAttribute(jo, 4));
        let w = readAcc(g, A.WEIGHTS_0);
        if (!(w instanceof Float32Array)) {
          const d = w instanceof Uint8Array ? 255 : 65535, f = new Float32Array(w.length);
          for (let i = 0; i < w.length; i++) f[i] = w[i] / d;
          w = f;
        }
        geom.setAttribute("skinWeight", new THREE.BufferAttribute(w, 4));
        let idx = readAcc(g, p.indices);
        if (!(idx instanceof Uint16Array) && geom.attributes.position.count < 65536) idx = Uint16Array.from(idx);
        geom.setIndex(new THREE.BufferAttribute(idx, 1));
        prims.push({ geom, mat: mats[p.material || 0] });
      }
      tpl.parts.push({ name: node.name, prims });
    }
    return tpl;
  }

  /* ---------------------- مقاطع الحركات من Character_Rig.glb ---------------------- */
  function cutClip(THREE, clip, name, tEnd) {
    const tracks = clip.tracks.map((tr) => {
      const n = tr.getValueSize(), ts = [], vs = [];
      for (let i = 0; i < tr.times.length; i++) {
        if (tr.times[i] <= tEnd + 1e-4) { ts.push(tr.times[i]); for (let c = 0; c < n; c++) vs.push(tr.values[i * n + c]); }
      }
      return new tr.constructor(tr.name, ts, vs);
    });
    return new THREE.AnimationClip(name, -1, tracks);
  }
  function poseClip(THREE, name, dur, steps, fn) {
    const times = [], per = {};
    for (let i = 0; i <= steps; i++) {
      const t = (dur * i) / steps; times.push(t);
      const p = fn(t);
      for (const b in p) (per[b] = per[b] || []).push(...p[b]);
    }
    const tracks = [], q = new THREE.Quaternion(), e = new THREE.Euler();
    for (const b in per) {
      if (b === "Hips.pos") continue;
      const vals = [];
      for (let i = 0; i <= steps; i++) {
        e.set(per[b][i * 3], per[b][i * 3 + 1], per[b][i * 3 + 2], "XYZ");
        q.setFromEuler(e); vals.push(q.x, q.y, q.z, q.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(b + ".quaternion", times, vals));
    }
    return new THREE.AnimationClip(name, dur, tracks);
  }
  // حركة الحلب (قرفصاء + يدان تتناوبان). غير موجودة في الحزمة، وتُبنى من اتجاهات العظام (دوران الراحة = صفر، +Z للأمام)
  function milkClip(THREE) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize(), DUR = 0.9, N = 12, times = [], per = {};
    const put = (b, q) => (per[b] = per[b] || []).push(q.x, q.y, q.z, q.w);
    const lean = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.38);
    for (let i = 0; i <= N; i++) {
      times.push((DUR * i) / N);
      const wave = Math.sin((i / N) * Math.PI * 2);
      put("Spine", lean);
      for (const [s, x] of [["L", 1], ["R", -1]]) {
        const rest = V(x, 0, 0), down = V(0, -1, 0), w = wave * x * 0.22;
        const up = new THREE.Quaternion().setFromUnitVectors(rest, V(x * 0.22, -0.72 + w * 0.4, 0.66));
        const fore = new THREE.Quaternion().setFromUnitVectors(rest, V(-x * 0.08, -0.3 + w, 0.95));
        put("UpperArm_" + s, lean.clone().invert().multiply(up));
        put("LowerArm_" + s, up.clone().invert().multiply(fore));
        const thigh = new THREE.Quaternion().setFromUnitVectors(down, V(x * 0.28, -0.25, 0.93));
        const shin = new THREE.Quaternion().setFromUnitVectors(down, V(0, -0.97, -0.25));
        put("UpLeg_" + s, thigh);
        put("LowLeg_" + s, thigh.clone().invert().multiply(shin));
        put("Foot_" + s, shin.clone().invert());
      }
    }
    const tracks = Object.keys(per).map((b) => new THREE.QuaternionKeyframeTrack(b + ".quaternion", times, per[b]));
    tracks.push(new THREE.VectorKeyframeTrack("Hips.position", [0, DUR], [0, 0.62, 0, 0, 0.62, 0]));
    return new THREE.AnimationClip("Milk", DUR, tracks);
  }
  // ضربة الفأس: رفع ثم هوي، واتجاه المقبض محسوب في كل إطار (محور القبضة المحلي +Z والنصل -X)
  function chopClip(THREE) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize(), per = {}, times = [0, 0.3, 0.45, 0.8];
    const put = (b, q) => (per[b] = per[b] || []).push(q.x, q.y, q.z, q.w);
    const low = [V(-0.2, -0.8, 0.5), V(0, -0.5, 0.9), V(0, 0.3, 1)], up = [V(-0.4, 0.6, -0.2), V(0, 1, 0), V(0, 0.4, -1)], hit = [V(-0.1, -0.35, 1), V(0.15, -0.15, 1), V(0.1, 0.05, 1)];
    for (const [arm, fore, handle] of [low, up, hit, low]) {
      const blade = V(0, -0.7, 0.7).projectOnPlane(handle).normalize(), x = blade.clone().negate(), y = handle.clone().cross(x);
      const h = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, handle));
      const rest = V(-1, 0, 0), u = new THREE.Quaternion().setFromUnitVectors(rest, arm), f = new THREE.Quaternion().setFromUnitVectors(rest, fore);
      put("UpperArm_R", u); put("LowerArm_R", u.clone().invert().multiply(f)); put("Hand_R", f.clone().invert().multiply(h));
    }
    // الجذع والخصر: التفاف للخلف عند الرفع ثم اندفاع للأمام عند الإصابة (نفس توقيت الذراع)
    for (const [lean, twist] of [[0, 0], [-0.08, -0.22], [0.17, 0.18], [0, 0]]) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, twist, 0, "YXZ"));
      put("Spine", q); put("Spine1", q);
    }
    return new THREE.AnimationClip("Chop", 0.8, Object.keys(per).map((b) => new THREE.QuaternionKeyframeTrack(b + ".quaternion", times, per[b])));
  }
  // الانحناء (ركبتان مثنيتان) واقفاً وأثناء المشي: ارتفاع الحوض يُحسب لتبقى القدم السفلى على الأرض
  function crouchClip(THREE, name, walk) {
    const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize(), DUR = walk ? 0.8 : 1, N = 16, times = [], per = {}, hips = [];
    const X = V(1, 0, 0), rx = (a) => new THREE.Quaternion().setFromAxisAngle(X, a), inv = (q) => q.clone().invert();
    const put = (b, q) => (per[b] = per[b] || []).push(q.x, q.y, q.z, q.w);
    for (let i = 0; i <= N; i++) {
      times.push((DUR * i) / N);
      const ph = (i / N) * Math.PI * 2;
      let y = 0;
      put("Spine", rx(0.36)); put("Head", rx(-0.22));
      for (const [s, x, off] of [["L", 1, 0], ["R", -1, Math.PI]]) {
        const a = 0.9 + (walk ? 0.34 * Math.sin(ph + off) : 0), b = 0.65 + (walk ? 0.45 * Math.max(0, Math.cos(ph + off)) : 0);
        const thigh = rx(-a), shin = rx(b);
        put("UpLeg_" + s, thigh); put("LowLeg_" + s, inv(thigh).multiply(shin)); put("Foot_" + s, inv(shin));
        y = Math.max(y, 0.1 + 0.42 * Math.cos(a) + 0.43 * Math.cos(b));
        const sw = walk ? -0.3 * x * Math.sin(ph) : 0, rest = V(x, 0, 0);
        const up = new THREE.Quaternion().setFromUnitVectors(rest, V(x * 0.2, -1, 0.12 + sw));
        const fore = new THREE.Quaternion().setFromUnitVectors(rest, V(x * 0.06, -0.9, 0.45 + sw));
        put("UpperArm_" + s, inv(rx(0.36)).multiply(up)); put("LowerArm_" + s, inv(up).multiply(fore));
      }
      hips.push(0, y, 0);
    }
    const tracks = Object.keys(per).map((b) => new THREE.QuaternionKeyframeTrack(b + ".quaternion", times, per[b]));
    tracks.push(new THREE.VectorKeyframeTrack("Hips.position", times, hips));
    return new THREE.AnimationClip(name, DUR, tracks);
  }
  function buildClips(g) {
    const THREE = T(), j = g.json, names = j.nodes.map((n) => n.name), out = {};
    for (const an of j.animations || []) {
      const tracks = [];
      for (const ch of an.channels) {
        const s = an.samplers[ch.sampler], times = Array.from(readAcc(g, s.input)), vals = Array.from(readAcc(g, s.output));
        const nm = names[ch.target.node];
        if (ch.target.path === "rotation") tracks.push(new THREE.QuaternionKeyframeTrack(nm + ".quaternion", times, vals));
        else if (ch.target.path === "translation") tracks.push(new THREE.VectorKeyframeTrack(nm + ".position", times, vals));
      }
      out[an.name.replace(/^Test_/, "")] = new THREE.AnimationClip(an.name, -1, tracks);
    }
    for (const k of ["Idle", "Walk", "Run", "Sit", "Bend", "FingersCurl"]) if (!out[k]) throw new Error("حركة ناقصة: " + k);
    const R = {
      Idle: out.Idle, Walk: out.Walk, Run: out.Run,
      Sit: cutClip(THREE, out.Sit, "Sit", 1.0), // وقوف ← جلوس ثم تثبيت
      Bend: cutClip(THREE, out.Bend, "Bend", 1.0), // وقوف ← انحناء ثم تثبيت
      Fingers: cutClip(THREE, out.FingersCurl, "Fingers", 1.0),
    };
    // حركتا القفز والسباحة (غير موجودتين في الحزمة) تُبنيان من نفس عظام الهيكل
    R.Air = poseClip(THREE, "Air", 1, 2, () => ({
      UpperArm_L: [0, 0, 0.55], UpperArm_R: [0, 0, -0.55],
      LowerArm_L: [0, 0, 0], LowerArm_R: [0, 0, 0],
      UpLeg_L: [-0.5, 0, 0], UpLeg_R: [0.3, 0, 0], LowLeg_L: [0.75, 0, 0], LowLeg_R: [0.35, 0, 0],
      Spine: [0.05, 0, 0],
    }));
    R.Swim = poseClip(THREE, "Swim", 1.1, 16, (t) => {
      const w = (t / 1.1) * Math.PI * 2, s = Math.sin(w);
      return {
        UpperArm_L: [-0.35 + 0.8 * s, -1.45, 0], UpperArm_R: [-0.35 - 0.8 * s, 1.45, 0],
        LowerArm_L: [0, 0, 0], LowerArm_R: [0, 0, 0],
        UpLeg_L: [0.35 * s, 0, 0], UpLeg_R: [-0.35 * s, 0, 0],
        LowLeg_L: [0.15 + 0.2 * Math.max(0, -s), 0, 0], LowLeg_R: [0.15 + 0.2 * Math.max(0, s), 0, 0],
        Head: [-0.6, 0, 0],
      };
    });
    R.Milk = milkClip(THREE);
    R.Chop = chopClip(THREE);
    R.Crouch = crouchClip(THREE, "Crouch", false);
    R.CrouchWalk = crouchClip(THREE, "CrouchWalk", true);
    // إطالة خطوة المشي والركض (تدوير الفخذ × 1.35) لتقليل انزلاق القدمين
    for (const name of ["Walk", "Run"]) {
      R[name] = new THREE.AnimationClip(name, R[name].duration, R[name].tracks.map((t) => t.clone())); // نسخة مستقلة
      for (const t of R[name].tracks) {
        if (!/^UpLeg_[LR]\.quaternion$/.test(t.name)) continue;
        const v = (t.values = t.values.slice());
        for (let i = 0; i < v.length; i += 4) {
          const s = v[i + 3] < 0 ? -1 : 1, h = Math.acos(Math.min(1, Math.abs(v[i + 3]))), sn = Math.sin(h);
          if (sn < 1e-6) continue;
          const m = (s * Math.sin(h * 1.35)) / sn;
          v[i] *= m; v[i + 1] *= m; v[i + 2] *= m; v[i + 3] = Math.cos(h * 1.35);
        }
      }
    }
    return R;
  }

  /* ------------------------------- التحميل ------------------------------- */
  function loadManifest() {
    if (!S.manifestP) {
      S.manifestP = (async () => {
        const r = await fetch("Clothing/clothing_manifest.json?v=36");
        if (!r.ok) throw new Error("تعذّر تحميل clothing_manifest.json");
        const m = await r.json();
        m.byName = new Map(m.items.map((it) => [it.name, it]));
        S.manifest = m;
        return m;
      })();
      S.manifestP.catch(() => { S.manifestP = null; });
    }
    return S.manifestP;
  }
  async function loadBody(lod) {
    if (S.bodyT[lod]) return S.bodyT[lod];
    const url = lod === 1 ? "Character/Character_Body_LOD1.glb" : "Character/Character_Body.glb";
    S.bodyT[lod] = fetchGLB(url).then((g) => buildTemplate(g, { withRig: true }));
    try { return await S.bodyT[lod]; } catch (e) { delete S.bodyT[lod]; throw e; }
  }
  async function loadClips() {
    if (!S.clips) {
      S.clips = fetchGLB("Character/Character_Rig.glb").then(buildClips);
      S.clips.catch(() => { S.clips = null; });
    }
    return S.clips;
  }
  function loadItem(name, lod) {
    const key = lod + "|" + name;
    if (!S.items.has(key)) {
      const p = (async () => {
        const man = await loadManifest(), it = man.byName.get(name);
        if (!it) throw new Error("قطعة غير معروفة: " + name);
        const body = await loadBody(0);
        let g;
        if (lod === 1) { try { g = await fetchGLB(it.file.replace(/^Clothing\//, "Clothing/LOD1/")); } catch { g = null; } }
        if (!g) g = await fetchGLB(it.file);
        const tpl = await buildTemplate(g, { jointIndexByName: body.jointIndexByName });
        tpl.slot = it.slot; tpl.name = name;
        tpl.hides = (it.hides_body_parts_optional || tpl.extras.hides_body_parts_optional || []).slice();
        return tpl;
      })();
      p.catch(() => S.items.delete(key));
      S.items.set(key, p);
    }
    return S.items.get(key);
  }

  /* ---------------------------- حفظ المظهر ---------------------------- */
  function sanitizeOutfit(o, strict) {
    if (!o || typeof o !== "object") return null;
    const out = {};
    for (const s of SLOT_IDS) {
      let v = o[s];
      if (typeof v !== "string" || !NAME_RE.test(v)) v = null;
      if (v && S.manifest) { const it = S.manifest.byName.get(v); if (!it || it.slot !== s) v = null; }
      out[s] = v;
    }
    for (const s of SLOTS) if (s.required && !out[s.id]) out[s.id] = DEFAULT_OUTFIT[s.id];
    return out;
  }
  const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
  function loadLocal() {
    try { const o = JSON.parse(localStorage.getItem(LS_KEY)); if (o && o.outfit) return o; } catch {}
    return null;
  }
  function saveLocal(outfit, dirty) { try { localStorage.setItem(LS_KEY, JSON.stringify({ outfit, dirty: !!dirty, ts: Date.now() })); } catch {} }
  async function api(method, url, body) {
    const t = getToken();
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json", ...(t ? { Authorization: "Bearer " + t } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) throw new Error((j && j.message) || "خطأ " + r.status);
    return j;
  }
  async function pushToServer(outfit, user) {
    const a = (user && user.appearance) || {};
    const appearance = { shirt: a.shirt || "#3b6ea5", pants: a.pants || "#4a4033", skin: a.skin || "#d9a77c", outfit };
    if (a.prefs) appearance.prefs = a.prefs;                 // لا تُمسح تفضيلات الإعدادات عند حفظ المظهر
    await api("PATCH", "/api/me", { appearance });
  }
  // القرار: آخر اختيار غير مزامَن (dirty) ← مظهر الحساب ← الحفظ المحلي ← الافتراضي
  async function resolveOutfit(userHint) {
    await loadManifest().catch(() => {});
    const local = loadLocal();
    let user = userHint || null;
    if (!user && getToken()) { try { user = (await api("GET", "/api/me")).user; } catch {} }
    const server = user && user.appearance && user.appearance.outfit;
    let outfit = null, fromLocalDirty = false;
    if (local && (local.dirty || !server)) { outfit = local.outfit; fromLocalDirty = !!local.dirty; }
    else if (server) { outfit = server; saveLocal(sanitizeOutfit(server), false); }
    outfit = sanitizeOutfit(outfit) || { ...DEFAULT_OUTFIT };
    if (user && getToken() && (fromLocalDirty || (local && !server))) {
      try { await pushToServer(outfit, user); saveLocal(outfit, false); } catch {}
    }
    return { outfit, user };
  }
  async function saveOutfit(outfit) {
    saveLocal(outfit, true);
    if (!getToken()) return { synced: false, account: false };
    try {
      let user = null; try { user = (await api("GET", "/api/me")).user; } catch {}
      await pushToServer(outfit, user);
      saveLocal(outfit, false);
      return { synced: true, account: true };
    } catch { return { synced: false, account: true }; }
  }

  /* ------------------------------ الشخصية ------------------------------ */
  const STATE_CLIP = { idle: "Idle", walk: "Walk", run: "Run", sit: "Sit", air: "Air", swim: "Swim", bend: "Crouch", crouchwalk: "CrouchWalk", milk: "Milk" };
  const ONCE = { Sit: true, Bend: true };

  class CharAvatar {
    constructor(lod) {
      const THREE = T(), bt = S.bodyT.resolved[lod] || S.bodyT.resolved[0];
      this.lod = S.bodyT.resolved[lod] ? lod : 0;
      this.root = new THREE.Group(); // موضع اللاعب (القدمان عند y=0، الأمام +Z)
      this.body = new THREE.Group(); // يُدار للسباحة
      this.root.add(this.body);
      const arm = new THREE.Group(); arm.name = "Armature";
      arm.position.fromArray(bt.armature.t); arm.quaternion.fromArray(bt.armature.r); arm.scale.fromArray(bt.armature.s);
      const bones = bt.joints.map((jn) => {
        const b = new THREE.Bone(); b.name = jn.name;
        b.position.fromArray(jn.t); b.quaternion.fromArray(jn.r); b.scale.fromArray(jn.s);
        return b;
      });
      bt.joints.forEach((jn, i) => (jn.parent < 0 ? arm : bones[jn.parent]).add(bones[i]));
      const inv = bones.map((_, i) => new THREE.Matrix4().fromArray(bt.invBinds, i * 16));
      this.skeleton = new THREE.Skeleton(bones, inv);
      this.body.add(arm);
      this.parts = {};
      this.cur = {};
      this.want = {};
      this.disposed = false;
      for (const part of bt.parts) this.parts[part.name] = part.prims.map((p) => this._mesh(p, true));
      // الحركات
      this.mixer = new THREE.AnimationMixer(this.body);
      this.actions = {};
      for (const k of ["Idle", "Walk", "Run", "Sit", "Bend", "Air", "Swim", "Milk", "Chop", "Crouch", "CrouchWalk"]) {
        const a = this.mixer.clipAction(S.clips.resolved[k]);
        if (ONCE[k]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        this.actions[k] = a;
      }
      // وضع اليدين المسترخي: ثني خفيف للأصابع بشكل ثابت
      const f = this.mixer.clipAction(S.clips.resolved.Fingers);
      f.play(); f.time = S.clips.resolved.Fingers.duration; f.paused = true; f.setEffectiveWeight(0.32);
      this.curName = null;
      this.phase = 0;
    }
    // وضعية الذراعين أثناء الحمل: أمام الصدر (صندوق/كيس) أو على الكتفين (جذوع)
    _hold(kind) {
      const THREE = T(), V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
      this._saved = [];
      for (const [side, s] of [["R", -1], ["L", 1]]) {
        const up = this.body.getObjectByName("UpperArm_" + side), low = this.body.getObjectByName("LowerArm_" + side);
        if (!up || !low) continue;
        const rest = V(s, 0, 0);
        const u = new THREE.Quaternion().setFromUnitVectors(rest, kind === "aim" ? V(-s * 0.08, 0.02 + (this.aimUp || 0), 1) : kind === "front" ? V(s * 0.18, -0.85, 0.4) : V(s * 0.7, -0.35, 0.3));
        const f = new THREE.Quaternion().setFromUnitVectors(rest, kind === "aim" ? V(-s * 0.18, 0.1 + (this.aimUp || 0), 1) : kind === "front" ? V(-s * 0.12, 0.05, 1) : V(-s * 0.1, 1, 0.15));
        this._saved.push([up, up.quaternion.clone()], [low, low.quaternion.clone()]);
        up.quaternion.copy(u); low.quaternion.copy(u.clone().invert().multiply(f));
      }
    }
    // اليد اليسرى تلحق بمقبض الفأس تحت اليمنى (حل هندسي لمفصلي الكتف والمرفق في كل إطار)
    _grip() {
      const THREE = T(), B = (n) => this.body.getObjectByName(n);
      const up = B("UpperArm_L"), low = B("LowerArm_L"), hand = B("Hand_L"), right = B("Hand_R");
      if (!up || !low || !hand || !right) return;
      const pos = (o) => o.getWorldPosition(new THREE.Vector3());
      this.root.updateMatrixWorld(true);
      const S = pos(up), E = pos(low), a = S.distanceTo(E), b = E.distanceTo(pos(hand));
      const goal = pos(right); goal.y -= 0.07;
      const dir = goal.sub(S), d = Math.min(a + b - 0.002, Math.max(Math.abs(a - b) + 0.02, dir.length()));
      dir.normalize();
      const pole = new THREE.Vector3(1, -1, 0).applyQuaternion(this.body.getWorldQuaternion(new THREE.Quaternion()));
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const cos = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)));
      const elbow = S.clone().addScaledVector(dir, a * cos).addScaledVector(pole, a * Math.sqrt(1 - cos * cos));
      const aim = (bone, from, to) => {
        const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize()));
        (this._saved || (this._saved = [])).push([bone, bone.quaternion.clone()]);
        bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
        bone.updateMatrixWorld(true);
      };
      aim(up, E.clone().sub(S), elbow.clone().sub(S));
      const E2 = pos(low);
      aim(low, pos(hand).sub(E2), S.clone().addScaledVector(dir, d).sub(E2));
    }
    // المسدس في اليد اليمنى: نضع مقبضه عند الكف
    _placeGun() {
      const THREE = T(), g = this.carryMesh, hand = this.body.getObjectByName("Hand_R");
      if (!g || !hand) return;
      if (!g.userData.grip) {
        const keep = g.position.clone(), rot = this.root.quaternion.clone();
        this.root.quaternion.identity(); g.position.set(0, 0, 0); this.root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3());
        const grip = box.getCenter(new THREE.Vector3()).sub(this.root.getWorldPosition(new THREE.Vector3()));
        grip.y -= size.y * 0.25; grip.z -= size.z * 0.3;
        g.userData.grip = grip; g.position.copy(keep); this.root.quaternion.copy(rot);
      }
      this.root.updateMatrixWorld(true);
      const p = this.root.worldToLocal(hand.getWorldPosition(new THREE.Vector3()));
      p.z += 0.05;
      g.position.copy(p).sub(g.userData.grip);
    }
    _carry(name) {
      if (name === (this.carryName ?? "")) return;
      this.carryName = name;
      if (this.carryMesh) { this.root.remove(this.carryMesh); this.carryMesh = null; }
      const PG = window.PG_Store, def = { pistol: ["weapons/Pistol_Prop", 0.3, -0.3, 0.85, 0.15], meat_cooler: ["tools/ranch_cooler_closed", 0.8, 0, 0.85, 0.5], egg_basket: ["tools/farm_basket", 0.55, 0, 0.85, 0.45], jerrycan: ["tools/jerrycan_20L", 0.5, 0.35, 0.35, 0] }[name];
      if (/^planks\d+$/.test(name) && PG?.T) {   // ألواح مرصوصة على الذراعين
        const g = new PG.T.Group(), mat = new PG.T.MeshLambertMaterial({ color: 0xd9b27a }), geo = new PG.T.BoxGeometry(1.5, 0.04, 0.2);
        for (let i = 0; i < Math.min(8, +name.slice(6)); i++) { const m = new PG.T.Mesh(geo, mat); m.position.set((i % 2) * 0.03, 1.02 + i * 0.048, 0.42); g.add(m); }
        this.root.add((this.carryMesh = g)); return;
      }
      if (name === "crate" && PG?.T) {
        const m = new PG.T.Mesh(new PG.T.BoxGeometry(0.55, 0.4, 0.55), new PG.T.MeshLambertMaterial({ color: 0x9a6a38 }));
        m.position.set(0, 1.0, 0.45); this.root.add((this.carryMesh = m)); return;
      }
      if (!def) return;
      if (!PG?._instantiate || !PG.T) { this.carryName = ""; return; }
      const [file, size, x, y, z] = def;
      PG._instantiate("store_assets/" + file + ".glb", PG.T).then((r) => {
        if (this.carryName !== name || this.carryMesh) return;
        const m = r.scene.clone(true), v = new PG.T.Box3().setFromObject(m).getSize(new PG.T.Vector3()), g = new PG.T.Group();
        m.scale.multiplyScalar(size / Math.max(v.x, v.y, v.z)); g.add(m); g.position.set(x, y, z); this.root.add((this.carryMesh = g));
      }).catch((e) => console.warn(e));
    }
    _logs(list) {
      const key = window.PG_LogMesh ? list.join() : "";
      if (key === (this.logKey ?? "")) return;
      this.logKey = key;
      for (const m of this.logMeshes ?? []) { this.root.remove(m); m.geometry.dispose(); }
      this.logMeshes = (key ? list : []).map((s, i) => { // جذع على كل كتف
        const m = window.PG_LogMesh(Math.min(0.15, 0.11 * s), 1.05);
        m.rotation.x = Math.PI / 2; m.position.set(i ? -0.3 : 0.3, 1.55, 0); this.root.add(m); return m;
      });
    }
    chop(yaw) { this.chopYaw = yaw; this.chopEnd = performance.now() + 800; }
    _axe(on) {
      const PG = window.PG_Store, hand = this.skeleton.bones.find((b) => b.name === "Hand_R");
      if (on && !this.axe && hand && PG && PG._instantiate) {
        const g = (this.axe = new (T().Group)()); hand.add(g);
        PG._instantiate("store_assets/tools/axe.glb", T()).then((r) => {
          const m = r.scene.clone(true), THREE = T(), s = new THREE.Vector3(); hand.getWorldScale(s); g.scale.setScalar(1 / (s.x || 1));
          m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0)));
          m.position.set(-0.08, -0.02, 0.3); g.add(m);
        }).catch((e) => console.warn("[axe]", e));
      }
      if (this.axe) this.axe.visible = on;
    }
    _mesh(p, isBody) {
      const THREE = T(), m = new THREE.SkinnedMesh(p.geom, p.mat);
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = false;
      m.bind(this.skeleton, new THREE.Matrix4());
      this.body.add(m);
      return m;
    }
    setOutfit(outfit) {
      return Promise.all(SLOT_IDS.map((s) => this.setItem(s, outfit ? outfit[s] : null).catch((e) => console.warn("[PG_Char]", e.message))));
    }
    // تبديل قطعة واحدة في خانتها فقط، دون المساس بباقي الخانات
    async setItem(slot, name) {
      name = name || null;
      this.want[slot] = name;
      const cur = this.cur[slot];
      if ((cur && cur.name === name) || (!cur && !name)) return;
      if (!name) { this._remove(slot); this._hide(); return; }
      let tpl;
      try { tpl = await loadItem(name, this.lod); }
      catch (e) { if (this.want[slot] === name) this.want[slot] = cur ? cur.name : null; throw e; }
      if (this.disposed || this.want[slot] !== name) return;
      this._remove(slot);
      const meshes = [];
      for (const part of tpl.parts) for (const p of part.prims) meshes.push(this._mesh(p, false));
      this.cur[slot] = { name, meshes, hides: tpl.hides };
      this._hide();
    }
    _remove(slot) {
      const c = this.cur[slot];
      if (!c) return;
      c.meshes.forEach((m) => this.body.remove(m)); // الهندسة والخامات مشتركة في الذاكرة المؤقتة فلا تُتلف
      delete this.cur[slot];
    }
    _hide() {
      const h = new Set();
      for (const s in this.cur) this.cur[s].hides.forEach((x) => h.add(x));
      if (this.cur.Gloves) h.add("Body_Hands");
      for (const n in this.parts) this.parts[n].forEach((m) => (m.visible = !h.has(n)));
    }
    update(dt, state, speed) {
      // رفع القدمين إلى سطح الطريق/الرصيف المرسوم (عرض فقط)
      const ex = window.PG_Extras;
      if (ex && ex.roadLift && this.root.parent) {
        const w = this.root.getWorldPosition(this._wp || (this._wp = new (T().Vector3)()));
        this.body.position.y = ex.roadLift(w.x, w.z, true);
      }
      if (this.disposed) return;
      // اللاعب نفسه: أثناء الحلب وهو واقف يقرفص ويواجه الحيوان (الحركة نفسها لا تتغيّر)
      const milking = this.milkYaw != null && (state === "idle" || state === "bend");
      if (milking) state = "milk";
      this.body.rotation.y = milking ? this.milkYaw - this.root.rotation.y : 0;
      const item = /\+(pistol|meat_cooler|egg_basket|jerrycan|crate|planks[1-8])$/.exec(state); // ما يحمله لاعب آخر
      if (item) state = state.slice(0, item.index);
      const armed = window.PG_Char.self === this && window.PG_Store?.hand?.() === "pistol";
      this._carry(item?.[1] ?? (armed ? "pistol" : window.PG_Char.self === this && window.PG_BuildCarry ? (typeof window.PG_BuildCarry === "string" ? window.PG_BuildCarry : "crate") : ""));
      const cam = armed && window.PG_Store?.camera;
      if (cam) { const v = cam.getWorldDirection(new (T().Vector3)()); this.body.rotation.y = Math.atan2(v.x, v.z) - this.root.rotation.y; }
      // ميل السلاح مع الكاميرا + ارتداد قصير بعد الإطلاق (للاعب نفسه)
      const kick = armed ? Math.max(0, 1 - (performance.now() - (window.PG_shotAt ?? -1e9)) / 220) : 0;
      this.aimUp = cam ? Math.min(0.45, Math.max(-0.45, cam.getWorldDirection(new (T().Vector3)()).y + 0.15)) + kick * 0.35 : 0;
      const carry = /\+log(\d)$/.exec(state);
      if (carry) state = state.slice(0, carry.index);
      this._logs(window.PG_Char.self === this ? window.PG_Store?.logs ?? [] : Array(+(carry?.[1] ?? 0)).fill(1));
      const PG = window.PG_Store, remote = state.endsWith("+axe"); if (remote) state = state.slice(0, -4);
      this._axe(!this.logKey && (remote || (window.PG_Char.self === this && PG?.hand?.() === "axe")));
      const chopping = this.chopEnd > performance.now();
      if (chopping) this.body.rotation.y = this.chopYaw - this.root.rotation.y;
      const name = chopping || state === "chop" ? "Chop" : STATE_CLIP[state] || "Idle";
      if (name !== this.curName) {
        const next = this.actions[name], prev = this.curName && this.actions[this.curName];
        let frac = 0;
        if (prev && (name === "Walk" || name === "Run") && (this.curName === "Walk" || this.curName === "Run")) frac = prev.time / prev.getClip().duration;
        if (prev) prev.fadeOut(0.18);
        next.reset(); next.enabled = true; next.setEffectiveTimeScale(1); next.setEffectiveWeight(1);
        if (frac) next.time = frac * next.getClip().duration;
        next.fadeIn(0.18).play();
        this.curName = name;
      }
      const a = this.actions[name];
      if (name === "Walk") a.setEffectiveTimeScale(clamp((speed || 0) / 2.32, 0.4, 1.7));
      else if (name === "Run") a.setEffectiveTimeScale(clamp((speed || 0) / 5.17, 0.6, 1.4));
      else if (name === "CrouchWalk") a.setEffectiveTimeScale(clamp((speed || 0) / 1.6, 0.5, 1.4));
      // إعادة وضعية الأذرع الأصلية قبل تحديث الحركة
      if (this._saved) { for (let i = this._saved.length - 1; i >= 0; i--) this._saved[i][0].quaternion.copy(this._saved[i][1]); this._saved = null; }
      this.mixer.update(dt);
      const load = this.logKey ? "shoulder" : this.carryName === "pistol" ? "aim" : this.carryMesh ? "front" : "";
      if (load && !chopping && name !== "Sit" && name !== "Swim" && name !== "Milk") this._hold(load);
      if (load === "aim" && name !== "Sit" && name !== "Swim") { try { this._grip(); this._placeGun(); } catch (e) { console.warn("[aim]", e); } }
      if (chopping) { try { this._grip(); } catch (e) { if (!this._gripErr) { this._gripErr = 1; console.warn("[grip]", e); } } }
      const tgt = state === "swim" ? 1.1 : 0;
      this.body.rotation.x += (tgt - this.body.rotation.x) * Math.min(1, dt * 10);
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      try { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.body); this.skeleton.dispose(); } catch {}
    }
  }

  /* -------------------- التحضير بعد القائمة الرئيسية -------------------- */
  async function ensureAssets() {
    const [b0, b1, clips] = await Promise.all([loadBody(0), loadBody(1).catch(() => null), loadClips(), loadManifest()]);
    S.bodyT.resolved = { 0: b0, 1: b1 };
    S.clips.resolved = clips;
  }
  async function prepare(menuResult) {
    try {
      await ensureAssets();
      const { outfit } = await resolveOutfit(menuResult && menuResult.user);
      S.myOutfit = outfit;
      await Promise.all(SLOT_IDS.filter((s) => outfit[s]).map((s) => loadItem(outfit[s], 0).catch((e) => console.warn("[PG_Char]", e.message))));
      S.ready = true;
    } catch (e) {
      console.error("[PG_Char] تعذّر تحميل الشخصية الجديدة، سيُستخدم المجسّم القديم:", e);
      S.ready = false;
    }
  }
  function createAvatar(kind, app) {
    if (S.ready) {
      try {
        const outfit = kind === "self" ? S.myOutfit : sanitizeOutfit(app && app.outfit) || { ...DEFAULT_OUTFIT };
        const av = new CharAvatar(kind === "self" ? 0 : 1);
        av.setOutfit(outfit);
        if (kind === "self") window.PG_Char.self = av;
        return av;
      } catch (e) { console.error("[PG_Char]", e); }
    }
    const Old = window.PG_OldAvatar, a = app || {};
    return new Old(a.shirt ? parseInt(String(a.shirt).slice(1), 16) : undefined, a.pants ? parseInt(String(a.pants).slice(1), 16) : undefined, a.skin ? parseInt(String(a.skin).slice(1), 16) : undefined);
  }

  /* ----------------------------- واجهة التخصيص ----------------------------- */
  const CSS = `
  .pgc{position:fixed;inset:0;z-index:30;display:grid;grid-template-columns:400px 1fr;background:radial-gradient(circle at 40% 35%,#35563180,#0d140c 75%),#0d140c;color:#f4f1e6;font-family:'Noto Sans Arabic','IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;touch-action:none;user-select:none;-webkit-user-select:none}
  .pgc *{box-sizing:border-box}
  .pgc-stage{position:relative;min-width:0;min-height:0;overflow:hidden}
  .pgc-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:none}
  .pgc-stage canvas:active{cursor:grabbing}
  .pgc-hint{position:absolute;top:max(10px,env(safe-area-inset-top));inset-inline:0;text-align:center;font-size:13px;opacity:.75;pointer-events:none}
  .pgc-view{position:absolute;bottom:14px;inset-inline:0;display:flex;gap:8px;justify-content:center}
  .pgc-view button{font:inherit;font-size:18px;width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(18,28,16,.7);color:#f4f1e6;cursor:pointer}
  .pgc-view button:active{background:rgba(224,176,74,.6)}
  .pgc-panel{order:-1;display:grid;grid-template-columns:128px 1fr;grid-template-rows:auto 1fr auto;min-height:0;background:rgba(18,28,16,.94);border-inline-start:1px solid rgba(224,176,74,.4)}
  .pgc-panel h2{grid-column:1/-1;margin:0;padding:max(12px,env(safe-area-inset-top)) 14px 10px;font-size:19px;color:#e0b04a}
  .pgc-cats{display:flex;flex-direction:column;gap:6px;padding:4px 8px 8px;overflow-y:auto;touch-action:pan-y}
  .pgc-cats button{font:inherit;font-size:14px;padding:12px 8px;border:0;border-radius:10px;background:rgba(255,255,255,.1);color:#f4f1e6;cursor:pointer;text-align:center}
  .pgc-cats button.on{background:#e0b04a;color:#1b1b10;font-weight:bold}
  .pgc-items{display:flex;flex-direction:column;gap:6px;padding:4px 8px 8px;overflow-y:auto;touch-action:pan-y;min-height:0}
  .pgc-item{display:flex;align-items:center;gap:10px;font:inherit;font-size:14px;padding:9px 10px;border:2px solid transparent;border-radius:10px;background:rgba(255,255,255,.08);color:#f4f1e6;cursor:pointer;text-align:start}
  .pgc-item i{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,.35)}
  .pgc-item i.none{background:repeating-linear-gradient(45deg,transparent 0 5px,rgba(255,255,255,.3) 5px 7px)}
  .pgc-item.on{border-color:#e0b04a;background:rgba(224,176,74,.22)}
  .pgc-item.busy{opacity:.55}
  .pgc-foot{grid-column:1/-1;padding:8px 12px max(12px,env(safe-area-inset-bottom));display:grid;gap:8px;border-top:1px solid rgba(255,255,255,.1)}
  .pgc-msg{min-height:18px;font-size:13px;text-align:center}
  .pgc-msg.bad{color:#ff9d8a}.pgc-msg.ok{color:#9be29b}
  .pgc-row{display:flex;gap:8px}
  .pgc-row button,.pgc-ok{font:inherit;font-size:15px;padding:11px 10px;border:0;border-radius:10px;cursor:pointer;flex:1;background:rgba(255,255,255,.14);color:#f4f1e6}
  .pgc-ok{background:#e0b04a;color:#1b1b10;font-weight:bold;width:100%}
  .pgc button:disabled{opacity:.5}
  .pgc-menu-btn{margin:0 0 10px}
  @media (max-width:760px),(max-aspect-ratio:1/1){
    .pgc{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) minmax(0,46%)}
    .pgc-panel{order:0;grid-template-columns:1fr;grid-template-rows:auto auto 1fr auto;border-inline-start:0;border-top:1px solid rgba(224,176,74,.4)}
    .pgc-panel h2{padding:8px 12px 4px;font-size:16px}
    .pgc-cats{flex-direction:row;overflow-x:auto;overflow-y:hidden;touch-action:pan-x;padding:2px 8px 6px}
    .pgc-cats button{flex:none;padding:8px 12px;white-space:nowrap}
    .pgc-items{display:grid;grid-template-columns:repeat(2,1fr);align-content:start}
    .pgc-view{bottom:8px}.pgc-view button{width:40px;height:40px}
    .pgc-foot{padding-top:6px}
  }`;

  async function openCustomizer() {
    if (S.ui) return;
    const THREE = T();
    if (!THREE) { alert("three.js غير محمّل"); return; }
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    if (!document.getElementById("pgc-style")) { const st = el("style"); st.id = "pgc-style"; st.textContent = CSS; document.head.appendChild(st); }

    const root = el("div", "pgc"), stage = el("div", "pgc-stage"), canvas = el("canvas");
    const hint = el("div", "pgc-hint", "اسحب لتدوير الشخصية · عجلة الفأرة أو القرص بإصبعين للتقريب");
    const view = el("div", "pgc-view");
    const vb = (t, title, f) => { const b = el("button", "", t); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.addEventListener("click", f); view.appendChild(b); return b; };
    stage.append(canvas, hint, view);
    const panel = el("aside", "pgc-panel"), cats = el("div", "pgc-cats"), items = el("div", "pgc-items");
    const foot = el("div", "pgc-foot"), msg = el("div", "pgc-msg", "جارٍ التحميل…");
    const bOk = el("button", "pgc-ok", "تأكيد وحفظ"), bReset = el("button", "", "المظهر الافتراضي"), bCancel = el("button", "", "رجوع");
    [bOk, bReset, bCancel].forEach((b) => (b.type = "button"));
    const row = el("div", "pgc-row"); row.append(bReset, bCancel);
    foot.append(msg, bOk, row);
    panel.append(el("h2", "", "تخصيص الشخصية"), cats, items, foot);
    root.append(stage, panel);
    document.body.appendChild(root);

    let renderer, avatar, raf = 0, closed = false, busy = false;
    let onResize = () => {}, onKey = () => {};
    const ui = (S.ui = { root });
    const say = (t, cls) => { msg.textContent = t || ""; msg.className = "pgc-msg" + (cls ? " " + cls : ""); };
    const close = () => {
      if (closed) return; closed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      try { avatar && avatar.dispose(); } catch {}
      try { renderer && (renderer.dispose(), renderer.forceContextLoss && renderer.forceContextLoss()); } catch {}
      root.remove(); S.ui = null;
    };
    bCancel.addEventListener("click", close);
    bOk.disabled = bReset.disabled = true;

    try {
      try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
      catch { say("المتصفح لا يدعم WebGL", "bad"); bCancel.textContent = "إغلاق"; return; }
      renderer.setClearColor(0x000000, 0);
      const [{ outfit }] = await Promise.all([resolveOutfit(), ensureAssets()]);
      if (closed) return;
      const man = S.manifest;
      const sel = { ...outfit };

      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x556644, 0.95));
      const sun = new THREE.DirectionalLight(0xffffff, 0.75); sun.position.set(2.5, 4, 3.5); scene.add(sun);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.75, 0.05, 48), new THREE.MeshLambertMaterial({ color: 0x2d4a2a }));
      disc.position.y = -0.025; scene.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: 0xe0b04a }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
      avatar = new CharAvatar(0); scene.add(avatar.root);
      await avatar.setOutfit(sel);
      if (closed) return;

      // الكاميرا: تدوير الشخصية نفسها وتقريب/إبعاد الكاميرا
      let yaw = 0.35, yawV = 0;
      const foc = { d: FULL_FOCUS.d, y: FULL_FOCUS.y }, tgt = { d: FULL_FOCUS.d, y: FULL_FOCUS.y };
      onResize = () => {
        const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false);
        cam.aspect = w / h; cam.updateProjectionMatrix();
      };
      onKey = (e) => {
        if (e.key === "Escape") close();
        else if (e.key === "ArrowLeft") yaw += 0.2;
        else if (e.key === "ArrowRight") yaw -= 0.2;
      };
      window.addEventListener("resize", onResize); window.addEventListener("keydown", onKey);
      onResize();
      const zoom = (f) => { tgt.d = clamp(tgt.d * f, 1.25, 5.5); };
      vb("↺", "تدوير لليسار", () => (yaw += 0.6)); vb("↻", "تدوير لليمين", () => (yaw -= 0.6));
      vb("＋", "تقريب", () => zoom(0.8)); vb("－", "إبعاد", () => zoom(1.25));
      vb("⛶", "الجسم كاملاً", () => { tgt.d = FULL_FOCUS.d; tgt.y = FULL_FOCUS.y; });
      const ptrs = new Map(); let pinch = 0;
      canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; });
      canvas.addEventListener("pointermove", (e) => {
        const p = ptrs.get(e.pointerId); if (!p) return;
        const dx = e.clientX - p.x; p.x = e.clientX; p.y = e.clientY;
        if (ptrs.size === 1) { yaw += dx * 0.011; yawV = dx * 0.011; }
        else if (ptrs.size === 2) {
          const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch) zoom(pinch / d); pinch = d;
        }
      });
      const up = (e) => { ptrs.delete(e.pointerId); pinch = 0; };
      canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
      canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });

      // القوائم
      let slot = SLOTS[0].id;
      const catBtns = {};
      const itemsOf = (s) => man.items.filter((i) => i.slot === s);
      const renderItems = () => {
        items.replaceChildren();
        const mk = (name, label, color) => {
          const b = el("button", "pgc-item"); b.type = "button";
          const dot = el("i", name ? "" : "none"); if (color) dot.style.background = color;
          b.append(dot, el("span", "", label));
          if ((sel[slot] || null) === name) b.classList.add("on");
          b.addEventListener("click", () => choose(slot, name, b));
          items.appendChild(b); return b;
        };
        if (!SLOTS.find((s) => s.id === slot).required) mk(null, "بدون", null);
        for (const it of itemsOf(slot)) mk(it.name, AR[it.name] || it.name, SWATCH[it.name]);
        items.scrollTop = 0;
      };
      const setSlot = (s) => {
        slot = s;
        for (const k in catBtns) catBtns[k].classList.toggle("on", k === s);
        const f = SLOTS.find((x) => x.id === s).focus; tgt.d = f.d; tgt.y = f.y;
        renderItems();
      };
      for (const s of SLOTS) { const b = el("button", "", s.label); b.type = "button"; b.addEventListener("click", () => setSlot(s.id)); catBtns[s.id] = b; cats.appendChild(b); }

      const choose = async (s, name, btn) => {
        if ((sel[s] || null) === name) return;
        const prev = sel[s] || null;
        sel[s] = name; say("");
        items.querySelectorAll(".pgc-item.on").forEach((x) => x.classList.remove("on"));
        btn.classList.add("on", "busy");
        try { await avatar.setItem(s, name); }
        catch (e) { sel[s] = prev; say("تعذّر تحميل القطعة: " + e.message, "bad"); if (slot === s) renderItems(); return; }
        btn.classList.remove("busy");
      };

      bReset.addEventListener("click", async () => {
        Object.assign(sel, DEFAULT_OUTFIT); say("");
        renderItems();
        await avatar.setOutfit(sel);
        say("أُعيد المظهر الافتراضي — اضغط تأكيد للحفظ", "ok");
      });
      bOk.addEventListener("click", async () => {
        if (busy) return; busy = true; bOk.disabled = bReset.disabled = bCancel.disabled = true;
        say("جارٍ الحفظ…");
        const out = sanitizeOutfit(sel);
        S.myOutfit = out;
        const r = await saveOutfit(out);
        if (r.synced) say("تم حفظ المظهر ✓", "ok");
        else say(r.account ? "حُفظ على هذا الجهاز، وتعذّرت مزامنته مع الحساب الآن (سيُعاد المحاولة عند الدخول)" : "تم حفظ المظهر على هذا الجهاز ✓", "ok");
        setTimeout(close, 900);
      });

      setSlot(SLOTS[0].id);
      say("");
      bOk.disabled = bReset.disabled = false;

      let last = performance.now();
      const loop = (now) => {
        if (closed) return;
        raf = requestAnimationFrame(loop);
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (!ptrs.size) { yaw += yawV; yawV *= 0.9; }
        const k = Math.min(1, dt * 7);
        foc.d += (tgt.d - foc.d) * k; foc.y += (tgt.y - foc.y) * k;
        avatar.update(dt, "idle", 0);
        avatar.root.rotation.y = yaw;
        cam.position.set(0, foc.y + 0.12 * (foc.d / 4), foc.d);
        cam.lookAt(0, foc.y, 0);
        renderer.render(scene, cam);
      };
      raf = requestAnimationFrame(loop);
    } catch (e) {
      console.error("[PG_Char]", e);
      say("تعذّر فتح واجهة التخصيص: " + e.message, "bad");
      bCancel.disabled = false; bCancel.textContent = "إغلاق";
    }
  }

  function menuButton() {
    const b = document.createElement("button");
    b.type = "button"; b.className = "wide pgc-menu-btn"; b.textContent = "تخصيص الشخصية";
    b.addEventListener("click", () => openCustomizer());
    return b;
  }

  window.PG_Char = { prepare, createAvatar, menuButton, openCustomizer, _internals: { parseGLB, readAcc, sanitizeOutfit, DEFAULT_OUTFIT, SLOTS } };
})();
