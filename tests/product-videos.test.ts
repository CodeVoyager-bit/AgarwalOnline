import { describe, expect, it } from "vitest";
import { galleryItems } from "../src/lib/catalog/photos";
import { VIDEO_NAME, byteRange, videoMime } from "../src/lib/evidence/disk";
import { videoType } from "../src/lib/evidence/image-type";

const clip = { src: "/media/1797000000000-0f1e2d3c-4b5a-4968-8776-655443322110.mp4", poster: "/media/1797000000001-poster" };

describe("a product's gallery: photos first, never opening on a video", () => {
  it("puts the videos after the photos", () => {
    expect(galleryItems(["/a.jpg", "/b.jpg"], [clip]).map((item) => item.kind)).toEqual(["photo", "photo", "video"]);
  });
  it("opens on the placeholder when there are videos but no photo", () => {
    expect(galleryItems([], [clip]).map((item) => item.kind)).toEqual(["none", "video"]);
    expect(galleryItems([], [])).toEqual([]);
  });
});

describe("serving a video in the ranges players ask for", () => {
  it("reads the usual Range headers", () => {
    expect(byteRange(null, 1000)).toBeNull();
    expect(byteRange("bytes=0-", 1000)).toEqual({ start: 0, end: 999 });
    expect(byteRange("bytes=0-1", 1000)).toEqual({ start: 0, end: 1 });
    expect(byteRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
  });
  it("refuses one past the end, and sends the whole file for anything it doesn't read", () => {
    expect(byteRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(byteRange("bytes=5-2", 1000)).toBe("unsatisfiable");
    expect(byteRange("bytes=0-1,5-6", 1000)).toBeNull();
    expect(byteRange("items=0-1", 1000)).toBeNull();
  });
  it("serves only stored video names, as types browsers play", () => {
    expect(VIDEO_NAME.test(clip.src.slice("/media/".length))).toBe(true);
    expect(VIDEO_NAME.test("../../.env")).toBe(false);
    expect(VIDEO_NAME.test("1797000000000-0f1e2d3c-4b5a-4968-8776-655443322110.mp4/../x")).toBe(false);
    expect(videoMime("a.mov")).toBe("video/mp4");
    expect(videoMime("a.webm")).toBe("video/webm");
  });
});

describe("a video upload is what its bytes say", () => {
  const bytes = (text: string, prefix: number[] = []) => new Uint8Array([...prefix, ...[...text].map((c) => c.charCodeAt(0))]);
  it("knows MP4, MOV and WebM by their first bytes", () => {
    expect(videoType(bytes("ftypisom", [0, 0, 0, 0x20]))).toBe("video/mp4");
    expect(videoType(bytes("ftypqt  ", [0, 0, 0, 0x14]))).toBe("video/quicktime");
    expect(videoType(bytes("moov", [0, 0, 0, 8]))).toBe("video/quicktime");
    expect(videoType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0]))).toBe("video/webm");
  });
  it("refuses anything else, such as a page dressed up as a video", () => {
    expect(videoType(bytes("<html><script>"))).toBeNull();
    expect(videoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
    expect(videoType(new Uint8Array())).toBeNull();
  });
});
