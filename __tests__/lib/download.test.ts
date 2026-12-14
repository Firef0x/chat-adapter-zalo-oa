import { NetworkError, ValidationError } from "@chat-adapter/shared";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DOWNLOAD_HOSTS,
  downloadAttachment,
  validateAttachmentUrl,
} from "../../src/lib/download.js";

const URL_OK = "https://f6.photo.talk.zdn.vn/9c2db3ccc0a223fc7ab3.jpg";

function streamOf(...sizes: number[]) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of sizes) {
        controller.enqueue(new Uint8Array(size).fill(7));
      }
      controller.close();
    },
    cancel,
  });
  return { body, cancel };
}

describe("validateAttachmentUrl", () => {
  it.each([
    "https://zalo.me/a",
    "https://f6.photo.talk.zdn.vn/a.jpg",
    "https://stc-zaloprofile.zdn.vn/a",
    "https://s120-ava-talk.zadn.vn/a",
    "https://cdn.zaloapp.com/a",
    "https://CDN.ZALO.ME/a",
  ])("accepts the Zalo media URL %s", (url) => {
    expect(validateAttachmentUrl(url).protocol).toBe("https:");
  });

  it("upgrades a plain-HTTP link to an allowed host, as Zalo's own examples use", () => {
    expect(validateAttachmentUrl("http://f6.photo.talk.zdn.vn/a.jpg").toString()).toBe(
      "https://f6.photo.talk.zdn.vn/a.jpg",
    );
  });

  it.each([
    ["an internal address", "https://169.254.169.254/latest/meta-data"],
    ["localhost", "http://localhost:8080/admin"],
    ["another site", "https://example.com/a.jpg"],
    // The allowed name must end the hostname at a label boundary.
    ["a lookalike suffix", "https://evilzalo.me/a"],
    ["an allowed name as a prefix", "https://zalo.me.evil.example/a"],
    ["credentials in the URL", "https://user:pass@zalo.me/a"],
    ["an explicit port", "https://zalo.me:8443/a"],
    ["a file URL", "file:///etc/passwd"],
    ["a data URL", "data:text/plain,hi"],
    ["something that is not a URL", "not a url"],
  ])("refuses %s", (_label, url) => {
    expect(() => validateAttachmentUrl(url)).toThrow(ValidationError);
  });

  it("uses the host's own list in place of the default", () => {
    expect(validateAttachmentUrl("https://media.example.net/a", ["example.net"]).hostname).toBe(
      "media.example.net",
    );
    // Replaced, not extended.
    expect(() => validateAttachmentUrl("https://zalo.me/a", ["example.net"])).toThrow(
      ValidationError,
    );
    // A blank entry must not match every host by way of an empty suffix.
    expect(() => validateAttachmentUrl("https://example.com/a", ["", " ", "."])).toThrow(
      ValidationError,
    );
  });

  it("covers the four Zalo media domains by default", () => {
    expect(DEFAULT_DOWNLOAD_HOSTS).toEqual(["zalo.me", "zaloapp.com", "zadn.vn", "zdn.vn"]);
  });
});

describe("downloadAttachment", () => {
  it("returns the body and refuses to follow redirects", async () => {
    const { body } = streamOf(2, 3);
    const fetchImpl = vi.fn(async () => new Response(body));
    const bytes = await downloadAttachment(URL_OK, fetchImpl as never, 10);
    expect(bytes).toEqual(Buffer.alloc(5, 7));
    expect(fetchImpl).toHaveBeenCalledWith(URL_OK, { redirect: "error" });
  });

  it("does not fetch a URL it refuses", async () => {
    const fetchImpl = vi.fn();
    await expect(
      downloadAttachment("https://example.com/a", fetchImpl as never, 10),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("refuses a declared size over the cap without reading the body", async () => {
    const { body, cancel } = streamOf(1);
    const fetchImpl = vi.fn(
      async () => new Response(body, { headers: { "content-length": "11" } }),
    );
    await expect(downloadAttachment(URL_OK, fetchImpl as never, 10)).rejects.toThrow(
      /maxDownloadBytes/,
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("stops reading an undeclared body the moment it passes the cap", async () => {
    // Buffering the whole body first would hold all of it in memory before
    // its size was ever compared.
    let pulled = 0;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled += 1;
          controller.enqueue(new Uint8Array(6));
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    const fetchImpl = vi.fn(async () => new Response(body));
    await expect(downloadAttachment(URL_OK, fetchImpl as never, 10)).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(pulled).toBe(2);
  });

  it("accepts a body of exactly the cap", async () => {
    const { body } = streamOf(10);
    const fetchImpl = vi.fn(async () => new Response(body));
    await expect(downloadAttachment(URL_OK, fetchImpl as never, 10)).resolves.toHaveLength(10);
  });

  it("reports a transport failure with its cause", async () => {
    const cause = new Error("socket hang up");
    const fetchImpl = vi.fn(async () => {
      throw cause;
    });
    const error = await downloadAttachment(URL_OK, fetchImpl as never, 10).catch((e) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).originalError).toBe(cause);
  });

  it("reports an error status and a missing body as NetworkErrors", async () => {
    const gone = vi.fn(async () => new Response(null, { status: 404 }));
    await expect(downloadAttachment(URL_OK, gone as never, 10)).rejects.toThrow(/HTTP 404/);

    const empty = vi.fn(async () => ({ ok: true, status: 200, body: null }) as never);
    await expect(downloadAttachment(URL_OK, empty as never, 10)).rejects.toThrow(
      /no readable body/,
    );
  });
});
