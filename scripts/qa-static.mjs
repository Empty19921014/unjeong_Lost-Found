import { readFileSync, existsSync } from "node:fs";

const html = readFileSync("index.html", "utf8");
const scripts = ["app.js", "backend.js", "notifications.js", "pwa.js"]
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
const idReferences = [...scripts.matchAll(/(?:getElementById\(|\$\()["']#?([^"']+)["']/g)]
  .map((match) => match[1])
  .filter((value) => !/[ .:[\]>+~]/.test(value));
const missingIds = [...new Set(idReferences.filter((id) => !ids.includes(id)))];

const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8"));
const requiredManifestFields = ["name", "short_name", "start_url", "display", "background_color", "theme_color", "icons"];
const missingManifestFields = requiredManifestFields.filter((field) => !manifest[field]);
const missingIcons = (manifest.icons || [])
  .map((icon) => icon.src.replace(/^\//, "public/"))
  .filter((path) => !existsSync(path));

const failures = [
  duplicateIds.length && `중복 HTML id: ${duplicateIds.join(", ")}`,
  missingIds.length && `존재하지 않는 DOM id 참조: ${missingIds.join(", ")}`,
  missingManifestFields.length && `manifest 필수 값 누락: ${missingManifestFields.join(", ")}`,
  missingIcons.length && `manifest 아이콘 파일 누락: ${missingIcons.join(", ")}`,
  !existsSync("public/service-worker.js") && "service-worker.js 누락",
].filter(Boolean);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}

console.log(`정적 QA 통과: HTML id ${ids.length}개, JS DOM 참조 ${idReferences.length}개, PWA 아이콘 ${manifest.icons.length}개`);
