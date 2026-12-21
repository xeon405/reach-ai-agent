// Auto-detect a lead's country from whatever a CSV row happens to contain.
//
// Scraped directories rarely fill a `country` column; they usually carry a
// city/state, a postcode glued to a state, a phone number, or a website domain.
// Without this, every imported row landed with country = null unless the user
// picked one by hand for the whole batch — and the send window fell back to the
// sender's clock.
//
// Pure and browser-safe: CSV import, manual entry and the tests all use the
// same logic. It mirrors the resolution order in
// supabase/functions/_shared/send-window.ts, but works on raw CSV fields and
// returns the display names used by the country pickers ("United States",
// "United Kingdom", "UAE", ...).

export type Country = string;

const ISO_NAMES: Record<string, Country> = {
  US: "United States",
  CA: "Canada",
  MX: "Mexico",
  GB: "United Kingdom",
  IE: "Ireland",
  FR: "France",
  DE: "Germany",
  ES: "Spain",
  PT: "Portugal",
  IT: "Italy",
  NL: "Netherlands",
  BE: "Belgium",
  LU: "Luxembourg",
  CH: "Switzerland",
  AT: "Austria",
  SE: "Sweden",
  NO: "Norway",
  DK: "Denmark",
  FI: "Finland",
  IS: "Iceland",
  PL: "Poland",
  CZ: "Czechia",
  SK: "Slovakia",
  HU: "Hungary",
  RO: "Romania",
  BG: "Bulgaria",
  GR: "Greece",
  HR: "Croatia",
  SI: "Slovenia",
  RS: "Serbia",
  BA: "Bosnia and Herzegovina",
  EE: "Estonia",
  LV: "Latvia",
  LT: "Lithuania",
  UA: "Ukraine",
  RU: "Russia",
  BY: "Belarus",
  TR: "Turkey",
  CY: "Cyprus",
  MT: "Malta",
  AU: "Australia",
  NZ: "New Zealand",
  IN: "India",
  PK: "Pakistan",
  BD: "Bangladesh",
  LK: "Sri Lanka",
  NP: "Nepal",
  AE: "UAE",
  SA: "Saudi Arabia",
  QA: "Qatar",
  KW: "Kuwait",
  BH: "Bahrain",
  OM: "Oman",
  JO: "Jordan",
  LB: "Lebanon",
  IL: "Israel",
  PS: "Palestine",
  IQ: "Iraq",
  IR: "Iran",
  SY: "Syria",
  YE: "Yemen",
  EG: "Egypt",
  MA: "Morocco",
  DZ: "Algeria",
  TN: "Tunisia",
  LY: "Libya",
  SD: "Sudan",
  NG: "Nigeria",
  GH: "Ghana",
  KE: "Kenya",
  ZA: "South Africa",
  ET: "Ethiopia",
  TZ: "Tanzania",
  UG: "Uganda",
  SG: "Singapore",
  MY: "Malaysia",
  ID: "Indonesia",
  PH: "Philippines",
  TH: "Thailand",
  VN: "Vietnam",
  CN: "China",
  HK: "Hong Kong",
  TW: "Taiwan",
  JP: "Japan",
  KR: "South Korea",
  KP: "North Korea",
  MM: "Myanmar",
  KH: "Cambodia",
  BR: "Brazil",
  AR: "Argentina",
  CL: "Chile",
  CO: "Colombia",
  PE: "Peru",
  VE: "Venezuela",
  EC: "Ecuador",
  BO: "Bolivia",
  PY: "Paraguay",
  UY: "Uruguay",
  KZ: "Kazakhstan",
};

