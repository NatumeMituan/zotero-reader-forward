import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createUpdatesManifest } from "../scripts/generate-updates.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "src", "manifest.json"), "utf8")
);

test("createUpdatesManifest builds a valid Zotero updates.json payload with matching sha256", () => {
  const fakeXpi = Buffer.from("mock-xpi-binary-content");
  const expectedSha = crypto.createHash("sha256").update(fakeXpi).digest("hex");
  const tag = `v${MANIFEST.version}`;

  const updates = createUpdatesManifest({
    xpiBuffer: fakeXpi,
    manifest: MANIFEST,
    repo: "NatumeMituan/zotero-reader-forward",
    tag
  });

  const addonId = MANIFEST.applications.zotero.id;
  const entries = updates.addons[addonId].updates;
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0], {
    version: MANIFEST.version,
    update_link: `https://github.com/NatumeMituan/zotero-reader-forward/releases/download/${tag}/zotero-reader-forward.xpi`,
    update_hash: `sha256:${expectedSha}`,
    applications: {
      zotero: {
        strict_min_version: MANIFEST.applications.zotero.strict_min_version,
        strict_max_version: MANIFEST.applications.zotero.strict_max_version
      }
    }
  });
});

test("createUpdatesManifest rejects mismatched tag and manifest version", () => {
  assert.throws(
    () =>
      createUpdatesManifest({
        xpiBuffer: Buffer.from("mock-xpi"),
        manifest: MANIFEST,
        repo: "NatumeMituan/zotero-reader-forward",
        tag: "v99.99.99"
      }),
    /does not match manifest version/
  );
});
