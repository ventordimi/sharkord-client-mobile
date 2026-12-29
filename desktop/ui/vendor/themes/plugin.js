// Themes — client part (plain JS, no build step).
const KEY = "themes-plugin:theme";
const CUSTOM_KEY = "themes-plugin:custom";
const STYLE_ID = "thm-style";

/* ---- color helpers ---- */
const rgb = (h) => {
  h = h.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hex = (a) => "#" + a.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => {
  const x = rgb(a), y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
};
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => ((v /= 255), v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// 6 base colors -> a full theme (muted text, border, text-on-accent are derived)
const mk = (o) => ({
  ...o,
  dark: lum(o.bg) < 0.4,
  sub: o.sub || mix(o.fg, o.bg, 0.35),
  border: o.border || mix(o.surface, o.fg, 0.12),
  onPrimary: o.onPrimary || (lum(o.primary) > 0.35 ? "#111111" : "#ffffff"),
});
const T6 = (id, name, bg, card, surface, fg, primary, danger) => ({ id, name, bg, card, surface, fg, primary, danger });

/* ---- built-in themes: bg = page, card = cards/popups/sidebar, surface = hover/muted ---- */
const mocha = (id, name, primary) => ({
  id, name, bg: "#1e1e2e", card: "#181825", surface: "#313244", fg: "#cdd6f4", sub: "#a6adc8",
  border: "#45475a", primary, onPrimary: "#11111b", danger: "#f38ba8",
});
const BUILTIN = [
  { id: "default", name: null }, // Sharkord's own look (no overrides)
  mocha("mocha-blue", "Catppuccin Mocha Blue", "#89b4fa"),
  mocha("mocha-lavender", "Catppuccin Mocha Lavender", "#b4befe"),
  mocha("mocha-mauve", "Catppuccin Mocha Mauve", "#cba6f7"),
  mocha("mocha-pink", "Catppuccin Mocha Pink", "#f5c2e7"),
  mocha("mocha-green", "Catppuccin Mocha Green", "#a6e3a1"),
  mocha("mocha-peach", "Catppuccin Mocha Peach", "#fab387"),
  { id: "latte-blue", name: "Catppuccin Latte Blue", dark: false, bg: "#eff1f5", card: "#e6e9ef", surface: "#ccd0da", fg: "#4c4f69", sub: "#6c6f85", border: "#bcc0cc", primary: "#1e66f5", onPrimary: "#eff1f5", danger: "#d20f39" },
  { id: "nord", name: "Nord", bg: "#2e3440", card: "#3b4252", surface: "#434c5e", fg: "#eceff4", sub: "#aab3c5", border: "#4c566a", primary: "#88c0d0", onPrimary: "#2e3440", danger: "#bf616a" },
  { id: "dracula", name: "Dracula", bg: "#282a36", card: "#21222c", surface: "#44475a", fg: "#f8f8f2", sub: "#a4a9c3", border: "#44475a", primary: "#bd93f9", onPrimary: "#282a36", danger: "#ff5555" },
  { id: "tokyo", name: "Tokyo Night", bg: "#1a1b26", card: "#16161e", surface: "#292e42", fg: "#c0caf5", sub: "#787c99", border: "#292e42", primary: "#7aa2f7", onPrimary: "#1a1b26", danger: "#f7768e" },
  { id: "rosepine", name: "Rosé Pine", bg: "#191724", card: "#1f1d2e", surface: "#26233a", fg: "#e0def4", sub: "#908caa", border: "#403d52", primary: "#ebbcba", onPrimary: "#191724", danger: "#eb6f92" },
  { id: "gruvbox", name: "Gruvbox Dark", bg: "#282828", card: "#1d2021", surface: "#3c3836", fg: "#ebdbb2", sub: "#a89984", border: "#504945", primary: "#fabd2f", onPrimary: "#282828", danger: "#fb4934" },
  { id: "forest", name: "Forest", bg: "#0f1a14", card: "#14231b", surface: "#1e3226", fg: "#e6f4ea", sub: "#8fb39c", border: "#24402f", primary: "#34d399", onPrimary: "#052e1f", danger: "#f87171" },
  { id: "amoled-red", name: "AMOLED Crimson", bg: "#000000", card: "#0b0b0b", surface: "#1a1a1a", fg: "#f5f5f5", sub: "#9a9a9a", border: "#262626", primary: "#ef4444", onPrimary: "#ffffff", danger: "#f87171" },
  mk(T6("onedark", "One Dark", "#282c34", "#21252b", "#2c313a", "#abb2bf", "#61afef", "#e06c75")),
  mk(T6("monokai", "Monokai", "#272822", "#1e1f1c", "#3e3d32", "#f8f8f2", "#a6e22e", "#f92672")),
  mk(T6("solar-dark", "Solarized Dark", "#002b36", "#073642", "#0b4553", "#93a1a1", "#268bd2", "#dc322f")),
  mk(T6("ayu", "Ayu Mirage", "#1f2430", "#1a1f29", "#2a3040", "#cbccc6", "#ffcc66", "#f28779")),
  mk(T6("everforest", "Everforest", "#2d353b", "#232a2e", "#3d484d", "#d3c6aa", "#a7c080", "#e67e80")),
  mk(T6("kanagawa", "Kanagawa", "#1f1f28", "#16161d", "#2a2a37", "#dcd7ba", "#7e9cd8", "#c34043")),
  mk(T6("ocean", "Material Ocean", "#0f111a", "#090b10", "#1a1c25", "#a6accd", "#82aaff", "#f07178")),
  mk(T6("github-dark", "GitHub Dark", "#0d1117", "#161b22", "#21262d", "#e6edf3", "#58a6ff", "#f85149")),
  mk(T6("discord", "Discord", "#313338", "#2b2d31", "#383a40", "#dbdee1", "#5865f2", "#da373c")),
  mk(T6("midnight", "Midnight Violet", "#0e0b1f", "#14102b", "#241d47", "#e4defa", "#8b5cf6", "#fb7185")),
  mk(T6("solar-light", "Solarized Light", "#fdf6e3", "#eee8d5", "#e3dcc2", "#586e75", "#268bd2", "#dc322f")),
  mk(T6("github-light", "GitHub Light", "#ffffff", "#f6f8fa", "#eaeef2", "#1f2328", "#0969da", "#cf222e")),
];

/* ---- custom themes (stored on this device) ---- */
const FIELDS = ["bg", "card", "surface", "fg", "primary", "danger"];
const HEX_RE = /^#[0-9a-f]{6}$/i;
const loadCustom = () => {
  try {
    const a = JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]");
    return Array.isArray(a) ? a.filter((c) => c && c.id && FIELDS.every((f) => HEX_RE.test(c[f]))) : [];
  } catch {
    return [];
  }
};
const saveCustom = (a) => {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(a)); } catch {}
};
const allThemes = () => [...BUILTIN, ...loadCustom().map((c) => ({ ...mk(c), custom: true }))];