const ALPHA3: Record<string, Country> = {
  USA: "United States",
  GBR: "United Kingdom",
  CAN: "Canada",
  AUS: "Australia",
  NZL: "New Zealand",
  IND: "India",
  PAK: "Pakistan",
  BGD: "Bangladesh",
  LKA: "Sri Lanka",
  NPL: "Nepal",
  DEU: "Germany",
  FRA: "France",
  ESP: "Spain",
  ITA: "Italy",
  NLD: "Netherlands",
  BEL: "Belgium",
  CHE: "Switzerland",
  AUT: "Austria",
  SWE: "Sweden",
  NOR: "Norway",
  DNK: "Denmark",
  FIN: "Finland",
  IRL: "Ireland",
  PRT: "Portugal",
  POL: "Poland",
  CZE: "Czechia",
  HUN: "Hungary",
  ROU: "Romania",
  GRC: "Greece",
  TUR: "Turkey",
  RUS: "Russia",
  UKR: "Ukraine",
  ARE: "UAE",
  SAU: "Saudi Arabia",
  QAT: "Qatar",
  KWT: "Kuwait",
  BHR: "Bahrain",
  OMN: "Oman",
  EGY: "Egypt",
  ZAF: "South Africa",
  NGA: "Nigeria",
  KEN: "Kenya",
  SGP: "Singapore",
  MYS: "Malaysia",
  IDN: "Indonesia",
  PHL: "Philippines",
  THA: "Thailand",
  VNM: "Vietnam",
  CHN: "China",
  HKG: "Hong Kong",
  TWN: "Taiwan",
  JPN: "Japan",
  KOR: "South Korea",
  MEX: "Mexico",
  BRA: "Brazil",
  ARG: "Argentina",
  CHL: "Chile",
  COL: "Colombia",
  PER: "Peru",
};

const COUNTRY_ALIASES: Record<string, Country> = {
  usa: "United States",
  us: "United States",
  "united states of america": "United States",
  america: "United States",
  uk: "United Kingdom",
  "great britain": "United Kingdom",
  britain: "United Kingdom",
  england: "United Kingdom",
  scotland: "United Kingdom",
  wales: "United Kingdom",
  "northern ireland": "United Kingdom",
  uae: "UAE",
  "united arab emirates": "UAE",
  dubai: "UAE",
  "abu dhabi": "UAE",
  "south korea": "South Korea",
  korea: "South Korea",
  "republic of korea": "South Korea",
  "north korea": "North Korea",
  "russian federation": "Russia",
  "czech republic": "Czechia",
  turkiye: "Turkey",
  holland: "Netherlands",
  "viet nam": "Vietnam",
};

function squash(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ");
}

const COUNTRY_LOOKUP: Record<string, Country> = { ...COUNTRY_ALIASES };
for (const name of Object.values(ISO_NAMES)) COUNTRY_LOOKUP[squash(name)] = name;

const PLACEHOLDERS = new Set([
  "",
  "n/a",
  "na",
  "none",
  "unknown",
  "null",
  "-",
  "--",
  "—",
  "not specified",
  "other",
]);

/** "usa" / "US" / "United States of America" -> "United States". Null if unknown. */
export function normalizeCountryName(raw: string): Country | null {
  const key = squash(raw);
  if (!key || PLACEHOLDERS.has(key)) return null;
  if (COUNTRY_LOOKUP[key]) return COUNTRY_LOOKUP[key];
  const upper = key.toUpperCase();
  if (ISO_NAMES[upper]) return ISO_NAMES[upper];
  if (ALPHA3[upper]) return ALPHA3[upper];
  return null;
}

/**
 * The value to store for an explicit `country` cell: normalized when we know
 * the country, otherwise the trimmed text as written (a country we do not list
 * is still better than throwing it away). Blank/placeholder cells return null
 * so the caller can try the rest of the row.
 */
export function countryFromCell(raw: string): Country | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const key = squash(trimmed);
  if (PLACEHOLDERS.has(key)) return null;
  const named = normalizeCountryName(trimmed);
  if (named) return named;
  // Some directories put a state or postcode fragment in the country column
  // ("TX", "tx 75001", "Birmingham B3 1QS"). Resolve that instead of storing
  // a non-country string that would not match the country filters.
  const viaPlace = countryFromPlacePart(trimmed, false);
  if (viaPlace) return viaPlace;
  return trimmed;
}

// ---- states / provinces ------------------------------------------------

const REGION_COUNTRY: Record<string, Country> = {};

function addRegions(country: Country, entries: Array<[string, string]>) {
  for (const [code, name] of entries) {
    if (code) REGION_COUNTRY[squash(code)] = country;
    REGION_COUNTRY[squash(name)] = country;
  }
}

