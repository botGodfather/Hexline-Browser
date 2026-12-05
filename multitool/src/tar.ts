// Streams the entries of an (uncompressed) tar archive, line by line, without holding any entry in memory.

class ByteReader {
  private buf: Uint8Array = new Uint8Array(0);
  private done = false;
  constructor(private readonly it: AsyncIterator<Uint8Array>) {}

  /** Up to n bytes (fewer only at the end of the stream). */
  async read(n: number): Promise<Uint8Array> {
    while (this.buf.length < n && !this.done) {
      const { value, done } = await this.it.next();
      if (done) { this.done = true; break; }
      const merged = new Uint8Array(this.buf.length + value.length);
      merged.set(this.buf); merged.set(value, this.buf.length);
      this.buf = merged;
    }
    const out = this.buf.subarray(0, Math.min(n, this.buf.length));
    this.buf = this.buf.subarray(out.length);
    return out;
  }

  /** The next chunk of at most n bytes, without waiting to fill it (for streaming an entry's body). */
  async chunk(n: number): Promise<Uint8Array> {
    if (this.buf.length === 0 && !this.done) {
      const { value, done } = await this.it.next();
      if (done) this.done = true; else this.buf = value;
    }
    const out = this.buf.subarray(0, Math.min(n, this.buf.length));
    this.buf = this.buf.subarray(out.length);
    return out;
  }
}

const text = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, b.indexOf(0) === -1 ? b.length : b.indexOf(0)));

export interface TarEntry { name: string; lines: AsyncIterable<string> }

export async function* tarEntries(stream: ReadableStream<Uint8Array>): AsyncGenerator<TarEntry> {
  const reader = new ByteReader((stream as unknown as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]());
  for (;;) {
    const header = await reader.read(512);
    if (header.length < 512 || header.every((b) => b === 0)) return;
    const prefix = text(header.subarray(257, 263)).startsWith('ustar') ? text(header.subarray(345, 500)) : '';
    const name = (prefix ? `${prefix}/` : '') + text(header.subarray(0, 100));
    const size = parseInt(text(header.subarray(124, 136)).trim() || '0', 8);
    const type = String.fromCharCode(header[156] || 48);
    let remaining = size;
    const body = async function* (): AsyncGenerator<string> {
      const decoder = new TextDecoder();
      let carry = '';
      while (remaining > 0) {
        const part = await reader.chunk(Math.min(remaining, 1 << 16));
        if (part.length === 0) break;
        remaining -= part.length;
        const lines = (carry + decoder.decode(part, { stream: true })).split('\n');
        carry = lines.pop() ?? '';
        for (const l of lines) yield l.replace(/\r$/, '');
      }
      carry += decoder.decode();
      if (carry) yield carry.replace(/\r$/, '');
    };
    if (type === '0' || type === '\0') yield { name, lines: body() };
    // Whatever the consumer didn't read, plus padding to the next 512-byte block.
    while (remaining > 0) { const skipped = await reader.chunk(Math.min(remaining, 1 << 16)); if (!skipped.length) return; remaining -= skipped.length; }
    const pad = (512 - (size % 512)) % 512;
    if (pad) await reader.read(pad);
  }
}