const RU = {
  tab: "Темы", title: "Темы оформления",
  desc: "Выберите цветовую тему Sharkord или создайте свою. Выбор сохраняется на этом устройстве.",
  def: "По умолчанию", create: "Создать тему", import: "Импорт", edit: "Изменить",
  editorNew: "Новая тема", editorEdit: "Редактирование темы",
  editorDesc: "Изменения видны сразу. Остальные оттенки подбираются автоматически.",
  name: "Название", base: "За основу", myTheme: "Моя тема",
  bg: "Фон", card: "Карточки и панели", surface: "Элементы и наведение", fg: "Текст", primary: "Акцент", danger: "Опасность",
  save: "Сохранить", cancel: "Отмена", del: "Удалить", copy: "Копировать код", copied: "Код скопирован",
  importPrompt: "Вставьте код темы", invalid: "Неверный код темы", confirmDel: "Удалить эту тему?", confirmShort: "Удалить?",
  animTitle: "Анимации", animDesc: "Плавные анимации по всему интерфейсу: окна и меню, отклик на нажатие, размытие фона. Выберите стиль и интенсивность.",
  animToggle: "Анимации интерфейса", animStyle: "Стиль появления окон", animLevel: "Интенсивность",
  animCustom: "Любые окна и меню", animCustomDesc: "Анимировать и нестандартные всплывающие окна, в том числе от других плагинов.",
  lvl_soft: "Мягкие", lvl_normal: "Обычные", lvl_bold: "Яркие",
  p_ios: "iOS", p_fade: "Плавное", p_slide: "Снизу", p_zoom: "Масштаб", p_blur: "Размытие", p_bounce: "Отскок",
};
const EN = {
  tab: "Themes", title: "Themes",
  desc: "Pick a color theme for Sharkord or create your own. The choice is saved on this device.",
  def: "Default", create: "Create theme", import: "Import", edit: "Edit",
  editorNew: "New theme", editorEdit: "Edit theme",
  editorDesc: "Changes apply instantly. The other shades are derived automatically.",
  name: "Name", base: "Based on", myTheme: "My theme",
  bg: "Background", card: "Cards and panels", surface: "Controls and hover", fg: "Text", primary: "Accent", danger: "Danger",
  save: "Save", cancel: "Cancel", del: "Delete", copy: "Copy code", copied: "Code copied",
  importPrompt: "Paste the theme code", invalid: "Invalid theme code", confirmDel: "Delete this theme?", confirmShort: "Delete?",
  animTitle: "Animations", animDesc: "Smooth animations across the whole interface: dialogs and menus, press feedback, blurred backdrops. Pick a style and intensity.",
  animToggle: "Interface animations", animStyle: "Popup style", animLevel: "Intensity",
  animCustom: "Any popup or menu", animCustomDesc: "Also animate custom popups, including ones from other plugins.",
  lvl_soft: "Soft", lvl_normal: "Normal", lvl_bold: "Bold",
  p_ios: "iOS", p_fade: "Fade", p_slide: "Slide up", p_zoom: "Zoom", p_blur: "Blur", p_bounce: "Bounce",
};
const isRu = () => {
  let l = "";
  try { l = localStorage.getItem("sharkord-language") || ""; } catch {}
  return /^ru/i.test(l || navigator.languages?.[0] || navigator.language || "");
};
const L = () => (isRu() ? RU : EN);

/* ---- applying a theme ---- */
const cssFor = (t) => {
  const v = {
    background: t.bg, foreground: t.fg, card: t.card, "card-foreground": t.fg,
    popover: t.card, "popover-foreground": t.fg, primary: t.primary, "primary-foreground": t.onPrimary,
    secondary: t.surface, "secondary-foreground": t.fg, muted: t.surface, "muted-foreground": t.sub,
    accent: t.surface, "accent-foreground": t.fg, destructive: t.danger, border: t.border,
    input: t.border, ring: t.primary, sidebar: t.card, "sidebar-foreground": t.fg,
    "sidebar-primary": t.primary, "sidebar-primary-foreground": t.onPrimary, "sidebar-accent": t.surface,
    "sidebar-accent-foreground": t.fg, "sidebar-border": t.border, "sidebar-ring": t.primary,
  };
  const body = Object.entries(v).map(([k, c]) => `--${k}:${c} !important;`).join("");
  return `html,body,:root,.dark,.light{${body}color-scheme:${t.dark === false ? "light" : "dark"} !important}`;
};
const getId = () => {
  try { return localStorage.getItem(KEY) || "default"; } catch { return "default"; }
};
const applyTheme = (t) => {
  let el = document.getElementById(STYLE_ID);
  if (!t || t.id === "default") return void el?.remove();
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = cssFor(t);
};
const apply = (id) => applyTheme(allThemes().find((x) => x.id === id) || BUILTIN[0]);
const choose = (id) => {
  try { localStorage.setItem(KEY, id); } catch {}
  apply(id);
};

