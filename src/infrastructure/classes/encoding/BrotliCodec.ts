import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import type { IContentCodec } from "../../../ports/interfaces/encoding/IContentCodec.js";

/** Brotli (RFC 7932) from node:zlib, tuned for text: an existing algorithm, no new dependency (ADR 0015). */
export class BrotliCodec implements IContentCodec {
  encode(text: string): Uint8Array {
    return brotliCompressSync(Buffer.from(text, "utf8"), {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      },
    });
  }

  decode(bytes: Uint8Array): string {
    return brotliDecompressSync(bytes).toString("utf8");
  }
}
