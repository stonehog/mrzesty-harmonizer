/** Minimal XML reader for GRT/GMP files. Works in the browser and in Node tests. */

function decodeEntities(s) {
  return String(s || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function parseAttrs(raw) {
  const attrs = {};
  const re = /([:\w.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(raw))) {
    attrs[m[1]] = decodeEntities(m[3] != null ? m[3] : m[4]);
  }
  return attrs;
}

export function parseXml(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const root = { tag: "#document", attrs: {}, children: [], text: "" };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^>]+)>|<([^>]+)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[0].startsWith("<!--") || m[0].startsWith("<?")) continue;
    if (m[1] != null) {
      stack[stack.length - 1].text += m[1];
      continue;
    }
    if (m[2]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (m[3]) {
      let body = m[3].trim();
      const self = body.endsWith("/");
      if (self) body = body.slice(0, -1).trim();
      const sp = body.search(/\s/);
      const tag = sp === -1 ? body : body.slice(0, sp);
      const attrs = sp === -1 ? {} : parseAttrs(body.slice(sp));
      const node = { tag, attrs, children: [], text: "" };
      stack[stack.length - 1].children.push(node);
      if (!self) stack.push(node);
      continue;
    }
    if (m[4]) stack[stack.length - 1].text += decodeEntities(m[4]);
  }
  return root.children[0] || root;
}

export function localName(tag) {
  const s = String(tag || "");
  const i = s.lastIndexOf("}");
  return (i >= 0 ? s.slice(i + 1) : s).replace(/^.*:/, "");
}

export function child(el, name) {
  if (!el) return null;
  const want = name.toLowerCase();
  return (el.children || []).find((c) => localName(c.tag).toLowerCase() === want) || null;
}

export function children(el, name) {
  if (!el) return [];
  const want = name.toLowerCase();
  return (el.children || []).filter((c) => localName(c.tag).toLowerCase() === want);
}

export function walk(el, fn) {
  if (!el) return;
  fn(el);
  for (const c of el.children || []) walk(c, fn);
}

export function decodeUri(value) {
  if (value == null) return "";
  try {
    return decodeURIComponent(String(value).replace(/\+/g, "%20")).trim();
  } catch {
    return String(value).trim();
  }
}
