import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Lang = "en" | "ar";

const DICT: Record<string, { en: string; ar: string }> = {



  // Nav / header
  nav_features: { en: "Features", ar: "المميزات" },
  nav_pricing: { en: "Pricing", ar: "الأسعار" },
  nav_login: { en: "Log in", ar: "تسجيل الدخول" },
  // Hero
  // Sections
  sec_pricing_title: { en: "Simple monthly pricing", ar: "أسعار شهرية بسيطة" },
  sec_pricing_sub: { en: "Start free with 100 emails — no card. Upgrade to a monthly plan when you need more volume, and cancel anytime.", ar: "ابدأ مجاناً بـ 100 رسالة — بدون بطاقة. رقِّ حسابك إلى خطة شهرية عندما تحتاج حجماً أكبر، وألغِ في أي وقت." },
  pricing_anchor: { en: "Monthly price in USD. Cancel anytime — your plan stays active until the end of the paid month.", ar: "سعر شهري بالدولار. ألغِ في أي وقت — تبقى خطتك مفعّلة حتى نهاية الشهر المدفوع." },
  pricing_ramp: { en: "New Gmail mailboxes start at 15 emails a day and rise by 5 a day up to your plan's limit while the mailbox stays healthy. Daily limits count first emails and follow-ups together.", ar: "تبدأ حسابات Gmail الجديدة بـ 15 رسالة يومياً وترتفع بمقدار 5 رسائل يومياً حتى حد خطتك ما دام الحساب سليماً. يشمل الحد اليومي الرسائل الأولى والمتابعات معاً." },
  badge_guarantee: { en: "14-day money-back guarantee", ar: "ضمان استرداد الأموال لمدة 14 يوماً" },
  badge_cancel: { en: "Cancel anytime, keep your data", ar: "ألغِ في أي وقت واحتفظ ببياناتك" },
  badge_support: { en: "Human support, usually within 24 hours", ar: "دعم بشري، عادة خلال 24 ساعة" },
  security_link: { en: "See exactly how we protect your Gmail account", ar: "تعرّف على كيف نحمي حساب Gmail الخاص بك" },
  per_month: { en: "USD / month", ar: "USD / شهرياً" },
  start_free: { en: "Start free", ar: "ابدأ مجاناً" },
  // Founder note
  founder_quote: {
    en: "We built OutshipAi because small teams deserve the same careful outreach as companies with a whole sales department — without hiring one.",
    ar: "بنينا OutshipAi لأن الفرق الصغيرة تستحق نفس التواصل الدقيق الذي تملكه الشركات ذات أقسام المبيعات الكاملة — دون توظيف قسم كامل.",
  },
  founder_role: { en: "The OutshipAi Team", ar: "فريق OutshipAi" },
  founder_note: { en: "Support is answered by a person, usually within 24 hours", ar: "يجيب على الدعم شخص حقيقي، عادة خلال 24 ساعة" },
  // Footer
  footer_terms: { en: "Terms", ar: "الشروط" },
  footer_privacy: { en: "Privacy", ar: "الخصوصية" },
  footer_security: { en: "Security", ar: "الأمان" },
  footer_status: { en: "Status", ar: "حالة النظام" },
  feat1_tt: { en: "Written from real details", ar: "مكتوبة من تفاصيل حقيقية" },
  feat1_dd: { en: "Each email is built from what that business actually publishes — its services, location and recent work. No template with a name swapped in, and no invented facts.", ar: "تُبنى كل رسالة من المعلومات التي تنشرها الشركة فعلاً — خدماتها وموقعها وأعمالها الأخيرة. بلا قالب يُستبدل فيه الاسم فقط، وبلا حقائق مختلقة." },
  feat2_tt: { en: "Sent from your own Gmail", ar: "تُرسل من بريد Gmail الخاص بك" },
  feat2_dd: { en: "Emails go out from your connected Gmail or Google Workspace address at a deliberately low volume. When someone replies, the reply agent answers from your Gmail and flags anything that needs a human as Needs Human Attention on your dashboard.", ar: "تُرسل الرسائل من حساب Gmail أو Google Workspace المتصل بك وبحجم منخفض مقصود. وعند ردّ أحدهم، يردّ وكيل الردود من بريدك في Gmail ويضع أي رد يحتاج تدخلاً بشرياً تحت Needs Human Attention على لوحة التحكم." },
  feat3_tt: { en: "Follow-ups on a schedule", ar: "متابعات وفق جدول" },
  feat3_dd: { en: "Follow-ups go out on day 3, 7 and 14, then a fresh re-touch every six months. Everything stops the moment someone replies or asks to stop.", ar: "تُرسل المتابعات في الأيام 3 و7 و14، ثم رسالة جديدة كل ستة أشهر. ويتوقف كل شيء فور ردّ العميل أو طلبه التوقف." },
  cap_starter: { en: "50 emails/day · 250 leads · 1 campaign at a time", ar: "50 رسالة يومياً · 250 جهة اتصال · حملة واحدة في كل مرة" },
  cap_growth: { en: "200 emails/day · 1,000 leads · 5 campaigns at a time", ar: "200 رسالة يومياً · 1000 جهة اتصال · 5 حملات في كل مرة" },
  cap_agency: { en: "500 emails/day · 5,000 leads · unlimited campaigns", ar: "500 رسالة يومياً · 5000 جهة اتصال · حملات غير محدودة" },
  // Every plan gets every feature; only the three limits change. These keys
  // describe the shared set and the real deltas, so no tier claims a feature
  // that Starter already has.
  perk_all_core: { en: "AI email writing, follow-ups and reply detection", ar: "كتابة الرسائل بالذكاء الاصطناعي والمتابعات واكتشاف الردود" },
  perk_reply_ab: { en: "Reply detection & A/B subject testing", ar: "اكتشاف الردود واختبار عناوين A/B" },
  perk_every_starter: { en: "Everything in Starter", ar: "كل ما في خطة المبتدئ" },
  perk_every_growth: { en: "Everything in Growth", ar: "كل ما في خطة النمو" },
  perk_4x_send: { en: "4x the daily sending limit (200/day)", ar: "حد إرسال يومي أعلى 4 أضعاف (200 يومياً)" },
  perk_4x_leads: { en: "4x the lead capacity (1,000)", ar: "سعة جهات اتصال أعلى 4 أضعاف (1000)" },
  perk_2_5x_send: { en: "2.5x Growth's daily limit (500/day)", ar: "حد إرسال يومي أعلى 2.5 ضعف من النمو (500 يومياً)" },
  perk_5x_leads: { en: "5x Growth's lead capacity (5,000)", ar: "سعة جهات اتصال أعلى 5 أضعاف من النمو (5000)" },
  perk_fu: { en: "Follow-ups on day 3, 7 and 14, then a 6-month re-touch", ar: "متابعات في الأيام 3 و7 و14، ثم رسالة جديدة كل 6 أشهر" },
  perk_spam: { en: "Checks for spam-triggering words before sending", ar: "يفحص الكلمات التي تسبب البريد المزعج قبل الإرسال" },
  perk_5camp: { en: "5 campaigns at a time", ar: "5 حملات في كل مرة" },
  perk_tz: { en: "Sends at the right local time", ar: "يرسل في التوقيت المحلي المناسب" },
  perk_unlim: { en: "Unlimited campaigns", ar: "حملات غير محدودة" },
  perk_arabic: { en: "Arabic and English emails", ar: "رسائل بالعربية والإنجليزية" },
  plan_starter: { en: "Starter", ar: "المبتدئ" },
  plan_growth: { en: "Growth", ar: "النمو" },
  plan_agency: { en: "Agency", ar: "الوكالة" },
  auth_google: { en: "Continue with Google", ar: "المتابعة عبر Google" },
  auth_or: { en: "OR", ar: "أو" },
  nav_stats: { en: "Live stats", ar: "إحصائيات مباشرة" },
  roi_sub: { en: "Move the sliders to see the arithmetic. It is a model, not a forecast.", ar: "حرّك المؤشرات لرؤية الحساب. هذه عملية حسابية وليست وعداً بالنتائج." },
  roi_leads: { en: "People contacted per day", ar: "أشخاص يتم التواصل معهم يومياً" },
  roi_reply: { en: "Expected reply rate", ar: "نسبة الردود المتوقعة" },
  roi_close: { en: "Replies that become meetings", ar: "الردود التي تتحول إلى اجتماعات" },
  roi_deal: { en: "Average value of a sale", ar: "متوسط قيمة الصفقة" },
  roi_result: { en: "The arithmetic gives", ar: "الناتج الحسابي" },
  roi_meetings: { en: "meetings per month, if those rates hold", ar: "اجتماع شهرياً، إن تحققت تلك النسب" },
  roi_rev: { en: "monthly revenue if every meeting closes", ar: "إيراد شهري إن أُغلقت كل الاجتماعات" },
  roi_note: { en: "A rough estimate, not a promise. Results depend on your list, your offer and the market.", ar: "تقدير تقريبي وليس وعداً. تختلف النتائج حسب قائمتك وعرضك والسوق." },
  free_pre: { en: "Not ready to pay? The free plan gives you ", ar: "غير مستعد للدفع؟ الخطة المجانية تمنحك " },
  free_num: { en: "100 emails in total, free", ar: "100 رسالة إجمالاً، مجاناً" },
  free_post: { en: " — no card, no expiry, up to 15 a day. Use them whenever you like.", ar: " — بدون بطاقة، بدون انتهاء صلاحية، وبحد أقصى 15 يومياً. استخدمها وقتما تشاء." },
  auth_email: { en: "Email", ar: "البريد الإلكتروني" },
  auth_pass: { en: "Password", ar: "كلمة المرور" },
  auth_signin: { en: "Sign in", ar: "تسجيل الدخول" },
  auth_signup: { en: "Sign up", ar: "إنشاء حساب" },
  auth_forgot: { en: "Forgot password?", ar: "نسيت كلمة المرور؟" },
  auth_reset_title: { en: "Reset your password", ar: "إعادة تعيين كلمة المرور" },
  auth_reset_help: { en: "Enter the email you signed up with and we'll send you a link to set a new password.", ar: "أدخل البريد الذي سجّلت به وسنرسل لك رابطاً لتعيين كلمة مرور جديدة." },
  auth_recovery_help: { en: "Choose a new password for your account. At least 6 characters.", ar: "اختر كلمة مرور جديدة لحسابك. 6 أحرف على الأقل." },
  auth_reset_send: { en: "Send reset link", ar: "أرسل رابط إعادة التعيين" },
  auth_reset_sent_title: { en: "Check your email", ar: "تحقّق من بريدك" },
  auth_reset_sent: { en: "If that address has an account, a reset link is on its way. Check your spam folder too.", ar: "إذا كان لهذا البريد حساب، فرابط إعادة التعيين في طريقه إليك. تحقّق من مجلد الرسائل غير المرغوبة أيضاً." },
  auth_back_signin: { en: "Back to sign in", ar: "العودة لتسجيل الدخول" },
  auth_new_pass: { en: "New password", ar: "كلمة المرور الجديدة" },  auth_confirm_pass: { en: "Confirm new password", ar: "تأكيد كلمة المرور الجديدة" },
  auth_save_pass: { en: "Save new password", ar: "حفظ كلمة المرور الجديدة" },
  auth_pass_mismatch: { en: "The two passwords do not match.", ar: "كلمتا المرور غير متطابقتين." },
  auth_pass_min: { en: "Use at least 6 characters.", ar: "استخدم 6 أحرف على الأقل." },
  auth_reset_done: { en: "Password updated. You're signed in.", ar: "تم تحديث كلمة المرور. تم تسجيل دخولك." },
  auth_reset_bad: { en: "That reset link is invalid or has expired. Request a new one.", ar: "رابط إعادة التعيين غير صالح أو منتهي الصلاحية. اطلب رابطاً جديداً." },
  auth_create: { en: "Create account", ar: "إنشاء حساب" },
  auth_check_email: { en: "Check your email to confirm your account.", ar: "تحقّق من بريدك لتأكيد حسابك." },
  app_office: { en: "Office", ar: "المكتب" },
  app_dash: { en: "Dashboard", ar: "لوحة التحكم" },
  app_campaigns: { en: "Campaigns", ar: "الحملات" },
  app_leads: { en: "Contacts", ar: "جهات الاتصال" },
  app_emails: { en: "Conversations", ar: "المحادثات" },
  app_meetings: { en: "Meetings", ar: "الاجتماعات" },
  app_review: { en: "Review", ar: "المراجعة" },
  app_billing: { en: "Billing", ar: "الفواتير" },
  app_settings: { en: "Settings", ar: "الإعدادات" },
  app_admin: { en: "Admin", ar: "الإدارة" },
  app_agent: { en: "Boss Agent", ar: "الوكيل الرئيسي" },
  app_agent_sub: { en: "Ask about your contacts, campaigns, and sending.", ar: "اسأل عن جهات اتصالك وحملاتك وإرسالك." },
  app_agent_new: { en: "New chat", ar: "محادثة جديدة" },
  app_agent_safe: { en: "Nothing happens without your OK", ar: "لا يحدث شيء دون موافقتك" },
  app_agent_safe_body: {
    en: "Reading things is instant. Anything that changes your account asks you first. The agent never sends email on its own.",
    ar: "القراءة فورية. وأي شيء يغيّر حسابك يسألك أولاً. الوكيل لا يرسل بريداً نيابة عنك.",
  },
  app_agent_yes: { en: "Yes, do it", ar: "نعم، نفّذ" },
  app_agent_no: { en: "No", ar: "لا" },
  app_agent_ai: { en: "Understood by AI", ar: "فُهم بواسطة الذكاء الاصطناعي" },
  app_agent_direct: { en: "Looked up directly", ar: "تم البحث مباشرة" },
  app_agent_working: { en: "Working…", ar: "جارٍ العمل…" },
  app_agent_placeholder: { en: "Ask something…", ar: "اسأل شيئاً…" },
  app_agent_answer_placeholder: { en: "Type your answer…", ar: "اكتب إجابتك…" },
  app_agent_menu_title: { en: "What do you want to do?", ar: "ماذا تريد أن تفعل؟" },
  app_agent_menu_sub: {
    en: "Pick an option, or write your own question.",
    ar: "اختر خياراً، أو اكتب سؤالك.",
  },
  app_agent_menu_home: { en: "Home", ar: "الرئيسية" },
  app_agent_back: { en: "Back", ar: "رجوع" },
  app_agent_start_here: { en: "Start here", ar: "ابدأ من هنا" },
  app_agent_start_here_sub: { en: "Find businesses to email", ar: "اعثر على شركات لمراسلتها" },
  app_agent_chats: { en: "Past chats", ar: "المحادثات السابقة" },
  app_agent_chats_body: {
    en: "Your chats are saved. Open any of them, or delete one you no longer want. Nothing is deleted automatically.",
    ar: "محادثاتك محفوظة. افتح أياً منها أو احذف ما لا تريده. لا يُحذف أي شيء تلقائياً.",
  },
  app_agent_chats_empty: { en: "No chats yet.", ar: "لا توجد محادثات بعد." },
  app_agent_chat_delete: { en: "Delete this chat", ar: "حذف هذه المحادثة" },
  app_agent_learned: { en: "What the agent learned", ar: "ما تعلّمه الوكيل" },
  app_agent_learned_body: {
    en: "Words you use that the agent remembers. Words used in two different chats become shared with your whole account.",
    ar: "الكلمات التي تستخدمها والتي يتذكرها الوكيل. الكلمات المستخدمة في محادثتين مختلفتين تصبح مشتركة مع حسابك بالكامل.",
  },
  app_agent_learned_empty: { en: "Nothing learned yet.", ar: "لم يتعلّم شيئاً بعد." },
  app_agent_learned_error: {
    en: "Could not load this right now. Your chats still work normally.",
    ar: "تعذّر التحميل الآن. محادثاتك تعمل بشكل طبيعي.",
  },
  app_agent_learned_uses: { en: "uses", ar: "استخدام" },
  app_agent_learned_forget: { en: "Forget this", ar: "نسيان هذه" },
};

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: keyof typeof DICT | string) => string;
}

const Ctx = createContext<LangCtx>({ lang: "en", setLang: () => {}, t: (k) => String(k) });

function detect(): Lang {
  try {
    const saved = localStorage.getItem("oai-lang");
    if (saved === "ar" || saved === "en") return saved;
    if (navigator.language?.toLowerCase().startsWith("ar")) return "ar";
  } catch { /* noop */ }
  return "en";
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detect);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try { localStorage.setItem("oai-lang", lang); } catch { /* noop */ }
  }, [lang]);

  const setLang = (l: Lang) => setLangState(l);
  const t = (key: string) => DICT[key]?.[lang] ?? key;

  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export function useLang() {
  return useContext(Ctx);
}

export function LangToggle({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <button
      onClick={() => setLang(lang === "en" ? "ar" : "en")}
      className={`min-h-10 rounded-full border border-border px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${className}`}
    >
      {lang === "en" ? "العربية" : "English"}
    </button>
  );
}
