// 轻量 Protobuf Wire-format 只读解析器

export type ProtoValue = number | Uint8Array;
export type ProtoFields = Map<number, ProtoValue[]>;

function readVarint(buf: Uint8Array, offset: number): [number, number] | null {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length && shift < 70n) {
    const byte = buf[pos++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [Number(result), pos];
    }
    shift += 7n;
  }
  return null;
}

/** 解析二进制 protobuf 为 fieldNumber -> 值列表 */
export function decodeFields(bytes: Uint8Array | null | undefined): ProtoFields {
  const map: ProtoFields = new Map();
  if (!bytes || bytes.length === 0) return map;

  let pos = 0;
  const len = bytes.length;
  while (pos < len) {
    const tagRes = readVarint(bytes, pos);
    if (!tagRes) break;
    const [tag, afterTag] = tagRes;
    pos = afterTag;

    const fieldNum = tag >>> 3;
    const wireType = tag & 0x07;
    if (fieldNum === 0) break;

    let value: ProtoValue;
    if (wireType === 0) {
      const valRes = readVarint(bytes, pos);
      if (!valRes) break;
      value = valRes[0];
      pos = valRes[1];
    } else if (wireType === 1) {
      if (pos + 8 > len) break;
      value = bytes.subarray(pos, pos + 8);
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(bytes, pos);
      if (!lenRes) break;
      const [chunkLen, afterLen] = lenRes;
      if (chunkLen < 0 || afterLen + chunkLen > len) break;
      value = bytes.subarray(afterLen, afterLen + chunkLen);
      pos = afterLen + chunkLen;
    } else if (wireType === 5) {
      if (pos + 4 > len) break;
      value = bytes.subarray(pos, pos + 4);
      pos += 4;
    } else {
      break;
    }

    const list = map.get(fieldNum);
    if (list) list.push(value);
    else map.set(fieldNum, [value]);
  }
  return map;
}

export function getFirstInt(fields: ProtoFields, fieldNum: number, fallback = 0): number {
  const list = fields.get(fieldNum);
  if (!list || list.length === 0) return fallback;
  const v = list[0];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function getFirstBytes(fields: ProtoFields, fieldNum: number): Uint8Array | null {
  const list = fields.get(fieldNum);
  if (!list || list.length === 0) return null;
  const v = list[0];
  return v instanceof Uint8Array ? v : null;
}

export function getNested(fields: ProtoFields, fieldNum: number): ProtoFields {
  const raw = getFirstBytes(fields, fieldNum);
  return raw ? decodeFields(raw) : new Map();
}

export function getBytesList(fields: ProtoFields, fieldNum: number): Uint8Array[] {
  const list = fields.get(fieldNum);
  if (!list) return [];
  return list.filter((v): v is Uint8Array => v instanceof Uint8Array);
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: false });

export function getString(fields: ProtoFields, fieldNum: number): string {
  const raw = getFirstBytes(fields, fieldNum);
  return raw ? UTF8_DECODER.decode(raw) : '';
}

/** 解析 google.protobuf.Duration / Timestamp 为毫秒 */
export function getDurationMs(fields: ProtoFields, fieldNum: number): number | null {
  const raw = getFirstBytes(fields, fieldNum);
  if (!raw) return null;
  const sub = decodeFields(raw);
  const seconds = getFirstInt(sub, 1, 0);
  const nanos = getFirstInt(sub, 2, 0);
  if (seconds === 0 && nanos === 0) return null;
  return seconds * 1000 + nanos / 1_000_000;
}

/** 解析 packed 或 repeated varint 整数列表 */
export function getIntList(fields: ProtoFields, fieldNum: number): number[] {
  const list = fields.get(fieldNum);
  if (!list) return [];
  const out: number[] = [];
  for (const item of list) {
    if (typeof item === 'number') {
      out.push(item);
    } else if (item instanceof Uint8Array) {
      let pos = 0;
      while (pos < item.length) {
        const res = readVarint(item, pos);
        if (!res) break;
        out.push(res[0]);
        pos = res[1];
      }
    }
  }
  return out;
}
