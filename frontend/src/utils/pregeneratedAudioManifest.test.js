import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  normalizeAudioLookupKey,
  buildManifestIndex,
  getPregeneratedAudioUrl,
  getPregeneratedVideoUrl,
  loadPregeneratedAudioManifest,
  resetPregeneratedAudioManifestForTests,
} from "./pregeneratedAudioManifest";

const SAMPLE_MANIFEST = {
  version: 1,
  engine: "kokoro-82m-local",
  items: {
    be_02: {
      id: "be_02",
      text: "Compare SQL versus NoSQL databases for a high-traffic app. When would you pick each and why?",
      audio: {
        female: {
          url: "/audio/questions/female/be_02.mp3",
          videoUrl: "/audio/questions/female/video/be_02.mp4",
          voice: "af_heart",
          bytes: 42000,
        },
      },
    },
    warm_google: {
      id: "warm_google",
      text: "Hey! I'm from the engineering team here at Google. Quick heads up, I'll be taking some notes as we go, totally normal. Alright, let's get started!",
      audio: {
        female: { url: "/audio/questions/female/warm_google.mp3", voice: "af_heart", bytes: 38000 },
        male: { url: "/audio/questions/male/warm_google.mp3", voice: "am_michael", bytes: 39000 },
      },
    },
  },
};

describe("pregeneratedAudioManifest", () => {
  beforeEach(() => {
    resetPregeneratedAudioManifestForTests();
  });

  it("normalizes punctuation and whitespace consistently", () => {
    expect(normalizeAudioLookupKey("Hey!  I’m from Google.")).toBe("hey i'm from google");
  });

  it("indexes both raw text and respelled TTS text for exact lookup", () => {
    const idx = buildManifestIndex(SAMPLE_MANIFEST);

    expect(
      getPregeneratedAudioUrl(
        "Compare SQL versus NoSQL databases for a high-traffic app. When would you pick each and why?",
        "female",
        idx,
      ),
    ).toBe("/audio/questions/female/be_02.mp3");

    // Respelled form produced by respellForTts() before speakGaplessSequence
    expect(
      getPregeneratedAudioUrl(
        "Compare sequel versus no-sequel databases for a high-traffic app. When would you pick each and why?",
        "female",
        idx,
      ),
    ).toBe("/audio/questions/female/be_02.mp3");
  });

  it("respects gender matching and returns null when a gender voice is not generated", () => {
    const idx = buildManifestIndex(SAMPLE_MANIFEST);
    expect(getPregeneratedAudioUrl(SAMPLE_MANIFEST.items.warm_google.text, "male", idx)).toBe(
      "/audio/questions/male/warm_google.mp3",
    );
    expect(getPregeneratedAudioUrl(SAMPLE_MANIFEST.items.be_02.text, "male", idx)).toBeNull();
    expect(getPregeneratedAudioUrl("Dynamic follow up about Redis TTL", "female", idx)).toBeNull();
  });

  it("loads manifest once and degrades cleanly on network failure", async () => {
    const fetchOk = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => SAMPLE_MANIFEST,
    });
    const idx1 = await loadPregeneratedAudioManifest({ fetchFn: fetchOk });
    const idx2 = await loadPregeneratedAudioManifest({ fetchFn: fetchOk });
    expect(fetchOk).toHaveBeenCalledTimes(1);
    expect(idx1).toBe(idx2);
    expect(getPregeneratedAudioUrl(SAMPLE_MANIFEST.items.warm_google.text, "female")).toBe(
      "/audio/questions/female/warm_google.mp3",
    );

    resetPregeneratedAudioManifestForTests();
    const fetchFail = vi.fn().mockRejectedValue(new Error("offline"));
    const emptyIdx = await loadPregeneratedAudioManifest({ fetchFn: fetchFail });
    expect(emptyIdx.size).toBe(0);
    expect(getPregeneratedAudioUrl(SAMPLE_MANIFEST.items.warm_google.text, "female")).toBeNull();
  });

  it("returns pre-rendered lip-sync video URL when present and null otherwise", () => {
    const idx = buildManifestIndex(SAMPLE_MANIFEST);
    expect(
      getPregeneratedVideoUrl(SAMPLE_MANIFEST.items.be_02.text, "female", idx),
    ).toBe("/audio/questions/female/video/be_02.mp4");
    expect(
      getPregeneratedVideoUrl(
        "Compare sequel versus no-sequel databases for a high-traffic app. When would you pick each and why?",
        "female",
        idx,
      ),
    ).toBe("/audio/questions/female/video/be_02.mp4");
    expect(
      getPregeneratedVideoUrl(SAMPLE_MANIFEST.items.warm_google.text, "female", idx),
    ).toBeNull();
    expect(
      getPregeneratedVideoUrl(SAMPLE_MANIFEST.items.be_02.text, "male", idx),
    ).toBeNull();
  });
});
