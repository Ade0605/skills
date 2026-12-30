/* Lasgidi — game engine. Pure functions over a plain JSON state object.
 * No DOM access here, so the whole game runs (and is tested) under Node.
 *
 * Design rules that answer the problems seen in Lagos Life:
 *  - Every naira moves through post(), which writes a hash-chained ledger
 *    line. No other code touches cash or bank directly.
 *  - Money is whole naira (integers). No floats, no rounding drift.
 *  - All randomness comes from a seeded PRNG stored in the state, so a save
 *    plus its action log can be replayed and verified.
 *  - Money has sinks (inflation, rent, upkeep, neglect, fines, fraud) so the
 *    economy cannot inflate to "everyone is a billionaire". */
(function (root) {
  'use strict';

  var D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.LASGIDI_DATA;

  var NEEDS = ['hunger', 'energy', 'fun', 'social', 'hygiene'];
  var DECAY = { hunger: 4.5, energy: 4, fun: 3, social: 2.5, hygiene: 3 }; // per hour awake
  var STEP = 15;           // minutes per simulation step
  var START_MONTH = 9;     // October, so Detty December arrives in week 9
  var BANK_RATE = 0.003;   // weekly savings interest
  var BOND_RATE = 0.01;    // a 7-day treasury bill pays 1% at maturity
  var BOND_DAYS = 7;
  var LEDGER_KEEP = 300;
  var LOG_KEEP = 80;
  var VERSION = 1;        // save-code format
  var SCHEMA = 12;         // state shape; migrate() upgrades older saves
  // Game RULES version. A life plays by the rules it started under, so a
  // recorded life replays identically after later updates add new systems.
  // 5 = v0.5 rules; 6 adds love and family; 7 adds the CBN governor race,
  // PAYE and levies; 8 is harder still (steeper PAYE, rent reviews, luxury
  // upkeep and insurance, slower promotions).
  // 9 adds weather; 10 charges mini-games when they start, so quitting forfeits;
  // 11 adds malaria (nights without light or a net can give you a fever);
  // 12 adds car wear and breakdowns (service at Ladipo);
  // 13 adds job interviews for the degree careers (a connect still gets you in);
  // 14 adds the full Detty December: December rates, traffic, IJGB relatives, a hustle boom.
  // 15 keeps the once-a-day room limits (catch-ups, room nights) across visits, so leaving and re-entering does not reset them.
  // 16 closes the loopholes found in an audit: stock buys over the cap, manager hire/fire visits, interest-free
  // week loans, uncapped tournaments and street mini-games, old gem dates, cruise re-boarding, forged gifts, job re-applies.
  // 17 opens every place INSIDE (everyday acts by kind of place) and makes trekking open: no distance cap in a city,
  // never too tired to set off (you arrive spent, slower and stressed, but never below 5 energy).
  // 18 adds festivals and big days at their places, in their month (D.FESTIVALS): Christmas, Sallah, the New Yam
  // festival, the Eko City Marathon and Eko Style Week. Their paid work is once a day each and the prizes are capped.
  // 19 adds police divisions, polling units and hospital rooms (D.CIVIC_ACTS): report a theft and follow the case,
  // a night in the cell after a bad checkpoint argument, the doctor for malaria, and street area boys on foot or danfo.
  // 20 closes holes found in a review: the ajo walk-out after collecting (you owe the rest, 8-week ban), and
  // businesses bought without a site (now need one, and count toward the cap of 12).
  // 21 adds three daily goals (picked from the day and the life's seed, a small capped reward when all three are done)
  // and weekend events on a fixed rotation (D.EVENT_ACTS): the Abuja polo final, the PH regatta, the Lagos night market special.
  // 22 opens Accra, Ghana: a fourth city to fly or coach to (over the Seme and Aflao borders), live, work and run a shop in.
  // 23 adds London as a visit-only trip: a UK visitor visa (fee, proof of funds, five days' wait, 28 days' stay), flights only,
  // no homes, jobs, shops or pay there; overstay and you are flown home.
  // 24 is a polish and balance pass: a coach rest stop, smaller Club Cup purses, London trips that respect the visa end
  // (and no double fare leaving at midnight), the long-haul time on a jet to London, and late activities counting for the
  // day they started.
  // 25 opens Kumasi, the Garden City: Kejetia, Manhyia (Akwasidae), KNUST, Baba Yara, Lake Bosomtwe and Bonwire kente.
  // Accra–Kumasi is a domestic coach (no border fees); prices show in cedi anywhere in Ghana.
  // 26 adds Dubai as a visit-only trip with a UAE tourist visa, more of London (Camden, Brixton, the British Museum,
  // Hyde Park, Canary Wharf), two small paid engagements a visitor may do in London, and the Tube.
  // 27 fixes a review find: a ride across town past midnight on your visa's last day no longer lands you back abroad
  // after the flight home (which made you pay for a second flight the next night).
  // 28 opens Cape Coast: a coach-only city (no airport) on Ghana's coast, with Cape Coast and Elmina castles, Kakum's
  // canopy walk, the University of Cape Coast, Kotokuraba Market, the Elmina harbour and the Fetu Afahye festival.
  // 29 adds passport stamps (the first time you are in each city) and three travel achievements, and closes a review
  // find: long-haul flights (London, Dubai) no longer leave from or land in Cape Coast, which has no airport.
  // 30 adds gameplay depth: children grow up on a compressed clock (two game weeks a year) and choose university, a
  // trade or work at 18, then move out and send a little home and later marry; weekly business decisions (a big order,
  // staff skimming, a rival, an inspection); and a chief's duties, which cost your title its status if refused.
  // 31 gives the National Theatre a weekly programme (plays, concerts, dance, comedy, musicals) shown on a billboard,
  // tickets for this week's show on its nights, and a once-a-day stage crew gig.
  // 32 adds Eko Detty Fest: 21 nights at Harbour Live in December with a nightly lineup, tickets, a food village,
  // a volunteer gig, a countdown from late November and a news line every day of the fest.
  // 33 lets you perform: an open stage at the National Theatre on Wednesday nights, and from 70% there (or 5,000
  // followers) an opening-act slot at Eko Detty Fest. A rhythm mini-game; tips capped, and fame for creators.
  // 34 is a review pass: the food village at the fest is once a day; the New Year's Eve ticket counts as a December
  // event (by the month it started); once-a-day marks use the day the act started; a stage performance needs a full
  // chart (40+ notes), is collected the day it was played, and stage followers are capped at 3,000 a year.
  // 35 adds festivals through the year: Eko Carnival at Easter, the Chop Life Food Festival in July and the Eko
  // Independence Jam in October, each with a countdown, a daily news line, a programme, tickets and a volunteer gig.
  // 36 lets a food business owner rent a stall at a festival (Detty Fest and the three from rules 35): a fee up front,
  // then that business takes double on each festival day, unless a rival stall undercuts it (1 in 4 days: x1.25).
  // 37 adds a festival in each other city: Capital Culture Week (Abuja, November), the Garden City Boat Regatta (Port
  // Harcourt, February), Jamestown Wall Art Week (Accra, August) and the Kente and Craft Fair (Kumasi, May). Festival news
  // now follows the city you are in, and a Festival passport achievement is for festivals in five cities.
  // 38 adds a stage career: rehearse at the National Theatre (practice widens the beat and adds up to 10% on fees), a
  // stage reputation with levels, a manager (Eko Talent Management, 20% of fees) and a weekly headline slot at Eko
  // Convention Centre (capped fee), plus a weekly Lasgidi Live Top 10 chart.
  // 39 is a review pass: a stall booked after 18:00 starts the next day; the stall is tied to one business (not its
  // type) and its fee follows that business's weekday pattern and site; Detty Fest nights count for the Festival
  // passport; the Headliner achievement needs a passable show (40%+).
  // 40 adds the Eko Sunday League: 8 made-up neighbourhood teams, an 8-week season (7 Sunday matchdays at the Mushin
  // pitch, then a cup final at the National Stadium), sign for a team, train on Wednesdays, play on Sundays, a table, and
  // capped prizes (league title, cup). Other teams' results come from a hash of the season, not the dice.
  // 41 makes money 50% easier: wages, gigs, business takings, tenant rent, prizes and fees pay 1.5x (sales, loans and
  // refunds do not). Businesses, including a new tech startup, can open in London and Dubai with a UK business visa or
  // a Dubai trade licence. More sights in London and Dubai.
  // 42 lets a life start in another city: Accra, London, Dubai or the new Cape Town (Table Mountain, the Waterfront,
  // Robben Island, Bo-Kaap, Camps Bay, Kirstenbosch, Boulders Beach). You live there with no visa: homes, jobs and
  // businesses as a resident, and you arrive with more money where life costs more. Each city sells its own clothes and cars.
  // 43 adds Eko Lagoon Lights: a floating ring stage on the lagoon off Ikoyi, shows on Friday and Saturday nights.
  // 44 adds a promotion exam for the top two ranks of every career, campus life (strikes, exam week, parties, student
  // union elections) while you study for a degree, and six more careers in Accra, London and Dubai.
  // 45 keeps lives outside Lagos local: no Lagos governorship vote, no Lagos floods or Nigerian fuel queues abroad, power
  // cuts that match the city (dumsor, load shedding, none in London or Dubai), and eviction to a friend's sofa in your city.
  // 46 makes money 70% easier: work, gigs, takings and prizes pay 2.55x (was 1.5x since rules 41).
  // 47 adds adoption: give a baby a home from the phone's Family app, on your own or with your partner.
  // 48 lets you change your lifetime dream (your goal) once a week, from the phone's Goals, and adds Gidi Bet: made-up
  // football leagues every 4 game hours and a High-Low card game, with a house edge and daily stake caps.
  // 49 lifts the caps: bets up to ₦500,000 each with no daily limit, gifts up to ₦1,000,000 with no daily limit.
  // 50–53: cab-added flights from anywhere, Eko Fashion Weekend, breaks near work, five more Lagos places and two
  // Lagos festival weeks.
  // 54 adds festival weeks in Abuja and Port Harcourt, and new places in London and Accra.
  // 55 adds festival days in Dubai, Cape Town, Kumasi and Cape Coast, and new places in Dubai and Cape Town.
  // 56 adds five dream cars at the dealers: a 6x6, a V12 roadster, a sharper hypercar, a V12 coupé and an electric coupé.
  // 57 adds everyday life: moodlets, groceries and home cooking from recipes, wall and floor finishes, daily wishes with
  // points and perks.
  // 58 adds minor offences: a tempting one-way shortcut when you drive, and car papers that need renewing yearly
  // (checkpoints fine expired papers); a record of fines in your profile.
  // 59 opens two Nigerian cities: Ibadan (coaches and the train, no airport) with UI, Bodija, Mapo Hall, Bower's
  // Tower, Cocoa House and Agodi Gardens; and Enugu, the Coal City, with Ogbete Market, Milliken Hill, the Ngwo pine
  // forest, Nike Lake and UNN at Nsukka. Each has homes, two careers, gigs, a hospital, a hotel and a festival.
  // 60 adds the Lagos–Ibadan standard-gauge train: Ebute-Metta (Yaba) to Moniya, morning and afternoon departures.
  // 61 opens Calabar, the Cross River capital: the Old Residency (in 3D), the Marina, the Slave History Museum,
  // Mary Slessor's grave, Watt Market, UNICAL, Tinapa and a drill monkey sanctuary; Efik food; a December carnival.
  // 62 adds first class on the Lagos–Ibadan train (a meal and a quiet carriage) and the odd late train.
  // 63 fills older places that had fewer than three things to do (London, Accra, Dubai, Kumasi, Cape Coast).
  // 64 adds railway work: a career at the Ebute-Metta station and snack-trolley and ticket-desk gigs at both ends of the line.
  // 65 adds power at home: generators wear out and need a technician's service (or they break), solar and inverters
  // need installing, a bigger soundproof gen and a small solar kit, and the Power app (tap the light chip).
  // 66 adds live 1-v-1 challenges against another online player (Naija Quiz and Danfo Run on the same seed):
  // the result is recorded (wins, losses, draws) and the first win of each game day pays a small prize.
  // 67 adds the daily twist: one mini-game a real day with a changed rule, the same course for everyone, a shared
  // top-10 board; a run that beats the target score pays a small prize once a game day.
  // 68 adds Friday Quiz Night: a live quiz everyone online plays in sync at 8 PM Lagos time. Places 1–3 (with at least
  // two players) win a prize, once a game week; playing at all is a night out (fun and social).
  // 71 softens the first fake-bank-SMS loss of a life (10% of the bank, at most ₦50,000 at today's prices) with a warning;
  // any later one takes the full 40% as before.
  var RULES = 71;

  var LOANS = {
    lapo: { name: 'Microfinance loan', rate: 0.04, weeks: 8, max: 50000 },
    app:  { name: 'QuickCash loan app', rate: 0.12, weeks: 4, max: 100000 },
    coop: { name: 'Staff cooperative loan', rate: 0.02, weeks: 12, max: 0 }
  };

  var AJO_SIZES = [2000, 5000, 10000, 50000];
  var AJO_MEMBERS = 6;

  var ACHIEVEMENTS = {
    home_chef: 'Home chef: cooked 20 meals from your own pantry',
    first_pay:   'First alert: got paid for a shift',
    millionaire: 'Millionaire: ₦1m net worth',
    sharp:       'Sharp guy: ignored a scam text',
    ponzi_burn:  'Lesson learnt: lost money to a Ponzi',
    ponzi_win:   'Lucky escape: a Ponzi actually paid out',
    commuter:    'Commuter: 50 trips across Lagos',
    ferry:       'Water way: took the ferry',
    punctual:    'Never late: 10 on-time shifts',
    evicted:     'Quit notice: got evicted',
    connected:   'Connected: a friend at 80+',
    graduate:    'Graduate: earned your degree',
    landlord:    'Landlord: own a house',
    ajo:         'Esusu complete: finished an ajo cycle',
    viral:       'Viral: your content blew up',
    detty:       'Survived Detty December',
    promoted:    'Promoted at work',
    traveller:   'Travelled to another city',
    first_class: 'First class: flew in a private suite',
    private_jet: 'Wheels up: flew private',
    chopper:     'Straight to the door: took a VIP chopper',
    members_club: 'Members only: joined a waterfront club',
    hyde_park:   'Lagoon living: a home in Lekki Hyde Park',
    white_wedding: 'White wedding: church, reception and after-party',
    cruise:      'All aboard: took the Lagoon Boat Cruise',
    angler:      'Big catch: landed a barracuda or a tarpon',
    gifted:      'Received a gift from another Lagosian',
    gems:        'Found all five of a day\'s gems',
    debt_free:   'Debt free: cleared every loan',
    top:         'Top of the ladder in a career',
    wedding:     'Wedding bells: got married',
    parent:      'Proud parent: welcomed a child',
    billboard:   'On the billboard: rented an ad board',
    investor:    'Investor: bought shares on the exchange',
    host:        'Owambe host: threw a party at home',
    streak7:     'Seven-day streak',
    owambe_legend: 'Owambe legend: sprayed money BIG at a wedding',
    oga:         'Oga at the top: hired domestic staff',
    pet:         'Best friend: adopted a pet',
    chief:       'Chieftaincy: took a title',
    danfo:       'Agbero approved: served 50 danfo passengers',
    japa:        'Japa: left Nigeria for a new life abroad',
    seaplot:     'Sea Plots: own a block in the water',
    dancer:      'Dance-off champion: 90% on the beat',
    on_stage:    'On stage: performed at the National Theatre and at Eko Detty Fest',
    show_stopper: 'Show-stopper: 90% on the beat as an opening act at Eko Detty Fest',
    headliner:   'Headliner: topped the bill at Eko Convention Centre',
    league_champ: 'Sunday league champions: won the Eko Sunday League',
    lagoon_lights: 'Lagoon Lights: watched a show on the lagoon',
    qualified: 'Qualified: finished a degree, an apprenticeship or a certificate',
    master_trade: 'Master of a trade: finished an apprenticeship',
    lifelong: 'Lifelong learner: three qualifications',
    cup_winner:  'Cup winners: won the Eko Sunday League cup final',
    quiz:        'Quiz champion: 10 out of 10',
    vendor:      'Online vendor: sold 100 items',
    corper:      'Corper wee! Finished your NYSC service year',
    scholar:     'Straight A: a child brought home an A',
    dynasty:     'Dynasty: the third generation of your family in Lagos',
    builder:     'Builder: built your own house, block by block',
    detty_legend: 'Detty legend: six December events in one season',
    streamer:    'Streamer: 1,000 people watched you live',
    allrounder:  'All-rounder: played 8 different sports in Lagos',
    explorer:    'Lagos explorer: visited 8 tourist sights',
    theatregoer: 'Theatregoer: saw 5 different shows at the National Theatre',
    fest_regular: 'Fest regular: 5 nights at Eko Detty Fest',
    fest_passport: 'Festival passport: went to a festival in five cities',
    festival_hopper: 'Festival hopper: Eko Carnival, the Chop Life Food Festival and the Eko Independence Jam',
    banana:      'Banana Island: bought a waterfront mansion',
    ghana_tour:  'Akwaaba: stamped in Accra, Kumasi and Cape Coast',
    globetrotter: 'Globetrotter: stamped in London and Dubai',
    every_city:  'Full passport: a stamp from every city',
    graduate_kid: 'Proud day: a child graduated from university',
    in_law:      'In-laws: a child got married'
  };

  /* ---------- small helpers ---------- */

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function roundTo(v, step) { return Math.round(v / step) * step; }
  function ceilTo(v, step) { return Math.ceil(v / step) * step; }

  // mulberry32, state kept in s.rng so saves are deterministic.
  function rand(s) {
    s.rng = (s.rng + 0x6D2B79F5) | 0;
    var t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(s, arr) { return arr[Math.floor(rand(s) * arr.length)]; }

  function fnv(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function naira(n) {
    var neg = n < 0;
    var s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-₦' : '₦') + s;
  }

  /* ---------- clock ---------- */

  function day(s) { return Math.floor(s.t / 1440); }
  function dow(s) { return day(s) % 7; }
  function minuteOfDay(s) { return s.t % 1440; }
  function hour(s) { return Math.floor(minuteOfDay(s) / 60); }
  function week(s) { return Math.floor(day(s) / 7); }
  function monthIndex(s) { return (START_MONTH + Math.floor(week(s) / 4)) % 12; }
  function isDecember(s) { return monthIndex(s) === 11; }
  function isRainy(s) { var m = monthIndex(s); return m >= 3 && m <= 9; }

  function clockLabel(s) {
    var m = minuteOfDay(s);
    var hh = String(Math.floor(m / 60)).padStart(2, '0');
    var mm = String(m % 60).padStart(2, '0');
    return D.DAYS[dow(s)] + ' ' + hh + ':' + mm;
  }
  function dateLabel(s) {
    return 'Week ' + (week(s) + 1) + ' · ' + D.MONTHS[monthIndex(s)];
  }

  /* ---------- logging & money ---------- */

  function log(s, text, kind) {
    s.log.unshift({ t: s.t, text: text, kind: kind || 'info' });
    if (s.log.length > LOG_KEEP) s.log.length = LOG_KEEP;
  }

  // The only function that changes cash or bank.
  function post(s, acct, amt, memo) {
    if (amt !== Math.round(amt)) throw new Error('Non-integer amount: ' + amt);
    if (acct !== 'cash' && acct !== 'bank') throw new Error('Unknown account ' + acct);
    if (amt === 0) return;
    s[acct] += amt;
    if (s[acct] < 0) throw new Error('Overdraft on ' + acct + ' (' + memo + ')');
    var line = { t: s.t, acct: acct, amt: amt, bal: s[acct], memo: memo };
    s.ledgerHash = fnv(s.ledgerHash + '|' + line.t + '|' + acct + '|' + amt + '|' + memo);
    line.h = s.ledgerHash;
    s.ledger.unshift(line);
    if (s.ledger.length > LEDGER_KEEP) s.ledger.length = LEDGER_KEEP;
    s.ledgerCount++;
    s.ledgerSum[acct] += amt;
    if (memo !== 'Transfer') {
      var cat = category(memo, amt), side = amt > 0 ? 'inc' : 'out';
      s.wk[side][cat] = (s.wk[side][cat] || 0) + Math.abs(amt);
    }
    if (amt > 0 && memo !== 'Transfer') s.stats.earned += amt;
    if (amt < 0 && memo !== 'Transfer') s.stats.spent -= amt;
    s.alerts.push({ amt: amt, memo: memo, acct: acct });
    if (s.alerts.length > 6) s.alerts.shift();
  }

  // Spending and income categories for the weekly report.
  var FOOD_LABELS = {}, GIG_LABELS = {};
  [D.HOME_ACTIONS].concat(Object.keys(D.PLACE_ACTIONS).map(function (k) { return D.PLACE_ACTIONS[k]; }), Object.keys(D.INSIDE).map(function (k) { return D.INSIDE[k]; }), Object.keys(D.FESTIVALS).map(function (k) { return D.FESTIVALS[k]; }), Object.keys(D.BRANCH_ACTS).map(function (k) { return D.BRANCH_ACTS[k]; }), Object.keys(D.CIVIC_ACTS).map(function (k) { return D.CIVIC_ACTS[k]; }), Object.keys(D.EVENT_ACTS).map(function (k) { return D.EVENT_ACTS[k]; }), [[D.THEATRE_CREW], D.FEST_ACTS]).forEach(function (list) {
    list.forEach(function (a) {
      if ((a.fx && a.fx.hunger > 0) || a.special === 'pantry7') FOOD_LABELS[a.label] = true;
      if (a.gig) GIG_LABELS[a.label] = true;
    });
  });
  var CATEGORY_NAMES = {
    wages: 'Wages', gigs: 'Gigs and side hustles', business: 'Business and property', savings: 'Ajo, loans and interest',
    family: 'Family', housing: 'Rent and housing', food: 'Food', transport: 'Transport', losses: 'Fines, scams and theft',
    health: 'Health', lifestyle: 'Fun and lifestyle', tax: 'Tax and levies', other: 'Other'
  };
  function category(memo, amt) {
    var m = memo.replace(/ \(incl\. gen fuel\)$/, '');
    if (/^(PAYE income tax|Business levies)/.test(m)) return 'tax';
    if (/^Shift pay/.test(m)) return 'wages';
    if (GIG_LABELS[m] || /^(Brand deal|Hackathon prize|Gem hunt|Ride-hail fares|Danfo fares|Daily streak|Quest:|Party: guests|Dance-off: guests|Hawking sales|Bole grill share|Quiz show prize)/.test(m)) return 'gigs';
    if (/^(Rent|Move-in|Staff:)/.test(m)) return 'housing';
    if (FOOD_LABELS[m] || m === 'Aso-ebi') return 'food';
    if (/ to [A-Z]/.test(m) && /^(Trek|Keke|Okada|Danfo|BRT|Ferry|Cab|Own car|Flight|Long-distance bus)/.test(m) || /^(Car maintenance|Ride-hail fuel)/.test(m)) return 'transport';
    if (/snatched|Unauthorised|Taken by|CryptoDoubla|Owo ijoko|fine|settlement|Power levy/i.test(m)) return 'losses';
    if (/Business|^Bought|^Sold|Tenant rent|^Shop rent|^Manager salary|^Shop |^Dispatch|^Sea Plots|^Danfo (owner|fuel|repairs|returns)|^Hawking stock/.test(m)) return 'business';
    if (/Ajo|loan|Repay|Overdue|Cooperative|interest|Microfinance|QuickCash|Treasury bill|^Shares|^Dividend|Broker/i.test(m)) return 'savings';
    if (/^NYSC (allawee|PPA)/.test(m)) return 'wages';
    if (/^Lodging: /.test(m)) return 'housing';
    if (m === 'Family outing') return 'family';
    if (/^Chemist/.test(m)) return 'health';
    if (/^(Ladipo|Roadside mechanic)/.test(m)) return 'transport';
    if (/^(Building: |Omo-onile|Estate service charge)/.test(m)) return 'housing';
    if (/^IJGB gift/.test(m)) return 'family';
    if (/^Ground money/.test(m)) return 'losses';
    if (/^(Live stream gifts|Event appearance fee|Prize: )/.test(m)) return 'gigs';
    if (/^Data for a live/.test(m)) return 'lifestyle';
    if (/IJGB/.test(m)) return 'lifestyle';
    if (/Allowance|Aunty/.test(m)) return 'family';
    if (/Hospital|Check-up|HMO/.test(m)) return 'health';
    if (/^(Chieftaincy|Party: |Phone: |Pet)/.test(m)) return 'lifestyle';
    if (/^Japa/.test(m)) return 'transport';
    return amt < 0 ? 'lifestyle' : 'other';
  }

  // "1 day", "2 days"; shown is an optional formatted number (e.g. 1,204).
  function nOf(n, word, shown) { return (shown != null ? shown : n) + ' ' + (n === 1 ? (word === 'people' ? 'person' : word.replace(/s$/, '')) : word); }
  function canAfford(s, amount) { return s.cash + s.bank >= amount; }

  // Pay from cash first, then bank (POS/transfer). Returns false if short.
  function pay(s, amount, memo) {
    amount = Math.round(amount);
    if (amount <= 0) return true;
    if (!canAfford(s, amount)) return false;
    var fromCash = Math.min(s.cash, amount);
    if (fromCash > 0) post(s, 'cash', -fromCash, memo);
    if (amount - fromCash > 0) post(s, 'bank', -(amount - fromCash), memo);
    return true;
  }
  // Take as much as possible; return what was actually taken.
  function payPartial(s, amount, memo) {
    var take = Math.min(amount, s.cash + s.bank);
    pay(s, take, memo);
    return take;
  }
  // Rules 41: income pays 1.5x. Only money earned (work, gigs, takings, rent from tenants, prizes, fees), never sales,
  // loans or refunds, so buying and reselling cannot print money.
  var INCOME_RX = /^(Shift pay|Business payout|Tenant rent|Prize: |Headline fee|Opening act fee|Open stage tips|Runway booking|Finisher prize|Daily goals|Event appearance fee|Live stream gifts|Brand deal|NYSC )/;
  function incomeBoost(s, amount, memo) { return s.rules >= 41 && amount > 0 && (INCOME_RX.test(memo) || category(memo, amount) === 'gigs' || category(memo, amount) === 'wages'); }
  // Rules 46: money is 70% easier on top of that (1.5 x 1.7 = 2.55x).
  function incomeMult(s) { return s.rules >= 46 ? 2.55 : 1.5; }
  function earn(s, amount, memo) { var a = Math.round(amount); if (incomeBoost(s, a, memo)) a = Math.round(a * incomeMult(s)); post(s, 'cash', a, memo); return a; }

  function priceFactor(s) {
    var f = s.econ.infl;
    if (isDecember(s)) f *= 1.15;
    return f;
  }
  function price(s, base) {
    if (!base) return 0;
    var v = base * priceFactor(s);
    return v >= 1000 ? roundTo(v, 50) : roundTo(v, 10);
  }

  /* ---------- skills & needs ---------- */

  function skillLevel(s, k) {
    var xp = s.skills[k] || 0, lvl = 0;
    for (var i = 0; i < D.SKILL_XP.length; i++) if (xp >= D.SKILL_XP[i]) lvl = i;
    return lvl;
  }
  // Rules 46: your Lagos level, from all the skill XP you have earned.
  function lagosXp(s) { var t = 0; Object.keys(s.skills || {}).forEach(function (k) { t += s.skills[k] || 0; }); return Math.floor(t); }
  function lagosLevel(s) { return 1 + Math.floor(Math.sqrt(lagosXp(s) / 10)); }
  function addXp(s, xp) {
    if (!xp) return;
    Object.keys(xp).forEach(function (k) {
      var before = skillLevel(s, k);
      // Learning is slower when exhausted or stressed.
      var mult = (s.needs.energy < 20 ? 0.5 : 1) * (s.needs.stress > 80 ? 0.6 : 1);
      s.skills[k] = Math.round(((s.skills[k] || 0) + xp[k] * mult) * 10) / 10;
      var after = skillLevel(s, k);
      if (after > before) log(s, D.SKILLS[k] + ' is now level ' + after + '.', 'good');
    });
  }
  function applyFx(s, fx, scale) {
    if (!fx) return;
    scale = scale == null ? 1 : scale;
    Object.keys(fx).forEach(function (k) {
      var v = fx[k] * scale; if (k === 'stress' && v > 0 && perkOn(s, 'calm')) v *= 0.5;
      s.needs[k] = clamp(s.needs[k] + v, 0, 100);
    });
  }
  function mood(s) {
    var sum = 0;
    NEEDS.forEach(function (k) { sum += s.needs[k]; });
    var m = sum / NEEDS.length;
    if (s.rules >= 57) m = clamp(m + moodletSum(s), 0, 100);
    return m;
  }
  function performance(s) {
    return clamp((mood(s) / 100 * (1 - s.needs.stress / 250) + 0.25) * (s.sick ? 0.8 : 1) * (perkOn(s, 'sharp') ? 1.1 : 1), 0.3, 1.15);
  }

  /* ---------- world state ---------- */

  function homeDef(s) { return D.HOMES[s.home]; }
  function homeDistrict(s) { return homeDef(s).district; }

  function rollPower(s) {
    var p = homeDef(s).power + furniturePower(s);
    if (s.econ.policy === 'power') p += 0.25;
    if (s.econ.gridDown > 0) p *= 0.3;
    s.power = rand(s) < clamp(p, 0, 0.98);
  }

  function okadaBanned(s, d) {
    if (s.econ.policy === 'okada') return ['mushin', 'oshodi', 'festac', 'ikorodu', 'ajah'].indexOf(d) < 0;
    return D.OKADA_BAN.indexOf(d) >= 0;
  }

  /* ---------- new game ---------- */
  function cleanTraits(t) {
    if (!Array.isArray(t) || t.length !== 2 || t[0] === t[1] || !own(D.TRAITS, t[0]) || !own(D.TRAITS, t[1])) return null;
    return [String(t[0]), String(t[1])];
  }
  // Own keys only, for lookups keyed by untrusted data (shared docs, replays): 'constructor' or '__proto__' never match.
  function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function cleanStarter(o) {
    if (!o || typeof o !== 'object') return null;
    var C = D.CLOTHES, t = own(C, o.top) && C[o.top], b = own(C, o.bottom) && C[o.bottom];
    return t && b && t.starter && b.starter && t.slot === 'top' && b.slot === 'bottom' ? { top: o.top, bottom: o.bottom } : null;
  }
  function cleanLook0(l) {
    if (!l || typeof l !== 'object') return null;
    var okn = function (v, arr) { return typeof v === 'number' && v >= 0 && v < arr.length && Math.round(v) === v; };
    return okn(l.skin, D.LOOKS.skin) && okn(l.hair, D.LOOKS.hair) && okn(l.shape, D.LOOKS.shape) ? { skin: l.skin, hair: l.hair, shape: l.shape } : null;
  }

  function newGame(opts) {
    opts = opts || {};
    // A weekly challenge derives its seed from its id, so everyone who plays
    // that week gets the same Lagos.
    if (opts.challenge != null && !CHALLENGE_ID.test(opts.challenge)) throw new Error('Bad challenge id');
    var seed = (opts.challenge ? parseInt(fnv('lasgidi-weekly:' + opts.challenge), 16) : opts.seed == null ? Date.now() : opts.seed) | 0;
    var s = {
      v: VERSION, seed: seed, rng: seed, t: 6 * 60,
      name: (opts.name || 'Ade').slice(0, 24), goal: opts.goal || 'freestyle',
      origin: null, home: null, rentRate: 0, loc: null,
      cash: 0, bank: 0,
      needs: { hunger: 80, energy: 90, fun: 60, social: 55, hygiene: 80, stress: 20 },
      skills: {}, job: null,
      edu: { enrolled: false, lectures: 0, degree: false, ielts: 0, ieltsPassed: false },
      pantry: 2, friends: {}, loans: [], arrears: 0, rentLate: 0,
      ajo: null, businesses: [], properties: [], car: false, power: true,
      allowanceWeeks: 0, allowance: 0, asoebi: false, ponzi: null,
      welfareDay: -1, viralWeek: -1, hospitalWeek: -1,
      rules: opts.rules || RULES, partner: null, kids: [], babyPause: -1, items: [], vehicles: [], driving: -1, bonds: [], gems: {}, giftsOpened: {}, wardrobe: [], outfit: {}, look: { skin: 2, hair: 0, shape: 1 }, quests: {}, stocks: {}, streak: null, staff: [], pets: [], hmo: null, shop: null, creator: { followers: 0, posts: 0, lastPost: -1 }, phone: null, title: null, partyJoins: {}, danfoDriver: false, haggles: {}, sea: null, mini: null, nysc: null, sick: null, heir: null, interviews: {}, build: null,
      econ: { infl: 1, wage: 1, fuel: 1, fuelDays: 0, flood: 0, gridDown: 0, policy: null, policyWeeks: 0, cbn: null, cbnWeeks: 0 },
      pending: [], log: [], alerts: [], ledger: [], ledgerHash: '0', ledgerCount: 0,
      ledgerSum: { cash: 0, bank: 0 }, opening: { cash: 0, bank: 0 },
      stats: { trips: 0, shifts: 0, onTime: 0, earned: 0, spent: 0, peakWorth: 0, weekStartWorth: 0 },
      ach: {}, won: null,
      sv: SCHEMA, wk: { inc: {}, out: {} }, history: [], report: null
    };
    Object.keys(D.SKILLS).forEach(function (k) { s.skills[k] = 0; });
    Object.keys(D.NPCS).forEach(function (k) { s.friends[k] = { lvl: 0, seen: -1 }; });

    var originId = opts.origin;
    if (!originId) {
      var r = rand(s);
      originId = r < 0.5 ? 'lapo' : r < 0.85 ? 'mid' : 'nepo';
    }
    var o = D.ORIGINS[originId];
    var heir = originId === 'heir' ? cleanHeir(opts.heir) : null;
    if (originId === 'heir' && !heir) { originId = 'mid'; o = D.ORIGINS.mid; }
    s.origin = originId;
    s.home = heir ? (heir.inherit >= 3000000 ? 'lekki_studio' : heir.inherit >= 300000 ? 'yaba_selfcon' : 'mushin_room') : o.home;
    s.rentRate = D.HOMES[o.home].rent;
    s.loc = D.HOMES[o.home].district;
    // Optional setup choices (newer starts only): a first home your origin allows, exactly two traits, and a look.
    var abroad = !heir && opts.startHome && s.rules >= 42 ? startAbroad(originId, opts.startHome) : null;
    var startHome = !heir && opts.startHome && ((D.START_HOMES[originId] || []).indexOf(opts.startHome) >= 0 || abroad) ? opts.startHome : null;
    if (startHome) { s.home = startHome; s.rentRate = D.HOMES[startHome].rent; s.loc = D.HOMES[startHome].district; }
    // Rules 42: you live in a visit-only city (London, Dubai, Cape Town) as a resident, so its visa never applies to you.
    if (abroad && D.CITIES[abroad].visit) s.residence = abroad;
    var traits = cleanTraits(opts.traits);
    // Opening balance is the one deposit that is not an in-game action.
    var startCash = heir ? heir.inherit : s.rules >= 49 && D.START_MULT[originId] ? startCashFor(originId, abroad || 'lagos') : abroad ? Math.round(o.cash * D.START_ABROAD[abroad].cash / 1000) * 1000 : o.cash;
    s.bank = startCash; s.opening.bank = startCash;
    if (heir) {
      s.heir = heir; s.name = opts.name || heir.name; if (heir.boosted) s.boosted = true;
      // What your parent gave you before money: schooling.
      if (heir.school === 'intl') s.edu.degree = true;
      if (heir.school === 'private' || heir.school === 'intl') addXp(s, { charisma: heir.school === 'intl' ? 25 : 12 });
      if (heir.as > 0) addXp(s, { tech: Math.min(25, heir.as * 10) });
      if (heir.bond >= 60) s.needs.stress = Math.max(0, s.needs.stress - 15);
      if (heir.gen >= 3) unlock(s, 'dynasty');
    }
    if (traits) {
      s.traits = traits;
      traits.forEach(function (k) { var T = D.TRAITS[k]; addXp(s, T.xp); if (T.needs) Object.keys(T.needs).forEach(function (n) { s.needs[n] = clamp(s.needs[n] + T.needs[n], 0, 100); }); });
    }
    var look = cleanLook0(opts.look); if (look) s.look = look;
    var outfit = cleanStarter(opts.outfit);
    if (outfit) { ['top', 'bottom'].forEach(function (k) { s.wardrobe.push({ id: outfit[k] }); s.outfit[k] = outfit[k]; }); }
    if (o.allowance) { s.allowance = o.allowance; s.allowanceWeeks = o.allowanceWeeks; }
    if (originId === 'nepo') s.friends.kunle.lvl = 60; // Daddy's banker friend
    rollPower(s);
    s.stats.weekStartWorth = netWorth(s);
    // Everything needed to rebuild this life from scratch: the seed, the
    // starting choices, and every player call in order (see recorded()).
    if (opts.challenge) { s.challenge = { id: opts.challenge, weeks: challengeWeeks(opts.challenge) }; s.over = false; s.goal = 'freestyle'; }
    s.replay = { seed: seed, goal: s.goal, origin: opts.origin || null, rules: s.rules, challenge: opts.challenge || null, acts: [] };
    if (heir) s.replay.heir = heir;
    if (traits) s.replay.traits = traits;
    if (startHome) s.replay.home = startHome;
    if (look) s.replay.look = look;
    if (outfit) s.replay.outfit = outfit;
    // A life abroad (rules 42) gets its own opening line, not the Lagos one.
    if (abroad && s.rules >= 49) log(s, o.name + ' in ' + D.CITIES[abroad].name + ': ' + originText(originId, abroad), 'story');
    else if (abroad) log(s, o.name + ': you land in ' + D.CITIES[abroad].name + ' with ' + naira(startCash) + ' and a ' + D.HOMES[s.home].name.charAt(0).toLowerCase() + D.HOMES[s.home].name.slice(1) + ' waiting.', 'story');
    else log(s, s.rules >= 49 && !heir ? originText(originId, 'lagos') : o.text, 'story');
    if (startHome) log(s, 'You chose to start in ' + D.HOMES[startHome].name + '.', 'story');
    if (heir) log(s, 'You are ' + s.name + ', child of ' + heir.parent + '. Your share of the estate: ' + naira(heir.inherit) + '.' + (heir.school === 'intl' ? ' Your international school education counts as a degree.' : ''), 'story');
    if (abroad) log(s, 'A new life in ' + D.CITIES[abroad].name + '. ' + (D.LOCAL && D.LOCAL[abroad] ? D.LOCAL[abroad].slogan : ''), 'story');
    log(s, abroad ? 'Rent is due every Saturday at noon.' : 'Rent is due every Saturday at noon. Lagos no dey carry last.', 'info');
    return s;
  }

  /* ---------- time ---------- */

  function advance(s, mins, mode) {
    mode = mode || {};
    var steps = Math.max(1, Math.round(mins / STEP));
    var h = STEP / 60;
    for (var i = 0; i < steps; i++) {
      s.t += STEP;
      if (mode.sleep) {
        s.needs.energy = clamp(s.needs.energy + 12.5 * h * mode.sleep, 0, 100);
        s.needs.hunger = clamp(s.needs.hunger - 3 * h, 0, 100);
        s.needs.hygiene = clamp(s.needs.hygiene - 1 * h, 0, 100);
        s.needs.stress = clamp(s.needs.stress - 2 * h, 0, 100);
      } else {
        NEEDS.forEach(function (k) { s.needs[k] = clamp(s.needs[k] - DECAY[k] * h, 0, 100); });
        if (mode.floor && s.needs.energy < mode.floor) s.needs.energy = mode.floor; // a slow trek with rests on the way
      }
      var m = minuteOfDay(s);
      if (m % 60 === 0) onHour(s);
      if (m === 18 * 60) businessPayout(s);
      if (m === 0) onNewDay(s);
      if (m === 12 * 60 && dow(s) === 5) collectRent(s);
      if (s.challenge && m === 0 && dow(s) === 0 && week(s) >= s.challenge.weeks) {
        // Time is up: freeze the life exactly at the start of the final Monday.
        s.over = true;
        s.pending = [];
        log(s, 'Time up! Your Weekly Lagos ended with a net worth of ' + naira(netWorth(s)) + '.', 'ach');
        break;
      }
    }
  }

  function onHour(s) {
    if (hour(s) % 3 === 0) rollPower(s);
    if (s.sick) malariaHour(s);
    var low = 0;
    NEEDS.forEach(function (k) { if (s.needs[k] < 25) low++; });
    s.needs.stress = clamp(s.needs.stress + (low ? low * 2 : -0.5), 0, 100);
  }

  function onNewDay(s) {
    if (s.build) buildTick(s);
    if (s.hpBuild) hpBuildTick(s);
    var hd = homeDef(s);
    if (hd.daily) applyFx(s, hd.daily); // perks of homes added after v0.6
    var fd = furnitureDaily(s);
    if (fd) applyFx(s, fd);
    powerWear(s);
    if (s.rules >= 57 && s.decor) { var dc = (D.WALLS[s.decor.wall] || {}).calm + (D.FLOORS[s.decor.floor] || {}).calm; if (dc) applyFx(s, { stress: -dc }); }
    (s.staff || []).forEach(function (id) { var St = D.STAFF[id]; if (!St.needsCar || rideCar(s)) applyFx(s, St.daily); });
    (s.pets || []).forEach(function (id) { applyFx(s, D.PETS[id].daily); });
    matureBonds(s);
    var d = day(s), yesterday = d - 1, yDow = yesterday % 7;
    // Missed shift check.
    if (s.job) {
      var c = D.CAREERS[s.job.id];
      if (c.days.indexOf(yDow) >= 0 && s.job.lastShift !== yesterday && s.job.since < yesterday * 1440 + c.start * 60) {
        s.job.missed++;
        log(s, 'You missed your ' + c.titles[s.job.level] + ' shift. (' + s.job.missed + '/3 strikes)', 'bad');
        if (s.job.missed >= 3) {
          log(s, 'Oga don sack you. Three no-shows is the limit.', 'bad');
          endJob(s, 'dismissed');
        }
      }
    }
    if (s.econ.fuelDays > 0 && --s.econ.fuelDays === 0) { s.econ.fuel = 1; log(s, 'Fuel queues are gone. Fares are back to normal.', 'good'); }
    if (s.econ.flood > 0) s.econ.flood--;
    if (s.econ.gridDown > 0) s.econ.gridDown--;
    Object.keys(s.friends).forEach(function (k) {
      var f = s.friends[k];
      if (f.lvl > 0 && f.seen >= 0 && d - f.seen > 3) f.lvl = Math.max(0, f.lvl - 1);
    });
    if (s.rules >= 23 && !s.transit && cityOf(s) === 'ldn' && visaState(s).status === 'expired') { // rules 24: not while you are already flying out
      var hk = s.rules >= 42 ? districtCity(homeDistrict(s)) : 'lagos'; if (!D.CITIES[hk] || hk === 'ldn') hk = 'lagos';
      var home = D.CITIES[hk], fare = price(s, D.UK_VISA.fare); payPartial(s, fare, 'Flight home: UK visa ran out');
      s.loc = home.airport; s.t += D.UK_VISA.mins; applyFx(s, { energy: -15, stress: 10 });
      log(s, '🛂 Your UK visa ran out, so you flew home to ' + home.name + '. Plan the next trip better.', 'bad');
    }
    var vc = cityOf(s);
    if (s.rules >= 26 && !s.transit && vc !== 'ldn' && D.CITIES[vc].visit && visaState(s, vc).status === 'expired') {
      var VV = visaOf(vc); payPartial(s, price(s, VV.fare), 'Flight home: ' + VV.name + ' ran out');
      var hc = s.rules >= 42 ? districtCity(homeDistrict(s)) : 'lagos'; if (!D.CITIES[hc] || hc === vc) hc = 'lagos';
      s.loc = D.CITIES[hc].airport; s.t += VV.mins; applyFx(s, { energy: -15, stress: 10 });
      log(s, '🛂 Your ' + VV.name + ' ran out, so you flew home to ' + D.CITIES[hc].name + '. Plan the next trip better.', 'bad');
    }
    if (dow(s) === 0) onNewWeek(s);
    if (s.rules >= 32) festNews(s);
    if (s.rules >= 35) yearFestNews(s);
    if (s.rules >= 6) dailyLove(s);
    dailyEvent(s);
  }

  // Rules 32: one news line a day about Eko Detty Fest, from the countdown to the day after the last night. No dice.
  function festNews(s) {
    var f = dettyFest(s);
    if (!f) { if (monthIndex(s) === 0 && week(s) % 4 === 0 && dow(s) === 0 && week(s) > 0) log(s, '🎆 ' + D.DETTY_FEST.name + ' is over for this year. See you next December.', 'story'); return; }
    if (f.phase === 'soon') log(s, '🎆 ' + f.name + ' starts in ' + f.daysTo + (f.daysTo === 1 ? ' day' : ' days') + ' at Harbour Live, Lagos Island. Night 1: ' + f.tomorrow.head + '.', 'story');
    else if (f.phase === 'on') log(s, '🎆 ' + f.name + ', night ' + f.night + ' of ' + f.nights + ' tonight: ' + f.tonight.head + (f.tonight.support.length ? ' with ' + f.tonight.support.join(', ') : '') + '. ' + f.tonight.theme + '. Gates ' + f.gates + ':00.', 'story');
  }
  function festPassport(s) { var ev = s.evSeen || {}, cities = {}; D.YEAR_FESTS.forEach(function (Y) { if (ev[Y.id] && Object.keys(ev[Y.id]).length) cities[districtCity(Y.district)] = 1; }); if (s.festNights && Object.keys(s.festNights).length) cities.lagos = 1; if (Object.keys(cities).length >= 5) unlock(s, 'fest_passport'); }
  // Rules 35: a news line a day for each festival in its countdown or on. No dice, ledger untouched.
  function yearFestNews(s) {
    yearFests(s).forEach(function (f) {
      if (s.rules >= 37 && districtCity(f.district) !== cityOf(s)) return; // rules 37: news from the city you are in
      if (f.phase === 'soon') log(s, f.icon + ' ' + f.name + ' starts in ' + f.daysTo + (f.daysTo === 1 ? ' day' : ' days') + ' at ' + placeName(f.place) + '. Day 1: ' + f.tomorrow.head + '.', 'story');
      else log(s, f.icon + ' ' + f.name + ', day ' + f.day + ' of ' + f.days + ': ' + f.today.theme + '. ' + f.today.head + (f.today.support.length ? ', with ' + andList(f.today.support) : '') + '. ' + String(f.from).padStart(2, '0') + ':00–' + String(f.to).padStart(2, '0') + ':00.', 'story');
    });
  }
  // "a", "a and b", "a, b and c"
  function andList(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }
  function placeName(id) { var p = D.PLACES.filter(function (x) { return x.id === id; })[0]; return p ? p.name : id; }
  function leagueTitle(s, S) {
    var L0 = s.league, top = leagueTable(s, S, 7)[0];
    if (top.i === L0.team) { L0.titles = (L0.titles || 0) + 1; var pz = price(s, LEAGUE_PRIZE); earn(s, pz, 'Prize: Eko Sunday League champions'); unlock(s, 'league_champ'); log(s, '🏆 ' + LEAGUE_TEAMS[L0.team] + ' are Eko Sunday League champions! ' + naira(pz) + ' prize money for the squad.', 'good'); }
    else log(s, '⚽ The Eko Sunday League season is over: ' + top.name + ' are champions. The top two meet in the cup final on Sunday.', 'story');
  }
  function onNewWeek(s) {
    var w = week(s);
    if (s.rules >= 40 && s.league && w % 8 === 7) leagueTitle(s, Math.floor(w / 8));
    var cwk = campusWeek(s); if (cwk) log(s, cwk.ev.icon + ' ' + cwk.ev.name + ' at ' + D.STUDY[cwk.course].where + ': ' + cwk.ev.text, 'info'); // the table is final after 7 matchdays
    var prevMonth = (START_MONTH + Math.floor((w - 1) / 4)) % 12;
    // Inflation: 0.4%–1.2% a week. Wages chase it at half speed.
    var inf = (0.004 + rand(s) * 0.008) * cbnOf(s, 'infl', 1);
    s.econ.infl = Math.round(s.econ.infl * (1 + inf) * 10000) / 10000;
    s.econ.wage = Math.round(s.econ.wage * (1 + inf / 2) * 10000) / 10000;

    var interest = Math.floor(s.bank * savingsRate(s));
    if (interest > 0) post(s, 'bank', interest, 'Savings interest');

    if (s.allowanceWeeks > 0) {
      post(s, 'bank', s.allowance, 'Allowance from Daddy');
      if (--s.allowanceWeeks === 0) log(s, 'Daddy: "You are an adult now." The allowance has stopped.', 'story');
    }
    if (s.econ.policy === 'power') pay(s, price(s, 1000), 'Power levy') || addDebt(s, price(s, 1000), 'Power levy');
    if (s.car) pay(s, price(s, 5000), 'Car maintenance') || addDebt(s, price(s, 5000), 'Mechanic');
    (s.vehicles || []).forEach(function (v) {
      var V = D.VEHICLES[v.id], fee = vehicleUpkeep(s, v.id);
      pay(s, fee, 'Upkeep: ' + V.name) || addDebt(s, fee, 'Upkeep: ' + V.name);
      if (s.rules >= 8 && v.paid > 100000000) { var ins = roundTo(v.paid * 0.002, 1000); pay(s, ins, 'Insurance: ' + V.name) || addDebt(s, ins, 'Insurance: ' + V.name); }
    });
    if (s.rules >= 8 && w > 0 && w % 4 === 0) rentReview(s);

    weeklyStaff(s);
    weeklyPets(s);
    weeklyBreakin(s);
    weeklyShop(s);
    weeklyCreator(s);
    weeklyDanfo(s);
    weeklyNysc(s);
    weeklyBusinessCosts(s);
    weeklyAjo(s);
    weeklyLoans(s);
    weeklyProperty(s);
    payDividends(s, w);
    if (s.rules >= 6) weeklyFamily(s);
    if (s.rules >= 30) { weeklyBusinessDecisions(s); weeklyTitle(s); }
    if (s.rules >= 14) weeklyDetty(s);
    resolvePonzi(s);

    if (s.econ.policyWeeks > 0 && --s.econ.policyWeeks === 0) {
      log(s, 'The ' + D.POLICIES[s.econ.policy].name + ' has ended.', 'info');
      s.econ.policy = null;
    }
    if (w > 0 && w % 4 === 0 && !(s.rules >= 45 && districtCity(homeDistrict(s)) !== 'lagos')) queueVote(s); // rules 45: the Lagos vote is for Lagosians
    if (s.econ.cbnWeeks > 0 && --s.econ.cbnWeeks === 0) { log(s, D.CBN[s.econ.cbn].name + '\'s term at the CBN has ended. Rates are back to normal.', 'info'); s.econ.cbn = null; }
    if (s.rules >= 7 && w % 4 === 2) queueCbn(s);

    var m = monthIndex(s);
    if (m !== prevMonth) {
      if (s.rules >= 18) { var FN = { 1: 'The Eko City Marathon runs on the second Saturday this month, from TBS.', 3: 'Sallah is this month: Eid prayers, the ram market, meat for the neighbours.', 7: 'The New Yam festival is on Saturdays at the National Theatre this month.', 10: 'Eko Style Week is on at the Eko Convention Centre on weekday evenings.', 11: 'Christmas is at the end of the month: carols at the cathedral, and the mall needs a Father Christmas.' }[m]; if (FN && m === 10 && s.rules >= 51) FN += ' And on the second weekend, Eko Fashion Weekend: free runway shows, designer masterclasses and a market of small labels.'; if (FN) log(s, FN, 'story'); }
      if (m === 11) log(s, 'Detty December is here. Prices are up, parties are everywhere, short-lets are booked out.', 'story');
      if (m === 0) {
        if (prevMonth === 11) unlock(s, 'detty');
        log(s, 'January. Everybody is broke. Gig pay is down this month.', 'story');
      }
    }
    var worth = netWorth(s);
    log(s, 'Week ' + w + ' report: net worth ' + naira(worth) + ' (' + (worth >= s.stats.weekStartWorth ? '+' : '') + naira(worth - s.stats.weekStartWorth) + ').', 'report');
    var rep = { w: w, worth: worth, delta: worth - s.stats.weekStartWorth, inc: s.wk.inc, out: s.wk.out };
    s.history.push({ w: w, worth: worth });
    if (s.history.length > 104) s.history.shift();
    s.report = rep;
    s.wk = { inc: {}, out: {} };
    s.stats.weekStartWorth = worth;
  }

  /* ---------- rent & housing ---------- */

  function rentShare(s) {
    // A spouse pays half the rent.
    return s.rules >= 6 && s.partner && s.partner.stage === 'married' ? roundTo(s.rentRate / 2, 50) : s.rentRate;
  }

  function collectRent(s) {
    if (!s.rentRate) return;
    var due = rentShare(s);
    if (s.rules >= 57 && s.perks && s.perks.rentcut) { due = roundTo(due * 0.85, 50); s.perks.rentcut = 0; }
    if (pay(s, due, 'Rent: ' + homeDef(s).name + (due < s.rentRate ? ' (your half)' : ''))) {
      s.rentLate = 0;
      log(s, 'Rent paid. Landlord is smiling.', 'info');
      return;
    }
    s.arrears += due;
    s.rentLate++;
    s.needs.stress = clamp(s.needs.stress + 20, 0, 100);
    if (s.rentLate >= 3) {
      var hc45 = s.rules >= 45 ? districtCity(homeDistrict(s)) : 'lagos', sq = hc45 !== 'lagos' && D.HOMES['squat_' + hc45] ? 'squat_' + hc45 : 'squat';
      log(s, sq === 'squat' ? 'Quit notice. The landlord has changed the locks. You are squatting with a friend in Mushin. You still owe ' + naira(s.arrears) + '.' : 'Quit notice. The landlord has changed the locks. You are sleeping ' + D.HOMES[sq].name.charAt(0).toLowerCase() + D.HOMES[sq].name.slice(1) + '. You still owe ' + naira(s.arrears) + '.', 'bad');
      s.home = sq; s.rentRate = 0; s.rentLate = 0;
      unlock(s, 'evicted');
    } else {
      log(s, 'You could not pay rent. Arrears: ' + naira(s.arrears) + '. Strike ' + s.rentLate + ' of 3 before eviction.', 'bad');
    }
  }

  function payArrears(s) {
    if (!s.arrears) return fail('You do not owe any rent.');
    var paid = payPartial(s, s.arrears, 'Rent arrears');
    if (!paid) return fail('You have no money to pay arrears.');
    s.arrears -= paid;
    if (!s.arrears) s.rentLate = 0;
    return ok('Paid ' + naira(paid) + ' towards arrears.');
  }

  function ownsHome(s, homeId) {
    var h = D.HOMES[homeId];
    var need = h && (h.ownedBy || D.ESTATE.property);
    return !!(h && h.owned && s.properties.some(function (p) { return p.id === need; }));
  }

  // Rules 8: every 4 weeks the landlord moves rent up with inflation.
  function rentReview(s) {
    var h = D.HOMES[s.home];
    if (!h || h.owned || !s.rentRate || s.econ.policy === 'tenancy') return;
    var target = roundTo(h.rent * s.econ.infl, 50);
    if (target <= s.rentRate) return;
    log(s, 'Rent review: your landlord has raised the rent from ' + naira(s.rentRate) + ' to ' + naira(target) + ' a week, in line with prices.', 'bad');
    s.rentRate = target;
  }
  function moveInCost(s, homeId) {
    if (D.HOMES[homeId].owned) return { rent: 0, total: 0 };
    var rent = price(s, D.HOMES[homeId].rent);
    var cost = rent * 4 + roundTo(rent * 4 * 0.1, 50);
    if (s.econ.policy === 'tenancy') cost = roundTo(cost / 2, 50);
    return { rent: rent, total: cost };
  }

  function moveHouse(s, homeId) {
    var h = D.HOMES[homeId];
    if (!h || h.hidden || !districtOpen(s, h.district) || (h.rules && !(s.rules >= h.rules)) || (s.rules >= 42 ? visitBar(s, h.district) : visitOnly(h.district))) return fail('That place is not on the market.');
    if (homeId === s.home) return fail('You already live here.');
    if (s.rules >= 42 && districtCity(h.district) !== cityOf(s)) return fail('Go to ' + D.CITIES[districtCity(h.district)].name + ' to rent or move in there.'); // rules 42: deals happen where you are
    if (h.owned && !ownsHome(s, homeId)) return fail(h.ownedBy ? 'Build your house first.' : 'Buy a plot in ' + D.ESTATE.name + ' first.');
    if (s.arrears) return fail('Clear your rent arrears first. No landlord will take you with debt.');
    var c = moveInCost(s, homeId);
    if (c.total && !pay(s, c.total, 'Move-in: 4 weeks rent + agent fee')) return fail('Move-in needs ' + naira(c.total) + ' (4 weeks upfront plus agent fee).');
    s.home = homeId; s.rentRate = c.rent; s.rentLate = 0;
    var stored = relayout(s);
    if (stored) log(s, stored + ' item' + (stored === 1 ? '' : 's') + ' did not fit in the new place and went into storage.', 'info');
    rollPower(s);
    log(s, 'You moved into ' + h.name + '. Weekly rent ' + naira(c.rent) + '.', 'good');
    return ok('Welcome to ' + D.DISTRICTS[h.district].name + '.');
  }

  function addDebt(s, amount, why) {
    s.loans.push({ kind: 'debt', name: why, bal: amount, rate: 0, weeksLeft: 4 });
    log(s, why + ': ' + naira(amount) + ' added to your debts.', 'bad');
    return true;
  }

  /* ---------- actions ---------- */

  function inWindow(s, when) {
    if (!when) return true;
    if (when.days && when.days.indexOf(dow(s)) < 0) return false;
    if (when.months && when.months.indexOf(monthIndex(s)) < 0) return false;
    if (when.lastDay && !(week(s) % 4 === 3 && dow(s) === 6)) return false; // the month's last day
    if (when.wk && when.wk.indexOf(week(s) % 4) < 0) return false;          // the week of the month (rules 18 festivals)
    var h = hour(s);
    if (when.from != null && h < when.from) return false;
    if (when.to != null && h >= when.to) return false;
    return true;
  }
  // "Tue–Sun 10:00–18:00", "Sat in the 2nd week of February, 06:00–09:00", "in December, 12:00–22:00".
  // Starts lower-case when there are no days, so callers can put "Only " in front; whenLabel capitalises it.
  function windowLabel(when) {
    if (!when) return '';
    var days = '', date = '', time = '';
    if (when.days) {
      var ds = when.days.slice().sort(function (a, b) { return a - b; }), runs = [], i = 0;
      while (i < ds.length) { var j = i; while (j + 1 < ds.length && ds[j + 1] === ds[j] + 1) j++; runs.push(j - i >= 2 ? D.DAYS[ds[i]] + '–' + D.DAYS[ds[j]] : ds.slice(i, j + 1).map(function (d) { return D.DAYS[d]; }).join('/')); i = j + 1; }
      days = runs.join('/');
    }
    var months = when.months ? when.months.map(function (m) { return D.MONTHS[m]; }).join('/') : '';
    var wk = when.wk ? (when.wk.length === 1 && when.wk[0] === 3 ? 'last' : when.wk.map(function (k) { return ['1st', '2nd', '3rd', '4th'][k]; }).join('/')) + ' week' : '';
    if (wk) date = 'in the ' + wk + (months ? ' of ' + months : ' of the month');
    else if (months) date = 'in ' + months;
    if (when.from != null) time = String(when.from).padStart(2, '0') + ':00–' + String(when.to).padStart(2, '0') + ':00';
    var head = [days, date].filter(Boolean).join(' ');
    return date && time ? head + ', ' + time : [head, time].filter(Boolean).join(' ');
  }
  function capFirst(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }

  function genCost(s) { return price(s, 1500 * s.econ.fuel * (1 - furnitureGen(s))); }

  function npcActions(s) {
    return Object.keys(D.NPCS).filter(function (k) { return D.NPCS[k].district === s.loc; }).map(function (k) {
      var n = D.NPCS[k];
      return { id: 'npc_' + k, label: 'Gist with ' + n.name + ' (' + n.role + ')', mins: 60, cost: 500, fx: { social: 18, fun: 8 }, special: 'npc', npc: k };
    });
  }

  // Rules 52: at or near your workplace, things to buy so a tired worker can carry on without going home.
  var BREAK_ACTS = [
    { id: 'brk_coffee', label: 'Coffee or an energy drink from the kiosk by work', mins: 15, cost: 800, fx: { energy: 16, stress: -2 }, brk: true },
    { id: 'brk_snack', label: 'Pure water and a snack from the hawker outside work', mins: 15, cost: 400, fx: { hunger: 14, energy: 4 }, brk: true },
    { id: 'brk_lunch', label: 'A plate of food at the canteen near work', mins: 30, cost: 2500, fx: { hunger: 45, energy: 6, stress: -3 }, brk: true },
    { id: 'brk_nap', label: 'Power nap in the break room', mins: 45, fx: { energy: 22, stress: -5 }, brk: true, once: true }
  ];
  function breakActions(s) {
    if (!s.job) return [];
    var c = D.CAREERS[s.job.id]; if (!c || c.district !== s.loc) return [];
    return BREAK_ACTS.map(function (a) { return Object.assign({}, a); });
  }
  function shiftAction(s) {
    if (!s.job) return null;
    var c = D.CAREERS[s.job.id];
    if (c.district !== s.loc) return null;
    var a = { id: 'work_shift', label: 'Clock in: ' + c.titles[s.job.level], special: 'shift', mins: 0, isWork: true };
    var m = minuteOfDay(s), st = c.start * 60, en = c.end * 60;
    if (c.days.indexOf(dow(s)) < 0) { a.disabled = 'No shift today'; a.mins = (c.end - c.start) * 60; return a; }
    if (s.job.lastShift === day(s)) { a.disabled = 'Already worked today'; a.mins = (c.end - c.start) * 60; return a; }
    if (m < st - 60) { a.disabled = 'Opens ' + String(c.start - 1).padStart(2, '0') + ':00'; a.mins = (c.end - c.start) * 60; return a; }
    if (m > st + 60) { a.disabled = 'Too late, shift started ' + String(c.start).padStart(2, '0') + ':00'; a.mins = (c.end - c.start) * 60; return a; }
    a.mins = en - m;
    a.late = m > st + 15;
    a.earnEst = shiftPay(s, a.late, 1);
    return a;
  }

  // Rules 7: PAYE on each shift. The first ₦4,000 (inflation-adjusted) is
  // free, the next ₦16,000 is taxed at 10% and everything above at 20%.
  function payeTax(s, got) {
    if (s.rules < 7) return 0;
    var w = s.econ.wage;
    function band(lo, hi, r) { return Math.max(0, Math.min(got, hi * w) - lo * w) * r; }
    var t = s.rules >= 8
      ? band(3000, 15000, 0.1) + band(15000, 50000, 0.2) + band(50000, Infinity, 0.25)
      : band(4000, 20000, 0.1) + band(20000, Infinity, 0.2);
    return roundTo(t, 50);
  }
  function shiftPay(s, late, perf) {
    var c = D.CAREERS[s.job.id];
    var v = c.pay[s.job.level] * s.econ.wage * (late ? 0.7 : 1) * perf;
    return roundTo(v, 50);
  }

  // INSIDE acts for every kind of place in a district (rules 17), once each.
  var INSIDE_AT = {};
  function insideActions(d) {
    if (INSIDE_AT[d]) return INSIDE_AT[d];
    var seen = {}, out = [];
    D.PLACES.forEach(function (p) { if (p.district !== d || p.civic) return; var k = D.insideKind(p); if (seen[k]) return; seen[k] = true; out = out.concat(D.INSIDE[k] || []); }); // civic places (rules 19) bring their own acts
    return (INSIDE_AT[d] = out);
  }
  // Festival acts (rules 18) at the places in a district, shown only in their month.
  var FEST_AT = {};
  // Rules 19: the acts inside police divisions, polling units and hospitals in this district.
  var CIVIC_AT = {};
  function civicActions(s) {
    var d = s.loc;
    var all = CIVIC_AT[d] || (CIVIC_AT[d] = D.PLACES.filter(function (p) { return p.district === d && D.CIVIC_ACTS[p.id]; }).reduce(function (o, p) { return o.concat(D.CIVIC_ACTS[p.id]); }, []));
    return all.filter(function (a) { return !a.minRules || s.rules >= a.minRules; }); // rules 63: newer acts stay out of older lives
  }
  // Rules 21: weekend events at their places, on a fixed four-week rotation (when.wk), listed only in their week.
  var EVENT_AT = {};
  function eventActions(s) {
    var d = s.loc, all = EVENT_AT[d] || (EVENT_AT[d] = D.PLACES.filter(function (p) { return p.district === d && D.EVENT_ACTS[p.id]; }).reduce(function (o, p) { return o.concat(D.EVENT_ACTS[p.id]); }, []));
    return all.filter(function (a) { return !a.when || !a.when.wk || a.when.wk.indexOf(week(s) % 4) >= 0; });
  }
  // Rules 21: three daily goals, the same for a life on a given day (a hash of the seed and the day, not the dice).
  var CIVIC_IDS = {}; Object.keys(D.CIVIC_ACTS).forEach(function (k) { D.CIVIC_ACTS[k].forEach(function (a) { CIVIC_IDS[a.id] = true; }); });
  function goalHash(s, n) { var h = 2166136261, str = String(s.seed) + ':' + day(s) + ':' + n; for (var i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }
  function dailyGoals(s, peek) {
    if (!(s.rules >= 21)) return null;
    var g = s.goals;
    if (!g || g.day !== day(s)) {
      var pool = D.DAILY_GOALS.filter(function (x) { return x.k !== 'acts' && (x.k !== 'shop' || (s.businesses || []).length); }), pick = [D.DAILY_GOALS[0]];
      for (var n = 0; pick.length < 3 && n < 20; n++) { var c = pool[goalHash(s, n) % pool.length]; if (pick.indexOf(c) < 0) pick.push(c); }
      g = { day: day(s), list: pick.map(function (x) { return x.k; }), have: {}, done: false };
      if (!peek) s.goals = g; // the page only peeks; a recorded action stores the day's goals
    }
    return g;
  }
  function goalMatch(k, kind, a) {
    if (k === 'acts') return kind === 'act';
    if (k === 'travel' || k === 'shop') return kind === k;
    if (kind !== 'act' || !a) return false;
    if (k === 'eat') return !!(a.fx && a.fx.hunger > 0 && a.cost > 0);
    if (k === 'gig') return !!a.gig;
    if (k === 'social') return !!(a.fx && a.fx.social > 0);
    if (k === 'sight') return !!a.sight;
    if (k === 'newplace') return !!CIVIC_IDS[a.id];
    return false;
  }
  function goalTick(s, kind, a, d0) {
    // Rules 24: an activity that runs past midnight counts for the day it started on.
    var g = s.rules >= 24 && d0 != null && d0 !== day(s) && s.goals && s.goals.day === d0 ? s.goals : dailyGoals(s); if (!g || g.done) return;
    g.list.forEach(function (k) { if (goalMatch(k, kind, a)) g.have[k] = (g.have[k] || 0) + 1; });
    var met = g.list.every(function (k) { var G = D.DAILY_GOALS.filter(function (x) { return x.k === k; })[0]; return (g.have[k] || 0) >= G.n; });
    if (!met) return;
    g.done = true;
    var gd = s.rules >= 24 ? g.day : day(s); s.goalStreak = s.goalLast === gd - 1 ? (s.goalStreak || 0) + 1 : 1; s.goalLast = gd;
    var pay = price(s, D.GOAL_REWARD); earn(s, pay, s.rules >= 24 ? 'Daily goals · day ' + (g.day + 1) : 'Daily goals');
    log(s, '🎯 Daily goals done: ' + naira(pay) + '. Streak ' + s.goalStreak + (s.goalStreak > 1 ? ' days' : ' day') + '.', 'good');
  }
  function goalsView(s) {
    var g = dailyGoals(s, true); if (!g) return null;
    return { done: g.done, streak: s.goalStreak || 0, reward: price(s, D.GOAL_REWARD), list: g.list.map(function (k) { var G = D.DAILY_GOALS.filter(function (x) { return x.k === k; })[0]; return { k: k, label: G.label, icon: G.icon, have: Math.min(G.n, g.have[k] || 0), need: G.n }; }) };
  }
  function openCase(s) { return (s.cases || []).filter(function (c) { return c.status === 'open'; })[0] || null; }
  // Rules 19: remember the last thing taken from you, so you can report it. No random numbers.
  function noteLoss(s, amt, what) { if (s.rules >= 19 && amt > 0) s.lastLoss = { amt: amt, what: what, day: day(s), reported: false }; }
  function festivalActions(s) {
    var d = s.loc, all = FEST_AT[d] || (FEST_AT[d] = D.PLACES.filter(function (p) { return p.district === d && (D.FESTIVALS[p.id] || D.BRANCH_ACTS[p.id]); }).reduce(function (o, p) { return o.concat(D.FESTIVALS[p.id] || [], D.BRANCH_ACTS[p.id] || []); }, [])), m = monthIndex(s); // and the Pulse gym branches' acts
    return all.filter(function (a) { return (!a.fw || s.rules >= 51) && (!a.minRules || s.rules >= a.minRules) && (!a.when || !a.when.months || a.when.months.indexOf(m) >= 0); }); // rules 51: Eko Fashion Weekend
  }
  // Rules 31: the National Theatre programme. Week w shows THEATRE_SHOWS[w mod n]; the same for every life that week.
  function theatreShow(s, off) { var n = D.THEATRE_SHOWS.length, w = week(s) + (off || 0); if (w < 0) return null; var sh = D.THEATRE_SHOWS[w % n], K = D.TH_KIND[sh.kind]; return Object.assign({ week: w, kindName: K.name, icon: K.icon, cost: price(s, K.cost), when: { days: K.days, from: K.from, to: K.to }, whenLabel: windowLabel({ days: K.days, from: K.from, to: K.to }) }, sh); }
  function theatreBill(s) {
    var seen = s.seenShows || {}, now = theatreShow(s, 0), past = [];
    for (var k = 1; k <= 4; k++) { var p = theatreShow(s, -k); if (p) past.push(Object.assign({ weeksAgo: k, seen: seen[p.week] === p.id }, p)); }
    return { now: Object.assign({ on: inWindow(s, now.when), seen: seen[now.week] === now.id }, now), next: [theatreShow(s, 1), theatreShow(s, 2)], past: past, count: Object.keys(seen).length };
  }
  function theatreActions(s) {
    if (s.loc !== 'surulere') return [];
    var sh = theatreShow(s, 0), K = D.TH_KIND[sh.kind];
    var out = s.rules >= 33 ? [STAGE_ACTS.theatre] : [];
    if (s.rules >= 38) out.push(STAGE_ACTS.rehearse);
    return out.concat([{ id: 'th_show', label: 'Watch ' + sh.title + ' (' + K.name.toLowerCase() + ')', mins: K.mins, cost: K.cost, fx: K.fx, xp: K.xp, when: sh.when, special: 'theshow', event: true, th: true, show: sh.id, wk: sh.week, minRules: 31 }, D.THEATRE_CREW]);
  }
  // Rules 32: Eko Detty Fest. December is weeks 8–11 of each game year; night n (1–21) is December day F.start + n - 1.
  function decDay(s) { return monthIndex(s) === 11 ? (week(s) % 4) * 7 + dow(s) : null; }
  function festYear(s) { return Math.floor((START_MONTH + Math.floor(week(s) / 4)) / 12); }
  function dettyFest(s) {
    var F = D.DETTY_FEST, m = monthIndex(s), dd = decDay(s), seen = s.festNights || {}, y = festYear(s), phase = null, daysTo = null, night = null;
    if (m === 11 && dd >= F.start && dd < F.start + F.nights) { phase = 'on'; night = dd - F.start + 1; }
    else if (m === 11 && dd < F.start) { phase = 'soon'; daysTo = F.start - dd; }
    else if (m === 10 && week(s) % 4 === 3) { phase = 'soon'; daysTo = F.start + 7 - dow(s); }
    if (!phase) return null;
    var row = function (n) { var r = D.FEST_NIGHTS[n - 1]; return r ? Object.assign({ n: n, seen: !!seen[y + '-' + n], dow: (F.start + n - 1) % 7 }, r) : null; };
    return { name: F.name, place: F.place, phase: phase, daysTo: daysTo, night: night, nights: F.nights, gates: F.gates, on: phase === 'on' && hour(s) >= F.gates,
      tonight: night ? row(night) : null, tomorrow: phase === 'on' ? row(night + 1) : phase === 'soon' ? row(1) : null,
      from: price(s, F.tickets.df_regular.cost), count: Object.keys(seen).length, programme: D.FEST_NIGHTS.map(function (r, i) { return row(i + 1); }) };
  }
  function festActions(s) {
    var F = D.DETTY_FEST, f = dettyFest(s); if (s.loc !== F.district || !f || f.phase !== 'on') return [];
    var t = f.tonight, list = Object.keys(F.tickets).map(function (id) { var T = F.tickets[id];
      return { id: id, label: F.name + ' night ' + t.n + ': ' + t.head + ' · ' + T.label, mins: 300, cost: T.cost, fx: T.fx, xp: T.xp, special: 'dettyfest', event: true, dec: true, night: t.n, fy: festYear(s), minRules: 32, when: { from: F.gates, to: 24 } }; });
    if (s.rules >= 33) list.push(STAGE_ACTS.fest);
    return list.concat(D.FEST_ACTS);
  }
  // Rules 33: performing. The open stage (Wednesday nights at the National Theatre) and the opening-act slot at Eko Detty Fest.
  var STAGE_ACTS = {
    theatre: { id: 'stage_open', label: 'Perform at the open stage night (mini-game)', mins: 60, fx: { fun: 20, social: 15, stress: 4, energy: -12 }, xp: { charisma: 1, music: 1 }, minigame: 'stage', stageAt: 'theatre', minRules: 33, when: { days: [2], from: 18, to: 22 } },
    fest: { id: 'stage_fest', label: 'Opening act at Eko Detty Fest (mini-game)', mins: 60, fx: { fun: 30, social: 25, stress: 6, energy: -15 }, xp: { charisma: 2, music: 1 }, minigame: 'stage', stageAt: 'fest', minRules: 33, when: { from: 16, to: 18 } }
  };
  // Rules 38: the stage career acts.
  STAGE_ACTS.rehearse = { id: 'stage_rehearse', label: 'Rehearse in the theatre\'s rehearsal rooms', mins: 120, cost: 2000, fx: { energy: -10, stress: -4 }, xp: { music: 1 }, special: 'rehearse', once: true, minRules: 38, when: { days: [0, 1, 2, 3, 4, 5], from: 10, to: 17 } };
  STAGE_ACTS.manager = { id: 'stage_manager', label: 'Sign with Eko Talent Management (they keep 20% of your stage fees)', mins: 60, fx: { stress: 4 }, special: 'signmanager', minRules: 38 };
  STAGE_ACTS.headline = { id: 'stage_headline', label: 'Headline at Eko Convention Centre (mini-game)', mins: 60, fx: { fun: 35, social: 30, stress: 8, energy: -18 }, xp: { charisma: 2, music: 2 }, minigame: 'stage', stageAt: 'headline', minRules: 38, when: { days: [5], from: 20, to: 23 } };
  var STAGE_CAP = 3000, HEADLINE_CAP = 10000, STAGE_LEVELS = [[0, 'Newcomer'], [30, 'Rising'], [60, 'Known'], [100, 'Star']];
  function stageState(s) { return s.stage || (s.stage = { rep: 0, practice: 0, manager: false, headWeek: null, week: null, weekBest: 0 }); }
  function stageCareer(s) {
    if (!(s.rules >= 38)) return null; var g = s.stage || { rep: 0, practice: 0, manager: false }, lv = STAGE_LEVELS.filter(function (L0) { return g.rep >= L0[0]; }).pop(), nx = STAGE_LEVELS.filter(function (L0) { return g.rep < L0[0]; })[0];
    return { rep: g.rep, level: lv[1], next: nx ? { at: nx[0], name: nx[1] } : null, practice: g.practice || 0, manager: !!g.manager, canSign: g.rep >= 30 && !g.manager, canHeadline: !!g.manager && g.rep >= 60, weekBest: g.week === week(s) ? g.weekBest || 0 : 0 };
  }
  var CHART_ACTS = ['Lola Eko', 'Kwesi Bright', 'Tobi Lagos', 'Zara Ife', 'Yaba Moon', 'Dayo Smooth', 'Agege Pete', 'Sade Ray', 'Nkem Gold', 'Rae Rae', 'Kele Cee', 'Larry Street'];
  function stageChart(s) {
    if (!(s.rules >= 38)) return null; var w = week(s), C = stageCareer(s), rows = [];
    for (var i = 0; i < CHART_ACTS.length; i++) { var h = 2166136261, str = 'chart:' + w + ':' + i; for (var k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619); rows.push({ name: CHART_ACTS[i], score: 60 + ((h >>> 0) % 110), you: false }); }
    rows.push({ name: 'You', score: C.rep + C.weekBest, you: true });
    rows.sort(function (a, b) { return b.score - a.score || (a.you ? -1 : 1); });
    var top = rows.slice(0, 10), mine = rows.map(function (r) { return r.you; }).indexOf(true) + 1;
    return { week: w, rows: top.map(function (r, i) { return Object.assign({ pos: i + 1 }, r); }), you: mine };
  }
  function stageReady(s) { return (s.stats.stageBest || 0) >= 70 || !!(s.creator && s.creator.followers >= 5000); }
  // Rules 35: festivals through the year. Life month A (from the start) is calendar month (START_MONTH + A) % 12, and a
  // month is 28 days, so a festival's n-th edition starts on day (k + 12n) * 28 + start, k its first month in this life.
  function yearFest(s, F) {
    var k = ((F.month - START_MONTH) % 12 + 12) % 12, d = day(s), n = Math.max(0, Math.ceil((d - (k * 28 + F.start + F.days) + 1) / 336));
    var first = (k + 12 * n) * 28 + F.start, phase = d >= first ? 'on' : first - d <= F.countdown ? 'soon' : null;
    if (!phase) return null;
    var seen = (s.evSeen && s.evSeen[F.id]) || {}, dayNo = phase === 'on' ? d - first + 1 : null;
    var row = function (i) { var r = F.programme[i - 1]; return r ? Object.assign({ n: i, seen: !!seen[n + '-' + i] }, r) : null; };
    return { id: F.id, name: F.name, icon: F.icon, place: F.place, district: F.district, color: F.color, blurb: F.blurb, phase: phase, daysTo: phase === 'soon' ? first - d : null, day: dayNo, days: F.days, edition: n,
      from: F.from, to: F.to, on: phase === 'on' && hour(s) >= F.from && hour(s) < F.to, today: dayNo ? row(dayNo) : null, tomorrow: phase === 'on' ? row(dayNo + 1) : row(1),
      price: price(s, Math.min.apply(null, F.tickets.map(function (t) { return t.cost; }))), programme: F.programme.map(function (r, i) { return row(i + 1); }) };
  }
  function festOk(s, F) { return !F.rules || s.rules >= F.rules; } // festivals added in later rules stay out of older lives
  function yearFests(s) { if (!(s.rules >= 35)) return []; return D.YEAR_FESTS.filter(function (F) { return festOk(s, F); }).map(function (F) { return yearFest(s, F); }).filter(Boolean); }
  function yearFestActions(s) {
    var out = [];
    D.YEAR_FESTS.forEach(function (F) {
      if (s.loc !== F.district || !festOk(s, F)) return; var f = yearFest(s, F); if (!f || f.phase !== 'on') return;
      F.tickets.forEach(function (T) { out.push({ id: 'yf_' + F.id + '_' + T.key, label: F.name + ', day ' + f.day + ' (' + f.today.theme.toLowerCase() + ') · ' + T.label, mins: T.mins || (F.from >= 17 ? 300 : 180), cost: T.cost, fx: T.fx, xp: T.xp, special: 'yearfest', event: true, fid: F.id, n: f.day, ed: f.edition, minRules: 35, when: { from: F.from, to: F.to } }); });
      var G = F.gig; out.push({ id: 'yf_' + F.id + '_gig', label: G.label, mins: G.mins, earn: G.earn, fx: G.fx, xp: G.xp, gig: true, once: true, minRules: 35, when: { from: G.from != null ? G.from : F.from, to: G.to != null ? G.to : Math.min(F.to, F.from + 6) } });
    });
    return out;
  }
  // Rules 36: festival stalls for food businesses. Each festival edition has a key and absolute first/last days.
  var STALL_FOOD = ['buka', 'catering', 'smallchops'];
  function stallFests(s) {
    var d = day(s), out = [], df = dettyFest(s), F = D.DETTY_FEST;
    if (df && df.phase) { var first = df.phase === 'on' ? d - (df.night - 1) : d + df.daysTo; out.push({ key: 'detty', ed: festYear(s), name: F.name, place: F.place, district: F.district, first: first, last: first + F.nights - 1 }); }
    D.YEAR_FESTS.forEach(function (Y) { if (!festOk(s, Y)) return; var f = yearFest(s, Y); if (!f) return; var first = f.phase === 'on' ? d - (f.day - 1) : d + f.daysTo; out.push({ key: Y.id, ed: f.edition, name: Y.name, place: Y.place, district: Y.district, first: first, last: first + Y.days - 1 }); });
    return out;
  }
  function stallBiz(s) {
    var best = null;
    (s.businesses || []).forEach(function (b) { if (STALL_FOOD.indexOf(b.id) < 0) return; var v = D.BUSINESSES[b.id].daily * (b.level > 1 ? D.BUSINESS_LEVEL.mult[b.level - 1] : 1); if (!best || v > best.v) best = { b: b, v: v }; });
    return best;
  }
  function stallActions(s) {
    var B = stallBiz(s); if (!B) return [];
    var r39 = s.rules >= 39, from0 = r39 && hour(s) >= 18 ? day(s) + 1 : day(s); // rules 39: today's payout (18:00) is gone
    return stallFests(s).filter(function (f) { return f.district === s.loc && !(s.stalls && s.stalls[f.key + '-' + f.ed]) && (!r39 || f.last >= Math.max(from0, f.first)); }).map(function (f) {
      var start = Math.max(from0, f.first), days = f.last - start + 1, nm = businessName(B.b), fee = roundTo(B.v * 0.6 * days, 1000);
      if (r39) { var def = D.BUSINESSES[B.b.id], sum = 0; for (var dd = start; dd <= f.last; dd++) { var dw = dd % 7, m0 = (START_MONTH + Math.floor(Math.floor(dd / 7) / 4)) % 12; sum += (def.weekend ? (dw >= 4 ? 2.2 : 0.3) : def.weekdays ? (dw <= 4 ? 1.3 : 0.2) : 1) * (def.december && m0 === 11 ? def.december : 1); }
        fee = roundTo(B.v * 0.6 * sum * (B.b.site ? D.BUSINESS_SITES[B.b.site].mult : 1), 1000); }
      return { id: 'stall_' + f.key, label: 'Rent a stall at ' + f.name + ' for your ' + nm + ' (' + days + (days === 1 ? ' day' : ' days') + ')', mins: 30, cost: fee, fx: { stress: 3 }, special: 'stallbook', fest: f.key, ed: f.ed, first: start, last: f.last, bid: B.b.id, bpaid: B.b.paid, bsite: B.b.site || null, minRules: 36,
        note: 'On each festival day your ' + nm + ' takes double, unless a rival stall undercuts it (1 day in 4: only x1.25).' };
    });
  }
  // Rules 40: the Eko Sunday League. A season is 8 game weeks: rounds 0–6 on Sundays, the cup final in week 7.
  var LEAGUE_TEAMS = ['Mushin Lions', 'Ojuelegba Stars', 'Surulere Strikers', 'Yaba Tigers', 'Ikeja Eagles', 'Oshodi United', 'Ajegunle Pirates', 'Festac Royals'];
  var LEAGUE_PRIZE = 15000, CUP_PRIZE = 10000;
  function lhash(str) { var h = 2166136261; for (var k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619); return h >>> 0; }
  function leaguePairs(r) { var rot = [1, 2, 3, 4, 5, 6, 7], list = [0].concat(rot.slice(7 - r).concat(rot.slice(0, 7 - r))), out = []; for (var i = 0; i < 4; i++) out.push(r % 2 ? [list[7 - i], list[i]] : [list[i], list[7 - i]]); return out; }
  function teamStrength(S, t) { return 40 + lhash('str:' + S + ':' + t) % 40; }
  function aiScore(S, r, a, b, bonusA) { var h = lhash('m:' + S + ':' + r + ':' + a + ':' + b), sa = teamStrength(S, a) + (bonusA || 0), sb = teamStrength(S, b) + 4; // the second-named side is at home: a small edge
    return [Math.max(0, Math.round((sa - sb) / 22 + (h % 7) / 2 - 0.6)), Math.max(0, Math.round((sb - sa) / 22 + ((h >>> 3) % 7) / 2 - 0.6))]; }
  function leagueResult(s, S, r, a, b) { var L0 = s.league, key = S + '-' + r; if (L0 && L0.played && L0.played[key] && (a === L0.team || b === L0.team)) { var p = L0.played[key]; return a === L0.team ? [p[0], p[1]] : [p[1], p[0]]; }
    return aiScore(S, r, a, b, 0); }
  function leagueTable(s, S, upto) {
    var rows = LEAGUE_TEAMS.map(function (n, i) { return { i: i, name: n, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }; });
    for (var r = 0; r < upto; r++) leaguePairs(r).forEach(function (pr) { var sc = leagueResult(s, S, r, pr[0], pr[1]), A = rows[pr[0]], B = rows[pr[1]];
      A.p++; B.p++; A.gf += sc[0]; A.ga += sc[1]; B.gf += sc[1]; B.ga += sc[0];
      if (sc[0] > sc[1]) { A.w++; B.l++; A.pts += 3; } else if (sc[0] < sc[1]) { B.w++; A.l++; B.pts += 3; } else { A.d++; B.d++; A.pts++; B.pts++; } });
    return rows.sort(function (x, y) { return y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || x.i - y.i; });
  }
  function leagueView(s) {
    if (!(s.rules >= 40)) return null;
    var w = week(s), S = Math.floor(w / 8), k = w % 8, L0 = s.league || null, played = k < 7 && dow(s) === 6 && hour(s) >= 18 ? k + 1 : k; // results show after Sunday's games (18:00)
    var tbl = leagueTable(s, S, Math.min(7, played)), mine = L0 ? L0.team : null, next = null, last = [];
    var nk = played > k ? k + 1 : k; // once this Sunday's games are done, the next fixture is next week's
    if (mine != null && nk < 7) { var pr = leaguePairs(nk).filter(function (x) { return x[0] === mine || x[1] === mine; })[0]; next = { opp: LEAGUE_TEAMS[pr[0] === mine ? pr[1] : pr[0]], home: pr[0] === mine, round: nk + 1 }; }
    if (mine != null) for (var r = 0; r < Math.min(7, played); r++) { var p2 = leaguePairs(r).filter(function (x) { return x[0] === mine || x[1] === mine; })[0], sc = leagueResult(s, S, r, p2[0], p2[1]), me0 = p2[0] === mine; last.push({ round: r + 1, opp: LEAGUE_TEAMS[me0 ? p2[1] : p2[0]], gf: me0 ? sc[0] : sc[1], ga: me0 ? sc[1] : sc[0], you: !!(L0.played && L0.played[S + '-' + r]) }); }
    var fin = k === 7 ? leagueTable(s, S, 7).slice(0, 2).map(function (x) { return x.i; }) : null;
    return { joined: mine != null, team: mine != null ? LEAGUE_TEAMS[mine] : null, teamIndex: mine, teams: LEAGUE_TEAMS, season: S + 1, round: Math.min(k + 1, 7), finalWeek: k === 7, next: next, results: last.slice(-3).reverse(),
      table: tbl.map(function (x, n) { return { pos: n + 1, name: x.name, you: x.i === mine, p: x.p, w: x.w, d: x.d, l: x.l, gd: x.gf - x.ga, pts: x.pts }; }), final: fin ? { a: LEAGUE_TEAMS[fin[0]], b: LEAGUE_TEAMS[fin[1]], youIn: fin.indexOf(mine) >= 0 } : null,
      titles: L0 ? L0.titles || 0 : 0, cups: L0 ? L0.cups || 0 : 0, form: L0 ? L0.form || 0 : 0, prize: price(s, LEAGUE_PRIZE), cupPrize: price(s, CUP_PRIZE) };
  }
  function leagueActions(s) {
    var out = [], L0 = s.league, w = week(s), k = w % 8, S = Math.floor(w / 8);
    if (s.loc === 'mushin') {
      if (!L0) LEAGUE_TEAMS.forEach(function (n, i) { out.push({ id: 'league_join_' + i, label: 'Sign for ' + n + ' (Eko Sunday League)', mins: 60, fx: { social: 10 }, special: 'leaguejoin', team: i, minRules: 40 }); });
      else {
        out.push({ id: 'league_train', label: 'Team training with ' + LEAGUE_TEAMS[L0.team], mins: 120, fx: { energy: -18, hygiene: -15, fun: 10, stress: -6 }, xp: { fitness: 2 }, special: 'leaguetrain', once: true, minRules: 40, when: { days: [2], from: 17, to: 20 } });
        if (k < 7 && !(L0.played && L0.played[S + '-' + k])) out.push({ id: 'league_match', label: 'Matchday ' + (k + 1) + ': play for ' + LEAGUE_TEAMS[L0.team], mins: 120, fx: { energy: -25, hygiene: -25, fun: 25, social: 15 }, xp: { fitness: 2 }, special: 'leaguematch', sport: 'football', minRules: 40, when: { days: [6], from: 16, to: 18 } });
      }
    }
    if (s.loc === 'surulere' && L0 && k === 7) { var v = leagueView(s); if (v.final && v.final.youIn && !(L0.cupPlayed === S)) out.push({ id: 'league_final', label: 'Cup final at the National Stadium: ' + v.final.a + ' v ' + v.final.b, mins: 150, fx: { energy: -28, fun: 35, social: 25, stress: 6 }, xp: { fitness: 2 }, special: 'leaguefinal', sport: 'football', minRules: 40, when: { days: [6], from: 16, to: 18 } }); }
    return out;
  }
  // Rules 43: Eko Lagoon Lights. live: a show is on now; next: minutes to the next start; act: this week's headliner.
  function lagoonShow(s) {
    var Sh = D.LAGOON_SHOW, m = minuteOfDay(s), d = day(s), live = Sh.days.indexOf(d % 7) >= 0 && m >= Sh.from * 60 && m < Sh.to * 60, next = null;
    for (var k = 0; k < 8 && next == null; k++) { var dd = d + k; if (Sh.days.indexOf(dd % 7) < 0) continue; var start = dd * 1440 + Sh.from * 60; if (start > s.t) next = start - s.t; }
    var act = Sh.acts[Math.floor(d / 7) % Sh.acts.length];
    return { name: Sh.name, live: live, next: next, act: act, ends: live ? d * 1440 + Sh.to * 60 - s.t : null };
  }
  function lagoonActions(s) {
    var Sh = D.LAGOON_SHOW; if (s.loc !== Sh.district) return [];
    var v = lagoonShow(s), w = { days: Sh.days, from: Sh.from, to: Sh.to };
    return [
      { id: 'lagoon_shore', label: '🎆 Watch ' + Sh.name + ' from the Ikoyi shore: ' + v.act, mins: 90, fx: { fun: 24, social: 10, stress: -8, energy: -6 }, special: 'lagoonwatch', once: true, when: w, minRules: 43 },
      { id: 'lagoon_boat', label: '🛥️ Front-row boat for ' + Sh.name + ': ' + v.act, mins: 120, cost: Sh.boat, fx: { fun: 36, social: 16, stress: -12, energy: -8 }, special: 'lagoonwatch', once: true, when: w, minRules: 43 }
    ];
  }
  // Rules 42: study paths (D.STUDY). Enrol where the course is taught, then go to class; finishing gives a qualification.
  var MAX_STUDY = 2;
  function studyState(s, id) {
    var P = D.STUDY[id]; if (!P) return null;
    var q = s.quals && s.quals[id], st = s.study && s.study[id];
    return { id: id, P: P, done: q != null, at: q, enrolled: !!st, classes: st ? st.n : q != null ? P.classes : 0, total: P.classes, residentOnly: !!P.resident && visitBar(s, P.district) };
  }
  // Rules 48: Short Courses at UNILAG (Yaba). The next lesson of every course you have not finished, one a day each.
  function shortState(s, id) { var C = D.SHORT_COURSES[id]; if (!C) return null; var st = (s.short || {})[id] || { n: 0, last: -1 }; return { id: id, C: C, n: Math.min(st.n, C.lessons.length), done: st.n >= C.lessons.length, today: st.last === day(s), at: st.at }; }
  function shortActions(s) {
    if (s.loc !== 'yaba') return [];
    return Object.keys(D.SHORT_COURSES).map(function (id) { var st = shortState(s, id); if (st.done) return null; var a = { id: 'sc_' + id, label: st.C.icon + ' Short course: ' + st.C.name + ' · lesson ' + (st.n + 1) + ' of 5: ' + st.C.lessons[st.n], mins: 45, cost: 2000, fx: { energy: -6, stress: 2 }, xp: {}, special: 'shortlesson', short: id, once: true, when: { from: 8, to: 19 }, minRules: 48 }; a.xp[st.C.skill] = 1; return a; }).filter(Boolean);
  }
  function shortCert(s, skill) { return Object.keys(s.short || {}).some(function (id) { var C = D.SHORT_COURSES[id]; return C && C.skill === skill && s.short[id].n >= C.lessons.length; }); }
  function studyActions(s) {
    var out = [];
    Object.keys(D.STUDY).forEach(function (id) {
      var P = D.STUDY[id]; if (P.district !== s.loc) return;
      var st = studyState(s, id); if (st.done || st.residentOnly) return;
      if (!st.enrolled) out.push({ id: 'study_enrol_' + id, label: (D.STUDY_KINDS[P.kind].icon) + ' Enrol: ' + P.name, mins: 60, cost: P.fee, fx: { stress: 2 }, special: 'studyenrol', study: id, minRules: 42 });
      else {
        var a = { id: 'study_class_' + id, label: (P.kind === 'apprentice' ? 'Apprentice day: ' : 'Class: ') + P.name + ' (' + (st.classes + 1) + ' of ' + P.classes + ')', mins: P.mins, fx: { energy: P.kind === 'apprentice' ? -16 : -12, fun: -3, hunger: -8 }, xp: {}, special: 'studyclass', study: id, once: true, when: P.when, minRules: 42 };
        a.xp[P.skill] = P.xp;
        if (P.stipend) { a.earn = P.stipend; a.gig = true; }
        out.push(a);
      }
    });
    return out;
  }
  // Rules 42: a qualification in a career's skill lets you apply without the skill (like a connect) and start one rank up.
  function qualFor(s, cid) {
    var c = D.CAREERS[cid]; if (!(s.rules >= 42) || !c || !s.quals) return null;
    var hit = null; Object.keys(s.quals).forEach(function (q) { if (!hit && D.STUDY[q] && D.STUDY[q].skill === c.skill) hit = q; });
    return hit;
  }
  // retired actions are hidden from players but still run, so lives that used them replay.
  function availableActions(s, withRetired) {
    var list = [];
    var shift = shiftAction(s);
    if (shift) list.push(shift);
    (D.PLACE_ACTIONS[s.loc] || []).forEach(function (a) {
      if (a.retired && !withRetired) return;
      if (s.rules >= 31 && a.id === 'suru_theatre') return; // rules 31: replaced by this week's show
      if (a.needsVehicle && !(s.vehicles || []).some(function (v) { return D.VEHICLES[v.id].kind === a.needsVehicle; })) return;
      list.push(a);
    });
    if (s.rules >= 17) list = list.concat(insideActions(s.loc));
    if (s.rules >= 18) list = list.concat(festivalActions(s));
    if (s.rules >= 19) list = list.concat(civicActions(s));
    if (s.rules >= 21) list = list.concat(eventActions(s));
    if (s.rules >= 31) list = list.concat(theatreActions(s));
    if (s.rules >= 32) list = list.concat(festActions(s));
    if (s.rules >= 35) list = list.concat(yearFestActions(s));
    if (s.rules >= 36) list = list.concat(stallActions(s));
    if (s.rules >= 40) list = list.concat(leagueActions(s));
    if (s.rules >= 42) list = list.concat(studyActions(s));
    if (s.rules >= 48) list = list.concat(shortActions(s));
    if (s.rules >= 52) list = list.concat(breakActions(s));
    if (s.rules >= 43) list = list.concat(lagoonActions(s));
    if (s.rules >= 44) list = list.concat(campusActions(s));
    if (s.rules >= 41) Object.keys(D.BIZ_LICENCES).forEach(function (c) { var B0 = D.BIZ_LICENCES[c]; if (s.loc === B0.district && !(s.bizLicence && s.bizLicence[c])) list.push({ id: 'bizlic_' + c, label: 'Apply for a ' + B0.name + ' (open businesses in ' + D.CITIES[c].name + ')', mins: 120, cost: B0.fee, fx: { stress: 8 }, special: 'bizlicence', city: c, minRules: 41 }); });
    if (s.rules >= 38 && s.loc === 'vi') list.push(STAGE_ACTS.manager, STAGE_ACTS.headline); // Eko Convention Centre
    list = list.concat(npcActions(s)).concat(loveActions(s));
    var rh = rideAction(s); if (rh) list.push(rh);
    if (homeDistrict(s) === s.loc) D.HOME_ACTIONS.forEach(function (a) { list.push(Object.assign({ atHome: true }, a)); });
    list = list.filter(function (a) { return !a.minRules || s.rules >= a.minRules; }); // rules 26: acts added later stay out of older lives
    return list.map(function (a) { return describe(s, a); });
  }

  /* ---------- ride-hailing with your own car ---------- */
  var RIDE_KM = 60, RIDE_FARE = 3500, RIDE_CUT = 0.25;
  function rideCar(s) {
    var V = bestCar(s);
    if (V) return V;
    return s.car ? { name: D.CAR.name, icon: '🚗', fuel: 120, status: 2 } : null;
  }
  function rideTerms(s) {
    var V = rideCar(s); if (!V) return null;
    var h = hour(s), rush = (h >= 6 && h < 10) || (h >= 16 && h < 21), night = h >= 22 || h < 5;
    var premium = V.status >= 8, keke = V.name === D.VEHICLES.keke_own.name;
    var trips = (rush ? 7 : night ? 3 : 5) * (premium ? 0.6 : 1);
    var fare = RIDE_FARE * (premium ? 2.2 : keke ? 0.5 : 1) * (night ? 1.3 : 1);
    var fuel = price(s, V.fuel * RIDE_KM * s.econ.fuel * (keke ? 0.6 : 1));
    return { V: V, trips: trips, fare: fare, fuel: fuel, gross: gigPay(s, trips * fare, 1) };
  }
  function rideAction(s) {
    var T = rideTerms(s); if (!T) return null;
    var net = roundTo(T.gross * (1 - RIDE_CUT) - T.fuel, 50);
    return { id: 'ride_hail', label: 'Drive ride-hail in your ' + T.V.name.replace(/^Your own /, '') + ' (3 hrs)', mins: 180, fx: { energy: -14, stress: 6 }, xp: { charisma: 1 }, gig: true, special: 'ridehail',
      note: 'About ' + naira(net) + ' after the app\'s 25% cut and ' + naira(T.fuel) + ' of fuel. Busier at rush hour; night fares are higher.' };
  }

  // Needs at the end of an action if nothing else happens on the way.
  function project(s, a) {
    if (a.special === 'sleep' || a.special === 'nap') return { hunger: s.needs.hunger - 3 * a.mins / 60, energy: 100 };
    var h = a.mins / 60, fx = a.fx || {};
    var shift = a.special === 'shift' ? -12 : 0;
    return {
      hunger: s.needs.hunger - DECAY.hunger * h + (fx.hunger || 0),
      energy: s.needs.energy - DECAY.energy * h + (fx.energy || 0) + shift
    };
  }

  // Minutes from now until the next shift start, or null.
  function nextShiftStart(s) {
    if (!s.job) return null;
    var c = D.CAREERS[s.job.id];
    for (var i = 0; i < 8; i++) {
      var d = day(s) + i, t = d * 1440 + c.start * 60;
      if (c.days.indexOf(d % 7) >= 0 && t > s.t && !(i === 0 && s.job.lastShift === d)) return t - s.t;
    }
    return null;
  }

  function alarmMins(s) {
    var until = nextShiftStart(s);
    if (until == null) return null;
    var c = D.CAREERS[s.job.id];
    var commute = homeDistrict(s) === c.district ? 0 : Math.round(distance(homeDistrict(s), c.district) / 26 * 60 * 1.6) + 30;
    var mins = Math.floor((until - commute - 30) / STEP) * STEP;
    return mins >= 60 ? Math.min(mins, 600) : null;
  }

  function describe(s, a) {
    var out = Object.assign({}, a);
    if (a.alarm) {
      var am = alarmMins(s);
      if (am == null) { out.mins = 60; out.disabled = s.job ? 'Your shift is too soon for a proper sleep' : 'You have no job to wake up for'; }
      else { out.mins = am; out.label = 'Sleep, alarm for work (' + fmtMins(am) + ')'; }
    }
    out.price = price(s, a.cost);
    if (s.hmo && /checkup$/.test(a.id)) out.price = roundTo(out.price * D.HMO[s.hmo].checkup, 50);
    if (a.power && out.atHome && !s.power) { out.price += genCost(s); out.gen = true; }
    if (a.earn) out.earnEst = gigPay(s, a.earn, 1);
    if (a.when) out.whenLabel = capFirst(windowLabel(a.when));
    if (!out.disabled) out.disabled = blocker(s, a, out.price);
    var p = project(s, a);
    if (p.energy <= 0 || p.hunger <= 0) {
      // Optional effort you cannot finish is blocked; a shift is your call.
      if (!out.disabled && a.special !== 'shift' && (a.fx && a.fx.energy < 0 || a.gig) && p.energy <= 0) out.disabled = 'Too tired for this';
      else out.collapseRisk = p.energy <= 0 ? 'You will collapse from exhaustion before this ends' : 'You will collapse from hunger before this ends';
    }
    return out;
  }

  function blocker(s, a, cost) {
    if (s.over) return 'This Weekly Lagos is over';
    if (s.japa) return 'You have japa-ed. Start a new life to play again';
    if (s.pending.length) return 'Decide on the open event first';
    if (!inWindow(s, a.when)) return 'Only ' + windowLabel(a.when);
    if (s.rules >= 42 && a.earn && !a.permitted && s.loc && visitBar(s, s.loc)) return 'Visitors cannot work here';
    if (a.special === 'studyclass' && D.STUDY[a.study] && D.STUDY[a.study].kind === 'degree') { var cw0 = campusWeek(s); if (cw0 && cw0.kind === 'strike' && cw0.course === a.study) return 'Lecturers\' strike: no classes this week'; }
    if (a.special === 'studyenrol' && s.study && Object.keys(s.study).length >= MAX_STUDY) return 'You are on ' + MAX_STUDY + ' courses already: finish one first'; // rules 42: paid work in a visit-only city is for residents
    if (a.req) {
      for (var k in a.req) if (skillLevel(s, k) < a.req[k]) return 'Needs ' + D.SKILLS[k] + ' ' + a.req[k];
    }
    if (a.fx && a.fx.hunger > 0 && s.needs.hunger >= 90 && a.special !== 'owambe') return 'You are full';
    if (cost && !canAfford(s, cost)) return 'Costs ' + naira(cost);
    if (a.minigame === 'quiz' && s.quizDay === day(s)) return 'One show a day: come back tomorrow';
    if (s.rules >= 16 && a.compete && dayCount(s, 'c:' + a.id)) return 'One entry a day: come back tomorrow';
    if (s.rules >= 18 && a.fest && dayCount(s, 'f:' + a.id)) return 'Once a day: come back tomorrow';
    if (s.rules >= (a.onceRules || 31) && a.once && dayCount(s, 'o:' + a.id)) return 'Once a day: come back tomorrow';
    if (s.rules >= 35 && a.special === 'yearfest' && s.evSeen && s.evSeen[a.fid] && s.evSeen[a.fid][a.ed + '-' + a.n]) return 'You went today already';
    if (s.rules >= 32 && a.special === 'dettyfest' && s.festNights && s.festNights[a.fy + '-' + a.night]) return 'You are in for tonight already';
    if (s.rules >= 31 && a.special === 'theshow' && s.seenShows && s.seenShows[week(s)] === a.show) return 'You saw this show already this week';
    if (s.rules >= 18 && a.special === 'casting' && s.castingWeek === week(s)) return 'One casting a week';
    if (a.special === 'casecheck' && !openCase(s)) return 'You have no open case';
    if (a.special === 'mobilise') { var oc = openCase(s); if (!oc) return 'You have no open case'; if (oc.mob) return 'You already "mobilised" for this case'; }
    if (a.special === 'accredit' && s.accredited === week(s)) return 'Accredited already this week';
    if (a.special === 'highroller' && netWorth(s) < price(s, 50000000)) return 'High rollers only: net worth of ' + naira(price(s, 50000000));
    if (a.special === 'shutdown' && s.shutdownWeek === week(s)) return 'Once a week: the club needs to restock';
    if (s.rules >= 33 && a.minigame === 'stage' && dayCount(s, 'm:stage')) return 'One performance a day';
    if (s.rules >= 38 && a.special === 'signmanager') { var g0 = s.stage || {}; if (g0.manager) return 'You already have a manager'; if ((g0.rep || 0) < 30) return 'Managers sign Rising acts: reach 30 stage rep'; }
    if (s.rules >= 38 && a.stageAt === 'headline') { var g1 = s.stage || {}; if (!g1.manager) return 'Headline slots are booked through a manager'; if ((g1.rep || 0) < 60) return 'Headliners are Known acts: reach 60 stage rep'; if (g1.headWeek === week(s)) return 'One headline show a week'; }
    if (s.rules >= 33 && a.stageAt === 'fest' && !stageReady(s)) return 'Score 70% at the National Theatre open stage first (or have 5,000 followers)';
    if (s.rules >= 16 && (a.minigame === 'bole' || a.minigame === 'hawk' || a.minigame === 'danfo') && dayCount(s, 'm:' + a.minigame) >= 2) return 'Two runs a day: rest and come back tomorrow';
    switch (a.special) {
      case 'cook': if (s.pantry <= 0) return 'No foodstuff at home'; break;
      case 'flex': if (!luxuryCar(s)) return 'Bring a luxury car (₦40m or more) to flex here'; break;
      case 'appearance': if (!s.creator || s.creator.followers < 20000) return 'Promoters book creators with 20,000+ followers'; if (s.creator.appearWeek === week(s)) return 'One appearance a week'; break;
      case 'enrol': if (s.edu.enrolled || s.edu.degree) return 'Already enrolled'; break;
      case 'lecture': if (!s.edu.enrolled) return 'Enrol at UNILAG first'; break;
      case 'ielts_exam': if (s.edu.ieltsPassed) return 'Already passed'; break;
      case 'sleep': if (s.needs.energy > 85) return 'You are not tired'; break;
      case 'welfare':
        if (s.cash + s.bank >= price(s, 3000)) return 'Only when you are broke';
        if (s.welfareDay === day(s)) return 'Once a day';
        break;
    }
    return null;
  }

  function gigPay(s, base, spread) {
    var f = s.econ.infl;
    if (monthIndex(s) === 0) f *= 0.8; // January sapa
    if (s.rules >= 7) f *= 0.85;       // rules 7: customers price you down
    if (s.rules >= 14 && isDecember(s)) f *= 1.2; // Detty December: everybody is spending
    return roundTo(base * f * spread, 50);
  }

  function ok(msg, extra) { return Object.assign({ ok: true, msg: msg }, extra || {}); }
  function fail(msg) { return { ok: false, msg: msg }; }

  function doAction(s, id) {
    s.alerts = []; var d0 = day(s), m0 = monthIndex(s);
    var a = availableActions(s, true).filter(function (x) { return x.id === id; })[0];
    if (!a) return fail('You cannot do that here.');
    if (a.disabled) return fail(a.disabled);
    if (a.special === 'shift') { var wr = workShift(s, a); if (wr && wr.ok && s.rules >= 57) { wishCheck(s, '__shift'); if (s.job) addMoodlet(s, 'alert'); } return wr; }
    if (a.minigame) return fail('Play the run first.');
    if (a.alarm) a.label = 'Sleep';
    if (a.price && !pay(s, a.price, a.label + (a.gen ? ' (incl. gen fuel)' : ''))) return fail('Not enough money.');

    var msg = a.label + '.';
    if (a.special === 'sleep' || a.special === 'nap') {
      var q = homeDef(s).sleep * (s.power ? 1 : 0.8) + furnitureSleep(s), bite = a.special === 'sleep' ? malariaChance(s, fxSum(s, 'mosquito')) : 0;
      advance(s, a.mins, { sleep: q });
      if (bite) catchMalaria(s, bite);
      msg = s.power ? 'You slept well.' : 'NEPA took light. Heat and mosquitoes, you slept badly.';
    } else {
      advance(s, a.mins);
      applyFx(s, a.fx);
    }
    if (a.event) s.stats.events = (s.stats.events || 0) + 1;
    if (a.fest && s.rules >= 18) dayBump(s, 'f:' + a.id);
    if (a.once && s.rules >= (a.onceRules || 31)) { if (s.rules >= 34) dayBumpAt(s, 'o:' + a.id, d0); else dayBump(s, 'o:' + a.id); }
    // Sights count on rules 14 only, so older lives that visited them unlock nothing new.
    if (a.sight && s.rules >= 14) { var sg = s.stats.sights = s.stats.sights || {}; sg[a.id] = 1; if (Object.keys(sg).length >= 8) unlock(s, 'explorer'); }
    if (a.sport) { var sp = s.stats.sports = s.stats.sports || {}; sp[a.sport] = (sp[a.sport] || 0) + 1; if (Object.keys(sp).length >= 8) unlock(s, 'allrounder'); }
    if (a.dec && s.rules >= 14 && (s.rules >= 34 ? m0 === 11 : isDecember(s))) { s.stats.decEvents = (s.stats.decEvents || 0) + 1; if (s.stats.decEvents >= 6) unlock(s, 'detty_legend'); }
    addXp(s, a.xp);
    if (s.rules >= 57) life57(s, a);
    if (a.xp && a.xp.fitness && outfitTags(s).gym) addXp(s, { fitness: 1 }); // gym kit

    if (a.earn) {
      var got = gigPay(s, a.earn, 0.8 + rand(s) * 0.4);
      got = earn(s, got, a.label);
      msg = 'You made ' + naira(got) + '.';
      if ((s.loc === 'oshodi' || s.loc === 'mushin') && rand(s) < 0.2) queueAreaBoys(s);
    }
    var sp = specials[a.special];
    if (sp) msg = sp(s, a) || msg;
    if (s.rules >= 21) goalTick(s, 'act', a, d0);
    return finish(s, ok(msg));
  }

  var specials = {
    bizlicence: function (s, a) { s.bizLicence = s.bizLicence || {}; s.bizLicence[a.city] = true; return 'Approved: you can now open businesses in ' + D.CITIES[a.city].name + '. Pick a site there in Buy → Businesses.'; },
    leaguejoin: function (s, a) { s.league = { team: a.team, form: 0, formWeek: null, played: {}, titles: 0, cups: 0 }; return 'You signed for ' + LEAGUE_TEAMS[a.team] + '. Training is Wednesday evening; matches are Sunday at 16:00 at the Mushin pitch.'; },
    leaguetrain: function (s) { var L0 = s.league; L0.form = Math.min(3, (L0.formWeek === week(s) ? L0.form : 0) + 1); L0.formWeek = week(s); return 'Drills, sprints and a small-sided game. The coach is pleased: form ' + L0.form + '.'; },
    leaguematch: function (s) {
      var L0 = s.league, w = week(s), S = Math.floor(w / 8), k = w % 8, pr = leaguePairs(k).filter(function (x) { return x[0] === L0.team || x[1] === L0.team; })[0], home = pr[0] === L0.team, opp = home ? pr[1] : pr[0];
      var form = L0.formWeek === w ? L0.form : 0, bonus = skillLevel(s, 'fitness') * 3 + form * 4 + Math.round(rand(s) * 10);
      var sc = home ? aiScore(S, k, L0.team, opp, bonus) : aiScore(S, k, opp, L0.team, -bonus), gf = home ? sc[0] : sc[1], ga = home ? sc[1] : sc[0], scored = gf > 0 && rand(s) < 0.35 + skillLevel(s, 'fitness') * 0.04;
      L0.played[S + '-' + k] = [gf, ga, scored ? 1 : 0];
      return LEAGUE_TEAMS[L0.team] + ' ' + gf + '–' + ga + ' ' + LEAGUE_TEAMS[opp] + (gf > ga ? '. A win!' : gf === ga ? '. A draw.' : '. A loss.') + (scored ? ' You scored!' : '');
    },
    leaguefinal: function (s) {
      var L0 = s.league, w = week(s), S = Math.floor(w / 8), v = leagueView(s), oppName = v.final.a === LEAGUE_TEAMS[L0.team] ? v.final.b : v.final.a, opp = LEAGUE_TEAMS.indexOf(oppName);
      var bonus = skillLevel(s, 'fitness') * 3 + (L0.formWeek === w ? L0.form : 0) * 4 + Math.round(rand(s) * 10), sc = aiScore(S, 9, L0.team, opp, bonus), gf = sc[0], ga = sc[1];
      if (gf === ga) { if (rand(s) < 0.5) gf++; else ga++; } // penalties
      L0.cupPlayed = S;
      if (gf > ga) { L0.cups = (L0.cups || 0) + 1; var cp = price(s, CUP_PRIZE); earn(s, cp, 'Prize: Eko Sunday League cup'); unlock(s, 'cup_winner'); return '🏆 Cup final: ' + LEAGUE_TEAMS[L0.team] + ' ' + gf + '–' + ga + ' ' + oppName + '. Cup winners! ' + naira(cp) + ' prize.'; }
      return 'Cup final: ' + LEAGUE_TEAMS[L0.team] + ' ' + gf + '–' + ga + ' ' + oppName + '. So close. Next season.';
    },
    rehearse: function (s) { var g = stageState(s); g.practice = Math.min(10, (g.practice || 0) + 2); return 'Two hours of scales, runs and stage moves. Practice ' + g.practice + '/10.'; },
    signmanager: function (s) { stageState(s).manager = true; log(s, 'You signed with Eko Talent Management. They book the bigger rooms and keep 20% of your stage fees.', 'good'); return 'Signed. Your manager says: "Headline slots open when you are Known (60 rep)."'; },
    stallbook: function (s, a) {
      var st = s.stalls = s.stalls || {}; st[a.fest + '-' + a.ed] = { bid: a.bid, first: a.first, last: a.last }; if (s.rules >= 39) { st[a.fest + '-' + a.ed].paid = a.bpaid; st[a.fest + '-' + a.ed].site = a.bsite; } // rules 39: this business, not just its type
      return 'Your stall is booked, ' + (a.first > day(s) ? 'from day ' + (a.first - day(s)) + ' from now' : 'from today') + '. Keep the stock coming.';
    },
    yearfest: function (s, a) {
      var ev = s.evSeen = s.evSeen || {}, mine = ev[a.fid] = ev[a.fid] || {}; mine[a.ed + '-' + a.n] = 1; // the day it started
      if (['carnival', 'foodfest', 'indep'].every(function (k) { return ev[k] && Object.keys(ev[k]).length; })) unlock(s, 'festival_hopper');
      if (s.rules >= 37) festPassport(s);
      var F = D.YEAR_FESTS.filter(function (x) { return x.id === a.fid; })[0], r = F.programme[a.n - 1];
      return r.head + ': ' + r.theme.charAt(0).toLowerCase() + r.theme.slice(1) + ' at ' + F.name + '. ' + (F.id === 'foodfest' ? 'You ate until you could not move.' : F.id === 'carnival' ? 'Feathers, brass and drums all afternoon.' : 'The whole square sang along.');
    },
    dettyfest: function (s, a) {
      var seen = s.festNights = s.festNights || {}; seen[a.fy + '-' + a.night] = 1; // the night it started, even past midnight
      if (Object.keys(seen).length >= 5) unlock(s, 'fest_regular');
      if (s.rules >= 39) festPassport(s); // rules 39: Detty nights count for the passport too
      var t = D.FEST_NIGHTS[a.night - 1], extra = specials.club(s, a);
      return (a.night === D.DETTY_FEST.nights ? 'Ten, nine, eight… fireworks over the lagoon and the whole of Harbour Live screaming Happy New Year! ' : t.head + ' shut Harbour Live down on ' + t.theme.toLowerCase() + '. ') + (extra || '');
    },
    theshow: function (s, a) {
      var sh = theatreShow(s, a.wk - week(s)), seen = s.seenShows = s.seenShows || {}; seen[a.wk] = a.show; // the week it started in, even past midnight
      var kinds = {}; Object.keys(seen).forEach(function (w) { kinds[seen[w]] = 1; }); if (Object.keys(kinds).length >= 5) unlock(s, 'theatregoer');
      return { play: 'The lights came up on ' + sh.title + '. The hall laughed, gasped and stood up at the end.', concert: sh.by + ' played ' + sh.title + ' and the whole hall danced in the aisles.', dance: sh.title + ': drums, feet and colour. You clapped till your hands hurt.', comedy: sh.title + ' had the hall in tears. Your cheeks still hurt.', musical: 'You left ' + sh.title + ' humming every song.' }[sh.kind];
    },
    ridehail: function (s) {
      var T = rideTerms(s);
      var gross = gigPay(s, T.trips * T.fare, 0.75 + rand(s) * 0.5), cut = Math.round(gross * RIDE_CUT);
      earn(s, gross - cut, 'Ride-hail fares');
      pay(s, T.fuel, 'Ride-hail fuel') || addDebt(s, T.fuel, 'Ride-hail fuel');
      var extra = '';
      if (rand(s) < 0.06) { var fine = price(s, 3000); payPartial(s, fine, 'Checkpoint "settlement"'); extra = ' A checkpoint collected ' + naira(fine) + ' "for the boys".'; }
      var net = gross - cut - T.fuel;
      return 'Fares ' + naira(gross) + ', the app kept ' + naira(cut) + ', fuel ' + naira(T.fuel) + '. You ' + (net >= 0 ? 'made ' + naira(net) : 'lost ' + naira(-net)) + '.' + extra;
    },
    welfare: function (s) { s.welfareDay = day(s); return 'Somebody fed you. Lagos is hard, but people still look out for each other.'; },
    cook: function (s) { s.pantry--; return 'Home-cooked. ' + s.pantry + ' meals of foodstuff left.'; },
    pantry7: function (s) { s.pantry += 7; return 'Foodstuff for 7 meals is in the kitchen.'; },
    enrol: function (s) { s.edu.enrolled = true; log(s, 'You are now a part-time UNILAG student. 30 lectures to graduate.', 'good'); return 'Enrolled. Lectures run on weekdays.'; },
    lagoonwatch: function (s, a) { unlock(s, 'lagoon_lights'); return 'The ring lit up the water and ' + lagoonShow(s).act + ' tore the stage apart. The whole lagoon was singing.'; },
    studyenrol: function (s, a) {
      var P = D.STUDY[a.study]; s.study = s.study || {};
      if (Object.keys(s.study).length >= MAX_STUDY) return 'You are already on ' + MAX_STUDY + ' courses. Finish one first.';
      s.study[a.study] = { n: 0, since: day(s) };
      log(s, D.STUDY_KINDS[P.kind].icon + ' Enrolled: ' + P.name + ' at ' + P.where + '. ' + P.classes + (P.kind === 'apprentice' ? ' working days' : ' classes') + ' to finish.', 'good');
      return 'Enrolled in ' + P.name + '.';
    },
    shortlesson: function (s, a) {
      var C = D.SHORT_COURSES[a.short]; s.short = s.short || {}; var st = s.short[a.short] = s.short[a.short] || { n: 0, last: -1 };
      if (st.last === day(s)) return 'One lesson a day for each course. Come back tomorrow.';
      st.n++; st.last = day(s);
      if (st.n < C.lessons.length) return 'Lesson ' + st.n + ' of ' + C.lessons.length + ' done: ' + C.lessons[st.n - 1] + '.';
      st.at = day(s); unlock(s, 'qualified');
      log(s, '🎓 Certificate in hand: ' + C.name + ' (UNILAG short course). ' + D.SKILLS[C.skill] + ' jobs: +15% work performance.', 'good');
      return 'You finished the ' + C.name + ' short course!';
    },
    studyclass: function (s, a) {
      var P = D.STUDY[a.study], st = s.study && s.study[a.study]; if (!st) return 'Enrol first.';
      st.n++;
      var cw1 = P.kind === 'degree' ? campusWeek(s) : null; if (cw1 && cw1.kind === 'exams' && cw1.course === a.study && st.n < P.classes) st.n++; // exam week counts double
      if (st.n < P.classes) return (P.kind === 'apprentice' ? 'Day ' : 'Class ') + st.n + ' of ' + P.classes + '.';
      delete s.study[a.study]; s.quals = s.quals || {}; s.quals[a.study] = day(s);
      if (P.kind === 'degree') { s.edu.degree = true; unlock(s, 'graduate'); }
      unlock(s, 'qualified'); if (P.kind === 'apprentice') unlock(s, 'master_trade'); if (Object.keys(s.quals).length >= 3) unlock(s, 'lifelong');
      log(s, '🎉 ' + (P.kind === 'degree' ? 'Convocation! ' : P.kind === 'apprentice' ? 'Freedom day! ' : 'Certificate in hand! ') + 'You finished ' + P.name + '. Careers that use ' + D.SKILLS[P.skill] + ' now take you one rank up.', 'good');
      return 'You finished ' + P.name + '!';
    },
    lecture: function (s) {
      s.edu.lectures++;
      if (s.edu.lectures >= 30) {
        s.edu.enrolled = false; s.edu.degree = true; unlock(s, 'graduate');
        log(s, 'Convocation. You have a degree now.', 'good');
        return 'You graduated.';
      }
      return 'Lecture ' + s.edu.lectures + ' of 30.';
    },
    ielts_prep: function (s) { s.edu.ielts = Math.min(20, s.edu.ielts + 1); return 'IELTS prep: ' + s.edu.ielts + ' sessions.'; },
    ielts_exam: function (s) {
      var chance = Math.min(0.95, 0.2 + s.edu.ielts * 0.04 + skillLevel(s, 'charisma') * 0.03);
      if (rand(s) < chance) { s.edu.ieltsPassed = true; log(s, 'IELTS result: Band 7.5. You passed.', 'good'); return 'You passed IELTS.'; }
      log(s, 'IELTS result: Band 5.5. Not enough. More prep, then try again.', 'bad');
      return 'You did not pass. Pass chance was ' + Math.round(chance * 100) + '%.';
    },
    hackathon: function (s) {
      if (rand(s) < 0.2) { var prize = price(s, 100000); earn(s, prize, 'Hackathon prize'); return 'Your team won ' + naira(prize) + '.'; }
      return 'No prize, but you learnt a lot.';
    },
    owambe: function (s) {
      if (s.sprayBig) { // rules 46: you sprayed money BIG
        s.sprayBig = false; s.asoebi = false;
        applyFx(s, { fun: 30, social: 35, stress: -10 });
        var kk = Object.keys(s.friends); kk.forEach(function (f) { befriend(s, f, 6); });
        unlock(s, 'owambe_legend');
        return 'You danced in and sprayed crisp notes on the couple. The MC hailed your name, the band played your song, and the whole hall stood up. Legendary.' + dressBonus(s, 'owambe');
      }
      if (s.asoebi) {
        s.asoebi = false;
        applyFx(s, { fun: 20, social: 20 });
        var k = pick(s, Object.keys(s.friends));
        befriend(s, k, 10);
        return 'Your aso-ebi was the talk of the party. You bonded with ' + D.NPCS[k].name + '.' + dressBonus(s, 'owambe');
      }
      return 'Jollof, small chops and plenty spraying.' + glamBonus(s) + dressBonus(s, 'owambe');
    },
    // Island flex culture (new actions only, so older lives never reach these).
    spray: function (s) {
      var g = glamBonus(s);
      return 'Naira notes in the air, the DJ shouted your name, and the whole club saw you.' + g + dressBonus(s, 'club');
    },
    flex: function (s) {
      var v = luxuryCar(s), V = D.VEHICLES[v.id];
      if (s.creator) { var n = Math.round(followerGain(s) * 0.5); s.creator.followers += n; }
      return 'You parked the ' + V.name + ' right by the entrance. Phones came out.' + (s.creator ? ' Your Story got you new followers.' : '');
    },
    // Amateur tournaments: your skill against the field, with a capped prize (new actions only).
    // The Eko City Marathon (rules 18): fit runners finish for a small prize; the very fit may place. Capped.
    marathon: function (s) {
      var lvl = skillLevel(s, 'fitness');
      if (lvl < 2) return 'You walked most of it and finished after the sweep bus. The medal is still a medal.';
      if (lvl >= 4 && rand(s) < Math.min(0.25, (lvl - 3) * 0.06)) { var top = price(s, 25000); earn(s, top, 'Prize: Eko City Marathon (top 3)'); s.stats.wins = (s.stats.wins || 0) + 1; return '🏅 Top three at the Eko City Marathon! ' + naira(top) + ' and a photo on the podium.'; }
      if (lvl >= 4) { var fin = price(s, 5000); earn(s, fin, 'Finisher prize: Eko City Marathon'); return 'You finished strong in the top hundred: ' + naira(fin) + ' finisher prize.'; }
      return 'You finished the Eko City Marathon. Legs like jelly, medal round your neck.';
    },
    // Eko Style Week casting (rules 18): once a week; booked only sometimes, for a capped fee.
    casting: function (s) {
      s.castingWeek = week(s);
      var c = skillLevel(s, 'charisma');
      if (c >= 3 && rand(s) < 0.35) { var fee = price(s, 15000); earn(s, fee, 'Runway booking: Eko Style Week'); return '✨ The designer booked you for one show: ' + naira(fee) + '.'; }
      return 'They said "We will call you." They did not call.';
    },
    // Rules 19, the police division. A report opens a case (a theft you can name, or a general complaint);
    // after three days each follow-up may crack it, "mobilisation" helps, and after 14 days it goes cold.
    // A solved theft gives back half, capped: the police rarely find all of it.
    report: function (s) {
      var c = s.cases = s.cases || [];
      if (openCase(s)) return 'The desk officer wrote it under your open case. "We are on it."';
      var L0 = s.lastLoss && !s.lastLoss.reported && day(s) - s.lastLoss.day <= 7 ? s.lastLoss : null;
      if (L0) L0.reported = true;
      var cs = { no: 'LAG/' + (100 + c.length * 37 + day(s) % 97) + '/' + (2026 + Math.floor(day(s) / 336)), what: L0 ? L0.what : 'A complaint about a neighbour', amt: L0 ? L0.amt : 0, day: day(s), status: 'open', mob: false, checks: 0 };
      c.push(cs); if (c.length > 12) c.shift();
      log(s, '🚓 Case ' + cs.no + ' opened: ' + cs.what + '.', 'story');
      return 'Statement taken. Case ' + cs.no + ': ' + cs.what + '. An IPO will investigate. Check back in a few days.';
    },
    casecheck: function (s) {
      var cs = openCase(s), age = day(s) - cs.day; cs.checks++;
      if (age >= 14) { cs.status = 'cold'; return 'Case ' + cs.no + ' has gone cold. "These things take time," the IPO says, and closes the file.'; }
      if (age < 3) return '"Investigation is ongoing." Come back in ' + (3 - age) + ' day' + (3 - age > 1 ? 's' : '') + '.';
      if (rand(s) < (cs.mob ? 0.4 : 0.2)) {
        cs.status = 'solved';
        if (cs.amt) { var back = Math.min(price(s, 20000), Math.round(cs.amt / 2 / 50) * 50); if (back > 0) earn(s, back, 'Recovered by the police (case ' + cs.no + ')'); log(s, '🚓 Case ' + cs.no + ' solved. They recovered ' + naira(back) + '.', 'good'); return 'They caught him! You got ' + naira(back) + ' back. The rest is "exhibit".'; }
        log(s, '🚓 Case ' + cs.no + ' settled at the station.', 'good'); return 'Both sides were called in and it was settled at the station.';
      }
      return '"We have a lead." The case is still open.';
    },
    // The casino (rules 19): every game pays back less than it takes on average, and each is once a day.
    slots: function (s) {
      var x = rand(s), w = x < 0.002 ? price(s, 500000) : x < 0.03 ? price(s, 50000) : x < 0.15 ? price(s, 10000) : 0;
      if (w) { earn(s, w, 'Casino winnings: slots'); return w >= price(s, 500000) ? '🎰 JACKPOT! ' + naira(w) + '! Bells, lights and a crowd round your machine.' : '🎰 Three in a row: ' + naira(w) + '.'; }
      return '🎰 Cherry, bell, lemon. Nothing.';
    },
    roulette: function (s) { var n = Math.floor(rand(s) * 37), red = n > 0 && [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].indexOf(n) >= 0; if (red) { var w = price(s, 40000); earn(s, w, 'Casino winnings: roulette'); return '🔴 ' + n + ' red! You doubled up: ' + naira(w) + ' back.'; } return (n === 0 ? '🟢 Zero. ' : '⚫ ' + n + ' black. ') + 'The croupier sweeps your chips away.'; },
    blackjack: function (s) { var x = rand(s); if (x < 0.42) { var w = price(s, 40000); earn(s, w, 'Casino winnings: blackjack'); return '🃏 Twenty-one beats the dealer\'s nineteen. ' + naira(w) + ' back.'; } if (x < 0.5) { var b = price(s, 20000); earn(s, b, 'Casino: blackjack push'); return '🃏 A push: you both have 18. Your stake back.'; } return '🃏 Bust on 23. The dealer takes it.'; },
    highroller: function (s) { if (rand(s) < 0.47) { var w = price(s, 4000000); earn(s, w, 'Casino winnings: high-roller table'); log(s, '🎰 You won ' + naira(w) + ' at the high-roller table.', 'good'); return '💎 The ball lands on your number. ' + naira(w) + '!'; } return '💎 One spin, ₦2m gone. The host offers you a free drink.'; },
    bottle: function (s) { return '🍾 The bottle came out with sparklers, a parade of bottle girls and the DJ calling your name.' + glamBonus(s); },
    vip: function (s) { return '🛋️ Your own booth, your own bottles, your own security. The whole room looked over.' + glamBonus(s); },
    rain: function (s) { s.stats.rained = (s.stats.rained || 0) + 1; return '💸 You made it rain. ₦1000 notes everywhere, and the hype man would not stop shouting your name.' + glamBonus(s); },
    shutdown: function (s) { s.shutdownWeek = week(s); s.stats.shutdowns = (s.stats.shutdowns || 0) + 1; log(s, '👑 You shut down the club. Everybody there was your guest tonight.', 'story'); return '👑 YOU SHUT DOWN THE CLUB! Doors locked, the bar open for everybody, your name on every screen.'; },
    mobilise: function (s) { openCase(s).mob = true; return 'The IPO took the "fuel money". The case should move faster now.'; },
    accredit: function (s) { s.accredited = week(s); s.stats.accredited = (s.stats.accredited || 0) + 1; return 'Your card was scanned and your thumb inked. On election weekend, your ballot is at this polling unit.'; },
    // The hospital doctor (rules 19): with malaria you get a prescription and a drip, so the fever breaks a day sooner than with the chemist.
    doctor: function (s) {
      if (s.sick && !s.sick.drugs) { s.sick.drugs = true; s.sick.cure = day(s) + 1; return '🩺 Malaria, the doctor confirmed. A drip, a prescription, and rest: the fever should break tomorrow morning.'; }
      if (s.sick) return '🩺 "Keep taking the drugs and rest." You will be fine.';
      return '🩺 Blood pressure fine, blood test fine. "Reduce stress, drink water." Easier said than done in Lagos.';
    },
    compete: function (s, a) {
      var C = a.compete, score = skillLevel(s, C.skill) * 8 + rand(s) * 60;
      if (s.rules >= 16) dayBump(s, 'c:' + a.id);
      if (score >= 50) { var prize = price(s, C.prize); earn(s, prize, 'Prize: ' + C.name); s.stats.wins = (s.stats.wins || 0) + 1; return '🏆 You won the ' + C.name + ': ' + naira(prize) + '!'; }
      return 'You lost the ' + C.name + '. Train more and come back.';
    },
    appearance: function (s) {
      var c = s.creator, fee = Math.min(price(s, 400000), roundTo(price(s, c.followers * 1.5), 1000));
      c.appearWeek = week(s);
      earn(s, fee, 'Event appearance fee');
      return 'You walked in, waved, took 200 selfies and hyped the DJ. The promoter paid ' + naira(fee) + '.';
    },
    glam: function (s) {
      s.glamUntil = s.t + 24 * 60;
      return 'Hair laid, face beat, nails done. You are "outside" ready for the next 24 hours: your next night out or owambe will hit different.';
    },
    club: function (s) {
      if (rand(s) < 0.06) {
        var lost = Math.min(s.cash, price(s, 20000));
        if (lost) { post(s, 'cash', -lost, 'Phone and wallet snatched'); noteLoss(s, lost, 'Wallet snatched outside a club'); }
        return 'Someone snatched your wallet outside the club.';
      }
      return 'Great night.' + glamBonus(s) + dressBonus(s, 'club');
    },
    content: function (s) {
      var chance = 0.03 + skillLevel(s, 'charisma') * 0.01, viral = false, msg;
      if (week(s) !== s.viralWeek && rand(s) < chance) {
        s.viralWeek = week(s);
        var pay2 = price(s, roundTo(15000 + rand(s) * 35000, 1000)) * (1 + Math.floor(skillLevel(s, 'charisma') / 3));
        earn(s, pay2, 'Brand deal from viral post');
        applyFx(s, { social: 20, fun: 10 });
        unlock(s, 'viral');
        viral = true;
        msg = 'Your video went viral. A brand paid ' + naira(pay2) + '.';
      }
      // Followers: no money and no rng draw, so older lives replay unchanged.
      var got = followerGain(s, viral);
      if (!s.creator) s.creator = { followers: 0, posts: 0, lastPost: -1 };
      s.creator.followers += got; s.creator.posts++; s.creator.lastPost = day(s);
      return (msg || 'Posted. A few hundred views.') + ' +' + nOf(got, 'followers', got.toLocaleString('en')) + ' (' + s.creator.followers.toLocaleString('en') + ').';
    },
    npc: function (s, a) {
      var gain = 5 + skillLevel(s, 'charisma');
      befriend(s, a.npc, gain);
      return 'You and ' + D.NPCS[a.npc].name + ' are closer (' + s.friends[a.npc].lvl + '/100).';
    }
  };

  function befriend(s, k, gain) {
    var f = s.friends[k];
    f.lvl = Math.min(100, f.lvl + gain);
    f.seen = day(s);
    if (f.lvl >= 80) unlock(s, 'connected');
  }

  /* ---------- work ---------- */

  function jobEligibility(s, cid) {
    var c = D.CAREERS[cid];
    if (!c || !districtOpen(s, c.district) || (c.rules && !(s.rules >= c.rules)) || (s.rules >= 42 ? visitBar(s, c.district) : visitOnly(c.district))) return { ok: false, reason: c && c.rules && s.rules >= c.rules ? 'Only for people who live in ' + D.CITIES[districtCity(c.district)].name : 'No such job' };
    var connect = connectFor(s, cid);
    if (s.job && s.job.id === cid) return { ok: false, reason: 'This is your job' };
    if (skillLevel(s, c.skill) < c.req[0] && !connect && !qualFor(s, cid)) return { ok: false, reason: 'Needs ' + D.SKILLS[c.skill] + ' ' + c.req[0] + (s.rules >= 42 ? ', a connect or a qualification (Phone → Courses)' : ' or a connect') };
    if (c.degree && !s.edu.degree && !connect) return { ok: false, reason: 'Needs a degree or a connect' };
    if (s.loc !== c.district) return { ok: false, reason: 'Apply in person at ' + D.DISTRICTS[c.district].name };
    return { ok: true, connect: connect };
  }

  /* ---------- job interviews (rules 13) ---------- */
  // Questions come from the seed and the day (no random draw); the engine marks the answers.
  function needsInterview(s, cid) { return s.rules >= 13 && !!D.INTERVIEWS[cid] && !connectFor(s, cid); }
  function interviewPicks(s, cid) {
    var bank = D.INTERVIEWS[cid], out = [], h = parseInt(fnv(s.seed + ':iv:' + cid + ':' + day(s)), 16);
    for (var k = 0; out.length < 3 && k < 12; k++) { var j = (h + k * 5) % bank.length; if (out.indexOf(j) < 0) out.push(j); h = Math.floor(h / 7); }
    for (var x = 0; out.length < 3; x++) if (out.indexOf(x) < 0) out.push(x);
    return out;
  }
  // Options are rotated per question and day, so the right answer is not always first.
  function ivRot(s, cid, j) { return parseInt(fnv(s.seed + ':ivo:' + cid + ':' + day(s) + ':' + j), 16) % 3; }
  // Rules 44: the promotion exam. Three of the field's questions, options turned by a hash so the right one moves.
  function promoPicks(s) { var e = s.job.exam, bank = D.PROMO_EXAM[D.CAREERS[s.job.id].skill] || [], h = parseInt(fnv(s.seed + ':px:' + s.job.id + ':' + e.lvl + ':' + e.tries), 16), skip = h % bank.length; return bank.map(function (q, i) { return i; }).filter(function (i) { return i !== skip; }).slice(0, 3); }
  function promoRot(s, j) { return parseInt(fnv(s.seed + ':pxr:' + s.job.id + ':' + s.job.exam.tries + ':' + j), 16) % 3; }
  function promoQuestions(s) {
    if (!s.job || !s.job.exam) return [];
    var bank = D.PROMO_EXAM[D.CAREERS[s.job.id].skill] || [];
    return promoPicks(s).map(function (j) { var q = bank[j], r = promoRot(s, j); return { q: q[0], opts: [0, 1, 2].map(function (k) { return q[1][(k + r) % 3]; }) }; });
  }
  function promoBlock(s) { if (!s.job || !s.job.exam) return 'No promotion exam waiting'; if (s.job.exam.next > day(s)) return 'You can resit in ' + (s.job.exam.next - day(s)) + ' day' + (s.job.exam.next - day(s) === 1 ? '' : 's'); if (s.pending.length) return 'Decide on the open event first'; return ''; }
  function promoExam(s, answers) {
    var why = promoBlock(s); if (why) return fail(why + '.');
    var c = D.CAREERS[s.job.id], bank = D.PROMO_EXAM[c.skill] || [], picks = promoPicks(s), right = 0;
    picks.forEach(function (j, i) { var r = promoRot(s, j), a = Array.isArray(answers) ? answers[i] | 0 : -1; if (a >= 0 && a < 3 && (a + r) % 3 === bank[j][2]) right++; });
    advance(s, 60);
    if (right >= 2) {
      s.job.level = s.job.exam.lvl; s.job.shifts = 0; s.job.perfSum = 0; delete s.job.exam;
      unlock(s, 'promoted'); if (s.job.level === 4) unlock(s, 'top');
      log(s, '📋 Passed the promotion exam (' + right + ' of 3). Promoted to ' + c.titles[s.job.level] + '!', 'good');
      return finish(s, ok('Passed ' + right + ' of 3. Promoted to ' + c.titles[s.job.level] + '!'));
    }
    s.job.exam.tries++; s.job.exam.next = day(s) + 3;
    log(s, '📋 Promotion exam: ' + right + ' of 3. Not this time; you can resit in 3 days.', 'bad');
    return finish(s, ok('You got ' + right + ' of 3. You need 2. Resit in 3 days.'));
  }
  // Rules 44: campus life this week, from the calendar (no dice), for anyone on a degree course.
  var CAMPUS_ROLL = [null, null, 'strike', 'exams', 'party', 'election'];
  function nigeriaDistrict(d) { var c = districtCity(d); return c === 'lagos' || c === 'abuja' || c === 'ph'; }
  function campusWeek(s) {
    if (!(s.rules >= 44) || !s.study) return null;
    var deg = Object.keys(s.study).filter(function (k) { return D.STUDY[k] && D.STUDY[k].kind === 'degree'; })[0]; if (!deg) return null;
    var k = CAMPUS_ROLL[parseInt(fnv(s.seed + ':campus:' + week(s)), 16) % CAMPUS_ROLL.length]; if (!k) return null;
    if (k === 'strike' && !nigeriaDistrict(D.STUDY[deg].district)) k = 'exams';
    return { kind: k, course: deg, district: D.STUDY[deg].district, ev: D.CAMPUS_EVENTS[k] };
  }
  function campusActions(s) {
    var cw = campusWeek(s); if (!cw || s.loc !== cw.district) return [];
    if (cw.kind === 'party') return [{ id: 'campus_party', label: '🎉 Campus send-forth party', mins: 180, cost: 2000, fx: { fun: 26, social: 16, energy: -12, stress: -8 }, once: true, minRules: 44, when: { from: 18, to: 24 } }];
    if (cw.kind === 'election') return [{ id: 'campus_vote', label: '🗳️ Vote in the student union election and stay for the debate', mins: 120, fx: { social: 12, fun: 8 }, xp: { charisma: 1 }, once: true, minRules: 44, when: { from: 10, to: 18 } }];
    return [];
  }
  function interviewQuestions(s, cid) {
    if (!D.INTERVIEWS[cid]) return [];
    return interviewPicks(s, cid).map(function (j) { var q = D.INTERVIEWS[cid][j], r = ivRot(s, cid, j); return { q: q[0], opts: [0, 1, 2].map(function (k) { return q[1][(k + r) % 3]; }) }; });
  }
  function interviewBlock(s, cid) {
    if (!needsInterview(s, cid)) return 'No interview needed for this job';
    var e = jobEligibility(s, cid); if (!e.ok) return e.reason;
    if ((s.interviews[cid] || -1) > day(s)) return 'They said they will call you. Try again in ' + (s.interviews[cid] - day(s)) + ' day' + (s.interviews[cid] - day(s) === 1 ? '' : 's');
    var c = D.CAREERS[cid], h = hour(s); if (h < c.start || h >= Math.min(c.end, 17)) return 'Interviews are held during office hours';
    return busyBlock(s);
  }
  function interviewJob(s, cid, a0, a1, a2) {
    var why = interviewBlock(s, cid); if (why) return fail(why + '.');
    var ans = [a0, a1, a2].map(function (v) { return Math.floor(v); });
    if (ans.some(function (v) { return !(v >= 0 && v <= 2); })) return fail('Answer all three questions.');
    var picks = interviewPicks(s, cid), right = 0;
    picks.forEach(function (j, i) { if (D.INTERVIEWS[cid][j][2] === (ans[i] + ivRot(s, cid, j)) % 3) right++; });
    var need = skillLevel(s, 'charisma') >= 4 ? 1 : 2; // confidence carries a weak answer
    s.alerts = [];
    advance(s, 60); applyFx(s, { stress: 8, energy: -5 });
    s.stats.interviews = (s.stats.interviews || 0) + 1;
    if (right >= need) { log(s, '🎤 Interview at ' + D.CAREERS[cid].name + ': ' + right + ' of 3. You got the job!', 'good'); return applyJob(s, cid, true); }
    s.interviews[cid] = day(s) + 3;
    log(s, '🎤 Interview at ' + D.CAREERS[cid].name + ': ' + right + ' of 3. "We will get back to you."', 'bad');
    return finish(s, ok('🎤 ' + right + ' of 3. "Thank you for coming. We will get back to you." Try again in 3 days.'));
  }

  function connectFor(s, cid) {
    var keys = Object.keys(D.NPCS);
    for (var i = 0; i < keys.length; i++) {
      if (D.NPCS[keys[i]].career === cid && s.friends[keys[i]].lvl >= 60) return keys[i];
    }
    return null;
  }

  function applyJob(s, cid, force) {
    var e = jobEligibility(s, cid);
    if (!e.ok && !force) return fail(e.reason);
    if (!force && needsInterview(s, cid)) { var nf = fail('This job needs an interview: three questions in the panel above.'); nf.interview = cid; return nf; }
    var c = D.CAREERS[cid];
    if (s.job) { log(s, 'You resigned as ' + D.CAREERS[s.job.id].titles[s.job.level] + '.', 'info'); endJob(s, 'resigned'); }
    var keep = s.rules >= 16 && s.jobMarks ? s.jobMarks : null;
    s.job = { id: cid, level: 0, shifts: 0, perfSum: 0, missed: keep && keep.d >= day(s) - 14 ? keep.missed : 0, lastShift: keep ? keep.lastShift : -1, since: s.t };
    var qf = qualFor(s, cid); if (qf && c.titles.length > 1) s.job.level = 1; // rules 42: your qualification starts you one rank up
    var via = (e.connect ? ' ' + D.NPCS[e.connect].name + ' put in a word for you.' : '') + (qf ? ' Your ' + D.STUDY[qf].name + ' starts you as ' + c.titles[1] + '.' : '');
    log(s, 'Hired: ' + c.titles[s.job.level] + ' (' + c.name + ').' + via, 'good');
    return finish(s, ok('You start as ' + c.titles[s.job.level] + '. Shifts ' + String(c.start).padStart(2, '0') + ':00–' + String(c.end).padStart(2, '0') + ':00, ' + c.days.map(function (d) { return D.DAYS[d]; }).join(' ') + '.'));
  }

  // The CV keeps past jobs (state only, never money, so it changes no seal).
  function endJob(s, why) {
    if (!s.job) return;
    if (s.rules >= 16) s.jobMarks = { lastShift: s.job.lastShift, missed: s.job.missed || 0, d: day(s) }; // rules 16: re-applying can't wipe these
    (s.jobHistory = s.jobHistory || []).push({ id: s.job.id, level: s.job.level, shifts: s.job.shifts, from: s.job.since, to: s.t, why: why });
    if (s.jobHistory.length > 30) s.jobHistory.shift();
    s.job = null;
  }
  // A CV from the game's own records: work, education, skills and record. Nothing typed by anyone.
  function cv(s) {
    var work = [];
    if (s.job) { var c = D.CAREERS[s.job.id]; work.push({ id: s.job.id, level: s.job.level, title: c.titles[s.job.level], org: c.name, icon: c.icon || '💼', from: s.job.since, to: null, shifts: s.job.shifts, current: true }); }
    (s.jobHistory || []).slice().reverse().forEach(function (j) { var c = D.CAREERS[j.id]; if (c) work.push({ id: j.id, level: j.level, title: c.titles[j.level] || c.titles[0], org: c.name, icon: c.icon || '💼', from: j.from, to: j.to, shifts: j.shifts, why: j.why }); });
    var edu = [];
    var qd = Object.keys(s.quals || {}).filter(function (q) { return D.STUDY[q]; });
    qd.forEach(function (q) { var P = D.STUDY[q]; edu.push({ code: 'q:' + q, icon: D.STUDY_KINDS[P.kind].icon, title: P.name + ', ' + P.where }); });
    Object.keys(s.short || {}).forEach(function (id) { var C = D.SHORT_COURSES[id]; if (C && s.short[id].n >= C.lessons.length) edu.push({ code: 'sc:' + id, icon: '📜', title: C.name + ' short course, UNILAG' }); });
    Object.keys(s.study || {}).forEach(function (q) { var P = D.STUDY[q]; if (P) edu.push({ code: 'qs:' + q, icon: '📚', title: 'Studying ' + P.name + ', ' + P.where, note: s.study[q].n + ' of ' + P.classes + ' done' }); });
    var ownDegree = s.edu.lectures >= 30 || (s.heir && s.heir.school === 'intl') || !qd.some(function (q) { return D.STUDY[q].kind === 'degree'; });
    if (s.edu.degree && ownDegree) edu.push({ code: 'degree', icon: '🎓', title: s.heir && s.heir.school === 'intl' ? 'International school diploma (counts as a degree)' : 'Degree, University of Lagos' });
    else if (s.edu.enrolled) edu.push({ code: 'studying', icon: '📚', title: 'Studying at the University of Lagos', note: s.edu.lectures + ' lectures so far' });
    if (s.nysc && s.nysc.stage === 'done') edu.push({ code: 'nysc', icon: '🎖️', title: 'NYSC service year completed' });
    else if (s.nysc) edu.push({ code: 'serving', icon: '🎖️', title: 'Serving NYSC' });
    if (s.edu.ieltsPassed) edu.push({ code: 'ielts', icon: '🇬🇧', title: 'IELTS: passed' });
    var skills = Object.keys(s.skills).map(function (k) { return { id: k, name: D.SKILLS[k], level: skillLevel(s, k) }; }).filter(function (k) { return k.level > 0; }).sort(function (a, b) { return b.level - a.level; }).slice(0, 4);
    return { name: s.name, weeks: week(s) + 1, work: work, edu: edu, skills: skills, traits: s.traits || [], record: { clean: true }, achievements: Object.keys(s.ach || {}).length };
  }
  function quitJob(s) {
    if (!s.job) return fail('You have no job.');
    log(s, 'You resigned as ' + D.CAREERS[s.job.id].titles[s.job.level] + '.', 'info');
    endJob(s, 'resigned');
    return ok('You resigned.');
  }

  function workShift(s, a) {
    var c = D.CAREERS[s.job.id];
    var perf = performance(s);
    if ((s.job.id === 'bank' || s.job.id === 'tech') && outfitTags(s).office) perf = Math.min(1.2, perf * 1.06); // dressed for the office
    if (s.rules >= 48 && shortCert(s, c.skill)) perf = Math.min(1.3, perf * 1.15); // rules 48: a short course in this skill
    var late = a.late;
    // Mark the shift before advancing: a shift ending at midnight must not
    // count as missed by the midnight check it crosses.
    s.job.lastShift = day(s);
    advance(s, a.mins);
    applyFx(s, { energy: -12, hygiene: -10, stress: 6, fun: -5 });
    var got = shiftPay(s, late, perf);
    // Cooperative loan repayments come straight out of wages.
    var coop = s.loans.filter(function (l) { return l.kind === 'coop' && l.bal > 0; })[0];
    var deduct = coop ? Math.min(coop.bal, roundTo(got * 0.25, 50)) : 0;
    var avg0 = s.job.shifts ? s.job.perfSum / s.job.shifts : null;
    var paidW = earn(s, got, 'Shift pay: ' + c.titles[s.job.level]);
    var tax = payeTax(s, got);
    if (tax) post(s, 'cash', -tax, 'PAYE income tax');
    if (deduct) { pay(s, deduct, 'Cooperative deduction'); coop.bal -= deduct; }
    addXp(s, (function () { var x = {}; x[c.skill] = 4 + s.job.level; return x; })());
    s.job.shifts++;
    s.job.perfSum += perf;
    s.job.missed = 0;
    s.stats.shifts++;
    if (!late) s.stats.onTime++;
    unlock(s, 'first_pay');
    if (s.stats.onTime >= 10) unlock(s, 'punctual');
    var msg = (late ? 'You were late, so 30% was docked. ' : '') + 'Earned ' + naira(s.rules >= 48 ? paidW : got) + (deduct ? ' (' + naira(deduct) + ' went to the cooperative)' : '') + '.';
    var promo = checkPromotion(s);
    if (promo) msg += ' ' + promo;
    // Rules 48: one shift in three brings a workplace moment: a risky call that leans on your skill, or the safe bet.
    var task = false;
    if (s.rules >= 48 && !s.pending.length && rand(s) < 0.34) {
      var DL = D.WORK_DILEMMAS[c.skill] || D.WORK_DILEMMAS.hustle, dl = DL[Math.floor(rand(s) * DL.length)];
      queue(s, { id: 'workdilemma', icon: dl.icon, title: dl.title, text: dl.text, options: [dl.risky, dl.safe], subs: ['Risky · ' + D.SKILLS[c.skill], 'Safe bet'], skill: c.skill }); task = true;
    }
    // A promotion just reset the counts (0 shifts at the new rank): show this shift's own score, with no change.
    var fresh = !s.job.shifts, avg1 = fresh ? perf : s.job.perfSum / s.job.shifts; if (fresh) avg0 = null;
    return finish(s, ok(msg, s.rules >= 48 ? { shift: { earned: paidW - (tax || 0) - (deduct || 0), perf: Math.round(avg1 * 100), delta: avg0 == null ? null : Math.round((avg1 - avg0) * 100), task: task, title: c.titles[s.job.level], org: c.name, promo: promo || null } } : null));
  }

  function promotionNeeds(s) {
    var c = D.CAREERS[s.job.id], L = s.job.level;
    if (L >= 4) return null;
    var shiftsNeeded = 4 + 2 * L - (connectFor(s, s.job.id) && s.friends[connectFor(s, s.job.id)].lvl >= 80 ? 2 : 0);
    if (s.rules >= 8) shiftsNeeded = Math.ceil(shiftsNeeded * 1.3);
    return { shifts: shiftsNeeded, skill: c.req[L + 1], skillName: D.SKILLS[c.skill], perf: 0.55 };
  }

  function checkPromotion(s) {
    var need = promotionNeeds(s);
    if (!need) return null;
    var c = D.CAREERS[s.job.id];
    var avg = s.job.perfSum / s.job.shifts;
    if (s.job.shifts >= need.shifts && skillLevel(s, c.skill) >= need.skill && avg >= need.perf) {
      // Rules 44: the top two ranks need the promotion exam first.
      if (s.rules >= 44 && s.job.level + 1 >= 3) {
        if (s.job.exam) return null;
        s.job.exam = { lvl: s.job.level + 1, next: day(s), tries: 0 };
        log(s, '📋 You are up for promotion to ' + c.titles[s.job.level + 1] + '. Sit the promotion exam (Phone → Careers).', 'good');
        return 'Up for promotion: sit the promotion exam (Phone → Careers).';
      }
      s.job.level++;
      s.job.shifts = 0; s.job.perfSum = 0;
      unlock(s, 'promoted');
      if (s.job.level === 4) unlock(s, 'top');
      log(s, 'Promoted to ' + c.titles[s.job.level] + '!', 'good');
      return 'Promoted to ' + c.titles[s.job.level] + '!';
    }
    return null;
  }

  /* ---------- travel ---------- */

  /* ---------- cities ---------- */
  // A city added in a later rules version (Accra, rules 22) is closed to older lives: no trips, homes, jobs or shops there.
  // Rules 42: a start home in another city for this origin, or null. Returns the city.
  // Rules 49: opening money by origin and city, in naira (the game's unit), and the line that goes with it.
  function startCashFor(origin, city) {
    var loc = D.LOCAL && D.LOCAL[city], local = D.START_LOCAL[city] || D.START_LOCAL.lagos;
    return Math.round(local * (D.START_MULT[origin] || 1) * (loc ? loc.rate : 1));
  }
  function originText(origin, city) {
    var O = D.ORIGINS[origin]; if (!O || !D.START_MULT[origin]) return O ? O.text : '';
    var loc = (D.LOCAL && D.LOCAL[city]) || { sym: '₦', rate: 1 }, amt = (D.START_LOCAL[city] || D.START_LOCAL.lagos) * D.START_MULT[origin];
    var money = loc.sym + Math.round(amt).toLocaleString('en-US'), A = D.START_ABROAD[city];
    var home = A ? D.HOMES[A.homes[origin]] : D.HOMES[O.home], where = home ? 'a ' + home.name.charAt(0).toLowerCase() + home.name.slice(1) : 'a room';
    var tail = { lapo: 'A microfinance officer has your number.', mid: 'Your parents scraped it together. Make it count.', nepo: 'Daddy also sends ' + naira(O.allowance || 0) + ' a week. For now.' }[origin];
    return 'You start with ' + money + ' and ' + where + '. ' + tail;
  }
  function startAbroad(origin, home) {
    var A = D.START_ABROAD || {}, hit = null;
    Object.keys(A).forEach(function (c) { if (A[c].homes[origin] === home) hit = c; });
    return hit;
  }
  // Rules 42: a visit-only city is closed to you for homes, jobs and businesses unless you live there.
  function visitBar(s, d) { return visitOnly(d) && !(s.residence && s.residence === districtCity(d)); }
  function cityOpen(s, city) { var C = D.CITIES[city]; return !!C && (!C.rules || s.rules >= C.rules); }
  function visitOnly(d) { var C = D.CITIES[districtCity(d)]; return !!(C && C.visit); }
  // Rules 23: the UK visitor visa. Ready after a wait, good for a set number of days.
  // Rules 26: a visa per visit-only city (London's UK visa, Dubai's UAE visa). London is the default, as in rules 23.
  function visaOf(city) { return (D.VISAS && D.VISAS[city]) || D.UK_VISA; }
  function visaState(s, city) { if (s.residence && s.residence === (city || 'ldn')) return { status: 'valid', ready: 0, until: 1e9, resident: true }; var v = s.visa && s.visa[city || 'ldn']; if (!v) return { status: 'none' }; var d = day(s); return d < v.ready ? { status: 'pending', ready: v.ready, until: v.until } : d <= v.until ? { status: 'valid', ready: v.ready, until: v.until } : { status: 'expired', until: v.until }; }
  // Rules 24: you must land in London with a day of visa left, or you would arrive already overstaying.
  function visaLasts(s, mins, city) { if (s.residence && s.residence === (city || 'ldn')) return true; var v = s.visa && s.visa[city || 'ldn']; return !(s.rules >= 24) || (!!v && Math.floor((s.t + mins) / 1440) <= v.until); }
  function visaQuote(s, city) {
    city = city || 'ldn';
    var V = visaOf(city), st = visaState(s, city), q = { city: city, name: V.name || 'UK visitor visa', fee: price(s, V.fee), funds: price(s, V.funds), wait: V.wait, days: V.days, state: st };
    if (!cityOpen(s, city) || !D.CITIES[city].visit) q.disabled = 'Not open in this life';
    else if (s.challenge) q.disabled = 'No trips abroad in Weekly Lagos';
    else if (st.status === 'pending') q.disabled = 'Your visa is being processed';
    else if (st.status === 'valid') q.disabled = 'You already have a visa';
    else if (s.cash + s.bank < q.funds + q.fee) q.disabled = 'Proof of funds: you need ' + naira(q.funds) + ' in cash and bank, plus the fee';
    else if (!canAfford(s, q.fee)) q.disabled = 'The fee is ' + naira(q.fee);
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    return q;
  }
  function applyVisa(s, city) {
    city = city || 'ldn'; if (city !== 'ldn' && !(s.rules >= 26)) return fail('Not open in this life.');
    var q = visaQuote(s, city); if (q.disabled) return fail(q.disabled + '.');
    s.alerts = [];
    if (!pay(s, q.fee, city === 'ldn' ? 'UK visitor visa fee' : q.name + ' fee')) return fail('Not enough money.');
    s.visa = s.visa || {}; s.visa[city] = { ready: day(s) + q.wait, until: day(s) + q.wait + q.days };
    advance(s, 120);
    if (city === 'ldn') {
      log(s, '🇬🇧 Visa application in: biometrics done. Ready in ' + q.wait + ' days, good for ' + q.days + ' days after that.', 'info');
      return finish(s, ok('Applied. Your UK visa is ready in ' + q.wait + ' days.'));
    }
    log(s, '🛂 ' + q.name + ' application in. Ready in ' + q.wait + ' days, good for ' + q.days + ' days after that.', 'info');
    return finish(s, ok('Applied. Your ' + q.name + ' is ready in ' + q.wait + ' days.'));
  }
  function districtOpen(s, d) { return cityOpen(s, districtCity(d)); }
  function districtCity(k) { return (D.DISTRICTS[k] && D.DISTRICTS[k].city) || 'lagos'; }
  function cityOf(s) { return districtCity(s.loc); }
  function ghana(city) { return !!D.CITIES[city] && D.CITIES[city].country === 'Ghana'; }
  function intercityOptions(s, city) {
    var here = cityOf(s), C = D.CITIES[city];
    if (!C || !cityOpen(s, city)) return [];
    if (city === here) return [];
    var jet = (s.vehicles || []).some(function (v) { return D.VEHICLES[v.id].kind === 'jet'; });
    var F = D.INTERCITY.flight, B = D.INTERCITY.bus, from = D.CITIES[here], h = hour(s);
    // A long-haul trip: London (rules 23) or, in rules 26, any visit-only city. The far end sets the fare and time.
    var far = city === 'ldn' || here === 'ldn' || (s.rules >= 26 && (!!C.visit || !!D.CITIES[here].visit)), UV = visaOf(C.visit ? city : here);
    var fl = { mode: 'flight', name: jet ? 'Your private jet' : F.name, mins: jet ? (far ? 480 : 120) : far ? UV.mins : F.mins, cost: jet ? 0 : price(s, far ? UV.fare : F.fare), from: from.airport, to: C.airport };
    var bus = { mode: 'bus', name: B.name, mins: B.mins[here + '-' + city], cost: price(s, B.fare), from: from.park, to: C.park };
    if (far && s.rules >= 29 && (C.noAir || from.noAir)) return []; // rules 29: no long-haul flights from a city with no airport (Cape Coast)
    // Rules 50: from anywhere in the city, the cab to the airport or coach park is added to the trip, as Departures does.
    var cabTo = function (o) { if (!(s.rules >= 50) || s.loc === o.from) return; var cb = cabLeg(s, o.from); if (cb) { o.cab = cb.cost; o.cost += cb.cost; o.mins += cb.mins; o.fromHere = true; } };
    cabTo(fl); cabTo(bus);
    if (far) { if (city === 'ldn' && visaState(s).status !== 'valid') fl.disabled = 'You need a valid UK visa (Phone → Travel)'; else if (city === 'ldn' && !visaLasts(s, fl.mins)) fl.disabled = 'Your UK visa runs out before you land';
      else if (city !== 'ldn' && C.visit && visaState(s, city).status !== 'valid') fl.disabled = 'You need a valid ' + UV.name + ' (Phone → Travel)'; else if (city !== 'ldn' && C.visit && !visaLasts(s, fl.mins, city)) fl.disabled = 'Your ' + UV.name + ' runs out before you land'; return [fl].map(function (o) { if (!o.disabled) { if (s.loc !== o.from && !o.fromHere) o.disabled = 'Leaves from ' + D.DISTRICTS[o.from].name; else if (s.pending.length) o.disabled = 'Decide on the open event first'; else if (o.cost && !canAfford(s, o.cost)) o.disabled = 'Fare is ' + naira(o.cost); } return o; }); }
    var legs = C.noAir || from.noAir ? [bus] : [fl, bus]; // rules 28: Cape Coast has no airport, coaches only
    if (s.rules >= 60 && ((here === 'lagos' && city === 'ibadan') || (here === 'ibadan' && city === 'lagos'))) { var tr = { mode: 'train', name: 'Standard-gauge train', mins: 165, cost: price(s, 6000), from: here === 'lagos' ? 'yaba' : 'ib_ui', to: here === 'lagos' ? 'ib_ui' : 'yaba' }; cabTo(tr); legs = legs.concat([tr]);
      if (s.rules >= 62) { var t1 = { mode: 'train1', name: 'Standard-gauge train, first class', mins: 165, cost: price(s, 15000), from: tr.from, to: tr.to }; cabTo(t1); legs = legs.concat([t1]); } }
    legs.forEach(function (o) {
      if (s.loc !== o.from && !o.fromHere) o.disabled = 'Leaves from ' + D.DISTRICTS[o.from].name;
      else if (o.mode === 'bus' && (h >= 20 || h < 5)) o.disabled = 'No night buses: the roads are not safe after dark';
      else if ((o.mode === 'train' || o.mode === 'train1') && !(h === 7 || h === 15)) o.disabled = 'Trains leave at 8:00 and 16:00 (board from 7:00 and 15:00)';
      else if (s.pending.length) o.disabled = 'Decide on the open event first';
      else if (s.over) o.disabled = 'This Weekly Lagos is over';
      else if (o.cost && !canAfford(s, o.cost)) o.disabled = 'Fare is ' + naira(o.cost);
    });
    return legs;
  }
  function intercity(s, city, mode) {
    var o = intercityOptions(s, city).filter(function (x) { return x.mode === mode; })[0];
    if (!o) return fail(D.CITIES[city] ? 'You are already in ' + D.CITIES[city].name + '.' : 'Unknown city.');
    if (o.disabled) return fail(o.disabled);
    s.alerts = [];
    if (o.cost && !pay(s, o.cost, o.name + ' to ' + D.CITIES[city].name)) return fail('Not enough for the fare.');
    var mins = o.mins, msg;
    if (mode === 'bus') {
      var r = rand(s);
      if (r < 0.15) { mins += 180; msg = 'A breakdown on the expressway added three hours.'; }
      else if (r < 0.25) { payPartial(s, price(s, 2000), 'Checkpoint "settlement"'); msg = 'Checkpoints all the way. You "settled" one of them.'; }
      // Rules 25: only a Nigeria–Ghana trip crosses the borders (Accra–Kumasi is domestic).
      if (s.rules >= 25 ? ghana(city) !== ghana(cityOf(s)) : city === 'accra' || cityOf(s) === 'accra') { payPartial(s, price(s, 3000), 'Border stamping fees (Seme and Aflao)'); msg = (msg ? msg + ' ' : '') + 'Four border posts: Seme, Kraké, Hilla-Condji and Aflao. Passport stamped at each.'; }
      // Rules 24: halfway, the coach stops at a roadside canteen, so a long trip no longer starves you.
      if (s.rules >= 24) {
        // Rules 25: rides over 12 hours (Lagos or Abuja to Kumasi) stop twice.
        var stops = s.rules >= 25 && mins > 720 ? 2 : 1, leg = Math.round(mins / (stops + 1) / 15) * 15, gone = 0;
        for (var st = 0; st < stops; st++) { advance(s, leg); gone += leg; payPartial(s, price(s, 800), 'Rest-stop rice on the road'); applyFx(s, s.rules >= 25 ? { hunger: 35, energy: 22, stress: -6 } : { hunger: 35 }); } // rules 25: and a doze between stops
        advance(s, mins - gone);
        applyFx(s, { energy: -18, hygiene: -25, stress: 12 });
        msg = (msg ? msg + ' ' : '') + 'Halfway, the coach stopped at a roadside canteen for rice and a cold drink.';
      } else {
        advance(s, mins);
        applyFx(s, { energy: -25, hygiene: -25, stress: 12, hunger: -20 });
      }
    } else if (mode === 'train' || mode === 'train1') {
      // Rules 60: on time, air-conditioned, with a snack trolley. No checkpoints and no breakdowns.
      // Rules 62: now and then a late start (signals at Abeokuta); first class brings a meal and a quiet carriage.
      var late = s.rules >= 62 && rand(s) < 0.12 ? 30 : 0;
      advance(s, mins + late);
      applyFx(s, mode === 'train1' ? { energy: 4, stress: -12, fun: 10, hunger: 25 } : { energy: -6, stress: -4, fun: 6 });
      msg = (mode === 'train1' ? 'First class: a wide seat, jollof and chicken from the trolley, and a quiet carriage.' : 'Air-conditioned and comfortable. You watched Ogun State roll past the window.') + (late ? ' The train waited 30 minutes for a signal at Abeokuta.' : ' Right on time.');
    } else {
      if (s.rules >= 24) s.transit = true; // already on the plane: the overstay check must not fly you home a second time
      advance(s, mins); delete s.transit;
      applyFx(s, { energy: -10, stress: 4 });
    }
    s.loc = o.to;
    s.stats.trips++;
    unlock(s, 'traveller');
    log(s, 'You arrived in ' + D.CITIES[city].name + ' (' + D.DISTRICTS[o.to].name + ').', 'good');
    return finish(s, ok('Welcome to ' + D.CITIES[city].name + '. ' + (msg || '')));
  }

  /* ---------- members-only waterfront clubs (new recorded calls jc and ca) ---------- */
  function clubMember(s, id) { var m = s.clubs && s.clubs[id]; return !!(m && m.until > s.t); }
  function clubQuote(s, id, via) {
    var C = D.CLUBS[id]; if (!C) return { disabled: 'No such club' };
    if (C.rules && !(s.rules >= C.rules)) return { disabled: 'Not open in this life' };
    var m = s.clubs && s.clubs[id], first = !(m && m.joined);
    var q = { club: id, via: via, fee: first ? price(s, C.join) : 0, weekly: price(s, C.weekly) };
    q.total = q.fee + q.weekly;
    var worthOk = netWorth(s) >= price(s, C.minWorth), referOk = statusPoints(s) >= C.referStatus || skillLevel(s, 'charisma') >= C.referCharisma;
    q.worthOk = worthOk; q.referOk = referOk;
    if (first && via === 'worth' && !worthOk) q.disabled = 'Net worth of ' + naira(price(s, C.minWorth)) + ' needed';
    else if (first && via === 'referral' && !referOk) q.disabled = 'No member will vouch for you yet: status ' + C.referStatus + '+ or Charisma level ' + C.referCharisma + '+';
    else if (first && via !== 'worth' && via !== 'referral') q.disabled = 'Pick how you get in';
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    else if (s.over) q.disabled = 'This Weekly Lagos is over';
    else if (!canAfford(s, q.total)) q.disabled = 'You need ' + naira(q.total);
    return q;
  }
  function joinClub(s, id, via) {
    var q = clubQuote(s, id, via);
    if (q.disabled) return fail(q.disabled);
    s.alerts = [];
    var C = D.CLUBS[id];
    if (!pay(s, q.total, (q.fee ? 'Joining fee and first week, ' : 'Weekly membership, ') + C.name)) return fail('Not enough money.');
    s.clubs = s.clubs || {};
    var m = s.clubs[id] || {};
    s.clubs[id] = { joined: true, via: m.via || via, until: Math.max(m.until || 0, s.t) + 7 * 1440 };
    unlock(s, 'members_club');
    log(s, (q.fee ? 'You are in: ' : 'Membership renewed: ') + C.name + '.', 'good');
    return finish(s, ok((q.fee ? 'Welcome to ' : 'Another week at ') + C.name + '.'));
  }
  function clubActOptions(s, id) {
    var C = D.CLUBS[id]; if (!C) return [];
    return C.acts.map(function (a) {
      var o = { id: a.id, label: a.label, mins: a.mins, cost: price(s, a.cost || 0), when: a.when };
      if (C.rules && !(s.rules >= C.rules)) o.disabled = 'Not open in this life';
      else if (!clubMember(s, id)) o.disabled = 'Members only';
      else if (a.golf === 'cup' && s.golfCupWeek === week(s)) o.disabled = 'One Club Cup a week';
      else if (s.loc !== C.district) o.disabled = 'Go to ' + D.DISTRICTS[C.district].name + ' first';
      else if (!inWindow(s, a.when)) o.disabled = 'Only ' + windowLabel(a.when);
      else if (s.pending.length) o.disabled = 'Decide on the open event first';
      else if (!canAfford(s, o.cost)) o.disabled = 'You need ' + naira(o.cost);
      return o;
    });
  }
  function clubAct(s, id, actId) {
    var C = D.CLUBS[id], o = clubActOptions(s, id).filter(function (x) { return x.id === actId; })[0];
    if (!o) return fail('Not on the club list.');
    if (o.disabled) return fail(o.disabled);
    s.alerts = [];
    var a = C.acts.filter(function (x) { return x.id === actId; })[0];
    if (o.cost && !pay(s, o.cost, C.name + ': ' + a.label)) return fail('Not enough money.');
    advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp);
    log(s, a.label + ' at ' + C.name + '.', 'good');
    if (a.golf === 'lesson') s.golfLessons = (s.golfLessons || 0) + 1;
    if (a.golf === 'cup') { s.golfCupWeek = week(s); s.golfCup = { hole: 0, strokes: 0, card: [] }; queueGolfHole(s); return finish(s, ok('You are on the first tee of the Club Cup.')); }
    return finish(s, ok(a.label + '.'));
  }

  /* ---------- club radio (rules 19, recorded call cr): pay for slots in every club; the schedule itself is shared, drawn only ---------- */
  var RADIO_SLOT = 2500, RADIO_MAX = 10;
  function radioCost(s, n) { return price(s, RADIO_SLOT) * n; }
  function radioBook(s, n) {
    if (!(s.rules >= 19)) return fail('Club radio is not open in this life.');
    n = Math.floor(+n || 0); if (n < 1 || n > RADIO_MAX) return fail('Book 1 to ' + RADIO_MAX + ' slots.');
    if (s.pending.length) return fail('Decide on the open event first');
    var c = radioCost(s, n); if (!canAfford(s, c)) return fail('You need ' + naira(c));
    s.alerts = []; if (!pay(s, c, 'Club radio: ' + n + ' slot' + (n > 1 ? 's' : ''))) return fail('Not enough money.');
    s.stats.radioSlots = (s.stats.radioSlots || 0) + n;
    return finish(s, ok('📻 Booked ' + n + ' slot' + (n > 1 ? 's' : '') + ' on the club radio.'));
  }

  /* ---------- wallet top-ups (rules 19, recorded call tu) ----------
     The self-hosted shop verifies the payment; the page then credits the pack once per receipt. The naira comes from
     D.TOPUP_PACKS, never from the page. A topped-up life is Boosted: it cannot go on the Hall of Fame or weekly board. */
  var TOPUP_REF = /^[A-Za-z0-9_-]{6,64}$/;
  function topUp(s, pack, ref) {
    var P = D.TOPUP_PACKS[pack];
    if (!(s.rules >= 19)) return fail('Top-ups are not open in this life.');
    if (!P) return fail('No such pack.');
    if (typeof ref !== 'string' || !TOPUP_REF.test(ref)) return fail('That receipt is not valid.');
    if (s.challenge) return fail('No top-ups in Weekly Lagos.');
    s.topups = s.topups || [];
    if (s.topups.indexOf(ref) >= 0) return fail('That receipt was already added.');
    s.alerts = [];
    earn(s, P.naira, 'Wallet top-up: ' + P.name);
    s.topups.push(ref); s.boosted = true;
    log(s, '💳 ' + P.name + ': ' + naira(P.naira) + ' added to your wallet. This life is now Boosted (off the leaderboards).', 'story');
    return finish(s, ok('💳 ' + naira(P.naira) + ' added to your wallet.'));
  }

  /* ---------- airport departures (new recorded calls; old lives never make them) ---------- */
  function ownsJet(s) { return (s.vehicles || []).some(function (v) { return D.VEHICLES[v.id] && D.VEHICLES[v.id].kind === 'jet'; }); }
  // A cab to the airport is included when you book from elsewhere in the same city.
  function cabLeg(s, airport) {
    if (s.loc === airport) return { cost: 0, mins: 0 };
    if (districtCity(s.loc) !== districtCity(airport)) return null;
    var o = travelOptions(s, airport).filter(function (x) { return x.mode === 'cab'; })[0];
    return o && !o.disabled ? { cost: o.cost, mins: o.mins } : null;
  }
  function flightQuote(s, city, cabin, insure) {
    var here = cityOf(s), C = D.CITIES[city], K = D.CABINS[cabin], A = D.AIR;
    var farX = s.rules >= 50 && C && K && cityOpen(s, city) && (city === 'ldn' || here === 'ldn' || !!C.visit || !!D.CITIES[here].visit);
    if (farX) return longHaulQuote(s, city, cabin, insure);
    if (!C || !K || !cityOpen(s, city) || city === 'ldn' || cityOf(s) === 'ldn' || C.visit || D.CITIES[cityOf(s)].visit) return { disabled: C && (city === 'ldn' || cityOf(s) === 'ldn' || C.visit || D.CITIES[cityOf(s)].visit) ? (C.visit && city !== 'ldn' ? C.name : 'London') + ' flights: use the long-haul flight in Travel' : 'Pick a city and a cabin' };
    if (city === here) return { disabled: 'You are already in ' + C.name };
    if (C.noAir || D.CITIES[here].noAir) return { disabled: 'No airport in ' + (C.noAir ? C.name : D.CITIES[here].name) + ': take the coach' };
    var from = D.CITIES[here], h = hour(s), rush = h >= A.rushFrom && h < A.rushTo ? A.rush : 1;
    var fare = Math.round(price(s, D.INTERCITY.flight.fare) * K.mult * rush / 100) * 100;
    var cab = cabLeg(s, from.airport), ins = insure ? Math.round(fare * A.insure / 100) * 100 : 0;
    var q = { city: city, cabin: cabin, fare: fare, rush: rush, cab: cab ? cab.cost : 0, insure: ins, mins: D.INTERCITY.flight.mins + (cab ? cab.mins : 0), from: from.airport, to: C.airport };
    q.total = fare + q.cab + ins;
    if (!cab) q.disabled = 'Get to ' + D.DISTRICTS[from.airport].name + ' first';
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    else if (s.over) q.disabled = 'This Weekly Lagos is over';
    else if (!canAfford(s, q.total)) q.disabled = 'You need ' + naira(q.total);
    return q;
  }
  // Rules 50: a long-haul flight booked at Departures, in any cabin. The far end's visa sets the fare and time.
  function longHaulQuote(s, city, cabin, insure) {
    var here = cityOf(s), C = D.CITIES[city], K = D.CABINS[cabin], A = D.AIR, from = D.CITIES[here], UV = visaOf(C.visit ? city : here);
    if (city === here) return { disabled: 'You are already in ' + C.name };
    if (C.noAir || from.noAir) return { disabled: 'No airport in ' + (C.noAir ? C.name : from.name) + ': take the coach' };
    var h = hour(s), rush = h >= A.rushFrom && h < A.rushTo ? A.rush : 1;
    var fare = Math.round(price(s, UV.fare) * K.mult * rush / 100) * 100, cab = cabLeg(s, from.airport), ins = insure ? Math.round(fare * A.insure / 100) * 100 : 0;
    var q = { city: city, cabin: cabin, fare: fare, rush: rush, cab: cab ? cab.cost : 0, insure: ins, mins: UV.mins + (cab ? cab.mins : 0), from: from.airport, to: C.airport, far: true };
    q.total = fare + q.cab + ins;
    var vc = C.visit ? city : null;
    if (vc && visaState(s, vc).status !== 'valid') q.disabled = 'You need a valid ' + visaOf(vc).name + ' (Phone → Travel)';
    else if (vc && !visaLasts(s, q.mins, vc)) q.disabled = 'Your ' + visaOf(vc).name + ' runs out before you land';
    else if (!cab) q.disabled = 'Get to ' + D.DISTRICTS[from.airport].name + ' first';
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    else if (s.over) q.disabled = 'This Weekly Lagos is over';
    else if (!canAfford(s, q.total)) q.disabled = 'You need ' + naira(q.total) + ' (you have ' + naira(s.cash + s.bank) + ')';
    return q;
  }
  function flyClass(s, city, cabin, insure) {
    var q = flightQuote(s, city, cabin, !!insure);
    if (q.disabled) return fail(q.disabled);
    s.alerts = [];
    var K = D.CABINS[cabin], C = D.CITIES[city];
    if (!pay(s, q.total, K.name + ' flight to ' + C.name + (q.cab ? ' (cab included)' : '') + (q.insure ? ', insured' : ''))) return fail('Not enough for the fare.');
    if (q.far) s.transit = true; // on the plane: the overstay check must not fly you home mid-air
    advance(s, q.mins); delete s.transit;
    applyFx(s, K.fx);
    var msg = '';
    if (rand(s) < D.AIR.lostOdds) {
      if (insure) msg = 'The airline lost your bag. Insurance covered it.';
      else { payPartial(s, price(s, D.AIR.lostBag), 'Replacing a lost bag'); msg = 'The airline lost your bag. You had to replace your things.'; }
    }
    s.loc = q.to; s.stats.trips++;
    unlock(s, 'traveller'); if (cabin === 'first') unlock(s, 'first_class');
    log(s, 'You flew ' + K.name + ' to ' + C.name + '.', 'good');
    return finish(s, ok('Welcome to ' + C.name + '. ' + msg));
  }
  function jetQuote(s, city, charter) {
    var here = cityOf(s), C = D.CITIES[city];
    if (!C || !cityOpen(s, city) || city === here) return { disabled: C && cityOpen(s, city) ? 'You are already in ' + C.name : 'Unknown city' };
    if (C.noAir || D.CITIES[here].noAir) return { disabled: 'No airport in ' + (C.noAir ? C.name : D.CITIES[here].name) + ': take the coach' };
    if (city === 'ldn' && visaState(s).status !== 'valid') return { disabled: 'You need a valid UK visa' };
    if (city !== 'ldn' && C.visit && visaState(s, city).status !== 'valid') return { disabled: 'You need a valid ' + visaOf(city).name };
    var from = D.CITIES[here], cab = cabLeg(s, from.airport), far = s.rules >= 24 && (city === 'ldn' || here === 'ldn' || !!C.visit || !!from.visit); // rules 24: London is a long-haul hop, even private
    var q = { city: city, cost: price(s, charter ? D.AIR.charter : D.AIR.jetFuel) + (cab ? cab.cost : 0), mins: (far ? 480 : 110) + (cab ? cab.mins : 0), to: C.airport };
    if (city === 'ldn' && !visaLasts(s, q.mins)) return { disabled: 'Your UK visa runs out before you land' };
    if (city !== 'ldn' && C.visit && !visaLasts(s, q.mins, city)) return { disabled: 'Your ' + visaOf(city).name + ' runs out before you land' };
    if (!charter && !ownsJet(s)) q.disabled = 'You do not own a jet';
    else if (!cab) q.disabled = 'Get to ' + D.DISTRICTS[from.airport].name + ' first';
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    else if (s.over) q.disabled = 'This Weekly Lagos is over';
    else if (!canAfford(s, q.cost)) q.disabled = 'You need ' + naira(q.cost);
    return q;
  }
  function flyJet(s, city, charter) {
    var q = jetQuote(s, city, !!charter);
    if (q.disabled) return fail(q.disabled);
    s.alerts = [];
    if (!pay(s, q.cost, (charter ? 'Private jet charter to ' : 'Jet fuel and crew to ') + D.CITIES[city].name)) return fail('Not enough money.');
    if (s.rules >= 24) s.transit = true;
    advance(s, q.mins); delete s.transit; applyFx(s, { energy: 4, stress: -10, fun: 10 });
    s.loc = q.to; s.stats.trips++;
    unlock(s, 'traveller'); unlock(s, 'private_jet');
    log(s, 'You flew private to ' + D.CITIES[city].name + '. No queue, no boarding.', 'good');
    return finish(s, ok('Wheels down in ' + D.CITIES[city].name + '.'));
  }
  function chopperQuote(s, placeId) {
    var pl = D.PLACES.filter(function (p) { return p.id === placeId; })[0];
    if (!pl || !districtOpen(s, pl.district) || districtCity(pl.district) === 'ldn' || cityOf(s) === 'ldn' || visitOnly(pl.district) || visitOnly(s.loc)) return { disabled: 'Pick where to land' };
    var cross = districtCity(pl.district) !== cityOf(s);
    var q = { place: placeId, cost: price(s, cross ? D.AIR.chopperIntercity : D.AIR.chopperCity), mins: cross ? 100 : 25, to: pl.district };
    if (s.loc === pl.district) q.disabled = 'You are already in ' + D.DISTRICTS[pl.district].name;
    else if (s.pending.length) q.disabled = 'Decide on the open event first';
    else if (s.over) q.disabled = 'This Weekly Lagos is over';
    else if (!canAfford(s, q.cost)) q.disabled = 'You need ' + naira(q.cost);
    return q;
  }
  function chopperTo(s, placeId) {
    var q = chopperQuote(s, placeId);
    if (q.disabled) return fail(q.disabled);
    s.alerts = [];
    var pl = D.PLACES.filter(function (p) { return p.id === placeId; })[0];
    if (!pay(s, q.cost, 'VIP chopper to ' + pl.name)) return fail('Not enough money.');
    advance(s, q.mins); applyFx(s, { stress: -6, fun: 12 });
    s.loc = q.to; s.stats.trips++; unlock(s, 'chopper');
    log(s, 'A chopper dropped you at ' + pl.name + '.', 'good');
    return finish(s, ok('Straight to the door: ' + pl.name + '.'));
  }

  function distance(a, b) {
    var A = D.DISTRICTS[a], B = D.DISTRICTS[b];
    return Math.round(Math.hypot(A.x - B.x, A.y - B.y) * 1.3 * 10) / 10;
  }

  function traffic(s, crossing) {
    var h = hour(s), f;
    if (h < 6) f = 1; else if (h < 10) f = 2.2; else if (h < 16) f = 1.4; else if (h < 21) f = 2.5; else f = 1.3;
    if (crossing && f > 2) f *= 1.2; // Third Mainland Bridge at rush hour
    return f;
  }

  /* ---------- weather (rules 9) ---------- */
  // Seeded by the life and the day, never by s.rng, so it is the same on replay.
  function monthOfDay(s, d) { var t0 = s.t; s.t = d * 1440; var m = monthIndex(s); s.t = t0; return m; }
  function weatherOn(s, d) {
    var m = monthOfDay(s, d), u = parseInt(fnv(s.seed + ':wx:' + d), 16) / 4294967296, v = parseInt(fnv(s.seed + ':wx2:' + d), 16) / 4294967296;
    if (u < D.WEATHER_MONTHS[m]) return v < 0.15 ? 'storm' : 'rain';
    if (v < (D.HARMATTAN_MONTHS[m] || 0)) return 'harmattan';
    return 'clear';
  }
  function weatherNow(s) {
    if (!(s.rules >= 9)) return null;
    var w = weatherOn(s, day(s)), h = hour(s);
    if ((w === 'rain' || w === 'storm') && (h < 11 || h >= 18)) return 'clear';
    return w;
  }
  function weatherForecast(s, n) {
    var out = [], d = day(s);
    for (var i = 0; i < (n || 7); i++) out.push({ day: d + i, wx: s.rules >= 9 ? weatherOn(s, d + i) : 'clear' });
    return out;
  }
  // The rail line that serves both districts, if any.
  function railLine(a, b, s) { var L = D.RAIL_LINES || {}; return Object.keys(L).filter(function (k) { return (!L[k].rules || (s && s.rules >= L[k].rules)) && L[k].stops.indexOf(a) >= 0 && L[k].stops.indexOf(b) >= 0; })[0] || null; } // rules 26: the London Underground
  var WET_MODES = { trek: 1, okada: 1, keke: 1, danfo: 1, brt: 1, ferry: 1 };

  function travelOptions(s, dest) {
    var from = s.loc;
    if (from === dest) return [];
    if (districtCity(from) !== districtCity(dest)) return Object.keys(D.MODES).map(function (id) { return { mode: id, name: D.MODES[id].name, km: 0, mins: 0, cost: 0, disabled: 'That is in ' + D.CITIES[districtCity(dest)].name + '. Fly or take a bus.' }; });
    var km = distance(from, dest);
    var crossing = D.DISTRICTS[from].side !== D.DISTRICTS[dest].side;
    var flood = s.econ.flood > 0 && (D.DISTRICTS[dest].side === 'island' || D.DISTRICTS[from].side === 'island');
    var wx = weatherNow(s), wet = wx === 'rain' || wx === 'storm';
    return Object.keys(D.MODES).map(function (id) {
      var m = D.MODES[id];
      var o = { mode: id, name: m.name, km: km };
      var ride = id === 'car' ? bestCar(s) : null;
      if (m.needsCar && !s.car && !ride) o.disabled = 'You do not own a car';
      else if (m.needsKind && !(s.vehicles || []).some(function (v) { return D.VEHICLES[v.id].kind === m.needsKind; })) o.disabled = m.needsKind === 'heli' ? 'You do not own a helicopter' : 'You do not own a boat';
      else if (m.stops === 'ferry' && (D.FERRY_STOPS.indexOf(from) < 0 || D.FERRY_STOPS.indexOf(dest) < 0)) o.disabled = 'No jetty on this route';
      else if (m.stops === 'brt' && (D.BRT_STOPS.indexOf(from) < 0 || D.BRT_STOPS.indexOf(dest) < 0)) o.disabled = 'No BRT on this route';
      else if (m.stops === 'rail' && !railLine(from, dest, s)) o.disabled = 'No train on this route';
      else if (m.noBridge && crossing) o.disabled = 'Keke cannot use the bridges';
      else if (km > m.maxKm && !(id === 'trek' && s.rules >= 17)) o.disabled = 'Too far (' + km + ' km)';
      else if (wx === 'storm' && (id === 'okada' || id === 'keke')) o.disabled = 'Riders have parked till the storm passes';
      else if (wx === 'storm' && (id === 'ferry' || id === 'boat')) o.disabled = 'Boats are not sailing in this storm';
      var f = 1;
      if (m.road) {
        f = traffic(s, crossing);
        if (m.weave) f = 1 + (f - 1) * m.weave;
        if (flood) f *= 1.6;
        if (wet) f *= wx === 'storm' ? 1.7 : 1.35;
        if (s.rules >= 14 && isDecember(s) && districtCity(from) === 'lagos') f *= 1.3; // December go-slow
      }
      o.traffic = Math.round(f * 10) / 10;
      var spd = ride ? Math.max(m.speed, ride.speed) : m.speed;
      o.mins = Math.max(STEP, ceilTo(m.wait + km / spd * 60 * f * (perkOn(s, 'fastride') ? 0.8 : 1), STEP));
      var RL = m.stops === 'rail' ? D.RAIL_LINES[railLine(from, dest, s)] : null, rh = RL && RL.hours || [6, 21];
      if (m.stops === 'rail' && !o.disabled && (hour(s) < rh[0] || minuteOfDay(s) + o.mins > rh[1] * 60)) o.disabled = RL && RL.hours ? 'The Tube runs ' + rh[0] + ':00 to midnight' : 'Trains run 06:00 to 21:00';
      var fare;
      if (RL && RL.fare) fare = RL.fare; // a flat Tube fare
      else if (id === 'ferry' || m.flat) fare = m.min;
      else fare = Math.max(m.min, (ride ? ride.fuel : m.perKm) * km);
      if (id !== 'trek' && !m.flat) fare *= s.econ.fuel;
      if (s.econ.policy === 'fares' && id !== 'car' && id !== 'trek') fare *= 0.8;
      o.cost = id === 'trek' ? 0 : roundTo(fare * priceFactor(s), 50);
      o.risk = id === 'okada' && (okadaBanned(s, from) || okadaBanned(s, dest)) ? 'Okada is banned here. Task force may seize it.' : null;
      if (id === 'trek') o.energy = Math.round(m.energyPerKm * km * (wet ? 1.3 : 1));
      if (wet && WET_MODES[id]) o.wet = true;
      if (!o.disabled && s.over) o.disabled = 'This Weekly Lagos is over';
      if (!o.disabled && s.japa) o.disabled = 'You have japa-ed';
      if (!o.disabled && s.pending.length) o.disabled = 'Decide on the open event first';
      if (!o.disabled && o.cost && !canAfford(s, o.cost)) o.disabled = 'Fare is ' + naira(o.cost);
      if (!o.disabled && id === 'trek' && s.needs.energy - o.energy - DECAY.energy * o.mins / 60 <= 5) {
        if (s.rules < 17) o.disabled = 'Too tired to trek that far';
        else { o.mins = ceilTo(o.mins * 1.5, STEP); o.energy = Math.max(0, Math.floor(s.needs.energy - 5 - DECAY.energy * o.mins / 60)); o.tired = true; }
      }
      return o;
    });
  }

  function travel(s, dest, mode) {
    var t0 = s.t, tr = travel0(s, dest, mode); if (tr && tr.ok && s.rules >= 57 && /^(cab|danfo|keke|car|okada|brt)$/.test(mode) && s.t - t0 >= 60) addMoodlet(s, 'go_slow'); return tr;
  }
  function travel0(s, dest, mode) {
    s.alerts = []; var d0 = day(s);
    if (!D.DISTRICTS[dest]) return fail('Unknown place.');
    var o = travelOptions(s, dest).filter(function (x) { return x.mode === mode; })[0];
    if (!o) return fail('You are already here.');
    if (o.disabled) return fail(o.disabled);
    if (o.cost && !pay(s, o.cost, D.MODES[mode].name + ' to ' + D.DISTRICTS[dest].name)) return fail('Not enough for the fare.');
    var night = hour(s) >= 21 || hour(s) < 5, c0 = cityOf(s);
    advance(s, o.mins, o.tired ? { floor: 5 } : null);
    // Rules 27: if your visa ran out on the way and you were flown home, the ride is over: don't put you back.
    if (s.rules >= 27 && cityOf(s) !== c0) return finish(s, ok('Your visa ran out on the way, so you were flown home.'));
    if (o.energy) applyFx(s, { energy: -o.energy, hygiene: -o.km * 2 });
    if (o.tired) applyFx(s, { stress: 8 });
    var m = D.MODES[mode];
    if (m.stress) applyFx(s, { stress: m.stress * o.traffic * o.mins / 60 });
    if (mode === 'cab' || mode === 'ferry') applyFx(s, { stress: -3 });
    var soaked = o.wet && !outfitTags(s).rain;
    if (soaked) applyFx(s, { hygiene: -10, stress: 4 });
    s.loc = dest;
    s.stats.trips++;
    if (s.stats.trips >= 50) unlock(s, 'commuter');
    if (mode === 'ferry') unlock(s, 'ferry');
    var msg = 'You reached ' + D.DISTRICTS[dest].name + ' in ' + fmtMins(o.mins) + '.' + (soaked ? ' You are soaked: rain, no umbrella.' : '');
    if (mode === 'car' && s.rules >= 12) { var bd = carWear(s, o.km); if (bd) msg += ' ' + bd; }
    if (mode === 'car' && s.rules >= 14 && GROUND_MONEY[dest] && rand(s) < 0.3) {
      var gm = price(s, 1000); payPartial(s, gm, 'Ground money (area boys)');
      msg += ' Area boys "helped" you park and collected ' + naira(gm) + ' ground money.';
    }
    if (o.risk && rand(s) < 0.2) {
      var fine = price(s, 5000);
      payPartial(s, fine, 'Task force fine');
      advance(s, 60);
      msg = 'Task force stopped your okada. You paid a fine and lost an hour.';
      log(s, msg, 'bad');
    } else if (mode === 'car' && rand(s) < 0.03) {
      var lf = price(s, 20000);
      if (!pay(s, lf, 'LASTMA fine')) addDebt(s, lf, 'LASTMA fine');
      msg += ' LASTMA booked you for "obstruction".';
    } else if ((mode === 'cab' || mode === 'car') && night && rand(s) < 0.25) {
      queue(s, { id: 'police', title: 'Checkpoint', text: 'An officer flags you down. "Anything for the boys?"', options: ['Give ' + naira(price(s, 2000)), 'Show your papers and argue'] });
    } else if ((mode === 'danfo' || mode === 'okada') && night && rand(s) < 0.05) {
      var lost = Math.min(s.cash, price(s, 15000));
      if (lost) { post(s, 'cash', -lost, 'Phone snatched in traffic'); noteLoss(s, lost, 'Phone and cash snatched in traffic'); msg += ' Someone snatched your phone and cash on the way.'; }
    }
    if (s.rules >= 19 && STREET_BOYS[dest] && /^(trek|danfo|okada|keke)$/.test(mode) && !s.pending.length && rand(s) < 0.06) queueStreetBoys(s);
    if (s.rules >= 58 && mode === 'car' && !s.pending.length) {
      if (papersExpired(s) && rand(s) < 0.15) queue(s, { id: 'police', papers: true, title: 'Checkpoint: papers', text: '"Particulars, please." Your vehicle licence ran out. The fine for expired papers is ' + naira(price(s, 20000)) + '.', options: ['Pay the fine', 'Beg and explain'] });
      else if (o.mins >= 30 && districtCity(dest) === 'lagos' && rand(s) < 0.15) queue(s, { id: 'oneway', title: 'Empty one-way', text: 'The go-slow is not moving, but the one-way beside you is empty. Drivers ahead are taking it. Traffic officers fine you ' + naira(price(s, 30000)) + ' and take you to the mobile court if they catch you.', options: ['Take the one-way', 'Wait in the traffic'] });
    }
    if (s.rules >= 21) goalTick(s, 'travel', null, d0);
    return finish(s, ok(msg));
  }

  function fmtMins(m) {
    if (m >= 1440) { var dd = Math.floor(m / 1440), hh = Math.floor(m % 1440 / 60); return dd + 'd' + (hh ? ' ' + hh + 'h' : ''); }
    var h = Math.floor(m / 60), r = m % 60;
    return (h ? h + 'h' : '') + (r ? (h ? ' ' : '') + r + 'm' : '');
  }

  /* ---------- events ---------- */

  function queue(s, ev) { s.pending.push(ev); }

  // Rules 19: area boys block your path when you arrive on foot or by danfo, okada or keke in their areas.
  var STREET_BOYS = { oshodi: 1, mushin: 1, island: 1, surulere: 1, ajah: 1 };
  function streetOdds(s) {
    var c = skillLevel(s, 'charisma'), f = skillLevel(s, 'fitness');
    return { talk: Math.min(0.85, 0.3 + c * 0.1), run: Math.min(0.85, 0.3 + f * 0.1), stand: Math.min(0.9, 0.35 + f * 0.08 + c * 0.04) };
  }
  function queueStreetBoys(s) {
    var o = streetOdds(s), toll = price(s, 200);
    queue(s, { id: 'streetboys', title: 'Area boys!', text: 'Three area boys block your path. "Oga/Madam, owo mi da? Anything for the boys!"', odds: o, toll: toll,
      options: ['Pay ' + naira(toll), 'Talk your way out', 'Run!', 'Stand your ground'],
      subs: ['Safe', 'Charisma check · ' + Math.round(o.talk * 100) + '%', 'Fitness check · ' + Math.round(o.run * 100) + '%', Math.round(o.stand * 100) + '% they back off · lose: pay ' + naira(toll) + ' and a knock to your energy'] });
  }
  // The Saturday Club Cup (rules 19): six holes, one choice each. Your fitness and lessons set the odds.
  var GOLF_PAR = [4, 3, 5, 4, 3, 4], GOLF_NAMES = ['The Lagoon', 'Short Iron', 'The Long One', 'Palm Dogleg', 'Over the Water', 'Clubhouse'];
  function golfSkill(s) { return skillLevel(s, 'fitness') * 0.6 + Math.min(12, s.golfLessons || 0) * 0.35; }
  function golfOdds(s) { var k = golfSkill(s), r24 = s.rules >= 24; return { drive: Math.min(r24 ? 0.5 : 0.6, 0.12 + k * 0.05), iron: Math.min(r24 ? 0.38 : 0.45, 0.08 + k * 0.035), wedge: Math.min(0.9, 0.45 + k * 0.04) }; }
  function queueGolfHole(s) {
    var g = s.golfCup, h = g.hole, o = golfOdds(s), par = GOLF_PAR[h];
    queue(s, { id: 'golfhole', title: 'Club Cup · hole ' + (h + 1) + ' of 6 · ' + GOLF_NAMES[h] + ' (par ' + par + ')', text: 'You are ' + (g.strokes ? (g.strokes - g.card.reduce(function (a, c) { return a + c.par; }, 0) >= 0 ? '+' : '') + (g.strokes - g.card.reduce(function (a, c) { return a + c.par; }, 0)) + ' after ' + h + ' holes.' : 'on the first tee. The members are watching.') + ' How do you play it?', odds: o,
      options: ['Driver: go for it', 'Iron: down the middle', 'Wedge: lay up, play safe'],
      subs: [Math.round(o.drive * 100) + '% birdie · risk of a double bogey', Math.round(o.iron * 100) + '% birdie · usually par', Math.round(o.wedge * 100) + '% par · otherwise bogey'] });
  }
  function golfPrize(s, over) {
    // Rules 24: smaller purses, so the Cup is a prize for the best players, not a weekly income.
    if (s.rules >= 24) {
      if (over <= -4) return { place: 1, cash: price(s, 2500000), gift: 'The Club Cup trophy and a gold-plated set of clubs' };
      if (over <= -2) return { place: 2, cash: price(s, 800000), gift: 'A crystal decanter and a year of free green fees' };
      if (over <= 0) return { place: 3, cash: price(s, 200000), gift: 'A Club Cup polo and a signed flag' };
      return null;
    }
    if (over <= -4) return { place: 1, cash: price(s, 4000000), gift: 'The Club Cup trophy and a gold-plated set of clubs' };
    if (over <= -2) return { place: 2, cash: price(s, 1000000), gift: 'A crystal decanter and a year of free green fees' };
    if (over <= 0) return { place: 3, cash: price(s, 300000), gift: 'A Club Cup polo and a signed flag' };
    return null;
  }
  function queueAreaBoys(s) {
    queue(s, { id: 'areaboys', title: 'Owo ijoko', text: 'Two agberos block your spot. "Settle us before you sell here."', options: ['Pay ' + naira(price(s, 500)), 'Refuse'] });
  }

  function queueVote(s) {
    var ids = Object.keys(D.POLICIES);
    queue(s, {
      id: 'vote', title: 'Governorship vote',
      text: 'Lagosians vote on the next policy. It lasts 4 weeks. Your vote counts, but so does everyone else\'s.',
      options: ids.map(function (k) { return D.POLICIES[k].name + ': ' + D.POLICIES[k].text; }),
      ids: ids
    });
  }

  function queueCbn(s) {
    var ids = Object.keys(D.CBN);
    queue(s, {
      id: 'cbn', title: 'CBN governor race',
      text: 'Three candidates want the Central Bank. The winner sets interest rates and the pace of inflation for 4 weeks.',
      options: ids.map(function (k) { return D.CBN[k].icon + ' ' + D.CBN[k].name + ': ' + D.CBN[k].text; }),
      ids: ids
    });
  }
  // The current CBN stance's value for a key, or the normal value.
  function cbnOf(s, key, normal) { var c = s.econ.cbn && D.CBN[s.econ.cbn]; return c && c[key] != null ? c[key] : normal; }
  function savingsRate(s) { return cbnOf(s, 'save', BANK_RATE); }
  function billRate(s) { return cbnOf(s, 'bill', BOND_RATE); }

  function dailyEvent(s) {
    if (rand(s) > 0.5) return;
    var pool = [], hc = s.rules >= 45 ? districtCity(homeDistrict(s)) : 'lagos', ng = hc === 'lagos' || hc === 'abuja' || hc === 'ph';
    if (!(s.rules >= 45 && (hc === 'ldn' || hc === 'dxb'))) pool.push(['grid', 3]); // rules 45: no grid collapse in London or Dubai
    if (!s.econ.fuelDays && ng) pool.push(['fuel', 1.2]);
    if (isRainy(s) && !s.econ.flood && hc === 'lagos') pool.push(['flood', 1.2]);
    if (s.cash + s.bank > 15000) pool.push(['blacktax', 1.5]);
    if (s.bank > 5000) pool.push(['scam', 1.2]);
    if (!s.ponzi && s.cash + s.bank >= 30000) pool.push(['ponzi', 0.8]);
    if (s.rentRate && s.econ.policy !== 'tenancy') pool.push(['landlord', 0.6]);
    if (dow(s) === 4 && hc === 'lagos') pool.push(['owambe', 3]); // rules 45: the owambe is in Surulere
    var offer = jobOfferNpc(s);
    if (offer && !(s.rules >= 45 && D.CAREERS[D.NPCS[offer].career] && districtCity(D.CAREERS[D.NPCS[offer].career].district) !== hc)) pool.push(['offer', 1.5]); // rules 45: offers in your own city
    if (s.rules >= 6) {
      if (!s.partner && s.needs.social >= 40) pool.push(['crush', 1.4]);
      if (s.partner && s.partner.stage === 'dating' && s.partner.aff >= 60) pool.push(['intro', 2]);
    }
    if (!pool.length) return; // rules 45: a quiet day abroad can have nothing to roll
    var total = pool.reduce(function (a, p) { return a + p[1]; }, 0);
    var r = rand(s) * total, ev = pool[0][0];
    for (var i = 0; i < pool.length; i++) { r -= pool[i][1]; if (r <= 0) { ev = pool[i][0]; break; } }

    switch (ev) {
      case 'grid':
        s.econ.gridDown = 1; s.power = false;
        log(s, hc === 'ctn' ? 'Stage 6 load shedding today. Candles out, power banks charged.' : /^(accra|kumasi|capecoast)$/.test(hc) ? 'Dumsor is back: lights off across the city today. Gens are roaring.' : 'National grid collapse. Light is scarce everywhere today. Gens are roaring.', 'bad');
        break;
      case 'fuel':
        s.econ.fuelDays = 3; s.econ.fuel = 1.6;
        log(s, 'Fuel scarcity. Queues everywhere, fares up 60% for 3 days, gen fuel costs more.', 'bad');
        break;
      case 'flood':
        s.econ.flood = 1;
        log(s, 'Heavy rain overnight. Lekki, VI and Ajah roads are flooded today.', 'bad');
        break;
      case 'blacktax':
        var amt = Math.max(5000, roundTo((s.cash + s.bank) * 0.1, 500));
        queue(s, { id: 'blacktax', title: 'Family call', text: 'Your aunty in Ibadan calls. Your cousin\'s school fees are due. Can you send ' + naira(amt) + '?', options: ['Send ' + naira(amt), 'Say you are broke'], amt: amt });
        break;
      case 'scam':
        queue(s, { id: 'scam', title: 'SMS from "Your Bank"', text: 'Dear customer, your BVN has been blocked. Click bit.ly/restore-bvn to restore your account within 24 hrs.', options: ['Click the link', 'Delete it'] });
        break;
      case 'ponzi':
        var stake = Math.max(20000, roundTo((s.cash + s.bank) * 0.2, 1000));
        queue(s, { id: 'ponzi', title: 'Double your money', text: 'A friend swears by CryptoDoubla: 40% returns every week, "guaranteed". Put in ' + naira(stake) + '?', options: ['Invest ' + naira(stake), 'No thanks'], amt: stake });
        break;
      case 'landlord':
        var inc = roundTo(s.rentRate * 0.15, 50);
        queue(s, { id: 'landlord', title: 'Landlord\'s notice', text: 'Your landlord is raising the rent by ' + naira(inc) + ' a week, "because of the economy".', options: ['Accept', 'Negotiate (Charisma)'], amt: inc });
        break;
      case 'owambe':
        if (s.rules >= 46) { var oa = price(s, 12000), ob = price(s, 30000); queue(s, { id: 'owambe', icon: '👯', title: 'Owambe invitation', text: 'Your padi\'s cousin is getting married on Saturday! Aso-ebi is ' + naira(oa) + '. Jollof, small chops, live band, money spraying… It runs 12:00–19:00 in Surulere.', options: ['Buy aso-ebi & go!', 'Go & spray money BIG', 'Not today'], subs: [naira(oa), naira(ob) + ' · aso-ebi and a fat bundle to spray · legendary status', 'Stay home'], amt: oa, big: ob }); break; }
        queue(s, { id: 'owambe', title: 'Owambe invite', text: 'Your friend\'s mum is 60 on Saturday. Aso-ebi is ' + naira(price(s, 12000)) + '. Owambe runs 12:00–19:00 in Surulere.', options: ['Buy the aso-ebi', 'Go in your own clothes'], amt: price(s, 12000) });
        break;
      case 'crush':
        var nm = pick(s, PARTNER_NAMES), where = pick(s, ['a friend\'s birthday', 'church', 'the gym', 'a wedding in Surulere', 'a tech meetup in Yaba', 'the danfo to Oshodi', 'Balogun market']);
        queue(s, { id: 'crush', title: 'Someone special', text: 'At ' + where + ', you and ' + nm + ' could not stop talking. Exchange numbers?', options: ['Collect the number', 'Not now'], name: nm });
        break;
      case 'intro':
        var list = price(s, 300000);
        queue(s, { id: 'intro', title: 'Meet the family', text: s.partner.name + '\'s family wants to meet you properly. The introduction "list" (drinks, gifts, kola) comes to ' + naira(list) + '.', options: ['Do the introduction (' + naira(list) + ')', 'Not yet'], amt: list });
        break;
      case 'offer':
        queue(s, { id: 'offer', title: D.NPCS[offer].name + ' has a job for you', text: D.NPCS[offer].name + ' can get you in as ' + D.CAREERS[D.NPCS[offer].career].titles[0] + ' (' + D.CAREERS[D.NPCS[offer].career].name + '). No interview.', options: ['Take it', 'Not now'], npc: offer });
        break;
    }
  }

  function jobOfferNpc(s) {
    var keys = Object.keys(D.NPCS);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (s.friends[k].lvl >= 60 && (!s.job || s.job.id !== D.NPCS[k].career)) return k;
    }
    return null;
  }

  function resolveChoice(s, idx) {
    s.alerts = [];
    var ev = s.pending[0];
    if (!ev) return fail('Nothing to decide.');
    if (!(typeof idx === 'number' && idx === Math.floor(idx) && idx >= 0 && idx < ev.options.length)) return fail('Pick one of the options.');
    s.pending.shift();
    var msg = '';
    switch (ev.id) {
      case 'blacktax':
        if (idx === 0) {
          if (pay(s, ev.amt, 'Sent to Aunty for school fees')) { applyFx(s, { stress: -10, social: 10 }); msg = 'Aunty is praying for you. Your cousin is back in school.'; }
          else msg = 'You could not afford it after all.';
        } else { applyFx(s, { stress: 12 }); msg = 'Aunty hissed and hung up. The family WhatsApp group is quiet.'; }
        break;
      case 'scam':
        if (idx === 0) {
          var first = s.rules >= 71 && !s.scamHit; // rules 71: the first time is a smaller, warned lesson
          var lost = first ? Math.min(s.bank, roundTo(s.bank * 0.1, 50), price(s, 50000)) : Math.min(s.bank, roundTo(s.bank * 0.4, 50), price(s, 300000));
          if (s.rules >= 71) s.scamHit = (s.scamHit || 0) + 1;
          if (lost) post(s, 'bank', -lost, 'Unauthorised transfer');
          applyFx(s, { stress: 25 });
          msg = 'The link asked for your OTP. ' + naira(lost) + ' left your account. Banks never ask for your PIN or OTP.' +
            (first ? ' Your bank froze the account before they could take more. Next time they will empty it.' : '');
          log(s, msg, 'bad');
        } else { unlock(s, 'sharp'); msg = 'Deleted. Your bank never sends links asking for your BVN.'; }
        break;
      case 'ponzi':
        if (idx === 0) {
          if (pay(s, ev.amt, 'CryptoDoubla "investment"')) { s.ponzi = { amt: ev.amt, week: week(s) + 2 }; msg = 'You are "in". Payout in two weeks, they say.'; }
          else msg = 'You could not afford it.';
        } else msg = 'If it sounds too good to be true, it is.';
        break;
      case 'landlord':
        if (idx === 1 && rand(s) < 0.15 + skillLevel(s, 'charisma') * 0.08) {
          msg = 'You sweet-talked the landlord. Rent stays the same.';
        } else {
          s.rentRate += ev.amt;
          msg = (idx === 1 ? 'Negotiation failed. ' : '') + 'Rent is now ' + naira(s.rentRate) + ' a week.';
        }
        break;
      case 'workdilemma': {
        if (s.job && idx === 0) { var win = rand(s) < 0.35 + skillLevel(s, ev.skill) * 0.06; if (win) { s.job.perfSum += 0.15; applyFx(s, { fun: 6, stress: -2 }); msg = 'It went well. Your oga noticed: performance up.'; } else { s.job.perfSum = Math.max(0, s.job.perfSum - 0.1); applyFx(s, { stress: 8 }); msg = 'It did not land. Lesson learnt: performance down a little.'; } }
        else { applyFx(s, { stress: -2 }); msg = 'You played it safe. No wahala.'; }
        break;
      }
      case 'owambe':
        if (ev.big) { // rules 46
          if (idx === 1 && canAfford(s, ev.big)) { pay(s, ev.amt, 'Aso-ebi'); pay(s, ev.big - ev.amt, 'Owambe spraying money'); s.asoebi = true; s.sprayBig = true; msg = 'Aso-ebi sewn and a fresh bundle of notes in your pocket. Saturday, you go spray them like you just won the pools.'; }
          else if (idx <= 1 && pay(s, ev.amt, 'Aso-ebi')) { s.asoebi = true; msg = (idx === 1 ? 'Not enough for the big spray, so just the aso-ebi. ' : '') + 'Your aso-ebi is ready. See you at the owambe on Saturday.'; }
          else if (idx <= 1) msg = 'Money no reach for aso-ebi. You can still go in your own clothes.';
          else msg = 'Not today. You stayed home and sent your best wishes on WhatsApp.';
          break;
        }
        if (idx === 0 && pay(s, ev.amt, 'Aso-ebi')) { s.asoebi = true; msg = 'Your aso-ebi is ready. See you at the owambe on Saturday.'; }
        else msg = 'You will still go. Just not in the family colours.';
        break;
      case 'offer':
        if (idx === 0) {
          var cid = D.NPCS[ev.npc].career;
          applyJob(s, cid, true);
          msg = 'You are now ' + D.CAREERS[cid].titles[0] + '. Report to ' + D.DISTRICTS[D.CAREERS[cid].district].name + '.';
        } else msg = 'Maybe another time.';
        break;
      case 'crush':
        if (idx === 0) {
          s.partner = { name: ev.name, aff: 30, stage: 'dating', met: day(s), contact: day(s), dated: -1, called: -1, since: -1 };
          applyFx(s, { social: 10, fun: 10, stress: -5 });
          msg = 'You and ' + ev.name + ' are talking. Call often and take ' + ev.name + ' out to keep it going.';
        } else msg = 'Maybe another time.';
        break;
      case 'intro':
        if (idx === 0 && pay(s, ev.amt, 'Introduction list')) {
          s.partner.stage = 'introduced'; s.partner.aff = Math.min(100, s.partner.aff + 10);
          applyFx(s, { social: 20, stress: 8 });
          msg = 'The families got on well. Plan the wedding from the Me tab when you are ready.';
        } else { s.partner.aff = Math.max(0, s.partner.aff - 10); msg = s.partner.name + ' is disappointed.'; }
        break;
      case 'baby':
        if (idx === 0) {
          s.kids.push(s.rules >= 30 ? { born: day(s), school: null, nextFees: day(s) + 84, v: 30 } : { born: day(s), school: null, nextFees: day(s) + 84 });
          s.babyPause = week(s) + 10;
          unlock(s, 'parent');
          applyFx(s, { social: 20, fun: 15, stress: 10 });
          msg = 'Congratulations! A baby has joined the family. Babies cost ' + naira(price(s, 4000)) + ' a week; school fees start in 12 weeks.';
          log(s, msg, 'good');
        } else { s.babyPause = week(s) + 8; msg = 'You agree to wait.'; }
        break;
      case 'kidfuture':
        var kf = s.kids[ev.kid], kn = kidName(s, ev.kid);
        if (kf) {
          kf.path = ['uni', 'trade', 'work'][idx];
          if (idx === 0) { kf.nextFees = day(s); msg = kn + ' is off to university. Fees are charged each term.'; }
          else if (idx === 1) { var tf = price(s, D.KID_FUTURES.trade.fee); if (!pay(s, tf, 'Apprenticeship for ' + kn)) addDebt(s, tf, 'Apprenticeship'); msg = kn + ' starts an apprenticeship with a master tailor.'; }
          else { kf.out = true; msg = kn + ' found work and moved into a room with friends. They promise to send something home.'; }
          applyFx(s, { social: 6 }); log(s, msg, 'info');
        }
        break;
      case 'kidwedding':
        var kw = s.kids[ev.kid], wn = kidName(s, ev.kid);
        if (kw) {
          kw.wed = true; unlock(s, 'in_law');
          if (idx === 0) { payPartial(s, price(s, 250000), 'Wedding gift for ' + wn); kw.bond = Math.min(100, (kw.bond || 0) + 20); applyFx(s, { social: 30, fun: 25 }); msg = 'You sprayed the couple and danced all night. ' + wn + ' will never forget it.'; }
          else if (idx === 1) { payPartial(s, price(s, 40000), 'Wedding gift for ' + wn); kw.bond = Math.min(100, (kw.bond || 0) + 8); applyFx(s, { social: 18, fun: 15 }); msg = 'A modest gift and a long speech. Everyone cried a little.'; }
          else { applyFx(s, { social: 8, stress: 6 }); msg = 'You gave your blessing. The in-laws noticed the empty envelope.'; }
          log(s, '💍 ' + msg, 'good');
        }
        break;
      case 'bizevent':
        var bb = s.businesses[ev.b], bdef = bb && D.BUSINESSES[bb.id];
        if (!bb) { msg = 'That business is no longer yours.'; break; }
        var bnm = businessName(bb), mod = function (x, days) { (bb.mods = bb.mods || []).push({ x: x, until: day(s) + days }); };
        if (ev.kind === 'contract') {
          if (idx === 0) { if (!pay(s, ev.stake, 'Stock for a big order (' + bnm + ')')) { msg = 'You could not raise the money for the stock.'; break; }
            if (rand(s) < 0.6) { earn(s, roundTo(ev.stake * 1.5, 50), 'Big order paid (' + bnm + ')'); msg = 'The order went out on time and the client paid in full.'; }
            else msg = 'The client went quiet after delivery. The money is gone.'; }
          else msg = 'You let the order go. No risk, no reward.';
        } else if (ev.kind === 'theft') {
          if (idx === 0) { bb.manager = false; msg = 'You sacked the manager on the spot. You will have to visit more often now.'; }
          else { mod(0.8, 7); if (rand(s) < 0.3) mod(0.8, 14); msg = 'A warning, and a promise. Takings are down while trust rebuilds.'; }
        } else if (ev.kind === 'rival') {
          if (idx === 0) { mod(0.85, 14); msg = 'You cut prices for two weeks and kept your customers.'; }
          else if (rand(s) < 0.4) { mod(0.6, 21); msg = 'Your customers tried the new place. Takings are down for three weeks.'; }
          else msg = 'Their prices did not last. Your customers stayed.';
        } else {
          if (idx === 0) { if (!pay(s, ev.stake, 'Repairs for the inspection (' + bnm + ')')) addDebt(s, ev.stake, 'Inspection repairs'); msg = 'You fixed the wiring and the fire exit. The inspector signed.'; }
          else { pay(s, roundTo(ev.stake * 0.3, 50), 'Inspection "settlement" (' + bnm + ')') || addDebt(s, roundTo(ev.stake * 0.3, 50), 'Inspection "settlement"'); if (rand(s) < 0.3) { mod(0, 3); msg = 'A senior inspector came back and sealed the shop for three days.'; } else msg = 'The inspector pocketed it and left.'; }
        }
        log(s, '🏪 ' + bnm + ': ' + msg, 'info');
        break;
      case 'chiefduty':
        var CD = D.CHIEF_DUTIES[ev.kind];
        if (idx === 0) {
          s.titleRefusals = 0; if (s.titleShamed) { s.titleShamed = false; log(s, 'The elders are pleased with you again. Your title carries its weight once more.', 'good'); }
          if (CD.cost) payPartial(s, price(s, CD.cost), CD.name);
          advance(s, CD.mins); applyFx(s, CD.fx);
          msg = CD.done;
          if (ev.kind === 'donate' && rand(s) < 0.1) msg += ' The community is naming a street after you.';
        } else {
          s.titleRefusals = (s.titleRefusals || 0) + 1;
          if (s.titleRefusals >= 3 && !s.titleShamed) { s.titleShamed = true; msg = 'The elders say a chief who is never there is no chief. Your title has lost its status until you serve again.'; log(s, msg, 'bad'); }
          else msg = 'You sent your apologies. The elders were not impressed.';
        }
        break;
      case 'school':
        var kid = s.kids[ev.kid], tier = ['public', 'private', 'intl'][idx];
        if (kid) { kid.school = tier; msg = 'You chose a ' + SCHOOLS[tier].name + '. Fees are ' + naira(price(s, SCHOOLS[tier].fee)) + ' a term.'; chargeFees(s, kid); }
        break;
      case 'ijgb':
        if (idx === 0) {
          payPartial(s, price(s, 30000), 'Showing an IJGB around Lagos');
          applyFx(s, { social: 30, fun: 25, energy: -15 });
          msg = 'Suya at night, a beach club by day: ' + ev.who + ' loved it.';
          if (rand(s) < 0.5) { var gift = price(s, roundTo(50000 + rand(s) * 100000, 5000)); earn(s, gift, 'IJGB gift (dollars changed at the BDC)'); msg += ' They pressed ' + naira(gift) + ' into your hand at the airport.'; }
        } else if (idx === 1) {
          payPartial(s, price(s, 8000), 'Family jollof for an IJGB');
          applyFx(s, { social: 20, fun: 10 });
          msg = 'Mama\'s jollof, the whole family, and ' + ev.who + ' asking where the light went.';
          if (rand(s) < 0.25) { var g2 = price(s, 30000); earn(s, g2, 'IJGB gift (dollars changed at the BDC)'); msg += ' They left you ' + naira(g2) + '.'; }
        } else { applyFx(s, { stress: 5, fun: -5 }); msg = 'You stayed out of sight. The family group chat noticed.'; }
        break;
      case 'police':
        if (s.rules >= 58 && ev.papers) { var pf = price(s, 20000); if (idx === 0) { if (payPartial(s, pf, 'Fine: expired car papers') >= pf) { offence(s, 'Expired car papers', pf); msg = 'You paid the ' + naira(pf) + ' fine. Renew your papers in the Cars app.'; } else { offence(s, 'Expired car papers (could not pay)', 0); holdOvernight(s); msg = 'You could not pay the fine. The car stays at the station overnight and so do you.'; } } else { advance(s, 60); applyFx(s, { stress: 12 }); if (rand(s) < 0.5) { offence(s, 'Expired car papers', pf); payPartial(s, pf, 'Fine: expired car papers'); msg = 'An hour of argument, then the fine anyway.'; } else msg = 'An hour of pleading. He lets you go with a warning: renew your papers.'; } break; }
        if (idx === 0) { payPartial(s, price(s, 2000), 'Checkpoint "settlement"'); msg = 'He waves you through.'; }
        else if (s.rules >= 19 && rand(s) < 0.2) { advance(s, 30); applyFx(s, { stress: 15 }); var bl = price(s, 5000); queue(s, { id: 'detained', title: 'Taken to the station', text: '"You are wandering." They drove you to the division and put you behind the counter. The cell is behind you.', bail: bl, options: ['Pay "bail" ' + naira(bl), 'Wait it out in the cell'], subs: ['Out in an hour', 'Out at 7 in the morning, no charge'] }); msg = 'The argument went badly.'; }
        else { advance(s, 45); applyFx(s, { stress: 10 }); msg = 'Forty-five minutes of argument, then he lets you go.'; }
        break;
      case 'oneway':
        if (idx === 0) {
          if (rand(s) < 0.35) { var of = price(s, 30000); advance(s, 120); applyFx(s, { stress: 18 }); if (payPartial(s, of, 'Fine: driving against traffic (mobile court)') >= of) { offence(s, 'Drove against traffic on a one-way', of); msg = 'Caught! Traffic officers took you to the mobile court: two hours and a ' + naira(of) + ' fine.'; } else { offence(s, 'Drove against traffic (could not pay)', 0); holdOvernight(s); msg = 'Caught, and you could not pay the fine. A night in the cell.'; } }
          else { applyFx(s, { stress: -6, fun: 6 }); msg = 'Nobody saw. You beat the traffic, heart pounding.'; }
        } else { applyFx(s, { stress: 4 }); msg = 'You stayed in the go-slow like a law-abiding citizen.'; }
        break;
      case 'golfhole':
        var gc = s.golfCup, go = ev.odds, gp = GOLF_PAR[gc.hole], got, gx = rand(s);
        if (idx === 0) got = gx < go.drive ? gp - 1 : gx < go.drive + (1 - go.drive) * 0.55 ? gp : gp + 2;
        else if (idx === 1) got = gx < go.iron ? gp - 1 : gx < go.iron + (1 - go.iron) * 0.75 ? gp : gp + 1;
        else got = gx < go.wedge ? gp : gp + 1;
        gc.card.push({ par: gp, got: got }); gc.strokes += got; gc.hole++;
        var word = { '-2': 'Eagle!', '-1': 'Birdie!', '0': 'Par.', '1': 'Bogey.', '2': 'Double bogey.' }[String(got - gp)] || (got - gp) + ' over.';
        msg = '⛳ Hole ' + gc.hole + ': ' + got + ' strokes. ' + word;
        if (gc.hole < GOLF_PAR.length) queueGolfHole(s);
        else {
          var parT = GOLF_PAR.reduce(function (a, b) { return a + b; }, 0), over = gc.strokes - parT, pz = golfPrize(s, over);
          s.stats.golfBest = Math.min(s.stats.golfBest == null ? 99 : s.stats.golfBest, gc.strokes);
          if (pz) { earn(s, pz.cash, 'Prize: Ikoyi Golf Club Cup (place ' + pz.place + ')'); (s.trophies = s.trophies || []).push({ what: pz.gift, day: day(s) }); s.stats.wins = (s.stats.wins || 0) + 1;
            msg += ' Final card ' + gc.strokes + ' (' + (over > 0 ? '+' : '') + over + '). 🏆 ' + ['', 'You won the Club Cup!', 'Second place.', 'Third place.'][pz.place] + ' ' + naira(pz.cash) + ' and ' + pz.gift + '.'; log(s, '⛳ Club Cup: place ' + pz.place + ', ' + naira(pz.cash) + ' and ' + pz.gift + '.', 'good'); }
          else msg += ' Final card ' + gc.strokes + ' (+' + over + '). Out of the prizes. The 19th hole is still open.';
          s.golfCup = null; applyFx(s, { energy: -15, fun: 20 }); advance(s, 180);
        }
        break;
      case 'streetboys':
        var so = ev.odds, tl = ev.toll;
        if (idx === 0) { payPartial(s, tl, 'Area boys'); msg = '"Correct person!" They step aside.'; }
        else if (idx === 1) { if (rand(s) < so.talk) { applyFx(s, { social: 3 }); msg = 'You greeted them like old friends and named the right big man. They let you pass, laughing.'; } else { payPartial(s, tl * 2, 'Area boys'); applyFx(s, { stress: 8 }); msg = 'They were not impressed. You paid double: ' + naira(tl * 2) + '.'; } }
        else if (idx === 2) { if (rand(s) < so.run) { applyFx(s, { energy: -6 }); advance(s, 5); msg = 'You ran through two side streets and lost them.'; } else { payPartial(s, tl * 2, 'Area boys'); applyFx(s, { energy: -12, stress: 10 }); msg = 'They caught up with you. ' + naira(tl * 2) + ', and your legs are gone.'; } }
        else { if (rand(s) < so.stand) { applyFx(s, { stress: 4 }); msg = 'You did not blink. They backed off.'; } else { payPartial(s, tl, 'Area boys'); applyFx(s, { energy: -15, stress: 10 }); msg = 'They pushed you around. You paid ' + naira(tl) + ' anyway.'; } }
        break;
      case 'detained':
        if (idx === 0) { payPartial(s, ev.bail, '"Bail" at the police division'); advance(s, 60); applyFx(s, { stress: 10 }); msg = 'Bail is free, says the sign on the wall. You paid ' + naira(ev.bail) + ' anyway and walked out.'; }
        else { var wake = (420 - minuteOfDay(s) + 1440) % 1440 || 1440; advance(s, wake); applyFx(s, { stress: 20, hygiene: -30, energy: -10, social: -5 }); s.stats.cellNights = (s.stats.cellNights || 0) + 1; log(s, '🚓 A night in the cell. They let you go at 7 with no charge.', 'bad'); msg = 'A hard bench, a crowded cell, no charge. At 7 they let you go.'; }
        break;
      case 'areaboys':
        if (idx === 0) { payPartial(s, price(s, 500), 'Owo ijoko'); msg = 'They leave you alone.'; }
        else if (rand(s) < 0.4) { var t = Math.min(s.cash, price(s, 1500)); if (t) { post(s, 'cash', -t, 'Taken by area boys'); noteLoss(s, t, 'Cash taken by area boys'); } applyFx(s, { stress: 15 }); msg = 'They took ' + naira(t) + ' from your pocket.'; }
        else { applyFx(s, { stress: 5 }); msg = 'You stood your ground. They moved on.'; }
        break;
      case 'cbn':
        var cids = ev.ids, cw = cids.map(function () { return 1 + rand(s) * 2; });
        cw[idx] += 1.5;
        var ct = cw.reduce(function (a, b) { return a + b; }, 0), cr = rand(s) * ct, cwin = cids[0];
        for (var ci = 0; ci < cids.length; ci++) { cr -= cw[ci]; if (cr <= 0) { cwin = cids[ci]; break; } }
        s.econ.cbn = cwin; s.econ.cbnWeeks = 4;
        msg = D.CBN[cwin].icon + ' ' + D.CBN[cwin].name + ' is the new CBN governor. ' + D.CBN[cwin].text + (cwin === cids[idx] ? ' Your candidate won.' : '');
        log(s, msg, 'story');
        break;
      case 'vote':
        var ids = ev.ids, weights = ids.map(function () { return 1 + rand(s) * 2; });
        weights[idx] += 1.5;
        var total = weights.reduce(function (a, b) { return a + b; }, 0), r = rand(s) * total, win = ids[0];
        for (var i = 0; i < ids.length; i++) { r -= weights[i]; if (r <= 0) { win = ids[i]; break; } }
        s.econ.policy = win; s.econ.policyWeeks = 4;
        msg = 'Results are in: ' + D.POLICIES[win].name + ' won. ' + D.POLICIES[win].text + (win === ids[idx] ? ' Your side won.' : '');
        log(s, msg, 'story');
        break;
    }
    if (msg && ev.id !== 'scam' && ev.id !== 'vote' && ev.id !== 'cbn') log(s, msg, 'info');
    return finish(s, ok(msg));
  }

  function resolvePonzi(s) {
    if (!s.ponzi || week(s) < s.ponzi.week) return;
    var p = s.ponzi; s.ponzi = null;
    if (rand(s) < 0.15) {
      earn(s, roundTo(p.amt * 1.8, 50), 'CryptoDoubla payout');
      unlock(s, 'ponzi_win');
      log(s, 'CryptoDoubla actually paid you ' + naira(roundTo(p.amt * 1.8, 50)) + '. It collapsed the next day for everyone else.', 'good');
    } else {
      unlock(s, 'ponzi_burn');
      log(s, 'CryptoDoubla\'s website is gone and the WhatsApp admin has blocked everyone. Your ' + naira(p.amt) + ' is gone.', 'bad');
    }
  }

  /* ---------- banking, ajo, loans ---------- */

  function deposit(s, amt) {
    amt = Math.floor(amt);
    if (!(amt > 0) || amt > s.cash) return fail('You only have ' + naira(s.cash) + ' in cash.');
    s.alerts = [];
    post(s, 'cash', -amt, 'Transfer'); post(s, 'bank', amt, 'Transfer');
    if (s.rules >= 57) wishCheck(s, '__deposit');
    return ok('Deposited ' + naira(amt) + '.');
  }
  function withdraw(s, amt) {
    amt = Math.floor(amt);
    if (!(amt > 0) || amt > s.bank) return fail('Your bank balance is ' + naira(s.bank) + '.');
    s.alerts = [];
    post(s, 'bank', -amt, 'Transfer'); post(s, 'cash', amt, 'Transfer');
    return ok('Withdrew ' + naira(amt) + '.');
  }

  // Treasury bills: money leaves savings for 7 days and comes back with 1%.
  function buyBond(s, amt) {
    amt = Math.floor(amt);
    if (!(amt >= 10000)) return fail('The smallest bill is ' + naira(10000) + '.');
    if (amt > s.bank) return fail('Bills are paid from savings. You have ' + naira(s.bank) + ' saved.');
    if ((s.bonds || []).length >= 20) return fail('You hold 20 bills already. Wait for one to mature.');
    s.alerts = [];
    post(s, 'bank', -amt, 'Treasury bill bought');
    var br = billRate(s);
    s.bonds.push(br === BOND_RATE ? { amt: amt, due: day(s) + BOND_DAYS } : { amt: amt, due: day(s) + BOND_DAYS, rate: br });
    return ok(naira(amt) + ' in a ' + BOND_DAYS + '-day bill. It pays ' + naira(bondReturn(amt, br)) + ' on day ' + (day(s) + BOND_DAYS) + '.');
  }
  function bondReturn(amt, rate) { return Math.floor(amt * (rate || BOND_RATE)); }
  function bondsHeld(s) { return (s.bonds || []).reduce(function (a, b) { return a + b.amt; }, 0); }
  function matureBonds(s) {
    if (!s.bonds || !s.bonds.length) return;
    var d = day(s);
    s.bonds = s.bonds.filter(function (b) {
      if (b.due > d) return true;
      post(s, 'bank', b.amt, 'Treasury bill matured');
      post(s, 'bank', bondReturn(b.amt, b.rate), 'Treasury bill interest');
      log(s, 'A treasury bill matured: ' + naira(b.amt + bondReturn(b.amt, b.rate)) + ' is back in your savings.', 'good');
      return false;
    });
  }

  function joinAjo(s, contrib) {
    if (AJO_SIZES.indexOf(contrib) < 0) return fail('Pick one of the contribution sizes.');
    if (s.ajo) return fail('You are already in an ajo.');
    if (s.rules >= 20 && s.ajoBan > week(s)) return fail('No ajo will take you back yet: you walked out on the last one.');
    s.ajo = { contrib: contrib, slot: 1 + Math.floor(rand(s) * AJO_MEMBERS), round: 0, paid: 0, received: false };
    log(s, 'You joined a ' + naira(contrib) + '/week ajo with 5 market women. Your turn to collect is week ' + s.ajo.slot + ' of ' + AJO_MEMBERS + '.', 'good');
    return ok('Joined. Contributions start Monday.');
  }

  function weeklyAjo(s) {
    var a = s.ajo;
    if (!a) return;
    a.round++;
    if (!pay(s, a.contrib, 'Ajo contribution')) {
      log(s, 'You missed your ajo contribution. The group has thrown you out and the collector is keeping what you paid.', 'bad');
      applyFx(s, { social: -20, stress: 15 });
      // Rules 20: after collecting, you still owe the rest of the cycle, and no ajo takes you back for 8 weeks.
      if (s.rules >= 20) { if (a.received) { var owe = a.contrib * Math.max(0, AJO_MEMBERS - a.round + 1); if (owe) addDebt(s, owe, 'Ajo contributions you still owe'); } s.ajoBan = week(s) + 8; }
      s.ajo = null;
      return;
    }
    a.paid += a.contrib;
    if (!a.received && rand(s) < 0.012) {
      log(s, 'The ajo collector has disappeared with everyone\'s money. You lost ' + naira(a.paid) + '.', 'bad');
      s.ajo = null;
      return;
    }
    if (a.round === a.slot) {
      var pot = a.contrib * (AJO_MEMBERS - 1); // collector keeps one share as commission
      earn(s, pot, 'Ajo payout');
      a.received = true;
      log(s, 'It is your turn. You collected ' + naira(pot) + ' from the ajo.', 'good');
    }
    if (a.round >= AJO_MEMBERS) {
      unlock(s, 'ajo');
      log(s, 'Ajo cycle complete.', 'info');
      s.ajo = null;
    }
  }

  function loanLimit(s, kind) {
    if (kind === 'coop') {
      if (!s.job || s.stats.shifts < 10) return 0;
      return roundTo(D.CAREERS[s.job.id].pay[s.job.level] * 10 * cbnOf(s, 'coop', 1), 1000);
    }
    return LOANS[kind].max;
  }

  function loanRate(s, kind) { var m = cbnOf(s, 'loan', 1); return m === 1 ? LOANS[kind].rate : Math.round(LOANS[kind].rate * m * 10000) / 10000; }
  function takeLoan(s, kind, amt) {
    var L = LOANS[kind];
    if (!L) return fail('Unknown loan.');
    amt = Math.floor(amt);
    if (s.loans.some(function (l) { return l.kind === kind && l.bal > 0; })) return fail('Repay your current ' + L.name + ' first.');
    var max = loanLimit(s, kind);
    if (!max) return fail(kind === 'coop' ? 'You need a job and 10 shifts to join the cooperative.' : 'Not available.');
    if (!(amt > 0) || amt > max) return fail('You can borrow up to ' + naira(max) + '.');
    s.alerts = [];
    post(s, 'bank', amt, L.name);
    var rate = loanRate(s, kind);
    s.loans.push({ kind: kind, name: L.name, bal: amt, rate: rate, weeksLeft: L.weeks, principal: amt });
    log(s, 'Borrowed ' + naira(amt) + ' (' + L.name + ', ' + (Math.round(rate * 1000) / 10) + '% a week, ' + L.weeks + ' weeks).', 'info');
    return ok('Loan paid into your bank.');
  }

  function repayLoan(s, i, amt) {
    var l = s.loans[i];
    if (!l || l.bal <= 0) return fail('No such loan.');
    if (s.rules >= 16 && l.rate && !l.ticked) { l.bal = Math.round(l.bal * (1 + l.rate)); l.ticked = true; } // a week's interest is owed however soon you repay
    amt = Math.min(Math.floor(amt), l.bal);
    if (!(amt > 0)) return fail('Enter an amount.');
    s.alerts = [];
    if (!pay(s, amt, 'Repay ' + l.name)) return fail('Not enough money.');
    l.bal -= amt;
    cleanLoans(s);
    return ok('Repaid ' + naira(amt) + '.');
  }

  function cleanLoans(s) {
    var had = s.loans.length;
    s.loans = s.loans.filter(function (l) { return l.bal > 0; });
    if (had && !s.loans.length) unlock(s, 'debt_free');
  }

  function weeklyLoans(s) {
    s.loans.forEach(function (l) {
      if (l.bal <= 0) return;
      if (l.rate) l.bal = Math.round(l.bal * (1 + l.rate));
      l.ticked = true;
      l.weeksLeft--;
      if (l.weeksLeft > 0) return;
      if (l.kind === 'app') {
        applyFx(s, { social: -25, stress: 25 });
        Object.keys(s.friends).forEach(function (k) { s.friends[k].lvl = Math.max(0, s.friends[k].lvl - 5); });
        log(s, 'QuickCash has messaged everyone in your contacts calling you a thief. You owe ' + naira(l.bal) + '.', 'bad');
      } else {
        var taken = payPartial(s, l.bal, 'Overdue ' + l.name + ' (auto-debit)');
        l.bal -= taken;
        if (l.bal > 0) { applyFx(s, { stress: 15 }); log(s, 'The ' + l.name + ' officer came to your house. You still owe ' + naira(l.bal) + '.', 'bad'); }
      }
    });
    cleanLoans(s);
  }

  /* ---------- assets ---------- */

  // site is optional: lives recorded before sites existed buy without one.
  function buyBusiness(s, id, site) {
    var b = D.BUSINESSES[id];
    if (!b) return fail('Unknown business.');
    if (s.rules >= 30 && s.pending.length) return fail('Decide on the open event first.'); // a business decision may be waiting
    if (b.minRules && !(s.rules >= b.minRules)) return fail('Unknown business.');
    var SI = site != null ? D.BUSINESS_SITES[site] : null, abroad = SI && visitOnly(site);
    if (SI && SI.rules && !(s.rules >= SI.rules)) return fail('Pick a district for your business.');
    if (SI && s.rules >= 42 && districtCity(site) !== cityOf(s)) return fail('Go to ' + D.CITIES[districtCity(site)].name + ' to open a business there.');
    if (abroad && s.rules >= 42 && !D.BIZ_LICENCES[districtCity(site)] && s.residence !== districtCity(site)) return fail('Only people who live in ' + D.CITIES[districtCity(site)].name + ' can open a business there.');
    if (abroad && s.rules >= 41 && !(s.rules >= 42 && s.residence === districtCity(site)) && !(s.bizLicence && s.bizLicence[districtCity(site)])) return fail('You need a ' + D.BIZ_LICENCES[districtCity(site)].name + ' first (get it in ' + D.BIZ_LICENCES[districtCity(site)].where + ').');
    if (site != null && (!SI || !districtOpen(s, site) || (abroad && !(s.rules >= 41)))) return fail('Pick a district for your business.');
    if (s.rules >= 20 && site == null) return fail('Pick a district for your business.');
    if ((site != null || s.rules >= 20) && s.businesses.length >= 12) return fail('You run 12 businesses already.');
    var cost = price(s, b.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + b.name)) return fail('You need ' + naira(cost) + '.');
    var rec = { id: id, paid: cost, visit: day(s) };
    if (site != null) { rec.site = site; rec.level = 1; }
    s.businesses.push(rec);
    log(s, 'You now own a ' + b.name + '. It pays out at 18:00 daily. Visit at least weekly or staff will chop the money.', 'good');
    return finish(s, ok('Business bought.'));
  }

  function sellBusiness(s, i) {
    var b = s.businesses[i];
    if (!b) return fail('No such business.');
    if (s.rules >= 30 && s.pending.length) return fail('Decide on the open event first.');
    var v = roundTo(b.paid * 0.6, 50);
    s.alerts = [];
    s.businesses.splice(i, 1);
    earn(s, v, 'Sold ' + D.BUSINESSES[b.id].name);
    return finish(s, ok('Sold for ' + naira(v) + '.'));
  }

  function businessName(b) { var g = D.BUSINESS_GROWTH[b.id]; return g && b.level ? g.names[b.level - 1] : D.BUSINESSES[b.id].name; }
  function upgradeCost(s, b) { return b.level && b.level < 3 ? price(s, D.BUSINESSES[b.id].price * D.BUSINESS_LEVEL.cost[b.level]) : 0; }
  function managerPay(s, b) { return roundTo(D.BUSINESSES[b.id].daily * 0.08 * 7 * s.econ.infl * D.BUSINESS_LEVEL.mult[(b.level || 1) - 1], 500); }

  function upgradeBusiness(s, i) {
    var b = s.businesses[i];
    if (!b) return fail('No such business.');
    if (!b.level) return fail('Rebuild it on a site to grow it.');
    if (b.level >= 3) return fail('Already as big as it gets.');
    var cost = upgradeCost(s, b), from = businessName(b);
    s.alerts = [];
    if (!pay(s, cost, 'Business upgrade: ' + from)) return fail('The upgrade costs ' + naira(cost) + '.');
    b.level++; b.paid += cost;
    log(s, 'Your ' + from + ' is now a ' + businessName(b) + '.', 'good');
    return finish(s, ok('Upgraded to ' + businessName(b) + '.'));
  }
  function hireManager(s, i) {
    var b = s.businesses[i];
    if (!b) return fail('No such business.');
    if (!b.level) return fail('Rebuild it on a site to hire a manager.');
    if (b.manager) return fail('It already has a manager.');
    if (s.rules >= 16) { // the first part-week is paid at hire, so hire-and-fire is never free
      var left = 7 - dow(s), w0 = Math.round(managerPay(s, b) * left / 7);
      if (w0 && !canAfford(s, w0)) return fail('The first part-week of salary is ' + naira(w0) + '.');
      s.alerts = []; if (w0) pay(s, w0, 'Manager salary (first part-week): ' + businessName(b));
    }
    b.manager = true;
    return ok('Hired. A manager costs ' + naira(managerPay(s, b)) + ' a week; no more weekly visits needed.');
  }
  function fireManager(s, i) {
    var b = s.businesses[i];
    if (!b || !b.manager) return fail('No manager to let go.');
    b.manager = false; if (s.rules < 16) b.visit = day(s);
    return ok('You let the manager go. Visit at least weekly from now on.');
  }
  function weeklyBusinessCosts(s) {
    s.businesses.forEach(function (b) {
      if (!b.site) return;
      var nm = businessName(b), rent = price(s, D.BUSINESS_SITES[b.site].rent * (b.level || 1));
      pay(s, rent, 'Shop rent: ' + nm) || addDebt(s, rent, 'Shop rent: ' + nm);
      if (b.manager) { var w = managerPay(s, b); pay(s, w, 'Manager salary: ' + nm) || addDebt(s, w, 'Manager salary: ' + nm); }
    });
  }
  // Estimated daily payout for the UI (no randomness).
  function businessEstimate(s, b) {
    var def = D.BUSINESSES[b.id], v = def.daily * s.econ.infl;
    if (b.site) v *= D.BUSINESS_SITES[b.site].mult;
    if (b.level > 1) v *= D.BUSINESS_LEVEL.mult[b.level - 1];
    if (b.manager) v *= 0.9;
    if (s.econ.cbn === 'builder') v *= D.CBN.builder.biz;
    return roundTo(v, 50);
  }

  function visitBusinesses(s) {
    if (!s.businesses.length) return fail('You do not own a business.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; var d0 = day(s);
    advance(s, 120);
    s.businesses.forEach(function (b) { b.visit = day(s); });
    applyFx(s, { stress: 4 });
    if (s.rules >= 21) goalTick(s, 'shop', null, d0);
    return finish(s, ok('You checked the books and the staff. Everything is in order.'));
  }

  function businessPayout(s) {
    if (s.rules >= 36 && s.stalls) Object.keys(s.stalls).forEach(function (k) { if (s.stalls[k].last < day(s)) delete s.stalls[k]; }); // past festivals
    if (!s.businesses.length) return;
    var d = dow(s), total = 0, notes = [];
    s.businesses.forEach(function (b) {
      var def = D.BUSINESSES[b.id];
      var v = def.daily * s.econ.infl * (0.7 + rand(s) * 0.6);
      if (b.site) v *= D.BUSINESS_SITES[b.site].mult;
      if (b.level > 1) v *= D.BUSINESS_LEVEL.mult[b.level - 1];
      if (b.manager) v *= 0.9; // the manager's cut
      if (s.econ.cbn === 'builder') v *= D.CBN.builder.biz;
      if (def.weekend) v *= (d >= 4 ? 2.2 : 0.3);
      if (def.weekdays) v *= (d <= 4 ? 1.3 : 0.2); // schools: term days only
      if (def.december && isDecember(s)) v *= def.december;
      if (monthIndex(s) === 0) v *= 0.75;
      if (!b.manager && day(s) - b.visit > 7) { v *= 0.45; notes.push(businessName(b) + ' staff are stealing'); }
      if (s.rules >= 30 && b.mods && b.mods.length) { b.mods = b.mods.filter(function (m) { return m.until > day(s); }); b.mods.forEach(function (m) { v *= m.x; }); } // rules 30: decisions
      if (def.power && !s.power) v -= def.daily * 0.12 * s.econ.fuel * s.econ.infl * (b.level > 1 ? D.BUSINESS_LEVEL.mult[b.level - 1] : 1);
      if (def.risky && rand(s) < 0.05) { v -= def.daily * 1.5; notes.push('union and LASTMA "dues" on the bus'); }
      if (s.rules >= 36 && s.stalls && v > 0) { var dd0 = day(s), stl = Object.keys(s.stalls).filter(function (k) { var x = s.stalls[k]; return x.bid === b.id && (s.rules < 39 || (x.paid === b.paid && x.site === (b.site || null))) && x.first <= dd0 && x.last >= dd0 && !x['d' + dd0]; })[0];
        if (stl) { var X = s.stalls[stl]; X['d' + dd0] = 1; if (rand(s) < 0.25) { v *= 1.25; notes.push('a rival stall undercut your festival stall'); } else v *= 2; } } // one stall boost per business per day
      total += v;
    });
    total = roundTo(total, 50);
    if (total > 0) {
      earn(s, total, 'Business payout');
      if (s.rules >= 7) { var levy = roundTo(total * 0.12, 50); if (levy) post(s, 'cash', -levy, 'Business levies (state and council)'); }
    }
    else if (total < 0) { var lost = payPartial(s, -total, 'Business running costs'); if (lost < -total) addDebt(s, -total - lost, 'Business suppliers'); }
    if (notes.length) log(s, 'Business: ' + notes.join('; ') + '.', 'bad');
  }

  function buyProperty(s, id) {
    var p = D.PROPERTIES[id];
    if (!p || p.hidden) return fail('Unknown property.');
    if (s.rules >= 42 && cityOf(s) !== 'lagos') return fail('This is Lagos property. Buy it when you are in Lagos.');
    // Lekki Hyde Park: one home per zone, whether bought ready-built or built on its plot.
    var hz = p.hpZone || (p.hydepark && Object.keys(D.HYDE_PARK.zones).filter(function (z) { return D.HYDE_PARK.zones[z].house === id; })[0]);
    if (hz) {
      var Z = D.HYDE_PARK.zones[hz], has = function (pid) { return s.properties.some(function (x) { return x.id === pid; }); };
      if (s.hpBuild && s.hpBuild[hz]) return fail('You are already building in ' + Z.name + '.');
      if (has(Z.house)) return fail('You already own a home in ' + Z.name + '.');
      if (has(Z.plot)) return fail('You already own the plot in ' + Z.name + '. Build on it.');
    }
    var cost = price(s, p.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + p.name)) return fail('You need ' + naira(cost) + '.');
    s.properties.push({ id: id, value: cost });
    log(s, 'Omo! You now own a ' + p.name + '. Make sure the C of O is real.', 'good');
    if (p.house) unlock(s, 'landlord');
    if (id === 'banana_island') unlock(s, 'banana');
    if (p.hydepark) unlock(s, 'hyde_park');
    return finish(s, ok('Property bought.' + (p.home ? ' Move in from the homes list (no rent), or let it and collect ' + naira(roundTo(p.weekly * s.econ.infl, 50)) + ' a week.' : '')));
  }

  /* ---------- building your own house on the Ikorodu plot ---------- */
  function buildInfo(s) {
    var B = D.BUILD, hasPlot = s.properties.some(function (p) { return p.id === 'iko_plot'; }), b = s.build;
    var built = s.properties.some(function (p) { return p.id === 'built_house'; });
    var next = built ? null : B.stages[b ? b.done : 0];
    return { hasPlot: hasPlot, built: built, done: b ? b.done : 0, stages: B.stages, working: !!(b && b.working), readyIn: b && b.working ? Math.max(0, b.ready - day(s)) : 0,
      next: next, cost: next ? price(s, next.cost) + (!b ? price(s, B.levy) : 0) : 0, levy: !b ? price(s, B.levy) : 0, why: buildBlock(s) };
  }
  function buildBlock(s) {
    var b = s.build, B = D.BUILD;
    if (s.properties.some(function (p) { return p.id === 'built_house'; })) return 'Your house is finished';
    if (!s.properties.some(function (p) { return p.id === 'iko_plot'; })) return 'Buy the plot of land in Ikorodu first';
    if (b && b.working) return 'The ' + B.stages[b.done].name.toLowerCase() + ' is still going on';
    if (s.loc !== 'ikorodu') return 'Visit the site in Ikorodu to start the next stage';
    var cost = price(s, B.stages[b ? b.done : 0].cost) + (!b ? price(s, B.levy) : 0);
    if (!canAfford(s, cost)) return 'This stage needs ' + naira(cost);
    return busyBlock(s);
  }
  function buildStage(s) {
    var why = buildBlock(s); if (why) return fail(why + '.');
    if (s.rules >= 42 && cityOf(s) !== 'lagos') return fail('Your plot is in Lagos. Build when you are in Lagos.');
    var B = D.BUILD, first = !s.build;
    s.alerts = [];
    if (first) {
      pay(s, price(s, B.levy), 'Omo-onile development levy');
      log(s, '🏗️ The omo-onile came to "greet" the land. You paid their development levy (' + naira(price(s, B.levy)) + ') so work can start in peace.', 'info');
      s.build = { done: 0, working: false, ready: -1, spent: 0 };
    }
    var st = B.stages[s.build.done], cost = price(s, st.cost);
    pay(s, cost, 'Building: ' + st.name);
    s.build.spent += cost; s.build.working = true; s.build.ready = day(s) + st.days;
    advance(s, 60);
    return finish(s, ok(st.icon + ' ' + st.name + ' has started. The site manager says ' + st.days + ' days, "by God\'s grace".'));
  }
  // Each new day: a stage that is due is finished; the last one turns the plot into a house.
  function buildTick(s) {
    var b = s.build, B = D.BUILD;
    if (!b || !b.working || day(s) < b.ready) return;
    var st = B.stages[b.done];
    b.working = false; b.done++;
    if (b.done < B.stages.length) { log(s, '🏗️ ' + st.name + ' is done. Visit the site in Ikorodu to start the ' + B.stages[b.done].name.toLowerCase() + '.', 'good'); return; }
    var plot = s.properties.filter(function (p) { return p.id === 'iko_plot'; })[0];
    s.properties = s.properties.filter(function (p) { return p !== plot; });
    s.properties.push({ id: 'built_house', value: roundTo((plot ? plot.value : 0) + b.spent * 0.9, 1000) });
    unlock(s, 'builder'); unlock(s, 'landlord');
    log(s, '🏠 Your house in Ikorodu is finished! Move in from the Money tab (no rent, ever), or let tenants pay you ' + naira(price(s, D.PROPERTIES.built_house.weekly)) + ' a week.', 'ach');
  }

  /* ---------- Lekki Hyde Park: build your own in any zone (new recorded call hb) ---------- */
  function hpInfo(s, zone) {
    var H = D.HYDE_PARK, Z = H.zones[zone]; if (!Z) return { why: 'No such zone' };
    var hasPlot = s.properties.some(function (p) { return p.id === Z.plot; }), b = s.hpBuild && s.hpBuild[zone];
    var built = s.properties.some(function (p) { return p.id === Z.house; });
    var full = price(s, D.PROPERTIES[Z.house].price), done = b ? b.done : 0, next = built && !b ? null : H.stages[done];
    var cost = next ? Math.round(full * next.share / 1000) * 1000 + (!b ? Math.round(full * H.approval / 1000) * 1000 : 0) : 0;
    var why = '';
    if (built && !b) why = 'You already own a house here';
    else if (!hasPlot && !b) why = 'Buy the plot first';
    else if (b && b.working) why = 'The ' + H.stages[done].name.toLowerCase() + ' is still going on';
    else if (s.loc !== H.district) why = 'Visit the site in ' + D.DISTRICTS[H.district].name + ' to start the next stage';
    else if (!canAfford(s, cost)) why = 'This stage needs ' + naira(cost);
    else why = busyBlock(s) || '';
    return { zone: zone, hasPlot: hasPlot, built: built, done: done, working: !!(b && b.working), readyIn: b && b.working ? Math.max(0, b.ready - day(s)) : 0, next: next, cost: cost, approval: !b ? Math.round(full * H.approval / 1000) * 1000 : 0, why: why };
  }
  function hpBuild(s, zone) {
    var q = hpInfo(s, zone);
    if (q.why) return fail(q.why + '.');
    if (s.rules >= 42 && cityOf(s) !== 'lagos') return fail('Lekki Hyde Park is in Lagos. Build when you are in Lagos.');
    var H = D.HYDE_PARK, Z = H.zones[zone];
    s.alerts = [];
    s.hpBuild = s.hpBuild || {};
    if (!s.hpBuild[zone]) {
      pay(s, q.approval, 'Estate building approval, ' + Z.name);
      s.hpBuild[zone] = { done: 0, working: false, ready: -1, spent: q.approval };
      q.cost -= q.approval;
    }
    var b = s.hpBuild[zone], st = H.stages[b.done];
    pay(s, q.cost, 'Building in ' + Z.name + ': ' + st.name);
    b.spent += q.cost; b.working = true; b.ready = day(s) + st.days;
    advance(s, 60);
    return finish(s, ok(st.icon + ' ' + st.name + ' has started in ' + Z.name + '. The estate says ' + st.days + ' days.'));
  }
  function hpBuildTick(s) {
    var H = D.HYDE_PARK;
    Object.keys(s.hpBuild).forEach(function (zone) {
      var b = s.hpBuild[zone], Z = H.zones[zone];
      if (!b.working || day(s) < b.ready) return;
      var st = H.stages[b.done]; b.working = false; b.done++;
      if (b.done < H.stages.length) { log(s, '🏗️ ' + st.name + ' is done in ' + Z.name + '. Visit the site to start the ' + H.stages[b.done].name.toLowerCase() + '.', 'good'); return; }
      var plot = s.properties.filter(function (p) { return p.id === Z.plot; })[0];
      s.properties = s.properties.filter(function (p) { return p !== plot; });
      s.properties.push({ id: Z.house, value: roundTo((plot ? plot.value : 0) + b.spent * 0.95, 1000), built: true });
      delete s.hpBuild[zone];
      unlock(s, 'builder'); unlock(s, 'landlord'); unlock(s, 'hyde_park');
      log(s, '🏡 Your ' + D.PROPERTIES[Z.house].name + ' is finished! Move in from the homes list, or let it.', 'ach');
    });
  }

  // Detty December (rules 14): diaspora relatives come home and expect to be shown around.
  var IJGB_FROM = ['Houston', 'Atlanta', 'London', 'Manchester', 'Toronto', 'Dublin', 'Johannesburg'], IJGB_WHO = ['cousin', 'aunty', 'uncle', 'childhood friend'];
  function weeklyDetty(s) {
    if (!isDecember(s) || rand(s) >= 0.6) return;
    var who = 'your ' + pick(s, IJGB_WHO) + ' ' + pick(s, D.KID_NAMES), from = pick(s, IJGB_FROM);
    queue(s, { id: 'ijgb', who: who, title: 'IJGB in the house', text: 'Just got back from ' + from + ': ' + who + ' is in Lagos for Detty December and wants to "see the real Lagos".',
      options: ['Show them around (' + naira(price(s, 30000)) + ')', 'Bring them home for jollof (' + naira(price(s, 8000)) + ')', 'Hide: you are broke'] });
  }

  function weeklyProperty(s) {
    s.properties.forEach(function (p) {
      var def = D.PROPERTIES[p.id];
      p.value = roundTo(p.value * (def.house ? 1.006 : 1.012), 1000);
      if (def.weekly && !(def.home && s.home === def.home)) earn(s, roundTo(def.weekly * s.econ.infl, 50), 'Tenant rent: ' + def.name);
      if (def.charge) { var ch = roundTo(def.charge * s.econ.infl, 50); pay(s, ch, 'Estate service charge: ' + def.name) || addDebt(s, ch, 'Estate service charge'); }
    });
  }

  function buyCar(s) {
    if (s.car) return fail('You already have a car.');
    var cost = price(s, D.CAR.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + D.CAR.name)) return fail('You need ' + naira(cost) + '.');
    s.car = true;
    log(s, 'You bought a ' + D.CAR.name + '. Fuel, mechanic and LASTMA are now your problem.', 'good');
    return finish(s, ok('Car bought.'));
  }

  function wait(s, mins) {
    if (s.pending.length) return fail('Decide on the open event first.');
    mins = Math.max(STEP, Math.min(24 * 60, ceilTo(mins | 0, STEP)));
    s.alerts = [];
    advance(s, mins);
    return finish(s, ok(fmtMins(mins) + ' passes.'));
  }

  /* ---------- love and family (rules 6+) ---------- */

  var PARTNER_NAMES = ['Tolu', 'Ifeoma', 'Kemi', 'Zara', 'Amaka', 'Funmi', 'Ngozi', 'Bola', 'Seun', 'Chidi', 'Dayo', 'Obinna', 'Tobi', 'Segun', 'Ike', 'Musa', 'Halima', 'Uche'];
  var SCHOOLS = {
    public:  { name: 'public school', fee: 15000 },
    private: { name: 'private school', fee: 180000 },
    intl:    { name: 'international school', fee: 1800000 }
  };
  var WEDDINGS = {
    registry: { name: 'Registry wedding', price: 60000, aff: 5, social: 10 },
    owambe:   { name: 'Owambe wedding', price: 1500000, aff: 15, social: 40 },
    big:      { name: 'Big Lagos wedding', price: 8000000, aff: 25, social: 60 }
  };
  var DATE_SPOTS = {
    vi:       { label: 'Dinner date', cost: 15000, mins: 120, aff: 12, fx: { fun: 20, social: 20, hunger: 50 }, when: { from: 18, to: 23 } },
    lekki:    { label: 'Beach date', cost: 4000, mins: 180, aff: 10, fx: { fun: 30, social: 20 }, when: { from: 10, to: 18 } },
    ikeja:    { label: 'Cinema date', cost: 8000, mins: 150, aff: 9, fx: { fun: 30, social: 15 }, when: { from: 12, to: 23 } },
    surulere: { label: 'Suya and gist date', cost: 3000, mins: 90, aff: 6, fx: { fun: 15, social: 20, hunger: 25 }, when: { from: 17, to: 23 } },
    ikoyi:    { label: 'Gallery date', cost: 5000, mins: 120, aff: 8, fx: { fun: 20, social: 15 }, when: { from: 10, to: 18 } }
  };

  function loveActions(s) {
    var p = s.partner;
    if (s.rules < 6 || !p) return [];
    var out = [];
    if (homeDistrict(s) === s.loc && p.stage !== 'married') out.push({ id: 'love_call', label: 'Call ' + p.name, mins: 30, fx: { social: 8, fun: 4 }, special: 'love_call' });
    if (homeDistrict(s) === s.loc && p.stage === 'married') out.push({ id: 'love_home', label: 'Quality time with ' + p.name, mins: 60, fx: { social: 15, fun: 10, stress: -10 }, special: 'love_call' });
    var spot = DATE_SPOTS[s.loc];
    if (spot) out.push({ id: 'love_date', label: spot.label + ' with ' + p.name, mins: spot.mins, cost: spot.cost, fx: spot.fx, when: spot.when, special: 'love_date', aff: spot.aff });
    return out;
  }

  specials.love_call = function (s) {
    var p = s.partner;
    if (p.called === day(s)) return 'A second call today: a short catch-up with ' + p.name + '. Good for your social life, but it will not bring you closer than the first call did.';
    p.called = day(s); p.contact = day(s);
    p.aff = Math.min(100, p.aff + 4);
    return p.name + ' was happy to hear from you (' + p.aff + '/100).';
  };
  specials.love_date = function (s, a) {
    var p = s.partner;
    var gain = p.dated === day(s) ? 2 : a.aff + Math.floor(skillLevel(s, 'charisma') / 2);
    p.dated = day(s); p.contact = day(s);
    p.aff = Math.min(100, p.aff + gain);
    return 'Lovely time with ' + p.name + ' (' + p.aff + '/100).';
  };

  function dailyLove(s) {
    var p = s.partner;
    if (!p) return;
    var quiet = day(s) - p.contact;
    if (quiet > 2) p.aff = Math.max(0, p.aff - (p.stage === 'married' ? 1 : 3));
    if (p.aff <= 0) {
      log(s, p.stage === 'married' ? 'You and ' + p.name + ' have separated. The house feels empty.' : p.name + ' has stopped replying. It is over.', 'bad');
      applyFx(s, { stress: p.stage === 'married' ? 30 : 15, social: -15 });
      s.partner = null;
    }
  }

  // Rules 30: a child's age on the game's compressed clock (two weeks a year), for children born in rules 30 lives.
  var KID_YEAR = 14;
  function kidAge(s, k) { return k && k.v === 30 ? Math.floor((day(s) - k.born) / KID_YEAR) : null; }
  function kidStage(s, k) {
    var a = kidAge(s, k); if (a == null) return null;
    if (k.out) return k.wed ? 'married' : k.path === 'uni' ? 'graduate, working' : 'working';
    if (a >= 18) return k.path === 'uni' ? 'at university' : k.path === 'trade' ? 'learning a trade' : 'deciding what next';
    return a >= 3 ? 'at school' : 'at home';
  }
  function grownKids(s, k, i) {
    var a = kidAge(s, k), name = kidName(s, i);
    if (k.out) {
      var gift = price(s, k.path === 'uni' ? 2800 : 2200); earn(s, gift, 'A little something from ' + name);
      if (!k.wed && a >= (k.path === 'uni' ? 24 : 20) && !s.pending.some(function (e) { return e.id === 'kidwedding'; }) && rand(s) < 0.2) queue(s, { id: 'kidwedding', kid: i, title: name + ' is getting married', text: name + ' wants your blessing, and the families are planning the day. What will you give?', options: ['A generous gift (' + naira(price(s, 250000)) + ')', 'Something small (' + naira(price(s, 40000)) + ')', 'Just your blessing'] });
      return;
    }
    if (!k.path && !s.pending.some(function (e) { return e.id === 'kidfuture' && e.kid === i; })) { queue(s, { id: 'kidfuture', kid: i, title: name + ' is 18', text: 'School is finished. What next for ' + name + '?', options: ['University (' + naira(price(s, D.KID_FUTURES.uni.fee)) + ' a year for 4 years)', 'Learn a trade (' + naira(price(s, D.KID_FUTURES.trade.fee)) + ' once)', 'Start work now'], subs: ['A degree, then a better job and more sent home', 'Two years as an apprentice, then work', 'Moves out now and starts sending a little home'] }); return; }
    if (k.path === 'uni') { if (a >= 22) { k.out = true; unlock(s, 'graduate_kid'); applyFx(s, { fun: 20, social: 10 }); log(s, '🎓 ' + name + ' graduated! A job offer came the same month, and they are moving out.', 'good'); } else if (day(s) >= k.nextFees) { var uf = price(s, D.KID_FUTURES.uni.fee); if (!pay(s, uf, 'University fees for ' + name)) { addDebt(s, uf, 'University fees'); applyFx(s, { stress: 15 }); } k.nextFees = day(s) + KID_YEAR; } } // a year's fees each kid-year: four in all
    else if (k.path === 'trade' && a >= 20) { k.out = true; log(s, '🧰 ' + name + ' finished the apprenticeship and opened a small workshop. They are moving out.', 'good'); }
  }
  function weeklyFamily(s) {
    s.kids.forEach(function (k, i) {
      if (k.v === 30 && s.rules >= 30 && (k.out || kidAge(s, k) >= 18)) { grownKids(s, k, i); return; } // rules 30: grown up
      var cost = price(s, 4000);
      if (!pay(s, cost, 'Childcare and food')) addDebt(s, cost, 'Childcare');
      if (day(s) >= k.nextFees) {
        if (!k.school) queue(s, { id: 'school', title: 'Choose a school', text: 'Your child is starting school. Fees are per 12-week term.', options: ['Public school (' + naira(price(s, SCHOOLS.public.fee)) + ')', 'Private school (' + naira(price(s, SCHOOLS.private.fee)) + ')', 'International school (' + naira(price(s, SCHOOLS.intl.fee)) + ')'], kid: i });
        else chargeFees(s, k);
      }
    });
    var p = s.partner;
    if (p && p.stage === 'married' && s.kids.length < 3 && week(s) >= s.babyPause && week(s) - p.since >= 4 && rand(s) < 0.07) {
      queue(s, { id: 'baby', title: 'Big news', text: p.name + ' thinks it is time to start a family. Ready?', options: ['We are ready', 'Not yet'] });
    }
  }

  // Rules 30: one business decision some weeks, about one of your businesses. Odds are shown; no gamble pays on average.
  function weeklyBusinessDecisions(s) {
    if (!s.businesses.length || s.over || rand(s) >= 0.25) return;
    var i = Math.floor(rand(s) * s.businesses.length), b = s.businesses[i], def = D.BUSINESSES[b.id], r = rand(s), nm = businessName(b);
    var stake = price(s, roundTo(def.daily * 3, 1000));
    if (r < 0.3) queue(s, { id: 'bizevent', kind: 'contract', b: i, stake: stake, title: 'A big order for ' + nm, text: 'A company wants a large order this week. You pay for the stock up front (' + naira(stake) + ').', options: ['Take the order', 'Let it go'], subs: ['60% chance of being paid ' + naira(roundTo(stake * 1.5, 50)) + '; otherwise the stock is lost', 'Nothing happens'] });
    else if (r < 0.5 && b.manager) queue(s, { id: 'bizevent', kind: 'theft', b: i, title: 'Money missing at ' + nm, text: 'The books do not add up. Your manager has been skimming.', options: ['Sack the manager', 'Give a warning'], subs: ['No manager: visit at least weekly', 'Takings down 20% for a week, maybe longer'] });
    else if (r < 0.75) queue(s, { id: 'bizevent', kind: 'rival', b: i, title: 'A rival opens near ' + nm, text: 'A new place opened down the road with cheaper prices.', options: ['Cut your prices', 'Ignore them'], subs: ['Takings down 15% for two weeks, customers stay', '40% chance takings fall 40% for three weeks'] });
    else queue(s, { id: 'bizevent', kind: 'inspect', b: i, stake: roundTo(stake / 3, 50), title: 'An inspection at ' + nm, text: 'Fire and safety officers found problems with the wiring and the exit.', options: ['Fix it properly (' + naira(roundTo(stake / 3, 50)) + ')', '"Settle" the inspector (' + naira(roundTo(stake * 0.1, 50)) + ')'], subs: ['Done and signed', '30% chance a senior officer seals the shop for three days'] });
  }
  // Rules 30: a chief has duties. Every third week the palace calls on you.
  function weeklyTitle(s) {
    if (!s.title || s.over || week(s) % 3 !== 0 || rand(s) >= 0.7) return;
    var keys = Object.keys(D.CHIEF_DUTIES), k = keys[Math.floor(rand(s) * keys.length)], CD = D.CHIEF_DUTIES[k];
    queue(s, { id: 'chiefduty', kind: k, title: titledName(s) + ', the palace calls', text: CD.text, options: [CD.yes + (CD.cost ? ' (' + naira(price(s, CD.cost)) + ')' : ''), 'Send your apologies'], subs: [CD.sub, (s.titleRefusals || 0) >= 2 ? 'The elders will take away your title\'s status' : 'The elders will remember'] });
  }
  function chargeFees(s, k) {
    // Report cards only come for children whose homework you have helped with (a newer system).
    if (k.hw !== undefined) reportCard(s, k);
    var fee = price(s, SCHOOLS[k.school].fee);
    if (!pay(s, fee, 'School fees (' + SCHOOLS[k.school].name + ')')) { addDebt(s, fee, 'School fees'); applyFx(s, { stress: 20 }); }
    k.nextFees = day(s) + 84;
  }

  /* ---------- children: homework, outings and report cards ---------- */
  // Siblings never share a name: walk on from the seeded pick past older siblings' names.
  function kidName(s, i) {
    var k = s.kids[i]; if (!k) return '';
    var N = D.KID_NAMES, j = parseInt(fnv(s.seed + ':kid:' + k.born + ':' + i), 16) % N.length, taken = {};
    for (var b = 0; b < i; b++) taken[kidName(s, b)] = 1;
    while (taken[N[j]]) j = (j + 1) % N.length;
    return N[j];
  }
  function homeworkBlock(s, i) {
    var k = s.kids[i];
    if (!k) return 'No such child';
    if (!k.school) return kidName(s, i) + ' has not started school yet';
    if (kidAge(s, k) >= 18) return kidName(s, i) + ' has finished school';
    if (homeDistrict(s) !== s.loc) return 'Homework is done at home';
    if (dow(s) > 4) return 'Homework is for school nights (Monday to Friday)';
    var h = hour(s); if (h < 17 || h >= 21) return 'Homework time is 17:00 to 21:00';
    if (k.hwDay === day(s)) return 'Homework is done for today';
    if (s.needs.energy < 15) return 'Too tired';
    return busyBlock(s);
  }
  function helpHomework(s, i) {
    var why = homeworkBlock(s, i); if (why) return fail(why + '.');
    var k = s.kids[i];
    s.alerts = [];
    k.hw = (k.hw || 0) + 1; k.hwDay = day(s); k.bond = Math.min(100, (k.bond || 0) + 3);
    advance(s, 60); applyFx(s, { social: 6, stress: 3, energy: -5 });
    return finish(s, ok('📚 You did homework with ' + kidName(s, i) + '. ' + ['Long division, and a lot of patience.', 'A Basic Science project on the water cycle.', 'Reading practice: ' + kidName(s, i) + ' read you a whole story.', 'Spellings for Friday\'s test.'][k.hw % 4]));
  }
  function outingBlock(s, i) {
    var k = s.kids[i];
    if (!k) return 'No such child';
    if (k.out) return kidName(s, i) + ' has moved out';
    if (cityOf(s) !== districtCity(homeDistrict(s))) return 'Outings are in your home city';
    if (dow(s) < 5) return 'Outings are at the weekend';
    var h = hour(s); if (h < 10 || h >= 18) return 'Outings are from 10:00 to 18:00';
    if (k.outWeek === week(s)) return 'One outing a week';
    if (!canAfford(s, price(s, 5000))) return 'An outing costs ' + naira(price(s, 5000));
    if (s.needs.energy < 25) return 'Too tired';
    return busyBlock(s);
  }
  function kidOuting(s, i) {
    var why = outingBlock(s, i); if (why) return fail(why + '.');
    var k = s.kids[i];
    s.alerts = [];
    pay(s, price(s, 5000), 'Family outing');
    k.outWeek = week(s); k.bond = Math.min(100, (k.bond || 0) + 10);
    if (k.hw === undefined && k.school) k.hw = 0; // report cards start once you are involved
    advance(s, 180); applyFx(s, { fun: 20, social: 15, stress: -10, energy: -8 });
    return finish(s, ok('🎡 A day out with ' + kidName(s, i) + ': ' + ['ice cream and the beach.', 'the zoo and puff-puff.', 'the cinema and popcorn.', 'the park and a football match.'][k.outWeek % 4]));
  }
  var GRADE_BONUS = { public: 0, private: 12, intl: 25 };
  function reportCard(s, k) {
    var i = s.kids.indexOf(k), name = kidName(s, i);
    var score = (GRADE_BONUS[k.school] || 0) + Math.min(45, (k.hw || 0) * 5) + (k.bond || 0) / 5 + parseInt(fnv(s.seed + ':rc:' + i + ':' + day(s)), 16) % 15;
    var grade = score >= 70 ? 'A' : score >= 55 ? 'B' : score >= 40 ? 'C' : score >= 25 ? 'D' : 'F';
    (k.reports = k.reports || []).push({ day: day(s), grade: grade });
    k.hw = 0;
    if (grade === 'A') { unlock(s, 'scholar'); applyFx(s, { fun: 10, stress: -5 }); log(s, '📜 ' + name + '\'s report card: straight A! The teacher says "A joy to teach."', 'good'); }
    else if (grade === 'F') { applyFx(s, { stress: 10 }); log(s, '📜 ' + name + '\'s report card: F. The teacher wants to see you. More homework help next term.', 'bad'); }
    else log(s, '📜 ' + name + '\'s report card: ' + grade + '.' + (grade === 'B' ? ' Very good.' : ' Room to improve.'), 'info');
  }
  function kidsInfo(s) {
    return (s.kids || []).map(function (k, i) {
      return { name: kidName(s, i), label: kidLabel(s, i), age: kidAge(s, k), stage: kidStage(s, k), school: k.school, feesIn: Math.max(0, k.nextFees - day(s)), bond: k.bond || 0, hw: k.hw || 0, last: k.reports && k.reports.length ? k.reports[k.reports.length - 1].grade : null, hwWhy: homeworkBlock(s, i), outWhy: outingBlock(s, i) };
    });
  }

  function weddingOptions(s) {
    var p = s.partner;
    return Object.keys(WEDDINGS).map(function (k) {
      var w = WEDDINGS[k], cost = price(s, w.price), o = { id: k, name: w.name, cost: cost };
      if (s.rules < 6 || !p) o.disabled = 'You are not in a relationship';
      else if (p.stage === 'married') o.disabled = 'Already married';
      else if (p.stage !== 'introduced') o.disabled = 'Do the family introduction first';
      else if (p.aff < 75) o.disabled = p.name + ' is not ready yet (' + p.aff + '/75)';
      else if (s.wwPlan && !s.wwPlan.done && day(s) <= s.wwPlan.date) o.disabled = 'Your white wedding is already booked';
      else if (!canAfford(s, cost)) o.disabled = 'Costs ' + naira(cost);
      return o;
    });
  }

  function marry(s, kind) {
    if (s.pending.length) return fail('Decide on the open event first.');
    var o = weddingOptions(s).filter(function (x) { return x.id === kind; })[0];
    if (!o) return fail('Pick a wedding.');
    if (o.disabled) return fail(o.disabled);
    s.alerts = [];
    if (!pay(s, o.cost, o.name)) return fail('Not enough money.');
    var w = WEDDINGS[kind], p = s.partner;
    advance(s, kind === 'registry' ? 180 : 600);
    p.stage = 'married'; p.since = week(s); p.contact = day(s);
    p.aff = Math.min(100, p.aff + w.aff);
    applyFx(s, { social: w.social, fun: 40, stress: kind === 'big' ? 15 : 0 });
    unlock(s, 'wedding');
    log(s, 'You married ' + p.name + ' (' + o.name + '). ' + p.name + ' now pays half the rent.', 'good');
    return finish(s, ok('Congratulations! You married ' + p.name + '.'));
  }

  /* ---------- live rooms: enter (rme), move between spots (rms), leave (rml) ---------- */
  function roomPlaceDistrict(id) { var R = D.ROOMS[id], pl = R && D.PLACES.filter(function (p) { return p.id === R.place; })[0]; return pl ? pl.district : null; }
  function roomIn(s, id) { return !!(s.room && s.room.id === id && s.t < s.room.until); }
  function roomBlock(s, id) {
    var R = D.ROOMS[id]; if (!R) return 'No such place';
    if (roomIn(s, id)) return 'You are already there';
    if (s.loc !== roomPlaceDistrict(id)) return 'Go to ' + D.DISTRICTS[roomPlaceDistrict(id)].name + ' first';
    if (R.club && !clubMember(s, R.club)) return 'Members only';
    var h = hour(s), openNow = R.to > 24 ? (h >= R.from || h < R.to - 24) : (h >= R.from && h < R.to);
    if (!openNow) return 'Open ' + pad2(R.from) + ':00–' + (R.to === 24 ? 'midnight' : pad2(R.to % 24) + ':00');
    if (roomFee(s, id) && !canAfford(s, roomFee(s, id))) return 'Entry is ' + naira(roomFee(s, id));
    return busyBlock(s) || '';
  }
  // Rules 16: per-day counts kept on the life (never on a visit or a job object).
  function dayCount(s, key) { var M = s.dayMarks && s.dayMarks[key]; return M && M.d === day(s) ? M.n : 0; }
  function dayBumpAt(s, key, d) { if (!s.dayMarks) s.dayMarks = {}; var M = s.dayMarks[key]; s.dayMarks[key] = { d: d, n: (M && M.d === d ? M.n : 0) + 1 }; }
  function dayBump(s, key) { if (!s.dayMarks) s.dayMarks = {}; s.dayMarks[key] = { d: day(s), n: dayCount(s, key) + 1 }; }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function roomEnter(s, id) {
    var why = roomBlock(s, id); if (why) return fail(why + '.');
    var R = D.ROOMS[id]; s.alerts = [];
    var fee = roomFee(s, id); if (fee) pay(s, fee, R.name + ' entry');
    var M = s.rules >= 15 ? roomMarks(s) : null, today = day(s);
    if (M) { M.moves = M.moves || {}; M.entry = M.entry || {}; }
    s.room = { id: id, until: s.t + R.mins, spot: Object.keys(R.spots)[0], n: M && M.moves[id] && M.moves[id].d === today ? M.moves[id].n : 0 };
    if (!M || M.entry[id] !== today) applyFx(s, R.fx);
    if (M) M.entry[id] = today;
    log(s, '📍 You arrived at ' + R.name + '.', 'good');
    return finish(s, ok('Welcome to ' + R.name + '.' + passportStamp(s, id)));
  }
  function roomSpot(s, id, spot) {
    var R = D.ROOMS[id], P0 = R && R.spots[spot];
    if (!P0) return fail('No such spot.');
    if (!roomIn(s, id)) return fail('You are not there.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var cost = price(s, P0.cost), LP = localPerk(s, id), MK = s.rules >= 15 ? roomMarks(s) : null;
    var treat = !!(cost && LP && LP.perk.spot === spot && MK && (MK.treat || {})[id] !== day(s));
    if (treat) cost = 0;
    if (cost && !canAfford(s, cost)) return fail(P0.name + ' costs ' + naira(cost) + '.');
    if (spot === 'bonfire' && hour(s) < 17) return fail('The bonfire is lit in the evening.');
    s.alerts = [];
    if (cost) pay(s, cost, R.name + ': ' + P0.name);
    if (treat) { MK.treat = MK.treat || {}; MK.treat[id] = day(s); }
    s.room.spot = spot; s.room.n = (s.room.n || 0) + 1;
    if (s.rules >= 15) { var MM = roomMarks(s); MM.moves = MM.moves || {}; MM.moves[id] = { d: day(s), n: s.room.n }; }
    if (s.room.n <= 6) { applyFx(s, P0.fx); addXp(s, P0.xp); }
    advance(s, 30); s.room.last = P0.text;
    return finish(s, ok(P0.icon + ' ' + P0.text + (treat ? ' ' + D.LOCALS[LP.id].name + ' is treating you.' : '')));
  }
  // Weekly room nights (rn): once per day, inside the room, on its weekday and hours. Windows may run past midnight (to > 24).
  function roomNightInfo(s, id) {
    var N = D.ROOM_NIGHTS[id]; if (!N) return null;
    var h = hour(s), d = dow(s), live = (d === N.dow && h >= N.from && h < Math.min(24, N.to)) || (N.to > 24 && d === (N.dow + 1) % 7 && h < N.to - 24);
    var evDay = d === N.dow ? day(s) : day(s) - 1, joined = !!(live && s.room && s.room.id === id && nightJoined(s, id, evDay));
    var why = !live ? D.DAYS[N.dow] + 's ' + pad2(N.from) + ':00–' + pad2(N.to % 24) + ':00' : !roomIn(s, id) ? 'Go in first' : joined ? 'You joined tonight' : (N.fee && !canAfford(s, price(s, N.fee))) ? 'Entry is ' + naira(price(s, N.fee)) : '';
    return { n: N, live: live, joined: joined, evDay: evDay, fee: N.fee ? price(s, N.fee) : 0, why: why };
  }
  function roomNight(s, id) {
    var I = roomNightInfo(s, id); if (!I) return fail('Nothing on here.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (I.why) return fail(I.why + '.');
    s.alerts = [];
    if (I.fee) pay(s, I.fee, D.ROOMS[id].name + ': ' + I.n.name);
    s.room.night = I.evDay; if (s.rules >= 15) roomMarks(s).night[id] = I.evDay; var PP = passportOf(s); PP.nights[id] = (PP.nights[id] || 0) + 1; applyFx(s, I.n.fx); addXp(s, I.n.xp);
    advance(s, 60); s.room.last = I.n.text;
    log(s, I.n.icon + ' ' + I.n.name + ' at ' + D.ROOMS[id].name + '.', 'good');
    return finish(s, ok(I.n.icon + ' ' + I.n.text));
  }
  // Room passport: stamps for rooms visited, nights joined and catch-ups. Kept apart from achievements
  // and the ledger, so it never changes a life's score, money or replay.
  var PASSPORT_BADGES = [
    ['lagos', '🌃', 'Lagos after dark', 'Every Lagos live room, the cruise included'],
    ['cities', '🗺️', 'Three-city regular', 'A live room in Lagos, Abuja and Port Harcourt'],
    ['all', '🛂', 'Passport full', 'All twelve live rooms'],
    ['nights', '🦉', 'Night owl', 'Joined 5 room nights'],
    ['friends', '🦋', 'Social butterfly', 'Caught up with friends in rooms 10 times']
  ];
  function passportOf(s) { if (!s.passport) s.passport = { rooms: {}, nights: {}, hangs: 0 }; return s.passport; }
  function passportStamp(s, id) {
    var P = passportOf(s); if (P.rooms[id] != null) return '';
    P.rooms[id] = day(s);
    return ' 🛂 New passport stamp (' + Object.keys(P.rooms).length + '/' + (Object.keys(D.ROOMS).length + 1) + ').';
  }
  function roomCityOf(id) { if (id === 'cruise') return 'lagos'; var d = roomPlaceDistrict(id); return d ? districtCity(d) : null; }
  function passportInfo(s) {
    var P = s.passport || { rooms: {}, nights: {}, hangs: 0 }, ids = ['cruise'].concat(Object.keys(D.ROOMS));
    var seen = ids.filter(function (k) { return P.rooms[k] != null; }), nights = Object.keys(P.nights).reduce(function (a, k) { return a + P.nights[k]; }, 0);
    var cities = {}; seen.forEach(function (k) { cities[roomCityOf(k)] = 1; });
    var lagosAll = ids.filter(function (k) { return roomCityOf(k) === 'lagos'; }).every(function (k) { return P.rooms[k] != null; });
    var got = { lagos: lagosAll, cities: !!(cities.lagos && cities.abuja && cities.ph), all: seen.length === ids.length, nights: nights >= 5, friends: (P.hangs || 0) >= 10 };
    return { seen: seen.length, total: ids.length, rooms: P.rooms, nights: nights, hangs: P.hangs || 0,
      badges: PASSPORT_BADGES.map(function (b) { return { id: b[0], icon: b[1], name: b[2], text: b[3], got: !!got[b[0]] }; }) };
  }
  // Rules 15: once-a-day marks live on the life, not on the current visit.
  function roomMarks(s) { if (!s.roomMarks) s.roomMarks = { hung: {}, night: {} }; return s.roomMarks; }
  function hungToday(s, npc) { return s.rules >= 15 ? roomMarks(s).hung[npc] === day(s) : !!(s.room.hung && s.room.hung[npc] === day(s)); }
  function nightJoined(s, id, evDay) { return s.rules >= 15 ? roomMarks(s).night[id] === evDay : !!(s.room && s.room.id === id && s.room.night === evDay); }
  // Hang out with a friend who is in the room (rh): once a day per friend, no money.
  // Local friends (Abuja and PH): their own levels in s.locals, never in s.friends or a random pool.
  function localOf(id, npc) { var Lc = D.LOCALS[npc]; return Lc && Lc.room === id ? Lc : null; }
  function localLvl(s, npc) { return (s.locals && s.locals[npc]) || 0; }
  function localPerk(s, id) { // the local whose perk applies in this room, if earned (rules 15 only: it changes money)
    if (s.rules < 15) return null;
    var k = Object.keys(D.LOCALS).filter(function (n) { return D.LOCALS[n].room === id && localLvl(s, n) >= 40; })[0];
    return k ? { id: k, perk: D.LOCALS[k].perk } : null;
  }
  function roomFee(s, id) { var R = D.ROOMS[id], P = localPerk(s, id); return !R.fee || (P && P.perk.entry) ? 0 : price(s, R.fee); }
  function localsInfo(s) {
    return Object.keys(D.LOCALS).map(function (k) { var Lc = D.LOCALS[k]; return { id: k, name: Lc.name, role: Lc.role, room: Lc.room, lvl: localLvl(s, k), perk: Lc.perk }; });
  }
  function roomHangBlock(s, id, npc) {
    var M = D.ROOM_NPCS[id], Lc = localOf(id, npc);
    if (!Lc && (!M || !M[npc] || !s.friends[npc])) return 'They are not here';
    if (!roomIn(s, id)) return 'Go in first';
    if (hungToday(s, npc)) return 'You already caught up today';
    return '';
  }
  function roomHang(s, id, npc) {
    var why = roomHangBlock(s, id, npc); if (why) return fail(why + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = [];
    if (!s.room.hung) s.room.hung = {};
    s.room.hung[npc] = day(s); if (s.rules >= 15) roomMarks(s).hung[npc] = day(s); passportOf(s).hangs++;
    var Lc = localOf(id, npc), gain = 6 + skillLevel(s, 'charisma'), lvl;
    if (Lc) { if (!s.locals) s.locals = {}; lvl = s.locals[npc] = Math.min(100, localLvl(s, npc) + gain); }
    else { befriend(s, npc, gain); lvl = s.friends[npc].lvl; }
    applyFx(s, { social: 10, fun: 6 }); advance(s, 30);
    var nm = Lc ? Lc.name : D.NPCS[npc].name; s.room.last = 'You catch up with ' + nm + '.';
    log(s, '👋 You hung out with ' + nm + ' at ' + D.ROOMS[id].name + '.', 'good');
    return finish(s, ok('👋 You and ' + nm + ' are closer (' + lvl + '/100).' + (Lc && lvl >= 40 && lvl - gain < 40 && s.rules >= 15 ? ' ' + nm + (Lc.perk.entry ? ' gets you in free from now on.' : ' will sort your ' + D.ROOMS[id].spots[Lc.perk.spot].name.toLowerCase() + ' once a day.') : '')));
  }
  function roomLeave(s) { if (!s.room) return fail('You are not in a room.'); s.room.until = s.t; return ok('You left.'); }

  /* ---------- fishing: buy a rod (fr), cast (fi), sell or cook the catch (fs, fc2) ---------- */
  function fishWhere(s) {
    if (cruiseAboard(s) && s.cruise.spot === 'rail') return 'the rail of the cruise boat';
    return D.FISHING.spots[s.loc] || null;
  }
  function fishInfo(s) {
    var F = D.FISHING, f = s.fishing || { rod: false, bag: {}, day: -1, casts: 0 }, left = f.day === day(s) ? F.castsPerDay - f.casts : F.castsPerDay;
    var where = fishWhere(s), why = '';
    if (!f.rod) why = 'Buy a fishing rod first';
    else if (!where) why = 'Go to a waterfront (Ikoyi, Lekki, Ajah, the Island, Festac, Borokiri) or the cruise rail';
    else if (left <= 0) why = 'Three casts a day. The fish need a rest';
    else why = busyBlock(s) || '';
    var bagValue = Object.keys(f.bag || {}).reduce(function (a, k) { var c = D.FISHING.catch.filter(function (x) { return x.id === k; })[0]; return a + (c ? c.value * f.bag[k] : 0); }, 0);
    return { rod: !!f.rod, where: where, left: Math.max(0, left), bag: f.bag || {}, bagValue: price(s, Math.round(bagValue * F.sellRate)), why: why };
  }
  function buyRod(s) {
    if (s.fishing && s.fishing.rod) return fail('You already have a rod.');
    var cost = price(s, D.FISHING.rod);
    if (!canAfford(s, cost)) return fail('A rod costs ' + naira(cost) + '.');
    s.alerts = []; pay(s, cost, 'Fishing rod and bait');
    s.fishing = s.fishing || { rod: false, bag: {}, day: -1, casts: 0 }; s.fishing.rod = true;
    return finish(s, ok('🎣 Rod, line and a tin of bait. Find a waterfront.'));
  }
  function fish(s) {
    var q = fishInfo(s); if (q.why) return fail(q.why + '.');
    var F = D.FISHING, f = s.fishing;
    if (f.day !== day(s)) { f.day = day(s); f.casts = 0; }
    f.casts++;
    advance(s, F.mins); applyFx(s, F.fx);
    var tot = F.catch.reduce(function (a, c) { return a + c.w; }, 0), r = rand(s) * tot, got = F.catch[0];
    for (var i = 0; i < F.catch.length; i++) { r -= F.catch[i].w; if (r < 0) { got = F.catch[i]; break; } }
    if (got.value) f.bag[got.id] = (f.bag[got.id] || 0) + 1;
    if (got.id === 'tarpon' || got.id === 'barracuda') unlock(s, 'angler');
    log(s, got.icon + ' Fishing at ' + q.where + ': ' + got.name.toLowerCase() + '.', got.value ? 'good' : 'info');
    s.lastCatch = got.id;
    return finish(s, ok(got.icon + ' ' + got.name + (got.value ? '! Worth about ' + naira(price(s, Math.round(got.value * F.sellRate))) + ' at the market.' : '.')));
  }
  function sellFish(s) {
    var q = fishInfo(s); if (!q.bagValue) return fail('Your bag is empty.');
    if (!q.where || q.where.indexOf('cruise') >= 0) return fail('Sell to the fish buyers at a waterfront.');
    s.alerts = []; earn(s, q.bagValue, 'Sold the catch'); s.fishing.bag = {};
    advance(s, 15);
    return finish(s, ok('Sold your catch for ' + naira(q.bagValue) + '.'));
  }
  function cookFish(s) {
    var f = s.fishing, n = f ? Object.keys(f.bag).reduce(function (a, k) { return a + f.bag[k]; }, 0) : 0;
    if (!n) return fail('Your bag is empty.');
    s.pantry += n; f.bag = {};
    return ok('🍲 ' + n + ' fish into the pantry for pepper soup at home.');
  }

  /* ---------- Lagoon Boat Cruise: board (cb), then spots on deck (cs) ---------- */
  function cruiseAboard(s) { return !!(s.cruise && s.t < s.cruise.until); }
  function cruiseFare(s) { var C = D.CRUISE; return price(s, isDecember(s) ? C.decFare : C.fare); }
  function cruiseBlock(s) {
    if (cruiseAboard(s)) return 'You are already aboard';
    if (s.loc !== D.CRUISE.district) return 'The boat leaves from ' + D.DISTRICTS[D.CRUISE.district].name;
    if (hour(s) < 9 || hour(s) >= 21) return 'Boats sail from 9am to 9pm';
    if (!canAfford(s, cruiseFare(s))) return 'The ticket is ' + naira(cruiseFare(s));
    return busyBlock(s) || '';
  }
  function cruiseBoard(s) {
    var why = cruiseBlock(s); if (why) return fail(why + '.');
    s.alerts = [];
    var C = D.CRUISE, fare = cruiseFare(s);
    if (!pay(s, fare, 'Lagoon Boat Cruise ticket')) return fail('Not enough money.');
    var r16 = s.rules >= 16, nToday = r16 ? dayCount(s, 'cruise:moves') : 0;
    s.cruise = { until: s.t + C.mins, spot: 'rail', n: nToday };
    if (!r16 || !dayCount(s, 'cruise:board')) applyFx(s, C.fx);
    if (r16) dayBump(s, 'cruise:board');
    unlock(s, 'cruise');
    log(s, '🛳️ You boarded the Lagoon Boat Cruise at Five Cowries Creek.', 'good');
    return finish(s, ok('All aboard! Move around the deck.' + passportStamp(s, 'cruise')));
  }
  function cruiseSpot(s, spot) {
    var C = D.CRUISE, P = C.spots[spot];
    if (!P) return fail('No such spot.');
    if (!cruiseAboard(s)) return fail('Board the boat first.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var cost = price(s, P.cost);
    if (cost && !canAfford(s, cost)) return fail(P.name + ' costs ' + naira(cost) + '.');
    s.alerts = [];
    if (cost) pay(s, cost, 'Deck bar');
    s.cruise.spot = spot; s.cruise.n = (s.cruise.n || 0) + 1;
    if (s.rules >= 16) { if (!s.dayMarks) s.dayMarks = {}; s.dayMarks['cruise:moves'] = { d: day(s), n: s.cruise.n }; }
    if (s.cruise.n <= 6) applyFx(s, P.fx); // the deck stops giving after a while
    advance(s, 30);
    var line = P.text;
    if (spot === 'rail') line = C.sights[Math.floor(rand(s) * C.sights.length)] + '.';
    s.cruise.last = line;
    return finish(s, ok(P.icon + ' ' + line));
  }
  function cruiseLeave(s) {
    if (!s.cruise) return fail('You are not on a boat.');
    s.cruise.until = s.t;
    return ok('Back on the jetty.');
  }

  /* ---------- white wedding: plan (ww), then hold it on the day (wh) ---------- */
  function cleanWWPlan(p) {
    var W = D.WHITE_WEDDING; if (!p || typeof p !== 'object') return null;
    var ex = Array.isArray(p.extras) ? p.extras.filter(function (x, i, a) { return W.extras[x] && a.indexOf(x) === i; }).slice(0, 6) : [];
    if (!W.venues[p.venue] || !W.planners[p.planner] || !W.asoebi[p.asoebi] || !W.vendors[p.vendors] || !W.themes[p.theme] || !W.decor[p.decor] || !W.afterparty[p.after]) return null;
    return { venue: p.venue, planner: p.planner, asoebi: p.asoebi, vendors: p.vendors, theme: p.theme, decor: p.decor, extras: ex, after: p.after };
  }
  function wwQuote(s, plan) {
    var W = D.WHITE_WEDDING, p = cleanWWPlan(plan), partner = s.partner;
    if (!p) return { disabled: 'Finish choosing every part of the plan' };
    var V = W.venues[p.venue], lines = [
      [V.name, price(s, V.cost)], [W.planners[p.planner].name, price(s, W.planners[p.planner].cost)], [W.asoebi[p.asoebi].name, price(s, W.asoebi[p.asoebi].cost)],
      [W.vendors[p.vendors].name + ' for ' + V.guests + ' guests', price(s, W.vendors[p.vendors].perGuest * V.guests)], [W.decor[p.decor].name + ' hall decoration', price(s, W.decor[p.decor].cost)]
    ];
    p.extras.forEach(function (x) { lines.push([W.extras[x].name, price(s, W.extras[x].cost)]); });
    if (p.after !== 'none') lines.push([W.afterparty[p.after].name, price(s, W.afterparty[p.after].cost)]);
    var total = lines.reduce(function (a, l) { return a + l[1]; }, 0), deposit = Math.round(total * W.deposit / 1000) * 1000;
    var q = { plan: p, lines: lines.filter(function (l) { return l[1] > 0; }), total: total, deposit: deposit, balance: total - deposit, guests: V.guests, quality: W.planners[p.planner].q + W.asoebi[p.asoebi].q + W.vendors[p.vendors].q + W.decor[p.decor].q + Math.min(2, p.extras.length / 2) };
    var d = day(s) + W.leadDays; while (d % 7 !== 5) d++;
    q.date = d;
    if (s.rules < 6 || !partner) q.disabled = 'You are not in a relationship';
    else if (partner.stage === 'married') q.disabled = 'Already married';
    else if (partner.stage !== 'introduced') q.disabled = 'Do the family introduction first';
    else if (partner.aff < 75) q.disabled = partner.name + ' is not ready yet (' + partner.aff + '/75)';
    else if (s.wwPlan && day(s) <= s.wwPlan.date) q.disabled = 'Your wedding is already booked';
    else if (busyBlock(s)) q.disabled = busyBlock(s);
    else if (!canAfford(s, deposit)) q.disabled = 'The 30% deposit is ' + naira(deposit);
    return q;
  }
  function planWhiteWedding(s, plan) {
    var q = wwQuote(s, plan);
    if (q.disabled) return fail(q.disabled);
    s.alerts = [];
    if (!pay(s, q.deposit, 'White wedding deposit (30%)')) return fail('Not enough for the deposit.');
    s.wwPlan = { plan: q.plan, total: q.total, paid: q.deposit, date: q.date, quality: q.quality, guests: q.guests };
    advance(s, 120); applyFx(s, { stress: D.WHITE_WEDDING.planners[q.plan.planner].stress });
    log(s, '💍 The white wedding is booked for ' + D.DAYS[q.date % 7] + ', week ' + (Math.floor(q.date / 7) + 1) + ' at ' + D.WHITE_WEDDING.venues[q.plan.venue].name + '. Deposit paid; the balance is due on the day.', 'good');
    return finish(s, ok('Booked! Save the date: ' + D.DAYS[q.date % 7] + ', week ' + (Math.floor(q.date / 7) + 1) + '.'));
  }
  function wwDayBlock(s) {
    var w = s.wwPlan; if (!w) return 'Plan the wedding first';
    var V = D.WHITE_WEDDING.venues[w.plan.venue], left = w.total - w.paid;
    if (s.partner && s.partner.stage === 'married') return 'Already married';
    if (day(s) < w.date) return 'The wedding is in ' + nOf(w.date - day(s), 'days');
    if (day(s) > w.date) return 'The date has passed: the venue kept your deposit';
    if (hour(s) < 9 || hour(s) >= 13) return 'The church service starts between 9am and 1pm';
    if (s.loc !== V.district) return 'Go to ' + D.DISTRICTS[V.district].name + ' for the venue';
    if (!canAfford(s, left)) return 'The balance of ' + naira(left) + ' is due today';
    return busyBlock(s) || '';
  }
  function holdWhiteWedding(s) {
    var why = wwDayBlock(s); if (why) return fail(why + '.');
    s.alerts = [];
    var w = s.wwPlan, W = D.WHITE_WEDDING, p = s.partner, left = w.total - w.paid;
    pay(s, left, 'White wedding balance');
    advance(s, 240); // the church service and the reception
    var A = W.afterparty[w.plan.after];
    if (w.plan.after !== 'none') advance(s, 180);
    p.stage = 'married'; p.since = week(s); p.contact = day(s);
    p.aff = Math.min(100, p.aff + 20 + Math.round(w.quality * 3));
    applyFx(s, { social: 50 + w.quality * 5, fun: 40 + A.fun, stress: Math.max(0, 15 - w.quality * 3), energy: -30 });
    // Guests spray and give gifts, but they never cover the cost.
    var gifts = roundTo(Math.min(w.total * 0.25, w.guests * 2500 * (1 + w.quality / 4) * s.econ.infl), 1000);
    if (gifts > 0) earn(s, gifts, 'Wedding gifts and spraying');
    unlock(s, 'wedding'); unlock(s, 'white_wedding');
    log(s, '💒 You married ' + p.name + ' in a white wedding at ' + W.venues[w.plan.venue].name + ': ' + W.themes[w.plan.theme].name.toLowerCase() + ' everywhere, the first dance, the cake and ' + (w.plan.after !== 'none' ? 'a ' + A.name.toLowerCase() + ' till late' : 'a send-off') + '. ' + p.name + ' now pays half the rent.', 'good');
    s.wwPlan.done = true;
    return finish(s, ok('Congratulations! You married ' + p.name + '.'));
  }

  /* ---------- your home: furniture ----------
   * Items are owned, kept when you move, and only work while placed in your
   * current home. Power-hungry items only work while there is light. */

  function roomSize(s) { return D.ROOM_SIZES[homeDef(s).type] || D.ROOM_SIZES.room; }
  function placed(s) { return (s.items || []).filter(function (it) { return it.x != null; }); }
  function itemDims(it) { var f = D.FURNITURE[it.id]; return it.r ? [f.d, f.w] : [f.w, f.d]; }
  function fitsAt(s, idx, x, y, r) {
    var it = s.items[idx], f = D.FURNITURE[it.id], sz = roomSize(s);
    var w = r ? f.d : f.w, d = r ? f.w : f.d;
    if (x < 0 || y < 0 || x + w > sz[0] || y + d > sz[1]) return false;
    for (var i = 0; i < s.items.length; i++) {
      var o = s.items[i];
      if (i === idx || o.x == null) continue;
      var od = itemDims(o);
      if (x < o.x + od[0] && x + w > o.x && y < o.y + od[1] && y + d > o.y) return false;
    }
    return true;
  }
  function firstSpot(s, idx) {
    var sz = roomSize(s);
    for (var r = 0; r < 2; r++) for (var y = 0; y < sz[1]; y++) for (var x = 0; x < sz[0]; x++) if (fitsAt(s, idx, x, y, r)) return { x: x, y: y, r: r };
    return null;
  }
  // After a move, keep what still fits; store the rest. Returns how many were stored.
  function relayout(s) {
    var n = 0;
    (s.items || []).forEach(function (it, i) {
      if (it.x == null) return;
      var x = it.x, y = it.y; it.x = null;
      if (fitsAt(s, i, x, y, it.r)) { it.x = x; it.y = y; } else n++;
    });
    return n;
  }
  function fxSum(s, key, cap) {
    var t = 0;
    placed(s).forEach(function (it) { var f = D.FURNITURE[it.id]; if (f.fx && f.fx[key] && (!f.needsPower || s.power) && !broken(it)) t += f.fx[key]; });
    return cap == null ? t : Math.min(cap, t);
  }
  // Furniture (capped), plus a houseboat moored by an Island home.
  function furnitureSleep(s) {
    var t = fxSum(s, 'sleep', 0.3), d = homeDef(s).district;
    if ((d === 'lekki' || d === 'ikoyi') && (s.vehicles || []).some(function (v) { return D.VEHICLES[v.id].sleep; })) t += 0.1;
    return t;
  }
  function furniturePower(s) {
    var t = 0;
    placed(s).forEach(function (it) { var f = D.FURNITURE[it.id]; if (f.fx && f.fx.power) t += f.fx.power; });
    return Math.min(0.45, t);
  }
  function furnitureGen(s) {
    var t = 0;
    placed(s).forEach(function (it) { var f = D.FURNITURE[it.id]; if (f.fx && f.fx.gen && !broken(it)) t = Math.max(t, f.fx.gen); });
    return t;
  }
  /* ---------- rules 65: power at home (recorded calls pw and sg) ---------- */
  function broken(it) { return (it.wear || 0) >= 100; }
  var INSTALL_FEE = { solar: 150000, inverter: 60000, solar_kit: 80000 };
  function serviceFee(s, it) { return price(s, Math.max(8000, Math.round(D.FURNITURE[it.id].price * 0.03 / 500) * 500)); }
  function powerWear(s) {
    if (!(s.rules >= 65)) return;
    placed(s).forEach(function (it) {
      var f = D.FURNITURE[it.id]; if (!(f.fx && f.fx.gen) || f.fx.power || broken(it)) return; // solar has no engine to wear
      var was = it.wear || 0; it.wear = Math.min(100, was + (s.power ? 4 : 9)); // it runs more on days with cuts
      if (it.wear >= 100) log(s, '⛽ Your ' + f.name + ' has packed up. Call a technician from the Power app.', 'bad');
      else if (was < 80 && it.wear >= 80) log(s, '⛽ Your ' + f.name + ' is coughing and smoking. Book a service before it breaks.', 'info');
    });
  }
  function powerInfo(s) {
    if (!(s.rules >= 65)) return null;
    var home = homeDef(s), share = Math.min(0.98, home.power + furniturePower(s));
    return { light: !!s.power, atHome: s.loc === homeDistrict(s), share: share, homeShare: home.power, genCut: furnitureGen(s), runCost: genCost(s),
      items: (s.items || []).map(function (it, i) { var f = D.FURNITURE[it.id]; return f.cat === 'Power' ? { i: i, id: it.id, name: f.name, icon: f.icon, placed: it.x != null, wear: it.wear || 0, broken: broken(it), needsInstall: !!it.needsInstall, isGen: !!(f.fx && f.fx.gen && !f.fx.power), fee: it.needsInstall ? price(s, INSTALL_FEE[it.id] || 60000) : serviceFee(s, it), sell: roundTo(it.paid * (broken(it) ? 0.15 : 0.4), 50) } : null; }).filter(Boolean),
      shop: Object.keys(D.FURNITURE).filter(function (k) { var f = D.FURNITURE[k]; return f.cat === 'Power' && (!f.rules || s.rules >= f.rules); }).map(function (k) { var f = D.FURNITURE[k]; return { id: k, name: f.name, icon: f.icon, price: price(s, f.price), install: INSTALL_FEE[k] ? price(s, INSTALL_FEE[k]) : 0, fx: f.fx }; }) };
  }
  function installPower(s, idx) {
    var it = s.items && s.items[idx]; if (!(s.rules >= 65) || !it || !it.needsInstall) return fail('Nothing to install.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.loc !== homeDistrict(s)) return fail('The installer comes to your home: go home first.');
    var fee = price(s, INSTALL_FEE[it.id] || 60000); s.alerts = [];
    if (!pay(s, fee, 'Installation: ' + D.FURNITURE[it.id].name)) return fail('Installing costs ' + naira(fee) + '.');
    var spot = firstSpot(s, idx); if (!spot) { earn(s, fee, 'Installer refund'); return fail('There is no room for it in this home.'); }
    delete it.needsInstall; it.x = spot.x; it.y = spot.y; it.r = spot.r; advance(s, 120);
    log(s, '🔧 The installer fitted your ' + D.FURNITURE[it.id].name + ': panels, wiring and the changeover switch.', 'good');
    return finish(s, ok(D.FURNITURE[it.id].name + ' installed. Your home gets more hours of light.'));
  }
  function serviceGen(s, idx) {
    var it = s.items && s.items[idx], f = it && D.FURNITURE[it.id]; if (!(s.rules >= 65) || !it || !(f.fx && f.fx.gen && !f.fx.power)) return fail('No generator to service.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.loc !== homeDistrict(s)) return fail('The technician comes to your home: go home first.');
    if (!(it.wear > 0)) return fail('It is running sweet. No service needed yet.');
    var fee = serviceFee(s, it); s.alerts = [];
    if (!pay(s, fee, 'Gen service: ' + f.name)) return fail('The service costs ' + naira(fee) + '.');
    var was = broken(it); it.wear = 0; advance(s, was ? 120 : 60);
    log(s, '🔧 The technician ' + (was ? 'fixed your gen: a new plug, carburettor cleaned and the oil changed.' : 'serviced your gen: oil, plugs and filter.'), 'good');
    return finish(s, ok((was ? 'Fixed and running again: ' : 'Serviced: ') + f.name + '.'));
  }
  function furnitureDaily(s) {
    if (!(s.items && s.items.length)) return null;
    var out = null;
    ['fun', 'stress', 'social', 'hunger', 'energy'].forEach(function (k) {
      var v = fxSum(s, k, null);
      if (v) { out = out || {}; out[k] = Math.max(-15, Math.min(15, v)); }
    });
    return out;
  }
  // A car worth flexing: ₦40m or more.
  function luxuryCar(s) { return (s.vehicles || []).filter(function (v) { var V = D.VEHICLES[v.id]; return V.kind === 'car' && V.price >= 40000000; })[0] || null; }
  // After a glam session, the next night out lands better (only set by the new glam action).
  function glamBonus(s) {
    if (!(s.glamUntil > s.t)) return '';
    s.glamUntil = 0;
    applyFx(s, { social: 15, fun: 10 });
    return ' Everybody noticed your look.';
  }
  function statusPoints(s) {
    var t = 0;
    (s.wardrobe || []).forEach(function (w) { t += D.CLOTHES[w.id].status || 0; });
    (s.items || []).forEach(function (it) { t += D.FURNITURE[it.id].status || 0; });
    if (s.rules >= 57 && s.decor) t += ((D.WALLS[s.decor.wall] || {}).status || 0) + ((D.FLOORS[s.decor.floor] || {}).status || 0);
    (s.vehicles || []).forEach(function (v) { t += D.VEHICLES[v.id].status || 0; });
    if (s.phone) t += D.PHONES[s.phone].status;
    (s.properties || []).forEach(function (p) { t += (D.PROPERTIES[p.id] && D.PROPERTIES[p.id].status) || 0; });
    var ti = titleDef(s); if (ti && !(s.rules >= 30 && s.titleShamed)) t += ti.status;
    return t;
  }

  /* ---------- rules 58: minor offences and car papers ---------- */
  var PAPERS_LIFE = 48 * 7 * 1440; // a game year
  function offence(s, what, fine) { s.offences = (s.offences || []).concat([{ what: what, fine: fine, t: s.t }]).slice(-30); log(s, '🚔 Offence: ' + what + (fine ? ' (fined ' + naira(fine) + ')' : '') + '.', 'bad'); }
  function holdOvernight(s) { var m = minuteOfDay(s), to = (m < 7 * 60 ? 7 * 60 - m : 24 * 60 - m + 7 * 60); advance(s, Math.max(STEP, Math.floor(to / STEP) * STEP)); applyFx(s, { stress: 25, hygiene: -30, social: -10 }); }
  function papersExpired(s) { var v = drivenVehicle(s); return !!(s.rules >= 58 && v && v.papers != null && v.papers < s.t); }
  function papersInfo(s) { if (!(s.rules >= 58)) return []; return (s.vehicles || []).map(function (v, i) { var V = D.VEHICLES[v.id]; return V && V.kind === 'car' && v.papers != null ? { i: i, name: V.name, until: v.papers, expired: v.papers < s.t, cost: price(s, 15000) } : null; }).filter(Boolean); }
  function renewPapers(s, i) {
    var v = (s.vehicles || [])[i]; if (!(s.rules >= 58) || !v || v.papers == null) return fail('No papers to renew.');
    var c = price(s, 15000); s.alerts = []; if (!pay(s, c, 'Car papers renewed: ' + D.VEHICLES[v.id].name)) return fail('Renewing costs ' + naira(c) + '.');
    v.papers = Math.max(v.papers, s.t) + PAPERS_LIFE; return ok('📄 Papers renewed for a year: vehicle licence, road worthiness and insurance.');
  }
  /* ---------- rules 57: moodlets, groceries and cooking, decor, wishes and perks ---------- */
  function perkOn(s, id) { return s.rules >= 57 && !!s.perks && (id === 'rentcut' ? !!s.perks.rentcut : (s.perks[id] || 0) > s.t); }
  function addMoodlet(s, id) {
    var M = D.MOODLETS[id]; if (!M || !(s.rules >= 57) || !M.hrs) return;
    s.moodlets = (s.moodlets || []).filter(function (m) { return m.id !== id && m.until > s.t; }); s.moodlets.push({ id: id, until: s.t + M.hrs * 60 });
  }
  // Active moodlets, including the ones that come from the state of things (late rent, no light at home).
  function moodlets(s) {
    if (!(s.rules >= 57)) return [];
    var out = (s.moodlets || []).filter(function (m) { return m.until > s.t && D.MOODLETS[m.id]; }).map(function (m) { return { id: m.id, left: m.until - s.t }; });
    if (s.rentLate > 0) out.push({ id: 'rent_worry', left: 0 });
    if (!s.power && s.loc === homeDistrict(s) && !furnitureGen(s)) out.push({ id: 'no_light', left: 0 });
    return out;
  }
  function moodletSum(s) { var t = 0; moodlets(s).forEach(function (m) { t += D.MOODLETS[m.id].mood; }); return t; }
  // After any action: moodlets and wishes.
  function life57(s, a) {
    var lbl = String(a.label || '').toLowerCase();
    if (a.special === 'sleep') addMoodlet(s, s.power || furnitureGen(s) ? 'well_rested' : 'bad_night');
    if (a.fx && a.fx.hunger >= 50) addMoodlet(s, 'belle_full');
    if (a.xp && a.xp.fitness) addMoodlet(s, 'workout');
    if (/owambe|wedding|party/.test(lbl)) addMoodlet(s, 'owambe');
    if (a.earn && a.earn >= 15000) addMoodlet(s, 'alert');
    if (a.special === 'sleep' || a.special === 'nap') wishCheck(s, '__sleep');
    if (a.special === 'cook') wishCheck(s, 'cook');
    wishCheck(s, lbl);
  }
  function wishHash(s, d, n) { var h = 2166136261, str = String(s.seed) + ':wish:' + d + ':' + n; for (var i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0; return h; }
  function wishesToday(s) {
    if (!(s.rules >= 57)) return [];
    var d = day(s), picks = [], done = (s.wishDone && s.wishDone.d === d) ? s.wishDone.ids : [];
    for (var n = 0; picks.length < 3 && n < 40; n++) { var w = D.WISHES[wishHash(s, d, n) % D.WISHES.length]; if (picks.indexOf(w) < 0) picks.push(w); }
    return picks.map(function (w) { return { id: w.id, text: w.text, icon: w.icon, pts: w.pts, done: done.indexOf(w.id) >= 0 }; });
  }
  function wishCheck(s, what) {
    if (!(s.rules >= 57)) return;
    var d = day(s); if (!s.wishDone || s.wishDone.d !== d) s.wishDone = { d: d, ids: [] };
    wishesToday(s).forEach(function (w) {
      if (w.done) return; var W = D.WISHES.filter(function (x) { return x.id === w.id; })[0];
      var hit = W.match.charAt(0) === '_' ? what === W.match : W.match.split('|').some(function (p) { return what.indexOf(p) >= 0; });
      if (!hit) return;
      s.wishDone.ids.push(w.id); s.points = (s.points || 0) + w.pts; log(s, '✨ Wish come true: ' + w.text + ' (+' + w.pts + ' points).', 'good');
      if (s.wishDone.ids.length === 3) { addMoodlet(s, 'wishes_met'); s.points += 20; log(s, '✨ All three wishes today: +20 bonus points.', 'ach'); }
    });
  }
  function redeemPerk(s, id) {
    var P = D.PERKS[id]; if (!P || !(s.rules >= 57)) return fail('No such perk.');
    if ((s.points || 0) < P.pts) return fail('You need ' + P.pts + ' points (you have ' + (s.points || 0) + ').');
    s.perks = s.perks || {}; if (id === 'rentcut') { if (s.perks.rentcut) return fail('You already have a rent discount waiting.'); s.perks.rentcut = 1; }
    else s.perks[id] = Math.max(s.perks[id] || 0, s.t) + P.days * 1440;
    s.points -= P.pts; s.alerts = [];
    return ok(P.icon + ' ' + P.name + ': ' + P.text);
  }
  // Groceries: at a market (cheaper) or a supermarket, the places that sell foodstuff.
  var GROC_AT = null;
  function groceryShop(s) {
    if (!(s.rules >= 57)) return null;
    if (!GROC_AT) { GROC_AT = {}; Object.keys(D.PLACE_ACTIONS).forEach(function (d) { (D.PLACE_ACTIONS[d] || []).forEach(function (a) { if (a.special === 'pantry7') GROC_AT[d] = /super|mall/i.test(a.label) ? 'super' : 'market'; }); }); }
    var k = GROC_AT[s.loc]; return k ? { kind: k, mult: k === 'market' ? 0.8 : 1.15 } : null;
  }
  function groceryPrice(s, id) { var G = D.GROCERIES[id], sh = groceryShop(s); return G && sh ? Math.max(50, roundTo(price(s, G.price) * sh.mult, 50)) : null; }
  function buyGroceries(s, id, n) {
    var G = D.GROCERIES[id]; n = Math.max(1, Math.min(10, n | 0));
    if (!G) return fail('No such item.'); var sh = groceryShop(s); if (!sh) return fail('Go to a market or a supermarket to buy foodstuff.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var cost = groceryPrice(s, id) * n; s.alerts = [];
    if (!pay(s, cost, 'Groceries: ' + n + ' × ' + G.name)) return fail(n + ' × ' + G.pack + ' of ' + G.name.toLowerCase() + ' costs ' + naira(cost) + '.');
    s.groc = s.groc || {}; s.groc[id] = (s.groc[id] || 0) + G.portions * n; advance(s, 15); wishCheck(s, 'market');
    return finish(s, ok(G.icon + ' ' + n + ' × ' + G.pack + ' of ' + G.name.toLowerCase() + ' (' + G.portions * n + ' portions) is in your kitchen.'));
  }
  function canCook(s, rid) {
    var R = D.RECIPES[rid]; if (!R) return 'No such recipe.'; if (!(s.rules >= 57)) return 'Not in this life.';
    if (s.loc !== homeDistrict(s)) return 'Cook at home.'; if (s.pending.length) return 'Decide on the open event first.';
    var miss = Object.keys(R.needs).filter(function (k) { return ((s.groc || {})[k] || 0) < R.needs[k]; });
    return miss.length ? 'You need ' + miss.map(function (k) { return D.GROCERIES[k].name.toLowerCase(); }).join(', ') : null;
  }
  function cookRecipe(s, rid) {
    var why = canCook(s, rid); if (why) return fail(why); var R = D.RECIPES[rid]; s.alerts = [];
    Object.keys(R.needs).forEach(function (k) { s.groc[k] -= R.needs[k]; });
    advance(s, R.mins); applyFx(s, R.fx); addXp(s, R.xp); addMoodlet(s, 'home_cooked'); if (R.fx.hunger >= 50) addMoodlet(s, 'belle_full'); wishCheck(s, 'cook');
    s.stats.cooked = (s.stats.cooked || 0) + 1; if (s.stats.cooked >= 20) unlock(s, 'home_chef');
    return finish(s, ok(R.icon + ' ' + R.name + ' is ready. ' + (R.fx.hunger >= 60 ? 'Belle don full.' : 'That will hold you.')));
  }
  // Walls and floors: priced by the size of your home.
  function decorPrice(s, kind, id) { var T = kind === 'wall' ? D.WALLS : D.FLOORS, X = T[id], ht = D.HOME_TYPES && D.HOME_TYPES[homeDef(s).type], sz = homeDef(s).type === 'room' || homeDef(s).type === 'share' ? 0.6 : homeDef(s).type === 'selfcon' ? 0.8 : homeDef(s).type === 'duplex' || homeDef(s).type === 'mansion' ? 2.2 : 1.2; return X ? roundTo(price(s, X.price) * sz, 100) : null; }
  function setDecor(s, kind, id) {
    if (!(s.rules >= 57)) return fail('Not in this life.'); var T = kind === 'wall' ? D.WALLS : kind === 'floor' ? D.FLOORS : null; if (!T || !T[id]) return fail('No such finish.');
    s.decor = s.decor || { wall: 'plain', floor: 'cement' }; if (s.decor[kind] === id) return fail('That is what you have.');
    var cost = decorPrice(s, kind, id); s.alerts = [];
    if (cost && !pay(s, cost, (kind === 'wall' ? 'Walls: ' : 'Floor: ') + T[id].name)) return fail(T[id].name + ' costs ' + naira(cost) + ' for your place.');
    s.decor[kind] = id; advance(s, 60);
    return finish(s, ok((kind === 'wall' ? '🎨 New walls: ' : '🧱 New floor: ') + T[id].name + '.'));
  }
  function life57Info(s) { return s.rules >= 57 ? { moodlets: moodlets(s), wishes: wishesToday(s), points: s.points || 0, perks: s.perks || {}, groc: s.groc || {}, shop: groceryShop(s), decor: s.decor || { wall: 'plain', floor: 'cement' } } : null; }
  function buyItem(s, id) {
    var f = D.FURNITURE[id];
    if (!f || (f.rules && !(s.rules >= f.rules))) return fail('No such item.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if ((s.items || []).length >= 60) return fail('Your storage is full. Sell something first.');
    var cost = price(s, f.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + f.name)) return fail(f.name + ' costs ' + naira(cost) + '.');
    s.items.push({ id: id, x: null, y: null, r: 0, paid: cost });
    if (s.rules >= 65 && INSTALL_FEE[id]) { s.items[s.items.length - 1].needsInstall = true; return finish(s, ok(f.name + ' delivered. Book the installer in the Power app to fit it.')); }
    var spot = firstSpot(s, s.items.length - 1);
    if (spot) { var it = s.items[s.items.length - 1]; it.x = spot.x; it.y = spot.y; it.r = spot.r; }
    return finish(s, ok(spot ? f.name + ' is in your home. Drag it where you like.' : f.name + ' is in storage: there is no room for it here.'));
  }
  function placeItem(s, idx, x, y, r) {
    var it = s.items && s.items[idx];
    if (!it) return fail('No such item.');
    x = x | 0; y = y | 0; r = r ? 1 : 0;
    if (it.needsInstall) return fail('Book the installer first (Power app).');
    if (!fitsAt(s, idx, x, y, r)) return fail('It does not fit there.');
    it.x = x; it.y = y; it.r = r;
    return ok('Placed.');
  }
  function storeItem(s, idx) {
    var it = s.items && s.items[idx];
    if (!it) return fail('No such item.');
    it.x = null; it.y = null;
    return ok(D.FURNITURE[it.id].name + ' is in storage.');
  }
  function sellItem(s, idx) {
    var it = s.items && s.items[idx];
    if (!it) return fail('No such item.');
    var v = roundTo(it.paid * (broken(it) ? 0.15 : 0.4), 50); // rules 65: a broken gen sells for scrap
    s.alerts = [];
    s.items.splice(idx, 1);
    if (v) earn(s, v, 'Sold ' + D.FURNITURE[it.id].name);
    return finish(s, ok('Sold for ' + naira(v) + '.'));
  }

  /* ---------- your Lagosian: looks and wardrobe ---------- */

  function outfitTags(s) {
    var t = {};
    Object.keys(s.outfit || {}).forEach(function (slot) { var c = D.CLOTHES[s.outfit[slot]]; if (c) c.tags.forEach(function (g) { t[g] = true; }); });
    return t;
  }
  function dressBonus(s, tag) {
    if (!outfitTags(s)[tag]) return '';
    applyFx(s, tag === 'owambe' ? { fun: 15, social: 15 } : { fun: 15, social: 10 });
    return tag === 'owambe' ? ' Your outfit turned heads.' : ' You were dressed for it: VIP section.';
  }
  function setLook(s, skin, hair, shape) {
    if (!(skin >= 0 && skin < D.LOOKS.skin.length) || !(hair >= 0 && hair < D.LOOKS.hair.length) || !(shape >= 0 && shape < D.LOOKS.shape.length)) return fail('Pick from the options.');
    s.look = { skin: skin | 0, hair: hair | 0, shape: shape | 0 };
    return ok('Looking good.');
  }
  function buyClothes(s, id) {
    var c = D.CLOTHES[id];
    if (!c || c.gift || (c.rules && !(s.rules >= c.rules))) return fail('No such item.');
    if (c.city && c.city.indexOf(cityOf(s)) < 0) return fail('Sold only in ' + c.city.map(function (k) { return D.CITIES[k].name; }).join(' or ') + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.wardrobe.some(function (w) { return w.id === id; })) return fail('You already own this.');
    var cost = price(s, c.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + c.name)) return fail(c.name + ' costs ' + naira(cost) + '.');
    s.wardrobe.push({ id: id });
    wear(s, id);
    return finish(s, ok('You bought and put on the ' + c.name + '.'));
  }
  function wear(s, id) {
    var c = D.CLOTHES[id];
    if (!c || !s.wardrobe.some(function (w) { return w.id === id; })) return fail('You do not own that.');
    if (c.slot === 'dress') { delete s.outfit.top; delete s.outfit.bottom; }
    if (c.slot === 'top' || c.slot === 'bottom') delete s.outfit.dress;
    s.outfit[c.slot] = id;
    return ok('Wearing the ' + c.name + '.');
  }
  function takeOff(s, slot) {
    if (!s.outfit || !s.outfit[slot]) return fail('Nothing to take off.');
    delete s.outfit[slot];
    return ok('Taken off.');
  }

  /* ---------- garage and hangar ---------- */

  /* ---------- car wear and Ladipo (rules 12) ---------- */
  // The car instance you drive: your pick, else the fastest car (as bestCar).
  // Where the agberos collect ground money from drivers (rules 14).
  var GROUND_MONEY = { oshodi: 1, island: 1, vi: 1, lekki: 1, surulere: 1, ikeja: 1 };
  function drivenVehicle(s) {
    var dv = s.vehicles && s.driving >= 0 ? s.vehicles[s.driving] : null;
    if (dv && D.VEHICLES[dv.id].kind === 'car') return dv;
    var best = null;
    (s.vehicles || []).forEach(function (v) { var V = D.VEHICLES[v.id]; if (V.kind === 'car' && (!best || V.speed > D.VEHICLES[best.id].speed)) best = v; });
    return best;
  }
  // Wear builds with every km; the older and cheaper the car, the likelier a breakdown.
  function breakdownOdds(v) {
    var V = D.VEHICLES[v.id], w = v.wear || 0;
    return Math.min(0.25, (0.004 + w / 40000) * (V.price < 10000000 ? 1.5 : V.price >= 40000000 ? 0.6 : 1));
  }
  function carWear(s, km) {
    var v = drivenVehicle(s); if (!v) return '';
    v.wear = Math.round(((v.wear || 0) + km) * 10) / 10;
    if (rand(s) >= breakdownOdds(v)) return '';
    var V = D.VEHICLES[v.id], fix = price(s, Math.max(5000, V.upkeep * 2));
    pay(s, fix, 'Roadside mechanic: ' + V.name) || addDebt(s, fix, 'Roadside mechanic');
    advance(s, 90);
    applyFx(s, { stress: 12 });
    s.stats.breakdowns = (s.stats.breakdowns || 0) + 1;
    log(s, '🔧 Your ' + V.name + ' broke down on the way. A roadside mechanic fixed it for ' + naira(fix) + '.', 'bad');
    return 'Your ' + V.name + ' broke down on the way: 90 minutes and ' + naira(fix) + ' at a roadside mechanic. Service it at Ladipo.';
  }
  function serviceCost(s) {
    return (s.vehicles || []).reduce(function (a, v) { var V = D.VEHICLES[v.id]; return a + (V.kind === 'car' && (v.wear || 0) > 0 ? price(s, Math.max(15000, V.upkeep * 3)) : 0); }, 0);
  }
  function serviceBlock(s) {
    if (!(s.rules >= 12)) return 'This life started before car wear came to Lagos';
    if (!(s.vehicles || []).some(function (v) { return D.VEHICLES[v.id].kind === 'car'; })) return 'You do not own a car';
    if (!serviceCost(s)) return 'Your cars are freshly serviced';
    if (s.loc !== 'mushin') return 'Ladipo auto market is in Mushin';
    if (dow(s) === 6) return 'Ladipo is closed on Sundays';
    var h = hour(s); if (h < 8 || h >= 18) return 'Mechanics work 08:00 to 18:00';
    if (busyBlock(s)) return busyBlock(s);
    if (!canAfford(s, serviceCost(s))) return 'A service costs ' + naira(serviceCost(s));
    return null;
  }
  function serviceCars(s) {
    var why = serviceBlock(s); if (why) return fail(why + '.');
    var cost = serviceCost(s);
    s.alerts = [];
    pay(s, cost, 'Ladipo: car service');
    (s.vehicles || []).forEach(function (v) { if (D.VEHICLES[v.id].kind === 'car') v.wear = 0; });
    advance(s, 120);
    return finish(s, ok('🔧 Oil, filters, brake pads and a "small something" for the boys: your cars are serviced (' + naira(cost) + ').'));
  }
  function wearInfo(s, i) { var v = s.vehicles[i]; return v && s.rules >= 12 && D.VEHICLES[v.id].kind === 'car' ? { wear: Math.round(v.wear || 0), odds: breakdownOdds(v) } : null; }

  function bestCar(s) {
    var dv = s.vehicles && s.driving >= 0 ? s.vehicles[s.driving] : null;
    if (dv && D.VEHICLES[dv.id].kind === 'car') return D.VEHICLES[dv.id];
    var best = null;
    (s.vehicles || []).forEach(function (v) { var V = D.VEHICLES[v.id]; if (V.kind === 'car' && (!best || V.speed > best.speed)) best = V; });
    return best;
  }
  function buyVehicle(s, id) {
    var V = D.VEHICLES[id];
    if (!V || (V.rules && !(s.rules >= V.rules))) return fail('No such vehicle.');
    if (V.city && V.city.indexOf(cityOf(s)) < 0) return fail('Sold only in ' + V.city.map(function (k) { return D.CITIES[k].name; }).join(' or ') + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if ((s.vehicles || []).length >= 12) return fail('Your garage is full.');
    var cost = price(s, V.price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought ' + V.name)) return fail(V.name + ' costs ' + naira(cost) + '.');
    s.vehicles.push({ id: id, paid: cost }); if (s.rules >= 58 && V.kind === 'car') s.vehicles[s.vehicles.length - 1].papers = s.t + PAPERS_LIFE;
    log(s, 'You bought a ' + V.name + '. Upkeep is ' + naira(price(s, V.upkeep)) + ' a week.', 'good');
    return finish(s, ok('Congratulations on your ' + V.name + '!'));
  }
  function vehicleUpkeep(s, id) { return price(s, D.VEHICLES[id].upkeep * (s.rules >= 8 ? 1.5 : 1)); }
  // Pick the car you drive; -1 goes back to the fastest one.
  function driveVehicle(s, idx) {
    if (idx === -1) { s.driving = -1; return ok('You will drive your fastest car.'); }
    var v = s.vehicles && s.vehicles[idx];
    if (!v || D.VEHICLES[v.id].kind !== 'car') return fail('Pick one of your cars.');
    s.driving = idx;
    return ok('You are driving the ' + D.VEHICLES[v.id].name + '.');
  }
  function sellVehicle(s, idx) {
    var v = s.vehicles && s.vehicles[idx];
    if (!v) return fail('No such vehicle.');
    var val = roundTo(v.paid * 0.5, 1000);
    s.alerts = [];
    s.vehicles.splice(idx, 1);
    if (s.driving === idx) s.driving = -1; else if (s.driving > idx) s.driving--;
    earn(s, val, 'Sold ' + D.VEHICLES[v.id].name);
    return finish(s, ok('Sold for ' + naira(val) + '.'));
  }

  /* ---------- Mainland Estate plots ---------- */

  function plotCount() { return D.ESTATE.cols * D.ESTATE.rows; }
  function plotXY(n) {
    var c = n % D.ESTATE.cols, r = Math.floor(n / D.ESTATE.cols);
    return { x: D.ESTATE.x0 + c * D.ESTATE.gap + D.ESTATE.gap / 2, y: D.ESTATE.y0 + r * D.ESTATE.gap + D.ESTATE.gap / 2 };
  }
  // Plots lived in by Lagosians who are not players (fixed, the same for everyone).
  function plotTakenByNpc(n) {
    var h = Math.imul((n + 17) * 2654435761, 1597334677) >>> 0;
    return (h % 100) < 38;
  }
  function myPlot(s) {
    var p = s.properties.filter(function (x) { return x.id === D.ESTATE.property; })[0];
    return p ? p.plot : null;
  }
  // The shared store decides who else owns a plot; the engine only refuses NPC
  // plots and a second plot, and takes the money (a recorded, replayable debit).
  function buyPlot(s, n) {
    n = n | 0;
    if (s.rules >= 42 && cityOf(s) !== 'lagos') return fail('This is Lagos property. Buy it when you are in Lagos.');
    if (n < 0 || n >= plotCount()) return fail('No such plot.');
    if (plotTakenByNpc(n)) return fail('Someone already lives on this plot.');
    if (myPlot(s) != null) return fail('You already own a house in ' + D.ESTATE.name + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var cost = price(s, D.PROPERTIES[D.ESTATE.property].price);
    s.alerts = [];
    if (!pay(s, cost, 'Bought plot ' + (n + 1) + ', ' + D.ESTATE.name)) return fail('A house here costs ' + naira(cost) + '.');
    s.properties.push({ id: D.ESTATE.property, value: cost, plot: n });
    unlock(s, 'landlord');
    log(s, 'You own a house on plot ' + (n + 1) + ' in ' + D.ESTATE.name + '. Move in from the Money tab: no rent, ever.', 'good');
    return finish(s, ok('Plot ' + (n + 1) + ' is yours.'));
  }

  /* ---------- billboards ----------
   * The engine only takes the rent (a recorded, replayable debit). What the
   * ad says lives in the shared store and is built from fixed parts. */

  function boardDef(id) {
    for (var i = 0; i < D.BILLBOARDS.length; i++) if (D.BILLBOARDS[i].id === id) return D.BILLBOARDS[i];
    return null;
  }
  function boardRent(s) { return price(s, D.BILLBOARD_RENT); }
  // Price for a board and plan: busier boards and longer runs cost more.
  function boardQuote(s, id, plan) {
    var b = boardDef(id), P = D.AD_PLANS[plan];
    if (!b || !P) return 0;
    return roundTo(price(s, D.BILLBOARD_RENT * (b.traffic || 1) * P.mult), 500);
  }

  // plan is optional: lives recorded before plans existed rent for one day at the flat price.
  function rentBoard(s, id, plan) {
    var b = boardDef(id);
    if (!b) return fail('No such billboard.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (plan != null && !D.AD_PLANS[plan]) return fail('Pick how long your ad runs.');
    var cost = plan == null ? boardRent(s) : boardQuote(s, id, plan), days = plan == null ? 1 : D.AD_PLANS[plan].days;
    s.alerts = [];
    if (!pay(s, cost, 'Billboard rental: ' + b.name)) return fail('Renting this board costs ' + naira(cost) + '.');
    unlock(s, 'billboard');
    log(s, 'Your ad is up on the ' + b.name + ' billboard for ' + (days === 1 ? '24 hours' : days + ' days') + '.', 'good');
    return finish(s, ok('Your ad is on air at ' + b.name + '.', { days: days, cost: cost }));
  }

  // Ad slogans: the fixed list, plus your own businesses by name and district.
  function adSlogans(s) {
    var out = D.AD_SLOGANS.map(function (t, i) { return { code: 's' + i, text: t }; });
    (s.businesses || []).forEach(function (b) {
      var code = 'b:' + b.id + ':' + homeDistrict(s);
      if (!out.some(function (o) { return o.code === code; })) out.push({ code: code, text: D.BUSINESSES[b.id].name + ' now open in ' + D.DISTRICTS[homeDistrict(s)].name });
    });
    return out;
  }
  // Turn a stored slogan code back into text; null when it is not a valid code.
  function sloganText(code) {
    if (typeof code !== 'string') return null;
    var m = /^s(\d{1,2})$/.exec(code);
    if (m) return D.AD_SLOGANS[+m[1]] || null;
    m = /^b:([a-z]+):([a-z]+)$/.exec(code);
    if (m && D.BUSINESSES[m[1]] && D.DISTRICTS[m[2]]) return D.BUSINESSES[m[1]].name + ' now open in ' + D.DISTRICTS[m[2]].name;
    return null;
  }
  // Validate an ad read from the shared store. Returns a clean ad or null.
  function checkAd(raw, now) {
    if (!raw || typeof raw !== 'object' || !boardDef(raw.board)) return null;
    var e = raw.emoji, c = raw.color, text = sloganText(raw.slogan);
    if (!(e >= 0 && e < D.AD_EMOJI.length && Math.round(e) === e) || !(c >= 0 && c < D.AD_COLORS.length && Math.round(c) === c) || !text) return null;
    if (typeof raw.until !== 'number' || raw.until <= now || raw.until > now + (7 * 24 + 1) * 3600 * 1000) return null;
    return { board: raw.board, emoji: D.AD_EMOJI[e], text: text, color: D.AD_COLORS[c], until: raw.until, at: typeof raw.at === 'number' ? raw.at : 0 };
  }

  // Picture ads: an approved picture (written by the owner) shows only while
  // the player's matching payment record is live. Returns a clean ad or null.
  var PIC_MAX = 123000; // about 90 KB of image as base64
  function checkPictureAd(img, paid, now) {
    if (!img || !paid || typeof img !== 'object' || typeof paid !== 'object') return null;
    if (typeof img.img !== 'string' || img.img.length > PIC_MAX || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+\/]+={0,2}$/.test(img.img)) return null;
    if (typeof img.sub !== 'string' || !/^[a-z0-9]{6,24}$/.test(img.sub) || paid.sub !== img.sub) return null;
    var P = D.AD_PLANS[img.plan];
    if (!P || !boardDef(img.board) || paid.board !== img.board) return null;
    if (typeof paid.until !== 'number' || paid.until <= now || paid.until > now + (P.days * 24 + 1) * 3600 * 1000) return null;
    return { board: img.board, img: img.img, until: paid.until, plan: img.plan, at: typeof paid.at === 'number' ? paid.at : 0 };
  }

  /* ---------- scoring & goals ---------- */

  function debts(s) {
    return s.arrears + s.loans.reduce(function (a, l) { return a + l.bal; }, 0);
  }
  function netWorth(s) {
    var assets = s.cash + s.bank;
    if (s.ajo && !s.ajo.received) assets += s.ajo.paid;
    s.businesses.forEach(function (b) { assets += roundTo(b.paid * 0.6, 50); });
    s.properties.forEach(function (p) { assets += p.value; });
    if (s.car) assets += roundTo(D.CAR.price * 0.5 * s.econ.infl, 1000);
    (s.vehicles || []).forEach(function (v) { assets += roundTo(v.paid * 0.5, 1000); });
    assets += bondsHeld(s) + stocksValue(s);
    (s.items || []).forEach(function (it) { assets += roundTo(it.paid * 0.4, 50); });
    return assets - debts(s);
  }

  function unlock(s, id) {
    if (s.ach[id]) return;
    s.ach[id] = s.t;
    log(s, 'Achievement: ' + ACHIEVEMENTS[id], 'ach');
  }

  function goalProgress(s) {
    switch (s.goal) {
      case 'japa': {
        var funds = Math.min(1, (s.cash + s.bank) / 15000000);
        return { done: s.edu.ieltsPassed && funds >= 1, parts: [
          { label: 'IELTS passed', done: s.edu.ieltsPassed, value: s.edu.ieltsPassed ? 1 : Math.min(0.9, s.edu.ielts / 20) },
          { label: 'Proof of funds ₦15m (cash + bank)', done: funds >= 1, value: funds }
        ] };
      }
      case 'landlord': {
        var house = s.properties.some(function (p) { return D.PROPERTIES[p.id].house; });
        return { done: house, parts: [{ label: 'Own a house (cheapest ' + naira(price(s, D.PROPERTIES.iko_house.price)) + ')', done: house, value: house ? 1 : Math.min(0.99, Math.max(0, netWorth(s)) / price(s, D.PROPERTIES.iko_house.price)) }] };
      }
      case 'odogwu': {
        var lvl = s.job ? s.job.level : 0;
        return { done: lvl >= 4, parts: [{ label: 'Career level 5 of 5', done: lvl >= 4, value: lvl / 4 }] };
      }
      default:
        return { done: false, parts: [{ label: 'Net worth ₦1m', done: netWorth(s) >= 1000000, value: Math.min(1, Math.max(0, netWorth(s)) / 1000000) }] };
    }
  }

  // Runs after every player action.
  // Rules 29: a passport stamp the first time you are in each city (no dice, no money), and three travel achievements.
  function stampPassport(s) {
    var c = cityOf(s); s.stamps = s.stamps || {}; if (s.stamps[c] != null) return;
    s.stamps[c] = day(s); if (Object.keys(s.stamps).length > 1) log(s, '🛂 New passport stamp: ' + D.CITIES[c].name + '.', 'good');
    var has = function (k) { return s.stamps[k] != null; };
    if (has('accra') && has('kumasi') && has('capecoast')) unlock(s, 'ghana_tour');
    if (has('ldn') && has('dxb')) unlock(s, 'globetrotter');
    if (Object.keys(D.CITIES).every(function (k) { return !cityOpen(s, k) || has(k); })) unlock(s, 'every_city');
  }
  function passport(s) { return s.rules >= 29 ? Object.keys(D.CITIES).filter(function (k) { return cityOpen(s, k); }).map(function (k) { return { city: k, name: D.CITIES[k].name, day: s.stamps && s.stamps[k] != null ? s.stamps[k] : null }; }) : null; }
  function finish(s, res) {
    if (s.rules >= 48 && s.bets && s.bets.length) settleBets(s);
    if (s.rules >= 29) stampPassport(s);
    if (!s.over && (s.needs.hunger <= 0 || s.needs.energy <= 0)) collapse(s, res);
    if (s.over) res.over = true;
    var w = netWorth(s);
    if (w > s.stats.peakWorth) s.stats.peakWorth = w;
    if (w >= 1000000) unlock(s, 'millionaire');
    if (!s.won && s.goal !== 'freestyle' && goalProgress(s).done) {
      s.won = { goal: s.goal, t: s.t };
      log(s, 'Goal complete: ' + D.GOALS[s.goal].name + '! Lagos did not finish you. You can keep playing.', 'ach');
      res.won = true;
    }
    return res;
  }

  function collapse(s, res) {
    var why = s.needs.hunger <= 0 ? 'hunger' : s.sick ? 'malaria' : 'exhaustion';
    if (s.sick) {
      // The hospital treats the malaria too: a drip and a course of drugs. Like the
      // ward bill, it is charged once a week at most; after that the charity fund pays.
      if (s.hospitalWeek !== week(s)) {
        var mb = price(s, 15000);
        if (s.hmo) log(s, 'Your ' + D.HMO[s.hmo].name + ' paid for the malaria treatment (' + naira(mb) + ').', 'good');
        else { var mp = payPartial(s, mb, 'Hospital: malaria treatment'); if (mp < mb) addDebt(s, mb - mp, 'Hospital bill'); }
      }
      s.sick = null;
    }
    // One bill per week at most; a broke patient is treated on credit once,
    // then by the hospital's charity fund. No spiral into endless debt.
    if (s.hospitalWeek !== week(s)) {
      s.hospitalWeek = week(s);
      var bill = price(s, 8000);
      if (s.hmo) log(s, 'Your ' + D.HMO[s.hmo].name + ' paid the hospital bill (' + naira(bill) + ').', 'good');
      else {
        var paid = payPartial(s, bill, 'General Hospital bill');
        if (paid < bill) addDebt(s, bill - paid, 'Hospital bill');
      }
    }
    var ward = s.hmo === 'premium';
    advance(s, ward ? 240 : 360);
    var hc = D.CITIES[cityOf(s)];
    s.loc = hc.hospital;
    s.needs.hunger = Math.max(s.needs.hunger, 60);
    s.needs.energy = Math.max(s.needs.energy, 60);
    s.needs.stress = clamp(s.needs.stress + (ward ? 5 : 15), 0, 100);
    var msg = 'You collapsed from ' + why + ' and woke up in ' + (ward ? 'a private ward near ' : '') + hc.hospitalName + '.';
    log(s, msg, 'bad');
    res.msg = (res.msg ? res.msg + ' ' : '') + msg;
    res.collapsed = true;
  }

  /* ---------- saves ---------- */

  function b64e(str) { return btoa(unescape(encodeURIComponent(str))); }
  function b64d(str) { return decodeURIComponent(escape(atob(str))); }

  function serialize(s) {
    var json = JSON.stringify(s);
    return 'LSG' + VERSION + '.' + b64e(json) + '.' + fnv('lasgidi' + json);
  }

  function deserialize(code) {
    var parts = String(code || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'LSG' + VERSION) throw new Error('That is not a Lasgidi save code.');
    var json = b64d(parts[1]);
    var s = JSON.parse(json);
    var tampered = fnv('lasgidi' + json) !== parts[2] || !verifyLedger(s);
    migrate(s);
    return { state: s, tampered: tampered };
  }

  // Cash and bank must equal opening balance plus every ledger line ever posted.
  // Upgrade saves made by older versions in place.
  // Fields added after v0.9 (quests, stocks, streak, staff): filled on every
  // load, because builds 23-25 stamped newer schema numbers without them.
  function ensureFields(s) {
    if (!s.quests) s.quests = {};
    if (!s.stocks) s.stocks = {};
    if (s.streak === undefined) s.streak = null;
    if (!s.staff) s.staff = [];
    if (!s.pets) s.pets = [];
    if (s.hmo === undefined) s.hmo = null;
    if (s.shop === undefined) s.shop = null;
    if (!s.creator) s.creator = { followers: 0, posts: 0, lastPost: -1 };
    if (s.phone === undefined) s.phone = null;
    if (s.title === undefined) s.title = null;
    if (!s.partyJoins) s.partyJoins = {};
    if (s.danfoDriver === undefined) s.danfoDriver = false;
    if (!s.haggles) s.haggles = {};
    if (s.sea === undefined) s.sea = null;
    if (s.mini === undefined) s.mini = null;
    if (s.nysc === undefined) s.nysc = null;
    if (s.sick === undefined) s.sick = null;
    if (!s.interviews) s.interviews = {};
    if (s.build === undefined) s.build = null;
  }
  function migrate(s) {
    if (s) ensureFields(s);
    if (!s || s.sv >= SCHEMA) return s;
    if (s.welfareDay == null) s.welfareDay = -1;
    if (s.viralWeek == null) s.viralWeek = -1;
    if (s.hospitalWeek == null) s.hospitalWeek = -1;
    if (!s.wk) s.wk = { inc: {}, out: {} };
    if (!s.history) s.history = [];
    if (s.report === undefined) s.report = null;
    if (s.replay === undefined) s.replay = null; // lives from before v0.5 cannot be replayed
    if (!s.items) s.items = [];
    if (!s.vehicles) s.vehicles = [];
    if (s.driving == null) s.driving = -1;
    if (!s.bonds) s.bonds = [];
    if (!s.gems) s.gems = {};
    if (!s.giftsOpened) s.giftsOpened = {};
    if (s.econ && s.econ.cbn === undefined) { s.econ.cbn = null; s.econ.cbnWeeks = 0; }
    if (!s.wardrobe) s.wardrobe = [];
    if (!s.outfit) s.outfit = {};
    if (!s.look) s.look = { skin: 2, hair: 0, shape: 1 };
    if (!s.quests) s.quests = {};
    if (!s.rules) { s.rules = 5; s.partner = null; s.kids = []; s.babyPause = -1; if (s.replay) s.replay.rules = 5; }
    s.sv = SCHEMA;
    return s;
  }

  /* ---------- advisor ---------- */

  function minutesUntilRent(s) {
    var d = day(s), target = (d + ((5 - dow(s) + 7) % 7)) * 1440 + 720;
    if (target <= s.t) target += 7 * 1440;
    return target - s.t;
  }

  function route(s, dest, prefer) {
    var opts = travelOptions(s, dest).filter(function (o) { return !o.disabled; });
    if (!opts.length) return null;
    opts.sort(prefer === 'cheap'
      ? function (a, b) { return a.cost - b.cost || a.mins - b.mins; }
      : function (a, b) { return a.mins - b.mins || a.cost - b.cost; });
    return opts[0];
  }
  // For advice: the cheapest ride, but not a long walk when the player can pay for something better.
  function adviseRoute(s, dest) {
    var opts = travelOptions(s, dest).filter(function (o) { return !o.disabled; })
      .sort(function (a, b) { return a.cost - b.cost || a.mins - b.mins; });
    return opts.filter(function (o) { return !(o.mode === 'trek' && o.km > 3); })[0] || opts[0] || null;
  }

  function hhmm(mins) { return String(Math.floor(mins / 60) % 24).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0'); }

  function foodHint(s) {
    var here = availableActions(s).filter(function (a) { return !a.disabled && ((a.fx && a.fx.hunger >= 30 && a.special !== 'welfare') || a.special === 'cook'); })
      .sort(function (a, b) { return a.price - b.price; })[0];
    if (here) return { kind: 'warn', text: 'Your belle is empty. ' + here.label + (here.price ? ' for ' + naira(here.price) : '') + '.', act: { type: 'act', id: here.id } };
    var welfare = availableActions(s).filter(function (a) { return !a.disabled && a.special === 'welfare'; })[0];
    if (welfare) return { kind: 'warn', text: 'You are broke and hungry. ' + welfare.label + '.', act: { type: 'act', id: welfare.id } };
    var best = null;
    Object.keys(D.PLACE_ACTIONS).forEach(function (d) {
      if (d === s.loc || districtCity(d) !== cityOf(s)) return;
      D.PLACE_ACTIONS[d].forEach(function (a) {
        if (!(a.fx && a.fx.hunger >= 30) || a.special === 'welfare' || !inWindow(s, a.when)) return;
        var r = route(s, d, 'cheap');
        if (!r || !canAfford(s, r.cost + price(s, a.cost))) return;
        if (r.mode === 'trek' && r.km > 5) return;
        var score = r.mins + (r.cost + price(s, a.cost)) / 100;
        if (!best || score < best.score) best = { score: score, d: d, a: a, r: r };
      });
    });
    if (best) return { kind: 'warn', text: 'Your belle is empty. ' + best.a.label + ' in ' + D.DISTRICTS[best.d].name + ' (' + D.MODES[best.r.mode].name + ', ' + fmtMins(best.r.mins) + ').', act: { type: 'travel', dest: best.d, mode: best.r.mode } };
    return { kind: 'warn', text: 'Your belle is empty and food is out of reach. Go home and ask a neighbour.' };
  }

  // What one more missed shift means. Strikes survive a quick re-hire, so a rejoined worker can already be on 3.
  function strikeNote(s, verb) {
    var n = s.job.missed || 0;
    return n >= 2 ? 'gets you sacked (you already have ' + n + ' strike' + (n === 1 ? '' : 's') + ')' : verb + ' strike ' + (n + 1) + ' of 3';
  }
  function shiftHint(s) {
    var c = D.CAREERS[s.job.id], m = minuteOfDay(s), st = c.start * 60;
    if (c.days.indexOf(dow(s)) < 0 || s.job.lastShift === day(s) || m > st + 60) return null;
    var title = c.titles[s.job.level];
    var shiftMins = c.end * 60 - Math.max(m, st);
    var p = project(s, { mins: shiftMins, special: 'shift', fx: {} });
    if (p.energy <= 5 || p.hunger <= 5) {
      var slack = st + 15 - m;
      if (p.hunger <= 5 && p.energy > 5 && slack >= 45) { var fh = foodHint(s); if (fh && fh.act && fh.act.type === 'act') return { kind: 'warn', text: 'Eat before your ' + title + ' shift or you will collapse on the job. ' + fh.text.replace(/^[^.]+\.\s*/, ''), act: fh.act }; }
      // Too little time for a meal? A quick snack here that covers the gap and still lets you clock in on time.
      if (p.hunger <= 5 && p.energy > 5 && slack >= 15) {
        var needH = 6 - p.hunger, snack = availableActions(s).filter(function (x) {
          return !x.disabled && !x.collapseRisk && x.fx && (x.fx.hunger || 0) - DECAY.hunger * x.mins / 60 >= needH && x.mins <= slack && !x.gig && !x.isWork;
        }).sort(function (x, y) { return (x.mins - y.mins) || (x.price - y.price); })[0];
        if (snack) return { kind: 'warn', text: 'You will be starving before this ' + title + ' shift ends. ' + snack.label + ' first (' + fmtMins(snack.mins) + (snack.price ? ', ' + naira(snack.price) : ', free') + '), then clock in.', act: { type: 'act', id: snack.id } };
      }
      if (p.energy <= 5 && homeDistrict(s) === s.loc && slack >= 120) return { kind: 'warn', text: 'You are too tired for a ' + fmtMins(shiftMins) + ' shift. Nap first; there is time.', act: { type: 'act', id: 'home_nap' } };
      return { kind: 'warn', text: 'You are not fit for today\'s ' + fmtMins(shiftMins) + ' ' + title + ' shift. Working it means collapsing; skipping it ' + strikeNote(s, 'is') + '.' };
    }
    if (s.loc === c.district) {
      if (m >= st - 60) return { kind: 'go', text: 'Your ' + title + ' shift is open. Clock in' + (m > st + 15 ? ' now. You are already late.' : ' before ' + hhmm(st + 15) + ' for full pay.'), act: { type: 'act', id: 'work_shift' } };
      return { kind: 'info', text: 'Your shift starts here at ' + hhmm(st) + '. Clock-in opens at ' + hhmm(st - 60) + '.' };
    }
    // Cheapest ride that still arrives on time; fastest if none can.
    var opts = travelOptions(s, c.district).filter(function (o) { return !o.disabled; })
      .sort(function (a, b) { return a.cost - b.cost || a.mins - b.mins; });
    var r = opts.filter(function (o) { return m + o.mins <= st + 15 && !(o.mode === 'trek' && o.km > 3); })[0] || route(s, c.district, 'fast');
    if (!r) return { kind: 'warn', text: 'You cannot afford any ride to work in ' + D.DISTRICTS[c.district].name + '.' };
    // The leave-by time must use the traffic at that time, not now: before 06:00 the roads are clear, then the rush starts.
    var by = st - r.mins, byMins = r.mins;
    for (var it = 0; it < 3; it++) { var rm = rideAt(s, c.district, r.mode, by); if (rm == null) break; byMins = rm; by = st - rm; }
    by = Math.max(m, by);
    // Leaving later only helps if the cheap ride still makes it then.
    if (m + r.mins <= st + 15 && by - m > 60) return { kind: 'info', text: 'Shift at ' + hhmm(st) + ' in ' + D.DISTRICTS[c.district].name + '. Leave by ' + hhmm(by) + ' (' + D.MODES[r.mode].name + ', ' + fmtMins(byMins) + (r.cost ? ', ' + naira(r.cost) : '') + ').' };
    var arrive = m + r.mins;
    if (arrive > st + 60) return { kind: 'warn', text: 'You will miss today\'s ' + title + ' shift. That ' + strikeNote(s, 'is') + '.' };
    if (st - arrive <= 90) return { kind: 'go', text: 'Leave now for work in ' + D.DISTRICTS[c.district].name + ': ' + D.MODES[r.mode].name + ', ' + fmtMins(r.mins) + (r.cost ? ', ' + naira(r.cost) : '') + (arrive > st + 15 ? '. You will be late.' : '.'), act: { type: 'travel', dest: c.district, mode: r.mode } };
    return { kind: 'info', text: 'Shift at ' + hhmm(st) + ' in ' + D.DISTRICTS[c.district].name + '. Leave by ' + hhmm(by) + ' (' + D.MODES[r.mode].name + ', ' + fmtMins(byMins) + ').' };
  }
  // How long a ride would take if you set off at minute-of-day `at` today (traffic and weather then). Restores the clock.
  function rideAt(s, dest, mode, at) {
    var t0 = s.t; s.t = t0 - minuteOfDay(s) + Math.max(0, at);
    try { var o = travelOptions(s, dest).filter(function (x) { return x.mode === mode; })[0]; return o && !o.disabled ? o.mins : null; } finally { s.t = t0; }
  }

  function jobHint(s, nearHome) {
    var best = null;
    Object.keys(D.CAREERS).forEach(function (cid) {
      var c = D.CAREERS[cid], connect = connectFor(s, cid);
      if (districtCity(c.district) !== cityOf(s)) return;
      if ((c.rules && !(s.rules >= c.rules)) || visitBar(s, c.district)) return; // rules 42: careers for residents only
      if (nearHome && ((s.job && s.job.id === cid) || distance(homeDistrict(s), c.district) > 6)) return;
      // Never talk someone out of a better-paid career just to shorten the commute.
      if (nearHome && s.job && c.pay[0] < D.CAREERS[s.job.id].pay[s.job.level] * 0.6) return;
      if (skillLevel(s, c.skill) < c.req[0] && !connect) return;
      if (c.degree && !s.edu.degree && !connect) return;
      var r = c.district === s.loc ? { mins: 0, cost: 0 } : adviseRoute(s, c.district);
      if (!r) return;
      // Rank by the daily commute from home, not by where you stand now.
      var commuteKm = homeDistrict(s) === c.district ? 0 : distance(homeDistrict(s), c.district);
      var score = commuteKm * 8 - c.pay[0] / 100;
      if (!best || score < best.score) best = { score: score, cid: cid, r: r };
    });
    if (!best) return nearHome ? null : { kind: 'info', text: 'No job will take you yet. Build Hustle with gigs like hawking in Oshodi.' };
    var c = D.CAREERS[best.cid];
    if (c.district === s.loc) return { kind: 'go', text: 'You have no job. ' + c.titles[0] + ' (' + naira(c.pay[0]) + '/shift) is hiring right here.', act: { type: 'apply', id: best.cid } };
    return { kind: 'go', text: 'You have no job. ' + c.titles[0] + ' in ' + D.DISTRICTS[c.district].name + ' will take you (' + naira(c.pay[0]) + '/shift). Apply in person.', act: { type: 'travel', dest: c.district, mode: best.r.mode } };
  }

  // Far from home (another city) and tired or late: the cheapest bed here you can pay for.
  function lodgeHint(s) {
    if (districtCity(homeDistrict(s)) === cityOf(s)) return null;
    var o = lodgingOptions(s).filter(function (x) { return !x.disabled; }).sort(function (a, b) { return a.price - b.price; })[0];
    return o ? { kind: 'warn', text: 'You are far from home. ' + o.name + ' here: ' + naira(o.price) + ' a night.', act: { type: 'lodge', id: o.id } } : null;
  }
  // Stress climbs 2 an hour for each need under 25, and it cuts work performance and learning. So the advisor names a cheap
  // fix as soon as social life, enjoyment or hygiene drops under 25 (before stress builds), not only once stress is high.
  function upkeepHint(s) {
    var low25 = ['social', 'fun', 'hygiene'].filter(function (k) { return s.needs[k] < 25; });
    if (s.needs.stress <= 75 && !low25.length) return null;
    var early = s.needs.stress <= 75;
    // Stress comes from neglected needs, so fix the lowest one, cheaply.
    var lowNeed = ['social', 'fun', 'hygiene'].sort(function (x, y) { return s.needs[x] - s.needs[y]; })[0];
    var cap = Math.min(price(s, 1000), (s.cash + s.bank) / 5);
    var calm = availableActions(s).filter(function (a) {
      return !a.disabled && a.fx && !a.collapseRisk && !(a.fx.energy < -10) && a.price <= cap && !a.gig &&
        ((a.fx[lowNeed] || 0) > 0 || (a.fx.stress || 0) < 0);
    }).sort(function (a, b) {
      var ra = (a.fx[lowNeed] || 0) > 0 ? 0 : 1, rb = (b.fx[lowNeed] || 0) > 0 ? 0 : 1;
      return (ra - rb) || (a.price - b.price) || ((b.fx[lowNeed] || 0) - (a.fx[lowNeed] || 0));
    })[0];
    if (calm && !((calm.fx[lowNeed] || 0) > 0)) lowNeed = 'stress';
    if (early && (!calm || lowNeed === 'stress')) return null; // nothing cheap fixes it here, and stress is not high yet
    return calm ? { kind: 'info', text: (lowNeed === 'stress' ? (s.job ? 'Stress is high and your work suffers. ' : 'Stress is high. ') : (early ? 'Your ' : 'Stress is high because your ') + ({ social: 'social life', fun: 'enjoyment', hygiene: 'hygiene' })[lowNeed] + ' is low. ') + calm.label + (calm.price ? ' (' + naira(calm.price) + ')' : ' (free)') + '.', act: { type: 'act', id: calm.id } }
      : { kind: 'info', text: (s.job ? 'Stress is high and your work suffers. ' : 'Stress is high. ') + 'Worship on Lagos Island, a beach day or Nollywood at home will calm you down.' };
  }
  function freeTimeHint(s) {
    var h = hour(s), gap = nextShiftStart(s);
    if (h < 8 || h >= 21 || (gap != null && gap < 180) || s.needs.energy < 30) return null;
    if (s.needs.hunger < 40) { var fh = foodHint(s); return fh && fh.act ? { kind: 'info', text: 'Free time: eat now, before hunger catches you. ' + fh.text.replace(/^[^.]+\.\s*/, ''), act: fh.act } : null; }
    var fits = function (x) { return !x.disabled && !x.collapseRisk && (gap == null || x.mins + 90 <= gap) && !(x.fx && x.fx.energy < -15); };
    var acts = availableActions(s);
    if (s.cash + s.bank < (s.rentRate || 0) * 6) {
      var g = acts.filter(function (x) { return fits(x) && x.gig && x.earn; }).sort(function (x, y) { return (y.earnEst || 0) / y.mins - (x.earnEst || 0) / x.mins; })[0];
      if (g) return { kind: 'info', text: 'Free time? ' + g.label + ' pays about ' + naira(g.earnEst) + ' (' + fmtMins(g.mins) + ').', act: { type: 'act', id: g.id } };
    }
    var k = s.needs.fun <= s.needs.social ? 'fun' : 'social'; if (s.needs[k] >= 85) return null;
    var cap = Math.min(price(s, 1000), (s.cash + s.bank) / 20);
    var a = acts.filter(function (x) { return fits(x) && !x.gig && !x.isWork && x.fx && (x.fx[k] || 0) > 0 && x.price <= cap && !((x.fx.stress || 0) > 0); })
      .sort(function (x, y) { return (y.fx[k] / Math.max(15, y.mins)) - (x.fx[k] / Math.max(15, x.mins)) || x.price - y.price; })[0];
    if (!a) return null;
    return { kind: 'info', text: 'Free time. ' + a.label + (a.price ? ' (' + naira(a.price) + ')' : ' (free)') + ' for your ' + (k === 'fun' ? 'enjoyment' : 'social life') + '.', act: { type: 'act', id: a.id } };
  }
  function growHint(s) {
    var need = promotionNeeds(s); if (!need) return null;
    var k = D.CAREERS[s.job.id].skill, have = skillLevel(s, k); if (have >= need.skill) return null;
    var gap = nextShiftStart(s), cap = Math.min(price(s, 3000), (s.cash + s.bank - (s.rentRate || 0)) / 10);
    var a = availableActions(s).filter(function (x) {
      return !x.disabled && !x.gig && !x.isWork && x.xp && x.xp[k] > 0 && x.price <= cap && !(x.fx && x.fx.energy < -15) && (gap == null || x.mins + 60 <= gap);
    }).sort(function (x, y) { return (x.price - y.price) || (x.mins - y.mins); })[0];
    if (!a) return null;
    return { kind: 'info', text: 'Free time? Your next promotion needs ' + D.SKILLS[k] + ' ' + need.skill + ' (you have ' + have + '). ' + a.label + (a.price ? ' (' + naira(a.price) + ')' : ' (free)') + '.', act: { type: 'act', id: a.id } };
  }
  function advise(s) {
    if (s.pending.length || s.over) return [];
    var out = [], lh0;
    if (s.sick && !s.sick.drugs) out.push({ kind: 'warn', text: '🦟 You have malaria' + (day(s) - s.sick.since >= 3 ? ' and it is getting worse' : '') + '. Antimalarials from a chemist cost ' + naira(treatCost(s)) + '.', act: treatBlock(s) ? null : { type: 'treat' } });
    if (s.needs.hunger < 30) out.push(foodHint(s));
    if (s.needs.energy < 25) {
      if (homeDistrict(s) === s.loc) {
        var am3 = alarmMins(s);
        var hr0 = hour(s);
        out.push(am3 != null && am3 < 480
          ? { kind: 'warn', text: 'You are exhausted. Sleep with your alarm set so you do not miss work.', act: { type: 'act', id: 'home_alarm' } }
          // Afternoon: eight hours now ends near midnight and leaves you awake all night. Nap, then sleep properly tonight.
          : hr0 >= 11 && hr0 < 19 && s.needs.energy >= 5
          ? { kind: 'warn', text: 'You are exhausted. Nap now and go to bed properly tonight, so you are not awake all night.', act: { type: 'act', id: 'home_nap' } }
          : { kind: 'warn', text: 'You are exhausted. Sleep before you collapse.', act: { type: 'act', id: 'home_sleep' } });
      }
      else if (s.rules >= 52 && breakActions(s).length) { // rules 52: at work, recover here instead of going home
        var napUsed = dayCount(s, 'o:brk_nap');
        out.push(napUsed ? { kind: 'warn', text: 'You are exhausted. Grab a coffee or an energy drink from the kiosk by work (' + naira(price(s, 800)) + ').', act: { type: 'act', id: 'brk_coffee' } }
          : { kind: 'warn', text: 'You are exhausted. Take a power nap in the break room at work (45 min, free).', act: { type: 'act', id: 'brk_nap' } });
      }
      else if ((lh0 = lodgeHint(s))) out.push(lh0);
      else {
        var r = adviseRoute(s, homeDistrict(s));
        out.push({ kind: 'warn', text: 'You are exhausted. Go home to sleep' + (r ? ' (' + D.MODES[r.mode].name + ', ' + fmtMins(r.mins) + ').' : '.'), act: r ? { type: 'travel', dest: homeDistrict(s), mode: r.mode } : null });
      }
    }
    if (s.needs.energy >= 25 && hour(s) >= 21 && districtCity(homeDistrict(s)) !== cityOf(s)) { var lh = lodgeHint(s); if (lh) out.push(lh); }
    if (s.job) { var sh = shiftHint(s); if (sh) out.push(sh); }
    // A cheap net is the best malaria protection there is; say so once you can afford it.
    if (s.rules >= 11 && hour(s) >= 18 && homeDistrict(s) === s.loc && !s.sick && !(s.items || []).some(function (it) { return it.id === 'net'; })) {
      var netP = price(s, D.FURNITURE.net.price);
      if (s.cash + s.bank >= netP + (s.rentRate || 0) + price(s, 5000)) out.push({ kind: 'info', text: 'A mosquito net costs ' + naira(netP) + ' and cuts your malaria risk by 80%, which matters on nights NEPA takes light. Malaria drugs alone cost ' + naira(treatCost(s)) + '.', act: { type: 'buyitem', id: 'net' } });
    }
    if (s.job && hour(s) >= 20 && s.needs.energy < 70 && homeDistrict(s) === s.loc && !out.some(function (t) { return t.act && t.act.id === 'home_sleep'; })) {
      var nc = D.CAREERS[s.job.id];
      var am2 = alarmMins(s);
      if (am2 != null) out.push({ kind: 'go', text: 'Sleep now with your alarm set. Your next ' + nc.titles[s.job.level] + ' shift starts at ' + hhmm(nc.start * 60) + '.', act: { type: 'act', id: 'home_alarm' } });
    } else if (s.job && hour(s) >= 19 && s.needs.energy < 60 && homeDistrict(s) !== s.loc && !out.length) {
      var hr = adviseRoute(s, homeDistrict(s));
      if (hr) out.push({ kind: 'info', text: 'Head home to rest before tomorrow\'s shift (' + D.MODES[hr.mode].name + ', ' + fmtMins(hr.mins) + ').', act: { type: 'travel', dest: homeDistrict(s), mode: hr.mode } });
    }
    var due = minutesUntilRent(s);
    if (s.rentRate && due <= 48 * 60 && s.cash + s.bank < s.rentRate) {
      var gig = availableActions(s).filter(function (a) { return a.gig && a.earn && !a.disabled; })[0];
      out.push({ kind: 'warn', text: 'Rent of ' + naira(s.rentRate) + ' is due in ' + fmtMins(due) + '. You are ' + naira(s.rentRate - s.cash - s.bank) + ' short.' + (gig ? ' ' + gig.label + ' pays about ' + naira(gig.earnEst) + '.' : ''), act: gig ? { type: 'act', id: gig.id } : { type: 'tab', id: 'money' } });
    }
    var uk = upkeepHint(s); if (uk) out.push(uk); // ahead of the kitchen, housing, commute and side-gig tips
    if (s.pantry <= 1 && !out.some(function (t) { return t.kind === 'warn' && t.act && t.act.type !== 'tab'; })) {
      var shop = availableActions(s).filter(function (a) { return a.special === 'pantry7' && !a.disabled && a.price + s.rentRate <= s.cash + s.bank; })[0];
      if (shop) out.push({ kind: 'info', text: 'Your kitchen is empty. ' + shop.label.replace(/ \(7 meals\)/, '') + ': 7 meals for ' + naira(shop.price) + ', far cheaper than eating out.', act: { type: 'act', id: shop.id } });
    }
    if (s.job && s.rentRate) {
      var jc = D.CAREERS[s.job.id], weekly = jc.pay[s.job.level] * s.econ.wage * jc.days.length;
      if (s.rentRate > weekly * 0.45 && s.cash + s.bank < s.rentRate * 6) {
        var near = Object.keys(D.HOMES).filter(function (k) { return !D.HOMES[k].hidden && !(D.HOMES[k].rules && !(s.rules >= D.HOMES[k].rules)) && !visitBar(s, D.HOMES[k].district) && districtCity(D.HOMES[k].district) === districtCity(jc.district) && D.HOMES[k].rent * s.econ.infl <= weekly * 0.3; })
          .sort(function (x, y) { return distance(D.HOMES[x].district, jc.district) - distance(D.HOMES[y].district, jc.district); })[0];
        if (near && near !== s.home) {
          var mc = moveInCost(s, near).total, canMove = !s.arrears && canAfford(s, mc);
          out.push({ kind: 'warn', text: 'Rent (' + naira(s.rentRate) + ') eats most of your ' + naira(Math.round(weekly)) + ' weekly pay. ' + D.HOMES[near].name + ' is ' + naira(price(s, D.HOMES[near].rent)) + ' a week and close to work. Move-in costs ' + naira(mc) + '.',
            act: canMove ? { type: 'move', id: near } : { type: 'tab', id: 'money' } });
        }
      }
    }
    // After an eviction the old landlord is still owed; before one, say how close the quit notice is.
    if (s.arrears) out.push({ kind: 'warn', text: !s.rentLate ? 'You still owe your old landlord ' + naira(s.arrears) + '. Clear it on Money' + (!s.rentRate && /^squat/.test(s.home || '') ? ', then find a new place on Home.' : '.') : 'You owe ' + naira(s.arrears) + ' in rent: missed rent ' + s.rentLate + ' of 3. At 3 the landlord changes the locks.', act: { type: 'tab', id: 'money' } });
    if (!s.job) out.push(jobHint(s));
    else if (distance(homeDistrict(s), D.CAREERS[s.job.id].district) > 12) {
      // A long commute burns money and energy every day; a job near home may pay less but leave more.
      var local = jobHint(s, true);
      if (local && local.act) out.push(Object.assign(local, { kind: 'info', text: 'Your commute to ' + D.DISTRICTS[D.CAREERS[s.job.id].district].name + ' is ' + distance(homeDistrict(s), D.CAREERS[s.job.id].district) + ' km each way. ' + local.text.replace(/^You have no job\. /, 'Closer to home: ') }));
    }
    if (s.loc !== homeDistrict(s) && !out.some(function (t) { return t.act; })) {
      var home = route(s, homeDistrict(s), 'cheap');
      if (home && home.mode === 'trek' && s.cash + s.bank < price(s, 300)) {
        var g = availableActions(s).filter(function (a) { return a.gig && a.earn && !a.disabled; })[0];
        out.push(g ? { kind: 'warn', text: 'You are broke and far from home. ' + g.label + ' pays about ' + naira(g.earnEst) + ', enough for a ride.', act: { type: 'act', id: g.id } }
          : { kind: 'warn', text: 'You are broke and far from home. Trek back to ' + D.DISTRICTS[homeDistrict(s)].name + ' (' + fmtMins(home.mins) + ').', act: { type: 'travel', dest: homeDistrict(s), mode: 'trek' } });
      }
    }
    if (!out.length && s.cash + s.bank < s.rentRate * 2) {
      var gig2 = availableActions(s).filter(function (a) { return a.gig && a.earn && !a.disabled; })[0];
      if (gig2) out.push({ kind: 'info', text: 'Money is tight. ' + gig2.label + ' pays about ' + naira(gig2.earnEst) + '.', act: { type: 'act', id: gig2.id } });
    }
    if (s.needs.hygiene < 20 && homeDistrict(s) === s.loc) out.push({ kind: 'info', text: 'You smell. A bucket bath takes 30 minutes.', act: { type: 'act', id: 'home_bath' } });
    if (s.rules >= 6 && s.partner) {
      var pr = s.partner, la = loveActions(s).map(function (x) { return describe(s, x); }).filter(function (x) { return !x.disabled; });
      if (pr.aff < 35 && pr.stage !== 'married') {
        var lv = la.filter(function (x) { return x.id === 'love_date'; })[0] || la.filter(function (x) { return x.id === 'love_call' && pr.called !== day(s); })[0];
        out.push({ kind: 'warn', text: pr.name + ' feels ignored (' + pr.aff + '/100). ' + (lv ? lv.label + '.' : 'Call from home or take ' + pr.name + ' on a date.'), act: lv ? { type: 'act', id: lv.id } : null });
      } else if (pr.stage === 'introduced' && pr.aff >= 75 && weddingOptions(s).some(function (w) { return !w.disabled; })) {
        out.push({ kind: 'go', text: pr.name + ' is ready to marry you. Plan the wedding on the Me tab.', act: { type: 'tab', id: 'me' } });
      }
    }
    if (s.goal === 'japa' && !s.edu.ieltsPassed && s.edu.ielts < 10 && s.job) out.push({ kind: 'info', text: 'Japa plan: IELTS prep classes in Yaba raise your pass chance (' + s.edu.ielts + ' of 10+ done).' });
    if (s.goal === 'landlord' && s.bank < 100000 && !s.ajo && s.job) out.push({ kind: 'info', text: 'Landlord plan: an ajo forces you to save. Join one in the Money tab.', act: { type: 'tab', id: 'money' } });
    // Nothing pressing: suggest building the skill the next promotion needs, if it fits before the next shift.
    if (s.job && !out.some(function (t) { return t.act; })) { var gh = growHint(s); if (gh) out.push(gh); }
    // Still nothing to tap in your free time? Suggest something worth doing rather than an empty box.
    if (s.job && !out.some(function (t) { return t.act; })) { var ft = freeTimeHint(s); if (ft) out.push(ft); }
    var seenAct = {};
    return out.filter(function (t) {
      if (!t) return false;
      var key = t.act ? t.act.type + ':' + (t.act.id || t.act.dest) : null;
      if (key && seenAct[key]) return false;
      if (key) seenAct[key] = true;
      return true;
    }).slice(0, 3);
  }

  // A scored summary of this life, for the hall of lives.
  /* ---------- the next generation ---------- */
  var HEIR_CAP = 50000000, ESTATE_CUT = 0.1;
  function cleanHeir(h) {
    if (!h || typeof h !== 'object') return null;
    var int = function (v, lo, hi) { return typeof v === 'number' && Math.round(v) === v && v >= lo && v <= hi; };
    if (typeof h.name !== 'string' || !h.name || h.name.length > 24 || typeof h.parent !== 'string' || h.parent.length > 24) return null;
    if (!int(h.inherit, 0, HEIR_CAP) || !int(h.as, 0, 50) || !int(h.bond, 0, 100) || (h.school != null && !own(SCHOOLS, h.school))) return null;
    // The family line (oldest first) and the generation; heirs from before dynasties default to generation 2.
    var line = h.line == null ? [h.parent] : h.line, gen = h.gen == null ? 2 : h.gen;
    if (!Array.isArray(line) || !line.length || line.length > 8 || line.some(function (n) { return typeof n !== 'string' || !n || n.length > 24; }) || !int(gen, 2, 50)) return null;
    var out = { name: h.name, parent: h.parent, inherit: h.inherit, school: h.school || null, as: h.as, bond: h.bond, line: line.slice(), gen: gen };
    if (h.boosted === true) out.boosted = true; // money that came from a top-up stays Boosted down the family line
    return out;
  }
  // When a life with children ends: each child's share of the estate, and the family line.
  function heirOffers(s) {
    if (!s || s.challenge || !s.kids || !s.kids.length) return [];
    var estate = Math.max(0, netWorth(s)); // net worth is after debts
    var share = Math.min(HEIR_CAP, roundTo(estate * (1 - ESTATE_CUT) / s.kids.length, 1000));
    var me = String(s.name || 'Ade').slice(0, 24), line = ((s.heir && s.heir.line) || []).concat([me]).slice(-8), gen = (s.heir ? s.heir.gen || 2 : 1) + 1;
    return s.kids.map(function (k, i) {
      return cleanHeir({ name: kidName(s, i), parent: me, inherit: share, boosted: !!s.boosted || !!(s.heir && s.heir.boosted), school: k.school || null, line: line, gen: Math.min(50, gen),
        as: Math.min(50, (k.reports || []).filter(function (r) { return r.grade === 'A'; }).length), bond: Math.round(k.bond || 0) });
    }).filter(Boolean);
  }
  function heirOffer(s) { return heirOffers(s)[0] || null; }

  function lifeSummary(s) {
    var weeks = week(s) + 1, worth = netWorth(s), achievements = Object.keys(s.ach).length;
    var score = scoreOf({ worth: worth, weeks: weeks, achievements: achievements, won: !!s.won, level: s.job ? s.job.level : 0,
      married: !!(s.partner && s.partner.stage === 'married'), kids: (s.kids || []).length, status: statusPoints(s) });
    return {
      name: s.name, origin: s.origin, gen: s.heir ? s.heir.gen || 2 : 1, goal: s.goal, won: !!s.won, weeks: weeks, worth: worth,
      peak: s.stats.peakWorth, title: s.job ? D.CAREERS[s.job.id].titles[s.job.level] : null,
      home: s.home, achievements: achievements, score: score, tampered: !!s.tampered
    };
  }

  /* ---------- shared hall of fame ----------
   * Entries are written by players' own browsers, so they are untrusted.
   * Readers never trust a stored score: they rebuild it from the fields and
   * drop entries that no honest game could produce. A server-run engine is
   * the real fix (docs/REVIEW.md §5); this keeps casual edits off the board. */

  var FAME_FIELDS = { weeks: 1, worth: 1, achievements: 1, level: 1, won: 1, origin: 1, goal: 1, married: 1, kids: 1, status: 1 };

  function scoreOf(e) {
    return Math.round(Math.max(0, e.worth) / 1000 + e.weeks * 10 + e.achievements * 50 + (e.won ? 500 : 0) + e.level * 40 +
      (e.married ? 200 : 0) + (e.kids || 0) * 100 + Math.min(2000, (e.status || 0) * 2));
  }

  function fameEntry(s) {
    var e = {
      v: 1, weeks: week(s) + 1, worth: netWorth(s), achievements: Object.keys(s.ach).length,
      level: s.job ? s.job.level : 0, won: !!s.won, origin: s.origin, goal: s.goal,
      career: s.job ? s.job.id : null, home: s.home, seal: s.ledgerHash, lines: s.ledgerCount,
      married: !!(s.partner && s.partner.stage === 'married'), kids: (s.kids || []).length, status: statusPoints(s)
    };
    e.score = scoreOf(e);
    if (s.heir) { e.inherit = s.heir.inherit; e.gen = s.heir.gen || 2; }
    if (s.replay) { e.replay = { seed: s.replay.seed, goal: s.replay.goal, origin: s.replay.origin, rules: s.replay.rules, challenge: s.replay.challenge || null, acts: s.replay.acts }; ['heir', 'traits', 'home', 'look', 'outfit'].forEach(function (k) { if (s.replay[k] != null) e.replay[k] = s.replay[k]; }); } // everything replayLife needs to rebuild the same life
    return e;
  }

  // Returns a cleaned entry, or null when it is malformed or implausible.
  function checkFame(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var e = {};
    var int = function (v, lo, hi) { return typeof v === 'number' && isFinite(v) && Math.round(v) === v && v >= lo && v <= hi; };
    if (!int(raw.weeks, 1, 5200) || !int(raw.worth, -1e9, 1e12) || !int(raw.achievements, 0, Object.keys(ACHIEVEMENTS).length) || !int(raw.level, 0, 4)) return null;
    if (typeof raw.won !== 'boolean' || !own(D.ORIGINS, raw.origin) || !own(D.GOALS, raw.goal)) return null;
    if (raw.married != null && typeof raw.married !== 'boolean') return null;
    if (raw.kids != null && !int(raw.kids, 0, 3)) return null;
    if (raw.status != null && !int(raw.status, 0, 100000)) return null;
    Object.keys(FAME_FIELDS).forEach(function (k) { e[k] = raw[k]; });
    e.married = !!raw.married; e.kids = raw.kids || 0; e.status = raw.status || 0;
    e.career = own(D.CAREERS, raw.career) ? raw.career : null;
    e.home = own(D.HOMES, raw.home) ? raw.home : null;
    // Ceiling on wealth: starting cash plus a generous ₦3m a week.
    if (e.origin === 'heir') { if (!int(raw.inherit, 0, HEIR_CAP)) return null; e.inherit = raw.inherit; if (raw.gen != null) { if (!int(raw.gen, 2, 50)) return null; e.gen = raw.gen; } }
    else if (raw.gen != null) return null;
    if (e.worth > (e.origin === 'heir' ? e.inherit : Math.max(D.ORIGINS[e.origin].cash, D.START_MULT[e.origin] ? startCashFor(e.origin, 'ldn') : 0)) * 2 + e.weeks * 3000000) return null;
    if (e.level > 0 && !e.career) return null;
    e.score = scoreOf(e);
    return e;
  }

  /* ---------- replay verification ----------
   * The engine is deterministic: seed + starting choices + the ordered list
   * of player calls fully decide the outcome. A life that carries its log
   * can be rebuilt by anyone, and its ledger seal must come out identical.
   * Faking a score then means actually playing (or botting) it. */

  var MAX_ACTS = 10000; // ~190 KB of log, under the 256 KB row limit (about 140 weeks of play)
  var RECORDED = {}; // code -> engine function, filled in below

  function replayLife(rp) {
    if (!rp || typeof rp.seed !== 'number' || !Array.isArray(rp.acts) || rp.acts.length > MAX_ACTS) return null;
    if (!own(D.GOALS, rp.goal) || (rp.origin !== null && !own(D.ORIGINS, rp.origin))) return null;
    var rules = rp.rules == null ? 5 : rp.rules;
    if (!(rules >= 5 && rules <= RULES && Math.round(rules) === rules)) return null;
    if (rp.challenge != null && !CHALLENGE_ID.test(rp.challenge)) return null;
    if (rp.origin === 'heir' && !cleanHeir(rp.heir)) return null;
    if (rp.traits != null && !cleanTraits(rp.traits)) return null;
    var s; try { s = newGame({ seed: rp.seed, goal: rp.goal, origin: rp.origin || undefined, name: 'Replay', rules: rules, challenge: rp.challenge || undefined, heir: rp.heir, traits: rp.traits, startHome: rp.home, look: rp.look, outfit: rp.outfit }); } catch (e) { return null; }
    for (var i = 0; i < rp.acts.length; i++) {
      var a = rp.acts[i];
      if (!Array.isArray(a) || !RECORDED[a[0]]) return null;
      try { RECORDED[a[0]].fn.apply(null, [s].concat(a.slice(1))); } catch (e) { return null; }
    }
    return s;
  }

  // Rebuild an entry's life and check it lands exactly where it claims.
  function verifyFame(raw) { try { return verifyFame0(raw); } catch (x) { return { ok: false, entry: null, reason: 'replay failed' }; } }
  // Gems and streaks are claimed by real calendar date: a proof that claims a date after today (the verifier's clock) is forged.
  function futureDates(rp) { var t = new Date(Date.now() + 36 * 3600000).toISOString().slice(0, 10); return (rp && Array.isArray(rp.acts) ? rp.acts : []).some(function (a) { return Array.isArray(a) && (a[0] === 'gm' || a[0] === 'ds') && typeof a[1] === 'string' && a[1] > t; }); }
  function verifyFame0(raw) {
    var e = checkFame(raw);
    if (!e || !raw.replay) return { ok: false, entry: e, reason: e ? 'no replay' : 'malformed' };
    if (futureDates(raw.replay)) return { ok: false, entry: null, reason: 'dates in the future' };
    var s = replayLife(raw.replay);
    if (!s) return { ok: false, entry: e, reason: 'replay failed' };
    if (s.boosted) return { ok: false, entry: e, reason: 'boosted' }; // bought money never ranks
    if (s.gifted) return { ok: false, entry: e, reason: 'gifted' }; // money from other players never ranks either
    var got = fameEntry(s);
    var same = got.seal === raw.seal && got.lines === raw.lines && got.score === e.score && got.weeks === e.weeks && got.worth === e.worth && got.career === e.career && got.home === e.home && got.origin === e.origin && got.level === e.level;
    return { ok: same, entry: same ? got : null, reason: same ? null : 'does not match its replay' };
  }

  /* ---------- gifts between players (mood only, never cash) ---------- */
  function sendGift(s, id) {
    var G = D.GIFTS[id];
    if (!G) return fail('No such gift.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var cost = price(s, G.price);
    s.alerts = [];
    if (!pay(s, cost, 'Gift: ' + G.name)) return fail(G.name + ' costs ' + naira(cost) + '.');
    if (s.rules < 16 || dayCount(s, 'gift') < 2) applyFx(s, { social: 5 });
    if (s.rules >= 16) dayBump(s, 'gift');
    return ok('You sent a ' + G.name.toLowerCase() + '.');
  }
  // key identifies the gift (sender and time); up to 3 opened per game day.
  function openGift(s, key, id) {
    var G = D.GIFTS[id];
    if (!G || typeof key !== 'string' || key.length > 80) return fail('That gift is not valid.');
    if (Object.prototype.hasOwnProperty.call(s.giftsOpened, key)) return fail('You already opened this gift.');
    var today = day(s), n = Object.keys(s.giftsOpened).filter(function (k) { return s.giftsOpened[k] === today; }).length;
    if (n >= 3) return fail('You have opened three gifts today. Save the rest for tomorrow.');
    if (s.rules >= 16) {
      if (s.pending.length) return fail('Decide on the open event first.');
      if (!/^\S{1,63}:\d{1,16}$/.test(key)) return fail('That gift is not valid.'); // sender id, then the send time
    }
    s.giftsOpened[key] = today;
    applyFx(s, G.fx); if (s.rules >= 16) advance(s, 10);
    unlock(s, 'gifted');
    return finish(s, ok(G.icon + ' You opened a ' + G.name.toLowerCase() + '. Your mood lifts.'));
  }

  /* ---------- Daily gem hunt ---------- */
  // Every real-world day hides the same 5 gems for everyone, at places picked
  // from the date. Each gem pays once per life; prizes grow through the day's
  // hunt. One hunt day per game day, so old dates cannot be farmed.
  var GEM_ID = /^\d{4}-\d{2}-\d{2}$/, GEM_COUNT = 5, GEM_PRIZES = [3000, 5000, 8000, 12000, 20000];
  function gemDayId(date) { return date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0') + '-' + String(date.getUTCDate()).padStart(2, '0'); }
  function gemsFor(dayId) {
    if (!GEM_ID.test(dayId)) return [];
    var h = 2166136261;
    for (var i = 0; i < dayId.length; i++) { h ^= dayId.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var pool = D.PLACES.filter(function (p) { return !p.nogem && (D.DISTRICTS[p.district].city || 'lagos') === 'lagos'; }).map(function (p) { return p.id; }), out = [];
    while (out.length < GEM_COUNT && pool.length) {
      h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; h = (h ^ (h >>> 13)) >>> 0;
      out.push(pool.splice(h % pool.length, 1)[0]);
    }
    return out.map(function (id) { var p = D.PLACES.filter(function (x) { return x.id === id; })[0]; return { place: id, district: p.district }; });
  }
  function gemsFound(s, dayId) { return (s.gems && s.gems[dayId] && s.gems[dayId].got) || []; }
  function nextGemPrize(s, dayId) { var n = gemsFound(s, dayId).length; return n < GEM_COUNT ? price(s, GEM_PRIZES[n]) : 0; }
  function collectGem(s, dayId, n) {
    if (!GEM_ID.test(dayId)) return fail('No gem hunt for that day.');
    var gems = gemsFor(dayId), g = gems[n];
    if (!g || Math.round(n) !== n) return fail('No such gem.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.loc !== g.district) return fail('That gem is in ' + D.DISTRICTS[g.district].name + '. Go there first.');
    var rec = s.gems[dayId];
    if (!rec && s.rules >= 16 && Object.keys(s.gems).some(function (k) { return k > dayId; })) return fail('That day\'s gems are gone.');
    if (!rec) {
      var today = day(s);
      if (Object.keys(s.gems).some(function (k) { return s.gems[k].day === today; })) return fail('You already hunted today in this life. Sleep, and try tomorrow\'s gems.');
      rec = s.gems[dayId] = { day: today, got: [] };
    }
    if (rec.got.indexOf(n) >= 0) return fail('You already picked up this gem.');
    var prize = nextGemPrize(s, dayId);
    s.alerts = [];
    advance(s, 15);
    rec.got.push(n);
    earn(s, prize, 'Gem hunt prize');
    if (rec.got.length === GEM_COUNT) unlock(s, 'gems');
    return finish(s, ok('💎 You found a gem! +' + naira(prize) + '.'));
  }

  /* ---------- the stock exchange ---------- */
  // Prices are a random walk seeded by the life's seed and the ticker, one
  // step per game day. They never touch s.rng, so older lives replay unchanged.
  var STOCK_FEE = 0.015, STOCK_MIN_FEE = 500, STOCK_CAP = 20000000, priceMemo = {};
  function stockSeries(seed, id, d) {
    var key = seed + ':' + id, arr = priceMemo[key];
    if (!arr) { if (Object.keys(priceMemo).length > 64) priceMemo = {}; arr = priceMemo[key] = [Math.log(D.STOCKS[id].base)]; }
    var S = D.STOCKS[id];
    while (arr.length <= d) {
      var i = arr.length;
      // Half of each day's move is the whole market's, half the company's own.
      var z = 0.5 * gauss(seed + ':mkt:' + i) + 0.866 * gauss(key + ':' + i);
      if (z > 4) z = 4; if (z < -4) z = -4;
      arr.push(arr[i - 1] + S.drift - S.vol * S.vol / 2 + S.vol * z);
    }
    return arr;
  }
  function gauss(k) {
    var u1 = parseInt(fnv(k), 16) / 4294967296, u2 = parseInt(fnv(k + ':b'), 16) / 4294967296;
    return Math.sqrt(-2 * Math.log(u1 || 1e-9)) * Math.cos(2 * Math.PI * u2);
  }
  function stockPrice(s, id, d) {
    if (!own(D.STOCKS, id)) return 0;
    d = d == null ? day(s) : Math.max(0, Math.min(day(s), d)); // never a future price
    var p = Math.exp(stockSeries(s.seed, id, d)[d]);
    return p < 10 ? Math.round(p * 100) / 100 : Math.round(p * 10) / 10;
  }
  function stockHistory(s, id, n) {
    var d = day(s), out = [];
    for (var i = Math.max(0, d - (n || 30) + 1); i <= d; i++) out.push(stockPrice(s, id, i));
    return out;
  }
  function stocksValue(s) {
    var h = s.stocks || {}, v = 0;
    Object.keys(h).forEach(function (id) { v += Math.floor(h[id].u * stockPrice(s, id)); });
    return v;
  }
  function brokerFee(amt) { return Math.max(STOCK_MIN_FEE, Math.round(amt * STOCK_FEE)); }
  function marketOpen(s) {
    var m = minuteOfDay(s);
    if (dow(s) > 4) return 'The exchange is closed at weekends.';
    if (m < 600 || m >= 870) return 'The exchange trades 10:00 to 14:30 on weekdays.';
    return null;
  }
  function buyStock(s, id, amt) {
    var S = D.STOCKS[id];
    if (!S) return fail('No such stock.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var shut = marketOpen(s); if (shut) return fail(shut);
    amt = Math.floor(amt);
    if (!(amt >= 5000)) return fail('The smallest order is ' + naira(5000) + '.');
    var px = stockPrice(s, id), units = Math.floor(amt / px);
    if (units < 1) return fail('Not enough for one share.');
    var cost = Math.round(units * px), fee = brokerFee(cost);
    if (cost + fee > s.bank) return fail('Shares are paid from savings. You need ' + naira(cost + fee) + ' including the broker\'s fee.');
    if (s.rules >= 16) { var inv16 = Object.keys(s.stocks).reduce(function (a, k) { return a + s.stocks[k].cost; }, 0), cap16 = price(s, STOCK_CAP); if (inv16 + cost + fee > cap16) return fail('Your broker caps a retail account at ' + naira(cap16) + ' invested. You have ' + naira(inv16) + ' in.'); }
    s.alerts = [];
    post(s, 'bank', -cost, 'Shares bought: ' + S.ticker);
    post(s, 'bank', -fee, 'Broker fee');
    var invested = Object.keys(s.stocks).reduce(function (a, k) { return a + s.stocks[k].cost; }, 0), cap = price(s, STOCK_CAP);
    if (invested + cost + fee > cap) return fail('Your broker caps a retail account at ' + naira(cap) + ' invested. You have ' + naira(invested) + ' in.');
    var h = s.stocks[id] || (s.stocks[id] = { u: 0, cost: 0 });
    h.u += units; h.cost += cost + fee;
    unlock(s, 'investor');
    return finish(s, ok('Bought ' + units.toLocaleString('en') + ' ' + S.ticker + ' at ' + (px < 100 ? '₦' + px.toFixed(2) : naira(px)) + '. Broker fee ' + naira(fee) + '.'));
  }
  function sellStock(s, id, units) {
    var S = D.STOCKS[id], h = s.stocks && s.stocks[id];
    if (!S || !h) return fail('You hold no ' + (S ? S.ticker : 'such stock') + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var shut = marketOpen(s); if (shut) return fail(shut);
    units = Math.floor(units);
    if (!(units >= 1) || units > h.u) return fail('You hold ' + h.u + ' shares.');
    var px = stockPrice(s, id), gross = Math.floor(units * px), fee = Math.min(gross, brokerFee(gross));
    s.alerts = [];
    post(s, 'bank', gross, 'Shares sold: ' + S.ticker);
    post(s, 'bank', -fee, 'Broker fee');
    var basis = Math.round(h.cost * units / h.u);
    h.cost -= basis; h.u -= units;
    if (!h.u) delete s.stocks[id];
    var pl = gross - fee - basis;
    return finish(s, ok('Sold ' + units.toLocaleString('en') + ' ' + S.ticker + ' for ' + naira(gross - fee) + ' after fees (' + (pl >= 0 ? 'profit ' : 'loss ') + naira(Math.abs(pl)) + ').'));
  }
  // Every 13 weeks, dividend payers pay a quarter of their yearly yield.
  function payDividends(s, w) {
    if (!s.stocks || w <= 0 || w % 13 !== 0) return;
    Object.keys(s.stocks).forEach(function (id) {
      var S = D.STOCKS[id], h = s.stocks[id];
      if (!S.div) return;
      var amt = Math.floor(h.u * stockPrice(s, id) * S.div / 4);
      if (amt > 0) { post(s, 'bank', amt, 'Dividend: ' + S.ticker); log(s, S.name + ' paid a dividend: ' + naira(amt) + '.', 'good'); }
    });
  }

  /* ---------- starter quests ---------- */
  var QUEST_CHECKS = {
    get_job:     function (s) { return !!s.job; },
    first_shift: function (s) { return s.stats.shifts > 0; },
    pantry:      function (s) { return s.pantry >= 5; },
    gem:         function (s) { return Object.keys(s.gems || {}).some(function (k) { return s.gems[k].got.length > 0; }); },
    save_100k:   function (s) { return s.bank >= 100000; },
    event:       function (s) { return (s.stats.events || 0) > 0; },
    sleep_oba:   function (s) { return (s.items || []).some(function (it) { return it.id === 'king'; }); },
    promoted:    function (s) { return !!s.ach.promoted; },
    car:         function (s) { return !!s.car || (s.vehicles || []).length > 0; },
    fly:         function (s) { return !!s.ach.traveller; },
    business:    function (s) { return (s.businesses || []).length > 0; },
    shares:      function (s) { return Object.keys(s.stocks || {}).length > 0; },
    party:       function (s) { return !!s.ach.host; },
    shop:        function (s) { return !!s.shop; },
    creator:     function (s) { return !!(s.creator && s.creator.followers >= 1000); },
    danforun:    function (s) { return (s.stats.danfoPax || 0) > 0; },
    nysc:        function (s) { return !!(s.nysc && (s.nysc.stage === 'service' || s.nysc.stage === 'done')); }
  };
  function questDef(id) { return D.QUESTS.filter(function (q) { return q.id === id; })[0]; }
  function questDone(s, id) { var c = QUEST_CHECKS[id]; return !!(c && c(s)); }
  function questReward(s, id) { var q = questDef(id); return q ? price(s, q.reward) : 0; }
  function activeQuests(s, n) {
    var got = s.quests || {};
    var open = D.QUESTS.filter(function (q) { return got[q.id] == null; })
      .map(function (q) { return { id: q.id, icon: q.icon, title: q.title, hint: q.hint, go: q.go, done: questDone(s, q.id), reward: questReward(s, q.id) }; });
    // Ready-to-claim quests first, then the next ones in order.
    return open.filter(function (q) { return q.done; }).concat(open.filter(function (q) { return !q.done; })).slice(0, n || 3);
  }
  function claimQuest(s, id) {
    var q = questDef(id);
    if (!q) return fail('No such quest.');
    if (!s.quests) s.quests = {};
    if (s.quests[id] != null) return fail('You already claimed that.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (!questDone(s, id)) return fail('Not done yet: ' + q.hint + '.');
    var got = questReward(s, id);
    s.alerts = [];
    s.quests[id] = day(s);
    earn(s, got, 'Quest: ' + q.title);
    return finish(s, ok(q.icon + ' ' + q.title + ' done. +' + naira(got) + '.'));
  }

  /* ---------- story chapters (rules 69) ---------- */
  // One storyline in eight chapters (D.STORY). A chapter's goal is checked from the life as it stands, so a player who
  // already did the thing can finish it at once. Finishing records the choice, pays the reward and opens the next one.
  var ISLAND = { lekki: 1, ajah: 1, vi: 1, ikoyi: 1, island: 1 };
  function storyGoal(s, k) { return Math.round(1000000 * s.econ.infl); }
  var STORY_CHECKS = {
    job: function (s) { return !!s.job; },
    shifts: function (s) { return s.stats.shifts >= 10; },
    owambe: function (s) { return (s.stats.events || 0) > 0 || !!s.ach.host; },
    key: function (s) { var h = D.HOMES[s.home]; return !!h && !h.hidden && h.rent >= 6000 && h.type !== 'room' && h.type !== 'share'; },
    hustle: function (s) { return s.businesses.length > 0 || !!s.shop; },
    million: function (s) { return s.bank >= storyGoal(s); },
    island: function (s) { var h = D.HOMES[s.home]; return !!h && !!ISLAND[h.district]; },
    legacy: function (s) { return s.properties.length > 0; }
  };
  function storyProgress(s, c) {
    if (c === 'shifts') return Math.min(10, s.stats.shifts) + ' of 10 shifts';
    if (c === 'million') return naira(Math.min(s.bank, storyGoal(s))) + ' of ' + naira(storyGoal(s));
    return '';
  }
  // A line may also depend on where you are when you read it ({ lagos: true } or { away: true }); that is only text.
  function storyLines(st, lines, s) {
    var f = st.flags, inLagos = !s || cityOf(s) === 'lagos';
    return lines.filter(function (l) { return Array.isArray(l) || (l.lagos ? inLagos : l.away ? !inLagos : l.if ? f[l.if] : !f[l.not]); }).map(function (l) { return Array.isArray(l) ? l : l.l; });
  }
  function storyView(s) {
    if (!(s.rules >= 69)) return null;
    var st = s.story || { ch: 0, picks: [], flags: {} }, n = D.STORY.length;
    if (st.ch >= n) return { done: true, n: n, total: n, end: D.STORY_END.map(function (r) { return st.flags[r[0]] ? r[1] : st.flags[r[2]] ? r[3] : null; }).filter(Boolean) };
    var c = D.STORY[st.ch];
    return { n: st.ch, total: n, id: c.id, icon: c.icon, title: c.title, goal: c.check === 'million' ? 'Have ' + naira(storyGoal(s)) + ' in the bank' : c.goal, hint: c.hint, go: c.go,
      ready: STORY_CHECKS[c.check](s), progress: storyProgress(s, c.check), reward: price(s, c.reward), intro: storyLines(st, c.intro, s), outro: storyLines(st, c.outro, s), city: D.CITIES[cityOf(s)].name, ask: c.ask,
      bonus: c.bonus && st.flags[c.bonus.flag] ? price(s, c.bonus.amt) : 0,
      opts: c.opts.map(function (o) { return { t: o.t, cost: o.cost ? price(s, o.cost) : 0 }; }) };
  }
  function storyNext(s, pick) {
    if (!(s.rules >= 69)) return fail('Story chapters are not part of this life.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var st = s.story = s.story || { ch: 0, picks: [], flags: {} };
    if (st.ch >= D.STORY.length) return fail('Your story is complete.');
    var c = D.STORY[st.ch], o = c.opts[pick];
    if (!o || Math.floor(pick) !== pick) return fail('Pick one of the choices.');
    if (!STORY_CHECKS[c.check](s)) return fail('Not yet: ' + c.goal + '.');
    var cost = o.cost ? price(s, o.cost) : 0;
    if (cost && !canAfford(s, cost)) return fail('That choice needs ' + naira(cost) + '.');
    s.alerts = []; advance(s, 15);
    if (cost) pay(s, cost, 'Story: ' + c.title);
    var bonus = c.bonus && st.flags[c.bonus.flag] ? earn(s, price(s, c.bonus.amt), c.bonus.memo) : 0;
    var got = earn(s, price(s, c.reward), 'Story: ' + c.title);
    if (o.fx) applyFx(s, o.fx);
    st.flags[o.flag] = 1; st.picks.push(pick); st.ch++;
    if (st.ch >= D.STORY.length) st.done = day(s);
    return finish(s, ok(c.icon + ' Chapter ' + st.ch + ', ' + c.title + ', complete. +' + naira(got + bonus) + '.' + (st.ch < D.STORY.length ? ' Next: ' + D.STORY[st.ch].title + '.' : ' Your story is complete.')));
  }

  /* ---------- domestic staff ---------- */
  function staffRoom(s) { return D.STAFF_ROOM[homeDef(s).type || 'room'] || 0; }
  function staffPay(s, id) { return price(s, D.STAFF[id].pay); }
  function hireStaff(s, id) {
    var St = D.STAFF[id];
    if (!St) return fail('No such job.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.staff.indexOf(id) >= 0) return fail('You already have a ' + St.name.toLowerCase() + '.');
    if (s.staff.length >= staffRoom(s)) return fail(staffRoom(s) ? 'Your home has room for ' + staffRoom(s) + ' staff.' : 'Your home has no room for staff. A self-con or bigger has.');
    if (St.needsCar && !rideCar(s)) return fail('A driver needs a car to drive.');
    var first = staffPay(s, id);
    s.alerts = [];
    if (!pay(s, first, 'Staff: ' + St.name + ' (first week)')) return fail('You need ' + naira(first) + ' for the first week.');
    s.staff.push(id);
    unlock(s, 'oga');
    return finish(s, ok(St.icon + ' Your ' + St.name.toLowerCase() + ' starts tomorrow. ' + naira(first) + ' a week.'));
  }
  function fireStaff(s, id) {
    var i = s.staff.indexOf(id);
    if (i < 0) return fail('You have no ' + (D.STAFF[id] ? D.STAFF[id].name.toLowerCase() : 'such staff') + '.');
    s.staff.splice(i, 1);
    return ok('You let your ' + D.STAFF[id].name.toLowerCase() + ' go.');
  }
  function weeklyStaff(s) {
    if (!s.staff || !s.staff.length) return;
    var room = staffRoom(s);
    while (s.staff.length > room) { var gone = s.staff.pop(); log(s, 'Your ' + D.STAFF[gone].name.toLowerCase() + ' left: there is no room for them in this home.', 'bad'); }
    s.staff = s.staff.filter(function (id) {
      var fee = staffPay(s, id);
      if (pay(s, fee, 'Staff: ' + D.STAFF[id].name)) return true;
      log(s, 'You could not pay your ' + D.STAFF[id].name.toLowerCase() + '. They packed their bags and left.', 'bad');
      return false;
    });
  }

  /* ---------- chieftaincy titles ---------- */
  function titleDef(s) { return s.title ? D.TITLES.filter(function (x) { return x.id === s.title; })[0] : null; }
  function nextTitle(s) {
    var i = s.title ? D.TITLES.map(function (x) { return x.id; }).indexOf(s.title) + 1 : 0;
    return D.TITLES[i] || null;
  }
  function titledName(s) { var ti = titleDef(s); return (ti ? ti.prefix + ' ' : '') + s.name; }
  function takeTitle(s, id) {
    var T = nextTitle(s);
    if (!T || T.id !== id) return fail(T ? 'Titles come in order. Next is ' + T.name + '.' : 'You hold the highest title already.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var need = price(s, T.worth);
    if (netWorth(s) < need) return fail('The palace wants to see a net worth of ' + naira(need) + ' first.');
    var cost = price(s, T.cost);
    s.alerts = [];
    if (!pay(s, cost, 'Chieftaincy: ' + T.name)) return fail('The installation costs ' + naira(cost) + '.');
    advance(s, 360);
    applyFx(s, { social: 40, fun: 30, stress: -10, energy: -20 });
    s.title = T.id;
    unlock(s, 'chief');
    log(s, T.icon + ' You were installed as ' + T.name + '. From today you are ' + titledName(s) + '.', 'ach');
    return finish(s, ok(T.icon + ' Kabiyesi! You are now ' + titledName(s) + '.'));
  }

  /* ---------- creators: phones, followers and weekly brand deals ---------- */
  function phoneCam(s) { return s.phone ? D.PHONES[s.phone].cam : 0.6; }
  function followerGain(s, viral) {
    var f = (s.creator && s.creator.followers) || 0;
    var reach = 1 + Math.min(2, f / 20000), look = outfitTags(s).club || outfitTags(s).owambe ? 1.2 : 1;
    var g = Math.round(40 * phoneCam(s) * (1 + skillLevel(s, 'charisma') * 0.15) * reach * look);
    if (s.rules >= 14 && isDecember(s)) g = Math.round(g * 1.5); // Detty December is all over social media
    return viral ? g * 4 + 2000 : g;
  }
  /* ---------- skits and live streaming ---------- */
  /* ---------- Lagos labels (display only: no state, no random draw) ---------- */
  function lagosLabels(s) {
    var out = [], o = s.origin, hustle = skillLevel(s, 'hustle');
    if (o === 'lapo') out.push('lapo'); else if (o === 'mid') out.push('ajepako'); else if (o === 'nepo') out.push('nepo');
    if ((o === 'nepo' || (s.heir && (s.heir.school === 'intl' || s.heir.school === 'private'))) && hustle < 3) out.push('ajebo');
    if (s.heir && s.heir.bond >= 60) out.push('omoile');
    if (week(s) < 2 && (s.stats.trips || 0) < 15) out.push('jjc');
    if (hustle >= 5 && (s.stats.trips || 0) >= 50) out.push('areaboy');
    return out;
  }
  function kidLabel(s, i) {
    var k = s.kids[i]; if (!k) return null;
    if (k.school === 'intl') return 'butty';
    if (k.school === 'private') return 'ajebo';
    if ((k.bond || 0) >= 70) return 'omoile';
    if (k.school === 'public' && (k.reports || []).some(function (r) { return r.grade === 'A'; })) return 'ajepako';
    return null;
  }
  function trendingTheme(s) {
    var keys = Object.keys(D.SKIT_THEMES).filter(function (k) { return !D.SKIT_THEMES[k].december || isDecember(s); });
    if (isDecember(s)) return 'detty';
    return keys[parseInt(fnv(s.seed + ':trend:' + week(s)), 16) % keys.length];
  }
  function skitMult(s, theme) {
    var T = D.SKIT_THEMES[theme], m = 1;
    if (theme === trendingTheme(s)) m *= 2;
    if (T.at.indexOf(s.loc) >= 0 || (T.at.indexOf('home') >= 0 && homeDistrict(s) === s.loc)) m *= 1.4;
    return m;
  }
  function skitBlock(s, theme) {
    var T = D.SKIT_THEMES[theme];
    if (!T || (T.december && !isDecember(s))) return 'Pick a skit theme';
    var h = hour(s); if (h < 8 || h >= 23) return 'Film between 08:00 and 23:00';
    if (s.needs.energy < 15) return 'Too tired to perform';
    return busyBlock(s);
  }
  function shootSkit(s, theme) {
    var why = skitBlock(s, theme); if (why) return fail(why + '.');
    if (!s.creator) s.creator = { followers: 0, posts: 0, lastPost: -1 };
    var c = s.creator, T = D.SKIT_THEMES[theme], viral = false, msg = '';
    s.alerts = [];
    advance(s, 90); applyFx(s, { fun: 8, energy: -8 }); addXp(s, { charisma: 2 });
    var chance = 0.03 + skillLevel(s, 'charisma') * 0.01 + (theme === trendingTheme(s) ? 0.03 : 0);
    if (week(s) !== s.viralWeek && rand(s) < chance) {
      s.viralWeek = week(s); viral = true; unlock(s, 'viral');
      var pay2 = price(s, roundTo(15000 + rand(s) * 35000, 1000)) * (1 + Math.floor(skillLevel(s, 'charisma') / 3));
      earn(s, pay2, 'Brand deal from viral post');
      msg = ' It went viral: a brand paid ' + naira(pay2) + '.';
    }
    var got = Math.round(followerGain(s, viral) * skitMult(s, theme));
    c.followers += got; c.posts++; c.lastPost = day(s);
    c.skits = c.skits || {}; c.skits[theme] = (c.skits[theme] || 0) + 1;
    return finish(s, ok(T.icon + ' Skit: ' + T.name + (theme === trendingTheme(s) ? ' (trending this week)' : '') + '. +' + nOf(got, 'followers', got.toLocaleString('en')) + '.' + msg));
  }
  function liveBlock(s) {
    var c = s.creator;
    if (!c || c.followers < 500) return 'Go live from 500 followers: post skits first';
    if (c.liveDay === day(s)) return 'One live stream a day';
    if (!canAfford(s, price(s, 1500))) return 'Data for a stream costs ' + naira(price(s, 1500));
    if (s.needs.energy < 20) return 'Too tired to go live';
    return busyBlock(s);
  }
  function liveEstimate(s) {
    var c = s.creator || { followers: 0 }, h = hour(s), prime = h >= 20 || h < 1 ? 1.5 : 1;
    return Math.round(c.followers * 0.02 * phoneCam(s) * (1 + skillLevel(s, 'charisma') * 0.1) * prime * (isDecember(s) ? 1.5 : 1));
  }
  function goLive(s) {
    var why = liveBlock(s); if (why) return fail(why + '.');
    var c = s.creator, viewers = liveEstimate(s);
    s.alerts = [];
    pay(s, price(s, 1500), 'Data for a live stream');
    // Light and network: at home with no light and no inverter or solar, the stream drops.
    var home = homeDistrict(s) === s.loc, backup = fxSum(s, 'power') > 0, drop = home ? (!s.power && !backup) : rand(s) < 0.1;
    advance(s, 120); applyFx(s, { social: 20, fun: 15, energy: -15 });
    c.liveDay = day(s);
    var gifts = Math.min(price(s, 60000), price(s, viewers * 4 * (0.6 + rand(s) * 0.8))); // about ₦4 a viewer
    if (drop) { gifts = roundTo(gifts * 0.25, 50); viewers = Math.round(viewers * 0.3); }
    if (gifts) earn(s, gifts, 'Live stream gifts');
    var gained = Math.round(viewers * 0.1); c.followers += gained;
    c.lives = (c.lives || 0) + 1; c.peakViewers = Math.max(c.peakViewers || 0, viewers);
    if (viewers >= 1000) unlock(s, 'streamer');
    return finish(s, ok('🔴 Live: ' + viewers.toLocaleString('en') + ' watching' + (drop ? (home ? ', until NEPA took light and the stream dropped' : ', until the network dropped') : '') + '. Gifts ' + naira(gifts) + ', +' + nOf(gained, 'followers', gained.toLocaleString('en')) + '.'));
  }
  function creatorInfo(s) {
    return { trend: trendingTheme(s), themes: Object.keys(D.SKIT_THEMES).filter(function (k) { return !D.SKIT_THEMES[k].december || isDecember(s); }).map(function (k) { return { id: k, mult: skitMult(s, k), why: skitBlock(s, k) }; }),
      live: liveBlock(s), viewers: liveEstimate(s), peak: (s.creator && s.creator.peakViewers) || 0 };
  }

  function brandDeal(s) {
    var c = s.creator;
    if (!c || c.followers < 2000) return 0;
    return price(s, Math.min(400, Math.floor(c.followers / 1000)) * 1200);
  }
  function weeklyCreator(s) {
    var c = s.creator; if (!c || !c.followers) return;
    var active = c.lastPost >= day(s) - 7;
    if (!active) { c.followers = Math.floor(c.followers * 0.97); return; }
    if (s.rules >= 9) {
      var deal = brandDeal(s);
      if (deal) { earn(s, deal, 'Brand deal: sponsored posts'); log(s, '📸 Brands paid ' + naira(deal) + ' for this week\'s sponsored posts (' + c.followers.toLocaleString('en') + ' followers).', 'good'); }
    }
  }
  function buyPhone(s, id) {
    var P = D.PHONES[id];
    if (!P) return fail('No such phone.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.phone === id) return fail('You already have this phone.');
    if (s.phone && D.PHONES[s.phone].price >= P.price) return fail('Your ' + D.PHONES[s.phone].name + ' is already better.');
    var cost = price(s, P.price), trade = s.phone ? Math.floor(price(s, D.PHONES[s.phone].price) * 0.3) : 0;
    s.alerts = [];
    if (!pay(s, cost - trade, 'Phone: ' + P.name + (trade ? ' (after trade-in)' : ''))) return fail('This phone costs ' + naira(cost - trade) + (trade ? ' after your trade-in' : '') + '.');
    s.phone = id;
    return finish(s, ok(P.icon + ' New phone: ' + P.name + '. Your content looks ' + (P.cam >= 2.4 ? 'premium' : 'sharper') + ' now.'));
  }

  /* ---------- online shop ---------- */
  var SHOP_SETUP = 10000, SHOP_DISPATCH = 500, SHOP_CUT = 0.05, SHOP_MAX = 500;
  function openShop(s, niche) {
    var N = D.SHOP_NICHES[niche];
    if (!N) return fail('No such shop.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.shop && s.shop.niche === niche) return fail('You already sell ' + N.name.toLowerCase() + '.');
    if (s.shop && s.shop.stock > 0) return fail('Sell or clear your stock before you switch.');
    var fee = price(s, SHOP_SETUP);
    s.alerts = [];
    if (!pay(s, fee, 'Shop setup: ' + N.name)) return fail('Setting up the page, photos and a ring light costs ' + naira(fee) + '.');
    s.shop = { niche: niche, stock: 0, ads: s.shop ? s.shop.ads : 'none', weeks: 0, sold: s.shop ? s.shop.sold : 0, last: null };
    return finish(s, ok(N.icon + ' Your ' + N.name.toLowerCase() + ' page is live. Buy stock to start selling.'));
  }
  function restockShop(s, units) {
    var sh = s.shop; if (!sh) return fail('Open a shop first.');
    if (s.pending.length) return fail('Decide on the open event first.');
    units = Math.floor(units);
    if (!(units >= 1)) return fail('Buy at least one.');
    if (sh.stock + units > SHOP_MAX) return fail('Your room holds ' + SHOP_MAX + ' at most.');
    var N = D.SHOP_NICHES[sh.niche], cost = price(s, N.cost) * units;
    s.alerts = [];
    if (!pay(s, cost, 'Shop stock: ' + units + ' × ' + N.unit)) return fail(units + ' cost ' + naira(cost) + '.');
    sh.stock += units;
    return finish(s, ok('Bought ' + units + ' ' + N.unit + (units === 1 ? '' : 's') + ' for ' + naira(cost) + '. Stock: ' + sh.stock + '.'));
  }
  function setShopAds(s, tier) {
    if (!s.shop) return fail('Open a shop first.');
    if (!D.SHOP_ADS[tier]) return fail('No such ad plan.');
    s.shop.ads = tier;
    return ok(tier === 'none' ? 'No ads from next week.' : D.SHOP_ADS[tier].name + ' from next week: ' + naira(price(s, D.SHOP_ADS[tier].cost)) + ' a week.');
  }
  function closeShop(s) {
    var sh = s.shop; if (!sh) return fail('You have no shop.');
    var back = Math.floor(sh.stock * price(s, D.SHOP_NICHES[sh.niche].cost) * 0.4);
    s.alerts = [];
    if (back > 0) earn(s, back, 'Shop clearance sale');
    s.shop = null;
    return ok('Shop closed.' + (back ? ' The clearance sale brought in ' + naira(back) + '.' : ''));
  }
  function shopDemand(s, tier) {
    var sh = s.shop, N = D.SHOP_NICHES[sh.niche], A = D.SHOP_ADS[tier || sh.ads];
    return N.demand * A.mult * (1 + skillLevel(s, 'charisma') * 0.05) * (monthIndex(s) === 11 ? 1.3 : monthIndex(s) === 0 ? 0.7 : 1);
  }
  function shopPreview(s) {
    var sh = s.shop; if (!sh) return null;
    var N = D.SHOP_NICHES[sh.niche], orders = Math.min(sh.stock, Math.round(shopDemand(s))), unit = price(s, N.price);
    var net = Math.round(orders * (0.94 * unit * (1 - SHOP_CUT) - price(s, SHOP_DISPATCH))) - price(s, D.SHOP_ADS[sh.ads].cost);
    return { orders: orders, demand: Math.round(shopDemand(s)), net: net, profit: net - Math.round(orders * 0.94) * price(s, N.cost), unit: unit, cost: price(s, N.cost) };
  }
  function weeklyShop(s) {
    var sh = s.shop; if (!sh) return;
    var N = D.SHOP_NICHES[sh.niche];
    sh.weeks++;
    if (sh.ads !== 'none' && !pay(s, price(s, D.SHOP_ADS[sh.ads].cost), 'Shop ads: ' + D.SHOP_ADS[sh.ads].name)) { log(s, 'Your ad payment bounced, so the ads stopped.', 'bad'); sh.ads = 'none'; }
    var orders = Math.min(sh.stock, Math.floor(shopDemand(s) * (0.6 + rand(s) * 0.8)));
    // Some customers send it back: the item returns to stock, the rider is still paid.
    var returned = 0; for (var r = 0; r < orders; r++) if (rand(s) < 0.06) returned++;
    var paid = orders - returned;
    var gross = paid * price(s, N.price), cut = Math.round(gross * SHOP_CUT), ship = orders * price(s, SHOP_DISPATCH);
    if (gross) earn(s, gross - cut, 'Shop sales: ' + N.name);
    if (orders) { pay(s, ship, 'Dispatch riders') || addDebt(s, ship, 'Dispatch riders'); }
    sh.stock -= paid; sh.sold += paid;
    var spoiled = N.spoils ? sh.stock : 0;
    if (spoiled) sh.stock = 0;
    sh.last = { w: week(s), orders: paid, returned: returned, gross: gross, net: gross - cut - ship, spoiled: spoiled };
    if (sh.sold >= 100) unlock(s, 'vendor');
    log(s, N.icon + ' Shop week: ' + paid + ' sold' + (returned ? ', ' + returned + ' returned' : '') + ', ' + naira(gross - cut - ship) + ' after fees and dispatch.' + (spoiled ? ' ' + spoiled + ' unsold ' + N.unit + 's spoiled.' : '') + (!sh.stock ? ' You are out of stock.' : ''), orders ? 'good' : 'info');
  }

  /* ---------- pets ---------- */
  function hasYard(s) { return D.YARD_HOMES.indexOf(homeDef(s).type) >= 0; }
  function buyPet(s, id) {
    var P = D.PETS[id];
    if (!P) return fail('No such pet.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.pets.indexOf(id) >= 0) return fail('You already have a ' + P.name.toLowerCase() + '.');
    if (s.pets.length >= 3) return fail('Three pets is plenty.');
    if (P.yard && !hasYard(s)) return fail('A ' + P.name.toLowerCase() + ' needs a compound. A 2-bedroom flat or bigger has one.');
    var cost = price(s, P.price);
    s.alerts = [];
    if (!pay(s, cost, 'Pet: ' + P.name)) return fail('A ' + P.name.toLowerCase() + ' costs ' + naira(cost) + '.');
    s.pets.push(id);
    unlock(s, 'pet');
    return finish(s, ok(P.icon + ' Welcome home! Food and the vet come to ' + naira(price(s, P.weekly)) + ' a week.'));
  }
  function rehomePet(s, id) {
    var i = s.pets.indexOf(id);
    if (i < 0) return fail('You have no ' + (D.PETS[id] ? D.PETS[id].name.toLowerCase() : 'such pet') + '.');
    s.pets.splice(i, 1); petGone(s, id);
    applyFx(s, { fun: -10 });
    return ok('You found your ' + D.PETS[id].name.toLowerCase() + ' a new home.');
  }
  /* ---------- home security (rules 70) ---------- */
  // Once a week a burglar may try your home: likelier in a single room than in a guarded estate. What is at risk is cash
  // kept at home (half of it, capped), never the bank. Guards stop a try: a boerboel most of the time, a trained dog or a
  // gateman often, a plain dog half the time, and a parrot's squawk sometimes. Nothing happens in a life's first two weeks.
  var BREAKIN = { room: 0.10, share: 0.09, selfcon: 0.07, miniflat: 0.07, flat2: 0.06, flat3: 0.06, duplex: 0.05, luxury: 0.03, mansion: 0.03 };
  var DOG_TRAINING = 25000;
  function petGone(s, id) { if (id === 'dog' && s.guard) s.guard.trained = 0; }
  function guardList(s) {
    var pets = s.pets || [], G = s.guard || {}, g = [];
    if (pets.indexOf('boerboel') >= 0) g.push({ id: 'boerboel', icon: '🐕‍🦺', name: 'Boerboel', p: 0.9, how: 'chases intruders off', line: 'Your boerboel woke the whole street and a burglar ran off over the fence.' });
    if ((s.staff || []).indexOf('guard') >= 0) g.push({ id: 'gateman', icon: '💂', name: 'Gateman', p: 0.6, how: 'watches the gate at night', line: 'Your gateman caught someone trying the gate and chased him off with a torch and a whistle.' });
    if (pets.indexOf('dog') >= 0) g.push(G.trained ? { id: 'dog', icon: '🐕', name: 'Trained guard dog', p: 0.75, how: 'patrols the compound', line: 'Your guard dog cornered a burglar by the gate until he climbed back out.' }
      : { id: 'dog', icon: '🐕', name: 'Dog', p: 0.5, how: 'barks at strangers', line: 'Your dog barked the house down and a burglar thought better of it.' });
    if (pets.indexOf('parrot') >= 0) g.push({ id: 'parrot', icon: '🦜', name: 'Parrot', p: 0.25, how: 'squawks the alarm', line: 'Your parrot screamed "THIEF! THIEF!" at 2 AM and the burglar fled.' });
    return g.sort(function (a, b) { return b.p - a.p; });
  }
  function securityView(s) {
    if (!(s.rules >= 70)) return null;
    var risk = BREAKIN[homeDef(s).type] || 0.06, guards = guardList(s), miss = 1, G = s.guard || {};
    guards.forEach(function (x) { miss *= 1 - x.p; });
    return { risk: risk, stop: guards.length ? 1 - miss : 0, weekly: risk * miss, guards: guards, atRisk: Math.min(Math.round(s.cash * 0.5), price(s, 150000)),
      trained: !!G.trained, hasDog: (s.pets || []).indexOf('dog') >= 0, trainCost: price(s, DOG_TRAINING), stopped: G.stopped || 0, lost: G.lost || 0, hits: G.hits || 0 };
  }
  function weeklyBreakin(s) {
    if (!(s.rules >= 70) || day(s) < 14) return;
    var v = securityView(s); if (rand(s) >= v.risk) return;
    var G = s.guard = s.guard || { trained: 0, stopped: 0, lost: 0, hits: 0 };
    if (v.guards.length && rand(s) < v.stop) { G.stopped++; applyFx(s, { stress: 3 }); log(s, v.guards[0].icon + ' 2 AM: ' + v.guards[0].line + ' Nothing was taken.', 'good'); return; }
    G.hits++; applyFx(s, { stress: 10 });
    if (v.atRisk < price(s, 1000)) { log(s, '🔦 Thieves broke in at night but found nothing worth taking. Money in the bank is safe.', 'bad'); return; }
    post(s, 'cash', -v.atRisk, 'Burglary'); G.lost += v.atRisk;
    log(s, '🔦 Thieves broke in at night and took ' + naira(v.atRisk) + ' in cash you kept at home. Money in the bank is safe, and a dog or a gateman stops most break-ins.', 'bad');
  }
  function trainDog(s) {
    if (!(s.rules >= 70)) return fail('Guard training is not part of this life.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if ((s.pets || []).indexOf('dog') < 0) return fail('You need a dog to train.');
    var G = s.guard = s.guard || { trained: 0, stopped: 0, lost: 0, hits: 0 };
    if (G.trained) return fail('Your dog is already trained.');
    var cost = price(s, DOG_TRAINING);
    if (!canAfford(s, cost)) return fail('Guard training costs ' + naira(cost) + '.');
    s.alerts = []; advance(s, 60); pay(s, cost, 'Dog guard training'); G.trained = 1; applyFx(s, { fun: 5 });
    return finish(s, ok('🐕 Your dog finished guard training: sit, stay, and see off strangers at the gate.'));
  }
  function weeklyPets(s) {
    if (s.pets && s.pets.length) s.pets = s.pets.filter(function (id) {
      var P = D.PETS[id];
      if (P.yard && !hasYard(s)) { log(s, 'No compound for your ' + P.name.toLowerCase() + ' here. A neighbour with a yard took them in.', 'bad'); petGone(s, id); return false; }
      if (pay(s, price(s, P.weekly), 'Pet care: ' + P.name)) return true;
      log(s, 'You could not feed your ' + P.name.toLowerCase() + '. A neighbour took them in.', 'bad');
      petGone(s, id); return false;
    });
    if (s.hmo) {
      var H = D.HMO[s.hmo];
      if (!pay(s, price(s, H.weekly), 'HMO premium')) { log(s, 'Your ' + H.name + ' lapsed: the premium bounced.', 'bad'); s.hmo = null; }
    }
  }
  function joinHmo(s, plan) {
    var H = D.HMO[plan];
    if (!H) return fail('No such plan.');
    if (s.hmo === plan) return fail('You are already on ' + H.name + '.');
    var fee = price(s, H.weekly);
    s.alerts = [];
    if (!pay(s, fee, 'HMO premium')) return fail('The first premium is ' + naira(fee) + '.');
    s.hmo = plan;
    return ok(H.icon + ' You are on ' + H.name + ': ' + naira(fee) + ' a week.');
  }
  function leaveHmo(s) {
    if (!s.hmo) return fail('You have no HMO plan.');
    s.hmo = null;
    return ok('You cancelled your HMO plan.');
  }

  /* ---------- hosting a party at home ---------- */
  var PARTY_GAP = 28;
  function partyBlock(s, kind) {
    var P = D.PARTIES[kind];
    if (!P) return 'No such party.';
    if (s.pending.length) return 'Decide on the open event first';
    if (homeDistrict(s) !== s.loc) return 'Parties are at home. Go home first';
    if (P.types && P.types.indexOf(homeDef(s).type) < 0) return 'Your home is too small for ' + P.guests + ' guests';
    if (dow(s) !== 5) return 'Owambes are on Saturdays';
    var h = hour(s); if (h < 11 || h >= 18) return 'Guests come from 11:00; start by 18:00';
    if (s.partyDay != null && day(s) - s.partyDay < PARTY_GAP) return 'You hosted on day ' + (s.partyDay + 1) + '. Wait ' + (PARTY_GAP - (day(s) - s.partyDay)) + ' more days';
    return null;
  }
  function hostParty(s, kind, planner) {
    var P = D.PARTIES[kind], why = partyBlock(s, kind);
    if (why) return fail(why + '.');
    planner = !!planner;
    var cost = price(s, P.cost * (planner ? 1 + D.PLANNER_FACTOR : 1));
    s.alerts = [];
    if (!pay(s, cost, 'Party: ' + P.name + (planner ? ' with a decorator' : ''))) return fail('This party costs ' + naira(cost) + '.');
    advance(s, P.mins);
    applyFx(s, P.fx); applyFx(s, { hunger: 40, energy: -25 });
    // Guests spray more for a well-dressed, well-connected host.
    var charm = 1 + skillLevel(s, 'charisma') * 0.1 + Math.min(1.5, statusPoints(s) / 40) + (outfitTags(s).owambe ? 0.3 : 0);
    var spray = Math.round(price(s, P.guests * 400 * charm * (planner ? 1.25 : 1) * (0.7 + rand(s) * 0.6)) / 50) * 50;
    if (planner) applyFx(s, { social: 10, fun: 10 });
    if (spray > 0) earn(s, spray, 'Party: guests sprayed');
    Object.keys(s.friends).forEach(function (k) { if (s.friends[k].seen >= 0) s.friends[k].lvl = clamp(s.friends[k].lvl + (kind === 'small' ? 4 : 8), 0, 100); });
    s.partyDay = day(s);
    s.lastParty = { kind: kind, planner: planner, t: s.t };
    unlock(s, 'host');
    log(s, 'You hosted ' + P.guests + ' guests: ' + P.name.toLowerCase() + '. They sprayed ' + naira(spray) + '.', 'good');
    return finish(s, ok(P.icon + ' What a party! Guests sprayed ' + naira(spray) + ' (it cost ' + naira(cost) + ').'));
  }

  // A guest at another player's party (keyed by host and party time). Mood only;
  // each act once per party, and at most 6 a game day.
  function joinParty(s, key, act) {
    var A = D.PARTY_ACTS[act];
    if (!A) return fail('Nothing like that here.');
    if (typeof key !== 'string' || key.length > 80) return fail('No such party.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (!s.partyJoins) s.partyJoins = {};
    var k = key + ':' + act, today = day(s);
    if (Object.prototype.hasOwnProperty.call(s.partyJoins, k)) return fail('You already did that at this party.');
    if (Object.keys(s.partyJoins).filter(function (x) { return s.partyJoins[x] === today; }).length >= 6) return fail('You have partied enough today.');
    s.alerts = [];
    advance(s, 30);
    applyFx(s, A.fx);
    s.partyJoins[k] = today;
    return finish(s, ok(A.icon + ' ' + (act === 'dance' ? 'You danced till your legs shook.' : 'You met three new people and swapped numbers.')));
  }

  /* ---------- Danfo Run: a shift paid from the mini-game's result ---------- */
  var DANFO_CAP = 12000, DANFO_RETURNS = 4000, DANFO_FUEL = 2000;
  function danfoShift(s, fares, fines, served) {
    var m = miniClaim(s, 'danfo'), a;
    if (m && m.fail) return m.fail;
    if (!m) {
      a = miniAction(s, 'danfo');
      if (!a) return fail(MINI_WHERE.danfo);
      if (a.disabled) return fail(a.disabled);
    }
    fares = Math.floor(fares); fines = Math.floor(fines); served = Math.floor(served);
    if (!(fares >= 0 && fines >= 0 && served >= 0 && served <= 120)) return fail('That run does not add up.');
    // A run's takings are capped: no 90 seconds of driving pays more than a real day.
    fares = Math.min(fares, price(s, DANFO_CAP), served * price(s, 400));
    fines = Math.min(fines, price(s, 30000));
    s.alerts = [];
    if (m) s.mini = null;
    else { advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp); }
    var got = gigPay(s, fares, 1);
    if (got) earn(s, got, 'Danfo fares');
    var mine = m ? m.cost.mine : ownsDanfo(s), owner = m ? m.cost.owner : mine ? 0 : price(s, DANFO_RETURNS), fuel = m ? m.cost.fuel : price(s, DANFO_FUEL * s.econ.fuel);
    if (!m) {
      if (owner) pay(s, owner, 'Danfo owner returns') || addDebt(s, owner, 'Danfo owner returns');
      pay(s, fuel, 'Danfo fuel') || addDebt(s, fuel, 'Danfo fuel');
    }
    if (fines) payPartial(s, fines, 'Danfo fines and settlements');
    s.stats.danfoPax = (s.stats.danfoPax || 0) + served;
    if (got > (s.stats.danfoBest || 0)) s.stats.danfoBest = got;
    if (s.stats.danfoPax >= 50) unlock(s, 'danfo');
    var net = got - owner - fuel - fines;
    return finish(s, ok('🚐 ' + served + ' passengers. Fares ' + naira(got) + (mine ? ' (your own bus: no returns)' : ', owner ' + naira(owner)) + ', fuel ' + naira(fuel) + (fines ? ', fines ' + naira(fines) : '') + '. You ' + (net >= 0 ? 'made ' + naira(net) : 'lost ' + naira(-net)) + '.'));
  }

  // Your own danfo: no owner's returns on your runs, or put a driver on it for weekly returns.
  function ownsDanfo(s) { return (s.vehicles || []).some(function (v) { return v.id === 'danfo_bus'; }); }
  function setDanfoDriver(s, on) {
    if (!ownsDanfo(s)) return fail('Buy a danfo first (dealers, Commercial).');
    s.danfoDriver = !!on;
    return ok(on ? 'A driver takes your danfo out from Monday. Returns land every week.' : 'You took your danfo off the road.');
  }
  function weeklyDanfo(s) {
    if (!s.danfoDriver) return;
    if (!ownsDanfo(s)) { s.danfoDriver = false; return; }
    var r = rand(s);
    if (r < 0.05) { log(s, '🚐 Your driver "travelled to the village" with this week\'s returns.', 'bad'); return; }
    if (r < 0.13) { var fix = price(s, 80000); pay(s, fix, 'Danfo repairs after a crash') || addDebt(s, fix, 'Danfo repairs'); log(s, '🚐 Your driver crashed the danfo. Repairs: ' + naira(fix) + '.', 'bad'); return; }
    var got = gigPay(s, 30000, 0.6 + rand(s) * 0.8);
    earn(s, got, 'Danfo returns from your driver');
    log(s, '🚐 Your danfo driver brought ' + naira(got) + ' for the week.', 'good');
  }

  /* ---------- Sea Plots ---------- */
  // One block per life. Buying a new block replaces the old one; you pay only
  // for plots beyond the ones you already had. Other players' claims are
  // checked against the shared store by the page before this is called.
  function seaCost(s, w, h) {
    var had = s.sea && !s.sea.rent ? s.sea.w * s.sea.h : 0; // rented plots (rules 19) are not yours to trade in
    return price(s, D.SEA.price) * Math.max(0, w * h - had);
  }
  function buySeaPlots(s, x, y, w, h) {
    var S = D.SEA, ok2 = function (v) { return Math.round(v) === v && v >= 0; };
    if (!ok2(x) || !ok2(y) || !ok2(w) || !ok2(h) || w < 1 || h < 1) return fail('Pick a block of plots.');
    if (w > S.maxSide || h > S.maxSide) return fail('A block is at most ' + S.maxSide + ' plots on a side.');
    if (x + w > S.cols || y + h > S.rows) return fail('That block runs off the grid.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.challenge) return fail('No Sea Plots in Weekly Lagos.');
    var cost = seaCost(s, w, h);
    s.alerts = [];
    if (cost && !pay(s, cost, 'Sea Plots: ' + w + '×' + h + ' block')) return fail('That block costs ' + naira(cost) + '.');
    s.sea = { x: x, y: y, w: w, h: h };
    unlock(s, 'seaplot');
    return finish(s, ok('🌊 You own a ' + w + '×' + h + ' block of Sea Plots' + (cost ? ' for ' + naira(cost) : '') + '. Add a picture for all Lagos to see.'));
  }
  // Rules 19: rent a block for 7 real days (the page keeps the end date on the shared map, like billboards).
  function seaRentCost(s, w, h) { return price(s, D.SEA.rent) * w * h; }
  function rentSeaPlots(s, x, y, w, h) {
    if (!(s.rules >= 19)) return fail('Renting Sea Plots is not open in this life.');
    var S = D.SEA, ok2 = function (v) { return Math.round(v) === v && v >= 0; };
    if (!ok2(x) || !ok2(y) || !ok2(w) || !ok2(h) || w < 1 || h < 1) return fail('Pick a block of plots.');
    if (w > S.maxSide || h > S.maxSide) return fail('A block is at most ' + S.maxSide + ' plots on a side.');
    if (x + w > S.cols || y + h > S.rows) return fail('That block runs off the grid.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.challenge) return fail('No Sea Plots in Weekly Lagos.');
    if (s.sea && !s.sea.rent) return fail('You own a block outright. Let it go first if you want to rent instead.');
    var cost = seaRentCost(s, w, h);
    s.alerts = [];
    if (!pay(s, cost, 'Sea Plots rent: ' + w + '×' + h + ' block, ' + S.rentDays + ' days')) return fail('Renting that block costs ' + naira(cost) + '.');
    s.sea = { x: x, y: y, w: w, h: h, rent: true };
    unlock(s, 'seaplot');
    return finish(s, ok('🌊 You rented a ' + w + '×' + h + ' block of Sea Plots for ' + S.rentDays + ' days (' + naira(cost) + '). Add a picture for all Lagos to see.'));
  }
  function releaseSeaPlots(s) {
    if (!s.sea) return fail('You own no Sea Plots.');
    s.sea = null;
    return ok('You let your Sea Plots go. No refunds on the water.');
  }

  /* ---------- japa: the international flight that ends a life ---------- */
  var JAPA_FUNDS = 15000000, JAPA_VISA = 1200000;
  function japaBlock(s, dest) {
    var J = D.JAPA_DESTS[dest];
    if (!J) return 'No such destination';
    if (s.challenge) return 'No japa in Weekly Lagos';
    if (s.loc !== 'ikeja') return 'International flights leave from Murtala Muhammed Airport, Ikeja';
    if (!s.edu.ieltsPassed) return 'Pass IELTS first (Ikeja test centre)';
    var need = price(s, JAPA_FUNDS) + price(s, J.ticket) + price(s, JAPA_VISA);
    if (s.cash + s.bank < need) return 'You need ' + naira(need) + ': ₦15m proof of funds plus the visa and ticket';
    if (debts(s) > 0) return 'Clear your debts first. The embassy checks';
    return null;
  }
  function japaFly(s, dest) {
    var why = japaBlock(s, dest); if (why) return fail(why + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var J = D.JAPA_DESTS[dest];
    s.alerts = [];
    pay(s, price(s, JAPA_VISA), 'Japa: visa fees');
    pay(s, price(s, J.ticket), 'Japa: one-way ticket to ' + J.name);
    advance(s, 120);
    s.japa = { dest: dest, t: s.t };
    unlock(s, 'japa');
    if (!s.won && s.goal === 'japa') s.won = { goal: 'japa', t: s.t };
    log(s, '✈️ You boarded the flight to ' + J.name + '. Lagos, we go see again.', 'ach');
    return ok(J.icon + ' Wheels up! Next stop: ' + J.name + '.', { japa: true });
  }

  /* ---------- haggling at Balogun ---------- */
  // The trader opens at 130% and has a secret last price between 75% and 95%
  // (a little lower for a good haggler), fixed for the day. Three offers per item a day.
  function haggleAsk(s, id) { return roundTo(price(s, D.CLOTHES[id].price) * 1.3, 50); }
  function haggleFloor(s, id) {
    var u = parseInt(fnv(s.seed + ':hag:' + day(s) + ':' + id), 16) / 4294967296;
    var f = 0.75 + u * 0.2 - Math.min(0.05, skillLevel(s, 'hustle') * 0.01);
    return roundTo(price(s, D.CLOTHES[id].price) * Math.max(0.7, f), 50);
  }
  function haggleOpen(s) {
    if (s.loc !== 'island') return 'Haggling is at Balogun market, Lagos Island';
    var h = hour(s); if (dow(s) > 5 || h < 8 || h >= 18) return 'Balogun traders are open 08:00 to 18:00, Monday to Saturday';
    return null;
  }
  function haggleBuy(s, id, offer) {
    var c = D.CLOTHES[id];
    if (!c || c.gift) return fail('No such item.');
    var shut = haggleOpen(s); if (shut) return fail(shut + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    if (s.wardrobe.some(function (w) { return w.id === id; })) return fail('You already own this.');
    if (!s.haggles) s.haggles = {};
    var key = day(s) + ':' + id, tries = s.haggles[key] || 0;
    if (tries >= 3) return fail('"Oya, go and come back tomorrow. I no fit sell at that price."');
    offer = Math.floor(offer);
    var ask = haggleAsk(s, id), floor = haggleFloor(s, id);
    if (!(offer > 0) || offer > ask) return fail('Make an offer between ' + naira(1) + ' and ' + naira(ask) + '.');
    s.haggles[key] = tries + 1;
    advance(s, 10);
    if (offer < floor) {
      var counter = roundTo(Math.max(floor, (offer + ask) / 2 - (tries * (ask - floor) / 4)), 50);
      return Object.assign(fail(tries + 1 >= 3 ? '"Abeg, I no fit. Last price was ' + naira(counter) + '. Come back tomorrow."' : '"Customer, add small! ' + naira(counter) + ' last price."'), { counter: counter, tries: tries + 1 });
    }
    s.alerts = [];
    if (!pay(s, offer, 'Bought ' + c.name + ' (haggled)')) return fail('You do not have ' + naira(offer) + '.');
    s.wardrobe.push({ id: id });
    wear(s, id);
    addXp(s, { hustle: 1 });
    var saved = price(s, c.price) - offer;
    return finish(s, ok('"Oya, bring am!" You got the ' + c.name + ' for ' + naira(offer) + (saved > 0 ? ', ' + naira(saved) + ' under the shop price.' : '.')));
  }

  /* ---------- mini-games: from rules 10 a game is paid for when it starts ---------- */
  // startMinigame spends the entry or stock, the time and the effort up front,
  // so quitting a bad run forfeits them and every attempt is a new run. The
  // collect call (danfoShift, danceOff, ...) then only pays out. Lives on rules
  // 9 or earlier keep the old pay-on-collect flow, so their replays still match.
  var MINI_RULES = 10;
  var MINI_WHERE = {
    danfo: 'Rent a danfo at the Ojuelegba park.',
    dance: 'Dance-offs are at the Surulere event hall on Saturdays.',
    hawk: 'Hawk in the Oshodi go-slow.',
    bole: 'The bole grill is in Old GRA, Port Harcourt.',
    quiz: 'The quiz show is at Millennium Park, Abuja, Friday to Sunday from 15:00.',
    stage: 'The open stage is at the National Theatre, Surulere, on Wednesdays from 18:00. In December, Eko Detty Fest books opening acts.'
  };
  function miniAction(s, kind) { return availableActions(s).filter(function (x) { return x.minigame === kind; })[0]; }
  function miniStarts(s) { return s.rules >= MINI_RULES; }
  // Rules 10: the game must have been started; returns the started game, or { fail } if not.
  function miniClaim(s, kind) {
    if (!miniStarts(s)) return null;
    if (!s.mini || s.mini.kind !== kind) return { fail: fail('Start the game first.') };
    return s.mini;
  }
  function startMinigame(s, kind) {
    if (!MINI_WHERE[kind]) return fail('No such game.');
    if (!miniStarts(s)) return fail('This life plays by older rules: play the game and collect at the end.');
    var a = miniAction(s, kind);
    if (!a) return fail(MINI_WHERE[kind]);
    if (a.disabled) return fail(a.disabled);
    var cost = {};
    s.alerts = [];
    if (kind === 'dance') {
      cost.entry = a.price;
      if (!pay(s, a.price, a.label)) return fail('The entry is ' + naira(a.price) + '.');
    } else if (kind === 'hawk') {
      cost.stock = price(s, HAWK_STOCK);
      if (!pay(s, cost.stock, 'Hawking stock')) return fail('Stock for the tray costs ' + naira(cost.stock) + '.');
    } else if (kind === 'danfo') {
      cost.mine = ownsDanfo(s); cost.owner = cost.mine ? 0 : price(s, DANFO_RETURNS); cost.fuel = price(s, DANFO_FUEL * s.econ.fuel);
      if (cost.owner) pay(s, cost.owner, 'Danfo owner returns') || addDebt(s, cost.owner, 'Danfo owner returns');
      pay(s, cost.fuel, 'Danfo fuel') || addDebt(s, cost.fuel, 'Danfo fuel');
    }
    advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp);
    if (kind === 'quiz') s.quizDay = day(s);
    if (s.rules >= 16) dayBump(s, 'm:' + kind);
    s.mini = { kind: kind, t: s.t, cost: cost };
    if (kind === 'stage') s.mini.at = a.stageAt;
    if (kind === 'stage' && a.stageAt === 'headline' && s.rules >= 38) stageState(s).headWeek = week(s);
    var spent = (cost.entry || 0) + (cost.stock || 0) + (cost.owner || 0) + (cost.fuel || 0);
    return finish(s, ok('▶ ' + a.label.replace(/ \(mini-game\)$/, '') + (spent ? ': ' + naira(spent) + ' paid up front' : '') + '. Quitting forfeits the run.'));
  }

  /* ---------- owambe dance-off: guests spray a capped sum ---------- */
  var DANCE_CAP = 4000;
  function danceOff(s, hits, total, best) {
    var m = miniClaim(s, 'dance'), a;
    if (m && m.fail) return m.fail;
    if (!m) {
      a = miniAction(s, 'dance');
      if (!a) return fail(MINI_WHERE.dance);
      if (a.disabled) return fail(a.disabled);
    }
    hits = Math.floor(hits); total = Math.floor(total); best = Math.floor(best);
    if (!(total > 0 && total <= 200 && hits >= 0 && hits <= total && best >= 0 && best <= hits)) return fail('That dance does not add up.');
    s.alerts = [];
    if (m) s.mini = null;
    else {
      if (!pay(s, a.price, a.label)) return fail('The entry is ' + naira(a.price) + '.');
      advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp);
    }
    var acc = hits / total, spray = acc < 0.4 ? 0 : Math.min(price(s, DANCE_CAP), gigPay(s, 5000 * Math.pow(acc, 2) + best * 25, 1));
    if (outfitTags(s).owambe) spray = Math.min(price(s, DANCE_CAP), roundTo(spray * 1.2, 50));
    if (spray > 0) earn(s, spray, 'Dance-off: guests sprayed');
    if (acc >= 0.9) unlock(s, 'dancer');
    if (Math.round(acc * 100) > (s.stats.danceBest || 0)) s.stats.danceBest = Math.round(acc * 100);
    return finish(s, ok('💃 ' + Math.round(acc * 100) + '% on the beat, best streak ' + best + '. ' + (spray ? 'The guests sprayed you ' + naira(spray) + '!' : 'Nobody sprayed. Practise and come back.') + dressBonus(s, 'owambe')));
  }

  /* ---------- on stage (rules 33): tips capped like a gig, applause, and followers for creators ---------- */
  function stageShow(s, hits, total, best) {
    var m = miniClaim(s, 'stage');
    if (!m) return fail('Start the performance first.');
    if (m.fail) return m.fail;
    if (s.rules >= 34 && day(s) !== Math.floor(m.t / 1440)) { s.mini = null; return fail('That performance is over: collect on the night you play.'); }
    hits = Math.floor(hits); total = Math.floor(total); best = Math.floor(best);
    if (s.rules >= 34 && !(total >= 40)) return fail('That performance does not add up.');
    if (!(total > 0 && total <= 200 && hits >= 0 && hits <= total && best >= 0 && best <= hits)) return fail('That performance does not add up.');
    s.alerts = []; s.mini = null;
    var fest = m.at === 'fest', head = m.at === 'headline', acc = hits / total, pct = Math.round(acc * 100);
    var tips = acc < 0.4 ? 0 : Math.min(price(s, STAGE_CAP), gigPay(s, (fest ? 3200 : 2400) * Math.pow(acc, 2) + best * 10, 1)), cut = 0, car = '';
    if (s.rules >= 38) { // the stage career: practice, the headline fee, the manager's cut, reputation
      var g = stageState(s);
      if (head) tips = acc < 0.4 ? 0 : Math.min(price(s, HEADLINE_CAP), gigPay(s, 11000 * Math.pow(acc, 2) + best * 20, 1));
      tips = Math.min(price(s, head ? HEADLINE_CAP : STAGE_CAP), roundTo(tips * (1 + Math.min(10, g.practice || 0) * 0.01), 50)); g.practice = Math.max(0, (g.practice || 0) - 3);
      if (g.manager && tips) { cut = roundTo(tips * 0.2, 50); tips -= cut; }
      var dRep = acc < 0.4 ? -2 : Math.round(pct / (head ? 4 : fest ? 6 : 10)), lv0 = stageCareer(s).level; g.rep = Math.max(0, g.rep + dRep);
      if (g.week !== week(s)) { g.week = week(s); g.weekBest = 0; } if (pct > g.weekBest) g.weekBest = pct;
      var lv1 = stageCareer(s).level; car = ' Stage rep ' + (dRep >= 0 ? '+' : '') + dRep + ' (' + g.rep + ')' + (lv1 !== lv0 ? '. You are now a ' + lv1 + ' act!' : '') + '.';
      if (head && (s.rules < 39 || acc >= 0.4)) unlock(s, 'headliner');
    }
    if (tips > 0) earn(s, tips, head ? 'Headline fee: Eko Convention Centre' + (cut ? ' (after the manager\'s 20%)' : '') : fest ? 'Opening act fee: Eko Detty Fest' : 'Open stage tips: National Theatre');
    var st = s.stats; if (pct > (st.stageBest || 0)) st.stageBest = pct;
    var where = st.stageAt = st.stageAt || {}; where[head ? 'headline' : fest ? 'fest' : 'theatre'] = 1;
    if (where.fest && where.theatre) unlock(s, 'on_stage');
    if (fest && acc >= 0.9) unlock(s, 'show_stopper');
    var fans = 0; if (s.creator && acc >= 0.5) { fans = Math.round((fest || head ? 900 : 150) * acc * acc);
      if (s.rules >= 34) { var fy = Math.floor((START_MONTH + Math.floor(week(s) / 4)) / 12), sf = st.stageFans = st.stageFans || {}; fans = Math.max(0, Math.min(fans, 3000 - (sf[fy] || 0))); sf[fy] = (sf[fy] || 0) + fans; } // rules 34: 3,000 a year from the stage
      s.creator.followers += fans; }
    applyFx(s, { fun: Math.round(acc * 15), stress: acc >= 0.6 ? -8 : 4 });
    var crowd = acc >= 0.9 ? 'A standing ovation!' : acc >= 0.7 ? 'The crowd sang along.' : acc >= 0.4 ? 'Polite applause.' : 'Somebody shouted "Next!".';
    return finish(s, ok('🎤 ' + pct + '% on the beat, best streak ' + best + '. ' + crowd + (tips ? ' ' + (fest || head ? 'Your fee: ' : 'Tips: ') + naira(tips) + '.' : '') + (fans ? ' +' + nOf(fans, 'followers') + '.' : '') + car + (!fest && !head && pct >= 70 && !(where.fest) ? ' Eko Detty Fest books acts who score 70% here.' : '')));
  }

  /* ---------- go-slow hawker: a capped shift from the mini-game ---------- */
  var HAWK_STOCK = 4000, HAWK_CAP = 10000;
  function hawkShift(s, sales, served, wrong, seized) {
    var m = miniClaim(s, 'hawk'), a;
    if (m && m.fail) return m.fail;
    if (!m) {
      a = miniAction(s, 'hawk');
      if (!a) return fail(MINI_WHERE.hawk);
      if (a.disabled) return fail(a.disabled);
    }
    sales = Math.floor(sales); served = Math.floor(served); wrong = Math.floor(wrong); seized = Math.floor(seized);
    if (!(sales >= 0 && served >= 0 && served <= 30 && wrong >= 0 && seized >= 0 && seized <= 30 && served + seized <= 30)) return fail('That shift does not add up.');
    var stock = m ? m.cost.stock : price(s, HAWK_STOCK);
    s.alerts = [];
    if (m) s.mini = null;
    else {
      if (!pay(s, stock, 'Hawking stock')) return fail('Stock for the tray costs ' + naira(stock) + '.');
      advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp);
    }
    var got = Math.min(price(s, HAWK_CAP), served * price(s, 500), gigPay(s, sales, 1));
    if (got) earn(s, got, 'Hawking sales');
    s.stats.hawkBest = Math.max(s.stats.hawkBest || 0, got);
    return finish(s, ok('🛒 ' + nOf(served, 'sales') + ': ' + naira(got) + (seized ? ', ' + nOf(seized, 'items') + ' seized' : '') + '. Stock cost ' + naira(stock) + ', so you ' + (got - stock >= 0 ? 'made ' + naira(got - stock) : 'lost ' + naira(stock - got)) + '.'));
  }

  /* ---------- bole grill (Port Harcourt): a capped shift from the mini-game ---------- */
  var BOLE_CUT = 0.5, BOLE_CAP = 9000;
  function boleShift(s, sales, served, burnt) {
    var m = miniClaim(s, 'bole'), a;
    if (m && m.fail) return m.fail;
    if (!m) {
      a = miniAction(s, 'bole');
      if (!a) return fail(MINI_WHERE.bole);
      if (a.disabled) return fail(a.disabled);
    }
    sales = Math.floor(sales); served = Math.floor(served); burnt = Math.floor(burnt);
    if (!(sales >= 0 && served >= 0 && served <= 60 && burnt >= 0 && burnt <= 60 && sales <= served * 900)) return fail('That shift does not add up.');
    s.alerts = [];
    if (m) s.mini = null;
    else { advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp); }
    // Mama keeps half of the takings and charges for what you burnt.
    var share = Math.min(price(s, BOLE_CAP), gigPay(s, sales * BOLE_CUT, 1)), burn = price(s, 150) * burnt;
    if (share) earn(s, share, 'Bole grill share');
    if (burn) payPartial(s, Math.min(burn, share || burn), 'Burnt bole (deducted)');
    s.stats.boleBest = Math.max(s.stats.boleBest || 0, share - burn);
    return finish(s, ok('🍌 ' + served + ' plates served. Your half: ' + naira(share) + (burnt ? ', minus ' + naira(burn) + ' for ' + burnt + ' burnt' : '') + '.'));
  }

  /* ---------- Naija Quiz (Abuja): a capped prize, once a game day ---------- */
  function quizShow(s, correct, total) {
    var m = miniClaim(s, 'quiz'), a;
    if (m && m.fail) return m.fail;
    if (!m) {
      if (s.quizDay === day(s)) return fail('You already played today. Come back tomorrow.');
      a = miniAction(s, 'quiz');
      if (!a) return fail(MINI_WHERE.quiz);
      if (a.disabled) return fail(a.disabled);
    }
    correct = Math.floor(correct); total = Math.floor(total);
    if (!(total === 10 && correct >= 0 && correct <= total)) return fail('That score does not add up.');
    s.alerts = [];
    if (m) s.mini = null;
    else { advance(s, a.mins); applyFx(s, a.fx); addXp(s, a.xp); s.quizDay = day(s); }
    var prize = correct >= 5 ? price(s, [0, 0, 0, 0, 0, 1000, 1500, 2500, 4000, 6000, 8000][correct]) : 0;
    if (prize) earn(s, prize, 'Quiz show prize');
    s.stats.quizBest = Math.max(s.stats.quizBest || 0, correct);
    if (correct === 10) unlock(s, 'quiz');
    return finish(s, ok('🎤 ' + correct + '/10. ' + (prize ? 'You won ' + naira(prize) + '!' : 'No prize under 5. The crowd still clapped.')));
  }


  // Rules 68: Friday Quiz Night. The rank comes from the live board on the player's screen; prizes are small and
  // paid once a game week, so a made-up rank cannot earn much.
  var QN_PRIZES = [3000, 2000, 1000];
  function quizNight(s, correct, rank, players) {
    if (!(s.rules >= 68)) return fail('Quiz Night is not part of this life.');
    if (s.pending.length) return fail('Decide on the open event first.');
    correct = Math.floor(+correct); rank = Math.floor(+rank); players = Math.floor(+players);
    if (!(correct >= 0 && correct <= 10 && players >= 1 && players <= 1000 && rank >= 1 && rank <= players)) return fail('That result does not add up.');
    s.alerts = []; advance(s, 30); applyFx(s, { fun: 10, social: 6, stress: -3 });
    var Q = s.quizNights = s.quizNights || { played: 0, wins: 0, podiums: 0, best: 0, week: -1 }, wk = Math.floor(day(s) / 7), prize = 0;
    Q.played++; Q.best = Math.max(Q.best, correct);
    var podium = players >= 2 && rank <= 3; if (podium) { Q.podiums++; if (rank === 1) Q.wins++; }
    if (podium && Q.week !== wk) { Q.week = wk; prize = earn(s, price(s, QN_PRIZES[rank - 1]), 'Quiz Night prize'); }
    var place = ['1st', '2nd', '3rd'][rank - 1] || rank + 'th';
    return finish(s, ok('🎤 Quiz Night: ' + correct + '/10, ' + place + ' of ' + players + '.' + (prize ? ' Prize: ' + naira(prize) + '!' : podium ? ' On the podium (one prize a week).' : ' A good night out.')));
  }

  // Rules 67: the daily twist. Which twist a day gets is picked from the real (Lagos) date, so every player gets the same one.
  var TWISTS = [
    { id: 'rush', k: 'danfo', icon: '🚦', name: 'Rush hour', text: 'Twice the traffic on the road, and fares are up by half.', par: 7000 },
    { id: 'lightning', k: 'quiz', icon: '⚡', name: 'Lightning round', text: 'Only 7 seconds to answer each question.', par: 6 },
    { id: 'fast', k: 'dance', icon: '🥁', name: 'The DJ speeds up', text: 'A faster beat, and the notes fall quicker.', par: 0.6 },
    { id: 'haze', k: 'danfo', icon: '🌫️', name: 'Harmattan haze', text: 'Dust hides the far road: you only see what is close.', par: 4000 },
    { id: 'sudden', k: 'quiz', icon: '💀', name: 'Sudden death', text: 'One wrong answer ends the show.', par: 4 }
  ];
  function twistOf(date) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date)), n = m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : 0; return TWISTS[((n % TWISTS.length) + TWISTS.length) % TWISTS.length]; } // in turn, one a day
  function twistSeed(date) { return (parseInt(fnv('twistseed:' + String(date)), 16) % 2147483646) + 1; }
  var TWIST_PRIZE = 1500;
  function twistPar(tw, total) { return tw.k === 'dance' ? Math.ceil(tw.par * total) : tw.par; }
  function twistRun(s, id, score, total) {
    if (!(s.rules >= 67)) return fail('The daily twist is not part of this life.');
    var tw = TWISTS.filter(function (t) { return t.id === id; })[0]; if (!tw) return fail('No such twist.');
    if (s.pending.length) return fail('Decide on the open event first.');
    score = Math.floor(+score); total = Math.floor(+total);
    var max = tw.k === 'quiz' ? 10 : tw.k === 'danfo' ? 12000 : total;
    if (!(tw.k === 'dance' ? total >= 1 && total <= 300 : true) || !(score >= 0 && score <= max)) return fail('That score does not add up.');
    s.alerts = []; advance(s, 15);
    var T = s.twists = s.twists || { runs: 0, beat: 0, day: -1 }, par = twistPar(tw, total), prize = 0;
    T.runs++; applyFx(s, { fun: 5, stress: -2 });
    if (score >= par) { T.beat++; if (T.day !== day(s)) { T.day = day(s); prize = earn(s, price(s, TWIST_PRIZE), 'Daily twist prize'); } }
    return finish(s, ok(tw.icon + ' ' + tw.name + ': ' + score + (score >= par ? ' beats the target of ' + par + '.' + (prize ? ' Prize: ' + naira(prize) + '.' : ' (One prize a day.)') : '. The target is ' + par + '. Try again!')));
  }

  // Rules 66: a live challenge against another player. Both play the same seed; each side reports its own score.
  // Played for pride: 15 minutes pass, the record is kept, and only the first win of a game day pays DUEL_PRIZE.
  var DUEL_PRIZE = 2500, DUEL_MAX = { quiz: 10, danfo: 12000 };
  function duelResult(s, kind, mine, theirs) {
    if (!(s.rules >= 66)) return fail('Challenges are not part of this life.');
    if (!own(DUEL_MAX, kind)) return fail('That game cannot be played as a challenge.');
    if (s.pending.length) return fail('Decide on the open event first.');
    mine = Math.floor(+mine); theirs = Math.floor(+theirs);
    if (!(mine >= 0 && mine <= DUEL_MAX[kind] && theirs >= 0 && theirs <= DUEL_MAX[kind])) return fail('That score does not add up.');
    s.alerts = []; advance(s, 15);
    var d = s.duels = s.duels || { w: 0, l: 0, d: 0, day: -1 }, out = mine > theirs ? 'w' : mine < theirs ? 'l' : 'd', prize = 0;
    d[out]++;
    if (out === 'w' && d.day !== day(s)) { d.day = day(s); prize = earn(s, price(s, DUEL_PRIZE), 'Challenge win'); applyFx(s, { fun: 6, social: 2 }); }
    else applyFx(s, out === 'l' ? { stress: 2, fun: 2, social: 1 } : { fun: 4, social: 1 });
    return finish(s, ok(out === 'w' ? '🏆 You won the challenge ' + mine + '–' + theirs + '.' + (prize ? ' Prize: ' + naira(prize) + '.' : ' (One prize a day: this one is for the record.)')
      : out === 'l' ? '😤 You lost the challenge ' + mine + '–' + theirs + '. Rematch?' : '🤝 A draw, ' + mine + '–' + theirs + '.'));
  }

  /* ---------- NYSC: the service year after a degree ---------- */
  // Register (call-up letter), three camp days at Kubwa, then 12 weeks of service:
  // days at your PPA pay its small stipend, CDS is on Thursdays, and the federal
  // allowance comes every 4 weeks if 3 of those 4 CDS days were attended.
  // The posting comes from the seed (no rng draw), so other randomness is untouched.
  function nyscPosting(s) { return D.NYSC_PPAS[parseInt(fnv(s.seed + ':nysc'), 16) % D.NYSC_PPAS.length]; }
  function nyscPPA(s) { return s.nysc ? D.NYSC_PPAS.filter(function (p) { return p.id === s.nysc.ppa; })[0] : null; }
  function busyBlock(s) { return s.over ? 'This Weekly Lagos is over' : s.pending.length ? 'Decide on the open event first' : null; }
  function nyscRegister(s) {
    if (s.nysc) return fail('You have already registered for NYSC.');
    if (!s.edu.degree) return fail('NYSC is for graduates. Finish your degree at UNILAG first.');
    var b = busyBlock(s); if (b) return fail(b + '.');
    var fee = price(s, D.NYSC.callup);
    s.alerts = [];
    if (!pay(s, fee, 'NYSC call-up letter and registration')) return fail('Registration costs ' + naira(fee) + '.');
    var ppa = nyscPosting(s);
    s.nysc = { stage: 'callup', ppa: ppa.id, campDays: 0, start: -1, cds: {}, ppaDay: -1, paid: 0, withheld: 0 };
    log(s, '🎖️ Call-up letter: report to the orientation camp at Kubwa, Abuja. Your PPA: ' + ppa.name + '.', 'info');
    return finish(s, ok('Registered! Report to camp in Kubwa, Abuja. You are posted to ' + ppa.name + ' (' + D.DISTRICTS[ppa.district].name + ').'));
  }
  function nyscCampBlock(s) {
    var n = s.nysc;
    if (!n) return 'Register for NYSC first';
    if (n.stage !== 'callup' && n.stage !== 'camp') return 'Camp is over';
    if (s.loc !== 'abj_kubwa') return 'The camp is in Kubwa, Abuja';
    var h = hour(s); if (h < 5 || h >= 20) return 'The camp gate is open from 05:00 to 20:00';
    if (s.needs.energy < 35) return 'Too tired for drills';
    return busyBlock(s);
  }
  var CAMP_DAYS = [
    'Drills on the parade ground, then lectures on the history of NYSC. Man O\'War made everyone crawl in the mud.',
    'Skills acquisition (SAED) in the morning, Mammy market suya in the evening. Your platoon is practising for the parade.',
    'Passing-out parade and swearing-in. Your platoon came second in the drill competition.'
  ];
  function nyscCamp(s) {
    var why = nyscCampBlock(s); if (why) return fail(why + '.');
    var n = s.nysc;
    s.alerts = [];
    var msg = CAMP_DAYS[n.campDays] || CAMP_DAYS[2];
    n.stage = 'camp'; n.campDays++; n.campDay = day(s);
    // The day's drills and lectures, camp food, then the night in the camp hostel till the 05:00 bugle.
    // A late arrival still does registration and kit (at least 2 hours).
    advance(s, Math.max(120, 21 * 60 - minuteOfDay(s)));
    applyFx(s, { energy: -30, hunger: 45, social: 20, fun: 10, hygiene: -10 });
    addXp(s, { fitness: 2, charisma: 1 });
    if (!s.over) advance(s, (29 * 60 - minuteOfDay(s)) % (24 * 60), { sleep: 0.85 });
    if (n.campDays >= D.NYSC.campDays) {
      n.stage = 'service'; n.start = week(s);
      if (!s.wardrobe.some(function (w) { return w.id === 'nysc_khaki'; })) s.wardrobe.push({ id: 'nysc_khaki' });
      var ppa = nyscPPA(s);
      log(s, '🎖️ Sworn in as a corps member. Report to ' + ppa.name + ' and attend CDS every Thursday.', 'good');
      return finish(s, ok('🎖️ ' + msg + ' You are now a corper! The khaki is in your wardrobe. Report to ' + ppa.name + ', ' + D.DISTRICTS[ppa.district].name + '.'));
    }
    return finish(s, ok('🎖️ Camp day ' + n.campDays + ' of ' + D.NYSC.campDays + ': ' + msg));
  }
  function nyscWorkBlock(s) {
    var n = s.nysc, ppa = nyscPPA(s);
    if (!n || n.stage !== 'service') return 'Only corps members in service go to a PPA';
    if (s.loc !== ppa.district) return 'Your PPA is in ' + D.DISTRICTS[ppa.district].name;
    if (dow(s) > 4) return 'Your PPA is open Monday to Friday';
    var h = hour(s); if (h < 8 || h >= 10) return 'Report to your PPA between 08:00 and 09:59';
    if (n.ppaDay === day(s)) return 'You already worked at your PPA today';
    if (s.needs.energy < 25) return 'Too tired for work';
    return busyBlock(s);
  }
  function nyscWork(s) {
    var why = nyscWorkBlock(s); if (why) return fail(why + '.');
    var n = s.nysc, ppa = nyscPPA(s);
    s.alerts = [];
    n.ppaDay = day(s); n.days = (n.days || 0) + 1;
    advance(s, 6 * 60);
    applyFx(s, { energy: -20, hunger: -15, stress: 6 });
    addXp(s, ppa.id === 'tech' ? { tech: 2 } : ppa.id === 'bank' ? { hustle: 1, charisma: 1 } : ppa.id === 'school' ? { charisma: 2 } : { hustle: 1 });
    var got = ppa.pay ? price(s, ppa.pay) : 0;
    if (got) earn(s, got, 'NYSC PPA stipend');
    return finish(s, ok(ppa.icon + ' A day at ' + ppa.name + '. ' + (got ? 'Stipend: ' + naira(got) + '.' : 'No stipend here, but the students said "Thank you, Corper!"')));
  }
  function nyscCdsBlock(s) {
    var n = s.nysc, ppa = nyscPPA(s);
    if (!n || n.stage !== 'service') return 'CDS is for corps members in service';
    if (cityOf(s) !== districtCity(ppa.district)) return 'CDS is in your posting city, ' + D.CITIES[districtCity(ppa.district)].name;
    if (dow(s) !== D.NYSC.cdsDay) return 'CDS is on Thursdays';
    var h = hour(s); if (h < 10 || h >= 14) return 'CDS meets from 10:00 to 14:00';
    if (n.cds[week(s)]) return 'You already signed the CDS register this week';
    return busyBlock(s);
  }
  function nyscCDS(s) {
    var why = nyscCdsBlock(s); if (why) return fail(why + '.');
    s.alerts = [];
    s.nysc.cds[week(s)] = 1;
    advance(s, 3 * 60);
    applyFx(s, { social: 15, energy: -8, stress: -4 });
    addXp(s, { charisma: 1 });
    return finish(s, ok('🤝 CDS done: your group cleaned the market and painted a clinic. The register is signed.'));
  }
  // Weekly: the allowance every 4 weeks of service, then passing out.
  function weeklyNysc(s) {
    var n = s.nysc; if (!n || n.stage !== 'service') return;
    var served = week(s) - n.start;
    if (served <= 0 || served % 4) return;
    var att = 0; for (var w = week(s) - 4; w < week(s); w++) if (n.cds[w]) att++;
    if (att >= 3) { earn(s, price(s, D.NYSC.allowance), 'NYSC allawee'); n.paid++; log(s, '🎖️ Allawee don land! Your NYSC allowance is in.', 'good'); }
    else { n.withheld++; log(s, '🎖️ Your clearance was not signed: you attended ' + att + ' of 4 CDS days. No allowance this month.', 'bad'); }
    if (served >= D.NYSC.weeks) {
      n.stage = 'done'; unlock(s, 'corper');
      var ppa = nyscPPA(s), cid = D.NYSC_RETAIN[ppa.id];
      if (cid && (n.days || 0) >= NYSC_RETAIN_DAYS) n.offer = { career: cid, until: day(s) + 14 };
      log(s, '🎖️ Passing out! You have your Certificate of National Service.' + (n.offer ? ' ' + ppa.name + ' wants to retain you as ' + D.CAREERS[cid].titles[0] + ': accept in Phone → NYSC within 14 days.' : ''), 'ach');
    }
  }
  var NYSC_RETAIN_DAYS = 20;
  function nyscRetainBlock(s) {
    var n = s.nysc;
    if (!n || n.stage !== 'done') return 'Finish your service year first';
    if (n.retained) return 'You took the job: ' + D.CAREERS[n.retained].titles[0] + ' (' + D.CAREERS[n.retained].name + ')';
    if (!n.offer) return D.NYSC_RETAIN[n.ppa] ? 'No offer: your PPA retains corpers who worked at least ' + NYSC_RETAIN_DAYS + ' days there' : 'Your PPA does not retain corpers';
    if (day(s) > n.offer.until) return 'The offer has expired';
    if (s.job && s.job.id === n.offer.career) return 'You already work there';
    return busyBlock(s);
  }
  function nyscRetain(s) {
    var why = nyscRetainBlock(s); if (why) return fail(why + '.');
    var cid = s.nysc.offer.career, ppa = nyscPPA(s);
    s.nysc.offer = null; s.nysc.retained = cid;
    log(s, '🎖️ Retained by ' + ppa.name + '!', 'good');
    return applyJob(s, cid, true);
  }
  function nyscInfo(s) {
    var n = s.nysc, ppa = n ? nyscPPA(s) : null;
    var out = { stage: n ? n.stage : s.edu.degree ? 'eligible' : 'locked', fee: price(s, D.NYSC.callup), allowance: price(s, D.NYSC.allowance), ppa: ppa };
    if (!n) return out;
    out.campDays = n.campDays; out.paid = n.paid; out.withheld = n.withheld;
    out.camp = nyscCampBlock(s); out.work = nyscWorkBlock(s); out.cdsWhy = nyscCdsBlock(s); out.days = n.days || 0;
    out.offer = n.offer ? { career: n.offer.career, title: D.CAREERS[n.offer.career].titles[0], name: D.CAREERS[n.offer.career].name, pay: D.CAREERS[n.offer.career].pay[0], until: n.offer.until } : null;
    out.retainWhy = nyscRetainBlock(s);
    if (n.stage === 'service') {
      var served = week(s) - n.start, blockStart = week(s) - (served % 4);
      out.weeksLeft = Math.max(0, D.NYSC.weeks - served);
      out.nextPayIn = 4 - (served % 4);
      out.cds = []; for (var w = blockStart; w < blockStart + 4; w++) out.cds.push(w < week(s) ? !!n.cds[w] : w === week(s) ? (n.cds[w] ? true : null) : null);
    }
    return out;
  }

  /* ---------- somewhere to sleep away from home ---------- */
  // December rates (rules 14): Lagos hotels and short-lets are booked out.
  function decRates(s) { return s.rules >= 14 && isDecember(s) && cityOf(s) === 'lagos'; }
  function lodgingOptions(s) {
    var home = homeDef(s).district === s.loc;
    return Object.keys(D.LODGING).filter(function (k) { return D.LODGING[k].where.indexOf(s.loc) >= 0; }).map(function (k) {
      var L = D.LODGING[k], o = { id: k, name: L.name, icon: L.icon, price: roundTo(price(s, L.price) * (decRates(s) ? 1.6 : 1), 500), sleep: L.sleep };
      if (home) o.disabled = 'You are at home: sleep there';
      else if (busyBlock(s)) o.disabled = busyBlock(s);
      else if (s.needs.energy > 85) o.disabled = 'You are not tired';
      else if (!canAfford(s, o.price)) o.disabled = 'A night costs ' + naira(o.price);
      return o;
    });
  }
  function sleepAway(s, id) {
    var o = lodgingOptions(s).filter(function (x) { return x.id === id; })[0];
    if (!o) return fail('There is no ' + (D.LODGING[id] ? D.LODGING[id].name.toLowerCase() : 'such place') + ' in ' + D.DISTRICTS[s.loc].name + '.');
    if (o.disabled) return fail(o.disabled + '.');
    var L = D.LODGING[id];
    s.alerts = [];
    pay(s, o.price, 'Lodging: ' + L.name);
    // Sleep till 06:30 the next morning (at least 6 hours; by day, 8 hours). Hotels run a generator; guest houses wait for NEPA.
    var mins = (24 * 60 + 6 * 60 + 30 - minuteOfDay(s)) % (24 * 60);
    if (mins < 6 * 60) mins = 6 * 60;
    else if (mins > 11 * 60) mins = 8 * 60; // a daytime rest, not a day lost to sleep
    var bite = malariaChance(s, L.gen ? 0.85 : 0);
    advance(s, mins, { sleep: L.sleep * (L.gen || s.power ? 1 : 0.85) });
    if (L.fx) applyFx(s, L.fx);
    if (bite) catchMalaria(s, bite);
    return finish(s, ok(L.icon + ' A night in a ' + L.name.toLowerCase() + ' in ' + D.DISTRICTS[s.loc].name + '. ' + (L.gen || s.power ? 'You slept well.' : 'NEPA took light and the generator was off by midnight.')));
  }

  /* ---------- malaria (rules 11) ---------- */
  // A night without light (no fan, no AC) and no net invites mosquitoes; the rainy
  // season is worse. Rolled once per night's sleep, only on rules 11, so older lives
  // draw no extra random numbers. protect: 0..1 from a net, a running fan or AC, or a hotel.
  function malariaOdds(s, protect) {
    if (!(s.rules >= 11) || s.sick) return 0;
    var p = s.power ? 0.004 : 0.014, wx = weatherOn(s, day(s)); // the day's weather: wet days mean wet nights
    if (wx === 'rain' || wx === 'storm' || (D.WEATHER_MONTHS[monthIndex(s)] || 0) > 0.4) p *= 1.5;
    return p * (1 - Math.min(0.95, protect || 0));
  }
  // Rolls the seeded RNG: only call it from inside a recorded action.
  function malariaChance(s, protect) { var p = malariaOdds(s, protect); return p && rand(s) < p ? 1 : 0; }
  function catchMalaria(s) {
    s.sick = { kind: 'malaria', since: day(s), drugs: false, cure: -1 };
    log(s, '🦟 Fever, chills and a headache: it is malaria. Buy drugs at a chemist (Do tab) before it gets worse.', 'bad');
  }
  function malariaHour(s) {
    var sk = s.sick, f = sk.drugs ? 0.5 : day(s) - sk.since >= 3 ? 2 : 1; // untreated, it gets worse
    s.needs.energy = clamp(s.needs.energy - 1.5 * f, 0, 100);
    s.needs.fun = clamp(s.needs.fun - 0.8 * f, 0, 100);
    s.needs.stress = clamp(s.needs.stress + 0.6 * f, 0, 100);
    if (sk.drugs && day(s) >= sk.cure && hour(s) === 7) { s.sick = null; log(s, '🦟 The fever has broken. You are well again.', 'good'); }
  }
  function treatBlock(s) {
    if (!s.sick) return 'You are not sick';
    if (s.sick.drugs) return 'You are already taking the drugs';
    var h = hour(s); if (h < 7 || h >= 21) return 'Chemists open 07:00 to 21:00';
    if (busyBlock(s)) return busyBlock(s);
    if (!canAfford(s, treatCost(s))) return 'Antimalarials cost ' + naira(treatCost(s));
    return null;
  }
  function treatCost(s) { return price(s, s.hmo ? 2000 : 4500); }
  function treatMalaria(s) {
    var why = treatBlock(s); if (why) return fail(why + '.');
    s.alerts = [];
    var cost = treatCost(s);
    pay(s, cost, 'Chemist: antimalarials');
    advance(s, 30);
    s.sick.drugs = true; s.sick.cure = day(s) + 2;
    applyFx(s, { stress: -5 });
    return finish(s, ok('💊 The chemist sold you a full course of antimalarials (' + naira(cost) + (s.hmo ? ', HMO price' : '') + '). Rest, and the fever should break in two days.'));
  }
  function sickInfo(s) { return s.sick ? { kind: s.sick.kind, days: day(s) - s.sick.since, drugs: s.sick.drugs, cost: treatCost(s), why: treatBlock(s), worse: !s.sick.drugs && day(s) - s.sick.since >= 3 } : null; }

  /* ---------- daily streak: come back on real consecutive days ---------- */
  var STREAK_PRIZES = [1000, 1500, 2000, 3000, 4000, 5000, 10000];
  function nextDayId(id) { var d = new Date(id + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
  function streakInfo(s, dayId) {
    var st = s.streak, claimed = !!(st && st.last === dayId);
    var n = claimed ? st.n : st && nextDayId(st.last) === dayId ? st.n + 1 : 1;
    return { n: n, claimed: claimed, prize: price(s, STREAK_PRIZES[(n - 1) % 7]), slot: (n - 1) % 7 };
  }
  function claimStreak(s, dayId) {
    if (!GEM_ID.test(dayId)) return fail('No streak for that day.');
    if (s.challenge) return fail('No daily streak in Weekly Lagos.');
    if (s.pending.length) return fail('Decide on the open event first.');
    var st = s.streak;
    if (st && st.last === dayId) return fail('You already collected today\'s streak.');
    if (st && dayId < st.last) return fail('That day has passed.');
    if (st && st.gday === day(s)) return fail('One streak reward per game day. Sleep first.');
    var info = streakInfo(s, dayId);
    s.alerts = [];
    s.streak = { last: dayId, n: info.n, gday: day(s) };
    var got = earn(s, info.prize, 'Daily streak'), x0 = lagosXp(s), l0 = lagosLevel(s);
    if (s.rules >= 46) addXp(s, { hustle: 4 + info.slot * 2 }); // rules 46: streak days also give XP
    if (info.n >= 7) unlock(s, 'streak7');
    return finish(s, ok('🔥 Day ' + info.n + ' streak: +' + naira(got) + '.' + (info.slot === 6 ? ' Full week! The bonus resets tomorrow.' : ''),
      s.rules >= 46 ? { streak: { n: info.n, prize: got, xp: lagosXp(s) - x0, level: lagosLevel(s), up: lagosLevel(s) > l0 } } : null));
  }

  /* ---------- Weekly Lagos challenge ---------- */
  // Keep playing after a Weekly Lagos ends: the life carries on with no end date and no Weekly limits. The score
  // you finished with stays on the weekly board (post it first: a continued life no longer replays to that end).
  function keepPlaying(s) {
    if (!s.challenge || !s.over) return fail('Only a finished Weekly Lagos can carry on.');
    s.weeklyDone = { id: s.challenge.id, worth: netWorth(s), weeks: s.challenge.weeks };
    delete s.challenge; s.over = false;
    log(s, 'Your Weekly Lagos is done, but your life goes on. No more end date: keep building.', 'story');
    return finish(s, ok('Keep going! This life now runs with no end date.'));
  }

  // Weekly Lagos (2026-W44, 4 game weeks), Monthly Lagos (2026-M11, 12 game weeks) and Yearly Lagos (2026-Y, 48 game
  // weeks): everybody plays the same seed for that real week, month or year.
  var CHALLENGE_ID = /^(\d{4}-W\d{2}|\d{4}-M\d{2}|\d{4}-Y)$/;
  function challengeKind(id) { return /-M\d{2}$/.test(id) ? 'M' : /-Y$/.test(id) ? 'Y' : 'W'; }
  function challengeWeeks(id) { var k = challengeKind(id); return k === 'M' ? 12 : k === 'Y' ? 48 : CHALLENGE_WEEKS; }
  function challengeName(id) { var k = challengeKind(id); return k === 'M' ? 'Monthly' : k === 'Y' ? 'Yearly' : 'Weekly'; }
  function monthChallengeId(date) { return date.getUTCFullYear() + '-M' + String(date.getUTCMonth() + 1).padStart(2, '0'); }
  function yearChallengeId(date) { return date.getUTCFullYear() + '-Y'; }
  var CHALLENGE_WEEKS = 4;

  // ISO-8601 week id for a real-world date, e.g. "2026-W41".
  function challengeId(date) {
    var d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    var dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var wk = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return d.getUTCFullYear() + '-W' + String(wk).padStart(2, '0');
  }

  function challengeEntry(s) {
    var e = fameEntry(s);
    e.challenge = s.challenge ? s.challenge.id : null;
    e.over = !!s.over;
    return e;
  }

  // A weekly entry counts only if it is finished and replays to the same result.
  function verifyChallenge(raw, id) { try { return verifyChallenge0(raw, id); } catch (x) { return { ok: false, reason: 'replay failed' }; } }
  function verifyChallenge0(raw, id) {
    if (!raw || raw.challenge !== id || !CHALLENGE_ID.test(id) || !raw.replay || raw.replay.challenge !== id) return { ok: false, reason: 'wrong week' };
    if (typeof raw.worth !== 'number' || typeof raw.seal !== 'string') return { ok: false, reason: 'malformed' };
    if (futureDates(raw.replay)) return { ok: false, reason: 'dates in the future' };
    var s = replayLife(raw.replay);
    if (!s || !s.over) return { ok: false, reason: 'not finished' };
    var got = challengeEntry(s);
    var ok = got.seal === raw.seal && got.lines === raw.lines && got.worth === raw.worth;
    return { ok: ok, entry: ok ? got : null, reason: ok ? null : 'does not match its replay' };
  }

  // Wordle-style: one square per week by how net worth moved.
  function challengeSquares(s) {
    var prev = s.history.length ? null : null, out = '';
    var start = s.heir ? s.heir.inherit : s.rules >= 49 ? s.opening.bank + s.opening.cash : D.ORIGINS[s.origin].cash;
    var last = start;
    s.history.forEach(function (h) {
      var ch = (h.worth - last) / Math.max(1, Math.abs(last));
      out += ch > 0.1 ? '🟩' : ch >= -0.02 ? '🟨' : '🟥';
      last = h.worth;
    });
    return out;
  }

  function challengeShareText(s) {
    var title = s.job ? D.CAREERS[s.job.id].titles[s.job.level] : 'job hunting';
    return 'Lasgidi ' + challengeName(s.challenge.id) + ' ' + s.challenge.id + ' · ' + naira(netWorth(s)) + ' · ' + D.ORIGINS[s.origin].name + ', ' + title + '\n' + challengeSquares(s) + (s.over ? '' : ' (in progress)');
  }

  function shareText(s) {
    if (s.challenge) return challengeShareText(s);
    if (s.japa) return 'I japa-ed! ' + titledName(s) + ' left Lagos for ' + D.JAPA_DESTS[s.japa.dest].name + ' after ' + (week(s) + 1) + (week(s) ? ' weeks' : ' week') + ' in #Lasgidi, net worth ' + naira(netWorth(s)) + '. Lagos, we go see again.';
    var title = s.job ? D.CAREERS[s.job.id].titles[s.job.level] : 'job hunting';
    var got = Object.keys(s.ach).length, total = Object.keys(ACHIEVEMENTS).length;
    return 'Week ' + (week(s) + 1) + ' in #Lasgidi: ' + titledName(s) + ', ' + D.ORIGINS[s.origin].name + ', now ' + title + ' living in ' + D.DISTRICTS[homeDistrict(s)].name +
      '. Net worth ' + naira(netWorth(s)) + '. ' + got + '/' + total + ' achievements.' + (s.won ? ' ' + D.GOALS[s.won.goal].name + ' goal: done.' : '') + ' Lagos no dey carry last.';
  }

  function verifyLedger(s) {
    return s.cash === s.opening.cash + s.ledgerSum.cash && s.bank === s.opening.bank + s.ledgerSum.bank &&
      s.cash >= 0 && s.bank >= 0;
  }

  // Every call that changes a life goes through recorded(), so the life can be replayed.
  // A finished challenge is frozen: every recorded call becomes a no-op failure.
  // Rules 47: adopt a baby through the welfare office. A real home (not a sofa or a squat), a fee, at most three
  // children, and a ten-week wait between new babies, the same as having one.
  // Rules 47: small social moves with another player you meet (the other player sees a note; nothing changes in their life).
  var PLAYER_SOCIAL = { hello: { label: 'Say hello', mins: 15, fx: { social: 4 } }, gist: { label: 'Gist', mins: 30, fx: { fun: 4, social: 7 } },
    joke: { label: 'Crack a joke', mins: 15, fx: { fun: 6, social: 5 }, chance: 0.44 }, shade: { label: 'Throw shade', mins: 15, fx: { fun: 4, social: 2 } } };
  function playerSocial(s, kind) {
    var P = own(PLAYER_SOCIAL, kind) ? PLAYER_SOCIAL[kind] : null; if (!P || !(s.rules >= 47)) return fail('You cannot do that.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; advance(s, P.mins);
    var hit = P.chance == null || rand(s) < P.chance;
    applyFx(s, hit ? P.fx : { social: 1, stress: 2 });
    return finish(s, ok(kind === 'joke' ? (hit ? '😂 The joke landed. Everybody laughed.' : '😬 The joke fell flat. Awkward.') : kind === 'shade' ? '😏 You threw shade. They will remember that one.' : kind === 'gist' ? '🗣️ Good gist. You caught up on everything.' : '👋 You said hello.', { hit: hit }));
  }
  // Rules 47: send money to another player. The sender really pays. The receiver may accept up to GIFT_DAY a game day;
  // a life that accepts any is marked Gifted and stays off the Hall of Fame and weekly boards, like a Boosted one.
  var GIFT_MAX = 100000, GIFT_DAY = 50000;
  function giftMax(s) { return s.rules >= 49 ? 1000000 : GIFT_MAX; }
  function giftOut(s, amount) {
    amount = Math.round(+amount); if (!(s.rules >= 47) || !(amount >= 100 && amount <= giftMax(s))) return fail('Send between ' + naira(100) + ' and ' + naira(giftMax(s)) + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; if (!pay(s, amount, 'Sent to a friend')) return fail('You do not have ' + naira(amount) + '.');
    return finish(s, ok('💸 Sent ' + naira(amount) + '.', { amount: amount }));
  }
  function giftIn(s, amount, ref) {
    amount = Math.round(+amount); if (!(s.rules >= 47) || !(amount >= 100 && amount <= giftMax(s)) || typeof ref !== 'string' || !/^[a-z0-9]{6,16}$/.test(ref)) return fail('That gift is not valid.');
    s.giftLog = s.giftLog || { day: -1, got: 0, refs: [] };
    if (s.giftLog.refs.indexOf(ref) >= 0) return fail('You already took that gift.');
    if (s.giftLog.day !== day(s)) { s.giftLog.day = day(s); s.giftLog.got = 0; }
    var take = s.rules >= 49 ? amount : Math.min(amount, GIFT_DAY - s.giftLog.got); if (take <= 0) return fail('You can take at most ' + naira(GIFT_DAY) + ' in gifts a day.');
    s.giftLog.got += take; s.giftLog.refs.push(ref); if (s.giftLog.refs.length > 60) s.giftLog.refs.shift();
    s.alerts = []; s.gifted = true; post(s, 'bank', take, 'Gift from a friend');
    return finish(s, ok('🎁 ' + naira(take) + ' landed in your bank.' + (take < amount ? ' (The daily gift limit kept the rest.)' : '') + ' This life is now Gifted: it stays off the boards.'));
  }
  // Gifts for every life, whatever rules it started with (new recorded calls, so older gift calls replay as before).
  function giftOutAny(s, amount) {
    amount = Math.round(+amount); if (!(amount >= 100 && amount <= giftMax(s))) return fail('Send between ' + naira(100) + ' and ' + naira(giftMax(s)) + '.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; if (!pay(s, amount, 'Sent to a friend')) return fail('You do not have ' + naira(amount) + '.');
    return finish(s, ok('💸 Sent ' + naira(amount) + '.', { amount: amount }));
  }
  function giftInAny(s, amount, ref) {
    amount = Math.round(+amount); if (!(amount >= 100 && amount <= 1000000) || typeof ref !== 'string' || !/^[a-z0-9]{6,16}$/.test(ref)) return fail('That gift is not valid.');
    s.giftLog = s.giftLog || { day: -1, got: 0, refs: [] };
    if (s.giftLog.refs.indexOf(ref) >= 0) return fail('You already took that gift.');
    s.giftLog.got += amount; s.giftLog.refs.push(ref); if (s.giftLog.refs.length > 60) s.giftLog.refs.shift();
    s.alerts = []; s.gifted = true; post(s, 'bank', amount, 'Gift from a friend');
    return finish(s, ok('🎁 ' + naira(amount) + ' landed in your bank. This life is now Gifted: it stays off the boards.'));
  }
  // Rules 48: change your lifetime dream, at most once every 7 game days (not in Weekly Lagos, not after you won).
  function changeGoal(s, goal) {
    if (!(s.rules >= 48)) return fail('You cannot change your dream in this life.');
    if (!own(D.GOALS, goal) || goal === s.goal) return fail('Pick a different dream.');
    if (s.challenge) return fail('Weekly Lagos has no dreams to change.');
    if (s.won) return fail('You already reached your dream. Enjoy it!');
    if (s.goalSet != null && day(s) - s.goalSet < 7) return fail('You can change your dream again in ' + (7 - (day(s) - s.goalSet)) + ' day' + (7 - (day(s) - s.goalSet) === 1 ? '' : 's') + '.');
    s.goal = goal; s.goalSet = day(s); log(s, 'New dream: ' + D.GOALS[goal].name + '. ' + D.GOALS[goal].text, 'good');
    return finish(s, ok('✨ Your dream is now ' + D.GOALS[goal].name + '.'));
  }
  /* ---------- Gidi Bet (rules 48): in-game money only, made-up teams, a house edge, capped stakes ---------- */
  var BET_LEAGUES = [
    { id: 'npl', name: 'Naija Premier League', teams: [['Lagos Lions', 82], ['Abuja Eagles', 78], ['Kano Falcons', 74], ['Ibadan Hawks', 71], ['Enugu Panthers', 69], ['Calabar Marlins', 66], ['Jos Rocks', 63], ['Owerri Stallions', 60]] },
    { id: 'esl', name: 'Euro Super League', teams: [['Thames Royals', 88], ['Mersey Reds', 86], ['Madrid Crowns', 85], ['Milano Stars', 80], ['Paris Saints', 83], ['Bavaria Kings', 84], ['Lisbon Lights', 74], ['Amsterdam Tulips', 72]] }
  ];
  var BET_MAX = 20000, BET_DAY = 50000, BET_SLOT = 240;
  function hashInt(str) { var h = 0x811c9dc5; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
  function betSlot(s) { return Math.floor(s.t / BET_SLOT); }
  // This slot's fixtures: each league's teams paired by the slot number, with fair-ish odds less an 8% house margin.
  function betFixtures(slot) {
    var out = [];
    BET_LEAGUES.forEach(function (Lg) {
      var t = Lg.teams.map(function (x, i) { return { x: x, k: hashInt(Lg.id + ':' + slot + ':' + i) }; }).sort(function (a, b) { return a.k - b.k; }).map(function (o) { return o.x; });
      for (var i = 0; i + 1 < t.length; i += 2) {
        var h = t[i], a = t[i + 1], sh = Math.pow(h[1] * 1.08, 3), sa = Math.pow(a[1], 3), pd = 0.26, ph = (1 - pd) * sh / (sh + sa), pa = 1 - pd - ph;
        var odd = function (p) { return Math.max(1.05, Math.round(0.92 / p * 100) / 100); };
        out.push({ id: Lg.id + i / 2, league: Lg.id, leagueName: Lg.name, home: h[0], away: a[0], p: [ph, pd, pa], odds: [odd(ph), odd(pd), odd(pa)] });
      }
    });
    return out;
  }
  function betMax(s) { return s.rules >= 49 ? 500000 : BET_MAX; }
  function betDayCap(s) { return s.rules >= 49 ? Infinity : BET_DAY; }
  function betInfo(s) { var day0 = Math.floor(s.t / 1440), staked = (s.bets || []).concat(s.betDone || []).filter(function (b) { return Math.floor(b.t / 1440) === day0; }).reduce(function (a, b) { return a + b.stake; }, 0); return { slot: betSlot(s), next: BET_SLOT - s.t % BET_SLOT, fixtures: betFixtures(betSlot(s)), open: s.bets || [], done: (s.betDone || []).slice(-15), left: Math.max(0, betDayCap(s) - staked), max: betMax(s), nocap: s.rules >= 49 }; }
  function placeBet(s, matchId, pick, stake) {
    if (!(s.rules >= 48)) return fail('Gidi Bet is not open in this life.');
    stake = Math.round(+stake); pick = +pick;
    var m = betFixtures(betSlot(s)).filter(function (x) { return x.id === matchId; })[0];
    if (!m || !(pick === 0 || pick === 1 || pick === 2)) return fail('That match is not on.');
    if (!(stake >= 100 && stake <= betMax(s))) return fail('Stake between ' + naira(100) + ' and ' + naira(betMax(s)) + '.');
    if (stake > betInfo(s).left) return fail('Daily limit: ' + naira(BET_DAY) + ' in stakes a day. Come back tomorrow.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; if (!pay(s, stake, 'Gidi Bet stake')) return fail('You do not have ' + naira(stake) + '.');
    (s.bets = s.bets || []).push({ slot: betSlot(s), m: m.id, label: m.home + ' v ' + m.away, pick: pick, odds: m.odds[pick], stake: stake, t: s.t });
    return finish(s, ok('🎟️ Bet placed: ' + ['Home', 'Draw', 'Away'][pick] + ' at ' + m.odds[pick] + ' for ' + naira(stake) + '. Results at the top of the next 4 hours.'));
  }
  function settleBets(s) {
    var now = betSlot(s), keep = [];
    (s.bets || []).forEach(function (b) {
      if (b.slot >= now) { keep.push(b); return; }
      var m = betFixtures(b.slot).filter(function (x) { return x.id === b.m; })[0], r = rand(s), res = r < m.p[0] ? 0 : r < m.p[0] + m.p[1] ? 1 : 2;
      b.res = res; b.win = res === b.pick; b.paid = b.win ? Math.round(b.stake * b.odds) : 0;
      if (b.win) { post(s, 'cash', b.paid, 'Gidi Bet winnings'); log(s, '⚽ ' + b.label + ': ' + ['home win', 'draw', 'away win'][res] + '. Your bet won ' + naira(b.paid) + '!', 'good'); }
      else log(s, '⚽ ' + b.label + ': ' + ['home win', 'draw', 'away win'][res] + '. Your bet lost.', 'info');
      (s.betDone = s.betDone || []).push(b); if (s.betDone.length > 40) s.betDone.shift();
    });
    s.bets = keep;
  }
  // High-Low: guess if the next card (1 to 13) is higher or lower than 7. A 7 loses. Pays 2x.
  function highLow(s, guess, stake) {
    if (!(s.rules >= 48)) return fail('Gidi Bet is not open in this life.');
    stake = Math.round(+stake); if (!(guess === 'hi' || guess === 'lo') || !(stake >= 100 && stake <= betMax(s))) return fail('Stake between ' + naira(100) + ' and ' + naira(betMax(s)) + '.');
    if (stake > betInfo(s).left) return fail('Daily limit: ' + naira(BET_DAY) + ' in stakes a day.');
    if (s.pending.length) return fail('Decide on the open event first.');
    s.alerts = []; if (!pay(s, stake, 'Gidi Bet stake')) return fail('You do not have ' + naira(stake) + '.');
    var card = 1 + Math.floor(rand(s) * 13), win = guess === 'hi' ? card > 7 : card < 7;
    (s.betDone = s.betDone || []).push({ hl: true, label: 'High-Low', card: card, pick: guess, stake: stake, t: s.t, win: win, paid: win ? stake * 2 : 0 }); if (s.betDone.length > 40) s.betDone.shift();
    if (win) post(s, 'cash', stake * 2, 'Gidi Bet winnings');
    return finish(s, ok((win ? '🎉 ' : '😬 ') + 'The card is ' + (['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][card - 1]) + '. ' + (win ? 'You win ' + naira(stake * 2) + '!' : card === 7 ? 'A seven: the house wins.' : 'You lose ' + naira(stake) + '.'), { card: card, win: win }));
  }
  var ADOPT_FEE = 150000;
  function adoptInfo(s) {
    var why = !(s.rules >= 47) ? 'Adoption is not open in this life' : s.kids.length >= 3 ? 'You already have three children' : week(s) < s.babyPause ? 'The welfare office asks you to wait ' + (s.babyPause - week(s)) + ' more week' + (s.babyPause - week(s) === 1 ? '' : 's')
      : /^squat/.test(s.home) || !homeDef(s) ? 'You need a home of your own first (not a friend\'s sofa)' : s.pending.length ? 'Decide on the open event first' : null;
    return { fee: price(s, ADOPT_FEE), why: why, together: !!(s.partner && s.partner.stage === 'married') };
  }
  function adoptBaby(s) {
    var A = adoptInfo(s); if (A.why) return fail(A.why + '.');
    s.alerts = [];
    if (!pay(s, A.fee, 'Adoption fees and paperwork')) return fail('The fees and paperwork cost ' + naira(A.fee) + '.');
    s.kids.push({ born: day(s), school: null, nextFees: day(s) + 84, v: 30, adopted: true });
    s.babyPause = week(s) + 10; unlock(s, 'parent');
    applyFx(s, { social: 20, fun: 15, stress: 10 });
    var msg = 'Welcome home, little one! ' + (A.together ? 'You and ' + s.partner.name + ' adopted a baby.' : 'You adopted a baby on your own.') + ' Babies cost ' + naira(price(s, 4000)) + ' a week; school fees start in 12 weeks.';
    log(s, msg, 'good');
    return finish(s, ok(msg));
  }
  function recorded(code, raw, whenOver) {
    var fn = function (s) { return s.over && !whenOver ? fail('This Weekly Lagos is over. Start next week\'s, or go back to your life.') : s.japa ? fail('You have japa-ed. This life is complete: start a new one.') : raw.apply(null, arguments); };
    if (RECORDED[code]) throw new Error('Replay code used twice: ' + code);
    RECORDED[code] = { fn: fn };
    return function (s) {
      var args = Array.prototype.slice.call(arguments, 1);
      if ((s.over && !whenOver) || s.japa) return fn.apply(null, arguments); // frozen: refuse without recording
      if (s.replay && s.replay.acts.length < MAX_ACTS) s.replay.acts.push([code].concat(args));
      else if (s.replay) s.replay = null; // too long to verify; stop recording
      return fn.apply(null, arguments);
    };
  }

  var API = {
    VERSION: VERSION, LOANS: LOANS, AJO_SIZES: AJO_SIZES, ACHIEVEMENTS: ACHIEVEMENTS, NEEDS: NEEDS, DATA: D,
    newGame: newGame, availableActions: availableActions, doAction: recorded('a', doAction),
    travelOptions: travelOptions, travel: recorded('t', travel), distance: distance,
    resolveChoice: recorded('c', resolveChoice),
    jobEligibility: jobEligibility, applyJob: recorded('j', applyJob), cv: cv, quitJob: recorded('q', quitJob), promotionNeeds: promotionNeeds,
    deposit: recorded('d', deposit), withdraw: recorded('w', withdraw), joinAjo: recorded('aj', joinAjo), takeLoan: recorded('l', takeLoan), repayLoan: recorded('r', repayLoan), loanLimit: loanLimit,
    payArrears: recorded('pa', payArrears), moveHouse: recorded('m', moveHouse), moveInCost: moveInCost,
    buyBusiness: recorded('bb', buyBusiness), sellBusiness: recorded('sb', sellBusiness), visitBusinesses: recorded('vb', visitBusinesses),
    upgradeBusiness: recorded('ub', upgradeBusiness), hireManager: recorded('hm', hireManager), fireManager: recorded('fm', fireManager),
    dailyGoals: goalsView, passport: passport, kidAge: kidAge, ghana: ghana, startAbroad: startAbroad, visitBar: visitBar, studyState: studyState, lagoonShow: lagoonShow, campusWeek: campusWeek, promoQuestions: promoQuestions, promoBlock: promoBlock, promoExam: recorded('px', promoExam), qualFor: qualFor, golfOdds: golfOdds, leagueView: leagueView, stageCareer: stageCareer, stageChart: stageChart, theatreBill: theatreBill, dettyFest: dettyFest, yearFests: yearFests, golfPrize: golfPrize, cityOpen: cityOpen, visaQuote: visaQuote, applyVisa: recorded('vz', applyVisa), businessName: businessName, upgradeCost: upgradeCost, managerPay: managerPay, businessEstimate: businessEstimate,
    buyProperty: recorded('bp', buyProperty), buyCar: recorded('bc', buyCar),
    netWorth: netWorth, debts: debts, goalProgress: goalProgress, skillLevel: skillLevel, lagosXp: lagosXp, lagosLevel: lagosLevel, performance: performance,
    price: price, okadaBanned: okadaBanned, homeDef: homeDef,
    serialize: serialize, deserialize: deserialize, verifyLedger: verifyLedger,
    clockLabel: clockLabel, dateLabel: dateLabel, day: day, dow: dow, hour: hour, week: week,
    monthIndex: monthIndex, isDecember: isDecember, naira: naira, fmtMins: fmtMins, traffic: traffic,
    buyItem: recorded('bi', buyItem), installPower: recorded('pw', installPower), serviceGen: recorded('sg', serviceGen), powerInfo: powerInfo, placeItem: recorded('pi', placeItem), storeItem: recorded('si', storeItem), sellItem: recorded('xi', sellItem),
    setLook: recorded('lk', setLook), buyClothes: recorded('bc2', buyClothes), wear: recorded('wr', wear), takeOff: recorded('to', takeOff), outfitTags: outfitTags,
    buyVehicle: recorded('bv', buyVehicle), sellVehicle: recorded('xv', sellVehicle), driveVehicle: recorded('dv', driveVehicle), vehicleUpkeep: vehicleUpkeep,
    payeTax: payeTax, savingsRate: savingsRate, billRate: billRate, loanRate: loanRate,
    buyBond: recorded('tb', buyBond), bondReturn: bondReturn, bondsHeld: bondsHeld, BOND_RATE: BOND_RATE, BOND_DAYS: BOND_DAYS, BANK_RATE: BANK_RATE,
    roomSize: roomSize, fitsAt: fitsAt, statusPoints: statusPoints, furnitureSleep: furnitureSleep, furniturePower: furniturePower, furnitureGen: furnitureGen, furnitureDaily: furnitureDaily, bestCar: bestCar,
    buyPlot: recorded('bpl', buyPlot), plotCount: plotCount, plotXY: plotXY, plotTakenByNpc: plotTakenByNpc, myPlot: myPlot, ownsHome: ownsHome,
    rentBoard: recorded('rb', rentBoard), boardRent: boardRent, boardQuote: boardQuote, adSlogans: adSlogans, sloganText: sloganText, checkAd: checkAd, checkPictureAd: checkPictureAd, PIC_MAX: PIC_MAX,
    marry: recorded('mw', marry), weddingOptions: weddingOptions, rentShare: rentShare, SCHOOLS: SCHOOLS, RULES: RULES,
    wait: recorded('z', wait), replayLife: replayLife, verifyFame: verifyFame,
    buyStock: recorded('sk', buyStock), sellStock: recorded('xs', sellStock), stockPrice: stockPrice, stockHistory: stockHistory, stocksValue: stocksValue, marketOpen: marketOpen, brokerFee: brokerFee,
    hireStaff: recorded('hs', hireStaff), fireStaff: recorded('fs', fireStaff), staffRoom: staffRoom, staffPay: staffPay,
    takeTitle: recorded('ct', takeTitle), nextTitle: nextTitle, titleDef: titleDef, titledName: titledName,
    buyPhone: recorded('ph', buyPhone), brandDeal: brandDeal, followerGain: followerGain, phoneCam: phoneCam,
    openShop: recorded('os', openShop), restockShop: recorded('or', restockShop), setShopAds: recorded('oa', setShopAds), closeShop: recorded('oc', closeShop), shopPreview: shopPreview,
    buyPet: recorded('pp', buyPet), rehomePet: recorded('pr', rehomePet), joinHmo: recorded('hj', joinHmo), leaveHmo: recorded('hl', leaveHmo), hasYard: hasYard,
    buySeaPlots: recorded('sp', buySeaPlots), releaseSeaPlots: recorded('sx', releaseSeaPlots), seaCost: seaCost, rentSeaPlots: recorded('sr', rentSeaPlots), seaRentCost: seaRentCost,
    japaFly: recorded('jp', japaFly), japaBlock: japaBlock,
    haggleBuy: recorded('hg', haggleBuy), haggleAsk: haggleAsk, haggleOpen: haggleOpen,
    adoptBaby: recorded('ab', adoptBaby), shortState: shortState, placeBet: recorded('bt', placeBet), highLow: recorded('hz', highLow), betInfo: betInfo, BET_LEAGUES: BET_LEAGUES, changeGoal: recorded('cg', changeGoal), giftOut: recorded('go', giftOut), giftMax: giftMax, giftOutAny: recorded('gq', giftOutAny), giftInAny: recorded('gj', giftInAny), startCashFor: startCashFor, originText: originText, drivenVehicle: drivenVehicle, papersInfo: papersInfo, renewPapers: recorded('rp', renewPapers), moodlets: moodlets, wishesToday: wishesToday, redeemPerk: recorded('pk', redeemPerk), buyGroceries: recorded('gr', buyGroceries), cookRecipe: recorded('ck', cookRecipe), canCook: canCook, groceryShop: groceryShop, groceryPrice: groceryPrice, setDecor: recorded('dc', setDecor), decorPrice: decorPrice, life57Info: life57Info, perkOn: perkOn, giftIn: recorded('gi', giftIn), GIFT_MAX: GIFT_MAX, GIFT_DAY: GIFT_DAY, playerSocial: recorded('pz', playerSocial), PLAYER_SOCIAL: PLAYER_SOCIAL, adoptInfo: adoptInfo, nyscRegister: recorded('ny', nyscRegister), nyscCamp: recorded('nc', nyscCamp), nyscWork: recorded('np', nyscWork), nyscCDS: recorded('nd', nyscCDS), nyscInfo: nyscInfo, nyscPosting: nyscPosting, nyscRetain: recorded('nr', nyscRetain), treatMalaria: recorded('ml', treatMalaria), sickInfo: sickInfo, malariaOdds: malariaOdds, helpHomework: recorded('kh', helpHomework), kidOuting: recorded('ko', kidOuting), kidsInfo: kidsInfo, kidName: kidName, shootSkit: recorded('kt', shootSkit), goLive: recorded('gl', goLive), creatorInfo: creatorInfo, trendingTheme: trendingTheme, lagosLabels: lagosLabels, kidLabel: kidLabel,
    buildStage: recorded('bh', buildStage), buildInfo: buildInfo, interviewJob: recorded('iv', interviewJob), interviewQuestions: interviewQuestions, interviewBlock: interviewBlock, needsInterview: needsInterview,
    decRates: decRates, luxuryCar: luxuryCar, lodgingOptions: lodgingOptions, railLine: railLine, heirOffer: heirOffer, heirOffers: heirOffers, serviceCars: recorded('sv', serviceCars), serviceBlock: serviceBlock, serviceCost: serviceCost, wearInfo: wearInfo, breakdownOdds: breakdownOdds, sleepAway: recorded('ht', sleepAway),
    startMinigame: recorded('mg', startMinigame), duelResult: recorded('du', duelResult), DUEL_PRIZE: DUEL_PRIZE, twistRun: recorded('tw', twistRun), quizNight: recorded('qn', quizNight), QN_PRIZES: QN_PRIZES, TWISTS: TWISTS, twistOf: twistOf, twistSeed: twistSeed, twistPar: twistPar, TWIST_PRIZE: TWIST_PRIZE, stageShow: recorded('st', stageShow), miniStarts: miniStarts, quizShow: recorded('qz', quizShow), boleShift: recorded('bg', boleShift), hawkShift: recorded('hk', hawkShift), danceOff: recorded('df', danceOff), danfoShift: recorded('dr', danfoShift), setDanfoDriver: recorded('dd', setDanfoDriver), ownsDanfo: ownsDanfo,
    joinParty: recorded('pj', joinParty),
    hostParty: recorded('hp', hostParty), partyBlock: partyBlock,
    claimStreak: recorded('ds', claimStreak), streakInfo: streakInfo,
    claimQuest: recorded('qc', claimQuest), storyView: storyView, storyNext: recorded('sy', storyNext), securityView: securityView, trainDog: recorded('gd', trainDog), questDone: questDone, activeQuests: activeQuests,
    topUp: recorded('tu', topUp),
    radioBook: recorded('cr', radioBook), radioCost: radioCost, RADIO_MAX: RADIO_MAX,
    sendGift: recorded('gf', sendGift), openGift: recorded('gx', openGift),
    weatherOn: weatherOn, weatherNow: weatherNow, weatherForecast: weatherForecast,
    districtCity: districtCity, cityOf: cityOf, inWindow: inWindow, intercityOptions: intercityOptions, intercity: recorded('ic', intercity), flightQuote: flightQuote, flyClass: recorded('fc', flyClass), clubMember: clubMember, clubQuote: clubQuote, joinClub: recorded('jc', joinClub), clubActOptions: clubActOptions, clubAct: recorded('ca', clubAct), hpInfo: hpInfo, hpBuild: recorded('hb', hpBuild), roomIn: roomIn, roomBlock: roomBlock, roomEnter: recorded('rme', roomEnter), roomSpot: recorded('rms', roomSpot), roomLeave: recorded('rml', roomLeave), roomNightInfo: roomNightInfo, roomNight: recorded('rn', roomNight), roomHangBlock: roomHangBlock, passportInfo: passportInfo, localsInfo: localsInfo, roomFee: roomFee, roomHang: recorded('rh', roomHang), fishInfo: fishInfo, buyRod: recorded('fr', buyRod), fish: recorded('fi', fish), sellFish: recorded('fsl', sellFish), cookFish: recorded('fk', cookFish), cruiseAboard: cruiseAboard, cruiseFare: cruiseFare, cruiseBlock: cruiseBlock, cruiseBoard: recorded('cb', cruiseBoard), cruiseSpot: recorded('cs', cruiseSpot), cruiseLeave: recorded('cl', cruiseLeave), wwQuote: wwQuote, planWhiteWedding: recorded('ww', planWhiteWedding), wwDayBlock: wwDayBlock, holdWhiteWedding: recorded('wh', holdWhiteWedding), jetQuote: jetQuote, flyJet: recorded('fj', flyJet), chopperQuote: chopperQuote, chopperTo: recorded('ch', chopperTo), ownsJet: ownsJet,
    gemDayId: gemDayId, gemsFor: gemsFor, gemsFound: gemsFound, nextGemPrize: nextGemPrize, collectGem: recorded('gm', collectGem), GEM_COUNT: GEM_COUNT,
    challengeId: challengeId, challengeKind: challengeKind, challengeWeeks: challengeWeeks, challengeName: challengeName, monthChallengeId: monthChallengeId, yearChallengeId: yearChallengeId, challengeEntry: challengeEntry, keepPlaying: recorded('kg', keepPlaying, true), verifyChallenge: verifyChallenge, challengeShareText: challengeShareText, CHALLENGE_WEEKS: CHALLENGE_WEEKS,
    migrate: migrate, advise: advise, lifeSummary: lifeSummary, fameEntry: fameEntry, checkFame: checkFame, scoreOf: scoreOf, nextShiftStart: nextShiftStart, alarmMins: alarmMins, minutesUntilRent: minutesUntilRent, shareText: shareText, route: route,
    CATEGORY_NAMES: CATEGORY_NAMES, category: category, SCHEMA: SCHEMA,
    _advance: advance, _post: post
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Lasgidi = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
