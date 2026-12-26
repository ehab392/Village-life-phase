// إعداد اتصال PostgreSQL مع التحقق من شهادة TLS.
// DATABASE_CA = نص شهادة CA (PEM) لمزوّد خاص. DATABASE_SSL=insecure = تعطيل التحقق صراحةً (للطوارئ فقط).
export function dbConfig(url, env = process.env) {
  const u = new URL(url), mode = u.searchParams.get("sslmode");
  for (const k of ["sslmode", "sslrootcert", "sslcert", "sslkey", "uselibpqcompat"]) u.searchParams.delete(k);   // كي لا تتجاوز إعداد ssl أدناه
  const host = u.hostname;
  let ssl = { rejectUnauthorized: true };
  if (mode === "disable" || ["localhost", "127.0.0.1", "[::1]"].includes(host)) ssl = false;
  else if (env.DATABASE_CA) ssl = { rejectUnauthorized: true, ca: env.DATABASE_CA };
  else if (env.DATABASE_SSL === "insecure" || mode === "no-verify") ssl = { rejectUnauthorized: false };
  else if (!host.includes(".")) ssl = { rejectUnauthorized: false };     // اسم شبكة داخلية خاصة (مثل Render internal) بشهادة ذاتية
  return { connectionString: u.toString(), ssl };
}