/* ---- animations (separate setting, independent from the color theme) ---- */
const ANIM_KEY = "themes-plugin:anim";
const ANIM_STYLE_ID = "thm-anim-style";
// d = duration multiplier, press = scale while pressed, pop = start scale of the iOS preset
const LEVELS = {
  soft: { d: 0.8, press: 0.975, pop: 0.97 },
  normal: { d: 1, press: 0.96, pop: 0.94 },
  bold: { d: 1.25, press: 0.94, pop: 0.88 },
};
const EASE = "cubic-bezier(.32,.72,0,1)";
// how popups appear: "from" is the start state (the end state is whatever the element normally looks like)
const PRESETS = {
  ios: { ease: "cubic-bezier(.34,1.3,.64,1)", dur: 1.2, from: (k) => ({ opacity: 0, scale: k.pop }), out: (k) => ({ opacity: 0, scale: k.pop + 0.03 }) },
  fade: { ease: EASE, dur: 1, from: () => ({ opacity: 0 }), out: () => ({ opacity: 0 }) },
  slide: { ease: EASE, dur: 1.3, from: () => ({ opacity: 0, "margin-top": "28px" }), out: () => ({ opacity: 0, "margin-top": "14px" }) },
  zoom: { ease: "cubic-bezier(.2,.8,.2,1)", dur: 1.1, from: () => ({ opacity: 0, scale: 0.6 }), out: () => ({ opacity: 0, scale: 0.8 }) },
  blur: { ease: EASE, dur: 1.2, from: () => ({ opacity: 0, filter: "blur(14px)", scale: 1.05 }), out: () => ({ opacity: 0, filter: "blur(8px)" }) },
  bounce: { ease: "cubic-bezier(.34,1.56,.64,1)", dur: 1.5, from: () => ({ opacity: 0, scale: 0.3 }), out: () => ({ opacity: 0, scale: 0.7 }) },
};
const NEUTRAL = { opacity: "1", scale: "1", "margin-top": "0px", filter: "blur(0px)" };
const DEF_ANIM = { on: true, level: "normal", preset: "ios", custom: true };
const getAnim = () => {
  try {
    const o = JSON.parse(localStorage.getItem(ANIM_KEY) || "null");
    if (o && typeof o === "object") {
      return {
        on: typeof o.on === "boolean" ? o.on : DEF_ANIM.on,
        level: LEVELS[o.level] ? o.level : DEF_ANIM.level,
        preset: PRESETS[o.preset] ? o.preset : DEF_ANIM.preset,
        custom: typeof o.custom === "boolean" ? o.custom : DEF_ANIM.custom,
      };
    }
  } catch {}
  return { ...DEF_ANIM };
};
const saveAnim = (a) => {
  try { localStorage.setItem(ANIM_KEY, JSON.stringify(a)); } catch {}
};
const joinSel = (list, suffix = "") => list.map((s) => s + suffix).join(",");
const kfBody = (o) => Object.entries(o).map(([p, v]) => `${p}:${v}`).join(";");

