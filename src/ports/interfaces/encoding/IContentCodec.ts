/** Turns text into compact bytes for storage and back, exactly. */
export interface IContentCodec {
  encode(text: string): Uint8Array;
  decode(bytes: Uint8Array): string;
}
