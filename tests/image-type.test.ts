import { describe, expect, it } from "vitest";
import { photoType } from "../src/lib/evidence/image-type";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x24, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);

describe("what an upload really is", () => {
  it("knows a PNG, a JPEG and a WebP by their first bytes", () => {
    expect(photoType(png)).toBe("image/png");
    expect(photoType(jpeg)).toBe("image/jpeg");
    expect(photoType(webp)).toBe("image/webp");
  });
  it("refuses anything else, whatever it is called", () => {
    expect(photoType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"))).toBeNull();
    expect(photoType(Buffer.from("%PDF-1.7"))).toBeNull();
    expect(photoType(Buffer.from("<html><body>hi</body></html>"))).toBeNull();
    // a RIFF file that isn't WebP (a WAV)
    expect(photoType(Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WAVE")]))).toBeNull();
    expect(photoType(new Uint8Array())).toBeNull();
    expect(photoType(png.subarray(0, 4))).toBeNull();
  });
});
