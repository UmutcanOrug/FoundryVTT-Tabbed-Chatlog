const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {pathToFileURL} = require("node:url");
const {test} = require("node:test");
const {chromium} = require(require.resolve("playwright", {paths: [
  process.env.NODE_MODULES_DIR ?? path.join(__dirname, "node_modules")
]}));

const root = path.resolve(process.env.AUTOMATIC_PACKAGE ?? __dirname);
const source = process.env.AUTOMATIC_PACKAGE ? "/loader.js" : "/tabbed-chatlog.js";
const copy = JSON.parse(fs.readFileSync(path.join(root, "languages/en.json"), "utf8"));
const fixtureImage = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="92"><rect width="240" height="92" fill="#265270"/><circle cx="72" cy="46" r="24" fill="#e0be80"/></svg>';
const fixturePortrait = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="32"><rect width="24" height="32" fill="#d8a15c"/></svg>';
const fontPath = process.platform === "win32"
  ? path.join(process.env.WINDIR, "Fonts", "arial.ttf")
  : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";

test("downloads portraits, scene archives and the complete chronological chat from the v13 settings menus", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "tabbed-chatlog-export-"));
  const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
  try {
    const page = await browser.newPage({viewport: {width: 830, height: 900}});
    await page.route("http://chat-export.test/**", async route => {
      const asset = new URL(route.request().url()).pathname;
      if (asset === "/") return route.fulfill({contentType: "text/html; charset=utf-8", body: `<!doctype html>
        <html lang="en"><style>
        @font-face {font-family: FixtureArchive; src: url("/assets/card-font.ttf")}
        #chat-log .chat-message {background: #fff7e3; color: #242028; font: 16px FixtureArchive, sans-serif; padding: 12px}
        #chat-log .native-portrait {height: 34px; width: auto; vertical-align: middle; border: 2px solid #1083ff}
        #chat-log .card-title {background: #6a2435; color: white; font-size: 21px; padding: 6px}
        #chat-log .card-title::before {content: "✦ "; color: #ffc973}
        </style><body><aside id="sidebar"><section id="chat"><ol id="chat-log" class="chat-log"></ol></section></aside></body></html>`});
      if (asset === "/assets/scene.svg") return route.fulfill({contentType: "image/svg+xml", body: fixtureImage});
      if (asset === "/assets/portrait.svg") return route.fulfill({contentType: "image/svg+xml", body: fixturePortrait});
      if (asset === "/assets/card-font.ttf") return route.fulfill({contentType: "font/ttf", path: fontPath});
      const file = path.resolve(root, "." + asset);
      assert(file.startsWith(root + path.sep));
      return route.fulfill({path: file, contentType: file.endsWith(".css") ? "text/css" : "text/javascript"});
    });
    await page.goto("http://chat-export.test/");
    await page.evaluate(strings => {
      const hooks = new Map();
      const menus = new Map();
      window.Hooks = {on(name, callback) {
        if (!hooks.has(name)) hooks.set(name, []);
        hooks.get(name).push(callback);
      }};
      window.CONST = {CHAT_MESSAGE_STYLES: {OTHER: 0, OOC: 1, IC: 2, EMOTE: 3}};
      window.savedChatFiles = [];
      window.foundry = {
        applications: {api: {DialogV2: class {
          constructor(options) {this.options = options;}
        }}},
        utils: {saveDataToFile(data, type, name) {
          savedChatFiles.push(name);
          const anchor = document.createElement("a");
          anchor.href = URL.createObjectURL(new Blob([data], {type}));
          anchor.download = name;
          document.body.append(anchor);
          anchor.click();
          anchor.remove();
        }}
      };
      window.ui = {notifications: {info() {}, error: message => {throw new Error(message);}}};
      const scenes = [
        {id: "one", name: "Köprü / Gece"}, {id: "two", name: "Köprü / Gece"}, {id: "empty", name: "Boş"}
      ];
      scenes[0].tokens = new Map([["pilot", {texture: {src: "/assets/portrait.svg"}}]]);
      window.game = {
        release: {generation: 13}, user: {isGM: true}, world: {title: "Kampanya <13>"},
        messages: new Map(), scenes: new Map(scenes.map(scene => [scene.id, scene])),
        modules: new Map([["tabbed-chatlog", {}]]),
        settings: {register() {}, registerMenu(_module, key, menu) {menus.set(key, menu);},
          get(_module, key) {return key === "icWhispers";}},
        i18n: {localize: key => strings[key] ?? key, format: (key, {id}) => strings[key].replace("{id}", id)}
      };
      window.canvas = {scene: scenes[1]};
      window.$ = element => ({
        addClass: value => element.classList.add(value),
        removeClass: value => element.classList.remove(value),
        css: (property, value) => element.style.setProperty(property, value)
      });
      function put(content, scene, overrides = {}) {
        const message = {
          id: String(game.messages.size), style: 2, speaker: {scene, alias: "Pilot"},
          timestamp: 1700000000000, whisper: [], rolls: [], visible: true, isContentVisible: true,
          async renderHTML(options) {
            if (options.canClose || options.canDelete) throw new Error("Export enabled live controls");
            const template = document.createElement("template");
            template.innerHTML = `<li class="chat-message message" data-message-id="${this.id}">
              <header class="message-header"><span class="message-sender">Pilot</span><span class="message-timestamp">now</span></header>
              <div class="message-content">${content}</div>
            </li>`;
            const card = template.content.firstElementChild;
            for (const callback of hooks.get("renderChatMessageHTML")) callback(this, card, {});
            card.classList.add("hardHide");
            card.style.display = "none";
            return card;
          },
          ...overrides
        };
        game.messages.set(message.id, message);
      }
      put("<p>Later message</p>", "one", {timestamp: 1700000020000, speaker: {scene: "one", token: "pilot"}});
      put(`<div class="game-card">
        <div class="card-title">First card</div><p><strong>Bold</strong> and <em>italic</em>.</p>
        <img data-src="/assets/scene.svg" alt="Scene image" onerror="window.bad = true">
        <a href="javascript:window.bad=true">Unsafe link</a>
        <a class="content-link" data-uuid="JournalEntry.secret" href="#">Foundry link</a>
        <section class="secret">Unrevealed note</section><a class="inline-roll">Inline result</a>
        <script>window.bad = true;</script><div id="untrusted-frame"><iframe src="https://example.com"></iframe></div>
        </div>`, "one");
      put("<p>Second scene emote</p>", "two", {style: 3});
      put("<p>Former scene text</p>", "old");
      put("<p>Scene-less text</p>", null);
      put("<p>Out of character</p>", "one", {style: 1});
      put('<div class="dice-roll"><div class="dice-formula">1d20+2</div><div class="dice-total">17</div>Native roll</div>', "two", {rolls: [{}]});
      put("<p>Archived roll</p>", "two", {rolls: undefined, _source: {rolls: [{}]}});
      put("<p>System roll</p>", "two", {style: 0});
      put("<p>Private IC</p>", "one", {whisper: ["someone"]});
      put("<p>Blind IC</p>", "one", {blind: true});
      put("<p>Invisible IC</p>", "one", {visible: false});
      put("<p>Hidden content</p>", "one", {isContentVisible: false});
      put("", "two", {content: "<p>Fallback content</p>", async renderHTML() {throw new Error("Missing card renderer");}});
      window.hasInitHook = () => hooks.has("init");
      window.initMenus = () => hooks.get("init").forEach(callback => callback());
      window.addRenderedCard = async () => {
        const card = await game.messages.get("1").renderHTML({canClose: false, canDelete: false});
        card.querySelector(".message-sender").insertAdjacentHTML("afterbegin",
          '<img class="native-portrait" srcset="/assets/portrait.svg 1x" alt="Live portrait">');
        document.querySelector("#chat-log").append(card);
      };
      window.exportMenu = async mode => {
        const menu = menus.get(mode === "full" ? "exportFullChat" : "exportIc-" + mode);
        if (!menu.restricted || !menu.name || !menu.hint) throw new Error("Invalid export menu");
        await new menu.type().options.buttons[0].callback();
      };
    }, copy);
    await page.addScriptTag({type: "module", url: "http://chat-export.test" + source});
    await page.waitForFunction(() => hasInitHook());
    await page.evaluate(async () => {
      initMenus();
      await addRenderedCard();
    });

    async function download(mode, expectedName) {
      const pending = page.waitForEvent("download");
      await page.evaluate(value => exportMenu(value), mode);
      const result = await pending;
      assert.equal(result.suggestedFilename(), expectedName);
      const filename = path.join(work, expectedName);
      await result.saveAs(filename);
      return filename;
    }

    const combined = await download("all", "Kampanya -13--ic.html");
    const zip = await download("scenes", "Kampanya -13--ic-scenes.zip");
    const full = await download("full", "Kampanya -13--chatlog.html");
    assert.deepEqual(await page.evaluate(() => savedChatFiles), ["Kampanya -13--chatlog.html"]);
    assert.equal(await page.locator("#chat-log > *").count(), 1, "export should leave the live chat untouched");
    assert.equal(await page.locator("#chat-log .native-portrait").getAttribute("srcset"), "/assets/portrait.svg 1x");

    const archive = await browser.newPage({viewport: {width: 830, height: 900}});
    await archive.goto(pathToFileURL(combined).href);
    const contents = await archive.locator("main").innerText();
    for (const expected of ["First card", "Later message", "Second scene emote", "Former scene text",
      "Scene-less text", "Fallback content", "No public IC messages."]) assert(contents.includes(expected));
    assert(contents.indexOf("First card") < contents.indexOf("Later message"));
    for (const excluded of ["Out of character", "Native roll", "Archived roll", "System roll", "Private IC",
      "Blind IC", "Invisible IC", "Hidden content", "Unrevealed note", "Inline result"]) {
      assert(!contents.includes(excluded), excluded);
    }
    assert.equal(await archive.locator(".chat-message:visible").count(), 6);
    assert.equal(await archive.locator(".card-title").evaluate(node => getComputedStyle(node).fontSize), "21px");
    assert.equal(await archive.locator(".card-title").evaluate(node => getComputedStyle(node).backgroundColor), "rgb(106, 36, 53)");
    assert.equal(await archive.locator(".card-title").evaluate(node => getComputedStyle(node, "::before").content), '"✦ "');
    assert.equal(await archive.locator("em").evaluate(node => getComputedStyle(node).fontStyle), "italic");
    assert.equal(await archive.locator(".game-card a[href], .game-card script, iframe, [onerror]").count(), 0);
    assert.equal(await archive.locator("body > script").count(), 1);
    await archive.waitForFunction(() => document.querySelector(".game-card img").naturalWidth === 240);
    await archive.waitForFunction(() => document.querySelector(".native-portrait").naturalWidth === 24);
    await archive.waitForFunction(() => document.querySelector(".tc-speaker-portrait").naturalWidth === 24);
    assert.equal(await archive.locator(".native-portrait").evaluate(node => getComputedStyle(node).height), "34px");
    assert.equal(await archive.locator(".native-portrait").getAttribute("src").then(src => src.startsWith("data:image/svg+xml")), true);
    assert.equal(await archive.evaluate(() => document.getElementById("tc-image-sources").content.children.length), 2);
    await archive.evaluate(() => document.fonts.ready);
    assert.equal(await archive.evaluate(() => Array.from(document.fonts).find(font => font.family === "FixtureArchive")?.status), "loaded");
    if (process.env.EXPORT_SCREENSHOT) await archive.screenshot({path: process.env.EXPORT_SCREENSHOT, fullPage: true});

    await archive.goto(pathToFileURL(full).href);
    const complete = await archive.locator("main").innerText();
    for (const expected of ["Complete Chat Log", "First card", "Second scene emote", "Former scene text",
      "Scene-less text", "Out of character", "Native roll", "Archived roll", "System roll", "Inline result",
      "Private IC", "Blind IC", "Fallback content"]) assert(complete.includes(expected), expected);
    assert.doesNotMatch(complete, /Invisible IC|Hidden content|Unrevealed note/);
    assert.equal(await archive.locator(".tc-chat-log").count(), 1);
    assert.equal(await archive.locator(".chat-message:visible").count(), 12);
    assert(complete.indexOf("First card") < complete.indexOf("Second scene emote"));
    assert(complete.indexOf("Second scene emote") < complete.indexOf("Later message"));
    assert.equal(await archive.locator(".dice-roll .dice-formula").innerText(), "1d20+2");
    assert.equal(await archive.locator(".dice-roll .dice-total").innerText(), "17");
    await archive.waitForFunction(() => document.querySelector(".native-portrait").naturalWidth === 24);

    const expanded = path.join(work, "expanded");
    const python = process.env.PYTHON_PATH ?? (process.platform === "win32" ? "python" : "python3");
    execFileSync(python, ["-m", "zipfile", "-t", zip]);
    execFileSync(python, ["-m", "zipfile", "-e", zip, expanded]);
    assert.deepEqual(fs.readdirSync(expanded), [
      "001-Köprü - Gece.html", "002-Köprü - Gece.html", "003-Boş.html", "004-Deleted Scene (old).html",
      "005-No Scene.html", "assets", "cards.css", "index.html"
    ]);
    assert.equal(fs.readdirSync(path.join(expanded, "assets")).length, 3);
    await archive.goto(pathToFileURL(path.join(expanded, "index.html")).href);
    await archive.getByRole("link", {name: "Köprü / Gece"}).first().click();
    assert.match(await archive.locator("main").innerText(), /First card/);
    assert.doesNotMatch(await archive.locator("main").innerText(), /Second scene emote/);
    assert.equal(await archive.locator(".card-title").evaluate(node => getComputedStyle(node).fontSize), "21px");
    await archive.waitForFunction(() => document.querySelector(".game-card img").naturalWidth === 240);
    await archive.waitForFunction(() => document.querySelector(".native-portrait").naturalWidth === 24);
    await archive.getByRole("link", {name: "Scene Index"}).click();
    await archive.getByRole("link", {name: "Köprü / Gece"}).last().click();
    assert.match(await archive.locator("main").innerText(), /Second scene emote/);
  } finally {
    await browser.close();
    fs.rmSync(work, {recursive: true, force: true});
  }
});