const US_STATES: Array<[string, string]> = [
  ["AL", "Alabama"],
  ["AK", "Alaska"],
  ["AZ", "Arizona"],
  ["AR", "Arkansas"],
  ["CA", "California"],
  ["CO", "Colorado"],
  ["CT", "Connecticut"],
  ["DE", "Delaware"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["HI", "Hawaii"],
  ["ID", "Idaho"],
  ["IL", "Illinois"],
  ["IN", "Indiana"],
  ["IA", "Iowa"],
  ["KS", "Kansas"],
  ["KY", "Kentucky"],
  ["LA", "Louisiana"],
  ["ME", "Maine"],
  ["MD", "Maryland"],
  ["MA", "Massachusetts"],
  ["MI", "Michigan"],
  ["MN", "Minnesota"],
  ["MS", "Mississippi"],
  ["MO", "Missouri"],
  ["MT", "Montana"],
  ["NE", "Nebraska"],
  ["NV", "Nevada"],
  ["NH", "New Hampshire"],
  ["NJ", "New Jersey"],
  ["NM", "New Mexico"],
  ["NY", "New York"],
  ["NC", "North Carolina"],
  ["ND", "North Dakota"],
  ["OH", "Ohio"],
  ["OK", "Oklahoma"],
  ["OR", "Oregon"],
  ["PA", "Pennsylvania"],
  ["RI", "Rhode Island"],
  ["SC", "South Carolina"],
  ["SD", "South Dakota"],
  ["TN", "Tennessee"],
  ["TX", "Texas"],
  ["UT", "Utah"],
  ["VT", "Vermont"],
  ["VA", "Virginia"],
  ["WA", "Washington"],
  ["WV", "West Virginia"],
  ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
  ["DC", "District of Columbia"],
];
addRegions("United States", US_STATES);

const US_CODES = new Set(US_STATES.map(([code]) => code.toLowerCase()));

// Canadian and Australian territories collide on NT and WA/SA are ambiguous
// with US states / Saudi Arabia, so those three only match by full name.
addRegions("Canada", [
  ["AB", "Alberta"],
  ["BC", "British Columbia"],
  ["MB", "Manitoba"],
  ["NB", "New Brunswick"],
  ["NL", "Newfoundland and Labrador"],
  ["NS", "Nova Scotia"],
  ["", "Northwest Territories"],
  ["NU", "Nunavut"],
  ["ON", "Ontario"],
  ["PE", "Prince Edward Island"],
  ["QC", "Quebec"],
  ["SK", "Saskatchewan"],
  ["YT", "Yukon"],
]);

addRegions("Australia", [
  ["NSW", "New South Wales"],
  ["VIC", "Victoria"],
  ["QLD", "Queensland"],
  ["", "Western Australia"],
  ["", "South Australia"],
  ["TAS", "Tasmania"],
  ["ACT", "Australian Capital Territory"],
  ["", "Northern Territory"],
]);

const AU_CODES = new Set(["nsw", "vic", "qld", "tas", "act"]);

addRegions("UAE", [
  ["", "Abu Dhabi"],
  ["", "Dubai"],
  ["", "Sharjah"],
  ["", "Ajman"],
  ["", "Fujairah"],
  ["", "Ras Al Khaimah"],
  ["", "Umm Al Quwain"],
]);

addRegions("India", [
  ["", "Andhra Pradesh"],
  ["", "Arunachal Pradesh"],
  ["", "Assam"],
  ["", "Bihar"],
  ["", "Chhattisgarh"],
  ["", "Goa"],
  ["", "Gujarat"],
  ["", "Haryana"],
  ["", "Himachal Pradesh"],
  ["", "Jharkhand"],
  ["", "Karnataka"],
  ["", "Kerala"],
  ["", "Madhya Pradesh"],
  ["", "Maharashtra"],
  ["", "Manipur"],
  ["", "Meghalaya"],
  ["", "Mizoram"],
  ["", "Nagaland"],
  ["", "Odisha"],
  ["", "Orissa"],
  ["", "Rajasthan"],
  ["", "Sikkim"],
  ["", "Tamil Nadu"],
  ["", "Telangana"],
  ["", "Tripura"],
  ["", "Uttar Pradesh"],
  ["", "Uttarakhand"],
  ["", "West Bengal"],
  ["", "Delhi"],
  ["", "New Delhi"],
  ["", "Jammu and Kashmir"],
  ["", "Ladakh"],
  ["", "Chandigarh"],
  ["", "Puducherry"],
]);

// ---- postcodes ----------------------------------------------------------

const US_STATE_ZIP_RE = /^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/;
const CA_POSTCODE_RE = /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i;
const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const CA_POSTCODE_EXACT_RE = /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i;
const UK_POSTCODE_EXACT_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

function countryFromPlacePart(raw: string, strictCodes: boolean): Country | null {
  const token = raw.trim();
  if (!token) return null;
  // In a whitespace-separated fallback scan ("… Austin TX 78702"), a lowercase
  // two-letter word ("in", "of") must never read as a state or ISO code.
  if (strictCodes && /^[a-z]{2}$/.test(token)) return null;

  const usZip = token.match(US_STATE_ZIP_RE);
  if (usZip && US_CODES.has(usZip[1].toLowerCase())) return "United States";

  if (CA_POSTCODE_RE.test(token)) return "Canada";
  if (UK_POSTCODE_RE.test(token)) return "United Kingdom";

  const auZip = token.match(/^([A-Za-z]{2,3})\s+\d{4}$/);
  if (auZip && AU_CODES.has(auZip[1].toLowerCase())) return "Australia";

  const key = squash(token);
  if (!key) return null;
  // State/province names and codes are checked before country names so a US
  // address ending ", CA" or ", DE" is California / Delaware, not Canada /
  // Germany. An explicit country column never goes through this function.
  if (REGION_COUNTRY[key]) return REGION_COUNTRY[key];
  return normalizeCountryName(token);
}

/** Best-effort country from an address / location cell. */
export function countryFromAddress(raw: string): Country | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;

  const parts = text
    .split(/[,;\n|]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= Math.max(0, parts.length - 5); i--) {
    const found = countryFromPlacePart(parts[i], false);
    if (found) return found;
  }

  // Comma-less addresses ("123 Main St Austin TX 78702").
  if (CA_POSTCODE_RE.test(text)) return "Canada";
  if (UK_POSTCODE_RE.test(text)) return "United Kingdom";
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = words.length - 1; i >= Math.max(0, words.length - 5); i--) {
    const found = countryFromPlacePart(words[i], true);
    if (found) return found;
  }
  return null;
}