const animCss = ({ level, preset }) => {
  const k = LEVELS[level];
  const P = PRESETS[preset];
  // everything that can be clicked / tapped
  const CLICK = ["button", "a[href]", "[role=button]", "[role=tab]", "[role=menuitem]", "[role=menuitemcheckbox]", "[role=menuitemradio]", "[role=option]", "[role=switch]", "[role=checkbox]", "[role=radio]", "summary"];
  const PRESS = ["button", "[role=button]", "[role=tab]", "[role=switch]", "[role=checkbox]", "[role=radio]"];
  const ROWS = ["[role=menuitem]", "[role=menuitemcheckbox]", "[role=menuitemradio]", "[role=option]", "summary"];
  // never touch drag & drop items: a transition would make them lag behind the cursor
  const OK = ':not([aria-roledescription="sortable"]):not([draggable="true"])';
  const LIVE = ':active:not(:disabled):not([aria-disabled="true"])';
  // known floating surfaces (shadcn / Radix); everything else is caught by the popup detector (.thm-pop)
  const POPS = ["dialog-content", "alert-dialog-content", "popover-content", "dropdown-menu-content", "dropdown-menu-sub-content", "context-menu-content", "context-menu-sub-content", "select-content", "menubar-content", "hover-card-content"].map((n) => `[data-slot="${n}"]`);
  const POPS_ALL = [...POPS, "[role=dialog]", "[role=alertdialog]", "[role=menu]", "[role=listbox]"];
  const OPEN = joinSel(POPS_ALL, "[data-state=open]");
  const CLOSED = joinSel([...POPS_ALL, '[data-slot="tooltip-content"]', ".thm-tip"], "[data-state=closed]");
  const SHEET = '[data-slot="sheet-content"]';
  const ORIGIN = "transform-origin:var(--radix-popper-transform-origin,50% 50%)";

  return `
:root{
  --thm-ease:${EASE};
  --thm-ease-p:${P.ease};
  --thm-t:calc(.4s * ${k.d});
  --thm-tf:calc(.26s * ${k.d});
  --thm-dur-p:calc(.4s * ${k.d} * ${P.dur});
  --thm-press:${k.press};
}
@keyframes thm-in{from{${kfBody(P.from(k))}}}
@keyframes thm-out{to{${kfBody(P.out(k))}}}
@keyframes thm-tip-in{from{opacity:0;scale:.92}}
@keyframes thm-overlay-in{from{opacity:0;backdrop-filter:blur(0) saturate(1);-webkit-backdrop-filter:blur(0) saturate(1)}to{opacity:1;backdrop-filter:blur(8px) saturate(1.15);-webkit-backdrop-filter:blur(8px) saturate(1.15)}}
@keyframes thm-overlay-out{from{opacity:1;backdrop-filter:blur(8px) saturate(1.15);-webkit-backdrop-filter:blur(8px) saturate(1.15)}to{opacity:0;backdrop-filter:blur(0) saturate(1);-webkit-backdrop-filter:blur(0) saturate(1)}}
@keyframes thm-view-in{from{opacity:0;translate:0 10px}to{opacity:1;translate:0 0}}
@keyframes thm-check-in{from{opacity:0;scale:.4}to{opacity:1;scale:1}}

/* taps: soft color/shadow changes + iOS "press" feedback */
${joinSel(CLICK, OK)}{transition:all var(--thm-tf) var(--thm-ease) !important;-webkit-tap-highlight-color:transparent}
${joinSel(PRESS, OK + LIVE)}{scale:var(--thm-press)}
${joinSel(ROWS, OK + LIVE)}{scale:calc(1 - (1 - var(--thm-press)) / 2)}
input,textarea,select{transition:border-color var(--thm-tf) var(--thm-ease),box-shadow var(--thm-tf) var(--thm-ease),background-color var(--thm-tf) var(--thm-ease) !important}

/* switches and checkboxes: springy */
[data-slot="switch-thumb"]{transition:transform calc(var(--thm-t) * 1.1) cubic-bezier(.34,1.3,.64,1),translate calc(var(--thm-t) * 1.1) cubic-bezier(.34,1.3,.64,1) !important}
[data-slot="checkbox-indicator"]{animation:thm-check-in var(--thm-t) cubic-bezier(.34,1.3,.64,1) both}

/* dialogs, menus, popovers: known ones by attributes, any other popup by the .thm-pop class set by the detector */
${OPEN},.thm-pop:not([data-state=closed]){animation:thm-in var(--thm-dur-p) var(--thm-ease-p) backwards !important;${ORIGIN}}
[data-slot="tooltip-content"]:not([data-state=closed]),.thm-tip:not([data-state=closed]){animation:thm-tip-in calc(var(--thm-t) * .6) var(--thm-ease) backwards !important;${ORIGIN}}
${CLOSED}{animation:thm-out calc(var(--thm-t) * .55) var(--thm-ease) both !important}

/* dimmed backdrop gets the frosted-glass blur */
[data-slot$="-overlay"][data-state=open],.thm-backdrop{animation:thm-overlay-in var(--thm-t) var(--thm-ease) both !important}
[data-slot$="-overlay"][data-state=closed]{animation:thm-overlay-out calc(var(--thm-t) * .6) var(--thm-ease) both !important}

/* side sheets keep their slide, only the curve becomes the iOS one */
${SHEET}[data-state=open],${SHEET}[data-state=closed]{animation-timing-function:var(--thm-ease) !important;animation-duration:calc(var(--thm-t) * 1.3) !important}

/* switching pages / tabs */
[data-slot="tabs-content"][data-state=active],.thm-view-in{animation:thm-view-in calc(var(--thm-t) * 1.3) var(--thm-ease) both}

@media (prefers-reduced-motion:reduce){:root{--thm-t:.01s;--thm-tf:.01s;--thm-dur-p:.01s;--thm-press:1}}
`;
};
const applyAnim = (a = getAnim()) => {
  let el = document.getElementById(ANIM_STYLE_ID);
  if (!a.on) return void el?.remove();
  if (!el) {
    el = document.createElement("style");
    el.id = ANIM_STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = animCss(a);
};
// restart the "page appears" animation on an element
const replay = (e) => {
  e.classList.remove("thm-view-in");
  void e.offsetWidth;
  e.classList.add("thm-view-in");
};

/* ---- popup detector: animates custom popups/menus/modals (also from other plugins) ---- */
const POP_SEL = '[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],[aria-modal=true],dialog[open],[popover],[data-radix-popper-content-wrapper]';
const SKIP_SEL = "[data-thm-panel],[data-thm-entry],[data-sonner-toast],[data-sonner-toaster]";
const ROOT_ID = /^(root|app|__next|__nuxt|svelte|q-app)$/i;
const SKIP_TAG = /^(STYLE|SCRIPT|LINK|META|NOSCRIPT|TEMPLATE)$/;
const isClear = (c) => !c || c === "transparent" || /(,\s*0|\/\s*0)\)$/.test(c);
const isFloating = (n) => {
  const cs = getComputedStyle(n);
  return (cs.position === "fixed" || cs.position === "absolute") && (parseInt(cs.zIndex, 10) || 0) >= 40;
};
const coversScreen = (n) => {
  const r = n.getBoundingClientRect();
  return r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95;
};
const markPop = (n) => {
  if (!n || n.nodeType !== 1 || n.dataset.thmPop) return;
  // popper wrappers carry the positioning transform: animate their content instead
  if (n.hasAttribute("data-radix-popper-content-wrapper")) return markPop(n.firstElementChild);
  n.dataset.thmPop = "1";
  if (n.matches('[data-slot$="-overlay"]')) return;
  if (n.matches('[role=tooltip],[data-slot="tooltip-content"]')) return void n.classList.add("thm-tip");
  const modal = n.matches("[role=dialog],[role=alertdialog],[aria-modal=true],dialog");
  if (!modal && coversScreen(n)) {
    // full-screen layer = backdrop: fade it (only if it is actually visible), pop whatever sits inside
    if (!isClear(getComputedStyle(n).backgroundColor)) n.classList.add("thm-backdrop");
    Array.from(n.children).forEach((c) => !coversScreen(c) && markPop(c));
  } else n.classList.add("thm-pop");
};
const tagPopup = (n) => {
  if (SKIP_TAG.test(n.tagName) || n.closest(SKIP_SEL)) return;
  if (n.matches(POP_SEL)) return markPop(n);
  const par = n.parentElement;
  const near = par === document.body || par?.parentElement === document.body; // portals live here
  if (near) {
    if (n.id && ROOT_ID.test(n.id)) return;
    if (isFloating(n)) return markPop(n);
    const hit = n.querySelector(POP_SEL);
    if (hit) markPop(hit);
    return;
  }
  // deeper in the tree: only absolutely/fixed positioned layers with a popup-like z-index
  if (/\b(fixed|absolute)\b/.test(n.getAttribute("class") || "") && isFloating(n)) markPop(n);
};
const popObserver = new MutationObserver((muts) => {
  const a = getAnim();
  if (!a.on || !a.custom) return;
  for (const m of muts) {
    for (const n of m.addedNodes) {
      if (n.nodeType === 1) {
        try { tagPopup(n); } catch {}
      }
    }
  }
});

