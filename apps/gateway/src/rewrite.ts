import {
  bytesField,
  concat,
  decodeText,
  encodeText,
  type Field,
  readFields,
  WIRE_BYTES,
  WireError,
} from "./wire";

/** 标识数据来自哪个环境的标签。由网关按 agent 身份写入，采集端填什么都会被覆盖 */
export const ENV_LABEL = "cluster";

const isBytes = (field: Field, number: number) =>
  field.number === number && field.wireType === WIRE_BYTES;

// ─── Prometheus remote write（prometheus.WriteRequest，v1）─────────────────────

function labelName(label: Uint8Array): string {
  const name = readFields(label).find((field) => isBytes(field, 1));
  return name ? decodeText(name.body) : "";
}

function envLabel(envId: string): Uint8Array {
  return bytesField(
    1,
    concat([
      bytesField(1, encodeText(ENV_LABEL)),
      bytesField(2, encodeText(envId)),
    ])
  );
}

/** 一条时间序列：去掉已有的环境标签，按名字顺序插入网关的（规范要求标签有序且不重复） */
function rewriteSeries(series: Uint8Array, envId: string): Uint8Array {
  const labels: Uint8Array[] = [];
  const rest: Uint8Array[] = [];
  let inserted = false;
  for (const field of readFields(series)) {
    if (!isBytes(field, 1)) {
      rest.push(field.raw);
      continue;
    }
    const name = labelName(field.body);
    if (name === ENV_LABEL) {
      continue;
    }
    if (!inserted && name > ENV_LABEL) {
      labels.push(envLabel(envId));
      inserted = true;
    }
    labels.push(field.raw);
  }
  if (!inserted) {
    labels.push(envLabel(envId));
  }
  return concat([...labels, ...rest]);
}

/** 改写 remote write 请求体（已解压的 protobuf），返回新的请求体 */
export function rewriteRemoteWrite(
  body: Uint8Array,
  envId: string
): Uint8Array {
  return concat(
    readFields(body).map((field) =>
      isBytes(field, 1)
        ? bytesField(1, rewriteSeries(field.body, envId))
        : field.raw
    )
  );
}

// ─── Loki push（logproto.PushRequest）─────────────────────────────────────────

const LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*/;

/** 跳过空白，返回下一个非空白字符的位置 */
function skipSpaces(text: string, from: number): number {
  let position = from;
  while (text[position] === " ") {
    position += 1;
  }
  return position;
}

/** 从开头的引号扫到配对的引号，返回结束位置（引号之后） */
function quotedEnd(text: string, start: number): number {
  if (text[start] !== '"') {
    throw new WireError("标签值缺少引号");
  }
  let position = start + 1;
  while (position < text.length) {
    if (text[position] === "\\") {
      position += 2;
      continue;
    }
    if (text[position] === '"') {
      return position + 1;
    }
    position += 1;
  }
  throw new WireError("标签值的引号没有闭合");
}

/** 解析 `{a="b", c="d"}`，值保留原始的带引号写法 */
function parseStreamLabels(text: string): [name: string, quoted: string][] {
  const source = text.trim();
  if (!(source.startsWith("{") && source.endsWith("}"))) {
    throw new WireError("日志流的标签不是 {…} 形式");
  }
  const pairs: [string, string][] = [];
  const end = source.length - 1;
  let position = skipSpaces(source, 1);
  while (position < end) {
    const name = LABEL_NAME.exec(source.slice(position))?.[0];
    if (!name) {
      throw new WireError("标签名不合法");
    }
    position = skipSpaces(source, position + name.length);
    if (source[position] !== "=") {
      throw new WireError("标签缺少 =");
    }
    position = skipSpaces(source, position + 1);
    const valueEnd = quotedEnd(source, position);
    if (valueEnd > end) {
      throw new WireError("标签值的引号没有闭合");
    }
    pairs.push([name, source.slice(position, valueEnd)]);
    position = skipSpaces(source, valueEnd);
    if (source[position] === ",") {
      position = skipSpaces(source, position + 1);
    } else if (position !== end) {
      throw new WireError("标签之间缺少逗号");
    }
  }
  return pairs;
}

export function rewriteStreamLabels(text: string, envId: string): string {
  const pairs = parseStreamLabels(text).filter(([name]) => name !== ENV_LABEL);
  pairs.push([ENV_LABEL, JSON.stringify(envId)]);
  pairs.sort(([left], [right]) => {
    if (left === right) {
      return 0;
    }
    return left < right ? -1 : 1;
  });
  return `{${pairs.map(([name, value]) => `${name}=${value}`).join(", ")}}`;
}

/** 一个日志流：改写标签串，去掉按旧标签算出的 hash，日志条目原样保留 */
function rewriteStream(stream: Uint8Array, envId: string): Uint8Array {
  const parts: Uint8Array[] = [];
  let labels = "{}";
  for (const field of readFields(stream)) {
    if (isBytes(field, 1)) {
      labels = decodeText(field.body);
    } else if (field.number !== 3) {
      parts.push(field.raw);
    }
  }
  return concat([
    bytesField(1, encodeText(rewriteStreamLabels(labels, envId))),
    ...parts,
  ]);
}

/** 改写 Loki push 请求体（已解压的 protobuf），返回新的请求体 */
export function rewriteLokiPush(body: Uint8Array, envId: string): Uint8Array {
  return concat(
    readFields(body).map((field) =>
      isBytes(field, 1)
        ? bytesField(1, rewriteStream(field.body, envId))
        : field.raw
    )
  );
}
