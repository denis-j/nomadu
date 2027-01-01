/**
 * What guests write about a place, sorted into what would bother someone
 * (lib/stayFinder.ts decides what follows from it).
 *
 * Words and their neighbours, in the two languages the page is asked for
 * (Airbnb translates reviews into it): no model, no server. Kept narrow on
 * purpose. A miss costs a line, a false alarm costs the trust in all the
 * others, so every rule here stands for sentences guests really wrote, and
 * functions/test/stayFinder.test.ts holds it to them.
 */

export type ComplaintTopic = 'noise' | 'wifi' | 'smell' | 'dirt' | 'bugs' | 'water' | 'photos';
export interface Complaint {
  topic: ComplaintTopic;
  quote: string;
}

/** Word characters are ASCII to a regular expression: there is no \b in front of an umlaut. */
const COMPLAINTS: Record<ComplaintTopic, RegExp> = {
  noise: /\b(laut(e[rsmn]?)?|(\w+ß?\w*)?lärm\w*|hellhörig\w*|baustelle\w*|bauarbeiten|nebenan (wird|wurde) gebaut|dünne wände|wände \w+ (\w+ )?dünn|man hört (alles|jede[ns]?|die nachbarn)|(ohrstöpsel|oropax|earplugs?|ear plugs?)|noisy|noises?|loud|thin walls|walls (are|were) (\w+ )?(\w+ )?thin|hear everything|(barking|barked)|(rooster|cockerel)s?|(?<!under |new |recent |solid |good |modern |quality )constructions?(?! (quality|year|style|material))|karaoke|(nicht|not|wasn't|isn't) (sehr |ganz |wirklich |gerade |so |besonders |very |really |that |as |particularly )?(ruhig|quiet))\b/gi,
  wifi: /\b(wlan|wi-?fi|internet\w*)\b(?:(?!\b(?:good|great|fast|gut|super|schnell|excellent|perfect|perfekt)\b(?! (?:slow|bad|weak|langsam|schlecht|schwach|instabil)))[^.!?,;]){0,60}?(?<!\b(?:nicht|not|never|nie) )\b(langsam\w*|schlecht\w*|instabil\w*|schwach\w*|ausgefallen|unzuverlässig\w*|slow\w*|weak|unstable|bad|poor|spotty|unreliable|dropped|patchy|funktionierte? (leider )?(nicht|kaum)|(nicht|kaum) funktioniert|abgebrochen|(fiel|fällt) [^.!?,;]{0,20}aus|(didn't|doesn't|did not|does not|wasn't|was not|isn't|not) work(ing)?|(cutting|cut|dropping|disconnecting|disconnected))\b|(?<!\b(?:nicht|not|never|nie|kein) (?:a )?)\b(langsam\w*|schlecht\w*|instabil\w*|schwach\w*|slow|weak|unstable|poor|bad|spotty|unreliable|patchy|kein|no)\s+(\w+\s+)?(wlan|wi-?fi|internet)\b/gi,
  smell: /\b(gestank|st[iau]nk(t|en|end|s|y|ing)?\b|muffig\w*|modrig\w*|(unangenehme|schlechte|leichte|starke|komische|seltsame)[rnm]? geruch|geruch (nach|aus dem) (rauch|zigarett\w*|kanal\w*|abwasser|abfluss|schimmel|feucht\w*|müll|urin|sewage|sewer|smoke|cigarettes?|tobacco|mou?ld|drains?|damp|musty|mildew|urine|garbage)|(roch|riecht) (\w+ )?(\w+ )?(nach (rauch|zigarett\w*|kanal\w*|abwasser|abfluss|schimmel|feucht\w*|müll|urin|sewage|sewer|smoke|cigarettes?|tobacco|mou?ld|drains?|damp|musty|mildew|urine|garbage)|unangenehm|schlecht|komisch)|smelly|(bad|foul|musty|unpleasant|sewage|strong|strange|weird) (smell|odou?r)|smell(s|ed)? (\w+ )?((of|like) (rauch|zigarett\w*|kanal\w*|abwasser|abfluss|schimmel|feucht\w*|müll|urin|sewage|sewer|smoke|cigarettes?|tobacco|mou?ld|drains?|damp|musty|mildew|urine|garbage)|bad|musty|damp|strange|weird)|mold(y)?|mould(y)?|schimmel\w*)\b|(?<= )üble[rnm]? geruch/gi,
  dirt: /\b((?<!\b(?:nothing was|nicht|nie|not|never|nichts) )(schmutzig\w*|dreckig\w*|unsauber\w*|dirty|filthy|unclean)(?! (clothes|laundry|wäsche|kleidung))|staubig\w*|dusty|dust everywhere|nicht (sehr |ganz |wirklich |besonders |so |richtig )?sauber|not (very |really |that |as |so |the )?clean(est)?|(wasn't|weren't|isn't) (very |really |that |as |so |the )?clean(est)?|(könnte|hätte) [^.!?,;]{0,20}sauberer|could (be|have been) (a bit |a little )?cleaner|sauberkeit [^.!?,;]{0,20}zu wünschen)\b/gi,
  bugs: /\b(kakerlake\w*|schaben|bettwanze\w*|ungeziefer|ameisen|mücken(?!(netz|gitter|schutz))|cockroach\w*|roach(es)?|bed ?bugs?|bugs|ants|mosquito(e)?s)\b(?!')/gi,
  water: /\b(kein (warmes|heißes) wasser|kein warmwasser|(nur )(kaltes|lauwarmes) wasser|wasser (wurde|war|ist) (nie|nicht|kaum) (\w+ )?(warm|heiß)|wasserdruck\b[^.!?,;]{0,30}(niedrig|schwach|gering)|(niedriger|schwacher|geringer) wasserdruck|no hot water|hot water (ran out|runs out|did not|didn't|does not|doesn't)|(low|weak|poor) water pressure|water pressure\b[^.!?,;]{0,30}\b(low|weak|poor|could be)|cold shower|lukewarm)\b/gi,
  photos: /\b((nicht|anders|kleiner) (aus )?(wie|als) auf den (fotos|bildern)|(entspricht|entsprechen) nicht (den (fotos|bildern)|der realität)|(not|nothing) (look )?like (in )?the (photos|pictures)|(doesn't|don't|does not|do not|didn't|did not) (look like|match) the (photos|pictures)|smaller than [^.!?,;]{0,16}(photos|pictures)|(?<!\b(?:nothing|not) )misleading)\b/gi,
};
export const COMPLAINT_TOPICS = Object.keys(COMPLAINTS) as ComplaintTopic[];

/** "nicht laut", "no noise", "without any ants": said to praise. No comma in between, and no word that opens a new thought. */
const NEGATED = /\b(nichts?|nie|niemals|kein\w*|keinerlei|ohne|weder|noch|wenig|kaum|not|no|never|nothing|without|couldn't|can't|don't|hardly|(?<!\ba )little|minimal|wasn't|weren't|isn't|aren't|didn't|zero|any)\s+((?!(?:wegen|weil|aufgrund|dank|because|due|aber|but|nur|only|schlafen|sleep|far|weit)\b)[^\s,;:]+\s+){0,3}$/i;
/** "Away from the noise of the city", "fernab vom Lärm". */
const AWAY = /(?<!\b(?:not|nicht|isn't|wasn't) (?:too |very |so |zu |sehr )?)\b(away|far|free|escape|refuge|weit weg|entfernt|abseits|fernab|fern|weg)\b[^,;:]{0,15}\b(from|of|vom|von|des)\b[^.,;:]{0,20}$/i;
/** "The street noise didn't bother us". */
const HARMLESS = /^[^.,;:]{0,40}?\b((didn't|did not|never|doesn't|does not) (bother|disturb)|(was|is|were)(n't| not| never) (a |an |any )?(problem|issue)|nicht (\w+ )?(gestört|störend)|störte? (\w+ )?nicht|kein problem)/i;
/** "Laut Beschreibung": according to, not loud. */
const PREP = /\b([Ll])aut(?= (?:[A-ZÄÖÜ]|(?:de[rmns]|eine[rmn]?|unsere[rmn]?|unserem|meine[rmn]?|ihre[rmn]?|einige[rn]?|anderen?|beschreibung|google|airbnb|inserat|anzeige|gastgeber\w*|host|maps|angaben?)\b))/g;
/** Complaints that carry their own "not", which the check for one in front would take for praise. */
const SELF_NEGATED: ComplaintTopic[] = ['dirt', 'water', 'photos', 'wifi'];
const OWN_NOT = /^(nicht|not|wasn't|isn't)\b/i;

const plain = (s: string) => s.replace(/[’´`]/g, "'").replace(/[\u2013\u2014]/g, '-');

function sentences(text: string): string[] {
  return plain(text).replace(/\s+/g, ' ').split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** Does this sentence, with every "laut" that means "according to" taken out, complain about it? */
function complains(s: string, topic: ComplaintTopic): boolean {
  for (const m of s.matchAll(COMPLAINTS[topic])) {
    const before = s.slice(0, m.index);
    if (!SELF_NEGATED.includes(topic) && !OWN_NOT.test(m[0]) && NEGATED.test(before)) continue;
    if (topic === 'noise' && (AWAY.test(before) || HARMLESS.test(s.slice(before.length + m[0].length)))) continue;
    return true;
  }
  return false;
}
const withoutAccordingTo = (s: string) => s.replace(PREP, '$1a_t');

const MAX_QUOTE = 180;

/** One per review and topic, with the sentence it stands in. */
export function complaintsIn(reviews: string[]): Complaint[] {
  const out: Complaint[] = [];
  for (const review of reviews) {
    const had = new Set<ComplaintTopic>();
    for (const sentence of sentences(review)) {
      const s = withoutAccordingTo(sentence);
      for (const topic of COMPLAINT_TOPICS) {
        if (had.has(topic) || !complains(s, topic)) continue;
        had.add(topic);
        out.push({ topic, quote: sentence.length > MAX_QUOTE ? `${sentence.slice(0, MAX_QUOTE - 1).trimEnd()}…` : sentence });
      }
    }
  }
  return out;
}

export function namesNoise(text: string): boolean {
  return sentences(text).some((s) => complains(withoutAccordingTo(s), 'noise'));
}

const QUIET = /\b(ruhig(e[rsmn]?)?|friedlich\w*|quiet(?! hours?\b)|peaceful\w*|calm|tranquil|ruhe(?= ))\b|\bruhe(?=[.!,]|$)|nicht ruhiger sein|(not|n't) be quieter/gi;

/** How many of these call it quiet. "Nicht ruhig" is a complaint and counts there. */
export function quietIn(texts: string[]): number {
  return texts.filter((text) => sentences(text).some((s) => [...s.matchAll(QUIET)].some((m) => !NEGATED.test(s.slice(0, m.index))))).length;
}

// ─── Airbnb's own summary of all reviews on a subject ────────────────────────

const PRAISE = "(great|good|nice|comfortable|convenient\\w*|friendly|helpful|clean|spacious|cozy|cosy|lovely|close|near|central\\w*|easy|within|gut\\w*|schön\\w*|bequem\\w*|gemütlich\\w*|freundlich\\w*|sauber\\w*|zentral\\w*|nah\\w*|leicht|geräumig\\w*|praktisch\\w*)";
/** "But close to the beach": a "but" that goes on praising. */
const BUT_PRAISE = new RegExp(`\\b(aber|jedoch|but|though|although)\\s+(also |still |yet |auch |dennoch |trotzdem |immer noch |it is |it's |it is also |the )?((?!${PRAISE}|no\\b|not\\b|nicht\\b|kein)[\\wäöüß']+\\s+)?${PRAISE}(?![\\wäöüß])`,'gi');
/** Some guests set apart who say something. "Einige blieben mehrere Monate" is no objection. */
const SOME_SAY = [
  /\b(einige|manche|mehrere|wenige|vereinzelte?|ein gast|ein paar)\b[^.]{0,40}\b(fanden|finden|bemängel\w+|bemerk\w+|berichte\w+|erwähn\w+|merk\w+|wünsch\w+|hatten|hörten|sagten|beschwer\w+|stör\w+|hinw\w+|empf[aie]nden)\b/i,
  /\b(some|several|a few|couple|one|another)\b[^.]{0,20}\b(found|find|not(ed?|ing)|said|say|mention\w*|report\w*|wish\w*|felt|complain\w*|had|heard|experienced)\b/i,
];
const PRAISED = new RegExp(`(?<![\\wäöüß])${PRAISE}(?![\\wäöüß])`,'i');
const TAKEN_BACK = /(?<![\wäöüß])(not|nicht|kein\w*|no|never|too|zu|less|wenig\w*)(?![\wäöüß])|n't\b/i;

/** Does the summary hold a "but" that matters? */
export function hasObjection(text: string): boolean {
  const s = plain(text)
    .replace(/\b(aber|jedoch|but|though)\s+(\S+\s+)?(dennoch|trotzdem|immer noch|still|yet)\b/gi, '')
    .replace(/\beven though\b/gi, '')
    .replace(/\bnot only\b[^.]*?\bbut\b/gi, '')
    .replace(BUT_PRAISE, '');
  if (/\b(aber|jedoch|allerdings|but|though|although|however)\b/i.test(s)) return true;
  return SOME_SAY.some((some) => {
    const m = some.exec(s);
    if (!m) return false;
    const rest = s.slice(m.index).split('.')[0];
    return !PRAISED.test(rest) || TAKEN_BACK.test(rest);
  });
}

const SET_APART = /\b(einige|manche|mehrere|wenige|vereinzelte?|ein gast|ein paar|some|several|a few|(a )?couple|one (guest|said|noted|mentioned|found)|another)\b/i;

/** The summary on how quiet it is: does it, or do some in it, say otherwise? "Quiet, but central" does not. */
export function quietDoubted(text: string): boolean {
  return namesNoise(text) || (SET_APART.test(text) && hasObjection(text));
}
