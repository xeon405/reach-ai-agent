// ============================================================
// PLAIN-TEXT OPT-OUT — deterministic suppression for reply "no".
//
// The cold email footer says: Reply "no" if you'd rather not hear from me.
// A plain "no" is shorter than 20 characters, so the AI classifier used to
// treat it as unclear and leave the lead active. This module makes the
// unambiguous opt-out a deterministic stop, in English and Arabic, without
// depending on a model's mood. It only matches the NEW reply text (quoted
// originals are stripped), and only short explicit opt-outs, so a message like
// "No, I'm interested — send the sample" is never suppressed.
//
// Pure TS. No imports, no network, no Deno globals.
// ============================================================

/** Existing unsubscribe vocabulary (English). Kept in one place. */
export const EN_OPTOUT_RE =
  /\b(unsubscribe|remove me|stop emailing|opt[\s-]?out|take me off|don'?t (?:email|contact) me)\b/i;

/** Existing Arabic opt-out vocabulary (substring match, e.g. "أوقفوا الرسائل"). */
export const AR_OPTOUT_RE =
  /إلغاء\s*الاشتراك|الغاء\s*الاشتراك|إلغاء\s*اشتراك|الغاء\s*اشتراك|إلغاء\s*الرسائل|الغاء\s*الرسائل|لا\s*ترسل|لا\s*ترسلوا|توقف(?:وا)?\s*عن|أوقف(?:وا)?\s*(?:ال)?رسائل|اوقف(?:وا)?\s*(?:ال)?رسائل|كفى|كفاك|احذفني|إحذفني|إزالة\s*بريدي|ازالة\s*بريدي|لا\s*أريد\s*المزيد|لا\s*اريد\s*المزيد/;

/** Remove quoted history so the footer/quote of our own email can never look
 *  like the lead's reply. Gmail/Outlook quote markers and attribution lines
 *  are handled; if the whole reply is quoted, nothing new remains. */
export function newReplyText(raw: string): string {
  const lines = String(raw ?? "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^>/.test(trimmed)) break;
    if (/^(?:On .+ wrote:|-----Original Message-----|Begin forwarded message:)/i.test(trimmed)) {
      break;
    }
    if (/^-{2,}\s*$/.test(trimmed) && out.length > 0) break;
    if (/^(?:sent from (?:my|the) .+|get outlook for .+|تم الإرسال من .+)$/i.test(trimmed)) {
      continue;
    }
    out.push(line);
  }
  return out.join("\n").trim();
}

function normaliseReply(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/'/g, "")
    .replace(/!+/g, " ")
    .replace(/[.,;:"“”()\-–—،؛؟?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EN_PLAIN_OPT_OUT =
  /^(?:no|nope|nah|no\s+(?:thanks|thank\s+you)(?:\s+very\s+much)?|thanks\s+(?:but\s+)?no(?:\s+thanks)?|thank\s+you\s+no|not\s+interested(?:\s+(?:thanks|thank\s+you))?|no\s+not\s+interested|no\s+thanks\s+not\s+interested|not\s+for\s+us(?:\s+thanks)?|please\s+stop(?:\s+emailing(?:\s+me)?)?|stop(?:\s+emailing(?:\s+me)?)?|please\s+remove\s+me|remove\s+me|unsubscribe|opt\s+out|do\s+not\s+(?:email|contact)\s+me|dont\s+(?:email|contact)\s+me)$/;

const AR_PLAIN_OPT_OUT =
  /^(?:لا(?:\s+شكرا(?:ً|ا)?)?|شكرا\s+لا|غير\s+مهتم(?:ه|ة)?|لست\s+مهتما?(?:ً|ا)?(?:ه|ة)?|لا\s+يهمني|[ات]?وقف(?:وا)?(?:\s+عن\s+مراسلتي)?|لا\s+ترسل(?:وا)?(?:\s+لي)?|كفى|ا?لغاء(?:\s+الاشتراك)?|ا?حذفني|ا?زالة\s+بريدي|لا\s+[اأ]ريد\s+المزيد)$/;

/** True only for a short, unambiguous opt-out reply such as "no",
 *  "no thanks", "not interested" or Arabic "لا". Longer messages and messages
 *  that continue with interest ("No, I'm interested — send the sample") are
 *  left to the classifier. */
export function isPlainOptOutReply(text: string): boolean {
  const reply = newReplyText(text);
  if (!reply) return false;
  const norm = normaliseReply(reply);
  if (!norm) return false;
  const words = norm.split(/\s+/).filter(Boolean);
  if (words.length > 10) return false;
  if (EN_PLAIN_OPT_OUT.test(norm)) return true;
  const arNorm = reply
    .toLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/[.,;:"“”()\-–—،؛؟?!]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (arNorm && AR_PLAIN_OPT_OUT.test(arNorm)) return true;
  return false;
}

/** Full deterministic opt-out check: existing unsubscribe/remove vocabulary
 *  (English or Arabic) plus a short plain "no"/"not interested" reply. */
export function isOptOutMessage(text: string): boolean {
  const reply = newReplyText(text);
  if (!reply) return false;
  if (EN_OPTOUT_RE.test(reply) || AR_OPTOUT_RE.test(reply)) return true;
  return isPlainOptOutReply(reply);
}
