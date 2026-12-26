// قائمة بيضاء للملفات العامة: ملفات الجذر الخاصة باللعبة ومجلدات الأصول فقط.
import { sep, extname } from "node:path";

const DIRS = new Set(["Character", "Clothing", "houses", "icons", "book_assets", "build_assets", "store_assets", "dealership_assets", "fuel_assets"]);
const EXTS = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg", ".png", ".ico", ".jpg", ".glb", ".webp", ".bin", ".r16"]);

export function isPublicPath(root, file) {
  if (file === root) return true;
  const base = root.endsWith(sep) ? root : root + sep;
  if (!file.startsWith(base)) return false;
  const parts = file.slice(base.length).split(/[\\/]/), name = parts.at(-1);
  if (parts.some((x) => x.startsWith(".") || x === "tests" || x === "node_modules" || x.includes("\0"))) return false;
  if (!EXTS.has(extname(name).toLowerCase())) return false;
  if (parts.length > 1) return DIRS.has(parts[0]);
  return !name.startsWith("_") && !/^package(-lock)?\.json$/i.test(name);
}