function countryFromPostal(raw: string): Country | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (CA_POSTCODE_EXACT_RE.test(value)) return "Canada";
  if (UK_POSTCODE_EXACT_RE.test(value)) return "United Kingdom";
  return countryFromPlacePart(value, true);
}

// ---- cities -------------------------------------------------------------

const CITY_COUNTRY: Record<string, Country> = {};

function addCities(country: Country, names: string) {
  for (const name of names.split(",")) {
    const key = squash(name);
    if (key) CITY_COUNTRY[key] = country;
  }
}

addCities(
  "United States",
  "new york,new york city,nyc,los angeles,chicago,houston,phoenix,philadelphia,san antonio,san diego,dallas,san jose,austin,jacksonville,fort worth,columbus,charlotte,san francisco,indianapolis,seattle,denver,washington,boston,el paso,nashville,detroit,oklahoma city,portland,las vegas,memphis,louisville,baltimore,milwaukee,albuquerque,tucson,fresno,sacramento,kansas city,mesa,atlanta,omaha,colorado springs,raleigh,long beach,virginia beach,miami,oakland,minneapolis,tulsa,tampa,arlington,new orleans,wichita,cleveland,bakersfield,aurora,anaheim,honolulu,santa ana,riverside,corpus christi,lexington,stockton,henderson,saint paul,st paul,cincinnati,pittsburgh,greensboro,anchorage,plano,lincoln,orlando,irvine,newark,toledo,durham,chula vista,fort wayne,jersey city,st petersburg,laredo,madison,chandler,buffalo,lubbock,scottsdale,reno,glendale,gilbert,winston-salem,norfolk,chesapeake,garland,irving,hialeah,fremont,boise,richmond,baton rouge,spokane,des moines,tacoma,san bernardino,modesto,fontana,santa clarita,oxnard,fayetteville,rochester,huntington beach,salt lake city,grand rapids,amarillo,yonkers,montgomery,akron,little rock,huntsville,augusta,port st lucie,grand prairie,overland park,tallahassee,tempe,mckinney,mobile,cape coral,dayton,shreveport,knoxville,worcester,provo",
);
addCities(
  "Canada",
  "toronto,montreal,vancouver,ottawa,calgary,edmonton,winnipeg,quebec city,halifax,mississauga,brampton,markham,vaughan,richmond hill,burnaby,surrey,laval",
);
addCities(
  "United Kingdom",
  "london,manchester,liverpool,leeds,sheffield,newcastle upon tyne,newcastle,nottingham,leicester,southampton,brighton,glasgow,edinburgh,aberdeen,dundee,cardiff,swansea,belfast",
);
addCities(
  "Australia",
  "sydney,melbourne,brisbane,perth,adelaide,canberra,gold coast,hobart,darwin",
);
addCities("New Zealand", "auckland,wellington,christchurch,tauranga,dunedin");
addCities(
  "India",
  "mumbai,bombay,bengaluru,bangalore,delhi,new delhi,hyderabad,chennai,madras,kolkata,calcutta,pune,ahmedabad,surat,jaipur,lucknow,chandigarh,noida,gurgaon,gurugram,kochi,coimbatore,indore,bhopal,nagpur,visakhapatnam,thane,navi mumbai,vadodara,ludhiana,agra,nashik,patna",
);
addCities("UAE", "dubai,abu dhabi,sharjah,ajman,fujairah,ras al khaimah,umm al quwain,al ain");
addCities("Saudi Arabia", "riyadh,jeddah,dammam,mecca,makkah,medina,madinah,khobar,dhahran");
addCities("Qatar", "doha");
addCities("Kuwait", "kuwait city");
addCities("Bahrain", "manama");
addCities("Oman", "muscat");
addCities("Egypt", "cairo,alexandria,giza");
addCities("Morocco", "casablanca,rabat,marrakesh");
addCities("Nigeria", "lagos,abuja,port harcourt,ibadan");
addCities("Kenya", "nairobi,mombasa");
addCities("South Africa", "johannesburg,cape town,durban,pretoria");
addCities("Pakistan", "karachi,lahore,islamabad,rawalpindi,faisalabad,multan,peshawar");
addCities("Bangladesh", "dhaka,chittagong");
addCities("Sri Lanka", "colombo");
addCities("Nepal", "kathmandu");
addCities("Singapore", "singapore");
addCities("Malaysia", "kuala lumpur,penang,johor bahru");
addCities("Indonesia", "jakarta,surabaya,bandung,medan");
addCities("Philippines", "manila,quezon city,cebu city,davao city,makati");
addCities("Thailand", "bangkok,chiang mai,phuket");
addCities("Vietnam", "ho chi minh city,hanoi,da nang");
addCities("Hong Kong", "hong kong");
addCities("Taiwan", "taipei,kaohsiung,taichung");
addCities("China", "beijing,shanghai,shenzhen,guangzhou,chengdu,hangzhou,wuhan");
addCities("Japan", "tokyo,osaka,kyoto,nagoya,yokohama,fukuoka,sapporo");
addCities("South Korea", "seoul,busan,incheon");
addCities("Mexico", "mexico city,guadalajara,monterrey,tijuana,cancun");
addCities("Brazil", "sao paulo,rio de janeiro,brasilia,belo horizonte,curitiba,porto alegre");
addCities("Argentina", "buenos aires,cordoba,rosario");
addCities("Chile", "santiago");
addCities("Colombia", "bogota,medellin,cali");
addCities("Peru", "lima");
addCities("Ireland", "dublin,cork");
addCities("France", "paris,lyon,marseille,toulouse,nice");
addCities("Germany", "berlin,munich,hamburg,frankfurt,cologne,stuttgart,dusseldorf");
addCities("Spain", "madrid,barcelona,valencia,seville,bilbao");
addCities("Italy", "milan,rome,turin,naples");
addCities("Netherlands", "amsterdam,rotterdam,the hague,utrecht");
addCities("Portugal", "lisbon,porto");
addCities("Belgium", "brussels,antwerp");
addCities("Switzerland", "zurich,geneva,basel");
addCities("Austria", "vienna,salzburg");
addCities("Sweden", "stockholm,gothenburg");
addCities("Norway", "oslo");
addCities("Denmark", "copenhagen");
addCities("Finland", "helsinki");
addCities("Poland", "warsaw,krakow");
addCities("Czechia", "prague");
addCities("Hungary", "budapest");
addCities("Romania", "bucharest");
addCities("Greece", "athens");
addCities("Turkey", "istanbul,ankara,izmir");
addCities("Russia", "moscow,saint petersburg");
addCities("Ukraine", "kyiv,kiev,lviv,odesa");

