// Hindi and Gujarati script -> the Latin words the offline reader knows, so "एसबीआई में 5000 जमा किए" is read like
// "SBI me 5000 jama kiye" and lands on the SBI page. Known words (banks, payment apps, money verbs, days, amounts)
// come from a list; any other word, such as a name, is written out by sound. Pure and tested.

const INDIC = /[\u0900-\u097F\u0A80-\u0AFF]/;
export const hasIndic = (s: string) => INDIC.test(s);

// The Gujarati block mirrors the Devanagari one, 0x180 higher: one table serves both.
const toDeva = (s: string) => s.replace(/[\u0A80-\u0AFF]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x180));
/** One spelling for the many ways a word is typed: no nukta, one nasal sign, no joiners. */
const plain = (s: string) => toDeva(s.normalize("NFD")).replace(/[\u093C\u200B-\u200D]/g, "").replace(/\u0901/g, "\u0902");

// Latin word: how it is written. Phrases first match longest. Gujarati words are here too.
const WORDS: [string, string][] = [
  // Banks
  ["SBI", "एसबीआई|एस बी आई|एसबीआइ|स्टेट बैंक ऑफ इंडिया|स्टेट बैंक|भारतीय स्टेट बैंक|એસબીઆઈ|એસ બી આઈ|સ્ટેટ બેંક|સ્ટેટ બેન્ક"],
  ["HDFC", "एचडीएफसी|एच डी एफ सी|એચડીએફસી|એચ ડી એફ સી"],
  ["ICICI", "आईसीआईसीआई|आइसीआइसीआइ|आई सी आई सी आई|આઈસીઆઈસીઆઈ|આઇસીઆઇસીઆઇ"],
  ["Axis", "एक्सिस|ऐक्सिस|એક્સિસ"],
  ["Kotak", "कोटक महिंद्रा|कोटक|કોટક મહિન્દ્રા|કોટક"],
  ["Bank of Baroda", "बैंक ऑफ बड़ौदा|बैंक ऑफ बडौदा|बीओबी|બેંક ઓફ બરોડા|બેન્ક ઓફ બરોડા|બીઓબી"],
  ["Bank of India", "बैंक ऑफ इंडिया|બેંક ઓફ ઇન્ડિયા|બેન્ક ઓફ ઇન્ડિયા"],
  ["PNB", "पंजाब नेशनल बैंक|पंजाब नैशनल बैंक|पीएनबी|પંજાબ નેશનલ બેંક|પીએનબી"],
  ["Canara", "केनरा|कैनरा|કેનેરા|કેનરા"],
  ["Union Bank", "यूनियन बैंक|યુનિયન બેંક|યુનિયન બેન્ક"],
  ["IDFC", "आईडीएफसी|આઈડીએફસી"],
  ["Yes Bank", "यस बैंक|येस बैंक|યસ બેંક|યસ બેન્ક"],
  ["IndusInd", "इंडसइंड|ઇન્ડસઇન્ડ"],
  ["Federal", "फेडरल|ફેડરલ"],
  ["AU Bank", "एयू बैंक|એયુ બેંક"],
  ["Post Office", "पोस्ट ऑफिस|डाकघर|पोस्ट आफिस|પોસ્ટ ઓફિસ|ટપાલ ઘર"],
  // Payment apps and places
  ["GPay", "गूगल पे|गुगल पे|जीपे|जी पे|ગૂગલ પે|ગુગલ પે|જીપે|જી પે"],
  ["PhonePe", "फोनपे|फोन पे|ફોનપે|ફોન પે"],
  ["Paytm", "पेटीएम|પેટીએમ"],
  ["BHIM", "भीम|ભીમ"],
  ["UPI", "यूपीआई|यूपीआइ|યુપીઆઈ|યૂપીઆઈ"],
  ["bank", "बैंक|बेंक|बैन्क|બેંક|બેન્ક"],
  ["account", "खाते|खाता|अकाउंट|एकाउंट|ખાતું|ખાતુ|ખાતા|એકાઉન્ટ"],
  ["credit card", "क्रेडिट कार्ड|ક્રેડિટ કાર્ડ"],
  ["card", "कार्ड|કાર્ડ"],
  ["ATM", "एटीएम|એટીએમ"],
  ["cash", "कैश|केश|नकद|नगद|रोकड़ा|रोकड़|કેશ|રોકડા|રોકડ|રોકડેથી"],
  ["galla", "गल्ला|गल्ले|ગલ્લો|ગલ્લા"],
  // Amounts
  ["hazar", "हजार|હજાર"], ["lakh", "लाख|લાખ"], ["crore", "करोड़|કરોડ"], ["sau", "सौ|સો"],
  ["rupees", "रुपये|रुपए|रुपया|रूपये|रूपए|रुपयों|रु|રૂપિયા|રૂપીયા|રુપિયા|રૂ"],
  // Little words
  ["se", "से"], ["me", "में|मे"], ["ma", "માં|મા"], ["mathi", "માંથી|માથી"], ["thi", "થી"], ["ko", "को"], ["ne", "ने|ને"], ["pe", "पे|पर|પર"],
  ["ka", "का"], ["ki", "की"], ["ke", "के"], ["na", "ના"], ["ni", "ની"], ["no", "નો"], ["nu", "નું|નુ"],
  ["aur", "और|एवं"], ["ane", "અને"], ["phir", "फिर"], ["pachhi", "પછી"],
  ["hai", "है|हैं"], ["che", "છે"], ["tha", "था"], ["thi", "थी"], ["the", "थे"], ["hatu", "હતું|હતુ"], ["hati", "હતી"], ["nahi", "नहीं|नही|નહીં|નહી|નથી"],
  ["baki", "बाकी|બાકી"], ["balance", "बैलेंस|બેલેન્સ"], ["bacha", "बचा|बचे|बची"],
  // Verbs
  ["diya", "दिया"], ["diye", "दिए|दिये"], ["di", "दी"], ["liya", "लिया"], ["liye", "लिए|लिये"], ["mila", "मिला"], ["mile", "मिले"], ["mili", "मिली"],
  ["aaya", "आया"], ["aaye", "आए|आये"], ["bheja", "भेजा"], ["bheje", "भेजे"], ["kiya", "किया"], ["kiye", "किए|किये"], ["ki", "की"], ["hua", "हुआ"], ["hui", "हुई"],
  ["kharch", "खर्च|खर्चा|खर्चे|ખર્ચ|ખર્ચો|ખર્ચ્યા"], ["kharida", "खरीदा|खरीदे|ખરીદ્યું|ખરીદ્યુ"], ["kharidi", "खरीदी|ખરીદી"],
  ["jama", "जमा|જમા"], ["nikale", "निकाले|निकाला"], ["nikali", "निकाली"], ["upadya", "ઉપાડ્યા|ઉપાડ્યું"],
  ["udhar", "उधार|ઉધાર"], ["wapas", "वापस|वापिस"], ["pacha", "પાછા|પાછું"],
  ["aapya", "આપ્યા|આપ્યું|આપ્યુ"], ["aapi", "આપી"], ["lidha", "લીધા"], ["lidhu", "લીધું|લીધુ"], ["malya", "મળ્યા|મળ્યું"], ["mila", "મળ્યા|મળ્યું|મળ્યુ"], ["aavya", "આવ્યા"], ["aavyu", "આવ્યું|આવ્યુ"], ["moklya", "મોકલ્યા"], ["bharya", "ભર્યા"], ["karya", "કર્યા"], ["karyu", "કર્યું|કર્યુ"],
  ["becha", "बेचा|बेचे"], ["vechyu", "વેચ્યું|વેચ્યા"], ["sale", "सेल|बिक्री|સેલ|વેચાણ"],
  ["har mahine", "हर महीने|દર મહિને"], ["har hafte", "हर हफ्ते"],
  // Days
  ["aaj", "आज|આજે|આજ"], ["kal", "कल|કાલે|ગઈકાલે|ગઈ કાલે"], ["parso", "परसों|परसो|પરમ દિવસે"],
  ["somvar", "सोमवार|સોમવાર"], ["mangalvar", "मंगलवार|મંગળવાર"], ["budhvar", "बुधवार|બુધવાર"], ["guruvar", "गुरुवार|ગુરુવાર"], ["shukravar", "शुक्रवार|શુક્રવાર"], ["shanivar", "शनिवार|શનિવાર"], ["ravivar", "रविवार|इतवार|રવિવાર"],
  ["tarikh", "तारीख|તારીખ"], ["din", "दिन"], ["pehle", "पहले|પહેલા"],
  // What money goes on, and family, spelt the way the lists in money.ts and parse.ts spell them
  ["petrol", "पेट्रोल|પેટ્રોલ"], ["diesel", "डीजल|ડીઝલ"], ["chai", "चाय|ચા"], ["khana", "खाना|खाने"], ["nasta", "नाश्ता|नाश्ते|નાસ્તો|નાસ્તા"], ["doodh", "दूध|દૂધ"], ["sabji", "सब्जी|सब्जियां"], ["shak", "શાક"], ["kirana", "किराना|કરિયાણું|કરિયાણુ"], ["ration", "राशन|રાશન"],
  ["kiraya", "किराया|किराये"], ["bhada", "भाड़ा|ભાડું|ભાડુ"], ["bijli", "बिजली|વીજળી"], ["bill", "बिल|બિલ"], ["recharge", "रिचार्ज|રિચાર્જ"], ["dawa", "दवा|दवाई|दवाइयां|દવા"], ["doctor", "डॉक्टर|ડૉક્ટર|ડોક્ટર"], ["auto", "ऑटो|ઓટો"], ["rickshaw", "रिक्शा|રિક્ષા"], ["bus", "बस|બસ"], ["train", "ट्रेन|ટ્રેન"], ["taxi", "टैक्सी|ટેક્સી"],
  ["fees", "फीस|ફી"], ["school", "स्कूल|સ્કૂલ"], ["kapda", "कपड़े|कपड़ा|કપડાં|કપડા"], ["salary", "सैलरी|वेतन|तनख्वाह|પગાર"], ["dukan", "दुकान|દુકાન"], ["mandir", "मंदिर|મંદિર"], ["masjid", "मस्जिद|મસ્જિદ"], ["byaj", "ब्याज|વ્યાજ"], ["kist", "किस्त|હપ્તો"], ["EMI", "ईएमआई|ઈએમઆઈ"],
  ["papa", "पापा|पिताजी|પપ્પા"], ["mummy", "मम्मी|માતા|મમ્મી"], ["bhai", "भाई|ભાઈ"], ["didi", "दीदी"], ["ben", "બેન|બહેન"], ["chacha", "चाचा"], ["kaka", "કાકા"], ["mama", "मामा|મામા"],
];
const DICT = new Map<string, string>();
let LONGEST = 1;
for (const [latin, forms] of WORDS) for (const f of forms.split("|")) {
  const k = plain(f);
  // The first meaning wins; a Gujarati word spelt like a Hindi one is kept under its own script.
  const key = /[\u0A80-\u0AFF]/.test(f) ? `g:${k}` : k;
  if (!DICT.has(key)) DICT.set(key, latin);
  LONGEST = Math.max(LONGEST, k.split(" ").length);
}
const known = (k: string, gujarati: boolean) => (gujarati ? DICT.get(`g:${k}`) ?? DICT.get(k) : DICT.get(k) ?? DICT.get(`g:${k}`));