/* ---- settings tab UI ---- */
const PALETTE =
  '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>';
const CLS = {
  card: "bg-card text-card-foreground flex flex-col gap-6 rounded-xl border py-6 shadow-sm",
  head: "grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6",
  title: "leading-none font-semibold",
  desc: "text-muted-foreground text-sm",
  body: "px-6",
  input: "placeholder:text-muted-foreground border-input h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base shadow-xs outline-none md:text-sm",
  btn: "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 shrink-0 outline-none h-9 px-4 py-2",
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  ghost: "border hover:bg-accent hover:text-accent-foreground",
  danger: "bg-destructive text-white hover:bg-destructive/90",
};
const el = (tag, style, text, cls) => {
  const e = document.createElement(tag);
  if (style) e.style.cssText = style;
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const button = (text, cls, onClick) => {
  const b = el("button", null, text, `${CLS.btn} ${cls}`);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
};

const tile = (t, onPick, onEdit, onDelete) => {
  const wrap = el("div", "position:relative");
  const b = el("button", "display:flex;flex-direction:column;overflow:hidden;padding:0;width:100%;text-align:left;cursor:pointer;background:transparent;border-radius:12px;border:2px solid var(--border);transition:border-color .15s");
  b.type = "button";
  b.dataset.thmId = t.id;
  const p = t.id === "default" ? { bg: "#0a0a0a", card: "#171717", surface: "#262626", fg: "#fafafa", primary: "#e5e5e5" } : t;
  const pv = el("div", `display:flex;gap:6px;height:68px;padding:8px;background:${p.bg}`);
  const main = el("div", "flex:1;display:flex;flex-direction:column;gap:5px;justify-content:center");
  main.append(
    el("div", `height:8px;width:80%;border-radius:4px;background:${p.fg};opacity:.85`),
    el("div", `height:8px;width:55%;border-radius:4px;background:${p.surface}`),
    el("div", `height:10px;width:40%;border-radius:5px;background:${p.primary}`),
  );
  pv.append(el("div", `width:28%;border-radius:6px;background:${p.card}`), main);
  b.append(pv, el("div", "padding:8px 10px;font-size:13px;font-weight:500;color:var(--foreground);white-space:nowrap;overflow:hidden;text-overflow:ellipsis", t.name ?? L().def));
  b.addEventListener("click", () => onPick(t.id));
  wrap.appendChild(b);
  if (t.custom) {
    // Sharkord style: lucide icons (stroke = currentColor), small ghost buttons with the card colours
    const ICON = {
      pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
      trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    };
    const svg = (k) => `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${ICON[k]}</svg>`;
    const BASE = "position:absolute;top:6px;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;min-width:28px;padding:0 7px;border-radius:calc(var(--radius, 10px) - 2px);border:1px solid var(--border);background:var(--card);cursor:pointer;font-size:12px;font-weight:500;line-height:1;transition:color .15s,background-color .15s,border-color .15s;";
    const ghost = (b, hoverColor) => {
      const rest = () => { b.style.color = "var(--muted-foreground, var(--foreground))"; b.style.background = "var(--card)"; b.style.borderColor = "var(--border)"; };
      rest();
      b.addEventListener("mouseenter", () => { if (!b.dataset.armed) { b.style.color = hoverColor; b.style.background = "var(--accent, var(--surface, var(--card)))"; } });
      b.addEventListener("mouseleave", () => { if (!b.dataset.armed) rest(); });
      b.rest = rest;
    };
    const e = el("button", BASE + "right:6px");
    e.type = "button";
    e.title = L().edit;
    e.setAttribute("aria-label", L().edit);
    e.innerHTML = svg("pencil");
    ghost(e, "var(--foreground)");
    e.addEventListener("click", (ev) => (ev.stopPropagation(), onEdit(t)));
    wrap.appendChild(e);
    // delete: first click arms the button (no window.confirm - it is blocked in some clients), second click deletes
    const d = el("button", BASE + "right:40px");
    d.type = "button";
    d.title = L().del;
    d.setAttribute("aria-label", L().del);
    d.innerHTML = svg("trash");
    ghost(d, "var(--destructive, #ef4444)");
    let timer = 0;
    d.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (d.dataset.armed) { clearTimeout(timer); onDelete(t); return; }
      d.dataset.armed = "1";
      d.innerHTML = svg("trash") + `<span>${L().confirmShort}</span>`;
      d.style.background = "var(--destructive, #dc2626)";
      d.style.borderColor = "var(--destructive, #dc2626)";
      d.style.color = "#fff";
      timer = setTimeout(() => { delete d.dataset.armed; d.innerHTML = svg("trash"); d.rest(); }, 3000);
    });
    wrap.appendChild(d);
  }
  return wrap;
};