function countryFromCity(raw: string): Country | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  // "Austin, TX", "Austin TX 78701", "Toronto, Ontario" — the state part wins.
  const viaPlace = countryFromAddress(text);
  if (viaPlace) return viaPlace;
  const first = text.split(",")[0].trim();
  return CITY_COUNTRY[squash(first)] ?? null;
}

// ---- phone --------------------------------------------------------------

const DIAL_CODES: Record<string, Country> = {
  "44": "United Kingdom",
  "91": "India",
  "971": "UAE",
  "966": "Saudi Arabia",
  "974": "Qatar",
  "965": "Kuwait",
  "973": "Bahrain",
  "968": "Oman",
  "20": "Egypt",
  "212": "Morocco",
  "213": "Algeria",
  "216": "Tunisia",
  "218": "Libya",
  "249": "Sudan",
  "27": "South Africa",
  "234": "Nigeria",
  "233": "Ghana",
  "254": "Kenya",
  "251": "Ethiopia",
  "255": "Tanzania",
  "256": "Uganda",
  "92": "Pakistan",
  "880": "Bangladesh",
  "94": "Sri Lanka",
  "977": "Nepal",
  "65": "Singapore",
  "60": "Malaysia",
  "62": "Indonesia",
  "63": "Philippines",
  "66": "Thailand",
  "84": "Vietnam",
  "86": "China",
  "852": "Hong Kong",
  "886": "Taiwan",
  "81": "Japan",
  "82": "South Korea",
  "61": "Australia",
  "64": "New Zealand",
  "49": "Germany",
  "33": "France",
  "34": "Spain",
  "39": "Italy",
  "31": "Netherlands",
  "32": "Belgium",
  "352": "Luxembourg",
  "41": "Switzerland",
  "43": "Austria",
  "353": "Ireland",
  "351": "Portugal",
  "48": "Poland",
  "420": "Czechia",
  "421": "Slovakia",
  "36": "Hungary",
  "40": "Romania",
  "359": "Bulgaria",
  "30": "Greece",
  "385": "Croatia",
  "386": "Slovenia",
  "381": "Serbia",
  "46": "Sweden",
  "47": "Norway",
  "45": "Denmark",
  "358": "Finland",
  "354": "Iceland",
  "90": "Turkey",
  "7": "Russia",
  "380": "Ukraine",
  "375": "Belarus",
  "972": "Israel",
  "962": "Jordan",
  "961": "Lebanon",
  "964": "Iraq",
  "98": "Iran",
  "963": "Syria",
  "967": "Yemen",
  "52": "Mexico",
  "55": "Brazil",
  "54": "Argentina",
  "56": "Chile",
  "57": "Colombia",
  "51": "Peru",
  "58": "Venezuela",
  "593": "Ecuador",
  "591": "Bolivia",
  "595": "Paraguay",
  "598": "Uruguay",
  "357": "Cyprus",
  "356": "Malta",
  "77": "Kazakhstan",
};