const VOWEL: Record<string, string> = { अ: "a", आ: "aa", इ: "i", ई: "i", उ: "u", ऊ: "u", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऍ: "e" };
const SIGN: Record<string, string> = { "ा": "aa", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };
const CONS: Record<string, string> = { क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "f", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", ळ: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h" };

/** A word by its sound: राहुल -> rahul, अकबर -> akbar. */
function sound(word: string) {
  const c = [...plain(word)];
  const syl: { c: string; v: string }[] = []; // consonant and vowel; "?" = the unwritten a
  for (const ch of c) {
    const last = syl[syl.length - 1];
    if (CONS[ch]) syl.push({ c: CONS[ch], v: "?" });
    else if (VOWEL[ch]) syl.push({ c: "", v: VOWEL[ch] });
    else if (SIGN[ch] && last) last.v = SIGN[ch];
    else if (ch === "\u094D" && last) last.v = "";
    else if (ch === "\u0902") syl.push({ c: "n", v: "" });
    else if (!INDIC.test(ch)) syl.push({ c: ch, v: "" });
  }
  // The unwritten a is silent at the end of a word, and between two spoken syllables ("akabara" -> "akbar").
  for (let i = syl.length - 1; i >= 0; i--) {
    if (syl[i].v !== "?") continue;
    const next = syl[i + 1], prev = syl[i - 1];
    if (!next && i > 0) syl[i].v = "";
    else if (i > 0 && next?.c && next.v && prev?.v) syl[i].v = "";
    else syl[i].v = "a";
  }
  return syl.map((s) => s.c + s.v).join("").replace(/aa/g, "a");
}

