// The prompt box and its @Image / @Video mentions.
import { KINDS, LABEL, esc } from "../core/format.js";
import { state, els } from "../core/state.js";
import { thumbHTML } from "./references.js";
import { updateHint, generate } from "./generate.js";

// ═════════ Composer: prompt + @mentions ═════════
const MENTION_RE = /@(Image|Video|Audio)(\d+)/g;
const labelsFor = () => KINDS.flatMap((k) => state.refs[k].map((r, i) => ({ kind: k, label: `${LABEL[k]}${i + 1}`, ref: r })));
function mentionValid(kindWord, n) {
  const k = kindWord.toLowerCase();
  return n >= 1 && n <= state.refs[k].length;
}
function highlight(text) {
  let out = "", last = 0;
  text.replace(MENTION_RE, (m, kw, num, idx) => {
    out += esc(text.slice(last, idx));
    const ok = mentionValid(kw, Number(num));
    out += `<mark class="${ok ? "k-" + kw.toLowerCase() : "bad"}">${esc(m)}</mark>`;
    last = idx + m.length;
    return m;
  });
  return out + esc(text.slice(last)) + "\n";
}
function autoGrow() {
  const t = els.prompt;
  t.style.height = "auto";
  t.style.height = Math.min(220, Math.max(52, t.scrollHeight + 2)) + "px";
}
function syncPrompt() {
  els.hl.innerHTML = highlight(els.prompt.value);
  autoGrow();
  els.hl.scrollTop = els.prompt.scrollTop;
  updateHint();
}
els.prompt.addEventListener("input", () => { state.skipMentionCheck = false; syncPrompt(); updateMentionMenu(); });
els.prompt.addEventListener("scroll", () => { els.hl.scrollTop = els.prompt.scrollTop; });
els.prompt.addEventListener("click", updateMentionMenu);
els.prompt.addEventListener("blur", () => setTimeout(() => (els.menu.hidden = true), 150));

let menuItems = [], menuIndex = 0;
function updateMentionMenu() {
  const pos = els.prompt.selectionStart;
  const before = els.prompt.value.slice(0, pos);
  const m = before.match(/(^|[\s(\[{"'])@(\w*)$/);
  const all = labelsFor();
  if (!m || !all.length) { els.menu.hidden = true; return; }
  const q = m[2].toLowerCase();
  menuItems = all.filter((x) => x.label.toLowerCase().startsWith(q));
  if (!menuItems.length) { els.menu.hidden = true; return; }
  menuIndex = Math.min(menuIndex, menuItems.length - 1);
  els.menu.innerHTML = menuItems.map((x, i) => `
    <button class="mention-item ${i === menuIndex ? "is-on" : ""}" data-i="${i}" role="option">
      <span class="mention-thumb">${thumbHTML(x.ref)}</span>
      <span><b>@${esc(x.label)}</b><small>${esc(x.ref.name)}</small></span>
    </button>`).join("");
  els.menu.hidden = false;
}
function insertMention(label) {
  const t = els.prompt, pos = t.selectionStart;
  const before = t.value.slice(0, pos).replace(/@(\w*)$/, "");
  const after = t.value.slice(pos);
  const ins = `@${label}${after.startsWith(" ") ? "" : " "}`;
  t.value = before + ins + after;
  const caret = before.length + ins.length;
  t.setSelectionRange(caret, caret);
  els.menu.hidden = true;
  syncPrompt(); t.focus();
}
function insertAtCaret(text) {
  const t = els.prompt;
  const s = t.selectionStart ?? t.value.length, e = t.selectionEnd ?? t.value.length;
  const pre = t.value.slice(0, s), post = t.value.slice(e);
  const pad = pre && !/\s$/.test(pre) ? " " : "";
  const ins = pad + text + (post.startsWith(" ") ? "" : " ");
  t.value = pre + ins + post;
  t.setSelectionRange(pre.length + ins.length, pre.length + ins.length);
  syncPrompt(); t.focus();
}
els.menu.addEventListener("mousedown", (e) => {
  const b = e.target.closest(".mention-item"); if (!b) return;
  e.preventDefault(); insertMention(menuItems[Number(b.dataset.i)].label);
});
els.prompt.addEventListener("keydown", (e) => {
  if (!els.menu.hidden && menuItems.length) {
    if (e.key === "ArrowDown") { e.preventDefault(); menuIndex = (menuIndex + 1) % menuItems.length; updateMentionMenu(); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); menuIndex = (menuIndex - 1 + menuItems.length) % menuItems.length; updateMentionMenu(); return; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(menuItems[menuIndex].label); return; }
    if (e.key === "Escape") { els.menu.hidden = true; return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); generate(); }
});

export { MENTION_RE, labelsFor, mentionValid, syncPrompt, insertAtCaret };
