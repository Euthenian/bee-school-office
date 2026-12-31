import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE_SUFFIX = ".segment.rsc";
const SEGMENTS_SUFFIX = ".segments";

async function collectSegmentDirectories(directory, found = []) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(directory, entry.name);
    if (entry.name.endsWith(SEGMENTS_SUFFIX)) {
      found.push(child);
    } else {
      await collectSegmentDirectories(child, found);
    }
  }
  return found;
}

async function collectSegmentFiles(directory, found = []) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectSegmentFiles(child, found);
    } else if (entry.isFile() && entry.name.endsWith(SOURCE_SUFFIX)) {
      found.push(child);
    }
  }
  return found;
}

export async function expectedRscPayloads({ buildDir, exportDir }) {
  const serverAppDir = path.join(buildDir, "server", "app");
  const segmentDirectories = await collectSegmentDirectories(serverAppDir);
  if (segmentDirectories.length === 0) {
    throw new Error(`No RSC segment directories found in ${serverAppDir}`);
  }

  const expected = [];
  const destinations = new Set();
  for (const segmentDirectory of segmentDirectories) {
    const route = path.relative(serverAppDir, segmentDirectory).slice(0, -SEGMENTS_SUFFIX.length);
    // Next generates this internal route without exporting a matching URL.
    if (route === "_global-error") continue;
    const routeDirectory = route === "index" ? exportDir : path.join(exportDir, route);
    const routeStat = await fs.stat(routeDirectory).catch(() => null);
    if (!routeStat?.isDirectory()) {
      throw new Error(`Missing exported route directory: ${routeDirectory}`);
    }

    for (const source of await collectSegmentFiles(segmentDirectory)) {
      const segmentPath = path.relative(segmentDirectory, source)
        .slice(0, -SOURCE_SUFFIX.length)
        .split(path.sep)
        .join(".");
      const destination = path.join(routeDirectory, `__next.${segmentPath}.txt`);
      if (destinations.has(destination)) {
        throw new Error(`Duplicate RSC payload destination: ${destination}`);
      }
      destinations.add(destination);
      expected.push({ source, destination });
    }
  }

  if (expected.length === 0) {
    throw new Error(`No RSC segment payloads found in ${serverAppDir}`);
  }
  return expected;
}

export async function validateRscPayloads(expected) {
  const failures = [];
  for (const { source, destination } of expected) {
    const sourceBytes = await fs.readFile(source);
    const destinationBytes = await fs.readFile(destination).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!destinationBytes) {
      failures.push(`Missing: ${destination}`);
    } else if (!sourceBytes.equals(destinationBytes)) {
      failures.push(`Content mismatch: ${destination}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`RSC export validation failed (${failures.length} payloads):\n${failures.join("\n")}`);
  }
  return expected.length;
}

export async function normalizeRscExport({ buildDir, exportDir }) {
  const expected = await expectedRscPayloads({ buildDir, exportDir });
  let copied = 0;
  for (const { source, destination } of expected) {
    const sourceBytes = await fs.readFile(source);
    const destinationBytes = await fs.readFile(destination).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!destinationBytes || !sourceBytes.equals(destinationBytes)) {
      await fs.copyFile(source, destination);
      copied++;
    }
  }
  await validateRscPayloads(expected);
  return { expected: expected.length, copied };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const locations = { buildDir: path.join(root, ".next"), exportDir: path.join(root, "out") };
  const checkOnly = process.argv.includes("--check");
  const operation = checkOnly
    ? expectedRscPayloads(locations).then(async (expected) => ({
        expected: await validateRscPayloads(expected), copied: 0
      }))
    : normalizeRscExport(locations);
  operation
    .then(({ expected, copied }) => {
      console.log(`RSC export verified: ${expected} payloads, ${copied} dot-joined files written.`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
