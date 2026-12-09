import assert from "node:assert/strict";
import { test } from "node:test";

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
};
const { pickedSound, pickSound, removeOwnSound, soundChoices, soundName } = await import("./sound.ts");

test("soundName: a file name without extension, dashes as spaces", () => {
  assert.equal(soundName("fahhhh.mp3"), "fahhhh");
  assert.equal(soundName("nyc-subway_door.chime.wav"), "nyc subway door.chime");
  assert.equal(soundName(".mp3"), "My sound");
});

test("the picked sound falls back to the chime when it is gone", () => {
  assert.equal(pickedSound(), "chime");
  pickSound("marimba");
  assert.equal(pickedSound(), "marimba");
  mem.set("needsYouSounds", JSON.stringify([{ id: "own-a", name: "Meme", data: "data:audio/mpeg;base64,AA==" }]));
  pickSound("own-a");
  assert.equal(pickedSound(), "own-a");
  assert.deepEqual(soundChoices().at(-1), { id: "own-a", name: "Meme", own: true });
  removeOwnSound("own-a");
  assert.equal(pickedSound(), "chime");
  pickSound("nope");
  assert.equal(pickedSound(), "chime");
});
