#!/usr/bin/env node
/**
 * Prints one resolved setting of a demo scenario for `record.sh`.
 *
 * Usage: scenario-info.mjs <scenario-name> <field>
 * Fields: seed, packageName, gif, artifacts, speed, fps, maxGifBytes, videoName.
 *
 * Scenario paths (`seed`, `gif`, `artifacts`) are relative: the seed lives next
 * to `tools/demo/`, the GIF and artifacts are relative to the checkout root.
 */
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../..');
const [name, field] = process.argv.slice(2);

if (name === undefined || field === undefined) {
  console.error('usage: scenario-info.mjs <scenario-name> <field>');
  process.exit(2);
}

const file = join(here, 'scenarios', `${name}.mjs`);
const scenario = (await import(pathToFileURL(file).href)).default;
const values = {
  seed: resolve(here, scenario.seed),
  packageName: scenario.packageName,
  gif: resolve(root, scenario.gif),
  artifacts: resolve(root, scenario.artifacts),
  speed: String(scenario.speed ?? 3),
  fps: String(scenario.fps ?? 13),
  maxGifBytes: String(scenario.maxGifBytes ?? 6000000),
  maxGifSeconds: String(scenario.maxGifSeconds ?? 20),
  videoName: scenario.videoName ?? 'demo.mp4',
};
const value = values[field];
if (value === undefined) {
  console.error(`scenario ${name} has no field ${field}`);
  process.exit(2);
}
process.stdout.write(`${value}\n`);