const buildPanel = () => {
  const root = el("div", "display:flex;flex-direction:column;gap:24px");
  let ed = null; // theme being edited: { id|null, name, bg, card, surface, fg, primary, danger }

  const toast = (host, msg) => {
    const t = el("span", null, msg, CLS.desc);
    host.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  };
  const startEdit = (t) => {
    const base = t && t.id !== "default" ? t : allThemes().find((x) => x.id === getId() && x.id !== "default") || BUILTIN[1];
    ed = { id: t && t.custom ? t.id : null, name: t && t.custom ? t.name : L().myTheme };
    FIELDS.forEach((f) => (ed[f] = base[f]));
    applyTheme(mk(ed));
    render();
  };
  const removeTheme = (id) => {
    saveCustom(loadCustom().filter((x) => x.id !== id));
    if (getId() === id) choose("default");
    if (ed && ed.id === id) ed = null;
    apply(getId());
    render();
  };
  const closeEdit = () => {
    ed = null;
    apply(getId());
    render();
  };
  const importTheme = () => {
    const raw = window.prompt(L().importPrompt);
    if (!raw) return;
    try {
      const o = JSON.parse(raw);
      if (!FIELDS.every((f) => HEX_RE.test(o[f]))) throw 0;
      const c = { id: "c" + Date.now().toString(36), name: String(o.name || L().myTheme).slice(0, 40) };
      FIELDS.forEach((f) => (c[f] = o[f].toLowerCase()));
      saveCustom([...loadCustom(), c]);
      choose(c.id);
      render();
    } catch {
      window.alert(L().invalid);
    }
  };

  const gridCard = () => {
    const T = L();
    const card = el("div", null, null, CLS.card);
    const head = el("div", null, null, CLS.head);
    const row = el("div", "display:flex;align-items:flex-start;justify-content:space-between;gap:12px");
    const txt = el("div", "display:grid;gap:6px");
    txt.append(el("div", null, T.title, CLS.title), el("div", null, T.desc, CLS.desc));
    const acts = el("div", "display:flex;gap:8px;flex-shrink:0");
    acts.append(button(T.import, CLS.ghost, importTheme), button("+ " + T.create, CLS.primary, () => startEdit(null)));
    row.append(txt, acts);
    head.appendChild(row);
    const body = el("div", "display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px", null, CLS.body);
    const mark = (id) => body.querySelectorAll("[data-thm-id]").forEach((b) => (b.style.borderColor = b.dataset.thmId === id ? "var(--primary)" : "var(--border)"));
    const pick = (id) => {
      choose(id);
      if (ed) (ed = null), render();
      else mark(id);
    };
    allThemes().forEach((t) => body.appendChild(tile(t, pick, startEdit, (x) => removeTheme(x.id))));
    mark(getId());
    card.append(head, body);
    return card;
  };

  const editorCard = () => {
    const T = L();
    const card = el("div", null, null, CLS.card);
    const head = el("div", null, null, CLS.head);
    head.append(el("div", null, ed.id ? T.editorEdit : T.editorNew, CLS.title), el("div", null, T.editorDesc, CLS.desc));
    const body = el("div", "display:flex;flex-direction:column;gap:16px", null, CLS.body);

    const nameIn = el("input", null, null, CLS.input);
    nameIn.value = ed.name;
    nameIn.maxLength = 40;
    nameIn.addEventListener("input", () => (ed.name = nameIn.value));

    const sel = el("select", null, null, CLS.input);
    sel.style.background = "var(--card)";
    const o0 = el("option", null, "—");
    o0.value = "";
    sel.appendChild(o0);
    allThemes().filter((t) => t.id !== "default").forEach((t) => {
      const o = el("option", null, t.name);
      o.value = t.id;
      sel.appendChild(o);
    });
    sel.addEventListener("change", () => {
      const t = allThemes().find((x) => x.id === sel.value);
      if (!t) return;
      FIELDS.forEach((f) => (ed[f] = t[f]));
      applyTheme(mk(ed));
      render();
    });

    const lab = (text, child) => {
      const w = el("div", "display:flex;flex-direction:column;gap:6px");
      w.append(el("label", null, text, "text-sm font-medium"), child);
      return w;
    };
    const top = el("div", "display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px");
    top.append(lab(T.name, nameIn), lab(T.base, sel));

    const colors = el("div", "display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px");
    FIELDS.forEach((f) => {
      const inp = el("input", "width:44px;height:34px;padding:0;border:1px solid var(--border);border-radius:6px;background:transparent;cursor:pointer");
      inp.type = "color";
      inp.value = ed[f];
      const code = el("span", "font-family:monospace;font-size:12px", ed[f], CLS.desc);
      inp.addEventListener("input", () => {
        ed[f] = inp.value;
        code.textContent = inp.value;
        applyTheme(mk(ed));
      });
      const r = el("div", "display:flex;align-items:center;gap:10px");
      r.append(inp, el("div", "display:flex;flex-direction:column;gap:2px"));
      r.lastChild.append(el("span", null, T[f], "text-sm font-medium"), code);
      colors.appendChild(r);
    });

    const msg = el("span", "margin-left:4px");
    const acts = el("div", "display:flex;flex-wrap:wrap;align-items:center;gap:8px");
    acts.append(
      button(T.save, CLS.primary, () => {
        const list = loadCustom();
        const c = { id: ed.id || "c" + Date.now().toString(36), name: ed.name.trim() || T.myTheme };
        FIELDS.forEach((f) => (c[f] = ed[f].toLowerCase()));
        saveCustom(ed.id ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]);
        choose(c.id);
        ed = null;
        render();
      }),
      button(T.cancel, CLS.ghost, closeEdit),
      button(T.copy, CLS.ghost, async () => {
        const o = { name: ed.name };
        FIELDS.forEach((f) => (o[f] = ed[f]));
        try {
          await navigator.clipboard.writeText(JSON.stringify(o));
          toast(acts, T.copied);
        } catch {
          window.prompt(T.copy, JSON.stringify(o));
        }
      }),
    );
    if (ed.id) {
      const delBtn = button(T.del, CLS.danger, () => {
        if (delBtn.dataset.armed) return removeTheme(ed.id);
        delBtn.dataset.armed = "1";
        delBtn.textContent = T.confirmShort;
        setTimeout(() => { delete delBtn.dataset.armed; delBtn.textContent = T.del; }, 3000);
      });
      acts.appendChild(delBtn);
    }
    body.append(top, colors, acts);
    card.append(head, body);
    return card;
  };

  const animCard = () => {
    const T = L();
    const card = el("div", null, null, CLS.card);
    const head = el("div", null, null, CLS.head);
    head.append(el("div", null, T.animTitle, CLS.title), el("div", null, T.animDesc, CLS.desc));
    const body = el("div", "display:flex;flex-direction:column;gap:18px", null, CLS.body);

    // iOS-like switch (used for the main toggle and the "any popup" option)
    const makeSwitch = (onClick) => {
      const sw = el("button", "position:relative;flex-shrink:0;width:51px;height:31px;border-radius:999px;border:0;padding:0;cursor:pointer;transition:background-color .3s cubic-bezier(.32,.72,0,1)");
      sw.type = "button";
      sw.setAttribute("role", "switch");
      const knob = el("span", "position:absolute;top:2px;left:2px;width:27px;height:27px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .45s cubic-bezier(.34,1.3,.64,1)");
      sw.appendChild(knob);
      sw.addEventListener("click", onClick);
      const update = (on) => {
        sw.setAttribute("aria-checked", String(on));
        sw.style.background = on ? "var(--primary)" : "color-mix(in srgb, var(--muted-foreground) 45%, var(--card))";
        knob.style.transform = on ? "translateX(20px)" : "translateX(0)";
      };
      return { sw, update };
    };
    const rowOf = (title, sub, sw) => {
      const r = el("div", "display:flex;align-items:center;justify-content:space-between;gap:12px");
      const t = el("div", "display:flex;flex-direction:column;gap:2px");
      t.appendChild(el("span", null, title, "text-sm font-medium"));
      if (sub) t.appendChild(el("span", null, sub, CLS.desc));
      r.append(t, sw);
      return r;
    };
    const section = (title, child) => {
      const w = el("div", "display:flex;flex-direction:column;gap:8px");
      w.append(el("span", null, title, "text-sm font-medium"), child);
      return w;
    };

    const main = makeSwitch(() => set({ on: !getAnim().on }));
    const custom = makeSwitch(() => set({ custom: !getAnim().custom }));

    // style tiles with live preview
    const tiles = el("div", "display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px");
    const play = (box, key) => {
      const k = LEVELS[getAnim().level];
      const P = PRESETS[key];
      const from = P.from(k);
      const to = {};
      Object.keys(from).forEach((p) => (to[p] = NEUTRAL[p]));
      const camel = (o) => Object.fromEntries(Object.entries(o).map(([p, v]) => [p.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase()), String(v)]));
      try {
        box.animate([camel(from), camel(to)], { duration: 400 * k.d * P.dur, easing: P.ease });
      } catch {}
    };
    const tileBtns = Object.keys(PRESETS).map((key) => {
      const b = el("button", "display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 8px;border-radius:12px;border:2px solid var(--border);background:transparent;color:var(--foreground);cursor:pointer;font-size:13px;font-weight:500");
      b.type = "button";
      const stage = el("div", "height:34px;width:100%;display:flex;align-items:center;justify-content:center;overflow:hidden");
      const box = el("div", "width:46px;height:28px;border-radius:8px;background:var(--primary)");
      stage.appendChild(box);
      b.append(stage, el("span", null, T["p_" + key]));
      b.addEventListener("click", () => {
        set({ preset: key });
        play(box, key);
      });
      b.addEventListener("pointerenter", () => play(box, key));
      tiles.appendChild(b);
      return [key, b];
    });

    // intensity
    const seg = el("div", "display:flex;gap:4px;padding:3px;border-radius:10px;width:fit-content;max-width:100%;background:var(--muted)");
    const segBtns = Object.keys(LEVELS).map((key) => {
      const b = button(T["lvl_" + key], "", () => set({ level: key }));
      b.style.cssText += ";height:30px;padding:0 14px;border-radius:8px";
      seg.appendChild(b);
      return [key, b];
    });

    const rest = el("div", "display:flex;flex-direction:column;gap:18px;transition:opacity .3s");
    rest.append(
      section(T.animStyle, tiles),
      section(T.animLevel, seg),
      rowOf(T.animCustom, T.animCustomDesc, custom.sw),
    );

    const refresh = () => {
      const a = getAnim();
      main.update(a.on);
      custom.update(a.custom);
      tileBtns.forEach(([key, b]) => (b.style.borderColor = key === a.preset ? "var(--primary)" : "var(--border)"));
      segBtns.forEach(([key, b]) => {
        const on = key === a.level;
        b.style.background = on ? "var(--primary)" : "transparent";
        b.style.color = on ? "var(--primary-foreground)" : "var(--foreground)";
      });
      rest.style.opacity = a.on ? "1" : ".4";
      rest.style.pointerEvents = a.on ? "" : "none";
    };
    const set = (patch) => {
      const a = { ...getAnim(), ...patch };
      saveAnim(a);
      applyAnim(a);
      refresh();
    };
    refresh();

    body.append(rowOf(T.animToggle, null, main.sw), rest);
    card.append(head, body);
    return card;
  };

  const render = () => {
    root.textContent = "";
    root.appendChild(gridCard());
    root.appendChild(animCard());
    if (ed) root.appendChild(editorCard());
  };
  render();
  return root;
};