// +1 is shared by the US and Canada, so it is only a last-resort US signal.
function countryFromPhone(raw: string): { country: Country | null; nanp: boolean } {
  const first = String(raw ?? "")
    .split(/[;/]| or /i)[0]
    .trim();
  if (!first) return { country: null, nanp: false };
  const compact = first.replace(/[^\d+]/g, "");
  let intl = "";
  if (compact.startsWith("+")) intl = compact.slice(1).replace(/\D/g, "");
  else if (/^00\d/.test(compact)) intl = compact.slice(2).replace(/\D/g, "");
  else if (/^1\d{10}$/.test(compact)) intl = compact; // "1-512-555-1234"
  if (!intl) return { country: null, nanp: false };

  for (const len of [3, 2, 1]) {
    const code = intl.slice(0, len);
    if (code === "1") return { country: null, nanp: true };
    if (DIAL_CODES[code]) return { country: DIAL_CODES[code], nanp: false };
  }
  return { country: null, nanp: false };
}

// ---- website / email ccTLD ---------------------------------------------

// Generic TLDs (.com, .co, .io, .ai, .app …) say nothing about location. `.co`
// is deliberately excluded even though it is Colombia's ccTLD because it is
// overwhelmingly used as a generic startup domain.
const CCTLD_ISO: Record<string, string> = {
  uk: "GB",
  ie: "IE",
  in: "IN",
  ae: "AE",
  sa: "SA",
  qa: "QA",
  kw: "KW",
  bh: "BH",
  om: "OM",
  au: "AU",
  nz: "NZ",
  ca: "CA",
  us: "US",
  de: "DE",
  fr: "FR",
  es: "ES",
  it: "IT",
  nl: "NL",
  be: "BE",
  ch: "CH",
  at: "AT",
  se: "SE",
  no: "NO",
  dk: "DK",
  fi: "FI",
  pl: "PL",
  cz: "CZ",
  ro: "RO",
  gr: "GR",
  tr: "TR",
  ru: "RU",
  ua: "UA",
  za: "ZA",
  ng: "NG",
  ke: "KE",
  eg: "EG",
  il: "IL",
  br: "BR",
  mx: "MX",
  ar: "AR",
  cl: "CL",
  pe: "PE",
  jp: "JP",
  kr: "KR",
  cn: "CN",
  hk: "HK",
  tw: "TW",
  sg: "SG",
  my: "MY",
  th: "TH",
  vn: "VN",
  ph: "PH",
  id: "ID",
  pk: "PK",
  bd: "BD",
  lk: "LK",
  np: "NP",
  pt: "PT",
  ma: "MA",
  dz: "DZ",
  tn: "TN",
  gh: "GH",
  et: "ET",
  tz: "TZ",
  ug: "UG",
  jo: "JO",
  lb: "LB",
  iq: "IQ",
  ir: "IR",
  sd: "SD",
  ye: "YE",
  sy: "SY",
  ps: "PS",
  hr: "HR",
  si: "SI",
  rs: "RS",
  sk: "SK",
  hu: "HU",
  bg: "BG",
  lt: "LT",
  lv: "LV",
  ee: "EE",
  by: "BY",
  kz: "KZ",
  is: "IS",
  lu: "LU",
  mt: "MT",
  cy: "CY",
};

