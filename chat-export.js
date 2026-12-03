import {createZip} from "./chat-export-zip.js";

const localize = key => game.i18n.localize("TC.EXPORT." + key);
const BATCH_SIZE = 20;
let exporting = false;

export async function downloadChatExport(mode, messages, getPortrait) {
  if (!game.user.isGM || exporting) return;
  exporting = true;
  try {
    ui.notifications.info(localize("Preparing"));
    const {file, html, name} = await buildChatExport(mode, messages, getPortrait);
    if (mode === "full") {
      foundry.utils.saveDataToFile(html, "text/html;charset=utf-8", name);
      return;
    }
    const url = URL.createObjectURL(file ?? new Blob([html], {type: "text/html;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } finally {
    exporting = false;
  }
}

export async function buildChatExport(mode, messages, getPortrait) {
  const split = mode === "scenes";
  const full = mode === "full";
  const worldName = game.world.title;
  const fileName = safeFilename(worldName);
  const title = `${worldName} · ${localize(full ? "FullTitle" : "Title")}`;
  const ordered = [...messages].sort((a, b) => messageTimestamp(a) - messageTimestamp(b));
  const sections = full ? [{messages: ordered}] : groupMessages(ordered);
  const files = split ? new Map() : null;
  const images = split ? null : new Map();
  const resolveAsset = createAssetResolver(files);
  const styles = new Map();
  const families = new Set();
  const liveLog = document.querySelector("#chat-log, #chat .chat-log");
  const stage = createChatStage(liveLog);
  const liveCards = new Map(Array.from(liveLog?.querySelectorAll(".chat-message[data-message-id]") ?? [],
    card => [card.dataset.messageId, card]));

  for (const section of sections) {
    section.cards = [];
    for (let start = 0; start < section.messages.length; start += BATCH_SIZE) {
      const batch = section.messages.slice(start, start + BATCH_SIZE);
      const cards = await Promise.all(batch.map(message => renderCard(message, liveCards.get(message.id), full, getPortrait)));
      stage.log.replaceChildren(...cards);
      document.body.append(stage.container);
      try {
        for (const card of cards) captureStyles(card, styles, families);
      } finally {
        stage.container.remove();
        stage.log.replaceChildren();
      }
      const inert = document.createElement("template");
      inert.content.append(...cards);
      await Promise.all(cards.map(card => embedImages(card, resolveAsset, images)));
      section.cards.push(...cards.map(card => card.tagName === "LI"
        ? card.outerHTML : `<li>${card.outerHTML}</li>`));
    }
  }

  const fontStyles = collectFontStyles(families);
  const cardStyles = Array.from(styles.values(), style => style.css).join("\n");
  const css = await replaceCssUrls([PAGE_CSS, fontStyles, cardStyles].join("\n"), resolveAsset);
  const sharedStyles = split ? '<link rel="stylesheet" href="cards.css">' : `<style>${css.replace(/</g, "\\3c ")}</style>`;
  if (!split) {
    const links = full ? [] : sections.map((section, i) => ({name: section.name, href: `#scene-${i + 1}`}));
    const html = renderPage(title, links, sections, sharedStyles, {
      images, empty: full ? "FullEmpty" : "Empty"
    });
    return {html, name: `${fileName}-${full ? "chatlog" : "ic"}.html`};
  }

  const links = sections.map((section, i) => {
    const name = `${String(i + 1).padStart(3, "0")}-${safeFilename(section.name)}.html`;
    files.set(name, renderPage(title, [{name: localize("Index"), href: "index.html"}], [section], sharedStyles));
    return {name: section.name, href: encodeURIComponent(name)};
  });
  files.set("index.html", renderPage(title, links, [], sharedStyles));
  files.set("cards.css", css);
  return {file: await createZip(files), name: `${fileName}-ic-scenes.zip`};
}

function groupMessages(ordered) {
  const sections = new Map(Array.from(game.scenes.values(), scene => [
    scene.id, {name: scene.name, messages: []}
  ]));
  for (const message of ordered) {
    const id = (message.speaker ?? message._source?.speaker)?.scene || null;
    if (!sections.has(id)) {
      const name = id ? game.i18n.format("TC.EXPORT.DeletedScene", {id}) : localize("NoScene");
      sections.set(id, {name, messages: []});
    }
    sections.get(id).messages.push(message);
  }
  return Array.from(sections.values());
}

function messageTimestamp(message) {
  return Number(message.timestamp ?? message._source?.timestamp) || 0;
}

async function renderCard(message, liveCard, includeRolls, getPortrait) {
  let card;
  try {
    card = liveCard ? cloneCard(liveCard) : await message.renderHTML({canClose: false, canDelete: false});
    if (!(card instanceof HTMLElement)) throw new Error("ChatMessage.renderHTML returned no element");
  } catch (error) {
    console.warn(`tabbed-chatlog | Using fallback for chat message ${message.id}`, error);
    card = document.createElement("li");
    card.className = "chat-message message";
    const header = document.createElement("header");
    header.className = "message-header";
    const sender = document.createElement("strong");
    sender.className = "message-sender";
    sender.textContent = message.alias ?? message.speaker?.alias ?? "";
    const content = document.createElement("div");
    content.className = "message-content";
    const template = document.createElement("template");
    template.innerHTML = message.content ?? message._source?.content ?? "";
    content.append(template.content);
    header.append(sender);
    card.append(header, content);
  }

  card.classList.remove("hardHide");
  if (card.style.display === "none") card.style.removeProperty("display");
  addSpeakerPortrait(card, message, getPortrait);
  makeCardStatic(card, includeRolls);
  const timestamp = messageTimestamp(message);
  if (timestamp && Number.isFinite(new Date(timestamp).getTime())) {
    const time = document.createElement("time");
    time.className = "message-timestamp";
    time.dateTime = new Date(timestamp).toISOString();
    time.textContent = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
      dateStyle: "medium", timeStyle: "short"
    }).format(timestamp);
    const existing = card.querySelector(".message-timestamp");
    if (existing) existing.replaceWith(time);
    else card.querySelector(".message-header")?.append(time);
  }
  return card;
}

function cloneCard(liveCard) {
  const card = liveCard.cloneNode(true);
  const liveImages = liveCard.querySelectorAll("img");
  card.querySelectorAll("img").forEach((image, index) => {
    if (liveImages[index].currentSrc) image.dataset.exportImage = liveImages[index].currentSrc;
  });
  return card;
}

function addSpeakerPortrait(card, message, getPortrait) {
  const header = card.querySelector(".message-header");
  if (!header || Array.from(header.querySelectorAll("img")).some(image => imageSource(image))) return;
  const source = getPortrait?.(message);
  if (!source) return;
  const portrait = document.createElement("img");
  portrait.className = "tc-speaker-portrait";
  portrait.alt = "";
  portrait.width = 34;
  portrait.height = 34;
  portrait.style.objectFit = "contain";
  portrait.dataset.exportImage = source;
  const sender = header.querySelector(".message-sender") ?? header;
  sender.prepend(portrait);
}

function imageSource(image) {
  const picture = image.closest("picture");
  const source = Array.from(picture?.querySelectorAll("source[srcset]") ?? []).find(candidate =>
    !candidate.media || matchMedia(candidate.media).matches
  );
  const srcset = source?.srcset || image.getAttribute("srcset");
  const firstCandidate = srcset?.trim().split(/\s+/)[0]?.replace(/,$/, "");
  return image.getAttribute("data-src") || image.dataset.exportImage || image.currentSrc ||
    firstCandidate || image.getAttribute("src");
}

const LIVE_ATTRIBUTES = new Set([
  "src", "srcset", "ping", "autofocus", "autoplay", "poster", "background",
  "contenteditable", "action", "formaction", "target", "xlink:href", "data-tc-image"
]);

function makeCardStatic(card, includeRolls) {
  if (!includeRolls) card.querySelectorAll(".inline-roll, .dice-roll").forEach(roll => roll.remove());
  card.querySelectorAll([
    "script", "style", "link", "base", "meta", "iframe", "frame", "object", "embed", "template",
    "input", "select", "textarea", "svg foreignObject", "svg use", "svg animate",
    ".message-delete", ".message-dismiss", ".message-control",
    "section.secret:not(.revealed)"
  ].join(",")).forEach(element => element.remove());

  for (const element of [card, ...card.querySelectorAll("*")]) {
    if (element.tagName === "SOURCE") continue;
    const source = element.tagName === "IMG" ? assetUrl(imageSource(element), document.baseURI) : null;
    for (const {name} of Array.from(element.attributes)) {
      if (name.startsWith("on") || LIVE_ATTRIBUTES.has(name)) element.removeAttribute(name);
    }
    if (source) {
      element.dataset.exportImage = source;
      element.src = source;
    }
    const href = element.getAttribute("href");
    if (href !== null) {
      const url = assetUrl(href, document.baseURI);
      const isLink = element.tagName === "A" && !element.matches(".content-link, [data-action], [data-uuid]");
      if (isLink && !href.startsWith("#") && /^https?:/i.test(url ?? "")) {
        element.setAttribute("href", url);
        element.setAttribute("rel", "noreferrer noopener");
      } else element.removeAttribute("href");
    }
    if (element.tagName === "BUTTON") element.disabled = true;
  }
  card.querySelectorAll("source").forEach(source => source.remove());
}

function createChatStage(liveLog) {
  const container = document.createElement("div");
  container.style.cssText = "position:fixed;left:0;top:0;width:420px;height:1px;clip-path:inset(100%);overflow:hidden;pointer-events:none";
  container.setAttribute("aria-hidden", "true");
  const log = document.createElement("ol");
  log.id = "chat-log";
  log.className = "chat-log";
  if (liveLog) {
    const stageLog = liveLog.cloneNode(false);
    let branch = stageLog;
    for (let parent = liveLog.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const wrapper = parent.cloneNode(false);
      wrapper.removeAttribute("style");
      wrapper.append(branch);
      branch = wrapper;
    }
    container.append(branch);
    return {container, log: stageLog};
  }
  container.innerHTML = '<aside id="sidebar"><section id="chat" class="sidebar-tab"></section></aside>';
  container.querySelector("#chat").append(log);
  return {container, log};
}

const VISUAL_PROPERTIES = `
  display box-sizing color opacity visibility font-family font-size font-weight font-style font-variant
  line-height letter-spacing text-align text-decoration text-transform text-indent text-shadow
  white-space overflow-wrap word-break vertical-align list-style-type list-style-position
  background-color background-image background-position background-size background-repeat
  mask-image mask-position mask-size mask-repeat
  border-top border-right border-bottom border-left border-radius box-shadow
  margin-top margin-right margin-bottom margin-left padding-top padding-right padding-bottom padding-left
  min-width max-width min-height max-height float clear object-fit object-position aspect-ratio
  flex-direction flex-wrap flex-grow flex-shrink flex-basis justify-content align-items align-self
  gap row-gap column-gap grid-template-columns grid-column grid-row
`.trim().split(/\s+/);
const PSEUDOS = ["::before", "::after"];
const PSEUDO_PROPERTIES = [...VISUAL_PROPERTIES, "content", "width", "height"];

function captureStyles(card, styles, families) {
  const snapshots = [card, ...card.querySelectorAll("*")].map(element => {
    const style = getComputedStyle(element);
    let declaration = styleDeclaration(style, VISUAL_PROPERTIES, families);
    const inHeader = element.closest(".message-header");
    const headerGraphic = inHeader && [style.backgroundImage, style.maskImage].some(value => value && value !== "none");
    if (element.matches("img, svg") || headerGraphic) {
      const dimensions = element.computedStyleMap?.();
      const width = dimensions?.get("width")?.toString() ?? (inHeader ? style.width : element.style.width);
      const height = dimensions?.get("height")?.toString() ?? (inHeader ? style.height : element.style.height);
      if (width && width !== "auto" && width !== "0px") declaration += `width:${width};`;
      if (height && height !== "auto" && height !== "0px") declaration += `height:${height};`;
    }
    const rules = [declaration];
    for (const pseudo of PSEUDOS) {
      const computed = getComputedStyle(element, pseudo);
      rules.push(computed.content === "none" || computed.content === "normal" ? "" :
        styleDeclaration(computed, PSEUDO_PROPERTIES, families));
    }
    return {element, rules};
  });

  for (const {element, rules} of snapshots) {
    const key = rules.join("\n");
    if (!styles.has(key)) {
      const className = `tc-card-style-${styles.size}`;
      const declaration = [`.${className}{${rules[0]}}`];
      PSEUDOS.forEach((pseudo, i) => {
        if (rules[i + 1]) declaration.push(`.${className}${pseudo}{${rules[i + 1]}}`);
      });
      styles.set(key, {className, css: declaration.join("\n")});
    }
    element.removeAttribute("style");
    element.removeAttribute("id");
    element.classList.add(styles.get(key).className);
  }
}

function styleDeclaration(style, properties, families) {
  for (const family of style.fontFamily.split(",")) families.add(normalizeFamily(family));
  return properties.map(property => {
    const value = style.getPropertyValue(property);
    return value ? `${property}:${value};` : "";
  }).join("");
}

function normalizeFamily(family) {
  return family.trim().replace(/^["']|["']$/g, "").toLowerCase();
}

function collectFontStyles(families) {
  const result = new Set();
  const visited = new Set();
  function visitSheet(sheet) {
    if (!sheet || sheet.disabled || visited.has(sheet)) return;
    visited.add(sheet);
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    visitRules(rules);
  }
  function visitRules(rules) {
    for (const rule of rules) {
      if (rule.type === CSSRule.IMPORT_RULE) visitSheet(rule.styleSheet);
      else if (rule.type === CSSRule.FONT_FACE_RULE) {
        if (!families.has(normalizeFamily(rule.style.getPropertyValue("font-family")))) continue;
        const base = rule.parentStyleSheet?.href ?? document.baseURI;
        result.add(rule.cssText.replace(cssUrlPattern(), (_match, double, single, plain) => {
          const url = assetUrl(double ?? single ?? plain, base);
          return url ? `url(${JSON.stringify(url)})` : "url()";
        }));
      } else if (rule.cssRules) visitRules(rule.cssRules);
    }
  }
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) visitSheet(sheet);
  return Array.from(result).join("\n");
}

function cssUrlPattern() {
  return /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
}

async function replaceCssUrls(css, resolveAsset) {
  const matches = Array.from(css.matchAll(cssUrlPattern()));
  const replacements = await Promise.all(matches.map(async ([, double, single, plain]) => {
    const url = await resolveAsset(double ?? single ?? plain);
    return url ? `url(${JSON.stringify(url)})` : "url()";
  }));
  let index = 0;
  return css.replace(cssUrlPattern(), () => replacements[index++]);
}

function assetUrl(src, base) {
  if (!src?.trim()) return null;
  try {
    const url = new URL(src, base);
    return ["http:", "https:", "blob:", "data:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function createAssetResolver(files) {
  const cache = new Map();
  return function resolveAsset(src, base = document.baseURI) {
    const url = assetUrl(src, base);
    if (!url || url.startsWith("data:")) return url;
    if (!cache.has(url)) {
      const number = cache.size + 1;
      cache.set(url, (async () => {
        try {
          const response = await fetch(url, {
            credentials: "same-origin",
            signal: AbortSignal.timeout(8_000)
          });
          if (!response.ok) throw new Error(response.statusText);
          const blob = await response.blob();
          if (!blob.size || /^(?:text\/html|application\/json)\b/i.test(blob.type)) throw new Error("Invalid asset");
          if (files) {
            const extensions = {"image/svg+xml": "svg", "image/jpeg": "jpg", "application/font-woff": "woff"};
            const urlExtension = new URL(url).pathname.match(/\.([a-z0-9]{1,8})$/i)?.[1];
            const mimeExtension = blob.type.match(/^(?:image|font)\/([a-z0-9]+)$/i)?.[1];
            const path = `assets/${number}.${extensions[blob.type] ?? mimeExtension ?? urlExtension ?? "bin"}`;
            files.set(path, blob);
            return path;
          }
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
        } catch {
          return url.startsWith("blob:") ? null : url;
        }
      })());
    }
    return cache.get(url);
  };
}

async function embedImages(card, resolveAsset, images) {
  await Promise.all(Array.from(card.querySelectorAll("img"), async image => {
    const url = await resolveAsset(image.getAttribute("data-export-image"));
    image.removeAttribute("data-export-image");
    image.removeAttribute("src");
    image.loading = "lazy";
    image.decoding = "async";
    if (images && url?.startsWith("data:")) {
      if (!images.has(url)) images.set(url, images.size);
      image.dataset.tcImage = images.get(url);
    } else if (url) image.src = url;
  }));
}

function safeFilename(name) {
  const clean = name.normalize("NFC").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").trim();
  return Array.from(clean).slice(0, 58).join("").replace(/[. ]+$/, "") || "chat";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

// Shared inline images keep long offline archives from repeating every portrait's bytes.
const IMAGE_LOADER = `
const sources = document.getElementById("tc-image-sources").content.children;
for (const image of document.querySelectorAll("img[data-tc-image]")) {
  const source = sources[Number(image.dataset.tcImage)];
  if (source) image.src = source.getAttribute("src");
}
`.trim();
const IMAGE_LOADER_HASH = "wtJUbDYgKYeMqHUON3e4jAxfnYJFUeai13Noaarkdho=";

function renderPage(title, links, sections, styles, {images, empty: emptyKey = "Empty"} = {}) {
  const navigation = links.length ? `<nav aria-label="${escapeHtml(localize("Index"))}"><ul>${links.map(link =>
    `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.name)}</a></li>`).join("")}</ul></nav>` : "";
  const empty = `<p class="tc-empty">${escapeHtml(localize(emptyKey))}</p>`;
  const content = sections.map((section, i) => `<section id="scene-${i + 1}">
    ${section.name ? `<h2>${escapeHtml(section.name)}</h2>` : ""}
    ${section.cards.length ? `<ol class="tc-chat-log">${section.cards.join("\n")}</ol>` : empty}
  </section>`).join("\n");
  const hasImages = images?.size > 0;
  const imagePolicy = hasImages ? `script-src 'sha256-${IMAGE_LOADER_HASH}'; ` : "";
  const imageSources = hasImages ? `<template id="tc-image-sources">${Array.from(images.keys(), url =>
    `<img src="${escapeHtml(url)}" alt="">`).join("")}</template><script>${IMAGE_LOADER}</script>` : "";
  return `<!doctype html>
<html lang="${escapeHtml(document.documentElement.lang || "en")}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; ${imagePolicy}style-src 'unsafe-inline' file:; img-src data: file: https: http:; font-src data: file: https: http:; form-action 'none'; base-uri 'none'">
  <title>${escapeHtml(title)}</title>
  ${styles}
</head>
<body><main>
  <header class="tc-archive-header"><h1>${escapeHtml(title)}</h1>${navigation}</header>
  ${content || (links.length ? "" : empty)}
</main>${imageSources}</body>
</html>`;
}

const PAGE_CSS = `
  :root { color-scheme: light; font: 16px/1.55 system-ui, sans-serif; color: #25221e; background: #eeeae2; }
  body { margin: 0; }
  main { max-width: 48rem; margin: 0 auto; padding: clamp(1rem, 4vw, 2.5rem); }
  .tc-archive-header { border-bottom: 1px solid #afa38e; padding-bottom: 1rem; margin-bottom: 1.5rem; }
  .tc-archive-header > h1 { margin: 0; font-size: clamp(1.55rem, 4vw, 2.3rem); line-height: 1.15; }
  .tc-archive-header nav ul { display: flex; flex-wrap: wrap; gap: .4rem 1.25rem; list-style: none; padding: 0; margin: .85rem 0 0; }
  .tc-archive-header nav a { color: #614021; text-underline-offset: .2em; }
  main > section { margin: 1.75rem 0; scroll-margin-top: 1rem; }
  main > section > h2 { margin: 0 0 .65rem; font-size: 1.2rem; }
  .tc-chat-log { list-style: none; margin: 0; padding: 0; display: grid; gap: .55rem; }
  .tc-chat-log > li { list-style: none; }
  :where(.tc-chat-log .chat-message) { padding: .65rem .8rem; background: #faf7ef; border: 1px solid #b5a895; border-radius: 6px; }
  .tc-chat-log .message-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .25rem .75rem; }
  :where(.tc-chat-log .message-timestamp) { font-size: .8em; }
  .tc-chat-log img { max-inline-size: 100% !important; }
  .tc-chat-log .message-sender > .tc-speaker-portrait { margin-inline-end: .4rem; vertical-align: middle; }
  .tc-chat-log .message-header:has(> .tc-speaker-portrait) { justify-content: flex-start; }
  .tc-chat-log .message-header:has(> .tc-speaker-portrait) > .message-timestamp { margin-inline-start: auto; }
  .tc-chat-log .message-content { overflow-wrap: anywhere; }
  .tc-chat-log a:not([href]) { cursor: default; }
  .tc-empty { color: #665c4e; }
  @media print {
    :root { background: #fff; }
    main { max-width: none; padding: 0; }
    .tc-chat-log > li { break-inside: avoid; print-color-adjust: exact; }
  }
`;