const ITEM = "button,a,[role=button],[role=tab],li";
const KEYS = "svg.lucide-headphones,svg.lucide-headset,svg.lucide-key-round,svg.lucide-key";

const injectTab = (bell) => {
  const tpl = bell.closest(ITEM);
  if (!tpl) return;
  // smallest ancestor that also holds the other user-settings icons = the sidebar group
  let root = tpl.parentElement;
  for (let i = 0; i < 4 && root && !root.querySelector(KEYS); i++) root = root.parentElement;
  if (!root || !root.querySelector(KEYS) || root.querySelector("[data-thm-entry]")) return;
  // widen to the whole sidebar (so the tab lands after plugin tabs like Soundboard)
  while (root.parentElement && root.parentElement.offsetWidth > 0 && root.parentElement.offsetWidth <= 400) root = root.parentElement;

  // content area = first big sibling to the right of the sidebar
  let content = null;
  for (let h = root, i = 0; h && i < 6 && !content; i++, h = h.parentElement) {
    const sib = h.nextElementSibling;
    if (sib && sib.offsetWidth > 300) content = sib;
  }
  const page = content && (content.querySelector("main")?.firstElementChild || content.firstElementChild || content);
  if (!page) {
    if (!window.__thmWarned) console.info("[themes] user settings found, but the content area was not located"), (window.__thmWarned = 1);
    return;
  }

  // never stack: drop leftovers from an earlier injection (React may re-render the sidebar)
  document.querySelectorAll("[data-thm-entry],[data-thm-panel]").forEach((e) => e.remove());
  const items = Array.from(root.querySelectorAll(tpl.tagName)).filter((x) => x.querySelector("svg,img"));
  const anchor = items.find((x) => x.querySelector("svg.lucide-user")) || items[0] || tpl;
  const entry = tpl.cloneNode(true);
  entry.dataset.thmEntry = "1";
  entry.classList.remove("bg-accent", "font-medium");
  entry.removeAttribute("id");
  const ic = entry.querySelector("svg");
  if (ic) {
    ic.setAttribute("class", "lucide lucide-palette h-4 w-4 shrink-0");
    ic.innerHTML = PALETTE;
  }
  const leaf = Array.from(entry.querySelectorAll("*")).filter((e) => !e.children.length && e.textContent.trim()).pop();
  if (leaf) leaf.textContent = L().tab;
  else entry.append(L().tab);
  anchor.after(entry); // right after "Profile"

  const panel = el("div");
  panel.className = page.className;
  panel.style.display = "none";
  panel.dataset.thmPanel = "1";
  panel.appendChild(buildPanel());
  page.after(panel);

  let on = false;
  let prev = null;
  const open = () => {
    if (on) return;
    on = true;
    prev = root.querySelector(".bg-accent:not([data-thm-entry])");
    prev?.classList.remove("bg-accent", "font-medium");
    entry.classList.add("bg-accent", "font-medium");
    page.style.display = "none";
    panel.style.display = "";
    replay(panel);
  };
  const close = () => {
    if (!on) return;
    on = false;
    entry.classList.remove("bg-accent", "font-medium");
    prev?.classList.add("bg-accent", "font-medium");
    panel.style.display = "none";
    page.style.display = "";
    replay(page);
  };
  entry.addEventListener("click", (e) => (e.preventDefault(), e.stopPropagation(), open()));
  root.addEventListener("click", (e) => {
    const b = e.target.closest(ITEM);
    if (b && b !== entry) close();
  }, true);
};