const TLD_COUNTRY: Record<string, Country> = {};
for (const [tld, iso] of Object.entries(CCTLD_ISO)) {
  const name = ISO_NAMES[iso];
  if (name) TLD_COUNTRY[tld] = name;
}

function countryFromDomain(raw: string): Country | null {
  let host = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!host) return null;
  if (host.includes("@")) host = host.slice(host.lastIndexOf("@") + 1);
  host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  host = host
    .split(/[/?#\s]/)[0]
    .replace(/:\d+$/, "")
    .replace(/^www\./, "")
    .replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  return TLD_COUNTRY[parts[parts.length - 1]] ?? null;
}

// ---- public entry point -------------------------------------------------

export interface CountrySignals {
  address?: string;
  location?: string;
  state?: string;
  city?: string;
  postal?: string;
  phone?: string;
  website?: string;
  email?: string;
}

/**
 * Infer the country for one CSV row from its non-country fields, in order of
 * reliability: state/province, address/postcode, city, international phone
 * (non-US/Canada), website/email ccTLD, then +1 as a United States fallback.
 * Returns null when the row genuinely carries no location hint.
 */
export function inferCountry(signals: CountrySignals): Country | null {
  const stateRaw = String(signals.state ?? "").trim();
  if (stateRaw) {
    const direct = REGION_COUNTRY[squash(stateRaw)] ?? normalizeCountryName(stateRaw);
    if (direct) return direct;
    const viaAddr = countryFromAddress(stateRaw);
    if (viaAddr) return viaAddr;
  }

  const address = [signals.address, signals.location]
    .filter((v) => v && String(v).trim())
    .join(", ");
  if (address) {
    const viaAddr = countryFromAddress(address);
    if (viaAddr) return viaAddr;
  }

  const postalRaw = String(signals.postal ?? "").trim();
  if (postalRaw) {
    const viaPostal = countryFromPostal(postalRaw);
    if (viaPostal) return viaPostal;
  }

  const cityRaw = String(signals.city ?? "").trim();
  if (cityRaw) {
    const viaCity = countryFromCity(cityRaw);
    if (viaCity) return viaCity;
  }

  const phone = countryFromPhone(signals.phone ?? "");
  if (phone.country) return phone.country;

  const viaSite =
    countryFromDomain(signals.website ?? "") ?? countryFromDomain(signals.email ?? "");
  if (viaSite) return viaSite;

  if (phone.nanp) return "United States";
  return null;
}
