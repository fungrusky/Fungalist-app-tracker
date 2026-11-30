/* Nastavitve aplikacije. To je edina datoteka, ki jo je treba urejati za nove izdelke ali ocene. */

/* Naslov, kamor aplikacija pošilja podatke (Google Apps Script, glej backend/). Prazno = brez pošiljanja. */
const SYNC_URL = "";

/* Naslov strežnika za obvestila (Cloudflare Worker, glej backend/push-worker.js). Prazno = brez obvestil. */
const PUSH_URL = "https://fungalist-dnevnik-push.fungalist.workers.dev";

/* Knjižnica ocen 1–10, 10 je vedno najboljše. ključ: [ime, namig].
   Ključev ne spreminjaj: pod njimi so shranjeni že vneseni dnevi. */
const LIBRARY = {
  anx: ["Umirjenost", "10 = brez napetosti"],
  eff: ["Učinkovitost pri delu", "10 = vse teče"],
  hook: ["Zbranost", "10 = takoj si notri"],
  switch: ["Preklapljanje med opravili", "10 = brez izgube niti"],
  energy: ["Energija", "10 = polna"],
  off: ["Izklop zvečer", "10 = takoj ugasneš"],
  clarity: ["Jasnost dneva", "10 = jasen načrt"],
  social: ["Socialni stiki", "10 = lahko, rad"],
  morning: ["Jutranja jasnost", "10 = bister takoj"],
  memory: ["Spomin / iskanje besed", "10 = nič na jeziku"],
  drive: ["Volja / motivacija", "10 = komaj čakaš"],
  mood: ["Razpoloženje", "10 = odlično"],
  sleepq: ["Kvaliteta spanja", "10 = spočit"],
  health: ["Telesno počutje", "10 = povsem zdrav"]
};

/* Izdelki. metrics = osnovne ocene za ta izdelek (ključi iz knjižnice).
   storageKey določa, kje na telefonu so shranjeni vnosi.
   Bradovec obdrži stari ključ bradovec_log_v1, da se že vneseni dnevi ne izgubijo. */
const PROGRAMS = [
  { id: "bradovec", name: "Resasti bradovec", storageKey: "bradovec_log_v1", metrics: ["hook", "memory", "morning", "drive", "mood"] },
  { id: "reishi", name: "Reishi", storageKey: "fungalist_log_reishi_v1", metrics: ["anx", "off", "sleepq", "health", "mood"] },
  /* Oba skupaj: ocene povzamejo bradovec (glava) in reishi (mir, spanje). */
  { id: "paket", name: "Celostni paket", label: "Celostni paket (bradovec + reishi)", storageKey: "fungalist_log_paket_v1",
    /* več gob v enem dnevniku: pri vsakem odmerku se zabeleži, katera in koliko */
    items: [{ id: "bradovec", name: "Resasti bradovec" }, { id: "reishi", name: "Reishi" }], metrics: ["hook", "memory", "anx", "off", "sleepq", "mood"] },
  { id: "adaptogenius", name: "Adaptogenius", storageKey: "fungalist_log_adaptogenius_v1", metrics: ["energy", "anx", "drive", "health", "mood"] },
  { id: "cognigenius", name: "Cognigenius", storageKey: "fungalist_log_cognigenius_v1", metrics: ["hook", "eff", "switch", "memory", "clarity"] },
  { id: "somnigenius", name: "Somnigenius", storageKey: "fungalist_log_somnigenius_v1", metrics: ["sleepq", "off", "morning", "energy"] }
];

/* Lastni elementi stranke: največ toliko aktivnih na izdelek, namig pod drsnikom. */
const CUSTOM_MAX = 3;
const CUSTOM_HINT = "10 = šlo je odlično";

/* Odmerki na dan: ključ zapisa in napis. */
const DOSES = [
  ["took_m", "Zjutraj"],
  ["took_n", "Opoldan"],
  ["took_a", "Popoldan"],
  ["took_e", "Zvečer"]
];

/* Koliko prvih vnosov šteje za izhodišče. */
const BASELINE_DAYS = 3;

/* Začetni vprašalnik o ritmu življenja: [ključ, vprašanje, možnosti]. Shrani se zaporedna številka izbire. */
const RHYTHM = [
  ["sleep", "Koliko običajno spiš", ["manj kot 6 ur", "6 do 7 ur", "7 do 8 ur", "več kot 8 ur"]],
  ["coffee", "Kav na dan", ["nič", "1 do 2", "3 do 4", "5 ali več"]],
  ["move", "Gibanje na teden", ["nič", "1 do 2-krat", "3 do 4-krat", "5-krat ali več"]],
  ["work", "Tvoj dan", ["večinoma sede", "večinoma na nogah", "fizično delo", "izmene ali nočno delo"]],
  ["stress", "Pritisk v zadnjem času", ["malo", "srednje", "veliko"]]
];

/* Največ ciljev na izdelek. */
const GOALS_MAX = 3;
