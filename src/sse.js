/**
 * Parse a server-sent-event stream (a web ReadableStream of Uint8Array, as
 * returned by fetch().body) into `{ event, data }` records. Events are split on
 * the blank-line boundary; `\r` is stripped so CRLF streams parse the same.
 */
export async function* readSSE(body) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true }).replace(/\r/g, '');
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      yield parseEvent(raw);
    }
  }
  if (buf.trim()) yield parseEvent(buf);
}

function parseEvent(raw) {
  let event = 'message';
  const data = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  return { event, data: data.join('\n') };
}
