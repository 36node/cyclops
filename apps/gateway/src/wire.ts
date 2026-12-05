/**
 * protobuf 线格式的最小读写：只拆出顶层字段，其余字节原样保留。
 * 网关只改标签，不解析也不重建样本、exemplar、直方图这些内容。
 */

export class WireError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WireError";
  }
}

export const WIRE_VARINT = 0;
export const WIRE_FIXED64 = 1;
export const WIRE_BYTES = 2;
export const WIRE_FIXED32 = 5;

export type Field = {
  number: number;
  wireType: number;
  /** 整个字段的原始字节（含 tag） */
  raw: Uint8Array;
  /** 长度前缀字段的内容；其他类型为空 */
  body: Uint8Array;
};

function readVarint(
  buffer: Uint8Array,
  offset: number
): { value: number; next: number } {
  let value = 0;
  let scale = 1;
  let position = offset;
  for (let index = 0; index < 10; index++) {
    const byte = buffer[position];
    if (byte === undefined) {
      throw new WireError("varint 被截断");
    }
    position += 1;
    value += (byte % 128) * scale;
    if (byte < 128) {
      return { value, next: position };
    }
    scale *= 128;
  }
  throw new WireError("varint 过长");
}

function fieldEnd(buffer: Uint8Array, wireType: number, offset: number) {
  if (wireType === WIRE_VARINT) {
    return { bodyStart: offset, end: readVarint(buffer, offset).next };
  }
  if (wireType === WIRE_FIXED64) {
    return { bodyStart: offset, end: offset + 8 };
  }
  if (wireType === WIRE_FIXED32) {
    return { bodyStart: offset, end: offset + 4 };
  }
  if (wireType === WIRE_BYTES) {
    const length = readVarint(buffer, offset);
    return { bodyStart: length.next, end: length.next + length.value };
  }
  throw new WireError(`不支持的 wire type ${wireType}`);
}

export function readFields(buffer: Uint8Array): Field[] {
  const fields: Field[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    const tag = readVarint(buffer, offset);
    const wireType = tag.value % 8;
    const { bodyStart, end } = fieldEnd(buffer, wireType, tag.next);
    if (end > buffer.length) {
      throw new WireError("字段长度超出消息范围");
    }
    fields.push({
      number: Math.floor(tag.value / 8),
      wireType,
      raw: buffer.subarray(offset, end),
      body:
        wireType === WIRE_BYTES
          ? buffer.subarray(bodyStart, end)
          : buffer.subarray(0, 0),
    });
    offset = end;
  }
  return fields;
}

function varint(value: number): Uint8Array {
  const bytes: number[] = [];
  let rest = value;
  while (rest >= 128) {
    bytes.push((rest % 128) + 128);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
  return Uint8Array.from(bytes);
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** 编码一个长度前缀字段 */
export function bytesField(number: number, body: Uint8Array): Uint8Array {
  return concat([varint(number * 8 + WIRE_BYTES), varint(body.length), body]);
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();

export function decodeText(bytes: Uint8Array): string {
  try {
    return decoder.decode(bytes);
  } catch {
    throw new WireError("字符串不是合法的 UTF-8");
  }
}

export const encodeText = (text: string): Uint8Array => encoder.encode(text);