/* ---- observer ---- */
/* ---- plugin icon: the host shows a generic cube for the plugin (sidebar plugin list, plugin manager card);
   put the same palette icon the "Themes" tab uses next to it ---- */
const PLUGIN_TITLE = "Themes";
const SKIP_ICON = "[data-thm-entry],[data-thm-panel]";
const putIcon = (svg) => {
  if (svg.hasAttribute("data-thm-hidden") || svg.hasAttribute("data-thm-icon") || !svg.parentNode) return;
  const ic = svg.cloneNode(false); // same size / stroke / classes as the cube
  ic.setAttribute("class", ((svg.getAttribute("class") || "").replace(/lucide-[\w-]+/g, "").trim() + " lucide lucide-palette").trim());
  ic.innerHTML = PALETTE;
  ic.setAttribute("data-thm-icon", "1");
  svg.setAttribute("data-thm-hidden", "1");
  svg.style.display = "none";
  svg.parentNode.insertBefore(ic, svg);
};
const swapPluginIcon = () => {
  // sidebar plugin list: an entry named like the plugin, with its icon
  for (const e of document.querySelectorAll("button, a, li, [role='menuitem'], [data-testid='settings-sidebar-entry']")) {
    if (e.closest(SKIP_ICON) || (e.textContent || "").trim() !== PLUGIN_TITLE) continue;
    const svg = e.querySelector("svg:not([data-thm-icon])");
    if (svg) putIcon(svg);
  }
  // plugin manager card: the tile BEFORE the title (icons after it - author, links - are never touched), the biggest one
  for (const t of document.querySelectorAll("h1,h2,h3,h4,h5,p,span,div")) {
    if (t.children.length || (t.textContent || "").trim() !== PLUGIN_TITLE) continue;
    if (t.closest(SKIP_ICON + ",button,a,nav,aside")) continue;
    let a = t.parentElement;
    for (let i = 0; a && a !== document.body && i < 6; i++, a = a.parentElement) {
      if (a.querySelector("svg[data-thm-icon]")) break;
      let svg = null, best = 0;
      for (const s of a.querySelectorAll("svg")) {
        if (s.hasAttribute("data-thm-hidden") || s.closest("button,[role='switch'],a")) continue;
        if (!(t.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_PRECEDING)) continue;
        const w = s.getBoundingClientRect().width;
        if (w > best) { best = w; svg = s; }
      }
      if (!svg) continue;
      putIcon(svg);
      break;
    }
  }
};
const unswapPluginIcon = () => {
  document.querySelectorAll("svg[data-thm-icon]").forEach((i) => i.remove());
  document.querySelectorAll("svg[data-thm-hidden]").forEach((s) => { s.style.display = ""; s.removeAttribute("data-thm-hidden"); });
};
const scan = () => {
  document.querySelectorAll("svg.lucide-bell").forEach(injectTab);
  try { swapPluginIcon(); } catch (e) { console.error("[themes] icon", e); }
};
let raf = 0;
const observer = new MutationObserver(() => {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    try { scan(); } catch (e) { console.error("[themes]", e); }
  });
});

window.__THEMES_PATCH__?.dispose?.();
console.info("[themes] loaded");
apply(getId());
applyAnim();
popObserver.observe(document.body, { childList: true, subtree: true });
observer.observe(document.body, { childList: true, subtree: true });
scan();
window.__THEMES_PATCH__ = {
  dispose() {
    observer.disconnect();
    popObserver.disconnect();
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ANIM_STYLE_ID)?.remove();
    unswapPluginIcon();
    document.querySelectorAll("[data-thm-entry],[data-thm-panel]").forEach((e) => e.remove());
  },
};

export const components = {};
export const tabs = [];