/** Two spellings of one name compare equal: राहुल / Rahul / Raahul, सौरभ / Saurabh, विकास / Vikas. */
const bones = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/ph/g, "f").replace(/w/g, "v").replace(/z/g, "j").replace(/ee|y/g, "i").replace(/oo/g, "u").replace(/aa/g, "a").replace(/(.)\1/g, "$1").replace(/(?!^)a/g, "");

/** The text in Latin letters. `names` (page names) are used as they are spelt there when a word sounds the same. */
export function toLatin(text: string, names: string[] = []): string {
  if (!hasIndic(text)) return text;
  const byBones = new Map<string, string>();
  for (const n of names) {
    const first = n.trim().split(/\s+/)[0] || "";
    for (const x of [n.trim(), first]) if (x && !hasIndic(x) && bones(x).length > 1 && !byBones.has(bones(x))) byBones.set(bones(x), x);
  }
  const s = text.normalize("NFC").replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - 0xae6)).replace(/[।॥]/g, ".");
  // Runs of script words with plain spaces between them; everything else (numbers, English) stays where it is.
  return s.replace(/[\u0900-\u097F\u0A80-\u0AFF\u200B-\u200D]+(?: +[\u0900-\u097F\u0A80-\u0AFF\u200B-\u200D]+)*/g, (run) => {
    const w = run.split(/ +/);
    const out: string[] = [];
    for (let i = 0; i < w.length; ) {
      let hit = "", n = Math.min(LONGEST, w.length - i);
      for (; n > 0; n--) {
        const k = known(plain(w.slice(i, i + n).join(" ")), /[\u0A80-\u0AFF]/.test(w[i]));
        if (k) { hit = k; break; }
      }
      if (hit) { out.push(hit); i += n; continue; }
      const l = sound(w[i]);
      const two = i + 1 < w.length ? byBones.get(bones(l + sound(w[i + 1]))) : undefined;
      if (two?.includes(" ")) { out.push(two); i += 2; continue; }
      // A name gets a capital, which is how the reader tells a new person from a plain word.
      const next = known(plain(w[i + 1] || ""), /[\u0A80-\u0AFF]/.test(w[i + 1] || "")) || "";
      out.push(byBones.get(bones(l)) || (/^(ko|ne|se|thi|bhai|ben|kaka|mama)$/.test(next) ? l[0].toUpperCase() + l.slice(1) : l));
      i++;
    }
    // "रमेशने" is one word in Gujarati writing; the endings are handled word by word above.
    return out.join(" ");
  });
}
