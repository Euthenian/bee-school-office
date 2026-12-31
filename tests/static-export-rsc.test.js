import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  expectedRscPayloads,
  normalizeRscExport,
  validateRscPayloads
} from "../scripts/normalize-static-export-rsc.mjs";

const scriptPath = fileURLToPath(new URL("../scripts/normalize-static-export-rsc.mjs", import.meta.url));

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "bee-rsc-export-test-"));
  t.after(async () => {
    const tempRoot = path.resolve(os.tmpdir()) + path.sep;
    assert.ok(path.resolve(root).startsWith(tempRoot));
    assert.ok(path.basename(root).startsWith("bee-rsc-export-test-"));
    await fs.rm(root, { recursive: true, force: true });
  });

  const buildDir = path.join(root, ".next");
  const exportDir = path.join(root, "out");
  const write = async (relativePath, content) => {
    const filename = path.join(root, relativePath);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await fs.writeFile(filename, content);
    return filename;
  };

  const nested = await write(
    "out/students/__next.!KGFwcCk/students/__PAGE__.txt", "student payload"
  );
  await write(
    ".next/server/app/students.segments/!KGFwcCk/students/__PAGE__.segment.rsc",
    "student payload"
  );
  await write(".next/server/app/students.segments/_full.segment.rsc", "full payload");
  await write("out/students/__next._full.txt", "full payload");
  await write(
    ".next/server/app/students/edit.segments/!KGFwcCk/students/edit/__PAGE__.segment.rsc",
    "edit payload"
  );
  await write("out/students/edit/index.html", "edit page");
  await write(".next/server/app/index.segments/__PAGE__.segment.rsc", "home payload");
  await write(".next/server/app/_global-error.segments/__PAGE__.segment.rsc", "internal only");

  return { root, buildDir, exportDir, nested };
}

test("normalizes all exported RSC payloads without changing nested originals", async (t) => {
  const locations = await fixture(t);
  const first = await normalizeRscExport(locations);
  assert.deepEqual(first, { expected: 4, copied: 3 });
  assert.equal(
    await fs.readFile(path.join(locations.exportDir, "students/__next.!KGFwcCk.students.__PAGE__.txt"), "utf8"),
    "student payload"
  );
  assert.equal(
    await fs.readFile(path.join(locations.exportDir, "students/edit/__next.!KGFwcCk.students.edit.__PAGE__.txt"), "utf8"),
    "edit payload"
  );
  assert.equal(await fs.readFile(path.join(locations.exportDir, "__next.__PAGE__.txt"), "utf8"), "home payload");
  assert.equal(await fs.readFile(locations.nested, "utf8"), "student payload");
  assert.deepEqual(await normalizeRscExport(locations), { expected: 4, copied: 0 });
  assert.equal(await validateRscPayloads(await expectedRscPayloads(locations)), 4);
});

test("validation rejects missing and changed payloads and the check command exits nonzero", async (t) => {
  const locations = await fixture(t);
  await normalizeRscExport(locations);
  const flat = path.join(locations.exportDir, "students/__next.!KGFwcCk.students.__PAGE__.txt");
  await fs.rm(flat);
  await assert.rejects(validateRscPayloads(await expectedRscPayloads(locations)), /Missing:/);
  const missingCheck = spawnSync(process.execPath, [scriptPath, "--check"], {
    cwd: locations.root, encoding: "utf8"
  });
  assert.notEqual(missingCheck.status, 0);
  assert.match(missingCheck.stderr, /Missing:/);

  await fs.writeFile(flat, "wrong payload");
  await assert.rejects(validateRscPayloads(await expectedRscPayloads(locations)), /Content mismatch:/);
  const mismatchCheck = spawnSync(process.execPath, [scriptPath, "--check"], {
    cwd: locations.root, encoding: "utf8"
  });
  assert.notEqual(mismatchCheck.status, 0);
  assert.match(mismatchCheck.stderr, /Content mismatch:/);
});

test("missing exported routes stop normalization", async (t) => {
  const locations = await fixture(t);
  await fs.rm(path.join(locations.exportDir, "students/edit"), { recursive: true });
  await assert.rejects(normalizeRscExport(locations), /Missing exported route directory:/);
});
