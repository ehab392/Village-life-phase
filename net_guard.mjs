// عنوان العميل وحد المحاولات.
// TRUST_PROXY: "cloudflare" (الافتراضي على Render) أو عدد الوسطاء الموثوقين (0 = بلا وسيط).
export function clientIp(headers, remote, mode = process.env.TRUST_PROXY ?? (process.env.RENDER ? "cloudflare" : "0")) {
  if (mode === "cloudflare") {
    const ip = headers["cf-connecting-ip"];
    if (typeof ip === "string" && ip) return ip.trim();
  } else if (Number(mode) > 0) {
    const chain = String(headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (chain.length >= Number(mode)) return chain[chain.length - Number(mode)];     // من اليمين: ما أضافه وسيطنا
  }
  return remote ?? "unknown";
}

export class RateLimiter {
  hits = new Map();
  constructor(max, windowMs, maxKeys = 5000) { this.max = max; this.windowMs = windowMs; this.maxKeys = maxKeys; }
  recent(key, now) { return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs); }
  full(key, now = Date.now()) { return this.recent(key, now).length >= this.max; }
  allow(key, now = Date.now()) {
    const arr = this.recent(key, now), ok = arr.length < this.max;
    if (ok) arr.push(now);
    this.hits.delete(key); this.hits.set(key, arr);       // الأحدث استخداماً في النهاية
    if (this.hits.size > this.maxKeys) this.prune(now);
    return ok;
  }
  prune(now) {                                            // لا نمسح الكل: المنتهية أولاً ثم الأقدم
    for (const [k, a] of this.hits) if (!a.some((t) => now - t < this.windowMs)) this.hits.delete(k);
    for (const k of this.hits.keys()) { if (this.hits.size <= this.maxKeys * 0.9) break; this.hits.delete(k); }
  }
}
