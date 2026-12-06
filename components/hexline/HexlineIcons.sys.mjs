/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Site icons for every Hexline surface (the web panel rail, new tab shortcuts and lists, the Library, the tab
// switcher), so a site shows its real icon even before it has ever been visited:
//   1. the icon the browser already stored for the page (Places), else
//   2. one found earlier (cached in the profile, hexline-icons.json, for 30 days), else
//   3. the site's own icon, read from its page: apple-touch-icon first (large, full colour, solid background), then
//      the largest <link rel="icon">, then /favicon.ico. Fetched without cookies.
// Web apps that hide their icon behind a sign-in or consent page (Gmail, Messenger…) have their official icon address
// listed below, tried first. A letter tile is only the last resort, when a site has no usable icon at all or is offline.
// Icons that are almost black (GitHub's, for one) are flipped to light, so they show on Hexline's dark surfaces.

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const XHTML = "http://www.w3.org/1999/xhtml";
const DAY = 86400000;
const KEEP = 30 * DAY; // a found icon
const RETRY = DAY; // a site that had none
const MAX_BYTES = 512 * 1024;
const TIMEOUT = 8000;

// Places' default icon size request: large enough for the 26px new tab tiles on high-DPI screens.
const PLACES_SIZE = 64;

// Official icon addresses for web apps whose pages don't show the icon to a plain request (sign-in, consent or script
// walls). Tried before reading the page; if one stops working, the page and /favicon.ico are tried as usual.
const KNOWN_ICONS = {
  "mail.google.com": ["https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico"],
  "calendar.google.com": ["https://ssl.gstatic.com/calendar/images/dynamiclogo_2020q4/calendar_31_2x.png"],
  "drive.google.com": ["https://ssl.gstatic.com/images/branding/product/2x/drive_2020q4_48dp.png"],
  "docs.google.com": ["https://ssl.gstatic.com/docs/documents/images/kix-favicon-2023q4.ico"],
  "music.youtube.com": ["https://music.youtube.com/img/favicon_144.png"],
  "www.youtube.com": ["https://www.gstatic.com/youtube/img/branding/favicon/favicon_144x144.png"],
  "www.messenger.com": ["https://static.xx.fbcdn.net/rsrc.php/yO/r/qa11ER6rke_.ico"],
  "messenger.com": ["https://static.xx.fbcdn.net/rsrc.php/yO/r/qa11ER6rke_.ico"],
  "chatgpt.com": ["https://cdn.oaistatic.com/assets/apple-touch-icon-mz9nytnj.webp"],
  "claude.ai": ["https://claude.ai/apple-touch-icon.png"],
  "discord.com": ["https://discord.com/assets/favicon.ico"],
};

let cache = null; // host -> { src } | { none: true }, each with `at`
let loading = null;
let saveTimer = null;
const pending = new Map();

function file() {
  return PathUtils.join(PathUtils.profileDir, "hexline-icons.json");
}

async function loadCache() {
  if (cache) {
    return;
  }
  loading ??= (async () => {
    let data = {};
    try {
      data = await IOUtils.readJSON(file());
    } catch {}
    cache = new Map(Object.entries(data && typeof data === "object" ? data : {}));
  })();
  await loading;
}

function saveSoon() {
  if (saveTimer) {
    return;
  }
  saveTimer = lazy.setTimeout(async () => {
    saveTimer = null;
    try {
      await IOUtils.writeJSON(file(), Object.fromEntries(cache), { tmpPath: file() + ".tmp" });
    } catch (e) {
      console.error("Hexline icons: saving the cache failed", e);
    }
  }, 2000);
}

function hostOf(url) {
  try {
    let u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.host : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, options = {}) {
  let controller = new AbortController();
  let timer = lazy.setTimeout(() => controller.abort(), TIMEOUT);
  try {
    return await fetch(url, { credentials: "omit", redirect: "follow", ...options, signal: controller.signal });
  } finally {
    lazy.clearTimeout(timer);
  }
}

// The attributes of an HTML tag, lower-cased names.
function attributes(tag) {
  let out = {};
  for (let m of tag.matchAll(/([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  }
  return out;
}

const decodeEntities = s => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/");

// Icon candidates on a page, best first.
export function iconCandidates(html, baseURL) {
  let found = [];
  for (let [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    let a = attributes(tag);
    let rel = (a.rel || "").toLowerCase().split(/\s+/);
    if (!a.href || rel.includes("mask-icon")) {
      continue;
    }
    let touch = rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed");
    if (!touch && !rel.includes("icon")) {
      continue;
    }
    let size = 0;
    for (let s of (a.sizes || "").split(/\s+/)) {
      let m = /^(\d+)x(\d+)$/i.exec(s);
      if (m) {
        size = Math.max(size, +m[1]);
      } else if (s.toLowerCase() === "any") {
        size = Math.max(size, 256);
      }
    }
    if (!size) {
      size = touch ? 180 : /\.svg(\?|$)/i.test(a.href) || /svg/.test(a.type || "") ? 256 : 16;
    }
    let href;
    try {
      href = new URL(decodeEntities(a.href), baseURL).href;
    } catch {
      continue;
    }
    // Touch icons are made for tiles; then the largest, but anything over 512 is just more bytes.
    found.push({ href, score: (touch ? 10000 : 0) + Math.min(size, 512) });
  }
  return found.sort((x, y) => y.score - x.score).map(c => c.href);
}

async function asDataURL(url) {
  let res = await fetchWithTimeout(url);
  if (!res.ok) {
    return null;
  }
  let type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) {
    return null;
  }
  if (!type.startsWith("image/")) {
    // Servers often send .ico as something else; anything that looks like a page is not an icon.
    let head = new TextDecoder().decode(bytes.slice(0, 64)).trimStart().toLowerCase();
    if (head.startsWith("<!doctype") || head.startsWith("<html")) {
      return null;
    }
    type = head.startsWith("<svg") || head.startsWith("<?xml") ? "image/svg+xml" : /\.png(\?|$)/i.test(url) ? "image/png" : "image/x-icon";
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${type};base64,${btoa(binary)}`;
}

// The site's own icon, read from its page (the address itself, then the site's front page).
async function discover(url) {
  let { origin, host } = new URL(url);
  let candidates = [...(KNOWN_ICONS[host] ?? [])];
  let elsewhere = [];
  for (let page of [...new Set([url, origin + "/"])]) {
    try {
      let res = await fetchWithTimeout(page, { headers: { Accept: "text/html" } });
      if (res.ok && /html/.test(res.headers.get("content-type") || "")) {
        let html = (await res.text()).slice(0, 400000);
        // Redirected to another site (a sign-in or consent page): its icon is that site's, so it comes last.
        let found = iconCandidates(html, res.url);
        if (new URL(res.url).origin === origin) {
          candidates.push(...found);
        } else {
          elsewhere.push(...found);
        }
      }
    } catch {}
    if (candidates.length > (KNOWN_ICONS[host]?.length ?? 0)) {
      break;
    }
  }
  candidates.push(`${origin}/apple-touch-icon.png`, `${origin}/favicon.ico`, ...elsewhere);
  for (let href of [...new Set(candidates)]) {
    try {
      let data = await asDataURL(href);
      if (data) {
        return data;
      }
    } catch {}
  }
  return null;
}

async function fromPlaces(url) {
  try {
    let icon = await lazy.PlacesUtils.favicons.getFaviconForPage(Services.io.newURI(url), PLACES_SIZE);
    return icon?.dataURI?.spec || null;
  } catch {
    return null;
  }
}

export const HexlineIcons = {
  // The best icon for a page as a data: URL, or null when the site has none (or can't be reached).
  async resolve(url) {
    let host = hostOf(url);
    if (!host) {
      return null;
    }
    let stored = await fromPlaces(url);
    if (stored) {
      return stored;
    }
    await loadCache();
    let hit = cache.get(host);
    if (hit && Date.now() - hit.at < (hit.none ? RETRY : KEEP)) {
      return hit.src || null;
    }
    if (!pending.has(host)) {
      pending.set(
        host,
        discover(url)
          .then(src => {
            if (src || !hit?.src) {
              cache.set(host, src ? { src, at: Date.now() } : { none: true, at: Date.now() });
              saveSoon();
            }
            return src || hit?.src || null;
          })
          .finally(() => pending.delete(host))
      );
    }
    return pending.get(host);
  },

  // Turns an icon that's almost black (and colourless) light, so it shows on a dark background.
  fixContrast(img) {
    try {
      let doc = img.ownerDocument;
      let n = 24;
      let canvas = doc.createElementNS(XHTML, "canvas");
      canvas.width = canvas.height = n;
      let ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, n, n);
      let px = ctx.getImageData(0, 0, n, n).data;
      let count = 0;
      let lum = 0;
      let sat = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] < 128) {
          continue;
        }
        let [r, g, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
        let max = Math.max(r, g, b);
        let min = Math.min(r, g, b);
        lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        sat += max ? (max - min) / max : 0;
        count++;
      }
      // Mostly transparent with dark, grey shapes: a black glyph. (Opaque dark tiles have their own background.)
      let opaque = count / (n * n);
      let dark = count > 8 && opaque < 0.85 && lum / count < 0.22 && sat / count < 0.3;
      img.classList.toggle("hexline-icon-dark", dark);
    } catch {}
  },

  // An <img> for a page's icon, filled in as soon as it's known. `fallback()` gives the element to show instead when
  // there is no icon (a letter tile).
  img(doc, url, { className = "", size = 0, fallback = null } = {}) {
    let img = doc.createElementNS(XHTML, "img");
    img.alt = "";
    if (className) {
      img.className = className;
    }
    if (size) {
      img.width = img.height = size;
    }
    let fail = () => {
      if (fallback && img.isConnected !== false) {
        let replacement = fallback();
        if (img.parentNode) {
          img.replaceWith(replacement);
        } else {
          img.hexlineFallback = replacement;
        }
      }
    };
    img.addEventListener("load", () => this.fixContrast(img));
    img.addEventListener("error", fail, { once: true });
    // Hidden until there's something to show, so no broken-image or empty box flashes.
    img.style.visibility = "hidden";
    img.addEventListener("load", () => (img.style.visibility = ""), { once: true });
    this.resolve(url).then(
      src => (src ? (img.src = src) : fail()),
      () => fail()
    );
    return img;
  },
};
