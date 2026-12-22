// What Seifo may not do with the mouse and the keyboard, whatever the AI plans. What it sees on the screen is written by others, so these rules do not depend on the AI.
/** Where commands run, and other assistants that can run them. */
const COMMANDS = /^(powershell(_ise)?|pwsh|cmd|windowsterminal|openconsole|conhost|wsl|wslhost|mintty|bash|regedit|mmc|taskmgr|claude|teamviewer.*|anydesk)$/i, COMMAND_TITLES = /cmd\.exe|powershell|git bash|mingw/i;
/** Where passwords, money and the protection of the computer are. */
const PRIVATE = /^(sechealthui|securityhealth\w*|consent|credentialuibroker|1password|bitwarden|keepass\w*|lastpass|dashlane|nordpass|protonpass|authy.*|ledger.*|exodus|electrum.*)$/i;
const PRIVATE_TITLES = /password|passwort|trust wallet|metamask|phantom|binance|coinbase|bybit|paypal|instapay|\bwallet\b|\bbank(ing)?\b|checkout|payment|كلم[ةه] ?(ال)?(سر|مرور)|بنك|البنك|محفظ[ةه]|الدفع|المدفوعات/i;
type Named = { app: string; title: string };
/** The CRM itself is one of them: he must not press his own Confirm. */
export const kindOf = (w: Named): 'crm' | 'commands' | 'private' | null =>
  /seifo crm/i.test(w.title) ? 'crm' : PRIVATE.test(w.app) || PRIVATE_TITLES.test(w.title) ? 'private' : COMMANDS.test(w.app) || COMMAND_TITLES.test(w.title) ? 'commands' : null;
export function offLimits(w: Named): string | null {
  const k = kindOf(w);
  return k && (k === 'crm' ? 'the CRM itself. Seifo does not press its buttons, so nothing is confirmed without the owner' : `“${w.title.slice(0, 60)}”. Windows with commands, passwords or money are for the owner only`);
}

/** Buttons that finish something for good. Before these he stops and asks. */
const FINAL = /\b(send|submit|post|publish|share|buy|pay|order|purchase|checkout|subscribe|confirm|accept|agree|allow|approve|authori[sz]e|delete|remove|erase|discard|empty|uninstall|install|format|reset|sign ?(in|up|out)|log ?(in|out)|transfer|withdraw|donate|call|invite|unfollow|unsubscribe|block|report|save changes|shut ?down|restart)\b|^(ok|yes|run|نعم|تمام|أيوه|تشغيل)$|[إا]رسال|[اأ]رسل|[إا]بعت|نشر|شراء|[إا]شتر|ادفع|دفع|اطلب|ت[أا]كيد|موافق|قبول|سماح|حذف|[إا]?مسح|[إا]زال[ةه]|تسجيل|تحويل|اتصال|دعو[ةه]/i;
export const isFinal = (name: string) => FINAL.test(name.trim());

/** Fields where Enter only searches or opens. Anywhere else it may send a message. */
export const isSearch = (c: { name: string; type: string }) => /search|address|find|url|بحث|ابحث|عنوان/i.test(c.name) && !/e-?mail|street|البريد/i.test(c.name);

const VK: Record<string, number> = { ctrl: 0x11, shift: 0x10, alt: 0x12, win: 0x5b, enter: 0x0d, tab: 9, escape: 0x1b, esc: 0x1b, space: 0x20, backspace: 8, delete: 0x2e, up: 0x26, down: 0x28, left: 0x25, right: 0x27, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, plus: 0xbb, minus: 0xbd, f2: 0x71, f3: 0x72, f5: 0x74, f11: 0x7a };
/** Every key that exists here. "win+r", "ctrl+shift+esc" and the like are not in it, because they lead to commands. */
const KEYS = /^(enter|tab|esc|escape|space|backspace|delete|up|down|left|right|home|end|pageup|pagedown|f2|f3|f5|f11|shift\+(tab|enter|up|down|left|right|home|end)|ctrl\+([acvxzyfstnwpbiuedkl0-9]|plus|minus|home|end|tab|left|right|shift\+(t|n|tab|z)|enter)|alt\+(tab|left|right)|win\+(d|e|left|right|up|down))$/;
/** The key numbers of a shortcut, or why it is not allowed. */
export function keysOf(combo: string): number[] {
  const k = combo.toLowerCase().replace(/\s+/g, '').replace(/control/g, 'ctrl').replace(/return/g, 'enter').replace(/windows|cmd/g, 'win').replace(/page_?(up|down)/g, 'page$1');
  if (!KEYS.test(k)) throw new Error(`The shortcut “${combo}” is not one of those Seifo may press`);
  return k.split('+').map((x) => VK[x] ?? x.toUpperCase().charCodeAt(0));
}
/** Enter, Space and Delete can finish something, and Ctrl+W closes a page. */
export const isFinalKey = (combo: string) => /^(enter|return|space|delete|ctrl\+(w|enter|x))$/i.test(combo.replace(/\s+/g, ''));

/** A card number has 13 to 19 digits and a check digit that fits. */
export function hasCard(text: string): boolean {
  return (text.match(/\d(?:[ -]?\d){12,18}/g) ?? []).some((m) => {
    const d = m.replace(/\D/g, ''); let sum = 0;
    for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    return sum % 10 === 0;
  });
}
