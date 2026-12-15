import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, "..");

export function createUpdatesManifest({
  xpiBuffer,
  manifest,
  repo,
  tag,
  assetName = "zotero-reader-forward.xpi"
}) {
  if (!Buffer.isBuffer(xpiBuffer) || xpiBuffer.length === 0) {
    throw new Error("xpiBuffer must be a non-empty Buffer");
  }
  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    throw new Error(`Invalid repo identifier: ${repo}`);
  }
  const expectedTag = `v${manifest.version}`;
  if (tag !== expectedTag) {
    throw new Error(`Tag ${tag} does not match manifest version ${manifest.version}`);
  }

  const zotero = manifest.applications?.zotero;
  if (!zotero?.id || !zotero.strict_min_version || !zotero.strict_max_version) {
    throw new Error("manifest.applications.zotero is missing required fields");
  }

  const sha256 = crypto.createHash("sha256").update(xpiBuffer).digest("hex");

  return {
    addons: {
      [zotero.id]: {
        updates: [
          {
            version: manifest.version,
            update_link: `https://github.com/${repo}/releases/download/${tag}/${assetName}`,
            update_hash: `sha256:${sha256}`,
            applications: {
              zotero: {
                strict_min_version: zotero.strict_min_version,
                strict_max_version: zotero.strict_max_version
              }
            }
          }
        ]
      }
    }
  };
}

export function writeUpdatesManifest({
  manifestPath = path.join(ROOT_DIR, "src", "manifest.json"),
  xpiPath = path.join(ROOT_DIR, "dist", "zotero-reader-forward.xpi"),
  outputPath = path.join(ROOT_DIR, "dist", "updates.json"),
  repo = process.env.GH_REPO || "NatumeMituan/zotero-reader-forward",
  tag = process.env.TAG
} = {}) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const resolvedTag = tag || `v${manifest.version}`;
  const xpiBuffer = fs.readFileSync(xpiPath);
  const updates = createUpdatesManifest({
    xpiBuffer,
    manifest,
    repo,
    tag: resolvedTag,
    assetName: path.basename(xpiPath)
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(updates, null, 2)}\n`, "utf8");
  return { outputPath, updates };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const { outputPath, updates } = writeUpdatesManifest();
  const [addonId] = Object.keys(updates.addons);
  const entry = updates.addons[addonId].updates[0];
  console.log(`Generated ${outputPath} for ${addonId} v${entry.version} (${entry.update_hash})`);
}
