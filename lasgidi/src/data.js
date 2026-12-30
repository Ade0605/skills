/* Lasgidi — game content. Pure data, no logic.
 * Money is whole naira (integers). Time is minutes. Distances are km on a
 * simplified map of Lagos (x east, y south). */
(function (root) {
  'use strict';

  var DISTRICTS = {
    ikeja:   { name: 'Ikeja',        x: 10, y: 4,  side: 'mainland', blurb: 'State capital. Computer Village, the airport and the mall.' },
    ikorodu: { name: 'Ikorodu',      x: 28, y: 3,  side: 'mainland', blurb: 'Far, cheap and growing. The ferry beats the road.' },
    oshodi:  { name: 'Oshodi',       x: 10, y: 9,  side: 'mainland', blurb: 'The interchange. Every danfo passes here eventually.' },
    mushin:  { name: 'Mushin',       x: 11, y: 13, side: 'mainland', blurb: 'Face-me-I-face-you rooms, strong buka, stronger area boys.' },
    festac:  { name: 'Festac',       x: 2,  y: 17, side: 'mainland', blurb: 'Planned estate, wide roads, quiet evenings.' },
    surulere:{ name: 'Surulere',     x: 10, y: 18, side: 'mainland', blurb: 'National Stadium, studios and every weekend owambe.' },
    yaba:    { name: 'Yaba',         x: 15, y: 15, side: 'mainland', blurb: 'UNILAG, the tech hubs and Tejuosho market.' },
    island:  { name: 'Lagos Island', x: 16, y: 22, side: 'island',   blurb: 'Balogun market, CMS, General Hospital and the jetty.' },
    ikoyi:   { name: 'Ikoyi',        x: 20, y: 21, side: 'island',   blurb: 'Old money. Quiet streets and steady light.' },
    vi:      { name: 'Victoria Island', x: 19, y: 25, side: 'island', blurb: 'Banks, towers, lounges and clubs on the Atlantic.' },
    lekki:   { name: 'Lekki',        x: 28, y: 24, side: 'island',   blurb: 'Estates, startups, the beach. Floods when it rains.' },
    ajah:    { name: 'Ajah',         x: 38, y: 25, side: 'island',   blurb: 'Island address, mainland rent, long commute.' },
    // Abuja and Port Harcourt each sit in their own map frame (km, x east, y south).
    abj_kubwa:   { city: 'abuja', name: 'Kubwa',    x: 4,  y: 2,  side: 'mainland', blurb: 'Satellite town on the expressway. Cheap rooms, long commute.' },
    abj_maitama: { city: 'abuja', name: 'Maitama',  x: 14, y: 7,  side: 'mainland', blurb: 'Embassies, big compounds and Millennium Park.' },
    abj_wuse:    { city: 'abuja', name: 'Wuse',     x: 11, y: 11, side: 'mainland', blurb: 'Wuse Market by day, Wuse 2 suya and lounges by night.' },
    abj_jabi:    { city: 'abuja', name: 'Jabi',     x: 6,  y: 11, side: 'mainland', blurb: 'The lake, the mall and the weekend crowd.' },
    abj_asokoro: { city: 'abuja', name: 'Asokoro',  x: 22, y: 11, side: 'mainland', blurb: 'In the shadow of Aso Rock. Quiet, guarded and expensive.' },
    abj_garki:   { city: 'abuja', name: 'Garki',    x: 16, y: 15, side: 'mainland', blurb: 'Ministries, the business district and Eagle Square.' },
    abj_nyanya:  { city: 'abuja', name: 'Nyanya',   x: 28, y: 16, side: 'mainland', blurb: 'Busy motor park on the Keffi road. Buses to Lagos and PH.' },
    abj_airport: { city: 'abuja', name: 'Abuja Airport', x: 8, y: 24, side: 'mainland', blurb: 'Nnamdi Azikiwe International. Flights to Lagos and PH.' },
    ph_airport:  { city: 'ph', name: 'PH Airport', x: 6,  y: 1,  side: 'mainland', blurb: 'Omagwa, far north of town. Flights to Lagos and Abuja.' },
    ph_choba:    { city: 'ph', name: 'Choba',      x: 3,  y: 6,  side: 'mainland', blurb: 'Uniport students, cheap food, the teaching hospital nearby.' },
    ph_rumuokoro:{ city: 'ph', name: 'Rumuokoro',  x: 13, y: 6,  side: 'mainland', blurb: 'The big junction and motor park. Buses to Lagos and Abuja.' },
    ph_gra:      { city: 'ph', name: 'GRA',        x: 12, y: 11, side: 'mainland', blurb: 'Garden City nightlife, malls and oil money.' },
    ph_transamadi:{ city: 'ph', name: 'Trans-Amadi', x: 21, y: 11, side: 'mainland', blurb: 'Industrial yards and oil-service companies.' },
    ph_dline:    { city: 'ph', name: 'D-Line',     x: 9,  y: 15, side: 'mainland', blurb: 'Mile 1 market and crowded streets.' },
    ph_oldgra:   { city: 'ph', name: 'Old GRA',    x: 14, y: 15, side: 'mainland', blurb: 'Old colonial streets, Isaac Boro Park, fish and bole.' },
    ph_borokiri: { city: 'ph', name: 'Borokiri',   x: 16, y: 19, side: 'mainland', blurb: 'The waterfront on the Bonny River.' },
    // Accra, Ghana (rules 22): its own frame, with the Gulf of Guinea along the south.
    acc_airport:  { city: 'accra', name: 'Airport City', x: 16, y: 6,  side: 'mainland', blurb: 'Kotoka International, glass offices and call centres.' },
    acc_legon:    { city: 'accra', name: 'Legon',        x: 21, y: 2,  side: 'mainland', blurb: 'The University of Ghana on its hill.' },
    acc_eastlegon:{ city: 'accra', name: 'East Legon',   x: 26, y: 6,  side: 'mainland', blurb: 'Gated houses, new money and quiet roads.' },
    acc_circle:   { city: 'accra', name: 'Circle',       x: 11, y: 12, side: 'mainland', blurb: 'Kwame Nkrumah Circle: trotros to everywhere, coaches to Lagos.' },
    acc_osu:      { city: 'accra', name: 'Osu',          x: 18, y: 18, side: 'mainland', blurb: 'Oxford Street: chop bars, lounges and late nights.' },
    acc_labadi:   { city: 'accra', name: 'Labadi',       x: 24, y: 20, side: 'mainland', blurb: 'La beach, drummers and horse rides on the sand.' },
    acc_central:  { city: 'accra', name: 'Accra Central', x: 11, y: 19, side: 'mainland', blurb: 'Makola Market, Independence Square and the old town.' },
    acc_jamestown:{ city: 'accra', name: 'Jamestown',    x: 7,  y: 22, side: 'mainland', blurb: 'The lighthouse, fishing canoes and boxing gyms.' },
    acc_korlebu:  { city: 'accra', name: 'Korle Bu',     x: 4,  y: 17, side: 'mainland', blurb: 'The teaching hospital by the Korle Lagoon.' },
    // Cape Coast (rules 28): Ghana's old capital on the Central Region coast. No airport: coaches and tro-tros only.
    cc_kakum:     { city: 'capecoast', name: 'Kakum',        x: 16, y: 3,  side: 'mainland', blurb: 'Rainforest and the canopy walkway, forty metres up in the trees.' },
    cc_ucc:       { city: 'capecoast', name: 'UCC',          x: 25, y: 11, side: 'mainland', blurb: 'The University of Cape Coast on its hill, and the student hostels of Amamoma.' },
    cc_town:      { city: 'capecoast', name: 'Cape Coast town', x: 15, y: 16, side: 'mainland', blurb: 'The castle, Kotokuraba Market, the lorry station and old colonial streets.' },
    cc_elmina:    { city: 'capecoast', name: 'Elmina',       x: 5,  y: 17, side: 'mainland', blurb: 'The oldest European building in sub-Saharan Africa, and a harbour full of painted canoes.' },
    // Ibadan (rules 59): the city of seven hills, two and a half hours up the expressway from Lagos. No airport here: coaches and the train.
    ib_ui:        { city: 'ibadan', name: 'UI and Agbowo', x: 7,  y: 4,  side: 'mainland', blurb: 'The University of Ibadan, the first in Nigeria, the zoo, the train station at Moniya and the student hostels of Agbowo.' },
    ib_bodija:    { city: 'ibadan', name: 'Bodija',        x: 16, y: 7,  side: 'mainland', blurb: 'Bodija Market, wide old estates and the best amala spots in the city.' },
    ib_agodi:     { city: 'ibadan', name: 'Agodi and Mokola', x: 22, y: 12, side: 'mainland', blurb: 'Agodi Gardens, the Secretariat and University College Hospital.' },
    ib_mapo:      { city: 'ibadan', name: "Mapo and Oja'ba", x: 13, y: 15, side: 'mainland', blurb: "Mapo Hall on its hill, Bower's Tower, the old Oja'ba market and brown roofs as far as you can see." },
    ib_dugbe:     { city: 'ibadan', name: 'Dugbe and Jericho', x: 6, y: 18, side: 'mainland', blurb: 'Cocoa House, the banks, the busy Dugbe market and the quiet old Jericho GRA.' },
    ib_ringroad:  { city: 'ibadan', name: 'Ring Road',     x: 14, y: 23, side: 'mainland', blurb: 'Wide roads, the stadium at Oke-Ado and the Challenge junction.' },
    ib_iwo:       { city: 'ibadan', name: 'Iwo Road',      x: 26, y: 19, side: 'mainland', blurb: 'The great interchange and motor park: buses to Lagos, Abuja and the east.' },
    // Enugu (rules 59): the Coal City, in the hills of the east, with an international airport at Emene.
    en_nsukka:    { city: 'enugu', name: 'Nsukka',         x: 15, y: 0,  side: 'mainland', blurb: 'The University of Nigeria on its hills, up the road north of the city.' },
    en_independence: { city: 'enugu', name: 'Independence Layout', x: 20, y: 7, side: 'mainland', blurb: 'Wide streets, Michael Okpara Square and Nike Lake just beyond.' },
    en_emene:     { city: 'enugu', name: 'Emene',          x: 28, y: 9,  side: 'mainland', blurb: 'Akanu Ibiam International Airport and the industrial estate.' },
    en_gra:       { city: 'enugu', name: 'GRA',            x: 13, y: 10, side: 'mainland', blurb: 'Old colonial bungalows, Government House and the teaching hospital at Park Lane.' },
    en_ngwo:      { city: 'enugu', name: 'Ngwo and Milliken Hill', x: 4, y: 10, side: 'mainland', blurb: 'The pine forest, the waterfall cave and the winding road up Milliken Hill.' },
    en_ogbete:    { city: 'enugu', name: 'Ogbete and Coal Camp', x: 10, y: 16, side: 'mainland', blurb: "Ogbete Main Market, the Holy Ghost motor park and the old coal miners' quarters." },
    en_newhaven:  { city: 'enugu', name: 'New Haven and Ogui', x: 19, y: 16, side: 'mainland', blurb: 'Shops, the stadium and the busy Ogui road.' },
    en_uwani:     { city: 'enugu', name: 'Uwani',          x: 13, y: 22, side: 'mainland', blurb: 'Family houses, churches and the Uwani market.' },
    // Calabar (rules 61): the Cross River capital between the Calabar River and the Great Kwa. An airport and coaches.
    cb_tinapa:    { city: 'calabar', name: 'Tinapa and Adiabo', x: 7, y: 3, side: 'mainland', blurb: 'The Tinapa resort, its film studio and lakes, up the Calabar River.' },
    cb_airport:   { city: 'calabar', name: 'Airport and State Housing', x: 18, y: 6, side: 'mainland', blurb: 'Margaret Ekpo International Airport and tidy housing estates under the trees.' },
    cb_akim:      { city: 'calabar', name: 'Akim and Ikot Ansa', x: 12, y: 10, side: 'mainland', blurb: 'Family compounds, the U.J. Esuene Stadium and the road north.' },
    cb_unical:    { city: 'calabar', name: 'UNICAL and Etta Agbor', x: 21, y: 13, side: 'mainland', blurb: 'The University of Calabar, its teaching hospital and student life.' },
    cb_diamond:   { city: 'calabar', name: 'Diamond Hill', x: 9, y: 16, side: 'mainland', blurb: 'The Old Residency on its hill, the drill monkey sanctuary and quiet old streets.' },
    cb_watt:      { city: 'calabar', name: 'Watt Market and Calabar South', x: 16, y: 20, side: 'mainland', blurb: 'The big Watt Market, the motor park and busy streets full of kekes.' },
    cb_marina:    { city: 'calabar', name: 'Marina and Duke Town', x: 6, y: 23, side: 'mainland', blurb: "The riverfront, the Slave History Museum, Duke Town church and Mary Slessor's grave." },
    // Kumasi (rules 25): the Garden City, the seat of the Asante kingdom.
    kum_airport:  { city: 'kumasi', name: 'Airport Roundabout', x: 22, y: 5,  side: 'mainland', blurb: 'Kumasi airport, the Prempeh I Airport road and new hotels.' },
    kum_manhyia:  { city: 'kumasi', name: 'Manhyia',      x: 14, y: 5,  side: 'mainland', blurb: 'The Asantehene\'s palace, the museum and the festival grounds.' },
    kum_bantama:  { city: 'kumasi', name: 'Bantama',      x: 5,  y: 10, side: 'mainland', blurb: 'Komfo Anokye Teaching Hospital, compound houses and the royal mausoleum.' },
    kum_kejetia:  { city: 'kumasi', name: 'Kejetia',      x: 12, y: 11, side: 'mainland', blurb: 'One of the biggest markets in West Africa and the main lorry park.' },
    kum_adum:     { city: 'kumasi', name: 'Adum',         x: 13, y: 15, side: 'mainland', blurb: 'Banks, shops, the cultural centre and the busiest streets in town.' },
    kum_knust:    { city: 'kumasi', name: 'KNUST',        x: 24, y: 13, side: 'mainland', blurb: 'The university of science and technology, its halls and Ayeduase.' },
    kum_asokwa:   { city: 'kumasi', name: 'Asokwa',       x: 18, y: 19, side: 'mainland', blurb: 'Baba Yara Stadium side: workshops, chop bars and football.' },
    kum_ahodwo:   { city: 'kumasi', name: 'Ahodwo',       x: 9,  y: 20, side: 'mainland', blurb: 'Quiet roads, big houses, hotels and the Golden Tulip roundabout.' },
    kum_bosomtwe: { city: 'kumasi', name: 'Lake Bosomtwe', x: 26, y: 23, side: 'mainland', blurb: 'A crater lake in the hills: wooden planks for boats and fishing villages.' },
    // London (rules 23): visit only, with a UK visitor visa. Its own frame, the Thames across the middle.
    ldn_heathrow:  { city: 'ldn', name: 'Heathrow',       x: 2,  y: 11, side: 'mainland', blurb: 'Terminal 5 and the long walk to passport control.' },
    ldn_wembley:   { city: 'ldn', name: 'Wembley',        x: 8,  y: 4,  side: 'mainland', blurb: 'The arch, the stadium and match-day crowds.' },
    ldn_notting:   { city: 'ldn', name: 'Notting Hill',   x: 11, y: 9,  side: 'mainland', blurb: 'Painted houses, Portobello Road and the August carnival.' },
    ldn_oxford:    { city: 'ldn', name: 'West End',       x: 16, y: 8,  side: 'mainland', blurb: 'Oxford Street shops, theatres and big prices.' },
    ldn_westminster:{ city: 'ldn', name: 'Westminster',   x: 18, y: 12, side: 'mainland', blurb: 'Big Ben, Parliament and the Palace up the Mall.' },
    ldn_southbank: { city: 'ldn', name: 'South Bank',     x: 18, y: 17, side: 'mainland', blurb: 'The London Eye, the river walk and St Thomas\' Hospital.' },
    ldn_tower:     { city: 'ldn', name: 'Tower Hill',     x: 25, y: 12, side: 'mainland', blurb: 'Tower Bridge and the old Tower over the river.' },
    // Dubai (rules 26): a visit, with a UAE tourist visa. The Gulf is to the north-west.
    dxb_marina:   { city: 'dxb', name: 'Dubai Marina', x: 3,  y: 22, side: 'mainland', blurb: 'Towers round a man-made marina, JBR beach and the walk.' },
    dxb_palm:     { city: 'dxb', name: 'The Palm',     x: 5,  y: 12, side: 'mainland', blurb: 'The palm-shaped island: villas on the fronds and a boardwalk round the crescent.' },
    dxb_jumeirah: { city: 'dxb', name: 'Jumeirah',     x: 12, y: 14, side: 'mainland', blurb: 'Kite beach, villas and the sail-shaped hotel out on its island.' },
    dxb_downtown: { city: 'dxb', name: 'Downtown',     x: 17, y: 16, side: 'mainland', blurb: 'The Burj Khalifa, the fountain and a mall the size of a town.' },
    dxb_creek:    { city: 'dxb', name: 'Bur Dubai',    x: 20, y: 7,  side: 'mainland', blurb: 'The old town on the Creek: wind towers, the textile souk and the abras.' },
    dxb_deira:    { city: 'dxb', name: 'Deira',        x: 26, y: 4,  side: 'mainland', blurb: 'The gold and spice souks, cheap hotels and a lot of Naija traders.' },
    dxb_airport:  { city: 'dxb', name: 'DXB Airport',  x: 28, y: 10, side: 'mainland', blurb: 'One of the busiest airports in the world, open all night.' },
    dxb_desert:   { city: 'dxb', name: 'The desert',   x: 24, y: 23, side: 'mainland', blurb: 'Red dunes past the last road: 4x4s, camels and a camp under the stars.' },
    ctn_airport:   { city: 'ctn', name: 'Cape Town Airport', x: 28, y: 12, side: 'mainland', blurb: 'CPT: the airport out on the Flats, twenty minutes from town without traffic.' },
    ctn_waterfront:{ city: 'ctn', name: 'V&A Waterfront', x: 14, y: 3,  side: 'mainland', blurb: 'The old harbour: shops, seals, the ferry to Robben Island and Table Mountain behind it all.' },
    ctn_citybowl:  { city: 'ctn', name: 'City Bowl',      x: 17, y: 8,  side: 'mainland', blurb: 'Long Street, the Company\'s Garden and the cableway road up the mountain.' },
    ctn_bokaap:    { city: 'ctn', name: 'Bo-Kaap',        x: 12, y: 7,  side: 'mainland', blurb: 'Bright painted houses on cobbled streets and the smell of Cape Malay curry.' },
    ctn_campsbay:  { city: 'ctn', name: 'Camps Bay',      x: 5,  y: 13, side: 'mainland', blurb: 'White sand, palm trees and the Twelve Apostles over the beach.' },
    ctn_obs:       { city: 'ctn', name: 'Observatory',    x: 22, y: 8,  side: 'mainland', blurb: 'Students, murals, cheap rooms and a few Naija kitchens.' },
    ctn_newlands:  { city: 'ctn', name: 'Newlands',       x: 17, y: 17, side: 'mainland', blurb: 'Oak trees, the rugby ground and Kirstenbosch garden on the mountain\'s back.' },
    ctn_simonstown:{ city: 'ctn', name: 'Simon\'s Town',  x: 22, y: 23, side: 'mainland', blurb: 'A navy town on False Bay with penguins on the beach.' },
    ldn_peckham:   { city: 'ldn', name: 'Peckham',        x: 22, y: 22, side: 'mainland', blurb: 'Rye Lane: Naija shops, jollof, salons and church on Sunday.' }
  };

  // Cities you can live in. Travel between them is by plane or long-distance bus.
  // Where you can japa to, once IELTS is passed and the funds are there.
  var JAPA_DESTS = {
    toronto:    { name: 'Toronto, Canada', icon: '🇨🇦', ticket: 3200000, text: 'Snow, Tim Hortons and a cousin in Brampton.' },
    london:     { name: 'London, UK', icon: '🇬🇧', ticket: 3600000, text: 'Peckham is waiting. So is the rain.' },
    houston:    { name: 'Houston, USA', icon: '🇺🇸', ticket: 4200000, text: 'Big roads, big church, big Naija community.' },
    dubai:      { name: 'Dubai, UAE', icon: '🇦🇪', ticket: 2400000, text: 'Tax-free pay and long hours.' }
  };

  // Town Hall: one question a real-world week, voted on by every player. Social only.
  // Governor race: players run with one of these slogans (no free text, so nothing needs checking).
  var GOV_MOTTOS = ['Light for every street, 24/7', 'No more go-slow on Third Mainland', 'Eko o ni baje!', 'Money speaks, but work speaks louder', 'Jobs for every graduate', 'Clean gutters, no more flood', 'Owambe every Saturday, on the state', 'Fix the roads, then we talk', 'Hustle hard, Lagos go pay', 'More BRT, less danfo wahala', 'Detty December all year', 'Island and Mainland, one Lagos'];
  var GOV_MIN_STATUS = 20;
  var TOWNHALL = [
    { q: 'Should okadas be allowed back on the bridges?', a: ['Yes, we need them', 'Only with helmets', 'No, keep the ban'] },
    { q: 'What should the next BRT line serve?', a: ['Lekki–Ajah', 'Ikorodu–Ojota', 'Badagry Road'] },
    { q: 'Monthly sanitation Saturdays: bring them back?', a: ['Yes, every month', 'Once a quarter', 'No'] },
    { q: 'Free WiFi in danfo parks?', a: ['Yes, everywhere', 'Only the big parks', 'Fix the roads first'] },
    { q: 'Which should the city fix first?', a: ['Flooding drains', 'Potholes', 'Street lights'] },
    { q: 'Should the ferries run all night?', a: ['Yes', 'Weekends only', 'No'] },
    { q: 'Detty December: should clubs close by 3am?', a: ['No, party on', '3am is fine', 'Midnight'] },
    { q: 'Where should the next big park be built?', a: ['Mainland', 'The Island', 'Lekki'] },
    { q: 'Should every market get a cooling shed?', a: ['Yes', 'Only the big ones', 'Let traders decide'] },
    { q: 'Cashless danfos: card and transfer only?', a: ['Yes', 'Both cash and card', 'Cash only'] }
  ];

  // Chieftaincy titles: an installation ceremony and a cheque for the palace.
  // Taken in order; each needs a minimum net worth. Pure status: a title earns nothing.
  var TITLES = [
    { id: 'baale',  prefix: 'Baale',  name: 'Baale of your street', icon: '🪶', cost: 2000000,   worth: 20000000,   status: 8,  text: 'The landlords\' association asks you to settle quarrels on your street.' },
    { id: 'chief',  prefix: 'Chief',  name: 'Chief',                icon: '🎖️', cost: 15000000,  worth: 150000000,  status: 18, text: 'A community title, a cap with a feather, and a seat at every owambe high table.' },
    { id: 'otunba', prefix: 'Otunba', name: 'Otunba',               icon: '👑', cost: 80000000,  worth: 800000000,  status: 40, text: 'A title from the palace. MCs announce you when you walk in.' },
    { id: 'aare',   prefix: 'Aare',   name: 'Aare',                 icon: '🦁', cost: 400000000, worth: 4000000000, status: 80, text: 'The highest title the palace gives. Everybody knows your name.' }
  ];

  // Phones: a better camera grows your following faster. status adds to your flex.
  var PHONES = {
    budget:   { name: 'Budget Android',   icon: '📱', price: 90000,   cam: 1,   status: 0 },
    mid:      { name: 'Mid-range Android', icon: '📱', price: 350000,  cam: 1.6, status: 1 },
    flagship: { name: 'Flagship Android', icon: '📲', price: 1400000, cam: 2.4, status: 3 },
    promax:   { name: '"Pro Max" phone',  icon: '📲', price: 2800000, cam: 3,   status: 6 }
  };

  // Chance of rain on a day, by month (Jan..Dec). The rainy season peaks in June
  // and July, with the "August break". Harmattan dust in December and January.
  var WEATHER_MONTHS = [0.05, 0.1, 0.25, 0.45, 0.55, 0.7, 0.7, 0.45, 0.6, 0.5, 0.2, 0.05];
  var HARMATTAN_MONTHS = { 11: 0.45, 0: 0.5, 1: 0.2 };

  // An online shop run from your phone: buy stock, pay for ads, ship by dispatch rider.
  // demand: orders a week with no ads. spoils: unsold stock is lost at the week's end.
  var SHOP_NICHES = {
    okrika: { name: 'Okrika thrift clothes', icon: '👕', unit: 'piece', cost: 1800, price: 3400, demand: 30, text: 'Bales from Yaba and Katangua, washed, ironed and posted.' },
    gadget: { name: 'Phone accessories', icon: '🔌', unit: 'item', cost: 2500, price: 4400, demand: 24, text: 'Chargers, cases and earpieces from Computer Village.' },
    wigs:   { name: 'Hair and wigs', icon: '💇🏾‍♀️', unit: 'wig', cost: 25000, price: 38000, demand: 3, text: 'Bone straight and frontals. Few orders, big tickets.' },
    chops:  { name: 'Small chops trays', icon: '🍢', unit: 'tray', cost: 6000, price: 10000, demand: 12, spoils: true, text: 'Puff-puff, samosa and spring rolls for parties. Unsold trays spoil.' }
  };
  var SHOP_ADS = {
    none:   { name: 'No ads', cost: 0, mult: 1 },
    status: { name: 'Chat-app status post', cost: 3000, mult: 1.6 },
    insta:  { name: 'Social media boost', cost: 12000, mult: 2.6 },
    influ:  { name: 'Influencer shout-out', cost: 50000, mult: 4 }
  };

  // Pets: a one-off price, then food and vet every week. Dogs need a compound.
  var PETS = {
    cat:      { name: 'Cat',                 icon: '🐈', price: 15000,  weekly: 2500,  daily: { fun: 4, stress: -2 } },
    parrot:   { name: 'African grey parrot', icon: '🦜', price: 120000, weekly: 2000,  daily: { fun: 3, social: 3 } },
    dog:      { name: 'Dog',                 icon: '🐕', price: 80000,  weekly: 6000,  daily: { fun: 5, stress: -3 }, yard: true },
    boerboel: { name: 'Boerboel guard dog',  icon: '🐕‍🦺', price: 450000, weekly: 15000, daily: { stress: -5, fun: 2 }, yard: true }
  };
  var YARD_HOMES = ['flat2', 'flat3', 'duplex', 'luxury', 'mansion'];
  // HMO health plans: a weekly premium; covers the hospital when you collapse.
  var HMO = {
    basic:   { name: 'Basic HMO',   icon: '🩺', weekly: 2000, checkup: 0.5, text: 'Hospital bills covered. Check-ups half price.' },
    premium: { name: 'Premium HMO', icon: '🏥', weekly: 7000, checkup: 0,   text: 'Bills covered, a private ward (shorter, calmer stays) and free check-ups.' }
  };

  // Live-in and daily staff. Paid every week; unpaid staff leave.
  var STAFF = {
    help:   { name: 'House help', icon: '🧹', pay: 35000, daily: { hygiene: 12, stress: -3 }, text: 'Cleans, washes and runs errands. Your home stays fresh.' },
    cook:   { name: 'Cook',       icon: '🍲', pay: 50000, daily: { hunger: 30, fun: 3 },     text: 'Breakfast is ready every morning, from the cook\'s own market run.' },
    driver: { name: 'Driver',     icon: '🧢', pay: 60000, daily: { stress: -6, energy: 4 },  needsCar: true, text: 'Drives you, so you rest in traffic instead of fighting it.' },
    guard:  { name: 'Gateman',    icon: '💂', pay: 30000, daily: { stress: -3 },             text: 'Watches the gate at night. You sleep easier.' }
  };
  // How many staff each home type has room for.
  var STAFF_ROOM = { room: 0, share: 0, selfcon: 1, miniflat: 1, flat2: 2, flat3: 2, duplex: 4, luxury: 3, mansion: 4 };

  // Parties you host at home (Saturdays). Guests spray money, but a party never pays for itself.
  var PARTIES = {
    small:  { name: 'Small chops and drinks', icon: '🥤', guests: 25,  cost: 120000,   mins: 240, fx: { social: 30, fun: 25, stress: -8 },  types: null },
    owambe: { name: 'Full owambe: DJ, jollof, canopy', icon: '🎉', guests: 120, cost: 1200000,  mins: 360, fx: { social: 50, fun: 45, stress: -12 }, types: ['flat2', 'flat3', 'duplex', 'luxury', 'mansion'] },
    grand:  { name: 'Society party: live band, MC, aso-ebi', icon: '🎷', guests: 400, cost: 12000000, mins: 420, fx: { social: 70, fun: 60, stress: -15 }, types: ['duplex', 'luxury', 'mansion'] }
  };

  // What a guest can do at another player's party. Mood only, never money.
  var PARTY_ACTS = {
    dance:     { name: 'Dance', icon: '💃', fx: { fun: 15, energy: -6 } },
    socialise: { name: 'Socialise', icon: '🥂', fx: { social: 15, stress: -3 } }
  };
  var PLANNER_FACTOR = 0.5; // an event decorator costs half the party again

  // The Lagos stock exchange. Fictional companies; prices follow a seeded random walk.
  // base: opening price in naira; drift/vol: daily; div: yearly dividend yield, paid quarterly.
  var STOCKS = {
    ekocem:  { ticker: 'EKOCEM',  name: 'Eko Cement',          icon: '🏗️', sector: 'Industrial', base: 420,  drift: 0.0009, vol: 0.012, div: 0.06 },
    naijatel:{ ticker: 'NAIJATEL',name: 'Naija Telecom',       icon: '📶', sector: 'Telecoms',   base: 210,  drift: 0.0008, vol: 0.014, div: 0.05 },
    lagoonbk:{ ticker: 'LAGOONBK',name: 'Lagoon Bank',         icon: '🏦', sector: 'Banking',    base: 38,   drift: 0.0011, vol: 0.017, div: 0.08 },
    deltaoil:{ ticker: 'DELTAOIL',name: 'Delta Oil & Gas',     icon: '🛢️', sector: 'Oil and gas',base: 1150, drift: 0.0007, vol: 0.022, div: 0.04 },
    ofada:   { ticker: 'OFADA',   name: 'Ofada Foods',         icon: '🍚', sector: 'Consumer',   base: 64,   drift: 0.0007, vol: 0.011, div: 0.05 },
    tmbrew:  { ticker: 'TMBREW',  name: 'Third Mainland Breweries', icon: '🍺', sector: 'Consumer', base: 52, drift: 0.0003, vol: 0.013, div: 0.03 },
    jollof:  { ticker: 'JOLLOFT', name: 'Jollof Tech',         icon: '💻', sector: 'Technology', base: 18,   drift: 0.0016, vol: 0.03, div: 0 },
    afrobeat:{ ticker: 'AFROMED', name: 'Afrobeat Media',      icon: '🎧', sector: 'Media',      base: 9,    drift: 0.0012, vol: 0.034, div: 0 }
  };

  // Starter quests, shown as chips on the map. check names a rule in engine questDone().
  // NYSC: places of primary assignment (PPA). pay is the PPA's own stipend per day
  // worked; the federal allowance (allawee) is paid every 4 weeks of service.
  var NYSC_PPAS = [
    { id: 'school',   name: 'Community Secondary School', icon: '🏫', district: 'ikorodu',       pay: 0,    text: 'Teach Basic Science to 60 students in one class.' },
    { id: 'hospital', name: 'General Hospital, Garki',    icon: '🏥', district: 'abj_garki',     pay: 600,  text: 'Records and outpatients. Long queues, kind nurses.' },
    { id: 'ministry', name: 'Federal Ministry, Maitama',  icon: '🏛️', district: 'abj_maitama',   pay: 400,  text: 'File movement and tea. Oga is always at a meeting.' },
    { id: 'bank',     name: 'Bank branch, VI',            icon: '🏦', district: 'vi',            pay: 1200, text: 'Sell accounts and count cash. Targets, targets.' },
    { id: 'oil',      name: 'Oil services firm',          icon: '🛢️', district: 'ph_transamadi', pay: 2000, text: 'The posting everyone prays for. Safety boots and a canteen.' },
    { id: 'tech',     name: 'Tech hub, Yaba',             icon: '💻', district: 'yaba',          pay: 1000, text: 'Help run a startup bootcamp. Free Wi-Fi, free jollof on Fridays.' }
  ];
  // Job interviews (rules 13) for the degree careers: [question, options, right answer].
  var INTERVIEWS = {
    ph_teacher: [
      ['Half the class failed the test. What do you do first?', ['Find out which topics they missed and reteach them', 'Give the same test again tomorrow', 'Report the class to the principal'], 0],
      ['A pupil is always sleeping in class. You…', ['Talk to them and their parents to find out why', 'Make them stand outside', 'Ignore it'], 0],
      ['What is a lesson note for?', ['Planning what to teach, how, and how to check they learnt it', 'Showing the inspector you came to work', 'Copying from the textbook'], 0],
      ['A parent offers you money to raise their child\'s grade. You…', ['Refuse politely and tell the head teacher', 'Take it this once', 'Ask for more'], 0],
      ['There are 60 pupils and 20 textbooks. You…', ['Group them to share, and put key notes on the board', 'Teach only those with books', 'Send the rest home'], 0],
      ['Why do continuous assessments matter?', ['They show progress during the term, not only at exams', 'They fill the report card', 'They do not matter'], 0]
    ],
    bank: [
      ['A customer wants to open an account. What do you ask for first?', ['A valid ID and BVN', 'Their salary slip', 'A reference letter from their pastor'], 0],
      ['A customer is shouting about a failed transfer. You…', ['Calm them, check the transaction and log a complaint', 'Tell them to go home and come back tomorrow', 'Call security at once'], 0],
      ['What does KYC stand for?', ['Know Your Customer', 'Keep Your Cash', 'Kindly Yield Collateral'], 0],
      ['Your target is 20 new accounts this month. Where do you start?', ['Markets and offices near the branch', 'Your family WhatsApp group only', 'Wait for walk-ins'], 0],
      ['A friend asks you to "flag" a big cash deposit as normal. You…', ['Refuse and follow the anti-money-laundering rules', 'Do it this once', 'Ask for a cut'], 0],
      ['Why do banks pay interest on savings?', ['They lend the money out at a higher rate', 'The government pays it', 'It is a gift'], 0]
    ],
    civil: [
      ['A file has sat on your desk for a week. You…', ['Process it or move it on with a note', 'Wait for the owner to "see" you', 'Put it under the pile'], 0],
      ['What is the Federal Capital Territory\'s seat of government?', ['Abuja', 'Lagos', 'Kaduna'], 0],
      ['A memo should be…', ['Short, clear and addressed to the right office', 'As long as possible', 'Written in Pidgin'], 0],
      ['A contractor offers you "something for the weekend". You…', ['Decline and report it', 'Accept, it is normal', 'Ask for more'], 0],
      ['Who signs off a new federal law?', ['The President, after the National Assembly passes it', 'The Chief Justice', 'The Inspector-General of Police'], 0],
      ['Your Oga is at a meeting and a minister calls. You…', ['Take a clear message and pass it on at once', 'Say nobody is in', 'Hang up'], 0]
    ],
    consult: [
      ['A client\'s sales fell 20%. Where do you start?', ['Ask questions and look at the data', 'Recommend a new logo', 'Blame the economy'], 0],
      ['What goes first in a client presentation?', ['The answer, then the evidence', 'Your team\'s photos', 'A long history of the company'], 0],
      ['Revenue is ₦10m and costs are ₦7m. The profit margin is…', ['30%', '70%', '3%'], 0],
      ['The deadline is tomorrow and the analysis is not done. You…', ['Tell the manager early and agree what to cut', 'Say nothing and hope', 'Copy last year\'s report'], 0],
      ['A good recommendation is…', ['Specific, costed and doable', 'Vague, so nobody can disagree', 'As many ideas as possible'], 0],
      ['Market size: Lagos has about 20m people and 1 in 10 buys your product monthly. Monthly buyers?', ['About 2 million', 'About 200,000', 'About 20 million'], 0]
    ]
  };
  // Lagos labels for kids and young people (shown in the Guide and on your profile).
  var SLANG = {
    ajebo:    ['Ajebo / Ajebutter', 'A privileged, soft kid: from "ajẹbọta", eating butter. Good schools, comfort, little hardship, and not much street sense.'],
    butty:    ['Butty', 'Short for Ajebutter: the same soft, privileged vibe.'],
    nepo:     ['NEPO baby', 'Opportunities from Mummy and Daddy\'s money, name or connections rather than their own effort.'],
    lapo:     ['LAPO baby', 'The opposite of a NEPO baby: little money and no connections (after LAPO, the microfinance bank).'],
    ajepako:  ['Ajepako', 'The opposite of Ajebo: tough, street-raised, hardened by hardship. "Kpako" means solid, rough.'],
    areaboy:  ['Area boy', 'A street hustler or tout (agbero) at motor parks and junctions. Very street-smart; may collect "ground money".'],
    jjc:      ['JJC (Johnny Just Come)', 'A newcomer who does not know the unwritten rules yet, how to move, or how not to get played.'],
    ijgb:     ['IJGB (I Just Got Back)', 'Diaspora kids home from the UK or US: a bit soft, a bit flashy, not fully tuned to Lagos yet.'],
    omoile:   ['Omo ile', '"House child": raised mostly at home, sheltered and protected by family.']
  };
  // Sports in Lagos, grouped as people talk about them. id: [name, icon, group]
  var SPORTS = {
    football: ['Football', '⚽', 'Most popular'], basketball: ['Basketball', '🏀', 'Most popular'], athletics: ['Athletics', '🏃', 'Most popular'],
    tabletennis: ['Table tennis', '🏓', 'Most popular'], tennis: ['Tennis', '🎾', 'Most popular'], handball: ['Volleyball and handball', '🏐', 'Most popular'], boxing: ['Boxing', '🥊', 'Most popular'],
    swimming: ['Swimming', '🏊', 'Widely played'], cricket: ['Cricket', '🏏', 'Widely played'], badminton: ['Badminton', '🏸', 'Widely played'], beachvolley: ['Beach volleyball', '🏖️', 'Widely played'],
    wrestling: ['Wrestling, judo and weightlifting', '🤼', 'Widely played'],
    ayo: ['Ayo olopon, ludo and draughts', '🎲', 'Traditional and local'], chess: ['Chess', '♟️', 'Traditional and local'], scrabble: ['Scrabble', '🔤', 'Traditional and local'],
    flagfootball: ['Flag football', '🏈', 'Emerging'], polo: ['Polo', '🐎', 'Emerging'], golf: ['Golf', '⛳', 'Emerging'], esports: ['E-sports', '🎮', 'Emerging'],
    snooker: ['Snooker and pool', '🎱', 'Emerging'], cycling: ['Cycling', '🚴', 'Emerging'], armwrestling: ['Arm wrestling', '💪', 'Emerging'], darts: ['Darts', '🎯', 'Emerging']
  };
  // Skit themes: one trends each week (from the seed); some land better where you film them.
  var SKIT_THEMES = {
    area:     { name: 'Area boys and agberos', icon: '🚏', at: ['oshodi', 'mushin', 'island'] },
    outside:  { name: '"Outside" culture', icon: '🕶️', at: ['vi', 'lekki', 'ikoyi'] },
    family:   { name: 'Nigerian parents and family wahala', icon: '👨‍👩‍👧', at: ['home'] },
    love:     { name: 'Relationships and talking stages', icon: '💔', at: [] },
    hustle:   { name: 'Hustle, traffic and NEPA', icon: '🚦', at: ['oshodi', 'ikeja', 'yaba'] },
    detty:    { name: 'Detty December and IJGBs', icon: '🎉', at: ['vi', 'lekki'], december: true }
  };
  // A PPA that pays a stipend can retain a corper who showed up: the career it offers.
  // Children's names come from the life's seed (display only).
  var KID_NAMES = ['Tobi', 'Ada', 'Emeka', 'Zainab', 'Tolu', 'Chioma', 'Ibrahim', 'Funmi', 'Kelechi', 'Amina', 'Seun', 'Ngozi', 'Femi', 'Hauwa', 'Obinna', 'Yetunde'];
  var NYSC_RETAIN = { bank: 'bank', oil: 'oil', tech: 'tech', ministry: 'civil' };
  // Somewhere to sleep away from home. where: which districts offer each tier.
  var LODGING = {
    ldnhotel: { name: 'London hotel room', icon: '🏨', price: 240000, sleep: 1.0, gen: false, fx: { hygiene: 30 }, where: ['ldn_heathrow', 'ldn_wembley', 'ldn_notting', 'ldn_oxford', 'ldn_westminster', 'ldn_southbank', 'ldn_tower', 'ldn_peckham'] },
    dxbhotel: { name: 'Dubai hotel room', icon: '🏨', price: 170000, sleep: 1.0, gen: false, fx: { hygiene: 30 }, where: ['dxb_marina', 'dxb_palm', 'dxb_jumeirah', 'dxb_downtown', 'dxb_creek', 'dxb_deira', 'dxb_airport'] },
    dxbhostel: { name: 'Bunk in a Deira guesthouse', icon: '🛏️', price: 40000, sleep: 0.85, gen: false, fx: { hygiene: 16, social: 4 }, where: ['dxb_deira', 'dxb_creek'] },
    ctnhotel: { name: 'Cape Town hotel room', icon: '🏨', price: 70000, sleep: 1.0, gen: false, fx: { hygiene: 30 }, where: ['ctn_airport', 'ctn_waterfront', 'ctn_citybowl', 'ctn_bokaap', 'ctn_campsbay', 'ctn_obs', 'ctn_newlands', 'ctn_simonstown'] },
    ctnbackpack: { name: 'Bunk in a Long Street backpackers', icon: '🛏️', price: 18000, sleep: 0.85, gen: false, fx: { hygiene: 16, social: 6 }, where: ['ctn_citybowl', 'ctn_obs'] },
    ldnbnb: { name: 'Room at an aunty\'s in Peckham', icon: '🛏️', price: 60000, sleep: 0.9, gen: false, fx: { hygiene: 20, social: 6 }, where: ['ldn_peckham'] },
    guest:    { name: 'Guest house',         icon: '🛏️', price: 8000,   sleep: 0.8,  where: ['ikorodu', 'mushin', 'oshodi', 'festac', 'ajah', 'abj_nyanya', 'abj_kubwa', 'ph_borokiri', 'ph_dline', 'ph_rumuokoro', 'ph_choba'] },
    hotel:    { name: 'Hotel room',          icon: '🏨', price: 35000,  sleep: 1.0,  gen: true, fx: { hygiene: 30 }, where: ['ikeja', 'surulere', 'yaba', 'island', 'ikoyi', 'vi', 'lekki', 'abj_maitama', 'abj_wuse', 'abj_jabi', 'abj_asokoro', 'abj_garki', 'abj_airport', 'ph_airport', 'ph_gra', 'ph_transamadi', 'ph_oldgra'] },
    shortlet: { name: 'Short-let apartment', icon: '🏙️', price: 90000,  sleep: 1.1,  gen: true, fx: { hygiene: 35, stress: -10 }, where: ['ikoyi', 'vi', 'lekki', 'abj_maitama', 'abj_wuse', 'abj_jabi'] },
    luxury:   { name: 'Five-star hotel',     icon: '⭐', price: 180000, sleep: 1.15, gen: true, fx: { hygiene: 40, stress: -15, hunger: 35 }, where: ['vi', 'ikoyi', 'abj_maitama', 'abj_asokoro', 'ph_gra'] }
  };
  var NYSC = { callup: 5000, allowance: 77000, campDays: 3, weeks: 12, cdsDay: 3 };

  var QUESTS = [
    { id: 'get_job',     icon: '💼', title: 'Get a job',             hint: 'Open Phone → Jobs',           reward: 3000,  go: 'jobs' },
    { id: 'first_shift', icon: '⏰', title: 'Work your first shift', hint: 'Go to work in hours',          reward: 2000,  go: 'jobs' },
    { id: 'pantry',      icon: '🛒', title: 'Stock your pantry',     hint: 'Buy foodstuff at a market',    reward: 1500,  go: 'do' },
    { id: 'gem',         icon: '💎', title: 'Daily gem hunt',        hint: 'Phone → Gems',                 reward: 2000,  go: 'gems' },
    { id: 'save_100k',   icon: '🏦', title: 'Save ₦100k in the bank', hint: 'Phone → Bank',                reward: 5000,  go: 'bank' },
    { id: 'event',       icon: '🎉', title: 'Go to a festival',      hint: 'Phone → Events',               reward: 5000,  go: 'events' },
    { id: 'sleep_oba',   icon: '👑', title: 'Sleep like Oba',        hint: 'Buy a king-size bed',          reward: 10000, go: 'home' },
    { id: 'promoted',    icon: '📈', title: 'Get promoted',          hint: 'Keep working shifts',          reward: 10000, go: 'jobs' },
    { id: 'car',         icon: '🚗', title: 'Buy your first car',    hint: 'Phone → Dealers',              reward: 15000, go: 'dealers' },
    { id: 'fly',         icon: '✈️', title: 'Visit another city',    hint: 'Phone → Travel',               reward: 10000, go: 'travel' },
    { id: 'business',    icon: '🏪', title: 'Build a business',      hint: 'Money tab → Businesses',       reward: 20000, go: 'business' },
    { id: 'shares',      icon: '📈', title: 'Buy your first shares', hint: 'Phone → Stocks',               reward: 3000,  go: 'stocks' },
    { id: 'party',       icon: '🎉', title: 'Host an owambe',        hint: 'Home tab, on a Saturday',      reward: 5000,  go: 'home' },
    { id: 'shop',        icon: '🛍️', title: 'Open an online shop',   hint: 'Phone → Shop',                 reward: 3000,  go: 'shop' },
    { id: 'creator',     icon: '📸', title: 'Reach 1,000 followers', hint: 'Shoot content, or film skits at home', reward: 5000, go: 'creator' },
    { id: 'danforun',    icon: '🚐', title: 'Drive a Danfo Run',     hint: 'Ojuelegba danfo park, Surulere', reward: 2000, go: 'map' },
    { id: 'nysc',        icon: '🎖️', title: 'Serve your fatherland', hint: 'Graduate, then Phone → NYSC', reward: 3000, go: 'nysc' }
  ];

  // Rules 69: story chapters. One storyline, "Mainland to Island", in eight chapters. Each chapter opens with a short
  // scene, sets one goal in the game, and closes with a scene and a choice. Choices set flags that later scenes and the
  // epilogue remember. Lines are [who, text]; a line may carry { if: flag } or { not: flag }. {name} is the player.
  // Everyone here is made up.
  var STORY_CAST = {
    n: { name: '', icon: '📖' },
    tunde: { name: 'Tunde', icon: '🧢', role: 'your school friend, always with a plan' },
    mama: { name: 'Mama', icon: '📞', role: 'your mother, back home' },
    kemi: { name: 'Kemi', icon: '🍲', role: 'a caterer with big dreams' },
    bisi: { name: 'Iya Bisi', icon: '🧕', role: 'the elder of your compound' },
    chief: { name: 'Chief Adebayo', icon: '🎩', role: 'a retired banker' }
  };
  var STORY = [
    { id: 'touchdown', icon: '🚌', title: 'Touchdown', check: 'job', goal: 'Get a job', hint: 'Phone → Jobs', go: 'jobs', reward: 3000,
      intro: [{ lagos: true, l: ['n', 'Oshodi, six in the morning. The bus doors hiss open and Lagos hits you all at once: horns, hawkers, a conductor shouting "Oshodi! Oshodi!"'] },
        { lagos: true, l: ['tunde', '{name}! Over here! Welcome to Lagos. You can stay my side for now, but this city waits for nobody.'] },
        { away: true, l: ['n', 'Your first morning in {city}. New streets, new prices, and a phone full of messages from home.'] },
        { away: true, l: ['tunde', '{name}! So you are in {city} now? Lagos will still be here when you are ready, and so will I.'] },
        ['tunde', 'First thing: get work. Any work. Money first, then we talk about the rest.']],
      outro: [['n', 'The offer comes through: you start tomorrow. Your phone buzzes before you can even sit down.'],
        ['tunde', 'Ehen! See you, already working! We must celebrate. Mama Put by the junction, my treat... I mean, your treat.']],
      ask: 'Tunde wants to celebrate.',
      opts: [{ t: 'Buy Tunde a plate', cost: 3000, fx: { social: 10, fun: 6 }, flag: 'generous' },
        { t: 'Save every kobo', fx: { stress: -4 }, flag: 'saver' }] },
    { id: 'alert', icon: '💸', title: 'First Alert', check: 'shifts', goal: 'Work 10 shifts', hint: 'Go to work in work hours', go: 'jobs', reward: 5000,
      intro: [['n', 'Work is work. Early buses, long days and a supervisor who never smiles.'],
        ['tunde', 'Ten shifts and you will feel like a real Lagosian. Hold body.']],
      outro: [['n', 'Ding! A credit alert. You read it twice.'],
        ['mama', '{name}, how is Lagos treating you? Your sister\'s school fees are due on Monday... I did not want to ask.']],
      ask: 'Mama needs help with school fees.',
      opts: [{ t: 'Send money home', cost: 15000, fx: { stress: -6, social: 6 }, flag: 'family' },
        { t: 'Promise to send next month', fx: { stress: 8 }, flag: 'later' }] },
    { id: 'owambe', icon: '🎉', title: 'Owambe Season', check: 'owambe', goal: 'Go to a festival or host an owambe', hint: 'Phone → Events, or the Home tab on a Saturday', go: 'events', reward: 8000,
      intro: [['tunde', 'Lagos is not only work. Owambe is where you meet people. Wear your best and come and show face.']],
      outro: [['n', 'Between the jollof and the loud music you meet Kemi. She cooked half the food at the party.'],
        ['kemi', 'I am growing my catering business. I need a bigger pot and a gas cylinder. Back me now and I will pay you back with profit, I promise.']],
      ask: 'Kemi wants a partner.',
      opts: [{ t: 'Back Kemi', cost: 20000, flag: 'kemi' },
        { t: 'Wish her well, keep your money', flag: 'nokemi' }] },
    { id: 'key', icon: '🔑', title: 'Your Own Key', check: 'key', goal: 'Rent a self-contain or better', hint: 'Home tab → Move house', go: 'home', reward: 10000,
      intro: [['tunde', 'I like having you around, but my room is too small for two people. Time to find your own place.'],
        ['n', 'House hunting in Lagos means agents, agreement fees and "the landlord lives upstairs".']],
      outro: [['bisi', 'Welcome, my child. Rules of this compound: no noise after ten, sweep your front, greet your elders.'],
        ['bisi', 'And when NEPA takes light, we share the generator. That is how we live here.']],
      ask: 'Your first night in your own place.',
      opts: [{ t: 'Housewarming for the compound', cost: 10000, fx: { social: 14, fun: 8 }, flag: 'neighbour' },
        { t: 'Quiet night, early sleep', fx: { energy: 12, stress: -6 }, flag: 'quiet' }] },
    { id: 'hustle', icon: '🏪', title: 'The Hustle', check: 'hustle', goal: 'Start a business or an online shop', hint: 'Money tab → Businesses, or Phone → Shop', go: 'business', reward: 15000,
      bonus: { flag: 'kemi', amt: 60000, memo: 'Story: Kemi pays you back' },
      intro: [['tunde', 'One salary is not enough. Everybody in Lagos has a side hustle. What is yours?']],
      outro: [{ if: 'kemi', l: ['kemi', '{name}! We got a wedding contract in Ikoyi! Here is your money back, with profit. Thank you for believing in me.'] },
        { not: 'kemi', l: ['kemi', 'I found another backer and the business is moving. No hard feelings!'] },
        ['tunde', 'Now listen. My friend has a scheme: put in money today, in thirty days it doubles. Guaranteed!']],
      ask: 'Tunde\'s "guaranteed" scheme.',
      opts: [{ t: 'Say no: it sounds like a Ponzi', fx: { stress: -3 }, flag: 'wise' },
        { t: 'Put money in', cost: 20000, flag: 'burnt' }] },
    { id: 'million', icon: '🎆', title: 'Seven Figures', check: 'million', goal: 'Have ₦1,000,000 in the bank', hint: 'Phone → Bank', go: 'bank', reward: 25000,
      intro: [{ if: 'burnt', l: ['tunde', 'About that scheme... the man has run away with everybody\'s money. I am sorry, {name}.'] },
        { if: 'wise', l: ['tunde', 'You were right about that scheme. The man has disappeared, and my own money went with him.'] },
        ['n', 'The next goal is a big one: a million naira in the bank. Not spent. Saved.']],
      outro: [['n', 'The bank app shows seven figures. You take a screenshot, just to be sure it is real.'],
        ['tunde', 'Millionaire! December is coming. Are we throwing a party or what?']],
      ask: 'A million in the bank.',
      opts: [{ t: 'Throw a street party', cost: 30000, fx: { fun: 15, social: 15 }, flag: 'party' },
        { t: 'Keep it working for you', fx: { stress: -5 }, flag: 'investor' }] },
    { id: 'bridge', icon: '🌉', title: 'Cross the Bridge', check: 'island', goal: 'Live on the Island: Lekki, Ajah, VI or Ikoyi', hint: 'Home tab → Move house', go: 'home', reward: 40000,
      intro: [['n', 'From Third Mainland Bridge, the Island glitters across the lagoon.'],
        ['tunde', 'Island life! Just do not forget us on the Mainland o.']],
      outro: [['chief', 'So you are the young person everyone talks about. I started from a room in Mushin myself.'],
        ['chief', 'I meet young people on Sundays. Come, and I will teach you what the banks do not.']],
      ask: 'Chief Adebayo offers to mentor you.',
      opts: [{ t: 'Accept the mentorship', fx: { stress: -6 }, flag: 'chief' },
        { t: 'Thank him, walk your own path', fx: { fun: 5 }, flag: 'own' }] },
    { id: 'legacy', icon: '👑', title: 'Legacy', check: 'legacy', goal: 'Own a property', hint: 'Money tab → Property', go: 'money', reward: 60000,
      intro: [{ if: 'chief', l: ['chief', 'Rent is money you never see again. Land and houses are what last.'] },
        { not: 'chief', l: ['n', 'Everyone you meet says the same thing: in Lagos, the real wealth is land.'] }],
      outro: [['n', 'You hold the papers for a place that is yours. From Oshodi bus park to this.'],
        ['tunde', '{name}, who would have believed it? You have made it.']],
      ask: 'How do you want to be remembered?',
      opts: [{ t: 'Start a scholarship back home', cost: 100000, fx: { social: 10 }, flag: 'scholar' },
        { t: 'Keep building', fx: { fun: 6 }, flag: 'empire' }] }
  ];
  // The epilogue: one line per pair of flags, in this order.
  var STORY_END = [
    ['family', 'Your sister finished school. She tells everyone her big sibling paid her fees.', 'later', 'Mama still teases you about "next month". She laughs about it now.'],
    ['kemi', 'Kemi\'s catering feeds half the weddings in Lekki. Your name is on the first pot.', 'nokemi', 'Kemi made it without you, and she still waves when you pass.'],
    ['neighbour', 'Iya Bisi still sends you a plate of ofada rice every Sunday.', 'quiet', 'Iya Bisi still says you were the quietest tenant she ever had.'],
    ['wise', 'You never fell for "double your money" again.', 'burnt', 'You learned the hard way: in Lagos, "guaranteed" is the most dangerous word.'],
    ['chief', 'Chief Adebayo\'s Sunday lessons became your own meet-ups for young people.', 'own', 'You walked your own path, and it led you here.'],
    ['scholar', 'Your scholarship has sent its first five students to university.', 'empire', 'The empire keeps growing, one property at a time.'],
    ['generous', 'And Tunde? Still your guy. He never forgot that first plate of food.', 'saver', 'And Tunde? Still your guy, and still waiting for that first plate of food.']
  ];

  var CITIES = {
    lagos: { name: 'Lagos', airport: 'ikeja', park: 'oshodi', hospital: 'island', hospitalName: 'General Hospital, Lagos Island' },
    abuja: { name: 'Abuja', airport: 'abj_airport', park: 'abj_nyanya', hospital: 'abj_garki', hospitalName: 'National Hospital, Garki' },
    ph:    { name: 'Port Harcourt', airport: 'ph_airport', park: 'ph_rumuokoro', hospital: 'ph_choba', hospitalName: 'the teaching hospital near Choba' },
    accra: { name: 'Accra', airport: 'acc_airport', park: 'acc_circle', hospital: 'acc_korlebu', hospitalName: 'Korle Bu Teaching Hospital', rules: 22, country: 'Ghana' },
    kumasi: { name: 'Kumasi', airport: 'kum_airport', park: 'kum_kejetia', hospital: 'kum_bantama', hospitalName: 'Komfo Anokye Teaching Hospital', rules: 25, country: 'Ghana' },
    dxb:   { name: 'Dubai', airport: 'dxb_airport', park: 'dxb_airport', hospital: 'dxb_downtown', hospitalName: 'Rashid Hospital', rules: 26, country: 'UAE', visit: true },
    capecoast: { name: 'Cape Coast', airport: 'cc_town', park: 'cc_town', hospital: 'cc_town', hospitalName: 'Cape Coast Teaching Hospital', rules: 28, country: 'Ghana', noAir: true },
    ibadan: { name: 'Ibadan', airport: 'ib_iwo', park: 'ib_iwo', hospital: 'ib_agodi', hospitalName: 'University College Hospital (UCH)', rules: 59, noAir: true },
    enugu: { name: 'Enugu', airport: 'en_emene', park: 'en_ogbete', hospital: 'en_gra', hospitalName: 'the teaching hospital at Park Lane', rules: 59 },
    calabar: { name: 'Calabar', airport: 'cb_airport', park: 'cb_watt', hospital: 'cb_unical', hospitalName: 'the University of Calabar Teaching Hospital', rules: 61 },
    ctn:   { name: 'Cape Town', airport: 'ctn_airport', park: 'ctn_airport', hospital: 'ctn_obs', hospitalName: 'Groote Schuur Hospital', rules: 42, country: 'South Africa', visit: true },
    ldn:   { name: 'London', airport: 'ldn_heathrow', park: 'ldn_heathrow', hospital: 'ldn_southbank', hospitalName: 'St Thomas\' Hospital', rules: 23, country: 'UK', visit: true }
  };
  // Local flavour per city (display only, never in the ledger): the money prices show in (naira per unit), what people
  // there are called, a city slogan and a few everyday words. The ledger always counts in naira.
  var LOCAL = {
    lagos: { cur: 'NGN', sym: '₦', rate: 1, person: 'Lagosian', people: 'Lagosians', slogan: 'If you can make it in Lagos, you can make it anywhere.', terms: [['Eko o ni baje', 'Lagos will not spoil'], ['How far?', 'How are you?'], ['Owambe', 'a big party'], ['Danfo', 'the yellow bus'], ['Japa', 'to move abroad']] },
    abuja: { cur: 'NGN', sym: '₦', rate: 1, person: 'Abuja resident', people: 'Abuja residents', slogan: 'Centre of Unity.', terms: [['Area 1 to Wuse', 'the everyday commute'], ['Suya spot', 'where the night starts'], ['Maitama money', 'old, quiet money']] },
    ph: { cur: 'NGN', sym: '₦', rate: 1, person: 'Port Harcourter', people: 'Port Harcourters', slogan: 'The Garden City.', terms: [['Ah ahn!', 'surprise'], ['Garri and owo soup', 'a Rivers favourite'], ['Oil city', 'what everyone calls PH']] },
    accra: { cur: 'GHS', sym: '₵', rate: 130, person: 'Accraite', people: 'Accraites', slogan: 'Akwaaba: you are welcome.', terms: [['Akwaaba', 'welcome'], ['Chale', 'friend'], ['Trotro', 'the minibus'], ['Charley, how be?', 'how are you?'], ['Me da wo ase', 'thank you']] },
    kumasi: { cur: 'GHS', sym: '₵', rate: 130, person: 'Kumasian', people: 'Kumasians', slogan: 'The Garden City of West Africa.', terms: [['Akwaaba', 'welcome'], ['Ete sen?', 'how are you?'], ['Kejetia', 'the great market'], ['Fufu', 'the city\'s pride']] },
    capecoast: { cur: 'GHS', sym: '₵', rate: 130, person: 'Cape Coaster', people: 'Cape Coasters', slogan: 'Oguaa: where history meets the sea.', terms: [['Oguaa', 'the old name for Cape Coast'], ['Fetu Afahye', 'the town festival'], ['Akwaaba', 'welcome']] },
    ibadan: { cur: 'NGN', sym: '₦', rate: 1, person: 'Ibadan person', people: 'Ibadan people', slogan: 'Ibadan: the city of seven hills.', terms: [['Ẹ ṣé', 'thank you'], ['Ẹ kú iṣẹ́', 'well done at work'], ['Amala, gbegiri and ewedu', 'the Ibadan plate'], ['Ilu Oluyole', 'Ibadan, the land of Oluyole']] },
    enugu: { cur: 'NGN', sym: '₦', rate: 1, person: 'Enugu resident', people: 'Enugu residents', slogan: 'The Coal City.', terms: [['Kedu?', 'how are you?'], ['Daalụ', 'thank you'], ['Nwanne', 'my brother, my sister'], ['Abacha and ugba', 'the African salad'], ['Coal City', 'Enugu, named for its coal mines']] },
    calabar: { cur: 'NGN', sym: '₦', rate: 1, person: 'Calabarian', people: 'Calabarians', slogan: "Calabar: the people's paradise.", terms: [['Abadie?', 'how are you? (Efik)'], ['Sosongo', 'thank you'], ['Edikang ikong', 'the vegetable soup of kings'], ['Afang', 'a soup of afang leaves and waterleaf'], ['Canaan City', 'what some call Calabar']] },
    ldn: { cur: 'GBP', sym: '£', rate: 2000, dp: 2, person: 'Londoner', people: 'Londoners', slogan: 'Keep calm and carry on.', terms: [['Cheers', 'thanks'], ['Innit', 'isn\'t it'], ['The Tube', 'the Underground'], ['Fancy a cuppa?', 'tea?'], ['Mind the gap', 'step carefully']] },
    dxb: { cur: 'AED', sym: 'AED ', rate: 420, dp: 2, person: 'Dubai resident', people: 'Dubai residents', slogan: 'Where the future lives.', terms: [['Marhaba', 'hello'], ['Yalla', 'let\'s go'], ['Shukran', 'thank you'], ['Inshallah', 'God willing'], ['Habibi', 'my friend']] },
    ctn: { cur: 'ZAR', sym: 'R', rate: 85, dp: 2, person: 'Capetonian', people: 'Capetonians', slogan: 'The Mother City.', terms: [['Howzit', 'hello, how are you?'], ['Lekker', 'great'], ['Braai', 'a barbecue'], ['Now now', 'soon'], ['Eish', 'oh no']] }
  };
  var USD_RATE = 1550; // naira per US dollar, for the "≈ $" setting
  // Airport departures: cabin classes (fare multiples and how you arrive), city codes, jets, charters, choppers.
  var CABINS = {
    economy: { name: 'Economy', icon: '💺', mult: 1, perk: 'Your seat, a drink and a small chops pack', fx: { energy: -10, stress: 4 } },
    premium: { name: 'Premium Economy', icon: '🛋️', mult: 1.8, perk: 'More legroom, priority boarding and a hot meal', fx: { energy: -6, stress: 1, hunger: 15 } },
    business: { name: 'Business', icon: '🥂', mult: 4, perk: 'The lounge, a flat seat and a proper meal', fx: { energy: -2, stress: -6, hunger: 30, fun: 4 } },
    first: { name: 'First Class', icon: '👑', mult: 9, perk: 'A private suite, champagne and a chauffeur at the other end', fx: { energy: 6, stress: -12, hunger: 35, fun: 8 } }
  };
  // Members-only waterfront clubs. Get in by net worth or by a member vouching for you, then pay by the week.
  var CLUBS = {
    tidewater: { name: 'Tidewater House', icon: '🍕', district: 'ikoyi', place: 'club_tidewater', where: 'Ademola Street, Ikoyi', join: 1500000, weekly: 250000, minWorth: 150000000, referStatus: 40, referCharisma: 3,
      text: 'Members only, on the water off Ademola Street. House music, wood-fired pizza, boats tying up at the jetty, and the pregame before the clubs.',
      acts: [
        { id: 'pregame', label: 'Pregame: house music and wood-fired pizza', mins: 120, cost: 35000, fx: { fun: 35, social: 25, hunger: 40, stress: -10 }, when: { from: 17, to: 23 } },
        { id: 'jetty', label: 'Sundowners as the boats tie up at the jetty', mins: 90, cost: 25000, fx: { fun: 25, social: 18, stress: -14 }, when: { from: 16, to: 20 } },
        { id: 'sunday', label: 'Sunday day party on the deck', mins: 240, cost: 60000, fx: { fun: 50, social: 35, energy: -18 }, when: { days: [6], from: 13, to: 21 } }
      ] },
    jetski: { name: 'Five Cowries Jet Ski Club', icon: '🌊', district: 'ikoyi', place: 'club_jetski', where: 'Ikoyi lagoon front', join: 800000, weekly: 150000, minWorth: 80000000, referStatus: 30, referCharisma: 3,
      text: 'A members\' pontoon on the lagoon. Club skis, a safety boat and a bar for after.',
      acts: [
        { id: 'ride', label: 'Take a club jet ski out on the lagoon', mins: 60, cost: 40000, fx: { fun: 40, stress: -12, energy: -10 }, xp: { fitness: 1 }, when: { from: 8, to: 18 } },
        { id: 'race', label: 'Saturday jet ski race night', mins: 150, cost: 70000, fx: { fun: 55, social: 25, energy: -18 }, when: { days: [5], from: 16, to: 21 } }
      ] },
    yacht: { name: 'Atlantic Marina Yacht Club', icon: '🛥️', district: 'vi', place: 'club_yacht', where: 'Eko Atlantic marina', join: 5000000, weekly: 600000, minWorth: 500000000, referStatus: 70, referCharisma: 4,
      text: 'Berths, a clubhouse and a sea wall view. Charter a member\'s yacht or crew in the regatta.',
      acts: [
        { id: 'cruise', label: 'Sunset cruise along the sea wall', mins: 180, cost: 150000, fx: { fun: 45, social: 25, stress: -20 }, when: { from: 16, to: 20 } },
        { id: 'day', label: 'Yacht day out to the Lekki coast', mins: 360, cost: 400000, fx: { fun: 70, social: 35, stress: -30, energy: -15 }, when: { from: 9, to: 12 } },
        { id: 'regatta', label: 'Crew in the weekend regatta', mins: 240, cost: 120000, fx: { fun: 55, social: 30, energy: -20 }, xp: { fitness: 1 }, when: { days: [5, 6], from: 9, to: 14 } }
      ] },
    // Rules 19: the Ikoyi Golf Club. The Saturday Club Cup is six holes played shot by shot (events); the prizes are big
    // for one morning but small next to the ₦1bn net worth it takes to get through the gate, and only once a week.
    golf: { name: 'Ikoyi Golf Club', icon: '⛳', district: 'ikoyi', place: 'golf_ikoyi', where: 'Ikoyi', join: 10000000, weekly: 1000000, minWorth: 1000000000, referStatus: 90, referCharisma: 6, rules: 19,
      text: 'Members only: a net worth of ₦1bn gets you through the gate. Six championship holes, single malts, quiet deals, and the ₦1bn bottle.',
      acts: [
        { id: 'play', label: 'Play a round', mins: 240, cost: 150000, fx: { fun: 40, stress: -25, energy: -20 }, xp: { fitness: 1 }, when: { from: 6, to: 17 } },
        { id: 'lesson', label: 'Lesson with the Club Pro', mins: 60, cost: 80000, fx: { energy: -6 }, xp: { fitness: 1 }, golf: 'lesson', when: { from: 7, to: 17 } },
        { id: 'malt', label: 'Single malt at the clubhouse', mins: 30, cost: 60000, fx: { fun: 8, stress: -6 }, when: { from: 12, to: 23 } },
        { id: 'round', label: 'Buy the members a round', mins: 30, cost: 400000, fx: { social: 30, fun: 10 }, when: { from: 12, to: 23 } },
        { id: 'gist', label: 'Quiet gist with old money', mins: 60, fx: { social: 18, stress: -4 }, xp: { charisma: 1 }, when: { from: 10, to: 22 } },
        { id: 'deals', label: 'Talk billion-naira deals on the terrace', mins: 120, fx: { social: 15, stress: 6 }, xp: { charisma: 1 }, when: { from: 10, to: 20 } },
        { id: 'champagne', label: 'Vintage champagne on the terrace', mins: 60, cost: 900000, fx: { fun: 25, social: 20 }, when: { from: 16, to: 23 } },
        { id: 'diamond', label: 'Order the ₦1bn diamond bottle', mins: 60, cost: 1000000000, fx: { fun: 100, social: 100 }, when: { from: 19, to: 24 } },
        { id: 'cup', label: 'Enter the Saturday Club Cup (6 holes)', mins: 30, cost: 1000000, golf: 'cup', when: { days: [5], from: 7, to: 12 } }
      ] },
    // Rules 19: the same members' course in Abuja, on the Maitama hills. One Club Cup a week across both clubs.
    abjgolf: { name: 'Abuja Hills Golf Club', icon: '⛳', district: 'abj_maitama', place: 'golf_abuja', where: 'Maitama, Abuja', join: 10000000, weekly: 1000000, minWorth: 1000000000, referStatus: 90, referCharisma: 6, rules: 19,
      text: 'Members only: a net worth of ₦1bn gets you through the gate. Six holes under the hills, single malts, quiet deals with the capital\'s old money.', acts: null },
    powerboat: { name: 'Harbour Powerboat Club', icon: '🚤', district: 'vi', place: 'club_powerboat', where: 'Eko Atlantic harbour', join: 3000000, weekly: 400000, minWorth: 300000000, referStatus: 55, referCharisma: 4,
      text: 'Race-tuned powerboats, a pit lane on the water and a timing board in the bar.',
      acts: [
        { id: 'laps', label: 'Timed laps in a club powerboat', mins: 90, cost: 120000, fx: { fun: 50, stress: -10, energy: -12 }, when: { from: 9, to: 17 } },
        { id: 'raceday', label: 'Race day: watch from the pit pontoon', mins: 240, cost: 80000, fx: { fun: 45, social: 30, energy: -10 }, when: { days: [5, 6], from: 11, to: 18 } }
      ] }
  };
  CLUBS.abjgolf.acts = CLUBS.golf.acts.map(function (a) { return JSON.parse(JSON.stringify(a)); });
  var CITY_CODES = { lagos: 'LOS', abuja: 'ABV', ph: 'PHC', enugu: 'ENU', calabar: 'CBQ', accra: 'ACC', kumasi: 'KMS', ldn: 'LHR', dxb: 'DXB', ctn: 'CPT' };
  // London (rules 23): prices are written in pounds and kept in naira at a fixed £1 = ₦2,000; the visa is a fee plus proof of funds.
  function gbp(p) { return Math.round(p * 2000); }
  var UK_VISA = { fee: 250000, funds: 3000000, wait: 5, days: 28, fare: 1200000, mins: 390 };
  // Rules 26: a visa per visit-only city. The UAE tourist visa: a smaller fee, a shorter wait, 30 days.
  var UAE_VISA = { name: 'UAE tourist visa', fee: 160000, funds: 1500000, wait: 3, days: 30, fare: 850000, mins: 375 };
  // Rules 42: Cape Town, with a South African visitor visa.
  var SA_VISA = { name: 'South African visitor visa', fee: 120000, funds: 1200000, wait: 4, days: 30, fare: 700000, mins: 360 };
  var VISAS = { ldn: Object.assign({ name: 'UK visitor visa' }, UK_VISA), dxb: UAE_VISA, ctn: SA_VISA };
  function aed(p) { return Math.round(p * 420); } // a fixed ₦420 to the dirham
  function zar(p) { return Math.round(p * 85); } // a fixed ₦85 to the rand
  var AIR = { rushFrom: 6, rushTo: 9, rush: 1.5, insure: 0.06, lostBag: 25000, lostOdds: 0.08, jetFuel: 5000000, charter: 12000000, chopperCity: 1500000, chopperIntercity: 4000000 };
  // Flight and bus times (minutes) and base fares between cities.
  var INTERCITY = {
    flight: { name: 'Flight', mins: 180, fare: 150000 },
    bus:    { name: 'Long-distance bus', fare: 30000, mins: { 'lagos-abuja': 720, 'abuja-lagos': 720, 'lagos-ph': 660, 'ph-lagos': 660, 'abuja-ph': 690, 'ph-abuja': 690, 'lagos-accra': 720, 'accra-lagos': 720, 'abuja-accra': 1200, 'accra-abuja': 1200, 'ph-accra': 1140, 'accra-ph': 1140, 'accra-kumasi': 300, 'kumasi-accra': 300, 'lagos-kumasi': 960, 'kumasi-lagos': 960, 'abuja-kumasi': 1380, 'kumasi-abuja': 1380, 'ph-kumasi': 1320, 'kumasi-ph': 1320, 'accra-capecoast': 180, 'capecoast-accra': 180, 'kumasi-capecoast': 240, 'capecoast-kumasi': 240, 'lagos-capecoast': 900, 'capecoast-lagos': 900, 'abuja-capecoast': 1380, 'capecoast-abuja': 1380, 'ph-capecoast': 1320, 'capecoast-ph': 1320, 'lagos-ibadan': 150, 'ibadan-lagos': 150, 'abuja-ibadan': 600, 'ibadan-abuja': 600, 'ph-ibadan': 600, 'ibadan-ph': 600, 'accra-ibadan': 840, 'ibadan-accra': 840, 'kumasi-ibadan': 1080, 'ibadan-kumasi': 1080, 'capecoast-ibadan': 1020, 'ibadan-capecoast': 1020, 'lagos-enugu': 600, 'enugu-lagos': 600, 'abuja-enugu': 360, 'enugu-abuja': 360, 'ph-enugu': 270, 'enugu-ph': 270, 'accra-enugu': 1260, 'enugu-accra': 1260, 'kumasi-enugu': 1500, 'enugu-kumasi': 1500, 'capecoast-enugu': 1440, 'enugu-capecoast': 1440, 'ibadan-enugu': 480, 'enugu-ibadan': 480, 'lagos-calabar': 900, 'calabar-lagos': 900, 'abuja-calabar': 720, 'calabar-abuja': 720, 'ph-calabar': 300, 'calabar-ph': 300, 'accra-calabar': 1500, 'calabar-accra': 1500, 'kumasi-calabar': 1740, 'calabar-kumasi': 1740, 'capecoast-calabar': 1680, 'calabar-capecoast': 1680, 'ibadan-calabar': 900, 'calabar-ibadan': 900, 'enugu-calabar': 360, 'calabar-enugu': 360 } }
  };

  // Drawn on the map only; travel uses straight-line distance x 1.3.
  var ROADS = [
    ['ikeja', 'oshodi'], ['oshodi', 'mushin'], ['mushin', 'surulere'], ['mushin', 'yaba'],
    ['surulere', 'island'], // Eko Bridge (drawn only: travel uses straight lines)
    ['surulere', 'festac'], ['surulere', 'yaba'], ['yaba', 'island'], ['ikeja', 'ikorodu'],
    ['oshodi', 'festac'], ['island', 'ikoyi'], ['ikoyi', 'vi'], ['island', 'vi'],
    ['ikoyi', 'lekki'], ['vi', 'lekki'], ['lekki', 'ajah'], ['ikorodu', 'yaba'],
    ['abj_kubwa', 'abj_maitama'], ['abj_maitama', 'abj_wuse'], ['abj_wuse', 'abj_jabi'], ['abj_wuse', 'abj_garki'], ['abj_maitama', 'abj_asokoro'],
    ['abj_asokoro', 'abj_garki'], ['abj_asokoro', 'abj_nyanya'], ['abj_garki', 'abj_airport'], ['abj_jabi', 'abj_airport'], ['abj_kubwa', 'abj_jabi'],
    ['ph_airport', 'ph_choba'], ['ph_airport', 'ph_rumuokoro'], ['ph_choba', 'ph_rumuokoro'], ['ph_rumuokoro', 'ph_gra'], ['ph_gra', 'ph_dline'],
    ['ph_gra', 'ph_transamadi'], ['ph_dline', 'ph_oldgra'], ['ph_oldgra', 'ph_borokiri'], ['ph_transamadi', 'ph_oldgra'], ['ph_gra', 'ph_oldgra'],
    ['acc_airport', 'acc_legon'], ['acc_legon', 'acc_eastlegon'], ['acc_airport', 'acc_eastlegon'], ['acc_airport', 'acc_circle'], ['acc_circle', 'acc_central'], ['acc_circle', 'acc_osu'],
    ['acc_osu', 'acc_labadi'], ['acc_osu', 'acc_central'], ['acc_central', 'acc_jamestown'], ['acc_central', 'acc_korlebu'], ['acc_korlebu', 'acc_jamestown'], ['acc_eastlegon', 'acc_labadi'],
    ['cc_kakum', 'cc_town'], ['cc_kakum', 'cc_ucc'], ['cc_ucc', 'cc_town'], ['cc_town', 'cc_elmina'],
    ['ib_ui', 'ib_bodija'], ['ib_bodija', 'ib_agodi'], ['ib_bodija', 'ib_mapo'], ['ib_agodi', 'ib_mapo'], ['ib_agodi', 'ib_iwo'], ['ib_mapo', 'ib_dugbe'], ['ib_mapo', 'ib_ringroad'], ['ib_dugbe', 'ib_ringroad'], ['ib_ringroad', 'ib_iwo'],
    ['en_nsukka', 'en_independence'], ['en_independence', 'en_emene'], ['en_independence', 'en_gra'], ['en_gra', 'en_ngwo'], ['en_gra', 'en_ogbete'], ['en_ogbete', 'en_newhaven'], ['en_newhaven', 'en_independence'], ['en_ogbete', 'en_uwani'], ['en_newhaven', 'en_uwani'],
    ['cb_tinapa', 'cb_akim'], ['cb_akim', 'cb_airport'], ['cb_airport', 'cb_unical'], ['cb_akim', 'cb_diamond'], ['cb_unical', 'cb_watt'], ['cb_diamond', 'cb_watt'], ['cb_diamond', 'cb_marina'], ['cb_watt', 'cb_marina'],
    ['kum_airport', 'kum_manhyia'], ['kum_airport', 'kum_knust'], ['kum_manhyia', 'kum_kejetia'], ['kum_bantama', 'kum_kejetia'], ['kum_kejetia', 'kum_adum'], ['kum_kejetia', 'kum_knust'],
    ['kum_adum', 'kum_asokwa'], ['kum_adum', 'kum_ahodwo'], ['kum_bantama', 'kum_ahodwo'], ['kum_knust', 'kum_asokwa'], ['kum_asokwa', 'kum_bosomtwe'],
    ['dxb_marina', 'dxb_palm'], ['dxb_marina', 'dxb_jumeirah'], ['dxb_palm', 'dxb_jumeirah'], ['dxb_jumeirah', 'dxb_downtown'], ['dxb_downtown', 'dxb_creek'], ['dxb_creek', 'dxb_deira'],
    ['ctn_waterfront', 'ctn_bokaap'], ['ctn_waterfront', 'ctn_citybowl'], ['ctn_bokaap', 'ctn_citybowl'], ['ctn_bokaap', 'ctn_campsbay'], ['ctn_citybowl', 'ctn_campsbay'], ['ctn_citybowl', 'ctn_obs'],
    ['ctn_obs', 'ctn_airport'], ['ctn_obs', 'ctn_newlands'], ['ctn_newlands', 'ctn_simonstown'], ['ctn_newlands', 'ctn_airport'], ['ctn_campsbay', 'ctn_newlands'],
    ['dxb_deira', 'dxb_airport'], ['dxb_downtown', 'dxb_airport'], ['dxb_downtown', 'dxb_desert'], ['dxb_airport', 'dxb_desert'], ['dxb_marina', 'dxb_desert'],
    ['ldn_heathrow', 'ldn_wembley'], ['ldn_heathrow', 'ldn_notting'], ['ldn_wembley', 'ldn_notting'], ['ldn_notting', 'ldn_oxford'], ['ldn_oxford', 'ldn_westminster'], ['ldn_westminster', 'ldn_southbank'], ['ldn_westminster', 'ldn_tower'], ['ldn_southbank', 'ldn_peckham'], ['ldn_tower', 'ldn_peckham']
  ];
  var FERRY_STOPS = ['ikorodu', 'island', 'ikoyi', 'lekki'];
  var BRT_STOPS = ['ikorodu', 'ikeja', 'oshodi', 'yaba', 'island'];
  // Lagos rail: the Blue Line (Marina to Mile 2) and the Red Line (Ikeja to Oyingbo).
  // You ride within one line; trains run 06:00 to 21:00 at a flat fare.
  var RAIL_LINES = {
    blue: { name: 'Blue Line', color: '#2f6fa0', stops: ['island', 'surulere', 'festac'] },
    red:  { name: 'Red Line',  color: '#c0392b', stops: ['ikeja', 'oshodi', 'mushin', 'yaba'] },
    // Rules 26: the London Underground (and the Overground to Peckham). A flat fare; it runs until midnight.
    piccadilly: { name: 'Piccadilly line', color: '#003688', stops: ['ldn_heathrow', 'ldn_notting', 'ldn_oxford'], rules: 26, fare: 5600, hours: [5, 24] },
    central:    { name: 'Central line', color: '#dc241f', stops: ['ldn_notting', 'ldn_oxford', 'ldn_tower'], rules: 26, fare: 5600, hours: [5, 24] },
    jubilee:    { name: 'Jubilee line', color: '#868f98', stops: ['ldn_wembley', 'ldn_westminster', 'ldn_southbank', 'ldn_tower'], rules: 26, fare: 5600, hours: [5, 24] },
    bakerloo:   { name: 'Bakerloo line', color: '#b36305', stops: ['ldn_oxford', 'ldn_westminster', 'ldn_southbank'], rules: 26, fare: 5600, hours: [5, 24] },
    overground: { name: 'Overground', color: '#ee7c0e', stops: ['ldn_southbank', 'ldn_peckham'], rules: 26, fare: 5600, hours: [5, 24] }
  };
  // 2022 commercial okada ban LGAs, mapped onto our districts.
  var OKADA_BAN = ['ikeja', 'surulere', 'yaba', 'island', 'ikoyi', 'vi', 'lekki'];

  var MODES = {
    trek:  { name: 'Trek',  speed: 5,  wait: 0,  perKm: 0,   min: 0,    maxKm: 45, road: false, energyPerKm: 4 },
    keke:  { name: 'Keke',  speed: 20, wait: 5,  perKm: 90,  min: 200,  maxKm: 8,  road: true,  noBridge: true },
    okada: { name: 'Okada', speed: 30, wait: 3,  perKm: 150, min: 300,  maxKm: 20, road: true,  weave: 0.35 },
    danfo: { name: 'Danfo', speed: 26, wait: 10, perKm: 60,  min: 300,  maxKm: 99, road: true,  stress: 6 },
    brt:   { name: 'BRT',   speed: 30, wait: 15, perKm: 40,  min: 400,  maxKm: 99, road: true,  weave: 0.3, stops: 'brt' },
    ferry: { name: 'Ferry', speed: 24, wait: 20, perKm: 0,   min: 1500, maxKm: 99, road: false, stops: 'ferry' },
    cab:   { name: 'Cab',   speed: 32, wait: 8,  perKm: 350, min: 1500, maxKm: 99, road: true },
    car:   { name: 'Own car', speed: 32, wait: 0, perKm: 120, min: 0,   maxKm: 99, road: true, needsCar: true },
    boat:  { name: 'Own boat', speed: 45, wait: 5, perKm: 600, min: 0, maxKm: 99, road: false, stops: 'ferry', needsKind: 'boat' },
    rail:  { name: 'Train', speed: 45, wait: 12, perKm: 0, min: 750, maxKm: 99, road: false, stops: 'rail', flat: true },
    heli:  { name: 'Helicopter', speed: 200, wait: 15, perKm: 0, min: 250000, maxKm: 99, road: false, needsKind: 'heli' }
  };

  // Weekly rent. Move-in costs 4 weeks upfront + 10% agent fee (Lagos style).
  // Weekly rent. Move-in costs 4 weeks upfront + 10% agent fee (Lagos style).
  // type and x/y place each home's estate on the map. Only homes added in
  // later versions carry a daily perk, so older lives replay unchanged.
  var HOME_TYPES = {
    room:     { name: 'Single room' },
    share:    { name: 'Flat share' },
    selfcon:  { name: 'Self-contained' },
    miniflat: { name: 'Mini flat' },
    flat2:    { name: '2-bedroom flat' },
    flat3:    { name: '3-bedroom flat' },
    duplex:   { name: 'Duplex' },
    luxury:   { name: 'Luxury apartment' },
    mansion:  { name: 'Mansion' }
  };
  var HOMES = {
    squat:    { name: "Squatting with a friend", district: 'mushin', rent: 0, power: 0.3, sleep: 0.6, hidden: true, type: 'room' },
    // Rules 45: when you are evicted outside Lagos you sleep on a friend's sofa in your own city, not in Mushin.
    squat_abuja: { name: "On a friend's sofa, Nyanya", district: 'abj_nyanya', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_ph: { name: "On a friend's sofa, Rumuokoro", district: 'ph_rumuokoro', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_accra: { name: "On a friend's sofa, Jamestown", district: 'acc_jamestown', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_kumasi: { name: "On a friend's sofa, Bantama", district: 'kum_bantama', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_capecoast: { name: "On a friend's sofa, Cape Coast", district: 'cc_town', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_ibadan: { name: "On a friend's sofa, Agbowo", district: 'ib_ui', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_enugu: { name: "On a friend's sofa, Uwani", district: 'en_uwani', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_calabar: { name: "On a friend's sofa, Calabar South", district: 'cb_watt', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_ldn: { name: "On a friend's sofa, Peckham", district: 'ldn_peckham', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_dxb: { name: "On a friend's sofa, Deira", district: 'dxb_deira', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    squat_ctn: { name: "On a friend's sofa, Observatory", district: 'ctn_obs', rent: 0, power: 0.5, sleep: 0.6, hidden: true, type: 'room', rules: 45 },
    ikorodu_room: { name: 'Room in Ikorodu', district: 'ikorodu', rent: 2000, power: 0.4, sleep: 0.85, type: 'room', x: 29.6, y: 2.4 },
    mushin_room:  { name: 'Face-me-I-face-you, Mushin', district: 'mushin', rent: 2500, power: 0.35, sleep: 0.8, type: 'room', x: 12.4, y: 12.9, perk: 'One room off a shared corridor. Shared toilet, shared kitchen, shared everything.' },
    festac_room:  { name: 'Single room, Festac', district: 'festac', rent: 3000, power: 0.5, sleep: 0.85, type: 'room', x: 2.2, y: 18.4 },
    suru_share:   { name: 'Flat-share room, Surulere', district: 'surulere', rent: 4000, power: 0.5, sleep: 0.85, type: 'share', x: 11.0, y: 17.0, daily: { social: 6 }, perk: 'Housemates: a little social life every day.' },
    yaba_share:   { name: 'Flat-share room, Yaba', district: 'yaba', rent: 4500, power: 0.5, sleep: 0.85, type: 'share', x: 15.0, y: 16.6, daily: { social: 6 }, perk: 'Housemates from UNILAG and the tech hubs: a little social life every day.' },
    suru_selfcon: { name: 'Self-con, Surulere', district: 'surulere', rent: 6000, power: 0.5, sleep: 0.9, type: 'selfcon', x: 8.8, y: 17.4 },
    yaba_selfcon: { name: 'Self-con, Yaba', district: 'yaba', rent: 7000, power: 0.5, sleep: 0.9, type: 'selfcon', x: 13.9, y: 16.3 },
    ikeja_selfcon:{ name: 'Self-con, Ikeja', district: 'ikeja', rent: 8000, power: 0.6, sleep: 0.9, type: 'selfcon', x: 12.0, y: 5.2 },
    festac_flat:  { name: 'Mini-flat, Festac', district: 'festac', rent: 9000, power: 0.55, sleep: 0.95, type: 'miniflat', x: 1.2, y: 16.0 },
    suru_flat:    { name: 'Mini-flat, Surulere', district: 'surulere', rent: 12000, power: 0.55, sleep: 0.95, type: 'miniflat', x: 8.6, y: 19.2 },
    ajah_2bed:    { name: '2-bed, Ajah', district: 'ajah', rent: 18000, power: 0.6, sleep: 1, type: 'flat2', x: 37.6, y: 25.6 },
    yaba_2bed:    { name: '2-bed flat, Yaba', district: 'yaba', rent: 20000, power: 0.6, sleep: 1, type: 'flat2', x: 13.6, y: 14.6 },
    ikeja_gra:    { name: '3-bed flat, Ikeja GRA', district: 'ikeja', rent: 30000, power: 0.75, sleep: 1.05, type: 'flat3', x: 8.4, y: 4.4 },
    lekki_studio: { name: 'Studio, Lekki Phase 1', district: 'lekki', rent: 40000, power: 0.75, sleep: 1, type: 'flat2', x: 29.4, y: 24.6 },
    lekki_3bed:   { name: '3-bed flat, Lekki', district: 'lekki', rent: 60000, power: 0.8, sleep: 1.05, type: 'flat3', x: 30.0, y: 23.4, daily: { stress: -2 } },
    ikeja_duplex: { name: 'Duplex, Ikeja GRA', district: 'ikeja', rent: 80000, power: 0.85, sleep: 1.1, type: 'duplex', x: 8.6, y: 2.6, daily: { stress: -3 }, perk: 'A quiet compound with its own generator.' },
    lekki_duplex: { name: '4-bed duplex, Lekki', district: 'lekki', rent: 110000, power: 0.85, sleep: 1.1, type: 'duplex', x: 31.2, y: 24.4, daily: { stress: -3 }, perk: 'Gated estate with security and an inverter.' },
    ikoyi_apt:    { name: 'Serviced flat, Ikoyi', district: 'ikoyi', rent: 150000, power: 0.95, sleep: 1.1, type: 'luxury', x: 19.2, y: 20.6 },
    beach_house_1: { beach: true, x: 41.9, y: 27.35, name: 'Beach house Coral, Ibeju-Lekki', district: 'ajah', rent: 150000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_2: { beach: true, x: 42.73, y: 27.35, name: 'Beach house Palm Grove, Ibeju-Lekki', district: 'ajah', rent: 160000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_3: { beach: true, x: 43.56, y: 27.35, name: 'Beach house Sunset, Ibeju-Lekki', district: 'ajah', rent: 180000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_4: { beach: true, x: 44.39, y: 27.35, name: 'Beach house Driftwood, Ibeju-Lekki', district: 'ajah', rent: 190000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_5: { beach: true, x: 45.22, y: 27.35, name: 'Beach house Seashell, Ibeju-Lekki', district: 'ajah', rent: 210000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_6: { beach: true, x: 46.05, y: 27.35, name: 'Beach house Lagoon View, Ibeju-Lekki', district: 'ajah', rent: 230000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_7: { beach: true, x: 46.88, y: 27.35, name: 'Beach house High Tide, Ibeju-Lekki', district: 'ajah', rent: 250000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_8: { beach: true, x: 47.71, y: 27.35, name: 'Beach house Sea Breeze, Ibeju-Lekki', district: 'ajah', rent: 280000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_9: { beach: true, x: 48.54, y: 27.35, name: 'Beach house Sandpiper, Ibeju-Lekki', district: 'ajah', rent: 320000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    beach_house_10: { beach: true, x: 49.37, y: 27.35, name: 'Beach house Atlantic, Ibeju-Lekki', district: 'ajah', rent: 400000, power: 1, sleep: 1.2, type: 'duplex', daily: { stress: -6, fun: 3 }, perk: 'Fully equipped: AC in every room, solar with a backup gen, a private pool, a deck on the white sand, Wi-Fi, a cook and a security guard.' },
    eko_apartment: { name: 'Apartment, Eko Atlantic', district: 'vi', rent: 320000, power: 1, sleep: 1.15, type: 'luxury', x: 15.6, y: 29.7, daily: { stress: -5, fun: 2 }, perk: 'Steady power, wide streets that don\'t flood, and the sea wall promenade at your door.' },
    vi_penthouse: { name: 'Penthouse, Victoria Island', district: 'vi', rent: 260000, power: 0.98, sleep: 1.15, type: 'luxury', x: 20.8, y: 25.4, daily: { stress: -4, fun: 3 }, perk: '24-hour power, a gym and a view of the Atlantic.' },
    abj_kubwa_selfcon: { name: 'Self-con, Kubwa', district: 'abj_kubwa', rent: 6000, power: 0.55, sleep: 0.9, type: 'selfcon', x: 5.2, y: 2.6 },
    abj_nyanya_room:   { name: 'Room in Nyanya', district: 'abj_nyanya', rent: 3000, power: 0.45, sleep: 0.85, type: 'room', x: 27.2, y: 17.0 },
    abj_wuse_flat:     { name: '2-bed flat, Wuse 2', district: 'abj_wuse', rent: 45000, power: 0.8, sleep: 1, type: 'flat2', x: 11.8, y: 9.8 },
    abj_maitama_duplex:{ name: 'Duplex, Maitama', district: 'abj_maitama', rent: 140000, power: 0.92, sleep: 1.1, type: 'duplex', x: 14.8, y: 5.8, daily: { stress: -3 } },
    abj_asokoro_mansion:{ name: 'Mansion, Asokoro', district: 'abj_asokoro', rent: 450000, power: 0.99, sleep: 1.2, type: 'mansion', x: 23.0, y: 12.0, daily: { stress: -6, fun: 4 } },
    ph_rumuokoro_room: { name: 'Room in Rumuokoro', district: 'ph_rumuokoro', rent: 2800, power: 0.4, sleep: 0.85, type: 'room', x: 13.6, y: 4.8 },
    ph_dline_selfcon:  { name: 'Self-con, D-Line', district: 'ph_dline', rent: 7000, power: 0.5, sleep: 0.9, type: 'selfcon', x: 8.2, y: 16.0 },
    ph_gra_flat:       { name: '3-bed flat, GRA Phase 2', district: 'ph_gra', rent: 40000, power: 0.75, sleep: 1.05, type: 'flat3', x: 12.4, y: 9.8 },
    abj_kubwa_rp:      { name: 'Room and parlour, Kubwa', district: 'abj_kubwa', rent: 9000, power: 0.55, sleep: 0.95, type: 'miniflat', x: 4.4, y: 3.4 },
    abj_garki_flat:    { name: '2-bed flat, Garki Area 11', district: 'abj_garki', rent: 38000, power: 0.8, sleep: 1, type: 'flat2', x: 15.8, y: 15.4 },
    abj_jabi_flat:     { name: 'Mini flat by Jabi Lake', district: 'abj_jabi', rent: 22000, power: 0.7, sleep: 1, type: 'miniflat', x: 6.0, y: 11.6, daily: { stress: -1 } },
    ph_choba_room:     { name: 'Student room, Choba', district: 'ph_choba', rent: 3500, power: 0.45, sleep: 0.85, type: 'room', x: 2.6, y: 6.6 },
    ph_dline_flat:     { name: '2-bed flat, D-Line', district: 'ph_dline', rent: 18000, power: 0.6, sleep: 1, type: 'flat2', x: 9.0, y: 15.2 },
    ph_oldgra_bungalow:{ name: 'Bungalow, Old GRA', district: 'ph_oldgra', rent: 45000, power: 0.75, sleep: 1.05, type: 'flat3', x: 13.8, y: 15.0 },
    acc_jt_room:       { name: 'Room in a compound house, Jamestown', district: 'acc_jamestown', rent: 7000, power: 0.7, sleep: 0.9, type: 'room', x: 7.6, y: 21.4 },
    acc_osu_flat:      { name: '2-bed flat, Osu', district: 'acc_osu', rent: 42000, power: 0.85, sleep: 1, type: 'flat2', x: 18.6, y: 17.4 },
    cc_town_room:      { name: 'Room in a family house, Cape Coast', district: 'cc_town', rent: 5000, power: 0.7, sleep: 0.9, type: 'room', x: 14.4, y: 15.4 },
    cc_ucc_flat:       { name: 'Chamber and hall near UCC', district: 'cc_ucc', rent: 24000, power: 0.8, sleep: 1, type: 'flat2', x: 24.4, y: 11.6 },
    ib_agbowo_room:    { name: 'Room in a face-me-I-face-you, Agbowo', district: 'ib_ui', rent: 4000, power: 0.5, sleep: 0.85, type: 'room', x: 7.6, y: 4.8 },
    ib_ringroad_sc:    { name: 'Self-contain off Ring Road', district: 'ib_ringroad', rent: 7000, power: 0.55, sleep: 0.95, type: 'selfcon', x: 14.6, y: 22.2 },
    ib_bodija_flat:    { name: '2-bed flat, Old Bodija', district: 'ib_bodija', rent: 18000, power: 0.6, sleep: 1, type: 'flat2', x: 16.8, y: 7.6 },
    ib_jericho_duplex: { name: 'Duplex in Jericho GRA', district: 'ib_dugbe', rent: 45000, power: 0.75, sleep: 1.1, type: 'duplex', x: 5.4, y: 17.0 },
    en_uwani_room:     { name: 'Room in a family house, Uwani', district: 'en_uwani', rent: 4500, power: 0.5, sleep: 0.85, type: 'room', x: 13.6, y: 22.4 },
    en_ogui_miniflat:  { name: 'Mini flat off Ogui Road', district: 'en_newhaven', rent: 9000, power: 0.55, sleep: 0.95, type: 'miniflat', x: 19.6, y: 16.6 },
    en_independence_flat: { name: '3-bed flat, Independence Layout', district: 'en_independence', rent: 30000, power: 0.7, sleep: 1.05, type: 'flat3', x: 20.6, y: 7.6 },
    en_gra_bungalow:   { name: 'Colonial bungalow, GRA', district: 'en_gra', rent: 55000, power: 0.75, sleep: 1.1, type: 'duplex', x: 12.4, y: 9.4 },
    cb_watt_room:      { name: 'Room in a family house, Calabar South', district: 'cb_watt', rent: 4000, power: 0.55, sleep: 0.85, type: 'room', x: 16.6, y: 20.6 },
    cb_akim_sc:        { name: 'Self-contain in Ikot Ansa', district: 'cb_akim', rent: 7500, power: 0.6, sleep: 0.95, type: 'selfcon', x: 12.6, y: 10.6 },
    cb_unical_flat:    { name: '2-bed flat near UNICAL', district: 'cb_unical', rent: 16000, power: 0.6, sleep: 1, type: 'flat2', x: 21.6, y: 12.4 },
    cb_housing_duplex: { name: 'Duplex in State Housing', district: 'cb_airport', rent: 42000, power: 0.75, sleep: 1.1, type: 'duplex', x: 18.6, y: 6.6 },
    kum_bt_room:       { name: 'Room in a compound house, Bantama', district: 'kum_bantama', rent: 6000, power: 0.7, sleep: 0.9, type: 'room', x: 5.6, y: 10.6 },
    kum_ah_flat:       { name: '2-bed flat, Ahodwo', district: 'kum_ahodwo', rent: 34000, power: 0.85, sleep: 1, type: 'flat2', x: 9.6, y: 20.4 },
    ldn_pk_room:       { name: 'Room in a shared house, Peckham', district: 'ldn_peckham', rent: 50000, power: 1, sleep: 0.95, type: 'room', x: 21.4, y: 21.4, rules: 42 },
    ldn_wb_flat:       { name: '1-bed flat, Wembley', district: 'ldn_wembley', rent: 120000, power: 1, sleep: 1, type: 'miniflat', x: 8.6, y: 4.6, rules: 42 },
    ldn_nh_house:      { name: 'Painted townhouse, Notting Hill', district: 'ldn_notting', rent: 320000, power: 1, sleep: 1.15, type: 'luxury', x: 11.4, y: 9.6, rules: 42 },
    dxb_dr_room:       { name: 'Shared room, Deira', district: 'dxb_deira', rent: 40000, power: 1, sleep: 0.9, type: 'share', x: 26.4, y: 4.6, rules: 42 },
    dxb_mr_studio:     { name: 'Studio in a Marina tower', district: 'dxb_marina', rent: 100000, power: 1, sleep: 1.05, type: 'selfcon', x: 3.6, y: 21.4, rules: 42 },
    dxb_pl_villa:      { name: 'Villa on the Palm', district: 'dxb_palm', rent: 300000, power: 1, sleep: 1.2, type: 'mansion', x: 5.0, y: 13.0, rules: 42 },
    ctn_ob_room:       { name: 'Room in a student house, Observatory', district: 'ctn_obs', rent: 10000, power: 0.8, sleep: 0.95, type: 'room', x: 22.4, y: 8.6, rules: 42 },
    ctn_cb_flat:       { name: '2-bed flat, City Bowl', district: 'ctn_citybowl', rent: 38000, power: 0.82, sleep: 1, type: 'flat2', x: 16.6, y: 8.8, rules: 42 },
    ctn_cb_villa:      { name: 'Villa above Camps Bay', district: 'ctn_campsbay', rent: 130000, power: 0.85, sleep: 1.15, type: 'mansion', x: 5.6, y: 12.0, rules: 42 },
    kum_ah_house:      { name: 'House in Ahodwo', district: 'kum_ahodwo', rent: 72000, power: 0.9, sleep: 1.1, type: 'duplex', x: 8.4, y: 21.0 },
    acc_el_house:      { name: 'House in East Legon', district: 'acc_eastlegon', rent: 90000, power: 0.9, sleep: 1.1, type: 'duplex', x: 26.4, y: 6.6 },
    ph_oldgra_duplex:  { name: 'Duplex, Old GRA', district: 'ph_oldgra', rent: 90000, power: 0.85, sleep: 1.1, type: 'duplex', x: 14.6, y: 16.2, daily: { stress: -3 } },
    // Lekki Hyde Park: a gated estate on the lagoon side of the Lekki–Epe Expressway, in five zones.
    hp_terrace_own: { name: 'Your terrace, Garden Row, Lekki Hyde Park', district: 'lekki', rent: 0, power: 0.9, sleep: 1.1, type: 'duplex', owned: true, ownedBy: 'hp_terrace', hydepark: true, x: 31.4, y: 23.7, daily: { stress: -3 }, perk: 'Garden Row: neat terraces by the estate park. Rich, quietly.' },
    hp_semi_own: { name: 'Your semi-detached, Park Crescent, Lekki Hyde Park', district: 'lekki', rent: 0, power: 0.93, sleep: 1.15, type: 'duplex', owned: true, ownedBy: 'hp_semi', hydepark: true, x: 32.5, y: 23.4, daily: { stress: -4 }, perk: 'Park Crescent: semis around the pool and tennis courts.' },
    hp_vip_own: { name: 'Your villa, Celebrity Row, Lekki Hyde Park', district: 'lekki', rent: 0, power: 0.98, sleep: 1.25, type: 'luxury', owned: true, ownedBy: 'hp_vip', hydepark: true, x: 32.5, y: 22.9, daily: { stress: -6, fun: 4 }, perk: 'Celebrity Row: gated villas with a home studio, a pool and a lagoon view. Fans wait at the gate.' },
    hp_billionaire_own: { name: 'Your mansion, Billionaire Row, Lekki Hyde Park', district: 'lekki', rent: 0, power: 1, sleep: 1.3, type: 'mansion', owned: true, ownedBy: 'hp_billionaire', hydepark: true, x: 31.4, y: 22.9, daily: { stress: -8 }, perk: 'Billionaire Row: lagoon-front mansions with private jetties.' },
    hp_island_own: { name: 'Your private island, Lekki Hyde Park', district: 'lekki', rent: 0, power: 1, sleep: 1.35, type: 'mansion', owned: true, ownedBy: 'hp_island', hydepark: true, x: 32.4, y: 21.95, daily: { stress: -10, fun: 4 }, perk: 'Super-luxury: your own islet in the lagoon, reached by a private bridge.' },
    lekki_nicon_own:  { name: 'Your duplex, Nicon Town', district: 'lekki', rent: 0, power: 0.92, sleep: 1.15, type: 'duplex', owned: true, ownedBy: 'lekki_nicon', daily: { stress: -4 }, perk: 'A gated estate popular with young professionals and families: upscale, but not the Ikoyi axis.' },
    vi_luxapt_own:    { name: 'Your luxury apartment, VI', district: 'vi', rent: 0, power: 0.98, sleep: 1.15, type: 'luxury', owned: true, ownedBy: 'vi_luxapt', daily: { stress: -4, social: 2 }, perk: 'High floors, a concierge and the city\'s offices, lounges and nightlife on your doorstep.' },
    eko_atlantic_own: { name: 'Your penthouse, Eko Atlantic', district: 'vi', rent: 0, power: 1, sleep: 1.2, type: 'luxury', owned: true, ownedBy: 'eko_atlantic', daily: { stress: -6, fun: 2 }, perk: 'The new master-planned city on reclaimed land: steady power, wide roads and an ocean view.' },
    ikoyi_parkview_own: { name: 'Your mansion, Parkview Estate', district: 'ikoyi', rent: 0, power: 0.99, sleep: 1.2, type: 'mansion', owned: true, ownedBy: 'ikoyi_parkview', daily: { stress: -7 }, perk: 'Old money and leafy streets: diplomats, executives and long-standing families, quieter than VI.' },
    banana_island_own: { name: 'Your waterfront mansion, Banana Island', district: 'ikoyi', rent: 0, power: 1, sleep: 1.25, type: 'mansion', owned: true, ownedBy: 'banana_island', daily: { stress: -10, fun: 3 }, perk: 'Number one in Nigeria: a gated island off Ikoyi with private power, extreme security and billionaire neighbours.' },
    built_own:    { name: 'Your own house, Ikorodu', district: 'ikorodu', rent: 0, power: 0.55, sleep: 1.05, type: 'flat3', owned: true, ownedBy: 'built_house', perk: 'You built it, block by block: no rent, no landlord, and the C of O is real.' },
    estate_own:   { name: 'Your house, Mainland Estate', district: 'ikeja', rent: 0, power: 0.65, sleep: 1.05, type: 'duplex', owned: true, perk: 'Your own house: no rent, no landlord, an estate transformer.' },
    banana:       { name: 'Mansion, Banana Island', district: 'ikoyi', rent: 600000, power: 0.99, sleep: 1.2, type: 'mansion', x: 22.4, y: 20.6, daily: { stress: -6, fun: 4 }, perk: 'Pool, staff quarters and 24-hour power on Lagos\'s most exclusive island.' }
  };

  var SKILLS = {
    hustle:   'Hustle',
    tech:     'Tech',
    cooking:  'Cooking',
    music:    'Music',
    fitness:  'Fitness',
    charisma: 'Charisma',
    craft:    'Craft'
  };
  var SKILL_XP = [0, 10, 25, 45, 70, 100, 140, 190, 250, 320, 400];

  // days: 0=Mon ... 6=Sun. pay is per shift at each level.
  var CAREERS = {
    dispatch: { name: 'Logistics', district: 'ikeja', skill: 'hustle', start: 8, end: 16, days: [0,1,2,3,4,5],
      titles: ['Dispatch Rider', 'Senior Rider', 'Fleet Lead', 'Hub Manager', 'Logistics Boss'],
      pay: [5000, 7500, 11000, 17000, 28000], req: [0, 2, 4, 6, 8] },
    trader:   { name: 'Trading', district: 'island', skill: 'hustle', start: 7, end: 17, days: [0,1,2,3,4,5],
      titles: ['Apprentice', 'Shop Hand', 'Stall Owner', 'Wholesaler', 'Iya/Baba Oja'],
      pay: [4500, 7000, 11500, 19000, 35000], req: [0, 2, 4, 6, 9] },
    buka:     { name: 'Food', district: 'mushin', skill: 'cooking', start: 6, end: 14, days: [0,1,2,3,4,5,6],
      titles: ['Dishwasher', 'Line Cook', 'Head Cook', 'Restaurant Owner', 'Food Mogul'],
      pay: [4200, 6500, 10000, 16000, 30000], req: [0, 2, 4, 6, 8] },
    danfo:    { name: 'Transport', district: 'oshodi', skill: 'hustle', start: 5, end: 13, days: [0,1,2,3,4,5],
      titles: ['Conductor', 'Driver', 'Owner-Driver', 'Fleet Owner', 'Union Chairman'],
      pay: [4800, 7200, 11000, 18000, 33000], req: [0, 3, 5, 7, 9] },
    phones:   { name: 'Phone Repair', district: 'ikeja', skill: 'craft', start: 9, end: 18, days: [0,1,2,3,4,5],
      titles: ['Apprentice', 'Technician', 'Shop Owner', 'Importer', 'Gadget Merchant'],
      pay: [4500, 8000, 12500, 21000, 38000], req: [0, 2, 4, 6, 8] },
    tech:     { name: 'Tech', district: 'yaba', skill: 'tech', start: 9, end: 17, days: [0,1,2,3,4],
      titles: ['Intern', 'Junior Dev', 'Mid Dev', 'Senior Engineer', 'CTO'],
      pay: [7000, 13000, 22000, 40000, 75000], req: [2, 3, 5, 7, 9] },
    bank:     { name: 'Banking', district: 'vi', skill: 'charisma', start: 8, end: 18, days: [0,1,2,3,4], degree: true,
      titles: ['Teller', 'Relationship Officer', 'Branch Lead', 'Regional Head', 'Executive Director'],
      pay: [9000, 14000, 24000, 45000, 90000], req: [1, 3, 5, 7, 9] },
    music:    { name: 'Music', district: 'surulere', skill: 'music', start: 18, end: 24, days: [3,4,5,6],
      titles: ['Backup Singer', 'Hypeman', 'Club Act', 'Headliner', 'Afrobeats Giant'],
      pay: [5000, 9000, 17000, 40000, 99000], req: [1, 3, 5, 7, 10] },
    civil:    { name: 'Civil Service', district: 'abj_garki', skill: 'charisma', start: 8, end: 16, days: [0,1,2,3,4], degree: true,
      titles: ['Clerk', 'Executive Officer', 'Senior Officer', 'Deputy Director', 'Permanent Secretary'],
      pay: [8000, 12500, 20000, 36000, 70000], req: [1, 3, 5, 7, 9] },
    consult:  { name: 'Consulting', district: 'abj_maitama', skill: 'tech', start: 9, end: 18, days: [0,1,2,3,4], degree: true,
      titles: ['Analyst', 'Associate', 'Manager', 'Partner', 'Managing Partner'],
      pay: [10000, 18000, 32000, 60000, 120000], req: [2, 4, 6, 8, 10] },
    oil:      { name: 'Oil Services', district: 'ph_transamadi', skill: 'craft', start: 6, end: 16, days: [0,1,2,3,4,5],
      titles: ['Roustabout', 'Technician', 'Supervisor', 'Rig Manager', 'Oilfield Contractor'],
      pay: [7500, 13000, 22000, 42000, 85000], req: [1, 3, 5, 7, 9] },
    // The Ibeju-Lekki refinery: plant work in Ajah. Pays a little under the Port Harcourt oil-service yards.
    ajah_refinery: { name: 'Lagos Oil Refinery', district: 'ajah', skill: 'craft', start: 6, end: 14, days: [0,1,2,3,4,5],
      titles: ['Plant Hand', 'Process Operator', 'Shift Supervisor', 'Plant Manager', 'Refinery Director'],
      pay: [6500, 11000, 19000, 36000, 72000], req: [1, 3, 5, 7, 9] },
    fitness:  { name: 'Fitness', district: 'lekki', skill: 'fitness', start: 6, end: 12, days: [0,1,2,3,4,5],
      titles: ['Gym Assistant', 'Trainer', 'Head Coach', 'Gym Owner', 'Fitness Icon'],
      pay: [5000, 8000, 13500, 24000, 45000], req: [1, 3, 5, 7, 9] },
    // Abuja and Port Harcourt careers. Pay sits at or below the Lagos equivalents.
    abj_trader:  { name: 'Market Trading (Abuja)', district: 'abj_wuse', skill: 'hustle', start: 7, end: 17, days: [0,1,2,3,4,5],
      titles: ['Market Boy/Girl', 'Stall Hand', 'Stall Owner', 'Wholesaler', 'Market Chief'],
      pay: [4200, 6500, 10500, 17500, 32000], req: [0, 2, 4, 6, 9] },
    abj_driver:  { name: 'Ministry Driving', district: 'abj_garki', skill: 'hustle', start: 7, end: 16, days: [0,1,2,3,4],
      titles: ['Pool Driver', 'Director\'s Driver', 'Head of Transport', 'Fleet Manager', 'Logistics Contractor'],
      pay: [4800, 7000, 11000, 18000, 30000], req: [1, 3, 5, 7, 9] },
    abj_hotel:   { name: 'Hospitality (Abuja)', district: 'abj_maitama', skill: 'charisma', start: 14, end: 23, days: [0,2,3,4,5,6],
      titles: ['Waiter', 'Front Desk', 'Events Lead', 'Hotel Manager', 'Hotelier'],
      pay: [4500, 7500, 12000, 21000, 38000], req: [0, 2, 4, 6, 9] },
    ph_docks:    { name: 'Port Work', district: 'ph_borokiri', skill: 'fitness', start: 6, end: 15, days: [0,1,2,3,4,5],
      titles: ['Dock Hand', 'Crane Banksman', 'Shift Foreman', 'Terminal Supervisor', 'Shipping Agent'],
      pay: [4500, 7200, 11500, 19000, 34000], req: [0, 2, 4, 6, 9] },
    ph_fishing:  { name: 'Fishing Cooperative', district: 'ph_dline', skill: 'craft', start: 5, end: 13, days: [0,1,2,3,4,5,6],
      titles: ['Net Mender', 'Boat Crew', 'Boat Captain', 'Cold Room Owner', 'Fish Merchant'],
      pay: [3800, 6000, 9500, 16000, 28000], req: [0, 2, 4, 6, 8] },
    ph_hotel:    { name: 'Hospitality (PH)', district: 'ph_gra', skill: 'charisma', start: 14, end: 23, days: [0,2,3,4,5,6],
      titles: ['Waiter', 'Front Desk', 'Events Lead', 'Hotel Manager', 'Hotelier'],
      pay: [4500, 7500, 12000, 21000, 38000], req: [0, 2, 4, 6, 9] },
    ph_teacher:  { name: 'Teaching', district: 'ph_choba', skill: 'tech', degree: true, start: 7, end: 15, days: [0,1,2,3,4],
      titles: ['Classroom Teacher', 'Senior Teacher', 'Head of Department', 'Vice Principal', 'Principal'],
      pay: [6000, 9000, 14000, 22000, 36000], req: [1, 3, 5, 7, 9] },
    acc_trader:  { name: 'Market Trading (Accra)', district: 'acc_central', skill: 'hustle', start: 7, end: 17, days: [0,1,2,3,4,5],
      titles: ['Kayayo Helper', 'Stall Hand', 'Stall Owner', 'Wholesaler', 'Market Queen'],
      pay: [4000, 6200, 10000, 17000, 31000], req: [0, 2, 4, 6, 9] },
    acc_guide:   { name: 'Tour Guiding (Accra)', district: 'acc_jamestown', skill: 'charisma', start: 9, end: 17, days: [1,2,3,4,5,6],
      titles: ['Trainee Guide', 'Guide', 'Senior Guide', 'Tour Lead', 'Tour Company Owner'],
      pay: [4500, 7000, 11000, 18000, 30000], req: [0, 2, 4, 6, 9] },
    rail_sgr:    { name: 'Lagos–Ibadan Rail Services (Ebute-Metta)', district: 'yaba', skill: 'charisma', start: 7, end: 15, days: [0,1,2,3,4,5], rules: 64,
      titles: ['Platform Attendant', 'Ticket Inspector', 'Train Guard', 'Station Master', 'Operations Director'],
      pay: [4400, 7000, 11500, 19000, 31000], req: [0, 2, 4, 6, 9] },
    cb_port:     { name: 'Calabar River Port Logistics (Marina)', district: 'cb_marina', skill: 'hustle', start: 7, end: 15, days: [0,1,2,3,4,5],
      titles: ['Tally Clerk', 'Forwarding Agent', 'Clearing Officer', 'Port Manager', 'Shipping Line Owner'],
      pay: [4400, 7000, 11500, 19000, 31000], req: [0, 2, 4, 6, 9] },
    cb_catering: { name: 'Efik Pot Catering (Diamond Hill)', district: 'cb_diamond', skill: 'cooking', start: 9, end: 17, days: [0,1,2,3,4,5],
      titles: ['Kitchen Hand', 'Cook', 'Head Cook', 'Events Chef', 'Catering House Owner'],
      pay: [4000, 6400, 10200, 17000, 28500], req: [0, 2, 4, 6, 9] },
    ib_cocoa:    { name: 'Oluyole Cocoa Exporters (Dugbe)', district: 'ib_dugbe', skill: 'hustle', start: 8, end: 16, days: [0,1,2,3,4],
      titles: ['Bag Tallier', 'Buying Clerk', 'Produce Buyer', 'Export Manager', 'Cocoa Merchant'],
      pay: [4400, 7000, 11500, 19000, 31000], req: [0, 2, 4, 6, 9] },
    ib_adire:    { name: "Oja'ba Adire Dye Works (Mapo)", district: 'ib_mapo', skill: 'craft', start: 8, end: 16, days: [0,1,2,3,4,5],
      titles: ['Apprentice Dyer', 'Dyer', 'Pattern Maker', 'Workshop Head', 'Adire House Owner'],
      pay: [4000, 6400, 10200, 17000, 28500], req: [0, 2, 4, 6, 9] },
    en_tech:     { name: 'Coal City Tech Hub (Independence Layout)', district: 'en_independence', skill: 'tech', start: 9, end: 17, days: [0,1,2,3,4],
      titles: ['Intern Developer', 'Developer', 'Senior Developer', 'Engineering Lead', 'Startup Founder'],
      pay: [5000, 8200, 13500, 22000, 36000], req: [0, 2, 4, 6, 9] },
    en_parts:    { name: 'Ogbete Spare Parts and Trading', district: 'en_ogbete', skill: 'hustle', start: 7, end: 17, days: [0,1,2,3,4,5],
      titles: ['Shop Boy', 'Salesman', 'Supplier', 'Wholesaler', 'Oga at the Top'],
      pay: [4200, 6600, 10500, 17500, 29000], req: [0, 2, 4, 6, 9] },
    cc_guide:    { name: 'Heritage Guiding (Cape Coast)', district: 'cc_town', skill: 'charisma', start: 9, end: 17, days: [0,1,2,3,4,5,6],
      titles: ['Trainee Guide', 'Castle Guide', 'Senior Guide', 'Head of Tours', 'Heritage Tours Owner'],
      pay: [4200, 6600, 10500, 17500, 29000], req: [0, 2, 4, 6, 9] },
    cc_fishco:   { name: 'Canoe Fishing Company (Elmina)', district: 'cc_elmina', skill: 'fitness', start: 5, end: 13, days: [0,1,2,3,4,5],
      titles: ['Net Hand', 'Crew', 'Bosun', 'Canoe Captain', 'Fleet Owner'],
      pay: [4000, 6200, 10000, 16500, 28000], req: [0, 2, 4, 6, 9] },
    acc_media:   { name: 'Media House (Osu)', district: 'acc_osu', skill: 'charisma', start: 9, end: 18, days: [0,1,2,3,4], rules: 44,
      titles: ['Production Assistant', 'Reporter', 'Presenter', 'Editor', 'Media Mogul'],
      pay: [4800, 7600, 12000, 19500, 33000], req: [0, 2, 4, 6, 9] },
    acc_fintech: { name: 'Mobile Money Fintech (Accra)', district: 'acc_airport', skill: 'tech', start: 9, end: 18, days: [0,1,2,3,4], rules: 44,
      titles: ['Support Agent', 'Developer', 'Senior Developer', 'Product Lead', 'Fintech Founder'],
      pay: [5200, 8200, 13500, 21500, 36000], req: [0, 3, 5, 7, 9] },
    ldn_nurse:   { name: 'Nursing (London hospital)', district: 'ldn_southbank', skill: 'charisma', start: 7, end: 19, days: [0,2,4,5], rules: 44, degree: true,
      titles: ['Healthcare Assistant', 'Staff Nurse', 'Senior Nurse', 'Ward Manager', 'Director of Nursing'],
      pay: [18000, 27000, 40000, 60000, 95000], req: [0, 2, 4, 6, 9] },
    ldn_chef:    { name: 'Restaurant Kitchen (Brixton)', district: 'ldn_peckham', skill: 'cooking', start: 11, end: 22, days: [1,2,3,4,5,6], rules: 44,
      titles: ['Kitchen Porter', 'Commis Chef', 'Sous Chef', 'Head Chef', 'Restaurant Owner'],
      pay: [15000, 22000, 34000, 52000, 85000], req: [0, 2, 4, 6, 9] },
    dxb_build:   { name: 'Construction (Dubai Marina)', district: 'dxb_marina', skill: 'craft', start: 6, end: 16, days: [0,1,2,3,4,5], rules: 44,
      titles: ['Site Hand', 'Foreman', 'Site Engineer', 'Project Manager', 'Contracting Firm Owner'],
      pay: [12000, 19000, 30000, 47000, 80000], req: [0, 2, 4, 6, 9] },
    dxb_estate:  { name: 'Real Estate (Downtown Dubai)', district: 'dxb_downtown', skill: 'hustle', start: 9, end: 19, days: [0,1,2,3,4,5], rules: 44,
      titles: ['Junior Agent', 'Agent', 'Senior Broker', 'Sales Director', 'Brokerage Owner'],
      pay: [13000, 21000, 33000, 52000, 88000], req: [0, 2, 4, 6, 9] },
    ldn_care:    { name: 'Care Work (London)', district: 'ldn_peckham', skill: 'charisma', start: 7, end: 17, days: [0,1,2,3,4,5], rules: 42,
      titles: ['Care Assistant', 'Senior Carer', 'Team Leader', 'Care Home Manager', 'Care Agency Owner'],
      pay: [16000, 24000, 36000, 56000, 90000], req: [0, 2, 4, 6, 9] },
    ldn_fintech: { name: 'Fintech (Canary Wharf)', district: 'ldn_tower', skill: 'tech', start: 9, end: 18, days: [0,1,2,3,4], rules: 42,
      titles: ['Graduate Analyst', 'Developer', 'Senior Developer', 'Engineering Lead', 'CTO'],
      pay: [22000, 34000, 52000, 80000, 130000], req: [0, 3, 5, 7, 9] },
    dxb_hotel:   { name: 'Hospitality (Dubai)', district: 'dxb_downtown', skill: 'charisma', start: 8, end: 18, days: [0,1,2,3,4,5], rules: 42,
      titles: ['Front Desk', 'Guest Relations', 'Duty Manager', 'Hotel Manager', 'Hotel Group Director'],
      pay: [13000, 20000, 31000, 48000, 80000], req: [0, 2, 4, 6, 9] },
    dxb_trade:   { name: 'Trading House (Deira)', district: 'dxb_deira', skill: 'hustle', start: 8, end: 19, days: [0,1,2,3,4,5], rules: 42,
      titles: ['Runner', 'Sales Clerk', 'Buyer', 'Export Manager', 'Trading House Owner'],
      pay: [12000, 19000, 30000, 47000, 78000], req: [0, 2, 4, 6, 9] },
    ctn_guide:   { name: 'Tour Guiding (Cape Town)', district: 'ctn_waterfront', skill: 'charisma', start: 8, end: 17, days: [1,2,3,4,5,6], rules: 42,
      titles: ['Trainee Guide', 'Guide', 'Senior Guide', 'Tour Lead', 'Tour Company Owner'],
      pay: [6000, 9500, 15000, 24000, 40000], req: [0, 2, 4, 6, 9] },
    ctn_film:    { name: 'Film Crew (Cape Town)', district: 'ctn_citybowl', skill: 'craft', start: 7, end: 18, days: [0,1,2,3,4,5], rules: 42,
      titles: ['Runner', 'Grip', 'Camera Assistant', 'Director of Photography', 'Production House Owner'],
      pay: [6500, 10000, 16000, 26000, 44000], req: [0, 2, 4, 6, 9] },
    ctn_wine:    { name: 'Wine Estate (Constantia)', district: 'ctn_newlands', skill: 'cooking', start: 8, end: 17, days: [0,1,2,3,4,5], rules: 42,
      titles: ['Picker', 'Cellar Hand', 'Tasting Room Lead', 'Winemaker', 'Estate Owner'],
      pay: [5500, 9000, 14500, 23000, 39000], req: [0, 2, 4, 6, 9] },
    kum_kente:   { name: 'Kente Weaving (Kumasi)', district: 'kum_manhyia', skill: 'craft', start: 8, end: 17, days: [0,1,2,3,4,5],
      titles: ['Thread Winder', 'Apprentice Weaver', 'Weaver', 'Master Weaver', 'Kente House Owner'],
      pay: [4000, 6400, 10500, 17500, 30000], req: [0, 2, 4, 6, 9] },
    kum_fitter:  { name: 'Fitting Shop (Suame Magazine)', district: 'kum_asokwa', skill: 'craft', start: 7, end: 18, days: [0,1,2,3,4,5],
      titles: ['Shop Boy', 'Apprentice Fitter', 'Fitter', 'Master Fitter', 'Workshop Owner'],
      pay: [4200, 6600, 10800, 18000, 31000], req: [0, 2, 4, 6, 9] },
    kum_lab:     { name: 'Research Lab (KNUST)', district: 'kum_knust', skill: 'tech', start: 8, end: 17, days: [0,1,2,3,4],
      titles: ['Lab Assistant', 'Technician', 'Research Officer', 'Senior Researcher', 'Lab Director'],
      pay: [5000, 7800, 12500, 20000, 34000], req: [0, 2, 4, 6, 9] },
    acc_callc:   { name: 'Call Centre (Accra)', district: 'acc_airport', skill: 'tech', start: 8, end: 17, days: [0,1,2,3,4],
      titles: ['Agent', 'Senior Agent', 'Team Lead', 'Floor Manager', 'Site Director'],
      pay: [5000, 7800, 12500, 20000, 34000], req: [0, 2, 4, 6, 9] }
  };

  // Effects: needs deltas (hunger, energy, fun, social, hygiene, stress), xp, earn, cost.
  // when: {days:[...], from:h, to:h} — action allowed only then.
  var PLACE_ACTIONS = {
    abj_kubwa: [
      { id: 'abj_kubwa_food', label: 'Buy foodstuff at Kubwa market (7 meals)', mins: 60, cost: 4500, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'abj_kubwa_gig', label: 'Carry loads at Kubwa market', mins: 180, earn: 2400, fx: { energy: -20, hygiene: -12 }, xp: { hustle: 2, fitness: 1 }, gig: true, when: { from: 7, to: 18 } },
      { id: 'abj_zuma', label: 'Day trip to see Zuma Rock', mins: 240, cost: 6000, fx: { fun: 30, stress: -12, energy: -10 }, when: { from: 7, to: 13 } }
    ],
    abj_maitama: [
      { id: 'abj_millennium', label: 'Walk in Millennium Park', mins: 90, fx: { fun: 18, stress: -12 }, when: { from: 7, to: 19 } },
      { id: 'abj_quiz', label: 'Naija Quiz show at the park stage (mini-game)', mins: 60, fx: { fun: 15, social: 10, stress: -4 }, xp: { charisma: 1, tech: 1 }, minigame: 'quiz', when: { days: [4, 5, 6], from: 15, to: 20 } },
      { id: 'abj_maitama_gig', label: 'Run errands for Maitama households', mins: 150, earn: 3500, fx: { energy: -12 }, xp: { hustle: 2, charisma: 1 }, gig: true, when: { from: 8, to: 19 } }
    ],
    abj_wuse: [
      { id: 'abj_suya', label: 'Eat suya in Wuse 2', mins: 45, cost: 2500, fx: { hunger: 35, fun: 10 }, when: { from: 17, to: 24 } },
      { id: 'abj_night', label: 'Night out in Wuse 2', mins: 240, cost: 15000, fx: { fun: 55, social: 40, energy: -35, hygiene: -15 }, special: 'club', when: { days: [4,5], from: 21, to: 24 } },
      { id: 'abj_wuse_gig', label: 'Sell at Wuse Market', mins: 180, earn: 3000, fx: { energy: -15 }, xp: { hustle: 3 }, gig: true, when: { days: [0,1,2,3,4,5], from: 8, to: 18 } },
      { id: 'abj_galleria', label: 'Catch a film at the Wuse cinema galleria', mins: 150, cost: 4500, fx: { fun: 30, social: 8 }, when: { from: 11, to: 23 } }
    ],
    abj_jabi: [
      { id: 'abj_jabi_film', label: 'Watch a film at the Jabi lakeside mall', mins: 150, cost: 5000, fx: { fun: 40, social: 10, stress: -10 }, when: { from: 11, to: 23 } },
      { id: 'abj_jabi_boat', label: 'Boat ride on Jabi Lake', mins: 60, cost: 3000, fx: { fun: 25, stress: -10 }, when: { from: 9, to: 18 } },
      { id: 'abj_jabi_gig', label: 'Wash cars by the lake', mins: 180, earn: 2800, fx: { energy: -15, hygiene: -10 }, xp: { hustle: 2 }, gig: true, when: { from: 8, to: 18 } }
    ],
    abj_asokoro: [
      { id: 'abj_aso', label: 'Watch the sun set on Aso Rock', mins: 60, fx: { fun: 15, stress: -10 }, when: { from: 16, to: 19 } },
      { id: 'abj_asokoro_gig', label: 'Security shift at an Asokoro gate', mins: 240, earn: 4000, fx: { energy: -18, fun: -8 }, xp: { fitness: 1 }, gig: true },
      { id: 'abj_threearms', label: 'Walk past the Three Arms Zone', mins: 45, fx: { fun: 8, stress: -4 }, when: { from: 8, to: 17 } }
    ],
    abj_garki: [
      { id: 'abj_carnival', label: 'Abuja Carnival at Eagle Square', mins: 240, cost: 2000, fx: { fun: 50, social: 30, energy: -20 }, event: true, when: { months: [10], days: [5,6], from: 10, to: 20 } },
      { id: 'abj_eagle', label: 'Stroll round Eagle Square', mins: 45, fx: { fun: 10, stress: -5 }, when: { from: 7, to: 19 } },
      { id: 'abj_garki_gig', label: 'Type documents at a business centre', mins: 120, earn: 3200, fx: { energy: -8 }, xp: { tech: 2 }, gig: true, when: { days: [0,1,2,3,4], from: 8, to: 18 } },
      { id: 'abj_mosque', label: 'Visit the National Mosque grounds', mins: 45, fx: { stress: -10, fun: 6 }, when: { from: 8, to: 18 } },
      { id: 'abj_ecumenical', label: 'Sit in at the National Christian Centre', mins: 60, fx: { stress: -10, social: 6 }, when: { from: 8, to: 18 } },
      { id: 'abj_tower', label: 'Ride up the Millennium Tower', mins: 60, cost: 5000, fx: { fun: 22, stress: -6 }, when: { from: 10, to: 20 } },
      { id: 'abj_crafts', label: 'Browse the Arts and Crafts Village', mins: 60, cost: 1500, fx: { fun: 14, social: 6 }, when: { from: 9, to: 18 } },
      { id: 'abj_crafts_gig', label: 'Sell beads at the Crafts Village', mins: 180, earn: 3800, fx: { energy: -12 }, xp: { hustle: 2 }, gig: true, when: { days: [5, 6], from: 10, to: 17 } }
    ],
    abj_nyanya: [
      { id: 'abj_nyanya_buka', label: 'Eat at a Nyanya buka', mins: 30, cost: 1300, fx: { hunger: 45 } },
      { id: 'abj_nyanya_gig', label: 'Load buses at Nyanya park', mins: 180, earn: 2600, fx: { energy: -20, hygiene: -12 }, xp: { hustle: 2 }, gig: true, when: { from: 5, to: 20 } }
    ],
    abj_airport: [
      { id: 'abj_air_lounge', label: 'Premium lounge: shower, buffet, quiet', mins: 60, cost: 25000, fx: { hunger: 40, hygiene: 25, energy: 10, stress: -12, fun: 6 } },
      { id: 'abj_air_spot', label: 'Plane-spotting at the apron window', mins: 30, fx: { fun: 6, stress: -3 } },
      { id: 'abj_air_eat', label: 'Eat at the airport', mins: 45, cost: 6000, fx: { hunger: 50 } },
      { id: 'abj_air_gig', label: 'Help travellers with bags', mins: 120, earn: 2500, fx: { energy: -12 }, xp: { charisma: 1 }, gig: true, when: { from: 6, to: 22 } },
      { id: 'abj_gate', label: 'Take a photo at the City Gate', mins: 15, fx: { fun: 10 }, when: { from: 7, to: 18 } },
      { id: 'abj_stadium', label: 'Watch a match at the national stadium', mins: 150, cost: 2000, fx: { fun: 32, social: 12, energy: -8 }, when: { days: [5, 6], from: 15, to: 20 } },
      { id: 'abj_stadium_gig', label: 'Sell drinks at the stadium gates', mins: 180, earn: 3400, fx: { energy: -14 }, xp: { hustle: 2 }, gig: true, when: { days: [5, 6], from: 14, to: 20 } }
    ],
    ph_airport: [
      { id: 'ph_air_lounge', label: 'Premium lounge: shower, buffet, quiet', mins: 60, cost: 22000, fx: { hunger: 40, hygiene: 25, energy: 10, stress: -12, fun: 6 } },
      { id: 'ph_air_spot', label: 'Plane-spotting at the apron window', mins: 30, fx: { fun: 6, stress: -3 } },
      { id: 'ph_air_eat', label: 'Eat at the airport', mins: 45, cost: 5500, fx: { hunger: 50 } },
      { id: 'ph_air_gig', label: 'Help travellers with bags', mins: 120, earn: 2400, fx: { energy: -12 }, xp: { charisma: 1 }, gig: true, when: { from: 6, to: 22 } },
      { id: 'ph_stadium', label: 'Watch a match at the stadium', mins: 150, cost: 1500, fx: { fun: 30, social: 12, energy: -8 }, when: { days: [5, 6], from: 15, to: 20 } }
    ],
    ph_choba: [
      { id: 'ph_uniport_lib', label: 'Study at the Uniport library', mins: 120, cost: 300, fx: { energy: -10, fun: -5 }, xp: { tech: 4 }, when: { from: 8, to: 20 } },
      { id: 'ph_choba_eat', label: 'Eat at a Choba student canteen', mins: 30, cost: 1200, fx: { hunger: 45 } },
      { id: 'ph_choba_gig', label: 'Type projects for students', mins: 120, earn: 2200, fx: { energy: -8 }, xp: { tech: 2 }, gig: true, when: { from: 8, to: 22 } }
    ],
    ph_rumuokoro: [
      { id: 'ph_carniriv', label: 'Port Harcourt carnival (Carniriv)', mins: 300, cost: 5000, fx: { fun: 60, social: 35, energy: -25 }, event: true, when: { months: [11], days: [4,5,6], from: 14, to: 24 } },
      { id: 'ph_pleasure', label: 'Relax at Pleasure Park', mins: 120, cost: 1000, fx: { fun: 25, social: 10, stress: -10 }, when: { from: 9, to: 19 } },
      { id: 'ph_rumu_gig', label: 'Conduct buses at Rumuokoro park', mins: 180, earn: 2800, fx: { energy: -18, hygiene: -10 }, xp: { hustle: 2 }, gig: true, when: { from: 5, to: 21 } }
    ],
    ph_gra: [
      { id: 'ph_night', label: 'Night out in GRA', mins: 240, cost: 12000, fx: { fun: 55, social: 40, energy: -35, hygiene: -15 }, special: 'club', when: { days: [4,5], from: 21, to: 24 } },
      { id: 'ph_gra_film', label: 'Watch a film at the PH mall', mins: 150, cost: 4500, fx: { fun: 40, social: 10, stress: -10 }, when: { from: 11, to: 23 } },
      { id: 'ph_gra_gig', label: 'Valet parking in GRA', mins: 180, earn: 3500, fx: { energy: -12 }, xp: { charisma: 1 }, gig: true, when: { from: 17, to: 24 } },
      { id: 'ph_obiwali', label: 'See a show at the cultural centre', mins: 120, cost: 3000, fx: { fun: 26, social: 10 }, when: { from: 16, to: 22 } },
      { id: 'ph_garrison', label: 'Buy roasted corn and ube at Garrison junction', mins: 30, cost: 900, fx: { hunger: 30, fun: 4 }, when: { from: 10, to: 22 } }
    ],
    ph_transamadi: [
      { id: 'ph_canteen', label: 'Eat at a yard canteen', mins: 30, cost: 1500, fx: { hunger: 45 } },
      { id: 'ph_yard_gig', label: 'Day labour at a Trans-Amadi yard', mins: 300, earn: 4500, fx: { energy: -30, hygiene: -15 }, xp: { craft: 2, fitness: 1 }, gig: true, when: { days: [0,1,2,3,4,5], from: 6, to: 15 } },
      { id: 'ph_zoo', label: 'Visit the zoo', mins: 90, cost: 1500, fx: { fun: 20, stress: -6 }, when: { from: 9, to: 17 } },
      { id: 'ph_cranes', label: 'Watch the cranes at the river port', mins: 45, fx: { fun: 8 }, when: { from: 7, to: 18 } }
    ],
    ph_dline: [
      { id: 'ph_mile1_food', label: 'Buy foodstuff at Mile 1 (7 meals)', mins: 60, cost: 6000, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'ph_mile1_gig', label: 'Carry loads at Mile 1 market', mins: 180, earn: 2500, fx: { energy: -20, hygiene: -12 }, xp: { hustle: 2, fitness: 1 }, gig: true, when: { from: 7, to: 18 } }
    ],
    ph_oldgra: [
      { id: 'ph_bole', label: 'Eat bole and fish', mins: 45, cost: 2500, fx: { hunger: 50, fun: 10 } },
      { id: 'ph_bolegame', label: 'Work the bole grill (mini-game)', mins: 180, fx: { energy: -18, hygiene: -12, stress: 5, hunger: 20 }, xp: { cooking: 3, hustle: 1 }, gig: true, minigame: 'bole', when: { from: 11, to: 22 } },
      { id: 'ph_isaac', label: 'Walk in Isaac Boro Park', mins: 60, fx: { fun: 12, stress: -8 }, when: { from: 7, to: 19 } },
      { id: 'ph_oldgra_gig', label: 'Run errands in Old GRA', mins: 150, earn: 2700, fx: { energy: -12 }, xp: { hustle: 2 }, gig: true, when: { from: 8, to: 19 } },
      { id: 'ph_govhouse', label: 'Walk past Brick House, the Government House', mins: 30, fx: { fun: 6 }, when: { from: 8, to: 17 } }
    ],
    ph_borokiri: [
      { id: 'ph_waterfront', label: 'Watch the boats at the waterfront', mins: 60, fx: { fun: 15, stress: -8 }, when: { from: 6, to: 19 } },
      { id: 'ph_fish_gig', label: 'Help fishermen land the catch', mins: 180, earn: 2600, fx: { energy: -20, hygiene: -15 }, xp: { fitness: 1, hustle: 1 }, gig: true, when: { from: 5, to: 12 } },
      { id: 'ph_beach', label: 'Relax at the tourist beach', mins: 120, cost: 1000, fx: { fun: 26, stress: -14, hygiene: -6 }, when: { from: 8, to: 18 } },
      { id: 'ph_bonny', label: 'Take the boat to Bonny Island and back', mins: 300, cost: 12000, fx: { fun: 34, stress: -10, energy: -18 }, when: { from: 7, to: 12 } }
    ],
    acc_airport: [
      { id: 'acc_air_spot', label: 'Watch the planes at Kotoka', mins: 45, fx: { fun: 10 }, when: { from: 7, to: 20 } },
      { id: 'acc_air_gig', label: 'Push luggage trolleys at arrivals', mins: 180, earn: 2400, fx: { energy: -14 }, xp: { hustle: 1 }, gig: true, when: { from: 6, to: 22 } }
    ],
    acc_legon: [
      { id: 'acc_legon_walk', label: 'Walk the Legon campus', mins: 60, fx: { fun: 8, stress: -6 }, when: { from: 7, to: 19 } },
      { id: 'acc_legon_gig', label: 'Type assignments for students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 21 } }
    ],
    acc_eastlegon: [
      { id: 'acc_el_brunch', label: 'Brunch at an East Legon café', mins: 60, cost: 12000, fx: { hunger: 30, fun: 10, social: 6 }, when: { from: 9, to: 15 } },
      { id: 'acc_el_gig', label: 'Wash cars for the big houses', mins: 180, earn: 2200, fx: { energy: -14, hygiene: -8 }, gig: true, when: { from: 7, to: 17 } }
    ],
    acc_circle: [
      { id: 'acc_circle_kenkey', label: 'Kenkey, fried fish and shito', mins: 30, cost: 1800, fx: { hunger: 34 }, when: { from: 6, to: 22 } },
      { id: 'acc_circle_gig', label: 'Call passengers for a trotro (mate)', mins: 180, earn: 2000, fx: { energy: -12, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 5, to: 21 } }
    ],
    acc_osu: [
      { id: 'acc_osu_night', label: 'Night out on Oxford Street', mins: 240, cost: 18000, fx: { fun: 55, social: 40, energy: -35, hygiene: -15 }, special: 'club', when: { days: [4,5], from: 21, to: 24 } },
      { id: 'acc_osu_kelewele', label: 'Kelewele from a street stall', mins: 15, cost: 1300, fx: { hunger: 14, fun: 4 }, when: { from: 16, to: 24 } },
      { id: 'acc_osu_gig', label: 'Hand out flyers on Oxford Street', mins: 120, earn: 1600, fx: { energy: -8, social: 4 }, gig: true, when: { from: 12, to: 22 } }
    ],
    acc_labadi: [
      { id: 'acc_labadi_beach', label: 'An afternoon on La beach', mins: 120, cost: 1300, fx: { fun: 26, stress: -14, hygiene: -6 }, when: { from: 8, to: 18 } },
      { id: 'acc_labadi_horse', label: 'A horse ride along the sand', mins: 30, cost: 6500, fx: { fun: 16 }, when: { from: 9, to: 17 } },
      { id: 'acc_labadi_gig', label: 'Rent out beach chairs', mins: 180, earn: 2200, fx: { energy: -10 }, gig: true, when: { days: [4,5,6], from: 9, to: 18 } }
    ],
    acc_central: [
      { id: 'acc_central_square', label: 'Walk Independence Square to the Black Star Gate', mins: 45, fx: { fun: 10 }, sight: true, when: { from: 7, to: 19 } },
      { id: 'acc_central_gig', label: 'Carry loads at Makola (kayayo)', mins: 180, earn: 2000, fx: { energy: -18, hygiene: -10 }, xp: { fitness: 1 }, gig: true, when: { days: [0,1,2,3,4,5], from: 6, to: 17 } }
    ],
    acc_jamestown: [
      { id: 'acc_jt_canoes', label: 'Watch the canoes come in', mins: 45, fx: { fun: 10, stress: -6 }, when: { from: 6, to: 18 } },
      { id: 'acc_jt_gig', label: 'Help the fishermen haul the nets', mins: 180, earn: 2400, fx: { energy: -18, hygiene: -14 }, xp: { fitness: 1 }, gig: true, when: { from: 5, to: 12 } }
    ],
    acc_korlebu: [
      { id: 'acc_kb_waakye', label: 'Waakye from the hospital gate', mins: 30, cost: 1300, fx: { hunger: 32 }, when: { from: 6, to: 14 } },
      { id: 'acc_kb_gig', label: 'Porter shift at the hospital', mins: 180, earn: 2000, fx: { energy: -12 }, gig: true, when: { from: 7, to: 19 } }
    ],
    // Calabar (rules 61).
    cb_tinapa: [
      { id: 'cb_tinapa_gig', label: 'Help set up for a film shoot at the Tinapa studio', mins: 180, earn: 2400, fx: { energy: -12, fun: 6 }, xp: { craft: 1 }, gig: true, when: { from: 8, to: 18 } }
    ],
    cb_airport: [
      { id: 'cb_airport_gig', label: 'Help passengers with their bags at the airport', mins: 180, earn: 2200, fx: { energy: -14 }, xp: { fitness: 1 }, gig: true, when: { from: 6, to: 20 } }
    ],
    cb_akim: [
      { id: 'cb_akim_gig', label: 'Wash cars at the Ikot Ansa junction', mins: 180, earn: 1900, fx: { energy: -14, hygiene: -10 }, xp: { fitness: 1 }, gig: true, when: { from: 7, to: 18 } }
    ],
    cb_unical: [
      { id: 'cb_unical_gig', label: 'Type and print projects for UNICAL final-year students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 20 } }
    ],
    cb_diamond: [
      { id: 'cb_diamond_gig', label: 'Garden work at an old Diamond Hill house', mins: 180, earn: 2000, fx: { energy: -14, hygiene: -8 }, xp: { craft: 1 }, gig: true, when: { from: 7, to: 16 } }
    ],
    cb_watt: [
      { id: 'cb_watt_food', label: 'Buy foodstuff at Watt Market (7 meals)', mins: 60, cost: 4400, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'cb_watt_gig', label: 'Carry loads for traders at Watt Market', mins: 180, earn: 2000, fx: { energy: -16, hygiene: -8 }, xp: { fitness: 1 }, gig: true, when: { from: 6, to: 18 } }
    ],
    cb_marina: [
      { id: 'cb_marina_gig', label: 'Sell cold zobo and water on the Marina', mins: 180, earn: 1900, fx: { energy: -10, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 10, to: 20 } }
    ],
    // Ibadan and Enugu (rules 59).
    ib_ui: [
      { id: 'ib_ui_walk', label: 'Walk the UI campus from Trenchard Hall to the zoo', mins: 60, fx: { fun: 8, stress: -6 }, when: { from: 7, to: 19 } },
      { id: 'ib_ui_gig', label: 'Run a photocopy and binding stand for UI students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 20 } }
    ],
    ib_bodija: [
      { id: 'ib_bodija_food', label: 'Buy foodstuff at Bodija Market (7 meals)', mins: 60, cost: 4200, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'ib_bodija_gig', label: 'Carry loads for traders at Bodija Market (alabaru)', mins: 180, earn: 2000, fx: { energy: -16, hygiene: -8 }, xp: { fitness: 1 }, gig: true, when: { from: 6, to: 18 } }
    ],
    ib_mapo: [
      { id: 'ib_mapo_gig', label: "Fold and stack adire cloth for the Oja'ba sellers", mins: 120, earn: 1600, fx: { energy: -8 }, xp: { craft: 1 }, gig: true, when: { from: 8, to: 18 } },
      { id: 'ib_mapo_view', label: 'Climb Mapo hill and look over the brown roofs', mins: 45, fx: { fun: 10, stress: -6, energy: -4 }, when: { from: 7, to: 19 } }
    ],
    ib_dugbe: [
      { id: 'ib_dugbe_gig', label: 'Sell recharge cards and phone accessories at Dugbe', mins: 180, earn: 2200, fx: { energy: -10, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 8, to: 19 } }
    ],
    ib_iwo: [
      { id: 'ib_iwo_gig', label: 'Call passengers for the Lagos buses at Iwo Road', mins: 180, earn: 2000, fx: { energy: -12, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 5, to: 19 } }
    ],
    en_ogbete: [
      { id: 'en_ogbete_food', label: 'Buy foodstuff at Ogbete Main Market (7 meals)', mins: 60, cost: 4400, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'en_ogbete_gig', label: 'Push a wheelbarrow of goods through Ogbete Market', mins: 180, earn: 2000, fx: { energy: -16, hygiene: -8 }, xp: { fitness: 1 }, gig: true, when: { from: 7, to: 18 } }
    ],
    en_nsukka: [
      { id: 'en_nsukka_gig', label: 'Type and print projects for UNN final-year students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 20 } }
    ],
    en_newhaven: [
      { id: 'en_newhaven_gig', label: 'Sell cold zobo and water at the Ogui junction', mins: 180, earn: 1900, fx: { energy: -10, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 9, to: 19 } }
    ],
    ib_agodi: [
      { id: 'ib_agodi_gig', label: 'Carry files and run errands at the Secretariat', mins: 180, earn: 2000, fx: { energy: -10 }, xp: { hustle: 1 }, gig: true, when: { from: 8, to: 16 } }
    ],
    ib_ringroad: [
      { id: 'ib_ringroad_gig', label: 'Wash cars at the Challenge junction', mins: 180, earn: 1900, fx: { energy: -14, hygiene: -10 }, xp: { fitness: 1 }, gig: true, when: { from: 7, to: 18 } }
    ],
    en_independence: [
      { id: 'en_indep_gig', label: 'Hand out flyers for a new restaurant near Okpara Square', mins: 120, earn: 1500, fx: { energy: -8, social: 4 }, xp: { charisma: 1 }, gig: true, when: { from: 10, to: 19 } }
    ],
    en_emene: [
      { id: 'en_emene_gig', label: 'Help passengers with their bags at the airport', mins: 180, earn: 2200, fx: { energy: -14 }, xp: { fitness: 1 }, gig: true, when: { from: 6, to: 20 } }
    ],
    en_gra: [
      { id: 'en_gra_gig', label: 'Garden work at an old GRA bungalow', mins: 180, earn: 2000, fx: { energy: -14, hygiene: -8 }, xp: { craft: 1 }, gig: true, when: { from: 7, to: 16 } }
    ],
    en_uwani: [
      { id: 'en_uwani_gig', label: 'Sell boiled groundnuts and okpa at Uwani market', mins: 180, earn: 1900, fx: { energy: -10, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 8, to: 19 } }
    ],
    en_ngwo: [
      { id: 'en_ngwo_gig', label: 'Guide visitors down to the waterfall cave', mins: 120, earn: 1800, fx: { energy: -10, social: 4 }, xp: { charisma: 1 }, gig: true, when: { from: 9, to: 16 } },
      { id: 'en_ngwo_walk', label: 'Walk under the tall pines at Ngwo', mins: 60, fx: { fun: 12, stress: -10, energy: -6 }, when: { from: 7, to: 18 } }
    ],
    // Cape Coast (rules 28).
    cc_kakum: [
      { id: 'cc_kak_birds', label: 'Bird-watching at the forest edge at dawn', mins: 60, fx: { fun: 10, stress: -10 }, when: { from: 5, to: 9 } },
      { id: 'cc_kak_gig', label: 'Carry water and snacks for the tour groups', mins: 180, earn: 2000, fx: { energy: -14 }, xp: { fitness: 1 }, gig: true, when: { from: 7, to: 16 } }
    ],
    cc_ucc: [
      { id: 'cc_ucc_walk', label: 'Walk the hill campus and look out to sea', mins: 60, fx: { fun: 8, stress: -6 }, when: { from: 7, to: 19 } },
      { id: 'cc_ucc_gig', label: 'Type and print theses for final-year students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 21 } }
    ],
    cc_town: [
      { id: 'cc_town_kenkey', label: 'Fante kenkey and fried fish with pepper', mins: 30, cost: 1700, fx: { hunger: 34 }, when: { from: 6, to: 21 } },
      { id: 'cc_town_gig', label: 'Call passengers at the lorry station (mate)', mins: 180, earn: 2000, fx: { energy: -12, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 5, to: 19 } }
    ],
    cc_elmina: [
      { id: 'cc_elm_canoes', label: 'Watch the canoes come in on the lagoon', mins: 45, fx: { fun: 10, stress: -6 }, when: { from: 6, to: 12 } },
      { id: 'cc_elm_gig', label: 'Help pull the canoes up the beach', mins: 180, earn: 2200, fx: { energy: -18, hygiene: -12 }, xp: { fitness: 1 }, gig: true, when: { from: 5, to: 12 } }
    ],
    // Kumasi (rules 25).
    kum_airport: [
      { id: 'kum_air_spot', label: 'Watch the planes at Kumasi airport', mins: 45, fx: { fun: 8 }, when: { from: 7, to: 19 } },
      { id: 'kum_air_gig', label: 'Load bags for the airport taxis', mins: 180, earn: 2200, fx: { energy: -14 }, xp: { hustle: 1 }, gig: true, when: { from: 6, to: 20 } }
    ],
    kum_manhyia: [
      { id: 'kum_man_walk', label: 'Walk the palace grounds and the old trees', mins: 45, fx: { fun: 8, stress: -6 }, when: { from: 8, to: 18 } },
      { id: 'kum_man_gig', label: 'Sweep the festival grounds after a durbar', mins: 120, earn: 1600, fx: { energy: -10 }, gig: true, when: { from: 7, to: 17 } }
    ],
    kum_bantama: [
      { id: 'kum_bt_fufu', label: 'Fufu and goat light soup at a corner chop bar', mins: 30, cost: 2600, fx: { hunger: 40 }, when: { from: 11, to: 21 } },
      { id: 'kum_bt_gig', label: 'Porter shift at Komfo Anokye hospital', mins: 180, earn: 2000, fx: { energy: -12 }, gig: true, when: { from: 7, to: 19 } }
    ],
    kum_kejetia: [
      { id: 'kum_kej_kenkey', label: 'Kenkey and fried fish at the lorry park', mins: 30, cost: 1700, fx: { hunger: 34 }, when: { from: 6, to: 21 } },
      { id: 'kum_kej_gig', label: 'Carry loads through the market (kayayo)', mins: 180, earn: 2000, fx: { energy: -18, hygiene: -10 }, xp: { fitness: 1 }, gig: true, when: { days: [0,1,2,3,4,5], from: 6, to: 17 } }
    ],
    ctn_waterfront: [
      { id: 'ctn_wf_busk', label: 'Busk for the tourists by the clock tower', mins: 120, earn: 2200, fx: { energy: -8, fun: 6 }, xp: { music: 1 }, gig: true, when: { from: 10, to: 20 }, minRules: 42 },
      { id: 'ctn_wf_seals', label: 'Watch the seals by the harbour', mins: 30, fx: { fun: 8, stress: -3 }, when: { from: 7, to: 20 }, minRules: 42 }
    ],
    ctn_citybowl: [
      { id: 'ctn_cb_long', label: 'A night out on Long Street', mins: 180, cost: 6000, fx: { fun: 24, social: 14, energy: -14 }, when: { from: 19, to: 24 }, minRules: 42 },
      { id: 'ctn_cb_garden', label: 'Walk the Company\'s Garden', mins: 45, fx: { fun: 6, stress: -6 }, when: { from: 7, to: 19 }, minRules: 42 }
    ],
    ctn_obs: [
      { id: 'ctn_ob_tutor', label: 'Tutor a first-year for an afternoon', mins: 180, earn: 2400, fx: { energy: -8, social: 4 }, xp: { tech: 1 }, gig: true, when: { from: 13, to: 20 }, minRules: 42 }
    ],
    ctn_campsbay: [
      { id: 'ctn_cbay_sun', label: 'Sundowners on the beach', mins: 90, cost: 3000, fx: { fun: 16, social: 8, stress: -8 }, when: { from: 16, to: 21 }, minRules: 42 }
    ],
    kum_adum: [
      { id: 'kum_adum_walk', label: 'Window-shop down the Adum streets', mins: 60, fx: { fun: 8 }, when: { from: 8, to: 19 } },
      { id: 'kum_adum_gig', label: 'Sell airtime cards at a junction', mins: 180, earn: 1800, fx: { energy: -10, social: 4 }, xp: { hustle: 1 }, gig: true, when: { from: 7, to: 19 } }
    ],
    kum_knust: [
      { id: 'kum_kn_walk', label: 'Walk the KNUST campus under the trees', mins: 60, fx: { fun: 8, stress: -6 }, when: { from: 7, to: 19 } },
      { id: 'kum_kn_gig', label: 'Print and bind project work for students', mins: 120, earn: 1800, fx: { energy: -8 }, xp: { tech: 1 }, gig: true, when: { from: 9, to: 21 } }
    ],
    kum_asokwa: [
      { id: 'kum_as_ball', label: 'Kick ball with the boys on a dusty pitch', mins: 60, fx: { fun: 14, energy: -12, social: 6 }, xp: { fitness: 1 }, when: { from: 15, to: 19 } },
      { id: 'kum_as_gig', label: 'Hand tools to the fitters at a workshop', mins: 180, earn: 2200, fx: { energy: -14, hygiene: -10 }, xp: { craft: 1 }, gig: true, when: { days: [0,1,2,3,4,5], from: 7, to: 17 } }
    ],
    kum_ahodwo: [
      { id: 'kum_ah_brunch', label: 'Brunch at a hotel café in Ahodwo', mins: 60, cost: 11000, fx: { hunger: 30, fun: 10, social: 6 }, when: { from: 9, to: 15 } },
      { id: 'kum_ah_gig', label: 'Wash cars for the big houses', mins: 180, earn: 2200, fx: { energy: -14, hygiene: -8 }, gig: true, when: { from: 7, to: 17 } }
    ],
    kum_bosomtwe: [
      { id: 'kum_bos_view', label: 'Look over the crater lake from the rim', mins: 30, fx: { fun: 10, stress: -8 }, when: { from: 7, to: 18 } },
      { id: 'kum_bos_gig', label: 'Help the fishermen bring in the nets', mins: 180, earn: 2200, fx: { energy: -16, hygiene: -10 }, xp: { fitness: 1 }, gig: true, when: { from: 6, to: 12 } }
    ],
    mushin: [
      { id: 'mushin_boxing', label: 'Train at a boxing gym', mins: 90, cost: 1500, fx: { energy: -22, hygiene: -20, stress: -12, fun: 10 }, xp: { fitness: 4 }, sport: 'boxing', when: { from: 6, to: 20 } },
      { id: 'mushin_snooker', label: 'Snooker and pool at the joint', mins: 90, cost: 1000, fx: { fun: 25, social: 20 }, sport: 'snooker', when: { from: 12, to: 24 } },
      { id: 'mushin_arm', label: 'Arm-wrestling challenge at the bar (stake ₦2,000, win ₦5,000)', mins: 30, cost: 2000, fx: { fun: 15, social: 15, energy: -5 }, sport: 'armwrestling', special: 'compete', compete: { skill: 'fitness', prize: 5000, name: 'arm-wrestling' }, when: { from: 18, to: 24 } },
      { id: 'mushin_market', label: 'Buy foodstuff at the local market (7 meals)', mins: 45, cost: 4800, special: 'pantry7', when: { from: 7, to: 20 } },
      { id: 'mushin_mamaput', label: 'Eat at Mama Put', mins: 30, cost: 1200, fx: { hunger: 45 } },
      { id: 'mushin_barber', label: 'Gist at the barbershop', mins: 60, fx: { social: 20, fun: 5 }, xp: { charisma: 2 } },
      { id: 'mushin_water', label: 'Sell pure water in go-slow', mins: 120, earn: 1800, fx: { energy: -15, hygiene: -10 }, xp: { hustle: 3 }, gig: true, when: { from: 7, to: 20 } },
      { id: 'mushin_football', label: 'Street football', mins: 60, fx: { fun: 25, energy: -15, hygiene: -20, stress: -8 }, xp: { fitness: 3 }, when: { from: 6, to: 19 } }
    ],
    yaba: [
      { id: 'yaba_makoko', label: 'Boat tour of Makoko, the floating community, with a resident guide (visit respectfully)', mins: 150, cost: 5000, fx: { fun: 15, social: 15, stress: -5 }, xp: { charisma: 1 }, sight: true, when: { from: 9, to: 16 } },
      { id: 'yaba_esports', label: 'E-sports: FIFA tournament at a gaming lounge (₦3,000 entry)', mins: 240, cost: 3000, fx: { fun: 40, social: 20, energy: -10 }, xp: { tech: 1 }, sport: 'esports', special: 'compete', compete: { skill: 'tech', prize: 25000, name: 'FIFA tournament' }, when: { days: [5], from: 14, to: 20 } },
      { id: 'yaba_chess', label: 'Chess and Scrabble club', mins: 120, fx: { fun: 15, social: 15, stress: -5 }, xp: { tech: 2, charisma: 1 }, sport: 'chess', when: { days: [2, 5], from: 16, to: 20 } },
      { id: 'yaba_scrabble', label: 'Scrabble tournament (₦1,000 entry)', mins: 180, cost: 1000, fx: { fun: 20, social: 15 }, xp: { tech: 1 }, sport: 'scrabble', special: 'compete', compete: { skill: 'tech', prize: 15000, name: 'Scrabble tournament' }, when: { days: [6], from: 11, to: 17 } },
      { id: 'yaba_basketball', label: 'Pickup basketball at the court', mins: 90, fx: { fun: 25, social: 15, energy: -20, hygiene: -20 }, xp: { fitness: 3 }, sport: 'basketball', when: { from: 16, to: 20 } },
      { id: 'yaba_typing', label: 'Type assignments for students', mins: 120, earn: 2000, fx: { energy: -8 }, xp: { tech: 2 }, gig: true, when: { from: 8, to: 22 } },
      { id: 'yaba_tejuosho', label: 'Buy foodstuff at Tejuosho (7 meals)', mins: 60, cost: 5000, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'yaba_buka', label: 'Eat at a Yaba buka', mins: 30, cost: 1500, fx: { hunger: 45 } },
      { id: 'yaba_library', label: 'Study at the library', mins: 120, cost: 500, fx: { energy: -10, fun: -5 }, xp: { tech: 4 }, when: { from: 8, to: 20 } },
      { id: 'yaba_enrol', label: 'Enrol at UNILAG (part-time)', mins: 60, cost: 150000, special: 'enrol' },
      { id: 'yaba_lecture', label: 'Attend lectures', mins: 180, fx: { energy: -15, fun: -5 }, xp: { tech: 2, charisma: 1 }, special: 'lecture', when: { days: [0,1,2,3,4], from: 8, to: 17 } },
      { id: 'yaba_ielts', label: 'IELTS prep class', mins: 120, cost: 3000, fx: { energy: -10 }, xp: { charisma: 2 }, special: 'ielts_prep', when: { from: 9, to: 19 } },
      { id: 'yaba_hackathon', label: 'Weekend hackathon', mins: 240, fx: { social: 25, energy: -25, fun: 15 }, xp: { tech: 8 }, special: 'hackathon', when: { days: [5,6], from: 9, to: 18 } },
      { id: 'yaba_cchub', label: 'Startup meetup at the Yaba tech hub', mins: 150, fx: { social: 20, fun: 10, energy: -10 }, xp: { tech: 3, charisma: 2 }, when: { days: [1,3], from: 17, to: 21 } },
    ],
    surulere: [
      { id: 'suru_npfl', label: 'Watch an NPFL league match at Teslim Balogun Stadium', mins: 150, cost: 2000, fx: { fun: 35, social: 25, stress: -8 }, sport: 'football', when: { days: [6], from: 15, to: 19 } },
      { id: 'suru_5aside', label: 'Five-a-side tournament (team entry ₦2,000)', mins: 150, cost: 2000, fx: { fun: 35, social: 25, energy: -25, hygiene: -25 }, xp: { fitness: 3 }, sport: 'football', special: 'compete', compete: { skill: 'fitness', prize: 20000, name: 'five-a-side' }, when: { days: [5], from: 9, to: 14 } },
      { id: 'suru_track', label: 'Athletics: sprints on the Teslim Balogun track', mins: 90, fx: { energy: -22, hygiene: -20, stress: -10 }, xp: { fitness: 4 }, sport: 'athletics', when: { from: 6, to: 10 } },
      { id: 'suru_wrestling', label: 'Wrestling, judo and weightlifting at the youth centre', mins: 90, cost: 1000, fx: { energy: -22, hygiene: -20, stress: -8 }, xp: { fitness: 4 }, sport: 'wrestling', when: { days: [0, 1, 2, 3, 4, 5], from: 15, to: 20 } },
      { id: 'suru_danfo', label: 'Drive a danfo: the Ojuelegba run (mini-game)', mins: 180, fx: { energy: -18, stress: 8, hygiene: -10 }, xp: { hustle: 2 }, gig: true, minigame: 'danfo', when: { from: 6, to: 21 } },
      { id: 'suru_match', label: 'Super Eagles match at the National Stadium', mins: 180, cost: 3000, fx: { fun: 40, social: 25, stress: -10 }, event: true, when: { days: [5], from: 15, to: 19 } },
      { id: 'suru_recharge', label: 'Sell recharge cards by the stadium', mins: 180, earn: 2300, fx: { energy: -10, social: 5 }, xp: { hustle: 3 }, gig: true, when: { from: 7, to: 21 } },
      { id: 'suru_market', label: 'Buy foodstuff at the market (7 meals)', mins: 45, cost: 5000, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'suru_amala', label: 'Eat amala and ewedu', mins: 45, cost: 1800, fx: { hunger: 55, fun: 5 } },
      { id: 'suru_stadium', label: 'Train at the National Stadium', mins: 90, fx: { energy: -20, fun: 10, hygiene: -25, stress: -10 }, xp: { fitness: 5 }, when: { from: 6, to: 19 } },
      { id: 'suru_studio', label: 'Book studio time', mins: 120, cost: 5000, fx: { fun: 15, energy: -10 }, xp: { music: 6 }, when: { from: 10, to: 23 } },
      { id: 'suru_theatre', label: 'See a play at the National Theatre', mins: 150, cost: 3000, fx: { fun: 35, social: 10, stress: -8 }, xp: { charisma: 1 }, when: { days: [4,5,6], from: 15, to: 22 } },
      { id: 'suru_danceoff', label: 'Owambe dance-off (mini-game)', mins: 120, cost: 3000, fx: { fun: 35, social: 30, hunger: 40, energy: -25 }, xp: { charisma: 2, fitness: 1 }, minigame: 'dance', when: { days: [5], from: 12, to: 20 } },
      { id: 'suru_peppersoup', label: 'Pepper soup and asun at the joint', mins: 60, cost: 4000, fx: { hunger: 50, social: 15, fun: 10 }, when: { from: 17, to: 24 } },
      { id: 'suru_dec_wedding', label: 'December wedding owambe (aso-ebi season)', mins: 300, cost: 10000, fx: { fun: 55, social: 55, hunger: 70, energy: -25 }, xp: { charisma: 2 }, special: 'owambe', event: true, dec: true, when: { months: [11], days: [5, 6], from: 11, to: 20 } },
      { id: 'suru_owambe', label: 'Attend an owambe', mins: 240, cost: 3000, fx: { fun: 40, social: 40, hunger: 60, energy: -20 }, xp: { charisma: 2 }, special: 'owambe', when: { days: [5], from: 12, to: 19 } }
    ],
    ikeja: [
      { id: 'ikeja_newair_labour', label: 'Day shift on the apron crew at the new international airport', mins: 540, earn: 4500, fx: { energy: -45, hygiene: -30, stress: 10 }, xp: { hustle: 2 }, gig: true, when: { days: [1,2,3,4,5,6], from: 7, to: 9 } },
      { id: 'ikeja_newair_tour', label: 'Watch the planes from the new terminal viewing deck', mins: 90, cost: 1000, fx: { fun: 10, stress: -5 }, when: { from: 9, to: 17 } },
      { id: 'ikeja_kalakuta', label: 'Kalakuta Republic Museum: Fela\'s home and the story of Afrobeat', mins: 90, cost: 2000, fx: { fun: 25, stress: -8 }, xp: { music: 2 }, sight: true, when: { from: 10, to: 18 } },
      { id: 'ikeja_jjt', label: 'Unwind at Johnson Jakande Tinubu (JJT) Park', mins: 60, fx: { fun: 12, stress: -12 }, sight: true, when: { from: 9, to: 19 } },
      { id: 'ikeja_tabletennis', label: 'Table tennis at the community centre', mins: 60, cost: 500, fx: { fun: 20, social: 15, energy: -8 }, xp: { fitness: 2 }, sport: 'tabletennis', when: { from: 10, to: 20 } },
      { id: 'ikeja_badminton', label: 'Badminton at the indoor hall', mins: 60, cost: 1500, fx: { fun: 20, energy: -12, hygiene: -10 }, xp: { fitness: 2 }, sport: 'badminton', when: { from: 9, to: 20 } },
      { id: 'ikeja_ayo', label: 'Ayo olopon, ludo and draughts with the elders', mins: 60, fx: { fun: 15, social: 25, stress: -8 }, xp: { charisma: 1 }, sport: 'ayo', when: { from: 10, to: 19 } },
      { id: 'ikeja_air_lounge', label: 'Premium lounge: shower, buffet, quiet', mins: 60, cost: 30000, fx: { hunger: 40, hygiene: 25, energy: 10, stress: -12, fun: 6 } },
      { id: 'ikeja_air_spot', label: 'Plane-spotting at the apron window', mins: 30, fx: { fun: 6, stress: -3 } },
      { id: 'ikeja_felabration', label: 'Felabration night at the Shrine', mins: 300, cost: 5000, fx: { fun: 70, social: 40, energy: -25, stress: -15 }, xp: { music: 3 }, special: 'club', event: true, when: { months: [9], from: 19, to: 24 } },
      { id: 'ikeja_cv_learn', label: 'Learn repairs at Computer Village', mins: 120, cost: 1000, fx: { energy: -10 }, xp: { craft: 5 }, when: { days: [0,1,2,3,4,5], from: 9, to: 18 } },
      { id: 'ikeja_cv_gig', label: 'Fix phones for walk-ins', mins: 120, earn: 2600, fx: { energy: -10 }, xp: { craft: 3 }, gig: true, req: { craft: 2 }, when: { from: 9, to: 19 } },
      { id: 'ikeja_cinema', label: 'Watch a film at the mall', mins: 150, cost: 4000, fx: { fun: 40, social: 10, stress: -10 }, when: { from: 11, to: 23 } },
      { id: 'ikeja_ielts', label: 'Sit the IELTS exam', mins: 240, cost: 320000, special: 'ielts_exam', when: { days: [5], from: 8, to: 12 } },
      { id: 'ikeja_super', label: 'Supermarket shop at the mall (7 meals)', mins: 60, cost: 7000, special: 'pantry7', when: { from: 9, to: 21 } },
      { id: 'ikeja_dubai', label: 'Weekend in Dubai on your private jet', mins: 2880, cost: 2500000, fx: { fun: 80, social: 40, stress: -40 }, needsVehicle: 'jet' },
      { id: 'ikeja_shrine', sight: true, label: 'Live Afrobeat at the New Afrika Shrine', mins: 180, cost: 2000, fx: { fun: 40, social: 25, stress: -10, energy: -15 }, when: { days: [3,4,5,6], from: 20, to: 24 } },
      { id: 'ikeja_park', label: 'Picnic at Ndubuisi Kanu Park', mins: 90, fx: { fun: 15, social: 10, stress: -12 }, when: { from: 7, to: 19 } },
      { id: 'ikeja_suya', label: 'Suya by the roadside', mins: 30, cost: 1500, fx: { hunger: 35, fun: 5 }, when: { from: 17, to: 24 } }
    ],
    oshodi: [
      { id: 'oshodi_hawkgame', label: 'Hawk in the go-slow (mini-game)', mins: 180, fx: { energy: -20, hygiene: -15, stress: 6 }, xp: { hustle: 4 }, gig: true, minigame: 'hawk', when: { from: 6, to: 21 } },
      { id: 'oshodi_hawk', label: 'Hawk in traffic', mins: 180, earn: 2800, fx: { energy: -20, hygiene: -15, stress: 6 }, xp: { hustle: 4 }, gig: true, when: { from: 6, to: 21 } },
      { id: 'oshodi_market', label: 'Buy foodstuff (7 meals)', mins: 60, cost: 4500, special: 'pantry7' },
      { id: 'oshodi_bukka', label: 'Eat at a bukka', mins: 30, cost: 1000, fx: { hunger: 40 } }
    ],
    island: [
      { id: 'island_jrandle', label: 'J. Randle Centre for Yoruba Culture and History', mins: 90, cost: 2500, fx: { fun: 22, stress: -8 }, xp: { charisma: 1 }, sight: true, when: { days: [1, 2, 3, 4, 5, 6], from: 10, to: 18 } },
      { id: 'island_cricket', label: 'Cricket at the Onikan ground', mins: 180, cost: 2000, fx: { fun: 25, social: 20, energy: -15 }, xp: { fitness: 2 }, sport: 'cricket', when: { days: [5, 6], from: 9, to: 16 } },
      { id: 'island_handball', label: 'Handball and volleyball at Mobolaji Johnson Arena', mins: 90, cost: 500, fx: { fun: 25, social: 20, energy: -18, hygiene: -15 }, xp: { fitness: 3 }, sport: 'handball', when: { from: 15, to: 20 } },
      { id: 'island_eyo', label: 'Watch the Eyo festival procession', mins: 240, fx: { fun: 45, social: 25, energy: -15 }, event: true, when: { months: [0], days: [5], from: 8, to: 16 } },
      { id: 'island_balogun', sight: true, label: 'Haggle at Balogun market', mins: 60, fx: { fun: 5, energy: -5 }, xp: { hustle: 3, charisma: 1 }, when: { days: [0,1,2,3,4,5], from: 8, to: 18 } },
      { id: 'island_worship', label: 'Worship at church or mosque', mins: 90, fx: { stress: -25, social: 15 } },
      { id: 'island_checkup', label: 'Check-up at General Hospital', mins: 120, cost: 8000, fx: { stress: -10, energy: 10 } },
      { id: 'island_welfare', label: 'Free meal at the church or mosque welfare', mins: 60, fx: { hunger: 40, stress: 5 }, special: 'welfare', when: { from: 7, to: 19 } },
      { id: 'island_alaaru', label: 'Carry loads at Balogun (alaaru)', mins: 180, earn: 2200, fx: { energy: -22, hygiene: -15 }, xp: { hustle: 3, fitness: 1 }, gig: true, when: { days: [0,1,2,3,4,5], from: 7, to: 18 } },
      { id: 'island_freedom', sight: true, label: 'Live music at Freedom Park', mins: 120, cost: 1000, fx: { fun: 30, social: 20, stress: -10 }, when: { from: 16, to: 23 } },
      { id: 'island_museum', sight: true, label: 'Visit the National Museum', mins: 90, cost: 500, fx: { fun: 12, stress: -5 }, xp: { charisma: 1 }, when: { days: [0,1,2,3,4,5], from: 9, to: 17 } },
      { id: 'island_dec_tbs', label: 'Homecoming concert at Tafawa Balewa Square', mins: 300, cost: 30000, fx: { fun: 85, social: 50, energy: -35, hygiene: -15 }, xp: { music: 1 }, special: 'club', event: true, dec: true, when: { months: [11], days: [4, 5, 6], from: 18, to: 24 } },
      { id: 'island_dec_food', label: 'December food village: jollof, suya, ofada and small chops', mins: 90, cost: 7000, fx: { hunger: 70, fun: 25, social: 15 }, event: true, dec: true, when: { months: [11], from: 12, to: 22 } },
      { id: 'island_ewa', label: 'Ewa agoyin and bread', mins: 30, cost: 1300, fx: { hunger: 45 } },
      // Harbour Live: the fountain and concert ground on its own island in the harbour (linked by three bridges).
      { id: 'isl_harbour_concert', label: 'Headline concert at Harbour Live', mins: 240, cost: 35000, fx: { fun: 35, social: 15, stress: -10, energy: -20 }, when: { days: [4, 5], from: 20, to: 24 } },
      { id: 'isl_harbour_fountain', label: 'Watch the musical fountain show', mins: 30, fx: { fun: 10, stress: -6 }, when: { from: 19, to: 23 } },
      { id: 'isl_harbour_bridges', label: 'Walk the lit link bridges at night', mins: 60, fx: { fun: 8, stress: -5, energy: -5 }, when: { from: 18, to: 24 } },
      { id: 'isl_harbour_food', label: 'Suya and chapman at the Harbour food court', mins: 45, cost: 4500, fx: { hunger: 35, fun: 4 } },
      { id: 'isl_harbour_club', label: 'Lagoon-view lounge at the Harbour private club', mins: 120, cost: 60000, fx: { fun: 20, social: 20, stress: -12 }, when: { from: 18, to: 24 } }
    ],
    vi: [
      { id: 'vi_eko_walk', label: 'Walk the Eko Atlantic sea wall at sunset', mins: 90, cost: 0, fx: { fun: 18, stress: -14, energy: -6 }, sight: true, when: { from: 16, to: 19 } },
      { id: 'vi_eko_brunch', label: 'Brunch on the Eko Atlantic boulevard', mins: 120, cost: 25000, fx: { fun: 22, social: 25, hunger: 50 }, when: { days: [5, 6], from: 11, to: 15 } },
      { id: 'vi_terra', label: 'VI arts centre: an exhibition, a play and Nigerian food', mins: 180, cost: 9000, fx: { fun: 35, hunger: 45, social: 15 }, xp: { charisma: 1 }, sight: true, when: { from: 11, to: 22 } },
      { id: 'vi_beachvolley', label: 'Beach volleyball on Bar Beach', mins: 90, fx: { fun: 30, social: 20, energy: -15, hygiene: -15 }, xp: { fitness: 2 }, sport: 'beachvolley', when: { from: 15, to: 19 } },
      { id: 'vi_darts', label: 'Darts and the match on the big screen at a sports bar', mins: 120, cost: 4000, fx: { fun: 30, social: 25 }, sport: 'darts', when: { from: 17, to: 24 } },
      { id: 'vi_club_late', label: 'Club after midnight: Amapiano till 5 a.m.', mins: 240, cost: 15000, fx: { fun: 60, social: 40, energy: -45, hygiene: -20 }, special: 'club', when: { days: [5, 6], from: 0, to: 4 } },
      { id: 'vi_spray', label: 'Spray money at the club (bottle service and a VIP table)', mins: 240, cost: 120000, fx: { fun: 75, social: 60, energy: -40, hygiene: -15 }, xp: { charisma: 2 }, special: 'spray', when: { days: [4, 5, 6], from: 22, to: 24 } },
      { id: 'vi_flex', label: 'Car meet: park and flex outside the club', mins: 90, fx: { social: 30, fun: 20 }, special: 'flex', when: { days: [4, 5, 6], from: 21, to: 24 } },
      { id: 'vi_appearance', label: 'Paid appearance at a club night (creators with 20k+ followers)', mins: 180, fx: { social: 35, fun: 25, energy: -25 }, xp: { charisma: 2 }, special: 'appearance', when: { days: [4, 5], from: 21, to: 24 } },
      { id: 'vi_brunch', label: 'Brunch and day drinks', mins: 180, cost: 18000, fx: { hunger: 55, fun: 30, social: 30 }, when: { days: [5, 6], from: 11, to: 16 } },
      { id: 'vi_suya', label: 'Late-night suya by the roadside', mins: 30, cost: 3000, fx: { hunger: 40, fun: 10 }, when: { from: 20, to: 24 } },
      { id: 'vi_landmark', sight: true, label: 'Beach day at the Oniru beach club: cabana and seafood grill', mins: 300, cost: 20000, fx: { fun: 50, social: 30, hunger: 45, stress: -20, hygiene: -10 }, when: { from: 11, to: 19 } },
      { id: 'vi_jetski', label: 'Jet ski ride off Oniru', mins: 60, cost: 25000, fx: { fun: 40, stress: -10, energy: -10 }, xp: { fitness: 1 }, when: { from: 11, to: 18 } },
      { id: 'vi_fashion', label: 'Fashion pop-up and art market', mins: 120, cost: 5000, fx: { fun: 25, social: 25 }, xp: { charisma: 1 }, when: { days: [5], from: 12, to: 19 } },
      { id: 'vi_dec_headline', label: 'Headline Afrobeats concert at Eko Convention Centre', mins: 300, cost: 60000, fx: { fun: 90, social: 55, energy: -40, hygiene: -15 }, xp: { music: 1 }, special: 'club', event: true, dec: true, when: { months: [11], days: [4, 5, 6], from: 19, to: 24 } },
      { id: 'vi_dec_vip', label: 'VIP table at the headline concert (bottle service)', mins: 300, cost: 450000, fx: { fun: 95, social: 70, energy: -40, hygiene: -15 }, xp: { charisma: 3 }, special: 'club', event: true, dec: true, when: { months: [11], days: [4, 5, 6], from: 19, to: 24 } },
      { id: 'vi_dec_afterparty', label: 'After-party till 5 a.m.', mins: 240, cost: 20000, fx: { fun: 50, social: 35, energy: -45, hygiene: -20 }, special: 'club', event: true, dec: true, when: { months: [11], from: 1, to: 4 } },
      { id: 'vi_dec_festival', label: 'Detty December festival on the beach', mins: 360, cost: 40000, fx: { fun: 85, social: 55, energy: -40, hygiene: -20 }, special: 'club', event: true, when: { months: [11], days: [5,6], from: 16, to: 24 } },
      { id: 'vi_carwash', label: 'Wash cars outside the banks', mins: 180, earn: 2800, fx: { energy: -15, hygiene: -10 }, xp: { hustle: 2 }, gig: true, when: { days: [0,1,2,3,4,5], from: 8, to: 18 } },
      { id: 'vi_lounge', label: 'Network at a lounge', mins: 120, cost: 8000, fx: { social: 25, fun: 10 }, xp: { charisma: 5 }, when: { from: 17, to: 24 } },
      { id: 'vi_club', label: 'Club night', mins: 240, cost: 15000, fx: { fun: 60, social: 40, energy: -40, hygiene: -20 }, special: 'club', when: { days: [4,5], from: 21, to: 24 } },
      { id: 'vi_restaurant', label: 'Eat at a restaurant', mins: 60, cost: 12000, fx: { hunger: 60, fun: 15 } },
      { id: 'vi_park', label: 'Relax at Muri Okunola Park', mins: 60, fx: { fun: 10, stress: -10 }, when: { from: 6, to: 20 } },
      { id: 'vi_beach', label: 'Walk Bar Beach at dusk', mins: 60, fx: { fun: 15, stress: -12 }, when: { from: 16, to: 20 } },
      { id: 'vi_quilox', label: 'VIP table at Crown Lounge', mins: 300, cost: 250000, fx: { fun: 80, social: 55, energy: -45, hygiene: -20 }, xp: { charisma: 3 }, special: 'club', when: { days: [4,5,6], from: 22, to: 24 } },
      { id: 'vi_quilox_door', label: 'Queue at the Crown Lounge door', mins: 120, cost: 20000, fx: { fun: 30, social: 20, energy: -20 }, special: 'club', when: { days: [4,5], from: 22, to: 24 } },
    ],
    ikoyi: [
      { id: 'ikoyi_tarkwa', label: 'Boat to Tarkwa Bay: a calm beach reachable only by water', mins: 360, cost: 8000, fx: { fun: 50, stress: -25, social: 15, hygiene: -10 }, sight: true, when: { from: 9, to: 14 } },
      { id: 'ikoyi_tennis', label: 'Tennis at the Ikoyi club courts', mins: 90, cost: 8000, fx: { fun: 20, social: 15, energy: -15, hygiene: -15 }, xp: { fitness: 3, charisma: 1 }, sport: 'tennis', when: { from: 7, to: 19 } },
      { id: 'ikoyi_swim', label: 'Swim laps at the club pool', mins: 60, cost: 5000, fx: { fun: 15, stress: -12, energy: -12, hygiene: 10 }, xp: { fitness: 3 }, sport: 'swimming', when: { from: 7, to: 19 } },
      { id: 'ikoyi_golf', label: 'A round of golf at Ikoyi', mins: 300, cost: 35000, fx: { fun: 25, social: 25, stress: -15, energy: -15 }, xp: { charisma: 3 }, sport: 'golf', when: { from: 7, to: 14 } },
      { id: 'ikoyi_polo', label: 'Watch polo at the polo grounds', mins: 180, cost: 15000, fx: { fun: 30, social: 30 }, xp: { charisma: 2 }, sport: 'polo', when: { days: [5, 6], from: 14, to: 18 } },
      { id: 'ikoyi_ilashe', label: 'Boat to a private beach at Ilashe (day trip)', mins: 480, cost: 60000, fx: { fun: 70, social: 40, stress: -30, hunger: 40, hygiene: -10 }, when: { days: [5, 6], from: 9, to: 12 } },
      { id: 'ikoyi_dec_yacht', label: 'Lagoon yacht party', mins: 300, cost: 150000, fx: { fun: 80, social: 60, energy: -25, stress: -15 }, xp: { charisma: 2 }, event: true, dec: true, when: { months: [11], days: [5, 6], from: 13, to: 20 } },
      { id: 'ikoyi_dec_cruise', label: 'Lagoon boat cruise', mins: 120, cost: 20000, fx: { fun: 45, social: 30, stress: -15 }, event: true, dec: true, when: { months: [11], from: 10, to: 18 } },
      { id: 'ikoyi_garden', label: 'Tend a madam\'s garden', mins: 180, earn: 3000, fx: { energy: -15, hygiene: -10 }, xp: { craft: 2 }, gig: true, when: { days: [0,1,2,3,4,5], from: 7, to: 17 } },
      { id: 'ikoyi_jog', label: 'Jog around the park', mins: 60, fx: { energy: -12, fun: 10, hygiene: -15, stress: -12 }, xp: { fitness: 3 }, when: { from: 6, to: 19 } },
      { id: 'ikoyi_gallery', label: 'Visit an art gallery', mins: 90, cost: 2000, fx: { fun: 20, social: 10, stress: -8 }, when: { from: 10, to: 18 } },
      { id: 'ikoyi_dine', label: 'Fine dining', mins: 90, cost: 25000, fx: { hunger: 70, fun: 25, social: 10 }, when: { from: 12, to: 23 } }
    ],
    lekki: [
      { id: 'lekki_nike', label: 'Lekki art gallery: five floors of Nigerian paintings, textiles and sculpture', mins: 120, fx: { fun: 25, stress: -10 }, xp: { charisma: 1 }, sight: true, when: { from: 10, to: 18 } },
      { id: 'lekki_crafts', label: 'Souvenirs at the Lekki Arts and Crafts Market', mins: 90, cost: 3000, fx: { fun: 20, social: 10 }, sight: true, when: { from: 9, to: 18 } },
      { id: 'lekki_flagfootball', label: 'Flag football league game', mins: 150, cost: 3000, fx: { fun: 35, social: 25, energy: -22, hygiene: -20 }, xp: { fitness: 4 }, sport: 'flagfootball', when: { days: [5], from: 9, to: 13 } },
      { id: 'lekki_cycling', label: 'Weekend ride down the Lekki–Epe expressway', mins: 150, fx: { fun: 20, stress: -15, energy: -25, hygiene: -20 }, xp: { fitness: 4 }, sport: 'cycling', when: { days: [6], from: 6, to: 10 } },
      { id: 'lekki_shisha', label: 'Shisha lounge and Amapiano', mins: 180, cost: 12000, fx: { fun: 40, social: 35, energy: -15 }, when: { from: 19, to: 24 } },
      { id: 'lekki_rooftop', label: 'Rooftop session with a DJ', mins: 240, cost: 20000, fx: { fun: 55, social: 40, energy: -30 }, special: 'club', when: { days: [4, 5], from: 21, to: 24 } },
      { id: 'lekki_glam', label: 'Get "outside" ready: hair, make-up and nails', mins: 150, cost: 25000, fx: { stress: -5, fun: 10 }, special: 'glam', when: { from: 9, to: 19 } },
      { id: 'lekki_dec_pool', label: 'Rooftop pool party (every night in December)', mins: 240, cost: 30000, fx: { fun: 65, social: 45, energy: -30, hygiene: -5 }, special: 'club', event: true, dec: true, when: { months: [11], from: 20, to: 24 } },
      { id: 'lekki_dec_nye', label: 'New Year\'s Eve fireworks at the Lekki–Ikoyi Link Bridge', mins: 240, fx: { fun: 70, social: 45, energy: -20, stress: -20 }, event: true, dec: true, when: { months: [11], lastDay: true, from: 20, to: 24 } },
      { id: 'lekki_dec_concert', label: 'Detty December beach concert at Elegushi', mins: 300, cost: 25000, fx: { fun: 80, social: 50, energy: -35, hygiene: -15 }, special: 'club', event: true, when: { months: [11], days: [4,5,6], from: 18, to: 24 } },
      { id: 'lekki_errands', label: 'Run errands in the estate', mins: 120, earn: 2200, fx: { energy: -10 }, xp: { hustle: 2, charisma: 1 }, gig: true, when: { from: 8, to: 20 } },
      { id: 'lekki_beach', label: 'Beach day', mins: 180, cost: 2000, fx: { fun: 45, social: 20, hygiene: -15, stress: -15 }, when: { from: 9, to: 18 } },
      { id: 'lekki_palms_film', label: 'Watch a film at the Lekki mall', mins: 150, cost: 5000, fx: { fun: 40, social: 10, stress: -10 }, when: { from: 11, to: 23 } },
      { id: 'lekki_palms_shop', label: 'Window shop and eat at the Lekki mall', mins: 90, cost: 6000, fx: { hunger: 40, fun: 20, stress: -8 }, when: { from: 10, to: 21 } },
      { id: 'lekki_island', label: 'Day on a private island (by your own boat)', mins: 480, cost: 5000000, fx: { fun: 90, social: 40, stress: -50, energy: -10 }, needsVehicle: 'boat', when: { from: 7, to: 15 } },
      { id: 'lekki_elegushi', sight: true, label: 'Beach party at Elegushi', mins: 240, cost: 5000, fx: { fun: 55, social: 35, stress: -15, hygiene: -15, energy: -15 }, when: { days: [5,6], from: 12, to: 22 } },
      { id: 'lekki_lcc', sight: true, label: 'Canopy walk at the Conservation Centre', mins: 150, cost: 3000, fx: { fun: 35, stress: -15, energy: -10 }, xp: { fitness: 1 }, when: { from: 8, to: 17 } },
      { id: 'lekki_gym', label: 'Gym class', mins: 90, cost: 3000, fx: { energy: -18, hygiene: -20, stress: -10 }, xp: { fitness: 6 }, when: { from: 6, to: 21 } },
      { id: 'lekki_content', label: 'Shoot content', mins: 120, fx: { fun: 10, energy: -8 }, xp: { charisma: 3, music: 1 }, special: 'content', when: { from: 8, to: 20 } },
      { id: 'lekki_super', label: 'Supermarket shop (7 meals)', mins: 45, cost: 7500, special: 'pantry7', when: { from: 8, to: 21 } },
      { id: 'lekki_cafe', label: 'Brunch at a café', mins: 60, cost: 6000, fx: { hunger: 50, fun: 10 } },
      { id: 'lekki_hp_walk', label: 'Walk the Lekki Hyde Park lagoon promenade', mins: 45, fx: { fun: 10, stress: -8 }, when: { from: 6, to: 19 } },
      { id: 'lekki_hp_tennis', label: 'Play tennis at the Hyde Park courts', mins: 60, cost: 8000, fx: { fun: 18, energy: -12, stress: -6 }, xp: { fitness: 1 }, when: { from: 6, to: 20 } }
    ],
    ajah: [
      { id: 'ajah_eleko', label: 'Beach day at Eleko beach, out on the Lekki–Epe coast', mins: 420, cost: 4000, fx: { fun: 45, stress: -25, energy: -15, hygiene: -15 }, sight: true, when: { from: 8, to: 14 } },
      { id: 'ajah_dec_rave', label: 'Beach rave at a beach resort (day into night)', mins: 360, cost: 15000, fx: { fun: 75, social: 50, energy: -35, hygiene: -25, stress: -10 }, special: 'club', event: true, dec: true, when: { months: [11], from: 12, to: 23 } },
      { id: 'ajah_market', label: 'Buy foodstuff at Ajah market (7 meals)', mins: 45, cost: 5000, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'ajah_spot', label: 'Eat at a local spot', mins: 30, cost: 1500, fx: { hunger: 45 } },
      { id: 'ajah_sand_day', label: 'Beach day on the white sand, Ibeju-Lekki', mins: 300, cost: 3000, fx: { fun: 40, stress: -25, energy: -10, hygiene: -12 }, sight: true, when: { from: 8, to: 16 } },
      { id: 'ajah_horse', label: 'Horse ride along the beach', mins: 60, cost: 8000, fx: { fun: 30, stress: -12, energy: -8 }, when: { from: 8, to: 17 } },
      { id: 'ajah_quad', label: 'Quad bike on the dunes', mins: 60, cost: 15000, fx: { fun: 38, stress: -10, energy: -10, hygiene: -10 }, when: { from: 9, to: 17 } },
      { id: 'ajah_jetski', label: 'Jet ski on the clear water', mins: 30, cost: 25000, fx: { fun: 42, stress: -10, energy: -8 }, when: { from: 9, to: 17 } },
      { id: 'ajah_banana', label: 'Banana boat with your crew', mins: 30, cost: 6000, fx: { fun: 28, social: 20, hygiene: -10 }, when: { from: 9, to: 17 } },
      { id: 'ajah_parasail', label: 'Parasail over the Atlantic', mins: 45, cost: 35000, fx: { fun: 50, stress: -15 }, when: { days: [5, 6], from: 10, to: 16 } },
      { id: 'ajah_kayak', label: 'Kayak or paddleboard in the shallows', mins: 60, cost: 5000, fx: { fun: 22, stress: -14, energy: -12 }, when: { from: 8, to: 17 } },
      { id: 'ajah_ref_labour', label: 'Day shift as a plant hand at the refinery', mins: 540, earn: 4500, fx: { energy: -45, hygiene: -30, stress: 10 }, xp: { hustle: 2 }, gig: true, when: { days: [1,2,3,4,5,6], from: 7, to: 9 } },
      { id: 'ajah_ref_tour', label: 'Watch the tankers come in from the refinery viewing point', mins: 90, cost: 1000, fx: { fun: 10, stress: -5 }, when: { from: 9, to: 17 } },
      { id: 'ajah_ref_plant', label: 'Plant tour in a hard hat: the columns and the control room', mins: 120, cost: 3500, fx: { fun: 12, stress: -4 }, xp: { craft: 1 }, when: { days: [0,1,2,3,4], from: 9, to: 15 } },
      { id: 'ajah_ref_flare', label: 'Watch the flare stacks light up the evening', mins: 30, fx: { fun: 6, stress: -3 }, when: { from: 18, to: 22 } },
      { id: 'ajah_ref_jetty', label: 'Watch a tanker berth at the jetty', mins: 45, fx: { fun: 6, stress: -2 }, when: { from: 7, to: 18 } },
      { id: 'ajah_ref_shadow', label: 'Shadow a crew at the loading gantry (unpaid)', mins: 240, fx: { energy: -25, hygiene: -15 }, xp: { craft: 2 }, when: { days: [0,1,2,3,4,5], from: 7, to: 13 } },
      { id: 'ajah_ref_canteen', label: 'Staff canteen: rice, stew and plantain', mins: 30, cost: 1800, fx: { hunger: 45 } },
      // The airport site moved to Ikeja; these stay (hidden) so lives that used them still replay.
      { id: 'ajah_air_labour', retired: true, label: 'Day labour on the new airport site', mins: 540, earn: 4500, fx: { energy: -45, hygiene: -30, stress: 10 }, xp: { hustle: 2 }, gig: true, when: { days: [1,2,3,4,5,6], from: 7, to: 9 } },
      { id: 'ajah_air_tour', retired: true, label: 'Watch the new airport go up from the viewing point', mins: 90, cost: 1000, fx: { fun: 10, stress: -5 }, when: { from: 9, to: 17 } },
      { id: 'ajah_shop', label: "Help at a cousin's shop", mins: 180, earn: 2400, fx: { energy: -12 }, xp: { hustle: 3 }, gig: true, when: { days: [0,1,2,3,4,5], from: 8, to: 19 } }
    ],
    ikorodu: [
      { id: 'iko_giwa', label: 'Water slides and pools at Giwa Gardens water park', mins: 300, cost: 10000, fx: { fun: 55, social: 20, energy: -20, stress: -15 }, sight: true, when: { days: [4, 5, 6], from: 10, to: 17 } },
      { id: 'iko_market', label: 'Buy farm foodstuff (7 meals)', mins: 60, cost: 3500, special: 'pantry7' },
      { id: 'iko_sawmill', label: 'Help at the sawmill', mins: 180, earn: 2400, fx: { energy: -22, hygiene: -20 }, xp: { craft: 4 }, gig: true, when: { days: [0,1,2,3,4,5], from: 7, to: 17 } },
      { id: 'iko_eat', label: 'Eat at a canteen', mins: 30, cost: 1000, fx: { hunger: 40 } }
    ],
    festac: [
      { id: 'festac_badagry', label: 'Day trip to Badagry: the Point of No Return, the slave trade museums and Nigeria\'s first storey building', mins: 600, cost: 15000, fx: { fun: 15, stress: -5, energy: -20 }, xp: { charisma: 2 }, sight: true, when: { from: 7, to: 10 } },
      { id: 'festac_park', label: 'Hang out at the park', mins: 90, fx: { social: 20, fun: 15, stress: -8 } },
      { id: 'festac_tailor', label: "Tailor's apprentice", mins: 180, earn: 2200, fx: { energy: -10 }, xp: { craft: 4 }, gig: true, when: { days: [0,1,2,3,4,5], from: 8, to: 18 } },
      { id: 'festac_market', label: 'Buy foodstuff at the market (7 meals)', mins: 45, cost: 5000, special: 'pantry7', when: { from: 7, to: 19 } },
      { id: 'festac_eat', label: 'Eat at a Festac buka', mins: 30, cost: 1300, fx: { hunger: 45 } }
    ]
  };

  // Key places on the map. Public landmarks by their own names; venues are
  // described, never branded. x/y are km on the same map as DISTRICTS.
  var PLACE_TYPES = {
    nightlife: { name: 'Nightlife', color: '#c2417f' },
    culture:   { name: 'Culture', color: '#6b4fbf' },
    outdoors:  { name: 'Parks and beaches', color: '#3f8f55' },
    food:      { name: 'Food and markets', color: '#d9822b' },
    learn:     { name: 'Work and learning', color: '#2f6fa0' },
    services:  { name: 'Services', color: '#c44b3a' },
    transport: { name: 'Transport', color: '#0f6f78' }
  };
  var PLACES = [
    { id: 'cv', icon: '📱', name: 'Computer Village', type: 'learn', glyph: 'phone', district: 'ikeja', x: 10.8, y: 4.6, acts: ['ikeja_cv_learn', 'ikeja_cv_gig'], text: 'West Africa\'s biggest phone and gadget market. Learn repairs or fix phones for cash.' },
    { id: 'ikeja_mall', icon: '🎬', name: 'Ikeja mall and cinema', type: 'culture', glyph: 'film', district: 'ikeja', x: 9.2, y: 3.4, acts: ['ikeja_cinema', 'ikeja_super'], text: 'Films, air-conditioning and a supermarket under one roof.' },
    { id: 'shrine', icon: '🎷', name: 'New Afrika Shrine', type: 'nightlife', glyph: 'note', district: 'ikeja', x: 11.7, y: 3.2, acts: ['ikeja_felabration', 'ikeja_shrine'], text: 'The home of Afrobeat, built in memory of Fela. Live bands Thursday to Sunday nights.' },
    { id: 'kanu_park', icon: '🌳', name: 'Ndubuisi Kanu Park', type: 'outdoors', glyph: 'tree', district: 'ikeja', x: 10.7, y: 3.1, acts: ['ikeja_park'], text: 'Green lawns in Alausa, busy with picnics at weekends.' },
    { id: 'ielts', icon: '📝', name: 'IELTS test centre', type: 'learn', glyph: 'cap', district: 'ikeja', x: 9.3, y: 4.9, acts: ['ikeja_ielts'], text: 'Saturday morning sittings. The first step to Japa.' },
    { id: 'berger_cars', icon: '🚗', name: 'Berger car mart', type: 'services', glyph: 'car', district: 'ikeja', x: 9.6, y: 5.8, acts: [], dealer: true, text: 'Rows of tokunbo cars, bikes and kekes. Haggle, then drive it home.' },
    { id: 'allen', icon: '🍢', name: 'Allen Avenue suya spots', type: 'food', glyph: 'bowl', district: 'ikeja', x: 11.3, y: 4.0, acts: ['ikeja_suya'], text: 'Smoky suya after dark.' },
    { id: 'airport', icon: '✈️', name: 'Murtala Muhammed Airport', type: 'transport', glyph: 'plane', district: 'ikeja', x: 6.6, y: 0.9, acts: ['ikeja_air_lounge', 'ikeja_air_spot'], text: 'Domestic flights to Abuja and Port Harcourt, and international departures: japa once you pass IELTS and show ₦15m proof of funds.' },
    { id: 'iko_jetty', icon: '⛴️', name: 'Ikorodu ferry terminal', type: 'transport', glyph: 'boat', district: 'ikorodu', x: 27.4, y: 3.9, acts: [], text: 'Ferries to Lagos Island, Ikoyi and Lekki. Beats the road at rush hour.' },
    { id: 'iko_market', icon: '🧺', name: 'Ikorodu farm market', type: 'food', glyph: 'basket', district: 'ikorodu', x: 28.6, y: 2.6, acts: ['iko_market', 'iko_eat'], text: 'The cheapest foodstuff in Lagos, fresh from the farms.' },
    { id: 'sawmill', icon: '🪚', name: 'Ikorodu sawmill', type: 'learn', glyph: 'tool', district: 'ikorodu', x: 29.2, y: 3.4, acts: ['iko_sawmill'], text: 'Hard work, steady cash.' },
    { id: 'oshodi_hub', icon: '🚌', name: 'Oshodi transport interchange', type: 'transport', glyph: 'bus', district: 'oshodi', x: 10.7, y: 9.4, acts: [], text: 'Every danfo, BRT and keke route meets here.' },
    { id: 'oshodi_market', icon: '🛒', name: 'Oshodi market', type: 'food', glyph: 'basket', district: 'oshodi', x: 9.3, y: 8.6, acts: ['oshodi_market', 'oshodi_bukka', 'oshodi_hawk', 'oshodi_hawkgame'], text: 'Buy foodstuff in bulk, eat cheap, hawk in the go-slow.' },
    { id: 'mushin_market', icon: '🧺', name: 'Mushin market', type: 'food', glyph: 'basket', district: 'mushin', x: 10.5, y: 12.4, acts: ['mushin_market', 'mushin_water'], text: 'Local market. Pure water sells fast in the traffic outside.' },
    { id: 'mamaput', icon: '🍲', name: 'Mama Put row', type: 'food', glyph: 'bowl', district: 'mushin', x: 11.7, y: 12.6, acts: ['mushin_mamaput'], text: 'Rice, beans and stew at the price of a danfo ride.' },
    { id: 'barber', icon: '💈', name: 'Barbershop', type: 'services', glyph: 'scissors', district: 'mushin', x: 10.4, y: 13.5, acts: ['mushin_barber'], text: 'Where all the gist happens.' },
    { id: 'pitch', icon: '⚽', name: 'Street football pitch', type: 'outdoors', glyph: 'ball', district: 'mushin', x: 11.4, y: 13.9, acts: ['mushin_football'], text: 'Evening matches, sandals for goalposts.' },
    { id: 'luth', icon: '🏥', name: 'LUTH, Idi-Araba', type: 'services', glyph: 'cross', district: 'mushin', x: 12.1, y: 14.3, acts: [], text: 'Teaching hospital. When you collapse, you wake up at General Hospital on the Island instead.' },
    { id: 'festac_park', icon: '🌳', name: 'Festac park', type: 'outdoors', glyph: 'tree', district: 'festac', x: 2.6, y: 16.4, acts: ['festac_park'], text: 'Quiet green space in the planned town.' },
    { id: 'festac_market', icon: '🧺', name: 'Festac market', type: 'food', glyph: 'basket', district: 'festac', x: 1.6, y: 17.6, acts: ['festac_market', 'festac_eat'], text: 'Foodstuff and a buka on the corner.' },
    { id: 'tailor', icon: '🧵', name: 'Tailor\'s shop', type: 'learn', glyph: 'tool', district: 'festac', x: 2.9, y: 17.6, acts: ['festac_tailor'], text: 'Aso-ebi season keeps the machines running.' },
    { id: 'stadium', icon: '🏟️', name: 'National Stadium', type: 'outdoors', glyph: 'ball', district: 'surulere', x: 9.2, y: 16.6, acts: ['suru_match', 'suru_stadium', 'suru_recharge'], text: 'Run the tracks for free. Sell recharge cards to the crowd.' },
    { id: 'theatre', icon: '🎭', name: 'National Theatre', type: 'culture', glyph: 'mask', district: 'surulere', x: 11.4, y: 18.9, acts: ['suru_theatre'], text: 'The famous military-cap building at Iganmu. Plays Friday to Sunday.' },
    { id: 'studio', icon: '🎙️', name: 'Recording studio', type: 'learn', glyph: 'note', district: 'surulere', x: 10.6, y: 17.4, acts: ['suru_studio'], text: 'Where Afrobeats careers start.' },
    { id: 'owambe_hall', icon: '🎉', name: 'Event hall', type: 'nightlife', glyph: 'note', district: 'surulere', x: 9.5, y: 18.6, acts: ['suru_owambe', 'suru_danceoff', 'suru_dec_wedding'], text: 'Saturday owambes: jollof, small chops, money spraying. Win the dance-off and the guests spray you.' },
    { id: 'amala', icon: '🍲', name: 'Surulere amala joint', type: 'food', glyph: 'bowl', district: 'surulere', x: 10.4, y: 18.7, acts: ['suru_amala'], text: 'Amala, ewedu and gbegiri, eaten with your hand.' },
    { id: 'unilag', icon: '🎓', name: 'University of Lagos', type: 'learn', glyph: 'cap', district: 'yaba', x: 15.6, y: 16.1, acts: ['yaba_enrol', 'yaba_lecture'], text: 'Part-time degrees on weekdays. 30 lectures to graduate.' },
    { id: 'hub', icon: '💡', name: 'Yaba tech hub', type: 'learn', glyph: 'laptop', district: 'yaba', x: 14.5, y: 14.6, acts: ['yaba_cchub', 'yaba_hackathon', 'yaba_typing'], text: 'The tech hub on Herbert Macaulay Way. Tuesday and Thursday meetups, weekend hackathons, freelance typing gigs.' },
    { id: 'library', icon: '📚', name: 'Yaba library', type: 'learn', glyph: 'cap', district: 'yaba', x: 15.5, y: 14.4, acts: ['yaba_library', 'yaba_ielts'], text: 'Quiet study, and IELTS prep classes.' },
    { id: 'tejuosho', icon: '🛍️', name: 'Tejuosho market', type: 'food', glyph: 'basket', district: 'yaba', x: 14.4, y: 15.5, acts: ['yaba_tejuosho', 'yaba_buka'], text: 'Fabric, foodstuff and a busy buka.' },
    { id: 'balogun', icon: '🛍️', name: 'Balogun market', type: 'food', glyph: 'basket', district: 'island', x: 15.6, y: 21.6, acts: ['island_balogun', 'island_alaaru'], text: 'The biggest market on the Island. Haggle, or carry loads for cash.' },
    { id: 'freedom', icon: '🎶', name: 'Freedom Park', type: 'culture', glyph: 'note', district: 'island', x: 16.4, y: 22.6, acts: ['island_eyo', 'island_freedom'], text: 'A former colonial prison turned open-air arts venue. Live music in the evenings.' },
    { id: 'museum', icon: '🏛️', name: 'National Museum, Onikan', type: 'culture', glyph: 'mask', district: 'island', x: 16.9, y: 21.6, acts: ['island_museum'], text: 'Bronzes, masks and Nigerian history.' },
    { id: 'gen_hosp', icon: '🏥', name: 'General Hospital', type: 'services', glyph: 'cross', district: 'island', x: 15.8, y: 22.9, acts: ['island_checkup', 'island_welfare'], text: 'Check-ups, and where you wake up if you collapse.' },
    { id: 'worship', icon: '🛐', name: 'Cathedral and Central Mosque', type: 'services', glyph: 'dome', district: 'island', x: 16.6, y: 21.0, acts: ['island_worship'], text: 'Prayer, peace and free welfare meals when you are broke.' },
    { id: 'harbour_live', icon: '⛲', name: 'Harbour Live: fountain and concert ground', type: 'nightlife', glyph: 'note', district: 'island', x: 12.2, y: 24.6, acts: ['isl_harbour_concert', 'isl_harbour_fountain', 'isl_harbour_bridges', 'isl_harbour_food'], nogem: true, text: 'A new island in the harbour with a musical fountain, an open-air concert ground and a food court, linked to the mainland, Lagos Island and Eko Atlantic by three lit cable-stayed bridges. Big Afrobeats headliners on Friday and Saturday nights.' },
    { id: 'harbour_club', icon: '🥂', name: 'The Harbour private club', type: 'nightlife', glyph: 'glass', district: 'island', x: 12.5, y: 26.0, acts: ['isl_harbour_club'], nogem: true, text: 'Members and their guests, on the far side of Harbour Live: a glass lounge, a pool deck and a jetty looking out over the lagoon.' },
    { id: 'cms', icon: '⛴️', name: 'CMS jetty', type: 'transport', glyph: 'boat', district: 'island', x: 15.0, y: 22.3, acts: [], text: 'Ferries to Ikorodu and Lekki.' },
    { id: 'ewa', icon: '🫘', name: 'Ewa agoyin stall', type: 'food', glyph: 'bowl', district: 'island', x: 15.4, y: 21.1, acts: ['island_ewa'], text: 'Mashed beans and pepper sauce with agege bread.' },
    { id: 'falomo', icon: '⛴️', name: 'Falomo jetty', type: 'transport', glyph: 'boat', district: 'ikoyi', x: 20.8, y: 20.4, acts: [], text: 'Ferry stop for Ikorodu and Lekki.' },
    { id: 'gallery', icon: '🖼️', name: 'Ikoyi art gallery', type: 'culture', glyph: 'frame', district: 'ikoyi', x: 19.4, y: 21.4, acts: ['ikoyi_gallery'], text: 'Contemporary Nigerian art, free wine at openings.' },
    { id: 'ikoyi_park', icon: '🌳', name: 'Ikoyi park', type: 'outdoors', glyph: 'tree', district: 'ikoyi', x: 20.5, y: 21.7, acts: ['ikoyi_jog', 'ikoyi_garden'], text: 'Jogging trails under old trees.' },
    { id: 'dine', icon: '🍽️', name: 'Fine-dining restaurant', type: 'food', glyph: 'bowl', district: 'ikoyi', x: 21.1, y: 21.1, acts: ['ikoyi_dine'], text: 'Small plates, big bills.' },
    { id: 'clubs', icon: '🪩', name: 'Adeola Odeku club strip', type: 'nightlife', glyph: 'glass', district: 'vi', x: 18.5, y: 24.6, acts: ['vi_club'], text: 'Friday and Saturday nights until the sun comes up.' },
    { id: 'lounge', icon: '🍸', name: 'Rooftop lounge', type: 'nightlife', glyph: 'glass', district: 'vi', x: 19.6, y: 24.4, acts: ['vi_lounge'], text: 'After-work drinks and networking.' },
    { id: 'bar_beach', icon: '🏖️', name: 'Bar Beach', type: 'outdoors', glyph: 'wave', district: 'vi', x: 19.5, y: 26.1, acts: ['vi_dec_festival', 'vi_beach'], text: 'Atlantic breeze at dusk.' },
    { id: 'muri_park', icon: '🌴', name: 'Muri Okunola Park', type: 'outdoors', glyph: 'tree', district: 'vi', x: 18.3, y: 25.4, acts: ['vi_park'], text: 'A green pocket among the towers.' },
    { id: 'vi_food', icon: '🍽️', name: 'VI restaurants', type: 'food', glyph: 'bowl', district: 'vi', x: 19.9, y: 25.2, acts: ['vi_restaurant'], text: 'Continental, Asian and very expensive jollof.' },
    { id: 'banks', icon: '🏦', name: 'Bank headquarters', type: 'services', glyph: 'naira', district: 'vi', x: 18.9, y: 25.7, acts: ['vi_carwash'], text: 'Where bankers work. Wash cars outside for cash. Deposits are on the Money tab.' },
    { id: 'quilox', icon: '🌐', name: 'Crown Lounge', type: 'nightlife', glyph: 'glass', district: 'vi', x: 18.0, y: 24.9, acts: ['vi_quilox', 'vi_quilox_door'], text: 'The most famous club on the Island. VIP tables, bottle sparklers and celebrity sightings, Friday to Sunday.' },
    { id: 'palms', icon: '🛍️', name: 'Lekki shopping mall', type: 'culture', glyph: 'film', district: 'lekki', x: 26.1, y: 23.5, acts: ['lekki_palms_film', 'lekki_palms_shop'], text: 'The big Lekki mall: cinema, food court and shops.' },
    { id: 'vip_jetty', icon: '🏝️', name: 'Lekki VIP jetty', type: 'outdoors', glyph: 'boat', district: 'lekki', x: 25.9, y: 24.4, acts: ['lekki_island'], text: 'Private boats leave from here for the islands off Lagos. You need your own boat.' },
    { id: 'elegushi', icon: '🏖️', name: 'Elegushi beach', type: 'outdoors', glyph: 'wave', district: 'lekki', x: 27.3, y: 25.8, acts: ['lekki_dec_concert', 'lekki_elegushi'], text: 'Weekend beach parties with DJs, horses and suya by the waves.' },
    { id: 'lekki_motors', icon: '🏎️', name: 'Lekki luxury motors', type: 'services', glyph: 'car', district: 'lekki', x: 27.1, y: 24.9, acts: [], dealer: true, text: 'Glass showroom of SUVs, supercars and boats. Helicopters and jets by appointment.' },
    { id: 'lekki_beach', icon: '🏖️', name: 'Lekki beach', type: 'outdoors', glyph: 'wave', district: 'lekki', x: 28.4, y: 25.7, acts: ['lekki_beach', 'lekki_content'], text: 'Weekend crowds, horses and content shoots.' },
    { id: 'lcc', icon: '🐒', name: 'Lekki Conservation Centre', type: 'outdoors', glyph: 'tree', district: 'lekki', x: 26.6, y: 24.2, acts: ['lekki_lcc'], text: 'Monkeys, mangroves and a long canopy walkway.' },
    { id: 'lekki_gym', icon: '🏋️', name: 'Lekki gym', type: 'outdoors', glyph: 'dumbbell', district: 'lekki', x: 28.7, y: 23.6, acts: ['lekki_gym'], text: 'Classes all day. Zainab trains here.' },
    { id: 'lekki_cafe', icon: '☕', name: 'Lekki cafés', type: 'food', glyph: 'bowl', district: 'lekki', x: 27.6, y: 23.7, acts: ['lekki_cafe', 'lekki_super', 'lekki_errands'], text: 'Brunch, a supermarket and errands for estate residents.' },
    { id: 'ajah_market', icon: '🧺', name: 'Ajah market', type: 'food', glyph: 'basket', district: 'ajah', x: 38.6, y: 24.6, acts: ['ajah_market', 'ajah_spot', 'ajah_shop'], text: 'Foodstuff, a local spot and your cousin\'s shop.' },
    { id: 'abj_aso', icon: '⛰️', name: 'Aso Rock', type: 'outdoors', glyph: 'tree', district: 'abj_asokoro', x: 21.4, y: 9.4, acts: ['abj_aso'], text: 'The granite rock behind the seat of government. Best at sunset.' },
    { id: 'abj_millennium', icon: '🌳', name: 'Millennium Park', type: 'outdoors', glyph: 'tree', district: 'abj_maitama', x: 15.4, y: 8.2, acts: ['abj_millennium', 'abj_quiz'], text: 'Abuja\'s biggest park, with lawns, a river and picnics. A quiz show runs on the park stage Friday to Sunday.' },
    { id: 'abj_jabi_mall', icon: '🎬', name: 'Jabi lakeside mall', type: 'culture', glyph: 'film', district: 'abj_jabi', x: 7.2, y: 10.0, acts: ['abj_jabi_film'], text: 'Shops, a cinema and a terrace over the lake.' },
    { id: 'abj_jabi_lake', icon: '🚣', name: 'Jabi Lake', type: 'outdoors', glyph: 'wave', district: 'abj_jabi', x: 5.0, y: 12.2, acts: ['abj_jabi_boat', 'abj_jabi_gig'], text: 'Boat rides, joggers and car washes by the water.' },
    { id: 'abj_wuse_market', icon: '🧺', name: 'Wuse Market', type: 'food', glyph: 'basket', district: 'abj_wuse', x: 11.8, y: 12.2, acts: ['abj_wuse_gig'], text: 'The big market of the capital. Everything, all day.' },
    { id: 'abj_wuse2', icon: '🍢', name: 'Wuse 2 strip', type: 'nightlife', glyph: 'glass', district: 'abj_wuse', x: 10.0, y: 10.2, acts: ['abj_suya', 'abj_night'], text: 'Suya spots, lounges and clubs. Busy Friday and Saturday.' },
    { id: 'abj_eagle', icon: '🦅', name: 'Eagle Square', type: 'culture', glyph: 'dome', district: 'abj_garki', x: 17.4, y: 14.0, acts: ['abj_carnival', 'abj_eagle'], text: 'The big parade ground by the National Assembly.' },
    { id: 'abj_cbd', icon: '🏢', name: 'Central Business District', type: 'learn', glyph: 'laptop', district: 'abj_garki', x: 15.0, y: 16.0, acts: ['abj_garki_gig'], text: 'Ministries and business centres. The civil service hires here.' },
    { id: 'abj_kubwa_mkt', icon: '🛍️', name: 'Kubwa market', type: 'food', glyph: 'basket', district: 'abj_kubwa', x: 4.8, y: 3.0, acts: ['abj_kubwa_food', 'abj_kubwa_gig'], text: 'Cheap foodstuff for the satellite towns.' },
    { id: 'abj_nyanya_park', icon: '🚌', name: 'Nyanya motor park', type: 'transport', glyph: 'bus', district: 'abj_nyanya', x: 28.6, y: 15.2, acts: ['abj_nyanya_gig', 'abj_nyanya_buka'], text: 'Long-distance buses to Lagos and Port Harcourt.' },
    { id: 'abj_airport_pl', icon: '✈️', name: 'Nnamdi Azikiwe Airport', type: 'transport', glyph: 'plane', district: 'abj_airport', x: 8.6, y: 23.0, acts: ['abj_air_lounge', 'abj_air_spot', 'abj_air_eat', 'abj_air_gig'], text: 'Flights to Lagos and Port Harcourt. Check-in desks, a premium lounge and a long apron window.' },
    { id: 'ph_airport_pl', icon: '✈️', name: 'Port Harcourt Airport', type: 'transport', glyph: 'plane', district: 'ph_airport', x: 6.6, y: 2.2, acts: ['ph_air_lounge', 'ph_air_spot', 'ph_air_eat', 'ph_air_gig'], text: 'Omagwa. Flights to Lagos and Abuja. A premium lounge for the big men.' },
    { id: 'ph_uniport', icon: '🎓', name: 'University of Port Harcourt', type: 'learn', glyph: 'cap', district: 'ph_choba', x: 3.2, y: 7.2, acts: ['ph_uniport_lib', 'ph_choba_gig', 'ph_choba_eat'], text: 'Uniport campus, the library and student canteens.' },
    { id: 'ph_pleasure', icon: '🎡', name: 'Pleasure Park', type: 'outdoors', glyph: 'tree', district: 'ph_rumuokoro', x: 13.8, y: 7.4, acts: ['ph_carniriv', 'ph_pleasure'], text: 'Rides, lawns and a lake for weekend families.' },
    { id: 'ph_park', icon: '🚌', name: 'Rumuokoro motor park', type: 'transport', glyph: 'bus', district: 'ph_rumuokoro', x: 12.2, y: 5.4, acts: ['ph_rumu_gig'], text: 'Long-distance buses to Lagos and Abuja.' },
    { id: 'ph_garden', icon: '🍸', name: 'Garden City nightlife', type: 'nightlife', glyph: 'glass', district: 'ph_gra', x: 12.8, y: 12.0, acts: ['ph_night', 'ph_gra_gig'], text: 'Lounges and clubs where the oil money comes out to play.' },
    { id: 'ph_mall', icon: '🎬', name: 'Port Harcourt mall', type: 'culture', glyph: 'film', district: 'ph_gra', x: 11.0, y: 10.6, acts: ['ph_gra_film'], text: 'Cinema, food court and air-conditioning.' },
    { id: 'ph_yards', icon: '🛢️', name: 'Trans-Amadi yards', type: 'learn', glyph: 'tool', district: 'ph_transamadi', x: 21.6, y: 12.0, acts: ['ph_yard_gig', 'ph_canteen'], text: 'Oil-service companies. Day labour and real careers.' },
    { id: 'ph_mile1', icon: '🧺', name: 'Mile 1 market', type: 'food', glyph: 'basket', district: 'ph_dline', x: 9.6, y: 14.0, acts: ['ph_mile1_food', 'ph_mile1_gig'], text: 'The busiest market in Port Harcourt.' },
    { id: 'ph_bole', icon: '🐟', name: 'Bole and fish spot', type: 'food', glyph: 'bowl', district: 'ph_oldgra', x: 13.4, y: 15.8, acts: ['ph_bole', 'ph_bolegame'], text: 'Roasted plantain and fish with pepper sauce. A PH classic. Mama lets you work the grill for a share of sales.' },
    { id: 'ph_isaac', icon: '🌳', name: 'Isaac Boro Park', type: 'outdoors', glyph: 'tree', district: 'ph_oldgra', x: 15.0, y: 14.0, acts: ['ph_isaac', 'ph_oldgra_gig'], text: 'Old trees and quiet paths in the old town.' },
    { id: 'lekki_hyde_park', icon: '🏡', name: 'Lekki Hyde Park', type: 'outdoors', glyph: 'estate', district: 'lekki', x: 31.6, y: 23.85, acts: ['lekki_hp_walk', 'lekki_hp_tennis'], hydepark: true, nogem: true, text: 'A gated estate by the lagoon, off the Lekki–Epe Expressway: terraces, semis, Celebrity Row, Billionaire Row and a private islet. Buy ready-built or build your own.' },
    { id: 'lagoon_cruise', icon: '🛳️', name: 'Lagoon Boat Cruise', type: 'outdoors', glyph: 'yacht', district: 'ikoyi', x: 20.2, y: 21.05, acts: [], cruise: true, nogem: true, text: 'A party boat out of Five Cowries Creek: a deck bar, a sun deck, a dance floor and the captain at the helm. Board, then move around the deck with other players.' },
    { id: 'club_tidewater', icon: '🍕', name: 'Tidewater House (members only)', type: 'nightlife', glyph: 'club', district: 'ikoyi', x: 21.4, y: 20.6, acts: [], club: 'tidewater', nogem: true, text: 'Members only, by the water on Ademola Street.' },
    { id: 'club_jetski', icon: '🌊', name: 'Five Cowries Jet Ski Club', type: 'outdoors', glyph: 'club', district: 'ikoyi', x: 19.9, y: 20.7, acts: [], club: 'jetski', nogem: true, text: 'A members\' pontoon on the lagoon.' },
    { id: 'club_yacht', icon: '🛥️', name: 'Atlantic Marina Yacht Club', type: 'outdoors', glyph: 'yacht', district: 'vi', x: 14.2, y: 29.4, acts: [], club: 'yacht', nogem: true, text: 'Members only, at the Eko Atlantic marina.' },
    { id: 'golf_ikoyi', icon: '⛳', name: 'Ikoyi Golf Club', type: 'outdoors', glyph: 'tree', district: 'ikoyi', x: 20.4, y: 21.2, acts: [], club: 'golf', nogem: true, text: 'Members only: six holes, the lake, the clubhouse terrace and the Saturday Club Cup.' },
    { id: 'golf_abuja', icon: '⛳', name: 'Abuja Hills Golf Club', type: 'outdoors', glyph: 'tree', district: 'abj_maitama', x: 13.2, y: 6.2, acts: [], club: 'abjgolf', nogem: true, text: 'Members only: six holes under the Maitama hills, the clubhouse terrace and the Saturday Club Cup.' },
    { id: 'club_powerboat', icon: '🚤', name: 'Harbour Powerboat Club', type: 'outdoors', glyph: 'club', district: 'vi', x: 18.9, y: 29.6, acts: [], club: 'powerboat', nogem: true, text: 'Members only, on the Eko Atlantic harbour.' },
    { id: 'ph_waterfront', icon: '⛵', name: 'Port Harcourt waterfront', type: 'outdoors', glyph: 'wave', district: 'ph_borokiri', x: 16.6, y: 19.6, acts: ['ph_waterfront', 'ph_fish_gig'], text: 'Boats, fishermen and the Bonny River.' },
    { id: 'abj_mosque_pl', icon: '🕌', name: 'National Mosque', type: 'culture', glyph: 'mosque', district: 'abj_garki', x: 18.0, y: 13.0, acts: ['abj_mosque'], text: 'Golden dome and four minarets on the edge of the Central Area.' },
    { id: 'abj_ecumenical_pl', icon: '⛪', name: 'National Christian Centre', type: 'culture', glyph: 'hall', district: 'abj_garki', x: 13.6, y: 14.8, acts: ['abj_ecumenical'], text: 'A white spire you can see from the expressway.' },
    { id: 'abj_tower_pl', icon: '🗼', name: 'Millennium Tower', type: 'culture', glyph: 'frame', district: 'abj_garki', x: 16.2, y: 13.0, acts: ['abj_tower'], text: 'The tallest tower in the capital, with a view deck at the top.' },
    { id: 'abj_crafts_pl', icon: '🎨', name: 'Arts and Crafts Village', type: 'culture', glyph: 'mask', district: 'abj_garki', x: 17.8, y: 17.0, acts: ['abj_crafts', 'abj_crafts_gig'], text: 'Bronze, beads, adire and carvings from all over the country.' },
    { id: 'abj_galleria_pl', icon: '🎞️', name: 'Wuse cinema galleria', type: 'culture', glyph: 'film', district: 'abj_wuse', x: 12.6, y: 9.6, acts: ['abj_galleria'], text: 'Cinemas, arcade and food court under one roof.' },
    { id: 'abj_threearms_pl', icon: '🏛️', name: 'Three Arms Zone', type: 'culture', glyph: 'dome', district: 'abj_asokoro', x: 20.2, y: 12.6, acts: ['abj_threearms'], text: 'The Presidency, the National Assembly and the Supreme Court, side by side.' },
    { id: 'abj_gate_pl', icon: '🏟️', name: 'Abuja City Gate', type: 'outdoors', glyph: 'frame', district: 'abj_airport', x: 10.8, y: 21.6, acts: ['abj_gate'], text: 'The arch that welcomes you in from the airport road.' },
    { id: 'abj_stadium_pl', icon: '⚽', name: 'National stadium, Abuja', type: 'outdoors', glyph: 'stadium', district: 'abj_airport', x: 11.6, y: 20.4, acts: ['abj_stadium', 'abj_stadium_gig'], text: 'The big bowl off the airport road. Match days are loud.' },
    { id: 'abj_zuma_pl', icon: '⛰️', name: 'Zuma Rock viewpoint', type: 'outdoors', glyph: 'tree', district: 'abj_kubwa', x: 1.0, y: 0.6, acts: ['abj_zuma'], text: 'The giant rock with a face, on the road out of town. Printed on the ₦100 note.' },
    { id: 'ph_obiwali_pl', icon: '🎭', name: 'Cultural centre, GRA', type: 'culture', glyph: 'mask', district: 'ph_gra', x: 10.8, y: 12.2, acts: ['ph_obiwali'], text: 'Plays, dance troupes and concerts in a big hall.' },
    { id: 'ph_garrison_pl', icon: '🌽', name: 'Garrison junction', type: 'food', glyph: 'bowl', district: 'ph_gra', x: 13.8, y: 9.8, acts: ['ph_garrison'], text: 'The flyover junction where traffic meets roasted corn.' },
    { id: 'ph_govhouse_pl', icon: '🏛️', name: 'Brick House (Government House)', type: 'culture', glyph: 'dome', district: 'ph_oldgra', x: 12.6, y: 13.6, acts: ['ph_govhouse'], text: 'Rivers State Government House, behind tall gates.' },
    { id: 'ph_beach_pl', icon: '🏖️', name: 'Port Harcourt tourist beach', type: 'outdoors', glyph: 'umbrella', district: 'ph_borokiri', x: 18.6, y: 18.8, acts: ['ph_beach'], text: 'A river beach with music, fish and Sunday crowds.' },
    { id: 'ph_bonny_pl', icon: '🚤', name: 'Bonny boat jetty', type: 'transport', glyph: 'boat', district: 'ph_borokiri', x: 14.6, y: 20.4, acts: ['ph_bonny'], text: 'Speedboats down the river to Bonny Island.' },
    { id: 'ph_zoo_pl', icon: '🦁', name: 'Port Harcourt zoo', type: 'outdoors', glyph: 'tree', district: 'ph_transamadi', x: 19.4, y: 9.4, acts: ['ph_zoo'], text: 'Lions, monkeys and a lot of school trips.' },
    { id: 'ph_port_pl', icon: '🏗️', name: 'River port cranes', type: 'learn', glyph: 'tool', district: 'ph_transamadi', x: 23.8, y: 12.2, acts: ['ph_cranes'], text: 'Container cranes over Amadi Creek.' },
    { id: 'ph_stadium_pl', icon: '⚽', name: 'Stadium, Omagwa road', type: 'outdoors', glyph: 'stadium', district: 'ph_airport', x: 8.6, y: 3.2, acts: ['ph_stadium'], text: 'The big stadium near the airport. Rivers fans sing all match.' },
    { id: 'ojuelegba_park', icon: '🚐', name: 'Ojuelegba danfo park', type: 'transport', glyph: 'bus', district: 'surulere', x: 12.2, y: 16.8, acts: ['suru_danfo'], nogem: true, text: 'Under the bridge, conductors shout routes and danfos fill up. Rent one from the owner for a run to Yaba and back.' },
    { id: 'tarkwa', icon: '⛱️', name: 'Tarkwa Bay', type: 'outdoors', glyph: 'boat', district: 'ikoyi', x: 20.8, y: 21.6, acts: ['ikoyi_tarkwa'], nogem: true, text: 'A sheltered beach by the harbour mouth, reachable only by boat from the VI and Ikoyi jetties. Calm water, good for a swim.' },
    { id: 'eleko', icon: '🌊', name: 'Eleko beach', type: 'outdoors', glyph: 'wave', district: 'ajah', x: 39.2, y: 25.4, acts: ['ajah_eleko'], nogem: true, text: 'A long, open stretch of sand far out on the Lekki–Epe coast. Bring a cooler; it is a full day out.' },
    { id: 'giwa', icon: '💦', name: 'Giwa Gardens', type: 'outdoors', glyph: 'wave', district: 'ikorodu', x: 28.2, y: 3.4, acts: ['iko_giwa'], nogem: true, text: 'A big water park with slides, pools and gardens, busiest on weekends.' },
    { id: 'nike', icon: '🖼️', name: 'Lekki art gallery', type: 'culture', glyph: 'frame', district: 'lekki', x: 26.4, y: 23.8, acts: ['lekki_nike'], nogem: true, text: 'One of the largest private art galleries in Africa: Nigerian paintings, adire and other textiles, sculpture and crafts, five floors of it.' },
    { id: 'crafts', icon: '🪘', name: 'Lekki Arts and Crafts Market', type: 'food', glyph: 'basket', district: 'lekki', x: 27.6, y: 24.3, acts: ['lekki_crafts'], nogem: true, text: 'Carvings, beads, talking drums and fabric. Haggle with a smile.' },
    { id: 'kalakuta', icon: '🎺', name: 'Kalakuta Republic Museum', type: 'culture', glyph: 'note', district: 'ikeja', x: 11.2, y: 4.2, acts: ['ikeja_kalakuta'], nogem: true, text: 'Fela Kuti\'s former home, now a museum of his life, music and politics. Close to the Shrine.' },
    { id: 'jjt', icon: '🌳', name: 'JJT Park, Alausa', type: 'outdoors', glyph: 'tree', district: 'ikeja', x: 9.6, y: 3.0, acts: ['ikeja_jjt'], nogem: true, text: 'Johnson Jakande Tinubu Park: lawns, a lake and shade in the middle of the state secretariat.' },
    { id: 'jrandle', icon: '🗿', name: 'J. Randle Centre, Onikan', type: 'culture', glyph: 'mask', district: 'island', x: 16.6, y: 21.9, acts: ['island_jrandle'], nogem: true, text: 'A modern centre for Yoruba history, art and culture, by the old Onikan swimming pool.' },
    { id: 'terra', icon: '🎭', name: 'VI arts centre', type: 'culture', glyph: 'mask', district: 'vi', x: 19.4, y: 24.8, acts: ['vi_terra'], nogem: true, text: 'Exhibitions, theatre and a restaurant serving Nigerian food, all under one roof.' },
    { id: 'badagry', icon: '⛓️', name: 'Badagry day trips', type: 'culture', glyph: 'mask', district: 'festac', x: 2.2, y: 17.0, acts: ['festac_badagry'], nogem: true, text: 'An hour or more west of Lagos: the Point of No Return, slave trade museums and the first storey building in Nigeria. A sobering, important trip.' },
    { id: 'jibowu_park', icon: '🚌', name: 'Jibowu motor park', type: 'transport', glyph: 'bus', district: 'yaba', x: 15.3, y: 13.8, acts: [], nogem: true, text: 'Luxury buses to the east, the north and Accra. Ticket office, a POS stand and market stalls round the yard.' },
    { id: 'makoko', icon: '🛶', name: 'Makoko', type: 'culture', glyph: 'boat', district: 'yaba', x: 14.9, y: 15.8, acts: ['yaba_makoko'], nogem: true, text: 'A floating community on the lagoon. Tours are by canoe with a resident guide; it is people\'s home, so visit respectfully.' },
    { id: 'landmark_beach', icon: '🏖️', name: 'Oniru beach club', type: 'outdoors', glyph: 'wave', district: 'vi', x: 20.6, y: 26.3, acts: ['vi_landmark', 'vi_jetski'], nogem: true, text: 'Cabanas, seafood grilled on the sand, jet skis off the shore, and beach parties that start in the afternoon and go late.' },
    { id: 'vi_strip', icon: '🍾', name: 'The VI club strip', type: 'nightlife', glyph: 'glass', district: 'vi', x: 18.9, y: 24.4, acts: ['vi_club_late', 'vi_spray', 'vi_flex', 'vi_appearance'], nogem: true, text: 'Peak time is after midnight. Bottle service, money spraying, Amapiano till 5 a.m., and a car park where big SUVs line up to be seen.' },
    { id: 'lekki_lounges', icon: '💨', name: 'Lekki lounges and rooftops', type: 'nightlife', glyph: 'glass', district: 'lekki', x: 28.9, y: 23.6, acts: ['lekki_shisha', 'lekki_rooftop', 'lekki_glam'], nogem: true, text: 'Shisha, DJs and rooftop views, and a glam studio downstairs to get you "outside" ready.' },
    { id: 'eko_convention', icon: '🎤', name: 'Eko Convention Centre', type: 'nightlife', glyph: 'note', district: 'vi', x: 18.4, y: 26.0, acts: ['vi_dec_headline', 'vi_dec_vip', 'vi_dec_afterparty'], nogem: true, text: 'The big December stage. Homecoming headliners, international guests and a crowd of thousands. Tickets climb as Christmas gets closer.' },
    { id: 'tbs', icon: '🏟️', name: 'Tafawa Balewa Square', type: 'culture', glyph: 'dome', district: 'island', x: 16.6, y: 22.7, acts: ['island_dec_tbs', 'island_dec_food'], nogem: true, text: 'The old parade ground fills with December concerts and a food village of jollof, suya and ofada.' },
    { id: 'refinery_site', icon: '🛢️', name: 'Lagos oil refinery', type: 'services', glyph: 'tool', district: 'ajah', x: 47.6, y: 23.9, acts: ['ajah_ref_plant', 'ajah_ref_flare', 'ajah_ref_jetty', 'ajah_ref_shadow', 'ajah_ref_canteen', 'ajah_ref_labour', 'ajah_ref_tour'], nogem: true, text: 'Running in Ibeju-Lekki: a tank farm, distillation columns, lit flare stacks, a cooling tower, a lorry loading gantry and a tanker jetty. The plant takes day hands at the gate before 9am, and HR hires plant hands.', hr: 'ajah_refinery', shares: 'deltaoil' },
    { id: 'new_airport_site', icon: '🛫', name: 'New Lagos international airport', type: 'transport', glyph: 'plane', district: 'ikeja', x: 4.4, y: 3.2, acts: ['ikeja_newair_labour', 'ikeja_newair_tour'], nogem: true, text: 'Open beside Murtala Muhammed: a second runway, two glass halls joined by a concourse, jet bridges, a control tower and hangars. The apron crew takes day hands at the staff gate before 9am.' },
    { id: 'eko_atlantic_city', icon: '🌆', name: 'Eko Atlantic City', type: 'outdoors', glyph: 'wave', district: 'vi', x: 16.9, y: 30.2, acts: ['vi_eko_walk', 'vi_eko_brunch'], nogem: true, text: 'The new city on land won back from the Atlantic: glass towers on the waterfront, villas behind, and the sea wall promenade. Cross the bridge from VI.' },
    { id: 'white_sand_beach', icon: '🏖️', name: 'White Sand Beach, Ibeju-Lekki', type: 'outdoors', glyph: 'umbrella', district: 'ajah', x: 45.6, y: 28.7, acts: ['ajah_sand_day', 'ajah_horse', 'ajah_quad', 'ajah_jetski', 'ajah_banana', 'ajah_parasail', 'ajah_kayak'], nogem: true, text: 'Fine white sand and clear blue water past the Sea Plots, with ten fully equipped beach houses to rent. Horses, quad bikes, jet skis, banana boats, parasailing and kayaks.' },
    { id: 'ajah_resort', icon: '🏝️', name: 'Beach resort, Ajah coast', type: 'outdoors', glyph: 'wave', district: 'ajah', x: 38.8, y: 26.0, acts: ['ajah_dec_rave'], nogem: true, text: 'DJs from noon, swimming, lounging and a beach rave that runs into the night all December.' },
    { id: 'lagoon_jetty', icon: '🛥️', name: 'Lagoon jetty', type: 'transport', glyph: 'boat', district: 'ikoyi', x: 20.6, y: 21.8, acts: ['ikoyi_dec_cruise', 'ikoyi_dec_yacht', 'ikoyi_ilashe'], nogem: true, text: 'Boat cruises across the lagoon in December, with yacht parties for the big spenders.' },
    { id: 'link_bridge', icon: '🎆', name: 'Lekki–Ikoyi Link Bridge', type: 'outdoors', glyph: 'wave', district: 'lekki', x: 26.8, y: 23.4, acts: ['lekki_dec_nye', 'lekki_dec_pool'], nogem: true, text: 'The cable-stayed bridge where Lagos counts down to the New Year with fireworks.' },
    { id: 'ladipo', icon: '🔧', name: 'Ladipo auto market', type: 'services', glyph: 'tool', district: 'mushin', x: 12.9, y: 12.2, acts: [], nogem: true, text: 'Spare parts for every car ever made, and a mechanic for each one. Service your car here (Garage, Monday to Saturday, 08:00–18:00).' },
    { id: 'nysc_camp', icon: '🎖️', name: 'NYSC Orientation Camp, Kubwa', type: 'learn', glyph: 'hall', district: 'abj_kubwa', x: 3.4, y: 1.6, acts: [], nogem: true, text: 'The FCT orientation camp. Three weeks of 5 am drills, Man O\'War, lectures and Mammy market, squeezed into three camp days. Register in Phone → NYSC.' }
  ];

  // Interiors: floor size (in furniture tiles) for each kind of home.
  var ROOM_SIZES = {
    room: [4, 3], share: [4, 3], selfcon: [5, 4], miniflat: [6, 5], flat2: [8, 6], flat3: [9, 7],
    duplex: [10, 8], luxury: [10, 7], mansion: [14, 10]
  };
  // Furniture you buy, place and keep when you move. fx are what an item does
  // while placed in your current home: sleep (added to sleep quality), power
  // (added to the chance of light), gen (generator cost cut), daily needs, status.
  var FURNITURE = {
    foam:      { name: 'Foam mattress', icon: '🛏️', cat: 'Bedroom', price: 25000, w: 2, d: 1, h: 3, color: '#d8cbb0', shape: 'bed', fx: { sleep: 0.05 } },
    ortho:     { name: 'Orthopaedic bed', icon: '🛏️', cat: 'Bedroom', price: 350000, w: 2, d: 2, h: 5, color: '#7a5bd0', shape: 'bed', fx: { sleep: 0.12 }, status: 2 },
    king:      { name: 'King-size bed', icon: '👑', cat: 'Bedroom', price: 1200000, w: 3, d: 2, h: 6, color: '#6b3fa0', shape: 'bed', fx: { sleep: 0.2 }, status: 5 },
    wardrobe:  { name: 'Wardrobe', icon: '🚪', cat: 'Bedroom', price: 180000, w: 2, d: 1, h: 16, color: '#8a6a4a', shape: 'box', status: 1 },
    plastic:   { name: 'Plastic chairs', icon: '🪑', cat: 'Living room', price: 8000, w: 1, d: 1, h: 5, color: '#e2463f', shape: 'chair' },
    sofa:      { name: '3-seater sofa', icon: '🛋️', cat: 'Living room', price: 450000, w: 3, d: 1, h: 6, color: '#a02b2b', shape: 'sofa', fx: { fun: 2 }, status: 2 },
    sectional: { name: 'Leather sectional', icon: '🛋️', cat: 'Living room', price: 2500000, w: 3, d: 2, h: 6, color: '#2b2b2f', shape: 'sofa', fx: { fun: 3, stress: -2 }, status: 6 },
    table:     { name: 'Centre table', icon: '🟫', cat: 'Living room', price: 90000, w: 2, d: 1, h: 3, color: '#c9a77a', shape: 'table' },
    rug:       { name: 'Ankara rug', icon: '🟥', cat: 'Living room', price: 60000, w: 3, d: 2, h: 0, color: '#c0392b', shape: 'rug', fx: { stress: -1 }, status: 1 },
    persian:   { name: 'Persian rug', icon: '🧶', cat: 'Living room', price: 1200000, w: 3, d: 2, h: 0, color: '#8e1b2b', shape: 'rug', fx: { stress: -2 }, status: 4 },
    fan:       { name: 'Standing fan', icon: '🌀', cat: 'Comfort', price: 35000, w: 1, d: 1, h: 10, color: '#d0d4da', shape: 'pole', fx: { stress: -1, mosquito: 0.4 }, needsPower: true },
    ac:        { name: 'Split AC', icon: '❄️', cat: 'Comfort', price: 650000, w: 1, d: 1, h: 14, color: '#f2f4f6', shape: 'wallbox', fx: { stress: -3, sleep: 0.06, mosquito: 0.9 }, needsPower: true, status: 2 },
    net:       { name: 'Mosquito net', icon: '🦟', cat: 'Comfort', price: 6000, w: 1, d: 1, h: 6, color: '#eef2f0', shape: 'box', fx: { mosquito: 0.8 } },
    plant:     { name: 'Potted plant', icon: '🪴', cat: 'Comfort', price: 15000, w: 1, d: 1, h: 8, color: '#3f8f55', shape: 'plant', fx: { stress: -1 } },
    tv:        { name: '43-inch TV', icon: '📺', cat: 'Entertainment', price: 280000, w: 2, d: 1, h: 9, color: '#1c1d20', shape: 'tv', fx: { fun: 3 }, needsPower: true, status: 1 },
    oled:      { name: '75-inch OLED TV', icon: '📺', cat: 'Entertainment', price: 3500000, w: 3, d: 1, h: 12, color: '#0c0d10', shape: 'tv', fx: { fun: 6 }, needsPower: true, status: 5 },
    console:   { name: 'Game console', icon: '🎮', cat: 'Entertainment', price: 900000, w: 1, d: 1, h: 3, color: '#2b2f3a', shape: 'box', fx: { fun: 4 }, needsPower: true, status: 2 },
    speaker:   { name: 'Sound system', icon: '🔊', cat: 'Entertainment', price: 600000, w: 1, d: 1, h: 12, color: '#222326', shape: 'box', fx: { fun: 3, social: 2 }, needsPower: true, status: 2 },
    pool_tbl:  { name: 'Pool table', icon: '🎱', cat: 'Entertainment', price: 2200000, w: 3, d: 2, h: 6, color: '#1e7a43', shape: 'table', fx: { fun: 4, social: 3 }, status: 5 },
    piano:     { name: 'Grand piano', icon: '🎹', cat: 'Entertainment', price: 18000000, w: 2, d: 2, h: 9, color: '#111214', shape: 'box', fx: { fun: 4, stress: -3 }, status: 12 },
    cooker:    { name: 'Gas cooker', icon: '🔥', cat: 'Kitchen', price: 120000, w: 1, d: 1, h: 8, color: '#c8ccd2', shape: 'box', fx: { hunger: 2 } },
    fridge:    { name: 'Fridge', icon: '🧊', cat: 'Kitchen', price: 450000, w: 1, d: 1, h: 16, color: '#e8ebee', shape: 'box', fx: { hunger: 3 }, needsPower: true, status: 1 },
    dining:    { name: 'Dining set', icon: '🍽️', cat: 'Kitchen', price: 700000, w: 3, d: 2, h: 6, color: '#7a5a3a', shape: 'table', fx: { social: 2 }, status: 2 },
    inverter:  { name: 'Inverter and batteries', icon: '🔋', cat: 'Power', price: 1800000, w: 1, d: 1, h: 10, color: '#2f6fa0', shape: 'box', fx: { power: 0.25 }, status: 2 },
    solar:     { name: 'Solar system (roof panels)', icon: '☀️', cat: 'Power', price: 4500000, w: 1, d: 1, h: 6, color: '#1f3e5a', shape: 'box', fx: { power: 0.35, gen: 0.5 }, status: 4 },
    gen_small: { name: '"I better pass my neighbour" gen', icon: '⛽', cat: 'Power', price: 250000, w: 1, d: 1, h: 7, color: '#d9a520', shape: 'box', fx: { gen: 0.4 } },
    // Rules 65: a quieter, bigger gen and a small solar kit. Solar and inverters need a technician to install them.
    gen_big:   { name: 'Soundproof 7.5kVA generator', icon: '🔌', cat: 'Power', price: 1200000, w: 1, d: 1, h: 9, color: '#3a7d44', shape: 'box', fx: { gen: 0.7 }, status: 2, rules: 65 },
    solar_kit: { name: 'Small solar kit (two panels and a battery)', icon: '🔆', cat: 'Power', price: 1500000, w: 1, d: 1, h: 5, color: '#24425e', shape: 'box', fx: { power: 0.15 }, status: 1, rules: 65 },
    art:       { name: 'Ankara art print', icon: '🖼️', cat: 'Decor', price: 60000, w: 1, d: 1, h: 12, color: '#d9822b', shape: 'wallbox', fx: { stress: -1 }, status: 1 },
    bronze:    { name: 'Benin-style bronze', icon: '🗿', cat: 'Decor', price: 1500000, w: 1, d: 1, h: 12, color: '#9a6a2a', shape: 'pole', status: 5 },
    aquarium:  { name: 'Aquarium', icon: '🐠', cat: 'Decor', price: 900000, w: 2, d: 1, h: 10, color: '#3fb6d8', shape: 'box', fx: { stress: -2 }, needsPower: true, status: 3 },
    chandelier:{ name: 'Crystal chandelier', icon: '💡', cat: 'Decor', price: 3000000, w: 1, d: 1, h: 20, color: '#f2e6b8', shape: 'pole', needsPower: true, status: 7 },
    treadmill: { name: 'Treadmill', icon: '🏃', cat: 'Comfort', price: 1100000, w: 1, d: 2, h: 8, color: '#3a3d44', shape: 'box', fx: { stress: -2, energy: 2 }, needsPower: true, status: 2 }
  };

  // Your Lagosian: looks you choose, and clothes you buy and wear.
  var LOOKS = {
    skin: ['#f1c9a5', '#d9a47a', '#b97b52', '#8d5a3b', '#6b4029', '#4a2c1d'],
    hair: ['Low cut', 'Afro', 'Braids', 'Cornrows', 'Bantu knots', 'Locs', 'Bald', 'Short twists'],
    shape: ['Slim', 'Average', 'Broad']
  };
  // slot: top | bottom | dress (covers top and bottom) | shoes | head | acc.
  // fabric: plain | ankara | asooke | lace | denim. tags change what an outfit
  // does: owambe, club, office, gym. Effects only apply while worn.
  var CLOTHES = {
    // Starter clothes: free, picked once during new-player setup, never sold.
    st_tee:     { name: 'Plain tee', slot: 'top', fabric: 'plain', color: '#f4f3ec', price: 0, tags: [], gift: true, starter: true },
    st_ankara:  { name: 'Ankara shirt (starter)', slot: 'top', fabric: 'ankara', color: '#2f6fa0', alt: '#f2b600', price: 0, tags: [], gift: true, starter: true },
    st_adire:   { name: 'Adire top', slot: 'top', fabric: 'adire', color: '#1f3a6b', alt: '#cfe0f0', price: 0, tags: [], gift: true, starter: true },
    st_asooke:  { name: 'Aso-oke top', slot: 'top', fabric: 'asooke', color: '#7a1f2b', alt: '#d4af37', price: 0, tags: [], gift: true, starter: true },
    st_jeans:   { name: 'Jeans (starter)', slot: 'bottom', fabric: 'denim', color: '#3d5a80', price: 0, tags: [], gift: true, starter: true },
    st_chinos:  { name: 'Khaki chinos', slot: 'bottom', fabric: 'plain', color: '#b59a6a', price: 0, tags: [], gift: true, starter: true },
    st_wrapper: { name: 'Ankara wrapper (starter)', slot: 'bottom', fabric: 'ankara', color: '#c0392b', alt: '#f2b600', price: 0, tags: [], gift: true, starter: true },
    tee:        { name: 'Plain T-shirt', slot: 'top', fabric: 'plain', color: '#f4f3ec', price: 4000, tags: [] },
    jersey:     { name: 'Super Eagles jersey', slot: 'top', fabric: 'plain', color: '#1d7a43', price: 15000, tags: ['gym'] },
    ankara_sh:  { name: 'Ankara shirt', slot: 'top', fabric: 'ankara', color: '#d9822b', alt: '#2f6fa0', price: 25000, tags: ['owambe'] },
    shirt:      { name: 'Office shirt', slot: 'top', fabric: 'plain', color: '#cfe0f0', price: 18000, tags: ['office'] },
    blazer:     { name: 'Tailored blazer', slot: 'top', fabric: 'plain', color: '#1f2a44', price: 120000, tags: ['office', 'club'], status: 2 },
    lace_top:   { name: 'Lace blouse', slot: 'top', fabric: 'lace', color: '#f2e6c9', price: 60000, tags: ['owambe'], status: 1 },
    crop:       { name: 'Sequin top', slot: 'top', fabric: 'plain', color: '#c2417f', price: 45000, tags: ['club'], status: 1 },
    jeans:      { name: 'Jeans', slot: 'bottom', fabric: 'denim', color: '#3d5a80', price: 20000, tags: [] },
    trousers:   { name: 'Office trousers', slot: 'bottom', fabric: 'plain', color: '#2b2f3a', price: 22000, tags: ['office'] },
    joggers:    { name: 'Joggers', slot: 'bottom', fabric: 'plain', color: '#4b4f55', price: 12000, tags: ['gym'] },
    wrapper:    { name: 'Ankara wrapper', slot: 'bottom', fabric: 'ankara', color: '#c0392b', alt: '#f2b600', price: 18000, tags: ['owambe'] },
    skirt:      { name: 'Pencil skirt', slot: 'bottom', fabric: 'plain', color: '#17181a', price: 25000, tags: ['office'] },
    agbada:     { name: 'Aso-oke agbada', slot: 'dress', fabric: 'asooke', color: '#6b3fa0', alt: '#f2b600', price: 250000, tags: ['owambe'], status: 4 },
    kaftan:     { name: 'Senator kaftan', slot: 'dress', fabric: 'plain', color: '#f4f3ec', price: 70000, tags: ['owambe', 'office'], status: 2 },
    iro_buba:   { name: 'Lace iro and buba', slot: 'dress', fabric: 'lace', color: '#1d7a43', alt: '#f2e6c9', price: 220000, tags: ['owambe'], status: 4 },
    gown:       { name: 'Ankara gown', slot: 'dress', fabric: 'ankara', color: '#0f6f78', alt: '#f2b600', price: 85000, tags: ['owambe', 'club'], status: 2 },
    designer:   { name: 'Designer suit', slot: 'dress', fabric: 'plain', color: '#111214', price: 2500000, tags: ['office', 'club'], status: 15 },
    slides:     { name: 'Slides', slot: 'shoes', fabric: 'plain', color: '#17181a', price: 3000, tags: [] },
    sneakers:   { name: 'Sneakers', slot: 'shoes', fabric: 'plain', color: '#f4f3ec', price: 35000, tags: ['gym', 'club'], status: 1 },
    loafers:    { name: 'Leather loafers', slot: 'shoes', fabric: 'plain', color: '#5a3b22', price: 60000, tags: ['office', 'owambe'], status: 1 },
    heels:      { name: 'Heels', slot: 'shoes', fabric: 'plain', color: '#c0392b', price: 55000, tags: ['club', 'owambe'], status: 1 },
    gele:       { name: 'Gele', slot: 'head', fabric: 'asooke', color: '#f2b600', alt: '#c2417f', price: 30000, tags: ['owambe'], status: 1 },
    fila:       { name: 'Fila cap', slot: 'head', fabric: 'asooke', color: '#6b3fa0', alt: '#f2b600', price: 15000, tags: ['owambe'] },
    cap:        { name: 'Face cap', slot: 'head', fabric: 'plain', color: '#17181a', price: 6000, tags: ['gym'] },
    beads:      { name: 'Coral beads', slot: 'acc', fabric: 'plain', color: '#e2463f', price: 150000, tags: ['owambe'], status: 3 },
    watch:      { name: 'Luxury watch', slot: 'acc', fabric: 'plain', color: '#c9a77a', price: 4000000, tags: ['office', 'club'], status: 20 },
    chain:      { name: 'Iced-out chain', slot: 'acc', fabric: 'plain', color: '#d8dce2', price: 6500000, tags: ['club'], status: 25 },
    kente_stole: { name: 'Kente cloth (Accra)', slot: 'dress', fabric: 'asooke', color: '#e0a400', price: 180000, tags: ['owambe'], city: ['accra', 'kumasi', 'capecoast'], rules: 42 },
    ldn_coat:    { name: 'Savile-style wool coat (London)', slot: 'top', fabric: 'plain', color: '#22314a', price: 1400000, tags: ['office', 'club'], city: ['ldn'], rules: 42 },
    ldn_brogues: { name: 'Brogues (London)', slot: 'shoes', fabric: 'plain', color: '#5a3a22', price: 420000, tags: ['office'], city: ['ldn'], rules: 42 },
    dxb_kandura: { name: 'White kandura (Dubai)', slot: 'dress', fabric: 'plain', color: '#f6f4ee', price: 210000, tags: ['office', 'owambe'], city: ['dxb'], rules: 42 },
    dxb_gold:    { name: 'Gold souk chain (Dubai)', slot: 'acc', fabric: 'plain', color: '#e3b23c', price: 3200000, tags: ['club', 'owambe'], city: ['dxb'], rules: 42 },
    ctn_madiba:  { name: 'Patterned silk shirt (Cape Town)', slot: 'top', fabric: 'ankara', color: '#2f6b8f', price: 95000, tags: ['owambe', 'office'], city: ['ctn'], rules: 42 },
    ctn_rugby:   { name: 'Green and gold rugby jersey (Cape Town)', slot: 'top', fabric: 'plain', color: '#1d6b3a', price: 60000, tags: ['gym'], city: ['ctn'], rules: 42 },
    umbrella:   { name: 'Umbrella', slot: 'acc', fabric: 'plain', color: '#2f6fa0', price: 4500, tags: ['rain'] },
    // Issued free at NYSC camp, never sold.
    nysc_khaki: { name: 'NYSC khaki', slot: 'top', fabric: 'plain', color: '#a8976b', price: 0, tags: ['office'], gift: true }
  };

  // Vehicles: road cars use the "Own car" travel mode with their own speed and
  // fuel; boats use the jetties; helicopters fly anywhere. Upkeep is weekly.
  var VEHICLES = {
    danfo_bus: { name: 'Danfo bus', icon: '🚐', kind: 'bus', price: 18000000, speed: 28, fuel: 0, upkeep: 15000, status: 2, color: '#f2b600' },
    tokunbo:   { name: 'Tokunbo saloon', icon: '🚗', kind: 'car', price: 8000000, speed: 32, fuel: 120, upkeep: 6000, status: 2, color: '#c9ccd2' },
    keke_own:  { name: 'Your own keke', icon: '🛺', kind: 'car', price: 3500000, speed: 22, fuel: 60, upkeep: 3000, status: 1, color: '#f2b600' },
    muscle:    { name: '"Muscle" saloon', icon: '🚘', kind: 'car', price: 14000000, speed: 34, fuel: 140, upkeep: 12000, status: 4, color: '#1c1d20' },
    powerbike: { name: 'Power bike', icon: '🏍️', kind: 'car', price: 12000000, speed: 40, fuel: 90, upkeep: 9000, status: 5, color: '#c0392b' },
    suv:       { name: 'Luxury SUV', icon: '🚙', kind: 'car', price: 45000000, speed: 34, fuel: 200, upkeep: 40000, status: 8, color: '#f4f3ec' },
    cruiser:   { name: 'Full-size 4x4', icon: '🚙', kind: 'car', price: 180000000, speed: 35, fuel: 260, upkeep: 120000, status: 14, color: '#2b2b2f' },
    gclass:    { name: 'Boxy German 4x4', icon: '🚙', kind: 'car', price: 350000000, speed: 36, fuel: 300, upkeep: 240000, status: 22, color: '#17181a' },
    supercar:  { name: 'Supercar', icon: '🏎️', kind: 'car', price: 600000000, speed: 42, fuel: 380, upkeep: 400000, status: 30, color: '#e5b400' },
    limo:      { name: 'Ultra-luxury limousine', icon: '🚘', kind: 'car', price: 900000000, speed: 34, fuel: 340, upkeep: 600000, status: 40, color: '#3d2b4f' },
    speedboat: { name: 'Speedboat', icon: '🚤', kind: 'boat', price: 60000000, speed: 50, fuel: 600, upkeep: 60000, status: 12, color: '#ffffff' },
    yacht:     { name: 'Yacht', icon: '🛥️', kind: 'boat', price: 3500000000, speed: 40, fuel: 1500, upkeep: 2500000, status: 80, color: '#f4f3ec' },
    heli:      { name: 'Helicopter', icon: '🚁', kind: 'heli', price: 2800000000, speed: 200, fuel: 0, trip: 250000, upkeep: 3000000, status: 90, color: '#2f6fa0' },
    jetski:    { name: 'Jet ski', icon: '🌊', kind: 'boat', price: 15000000, speed: 55, fuel: 300, upkeep: 20000, status: 4, color: '#2f6fa0' },
    houseboat: { name: 'Houseboat', icon: '🏠', kind: 'boat', price: 1800000000, speed: 20, fuel: 1200, upkeep: 1500000, status: 45, color: '#efe9dc', sleep: 0.1 },
    catamaran: { name: 'Luxury catamaran', icon: '⛵', kind: 'boat', price: 900000000, speed: 45, fuel: 1000, upkeep: 800000, status: 35, color: '#f4f3ec' },
    superyacht:{ name: 'Superyacht', icon: '🛳️', kind: 'boat', price: 25000000000, speed: 38, fuel: 5000, upkeep: 20000000, status: 180, color: '#ffffff' },
    light_jet: { name: 'Light jet', icon: '🛩️', kind: 'jet', price: 9000000000, speed: 0, fuel: 0, upkeep: 15000000, status: 120, color: '#e9e6df' },
    jumbo:     { name: 'VIP airliner', icon: '✈️', kind: 'jet', price: 150000000000, speed: 0, fuel: 0, upkeep: 200000000, status: 400, color: '#f4f3ec' },
    bizjet:    { name: 'Business jet', icon: '🛩️', kind: 'jet', price: 20000000000, speed: 0, fuel: 0, upkeep: 30000000, status: 160, color: '#f4f3ec' },
    jet:       { name: 'Private jet', icon: '🛩️', kind: 'jet', price: 45000000000, speed: 0, fuel: 0, upkeep: 60000000, status: 250, color: '#f4f3ec' },
    // The luxury catalogue: real makes and models named as items for sale. No affiliation with the makers.
    rr_phantom: { name: 'Sovereign Grand Saloon', icon: '🚘', kind: 'car', tier: 'ultra', price: 750000000, speed: 34, fuel: 360, upkeep: 520000, status: 32, color: '#1c1d20' },
    rr_cullinan: { name: 'Sovereign Highland SUV', icon: '🚙', kind: 'car', tier: 'ultra', price: 600000000, speed: 35, fuel: 380, upkeep: 420000, status: 30, color: '#e9e6df' },
    rr_ghost: { name: 'Sovereign Silver Saloon', icon: '🚘', kind: 'car', tier: 'ultra', price: 520000000, speed: 35, fuel: 340, upkeep: 360000, status: 28, color: '#3d4a52' },
    bentley_bentayga: { name: 'Wingate Estate SUV', icon: '🚙', kind: 'car', tier: 'ultra', price: 380000000, speed: 36, fuel: 320, upkeep: 270000, status: 24, color: '#2f4f3f' },
    bentley_gt: { name: 'Wingate Grand Tourer', icon: '🏎️', kind: 'car', tier: 'ultra', price: 400000000, speed: 40, fuel: 300, upkeep: 280000, status: 25, color: '#7a1f2b' },
    ferrari_sf90: { name: 'Corsa Hybrid hypercar', icon: '🏎️', kind: 'car', tier: 'ultra', price: 850000000, speed: 44, fuel: 420, upkeep: 600000, status: 36, color: '#c0392b' },
    ferrari_roma: { name: 'Corsa Coupé', icon: '🏎️', kind: 'car', tier: 'ultra', price: 420000000, speed: 42, fuel: 340, upkeep: 290000, status: 26, color: '#c9ccd2' },
    ferrari_purosangue: { name: 'Corsa four-door', icon: '🚙', kind: 'car', tier: 'ultra', price: 700000000, speed: 40, fuel: 400, upkeep: 490000, status: 32, color: '#17181a' },
    lambo_urus: { name: 'Toro Super SUV', icon: '🚙', kind: 'car', tier: 'ultra', price: 420000000, speed: 40, fuel: 380, upkeep: 290000, status: 27, color: '#e5b400' },
    lambo_revuelto: { name: 'Toro V12 supercar', icon: '🏎️', kind: 'car', tier: 'ultra', price: 1000000000, speed: 45, fuel: 460, upkeep: 700000, status: 42, color: '#2fa36b' },
    aston_dbx: { name: 'Albion luxury SUV', icon: '🚙', kind: 'car', tier: 'ultra', price: 380000000, speed: 38, fuel: 340, upkeep: 270000, status: 24, color: '#1f4d3c' },
    mclaren_750s: { name: 'Velocita 750 supercar', icon: '🏎️', kind: 'car', tier: 'ultra', price: 550000000, speed: 45, fuel: 380, upkeep: 380000, status: 30, color: '#e67e22' },
    bugatti_chiron: { name: 'Hyperion W16 hypercar', icon: '🏎️', kind: 'car', tier: 'ultra', price: 5000000000, speed: 48, fuel: 700, upkeep: 3500000, status: 90, color: '#1f3a6b', color2: '#0d1a33' },
    merc_s: { name: 'Kaiser executive saloon', icon: '🚘', kind: 'car', tier: 'premium', price: 220000000, speed: 35, fuel: 260, upkeep: 150000, status: 16, color: '#17181a' },
    merc_g63: { name: 'Kaiser Boxer 4x4', icon: '🚙', kind: 'car', tier: 'premium', price: 300000000, speed: 36, fuel: 320, upkeep: 210000, status: 20, color: '#4b4f55' },
    // Rules 56: more dream cars (made-up names, after each class): a six-wheel 6x6, an open-top V12 roadster, a sharper
    // hypercar, a twelve-cylinder front-engine coupé and an electric grand coupé.
    merc_g6x6: { name: 'Kaiser Boxer 6×6', icon: '🛻', kind: 'car', tier: 'ultra', price: 1400000000, speed: 34, fuel: 520, upkeep: 900000, status: 55, color: '#8a7a5a', rules: 56 },
    lambo_roadster: { name: 'Toro V12 Roadster', icon: '🏎️', kind: 'car', tier: 'ultra', price: 1150000000, speed: 45, fuel: 470, upkeep: 760000, status: 48, color: '#ff6a00', rules: 56 },
    bugatti_sport: { name: 'Hyperion Sport hypercar', icon: '🏎️', kind: 'car', tier: 'ultra', price: 6200000000, speed: 49, fuel: 720, upkeep: 3800000, status: 100, color: '#17181a', color2: '#1f5fa0', rules: 56 },
    ferrari_812: { name: 'Corsa V12 Superveloce', icon: '🏎️', kind: 'car', tier: 'ultra', price: 900000000, speed: 46, fuel: 480, upkeep: 640000, status: 40, color: '#b3122a', rules: 56 },
    rr_spectre: { name: 'Sovereign Volt electric coupé', icon: '🚘', kind: 'car', tier: 'ultra', price: 780000000, speed: 42, fuel: 120, upkeep: 380000, status: 38, color: '#2f3e6b', rules: 56 },
    maybach_s680: { name: 'Kaiser grand limousine', icon: '🚘', kind: 'car', tier: 'premium', price: 400000000, speed: 35, fuel: 300, upkeep: 280000, status: 26, color: '#3d2b4f' },
    bmw_7: { name: 'Isar Seven saloon', icon: '🚘', kind: 'car', tier: 'premium', price: 190000000, speed: 35, fuel: 250, upkeep: 130000, status: 14, color: '#2b2b2f' },
    bmw_x7: { name: 'Isar X SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 170000000, speed: 34, fuel: 280, upkeep: 120000, status: 13, color: '#f4f3ec' },
    audi_a8: { name: 'Ringstar A saloon', icon: '🚘', kind: 'car', tier: 'premium', price: 170000000, speed: 35, fuel: 240, upkeep: 120000, status: 13, color: '#8fa2b3' },
    audi_q8: { name: 'Ringstar Q SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 140000000, speed: 35, fuel: 260, upkeep: 98000, status: 11, color: '#17181a' },
    porsche_911: { name: 'Zuffen flat-six coupé', icon: '🏎️', kind: 'car', tier: 'premium', price: 250000000, speed: 42, fuel: 280, upkeep: 180000, status: 18, color: '#f5c518' },
    porsche_cayenne: { name: 'Zuffen sport SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 160000000, speed: 37, fuel: 270, upkeep: 110000, status: 12, color: '#c9ccd2' },
    rr_autobiography: { name: 'Highlander Autograph SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 350000000, speed: 35, fuel: 320, upkeep: 240000, status: 22, color: '#17181a' },
    lexus_lx: { name: 'Kyoto grand SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 250000000, speed: 34, fuel: 320, upkeep: 180000, status: 16, color: '#efe9dc' },
    escalade: { name: 'Detroit full-size SUV', icon: '🚙', kind: 'car', tier: 'premium', price: 200000000, speed: 34, fuel: 330, upkeep: 140000, status: 14, color: '#17181a' },
    ldn_hatch:    { name: 'Thames mini hatch (London)', icon: '🚗', kind: 'car', tier: 'premium', price: 60000000, speed: 30, fuel: 90, upkeep: 90000, status: 8, color: '#1f4e3d', city: ['ldn'], rules: 42 },
    dxb_cruiser:  { name: 'Dune Cruiser 4x4 (Dubai)', icon: '🚙', kind: 'car', tier: 'premium', price: 140000000, speed: 34, fuel: 300, upkeep: 110000, status: 12, color: '#f2efe6', city: ['dxb'], rules: 42 },
    dxb_jet:      { name: 'Gulf Falcon private jet (Dubai)', icon: '🛩️', kind: 'jet', price: 24000000000, speed: 0, fuel: 0, upkeep: 32000000, status: 170, color: '#e9e4d8', city: ['dxb'], rules: 42 },
    ctn_bakkie:   { name: 'Cape bakkie (Cape Town)', icon: '🛻', kind: 'car', price: 22000000, speed: 31, fuel: 160, upkeep: 20000, status: 4, color: '#c94a2a', city: ['ctn'], rules: 42 },
    phenom_300: { name: 'Swift 300 light jet', icon: '🛩️', kind: 'jet', tier: 'light', price: 17000000000, speed: 0, fuel: 0, upkeep: 14000000, status: 130, color: '#e9e6df' },
    citation_latitude: { name: 'Meridian midsize jet', icon: '🛩️', kind: 'jet', tier: 'light', price: 28000000000, speed: 0, fuel: 0, upkeep: 22000000, status: 145, color: '#f4f3ec' },
    pc24: { name: 'Alpine 24 jet', icon: '🛩️', kind: 'jet', tier: 'light', price: 17000000000, speed: 0, fuel: 0, upkeep: 14000000, status: 130, color: '#e9e6df' },
    praetor_600: { name: 'Swift 600 jet', icon: '🛩️', kind: 'jet', tier: 'mid', price: 34000000000, speed: 0, fuel: 0, upkeep: 27000000, status: 170, color: '#f4f3ec' },
    g650er: { name: 'Longreach 650', icon: '🛩️', kind: 'jet', tier: 'heavy', price: 110000000000, speed: 0, fuel: 0, upkeep: 88000000, status: 300, color: '#f4f3ec' },
    global_6500: { name: 'Horizon 6500', icon: '🛩️', kind: 'jet', tier: 'heavy', price: 90000000000, speed: 0, fuel: 0, upkeep: 72000000, status: 280, color: '#f4f3ec' },
    g700: { name: 'Longreach 700', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 125000000000, speed: 0, fuel: 0, upkeep: 100000000, status: 340, color: '#f4f3ec' },
    g800: { name: 'Longreach 800', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 115000000000, speed: 0, fuel: 0, upkeep: 92000000, status: 330, color: '#f4f3ec' },
    global_7500: { name: 'Horizon 7500', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 120000000000, speed: 0, fuel: 0, upkeep: 96000000, status: 335, color: '#f4f3ec' },
    global_8000: { name: 'Horizon 8000', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 125000000000, speed: 0, fuel: 0, upkeep: 100000000, status: 345, color: '#f4f3ec' },
    falcon_6x: { name: 'Kestrel 6', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 75000000000, speed: 0, fuel: 0, upkeep: 60000000, status: 260, color: '#f4f3ec' },
    falcon_8x: { name: 'Kestrel 8', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 85000000000, speed: 0, fuel: 0, upkeep: 68000000, status: 275, color: '#f4f3ec' },
    falcon_10x: { name: 'Kestrel 10', icon: '🛩️', kind: 'jet', tier: 'ulr', price: 120000000000, speed: 0, fuel: 0, upkeep: 96000000, status: 335, color: '#f4f3ec' },
    bbj: { name: 'VIP narrowbody airliner', icon: '✈️', kind: 'jet', tier: 'airliner', price: 160000000000, speed: 0, fuel: 0, upkeep: 130000000, status: 420, color: '#f4f3ec' },
    acj: { name: 'Corporate airliner', icon: '✈️', kind: 'jet', tier: 'airliner', price: 160000000000, speed: 0, fuel: 0, upkeep: 130000000, status: 420, color: '#f4f3ec' },
    riva_aquariva: { name: 'Mahogany runabout', icon: '🚤', kind: 'boat', tier: 'motor', price: 1600000000, speed: 50, fuel: 700, upkeep: 1400000, status: 30, color: '#a0522d' },
    azimut_grande: { name: 'Adriatica 30 motor yacht', icon: '🛥️', kind: 'boat', tier: 'motor', price: 8000000000, speed: 42, fuel: 1800, upkeep: 7200000, status: 70, color: '#ffffff' },
    ferretti_780: { name: 'Adriatica 780', icon: '🛥️', kind: 'boat', tier: 'motor', price: 6000000000, speed: 42, fuel: 1600, upkeep: 5400000, status: 60, color: '#ffffff' },
    sunseeker_76: { name: 'Solent 76 yacht', icon: '🛥️', kind: 'boat', tier: 'motor', price: 7000000000, speed: 44, fuel: 1700, upkeep: 6300000, status: 65, color: '#ffffff' },
    princess_y85: { name: 'Plymouth 85 yacht', icon: '🛥️', kind: 'boat', tier: 'motor', price: 9000000000, speed: 42, fuel: 1900, upkeep: 8100000, status: 72, color: '#ffffff' },
    pershing_gtx: { name: 'Arrow GTX sport yacht', icon: '🚤', kind: 'boat', tier: 'motor', price: 8000000000, speed: 52, fuel: 2000, upkeep: 7200000, status: 70, color: '#4b4f55' },
    benetti: { name: 'Tuscan superyacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 60000000000, speed: 36, fuel: 6000, upkeep: 54000000, status: 220, color: '#ffffff' },
    heesen: { name: 'Dutch-built superyacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 50000000000, speed: 38, fuel: 5500, upkeep: 45000000, status: 210, color: '#ffffff' },
    sanlorenzo: { name: 'Ligurian superyacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 45000000000, speed: 36, fuel: 5200, upkeep: 40000000, status: 200, color: '#ffffff' },
    feadship: { name: 'North Sea superyacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 200000000000, speed: 34, fuel: 9000, upkeep: 180000000, status: 360, color: '#ffffff' },
    lurssen: { name: 'Bremen superyacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 400000000000, speed: 32, fuel: 12000, upkeep: 360000000, status: 480, color: '#ffffff' },
    oceanco: { name: 'Ocean giga-yacht', icon: '🛳️', kind: 'boat', tier: 'super', price: 350000000000, speed: 32, fuel: 11000, upkeep: 320000000, status: 450, color: '#ffffff' },
    royal_huisman: { name: 'Frisian sailing yacht', icon: '⛵', kind: 'boat', tier: 'sail', price: 120000000000, speed: 24, fuel: 1500, upkeep: 110000000, status: 300, color: '#efe9dc' },
    perini_navi: { name: 'Mediterranean sailing yacht', icon: '⛵', kind: 'boat', tier: 'sail', price: 60000000000, speed: 24, fuel: 1200, upkeep: 54000000, status: 230, color: '#efe9dc' }
  };
  var VEHICLE_TIERS = { ultra: 'Ultra-luxury', premium: 'Premium luxury', light: 'Light jets', mid: 'Midsize jets', heavy: 'Heavy jets', ulr: 'Ultra-long-range', airliner: 'VIP airliners', motor: 'Luxury motor yachts', super: 'Superyachts', sail: 'Sailing yachts' };

  // Mainland Estate: a grid of house plots north of the Lagoon. Plots marked
  // taken by hash() are lived in already; the rest are for sale, one per player.
  // Sea Plots: a grid of small plots in the water off Lagos Island. Players buy
  // a block and fill it with a picture (after review), like a million-naira homepage.
  var SEA = { name: 'Sea Plots', x0: 21.2, y0: 27.6, cols: 64, rows: 18, gap: 0.3, price: 5000, rent: 500, rentDays: 7, maxSide: 12 }; // rent: rules 19, per plot for 7 real days
  var ESTATE = { name: 'Mainland Estate', district: 'ikeja', x0: 13.6, y0: 0.4, cols: 18, rows: 6, gap: 0.5, home: 'estate_own', property: 'estate_house' };

  // Named roads (by district pair) and streets inside districts.
  var ROAD_NAMES = {
    'ikeja-oshodi': 'Agege Motor Road', 'oshodi-mushin': 'Agege Motor Road', 'mushin-surulere': 'Funsho Williams Avenue',
    'mushin-yaba': 'Herbert Macaulay Way', 'surulere-festac': 'Badagry Expressway', 'surulere-yaba': 'Ojuelegba Road',
    'yaba-island': 'Third Mainland Bridge', 'surulere-island': 'Eko Bridge', 'ikeja-ikorodu': 'Kudirat Abiola Way', 'oshodi-festac': 'Apapa–Oshodi Expressway',
    'island-ikoyi': 'Awolowo Road', 'ikoyi-vi': 'Falomo Bridge', 'island-vi': 'Ahmadu Bello Way', 'ikoyi-lekki': 'Lekki–Ikoyi Link Bridge',
    'vi-lekki': 'Ozumba Mbadiwe Avenue', 'lekki-ajah': 'Lekki–Epe Expressway', 'ikorodu-yaba': 'Ikorodu Road'
  };
  var MAJOR_ROADS = ['Third Mainland Bridge', 'Lekki–Epe Expressway', 'Ikorodu Road'];
  var STREETS = [
    { name: 'Allen Avenue', a: [10.6, 4.4], b: [12.0, 3.9] },
    { name: 'Obafemi Awolowo Way', a: [9.2, 2.6], b: [11.6, 2.4] },
    { name: 'Herbert Macaulay Way', a: [14.2, 14.0], b: [15.8, 16.4] },
    { name: 'Bode Thomas Street', a: [9.0, 17.6], b: [11.0, 18.4] },
    { name: 'Broad Street', a: [15.0, 22.0], b: [17.0, 22.4] },
    { name: 'Adeola Odeku Street', a: [18.0, 24.4], b: [20.0, 24.9] },
    { name: 'Admiralty Way', a: [26.6, 23.0], b: [28.6, 23.2] },
    { name: 'Bourdillon Road', a: [19.6, 20.4], b: [20.6, 22.0] }
  ];
  // Big names painted on the ground: [text, x, y, size in km].
  var AREA_LABELS = [
    ['MAINLAND', 6.5, 12.5, 1.2], ['THE ISLAND', 15.0, 25.6, 0.8], ['IKOYI', 20.6, 22.6, 0.55], ['BANANA ISLAND', 23.6, 21.2, 0.45],
    ['LEKKI', 33.0, 24.8, 0.9], ['SEA PLOTS · ₦5,000 A PLOT', 30.8, 27.25, 0.42], ['EKO ATLANTIC', 16.6, 31.2, 0.7], ['WHITE SAND BEACH', 45.6, 32.0, 0.6], ['MAINLAND ESTATE', 18.0, 3.7, 0.55], ['AIRPORT', 6.4, 1.9, 0.5], ['IBEJU-LEKKI', 47.6, 22.3, 0.6],
    ['ABUJA', 19.0, 20.5, 1.2, 'abuja'], ['JABI LAKE', 6.6, 13.6, 0.45, 'abuja'], ['ASO ROCK', 22.6, 7.6, 0.5, 'abuja'], ['AIRPORT', 6.2, 25.6, 0.5, 'abuja'],
    ['PORT HARCOURT', 17.0, 6.0, 1.0, 'ph'], ['BONNY RIVER', 15.0, 23.4, 0.7, 'ph'], ['AIRPORT', 4.2, -0.2, 0.5, 'ph']
  ];

  // Ad boards at high-traffic spots. Players rent them with in-game naira.
  var BILLBOARDS = [
    { id: 'tmb', traffic: 1.8, name: 'Third Mainland Bridge, Yaba end', district: 'yaba', x: 16.3, y: 16.8 },
    { id: 'harbour_n', traffic: 2.0, name: 'Harbour Live, mainland bridge', district: 'island', x: 11.4, y: 23.7 },
    { id: 'harbour_e', traffic: 2.0, name: 'Harbour Live, Island bridge', district: 'island', x: 13.7, y: 24.1 },
    { id: 'harbour_s', traffic: 1.9, name: 'Harbour Live, Eko Atlantic bridge', district: 'island', x: 13.3, y: 26.2 },
    { id: 'oshodi', traffic: 1.5, name: 'Oshodi interchange', district: 'oshodi', x: 9.6, y: 9.9 },
    { id: 'allen', traffic: 1.3, name: 'Allen roundabout, Ikeja', district: 'ikeja', x: 10.2, y: 5.4 },
    { id: 'ikorodu_rd', traffic: 0.8, name: 'Ikorodu Road', district: 'ikorodu', x: 23.5, y: 4.3 },
    { id: 'ojuelegba', traffic: 1.1, name: 'Ojuelegba, Surulere', district: 'surulere', x: 12.0, y: 17.3 },
    { id: 'festac_link', traffic: 0.8, name: 'Festac link road', district: 'festac', x: 4.2, y: 16.9 },
    { id: 'marina', traffic: 1.2, name: 'Marina, Lagos Island', district: 'island', x: 16.1, y: 23.5 },
    { id: 'ozumba', traffic: 1.6, name: 'Ozumba Mbadiwe, VI', district: 'vi', x: 20.4, y: 24.2 },
    { id: 'lekki_toll', traffic: 1.7, name: 'Lekki toll gate', district: 'lekki', x: 25.6, y: 22.9 },
    { id: 'ajah_rb', traffic: 0.9, name: 'Ajah roundabout', district: 'ajah', x: 36.7, y: 24.3 },
    { id: 'eko_blvd', traffic: 1.6, name: 'Eko Atlantic boulevard', district: 'vi', x: 16.4, y: 28.75 },
    { id: 'eko_bridge', traffic: 1.5, name: 'Eko Atlantic bridge, VI end', district: 'vi', x: 17.9, y: 26.4 },
    { id: 'obalende', traffic: 1.3, name: 'Obalende motor park', district: 'island', x: 17.2, y: 21.4 },
    { id: 'ikoyi_link', traffic: 1.4, name: 'Ikoyi Link Bridge', district: 'ikoyi', x: 21.6, y: 21.4 },
    { id: 'admiralty', traffic: 1.5, name: 'Admiralty Way, Lekki Phase 1', district: 'lekki', x: 27.0, y: 23.4 },
    { id: 'stadium_rd', traffic: 1.0, name: 'National Stadium, Surulere', district: 'surulere', x: 10.4, y: 17.0 },
    { id: 'sabo', traffic: 1.1, name: 'Sabo, Yaba', district: 'yaba', x: 14.6, y: 14.2 },
    { id: 'airport_rd', traffic: 1.2, name: 'Airport Road, Ikeja', district: 'ikeja', x: 9.0, y: 6.0 },
    { id: 'idi_araba', traffic: 0.9, name: 'Idi-Araba, Mushin', district: 'mushin', x: 11.8, y: 12.2 },
    { id: 'kudirat_1', traffic: 1.4, name: 'Kudirat Abiola Way, Ikeja Along', district: 'ikeja', x: 10.7, y: 6.0 },
    { id: 'kudirat_2', traffic: 1.5, name: 'Kudirat Abiola Way, Alausa Secretariat', district: 'ikeja', x: 11.1, y: 5.43 },
    { id: 'kudirat_3', traffic: 1.3, name: 'Kudirat Abiola Way, NNPC junction', district: 'ikeja', x: 11.5, y: 4.87 },
    { id: 'kudirat_4', traffic: 1.4, name: 'Kudirat Abiola Way, Oregun', district: 'ikeja', x: 11.9, y: 4.3 },
    { id: 'kudirat_5', traffic: 1.2, name: 'Kudirat Abiola Way, Olusosun', district: 'ikeja', x: 12.3, y: 3.73 },
    { id: 'kudirat_6', traffic: 1.3, name: 'Kudirat Abiola Way, Ojota link', district: 'ikeja', x: 12.7, y: 3.17 },
    { id: 'kudirat_7', traffic: 1.5, name: 'Kudirat Abiola Way, by the Ikeja mall', district: 'ikeja', x: 13.1, y: 2.6 },
    { id: 'airport_1', traffic: 1.8, name: 'Murtala Muhammed Airport, arrivals', district: 'ikeja', x: 4.2, y: -0.3 },
    { id: 'airport_2', traffic: 1.8, name: 'Murtala Muhammed Airport, departures', district: 'ikeja', x: 6.0, y: -0.4 },
    { id: 'airport_3', traffic: 1.6, name: 'Airport terminal car park', district: 'ikeja', x: 8.0, y: -0.5 },
    { id: 'airport_4', traffic: 1.6, name: 'Airport Road roundabout', district: 'ikeja', x: 9.4, y: 1.7 },
    { id: 'lekki_epe_1', traffic: 1.4, name: 'Lekki–Epe Expressway, Jakande', district: 'lekki', x: 30.6, y: 24.2 },
    { id: 'lekki_epe_2', traffic: 1.2, name: 'Lekki–Epe Expressway, Sangotedo', district: 'ajah', x: 35.2, y: 24.7 },
    { id: 'lekki_epe_3', traffic: 1.1, name: 'Lekki–Epe Expressway, Abraham Adesanya', district: 'ajah', x: 39.5, y: 25.2 }
  ];
  // How long an ad runs and the price multiple (longer runs are cheaper per day).
  var AD_PLANS = {
    day:   { name: '1 day', days: 1, mult: 1 },
    three: { name: '3 days', days: 3, mult: 2.6 },
    week:  { name: '7 days', days: 7, mult: 5.5 }
  };
  // Ads are built from these parts only: no free text, so nothing to moderate.
  var AD_EMOJI = ['🔥', '💯', '🎉', '💼', '🍲', '📱', '🎶', '⚽', '💪', '🙏', '👑', '🚌', '🏠', '💡', '❤️', '🇳🇬'];
  var AD_SLOGANS = [
    'Hustle no dey sleep', 'Shine your eye', 'Eko o ni baje', 'Soft life loading', 'Japa? Not today',
    'Owambe this Saturday', 'Hiring sharp people', 'Fresh jollof daily', 'Fix your phone here', 'Danfo seats available',
    'Save small small', 'Ajo members wanted', 'Lekki traffic? Take the ferry', 'Vote wisely this week', 'Make your money work',
    'Gym till you drop', 'Your landlord is calling', 'Good morning, Lagos', 'God when?', 'We move'
  ];
  var AD_COLORS = [
    { bg: '#f2b600', fg: '#1a1500' }, { bg: '#17181a', fg: '#f2b600' }, { bg: '#0f6f78', fg: '#ffffff' },
    { bg: '#c2417f', fg: '#ffffff' }, { bg: '#1d7a43', fg: '#ffffff' }, { bg: '#f4f3ec', fg: '#17181a' }
  ];
  // Shown when a board has no paid ads: practical Lagos advice.
  var PSAS = [
    { emoji: '🔐', text: 'Your bank will never ask for your OTP' },
    { emoji: '🏠', text: 'Rent is due Saturday, 12 noon' },
    { emoji: '🚩', text: 'Too good to be true? It is a Ponzi' },
    { emoji: '🧺', text: 'Ajo: save small small' },
    { emoji: '🏍️', text: 'Okada is banned on the Island' },
    { emoji: '⛴️', text: 'Take the ferry, beat the traffic' },
    { emoji: '💡', text: 'No light? Gen fuel costs extra' },
    { emoji: '📵', text: 'Loan apps shame you to your contacts' },
    { emoji: '🗳️', text: 'Policy vote every 4 weeks' },
    { emoji: '🎓', text: 'Night classes at UNILAG' }
  ];
  var BILLBOARD_RENT = 100000;

  var HOME_ACTIONS = [
    { id: 'home_sleep', label: 'Sleep (8h)', mins: 480, special: 'sleep' },
    { id: 'home_alarm', label: 'Sleep with alarm set for work', mins: 480, special: 'sleep', alarm: true },
    { id: 'home_nap', label: 'Nap (2h)', mins: 120, special: 'nap' },
    { id: 'home_skit', label: 'Film a skit at home', mins: 90, fx: { fun: 6, energy: -6 }, xp: { charisma: 2 }, special: 'content', skit: true, when: { from: 8, to: 23 } },
    { id: 'home_bath', label: 'Bucket bath', mins: 30, fx: { hygiene: 60 } },
    { id: 'home_cook', label: 'Cook a meal', mins: 45, fx: { hunger: 55, fun: 3 }, xp: { cooking: 3 }, special: 'cook' },
    { id: 'home_nollywood', label: 'Watch Nollywood', mins: 120, fx: { fun: 30, stress: -10 }, power: true },
    { id: 'home_scroll', label: 'Scroll social media', mins: 60, cost: 200, fx: { fun: 12, social: 10, stress: 3 } },
    { id: 'home_youtube', label: 'Learn coding on YouTube', mins: 120, cost: 500, fx: { energy: -8 }, xp: { tech: 3 }, power: true },
    { id: 'home_practice', label: 'Practise music', mins: 60, fx: { fun: 8 }, xp: { music: 2 } },
    { id: 'home_freelance', label: 'Freelance gig online', mins: 180, earn: 12000, fx: { energy: -15, stress: 5 }, xp: { tech: 2 }, power: true, gig: true, req: { tech: 4 } },
    { id: 'home_neighbour', label: 'Ask a neighbour for food', mins: 30, fx: { hunger: 30, stress: 10, social: -5 }, special: 'welfare' },
    { id: 'home_pushups', label: 'Home workout', mins: 45, fx: { energy: -10, hygiene: -10, stress: -5 }, xp: { fitness: 2 } }
  ];

  // NPCs — make friends; a strong friendship is a "connect" into their career.
  var NPCS = {
    tunde:    { name: 'Tunde',      role: 'barber',          district: 'mushin',   career: 'buka' },
    chiamaka: { name: 'Chiamaka',   role: 'software engineer', district: 'yaba',   career: 'tech' },
    kunle:    { name: 'Kunle',      role: 'banker',          district: 'vi',       career: 'bank' },
    bisi:     { name: 'Mama Bisi',  role: 'fabric trader',   district: 'island',   career: 'trader' },
    emeka:    { name: 'Emeka',      role: 'phone engineer',  district: 'ikeja',    career: 'phones' },
    zainab:   { name: 'Zainab',     role: 'fitness coach',   district: 'lekki',    career: 'fitness' },
    femi:     { name: 'Femi Beatz', role: 'music producer',  district: 'surulere', career: 'music' },
    sule:     { name: 'Alhaji Sule', role: 'danfo owner',    district: 'oshodi',   career: 'danfo' }
  };

  // Daily payout at 18:00 after running costs. upkeep: needs a visit every 7 days.
  var BUSINESSES = {
    // tier: how Lagos ranks the trade, from low capital and thin margins to big capital and big profit.
    pos:      { name: 'POS kiosk', price: 150000, daily: 4200, power: false, tier: 'low' },
    buka:     { name: 'Buka', price: 600000, daily: 15000, power: false, tier: 'mid' },
    barber:   { name: 'Barbershop', price: 900000, daily: 21000, power: true, tier: 'mid' },
    laundry:  { name: 'Laundry', price: 1500000, daily: 33000, power: true, tier: 'low' },
    danfo:    { name: 'Danfo bus', price: 4000000, daily: 80000, power: false, risky: true, tier: 'mid' },
    event:    { name: 'Event centre', price: 25000000, daily: 420000, power: true, weekend: true, tier: 'high' },
    shortlet: { name: 'Short-let flat, Lekki', price: 60000000, daily: 900000, power: true, december: 2, tier: 'high' },
    // Low capital, daily cash, heavy competition.
    recharge: { name: 'Recharge card and data kiosk', price: 60000, daily: 1600, power: false, tier: 'low' },
    smallchops: { name: 'Small chops and street food stand', price: 120000, daily: 3200, power: false, tier: 'low', december: 1.3 },
    stall:    { name: 'Market stall (Balogun or Computer Village)', price: 250000, daily: 6000, power: false, tier: 'low', december: 1.3 },
    phonefix: { name: 'Phone repair corner', price: 180000, daily: 4500, power: true, tier: 'low' },
    okada:    { name: 'Okadas and kekes on hire purchase', price: 900000, daily: 18000, power: false, risky: true, tier: 'low' },
    // Steady middle-class demand.
    carwash:  { name: 'Car wash', price: 700000, daily: 16000, power: true, tier: 'mid', december: 1.4 },
    salon:    { name: 'Beauty salon and nail bar', price: 1200000, daily: 26000, power: true, tier: 'mid', december: 1.5 },
    reseller: { name: 'Mini importation (online reseller)', price: 800000, daily: 17000, power: false, tier: 'mid', december: 1.4 },
    catering: { name: 'Catering for owambes', price: 2000000, daily: 42000, power: false, weekend: true, tier: 'mid', december: 1.5 },
    delivery: { name: 'Delivery riders (last-mile logistics)', price: 3000000, daily: 60000, power: false, risky: true, tier: 'mid', december: 1.3 },
    school:   { name: 'Private nursery and primary school', price: 15000000, daily: 260000, power: true, weekdays: true, tier: 'mid' },
    construction: { name: 'Building materials and contracting', price: 8000000, daily: 150000, power: false, risky: true, tier: 'mid' },
    // Big capital, location and networks.
    tech:     { name: 'Digital agency and fintech app', price: 30000000, daily: 450000, power: true, tier: 'high' },
    import:   { name: 'Import/export wholesale (Apapa port)', price: 50000000, daily: 700000, power: false, risky: true, tier: 'high' },
    carrental: { name: 'Luxury car rental', price: 70000000, daily: 900000, power: false, tier: 'high', december: 2.5 },
    haulage:  { name: 'Haulage trucks and freight', price: 60000000, daily: 800000, power: false, risky: true, tier: 'high' },
    nightclub: { name: 'Nightclub share, VI', price: 90000000, daily: 1100000, power: true, weekend: true, tier: 'high', december: 2 },
    startup:  { name: 'Tech startup (seed round)', price: 5000000, daily: 110000, power: true, risky: true, tier: 'mid', minRules: 41 },
    oilgas:   { name: 'Oil and gas supply services', price: 150000000, daily: 1800000, power: false, risky: true, tier: 'high' }
  };
  var BUSINESS_TIERS = { high: 'High income: big capital, location and networks', mid: 'Mid-range: steady demand, good margins if well run', low: 'Entry level: little capital, daily cash, thin margins' };

  // Where you build a business: a payout factor and weekly shop rent.
  var BUSINESS_SITES = {
    ikeja: { mult: 1.1, rent: 15000 }, ikorodu: { mult: 0.85, rent: 4000 }, oshodi: { mult: 1.05, rent: 8000 },
    mushin: { mult: 0.9, rent: 5000 }, festac: { mult: 0.95, rent: 7000 }, surulere: { mult: 1.0, rent: 9000 },
    yaba: { mult: 1.05, rent: 12000 }, island: { mult: 1.1, rent: 14000 }, ikoyi: { mult: 1.2, rent: 35000 },
    vi: { mult: 1.25, rent: 40000 }, lekki: { mult: 1.25, rent: 30000 }, ajah: { mult: 0.95, rent: 8000 },
    abj_wuse: { mult: 1.1, rent: 16000 }, abj_garki: { mult: 1.05, rent: 14000 }, abj_kubwa: { mult: 0.85, rent: 4500 },
    ph_gra: { mult: 1.1, rent: 15000 }, ph_dline: { mult: 1.0, rent: 8000 }, ph_rumuokoro: { mult: 0.9, rent: 5000 },
    acc_osu: { mult: 1.1, rent: 15000 }, acc_central: { mult: 1.0, rent: 9000 }, acc_eastlegon: { mult: 1.15, rent: 26000 },
    cc_town: { mult: 0.95, rent: 7000 },
    ib_dugbe: { mult: 1.0, rent: 9000, rules: 59 }, cb_watt: { mult: 1.0, rent: 8000, rules: 61 }, cb_marina: { mult: 1.05, rent: 11000, rules: 61 }, ib_bodija: { mult: 0.95, rent: 7000, rules: 59 }, en_ogbete: { mult: 1.0, rent: 8000, rules: 59 }, en_independence: { mult: 1.05, rent: 12000, rules: 59 },
    kum_adum: { mult: 1.05, rent: 11000 }, kum_kejetia: { mult: 1.0, rent: 8000 }, kum_ahodwo: { mult: 1.1, rent: 20000 },
    // Rules 41: London and Dubai, with a business visa or trade licence (BIZ_LICENCES).
    ldn_tower: { mult: 1.6, rent: 150000, rules: 41 }, ldn_oxford: { mult: 1.5, rent: 120000, rules: 41 }, ldn_peckham: { mult: 1.3, rent: 60000, rules: 41 },
ctn_waterfront: { mult: 1.3, rent: 40000, rules: 42 }, ctn_citybowl: { mult: 1.2, rent: 30000, rules: 42 }, ctn_obs: { mult: 1.05, rent: 15000, rules: 42 },
    dxb_downtown: { mult: 1.6, rent: 130000, rules: 41 }, dxb_marina: { mult: 1.5, rent: 110000, rules: 41 }, dxb_deira: { mult: 1.3, rent: 50000, rules: 41 }
  };
  var BIZ_LICENCES = { ldn: { name: 'UK business visa', fee: 2500000, district: 'ldn_tower', where: 'Canary Wharf' }, dxb: { name: 'Dubai trade licence', fee: 1800000, district: 'dxb_downtown', where: 'Downtown Dubai' } };
  // Upgrades: what each business becomes at levels 2 and 3, and its emoji on the map.
  var BUSINESS_GROWTH = {
    pos:      { icon: '🏧', names: ['POS kiosk', 'POS and bill-pay shop', 'Agent banking hub'] },
    buka:     { icon: '🍲', names: ['Buka', 'Restaurant', 'Restaurant chain'] },
    barber:   { icon: '💈', names: ['Barbershop', 'Grooming lounge', 'Salon franchise'] },
    laundry:  { icon: '🧺', names: ['Laundry', 'Dry cleaner', 'Laundry chain'] },
    danfo:    { icon: '🚌', names: ['Danfo bus', 'Danfo fleet', 'Transport company'] },
    event:    { icon: '🎉', names: ['Event centre', 'Banquet hall', 'Events empire'] },
    shortlet: { icon: '🏙️', names: ['Short-let flat, Lekki', 'Short-let block', 'Serviced apartments'] },
    recharge: { icon: '📶', names: ['Recharge card and data kiosk', 'Data and bill-pay shop', 'Airtime distributor'] },
    smallchops: { icon: '🍢', names: ['Small chops and street food stand', 'Small chops kitchen', 'Party trays company'] },
    stall:    { icon: '🧺', names: ['Market stall', 'Market shop', 'Wholesale shop'] },
    phonefix: { icon: '🔧', names: ['Phone repair corner', 'Gadget clinic', 'Phone repair chain'] },
    okada:    { icon: '🛺', names: ['Okadas and kekes on hire purchase', 'Keke fleet', 'Transport finance company'] },
    carwash:  { icon: '🫧', names: ['Car wash', 'Car wash and detailing', 'Auto spa chain'] },
    salon:    { icon: '💅', names: ['Beauty salon and nail bar', 'Beauty studio', 'Beauty franchise'] },
    reseller: { icon: '📦', names: ['Mini importation (online reseller)', 'Online store and warehouse', 'E-commerce brand'] },
    catering: { icon: '🍛', names: ['Catering for owambes', 'Catering company', 'Events catering group'] },
    delivery: { icon: '🛵', names: ['Delivery riders', 'Delivery fleet', 'Logistics company'] },
    school:   { icon: '🏫', names: ['Private nursery and primary school', 'Primary and secondary school', 'School group'] },
    construction: { icon: '🏗️', names: ['Building materials and contracting', 'Construction company', 'Developer'] },
    tech:     { icon: '💻', names: ['Digital agency and fintech app', 'Fintech startup', 'Fintech unicorn'] },
    import:   { icon: '🚢', names: ['Import/export wholesale', 'Trading house', 'Import conglomerate'] },
    carrental: { icon: '🏎️', names: ['Luxury car rental', 'Luxury fleet', 'Chauffeur and fleet company'] },
    haulage:  { icon: '🚛', names: ['Haulage trucks', 'Haulage fleet', 'Freight company'] },
    nightclub: { icon: '🍾', names: ['Nightclub share, VI', 'Nightclub', 'Nightlife group'] },
    startup:  { icon: '🚀', names: ['Tech startup', 'Series A startup', 'Scale-up'] },
    oilgas:   { icon: '🛢️', names: ['Oil and gas supply services', 'Oilfield services', 'Energy group'] }
  };
  var BUSINESS_LEVEL = { cost: [0, 0.8, 1.6], mult: [1, 1.6, 2.4] };

  var PROPERTIES = {
    iko_plot:  { name: 'Plot of land, Ikorodu', price: 6000000, weekly: 0, house: false },
    iko_house: { name: 'Bungalow, Ikorodu', price: 35000000, weekly: 90000, house: true },
    lekki_terrace: { name: 'Terrace, Lekki', price: 150000000, weekly: 450000, house: true },
    estate_house: { name: 'House in Mainland Estate', price: 12000000, weekly: 0, house: true, plot: true },
    // Built by you on your Ikorodu plot (never sold). Tenants pay only while you live elsewhere.
    // Prime Lagos addresses, from accessible-upscale to the very top. Live in one (no rent) or let it.
    // charge: the estate's weekly service charge (security, power, water), paid whatever you do.
    lekki_nicon:  { name: 'Detached duplex, Nicon Town, Lekki Phase 1', price: 250000000, weekly: 700000, charge: 60000, house: true, home: 'lekki_nicon_own', status: 15, prime: 5 },
    vi_luxapt:    { name: 'Luxury apartment, Victoria Island', price: 400000000, weekly: 1100000, charge: 90000, house: true, home: 'vi_luxapt_own', status: 20, prime: 4 },
    eko_atlantic: { name: 'Penthouse, Eko Atlantic', price: 900000000, weekly: 2200000, charge: 180000, house: true, home: 'eko_atlantic_own', status: 35, prime: 3 },
    ikoyi_parkview: { name: 'Mansion, Parkview Estate, Ikoyi', price: 1500000000, weekly: 3500000, charge: 250000, house: true, home: 'ikoyi_parkview_own', status: 50, prime: 2 },
    banana_island: { name: 'Waterfront mansion, Banana Island', price: 4000000000, weekly: 8000000, charge: 600000, house: true, home: 'banana_island_own', status: 100, prime: 1 },
    hp_terrace: { name: 'Terrace, Garden Row, Lekki Hyde Park', price: 120000000, weekly: 380000, charge: 45000, house: true, home: 'hp_terrace_own', status: 10, hydepark: 'low' },
    hp_semi: { name: 'Semi-detached, Park Crescent, Lekki Hyde Park', price: 280000000, weekly: 800000, charge: 75000, house: true, home: 'hp_semi_own', status: 18, hydepark: 'middle' },
    hp_vip: { name: 'Gated villa, Celebrity Row, Lekki Hyde Park', price: 1800000000, weekly: 4200000, charge: 350000, house: true, home: 'hp_vip_own', status: 60, hydepark: 'vip' },
    hp_billionaire: { name: 'Lagoon-front mansion, Billionaire Row, Lekki Hyde Park', price: 3000000000, weekly: 6500000, charge: 500000, house: true, home: 'hp_billionaire_own', status: 80, hydepark: 'billionaire' },
    hp_island: { name: 'Private island lot, Lekki Hyde Park', price: 8000000000, weekly: 15000000, charge: 1200000, house: true, home: 'hp_island_own', status: 150, hydepark: 'super' },
    // Empty plots in each zone, to build on yourself (cheaper, slower).
    hp_plot_low: { name: 'Plot, Garden Row, Lekki Hyde Park', price: 36000000, weekly: 0, charge: 15000, house: false, hpZone: 'low' },
    hp_plot_middle: { name: 'Plot, Park Crescent, Lekki Hyde Park', price: 84000000, weekly: 0, charge: 25000, house: false, hpZone: 'middle' },
    hp_plot_vip: { name: 'Plot, Celebrity Row, Lekki Hyde Park', price: 540000000, weekly: 0, charge: 100000, house: false, hpZone: 'vip' },
    hp_plot_billionaire: { name: 'Plot, Billionaire Row, Lekki Hyde Park', price: 900000000, weekly: 0, charge: 150000, house: false, hpZone: 'billionaire' },
    hp_plot_super: { name: 'Islet plot, Lekki Hyde Park', price: 2400000000, weekly: 0, charge: 350000, house: false, hpZone: 'super' },
    built_house: { name: 'Your own house, Ikorodu', price: 0, weekly: 70000, house: true, hidden: true, home: 'built_own' }
  };
  // Lekki Hyde Park zones, from the expressway gate to the lagoon. Build stages are shares of the ready-built price.
  var HYDE_PARK = {
    name: 'Lekki Hyde Park', district: 'lekki', box: [30.9, 22.6, 33.1, 24.0], gate: [32.0, 24.0],
    zones: {
      low: { name: 'Garden Row', tier: 'Low-class rich', house: 'hp_terrace', plot: 'hp_plot_low', style: 'Terraces' },
      middle: { name: 'Park Crescent', tier: 'Middle-class rich', house: 'hp_semi', plot: 'hp_plot_middle', style: 'Semi-detached houses' },
      vip: { name: 'Celebrity Row', tier: 'VIP and celebrity', house: 'hp_vip', plot: 'hp_plot_vip', style: 'Gated villas with home studios' },
      billionaire: { name: 'Billionaire Row', tier: 'Billionaires', house: 'hp_billionaire', plot: 'hp_plot_billionaire', style: 'Lagoon-front mansions' },
      super: { name: 'The Islet', tier: 'Super-luxury', house: 'hp_island', plot: 'hp_plot_super', style: 'A private island' }
    },
    approval: 0.02,
    stages: [
      { name: 'Foundation and piling', share: 0.15, days: 4, icon: '🧱' },
      { name: 'Structure and roof', share: 0.3, days: 8, icon: '🏗️' },
      { name: 'Finishing and landscaping', share: 0.25, days: 6, icon: '🌴' }
    ]
  };
  // Building on your Ikorodu plot, one stage at a time (days each).
  var BUILD = {
    levy: 250000, // the omo-onile "development levy", paid before the foundation
    stages: [
      { name: 'Foundation', cost: 1500000, days: 5, icon: '🧱' },
      { name: 'Blocks to lintel level', cost: 3000000, days: 10, icon: '🏗️' },
      { name: 'Roofing', cost: 2000000, days: 5, icon: '🏠' },
      { name: 'Plastering, windows and doors', cost: 3500000, days: 10, icon: '🪟' },
      { name: 'Finishing, tiles and paint', cost: 2500000, days: 7, icon: '🎨' }
    ]
  };

  var CAR = { name: 'Tokunbo saloon', price: 8000000 };

  var POLICIES = {
    fares:   { name: 'Transport fare subsidy', text: 'All fares 20% cheaper.' },
    okada:   { name: 'Okada ban expansion', text: 'Okada banned in every district except Mushin, Oshodi, Festac, Ikorodu and Ajah.' },
    tenancy: { name: 'Tenancy reform', text: 'No rent increases. Move-in fees halved.' },
    power:   { name: 'Power levy', text: '₦1,000 weekly levy. Light is far more steady everywhere.' }
  };

  // CBN governor race (rules 7+): every 4 weeks, two weeks after the
  // governorship vote. The winner's monetary stance lasts 4 weeks.
  var CBN = {
    hawk:    { name: 'The Hawk', icon: '🦅', text: 'Tight money. Savings 0.6% a week, treasury bills 2%, new loans 50% dearer, and inflation slows by half.', save: 0.006, bill: 0.02, loan: 1.5, infl: 0.5 },
    dove:    { name: 'The Dove', icon: '🕊️', text: 'Cheap money. Savings 0.1% a week, treasury bills 0.5%, new loans 40% cheaper, and inflation runs 50% faster.', save: 0.001, bill: 0.005, loan: 0.6, infl: 1.5 },
    builder: { name: 'The Builder', icon: '🏗️', text: 'Development finance. Businesses earn 15% more and cooperative loans go 50% higher. Rates stay where they are.', save: 0.003, bill: 0.01, loan: 1, infl: 1, biz: 1.15, coop: 1.5 }
  };

  // Gifts between players are symbolic: the sender pays, the receiver's mood lifts. No cash changes hands.
  var GIFTS = {
    suya:    { name: 'Tray of suya', icon: '🍢', price: 3000, fx: { fun: 10, social: 10, hunger: 15 } },
    flowers: { name: 'Bouquet of flowers', icon: '💐', price: 8000, fx: { social: 15, stress: -5 } },
    cake:    { name: 'Birthday cake', icon: '🎂', price: 15000, fx: { fun: 15, social: 15 } },
    fabric:  { name: 'Aso-ebi fabric', icon: '🧵', price: 40000, fx: { social: 25, stress: -8 } }
  };

  var GOALS = {
    japa:     { name: 'Japa', text: 'Pass IELTS and show ₦15m proof of funds for a visa.' },
    landlord: { name: 'Landlord', text: 'Own a house in Lagos.' },
    odogwu:   { name: 'Odogwu', text: 'Reach the top of any career.' },
    freestyle:{ name: 'Freestyle', text: 'No goal. Just survive Lagos.' }
  };

  // Fishing: buy a rod once, then cast at the cruise rail or a waterfront. Three casts a day; the lagoon is not a bank.
  var FISHING = {
    rod: 12000, castsPerDay: 3, mins: 45, fx: { stress: -8, energy: -6 },
    spots: { ikoyi: 'Five Cowries Creek', lekki: 'the Lekki lagoon front', ajah: 'the Ajah coast', island: 'the Marina waterfront', ph_borokiri: 'the Bonny River', festac: 'the Festac creek' },
    catch: [
      { id: 'none', name: 'Nothing bites', icon: '🌊', w: 30, value: 0 },
      { id: 'boot', name: 'An old slipper', icon: '🩴', w: 8, value: 0 },
      { id: 'tilapia', name: 'Tilapia', icon: '🐟', w: 28, value: 1500 },
      { id: 'catfish', name: 'Catfish', icon: '🐟', w: 18, value: 3000 },
      { id: 'croaker', name: 'Croaker', icon: '🐠', w: 11, value: 4500 },
      { id: 'barracuda', name: 'Barracuda', icon: '🐡', w: 4, value: 9000 },
      { id: 'tarpon', name: 'Tarpon', icon: '🦈', w: 1, value: 20000 }
    ],
    sellRate: 0.8
  };
  // Live rooms on the shared deck renderer (the cruise has its own calls). Entry buys two hours there.
  var ROOMS = {
    beach: { name: 'White Sand Beach', place: 'white_sand_beach', where: 'Ibeju-Lekki coast', fee: 3000, mins: 120, from: 7, to: 19, fx: { fun: 20, stress: -10 },
      spots: {
        bar: { name: 'Beach bar', icon: '🍹', cost: 2000, fx: { hunger: 15, fun: 8 }, text: 'Coconut water straight from the shell.' },
        volley: { name: 'Volleyball', icon: '🏐', cost: 0, fx: { fun: 15, social: 10, energy: -10 }, xp: { fitness: 1 }, text: 'Two-touch volleyball with strangers.' },
        loungers: { name: 'Loungers', icon: '⛱️', cost: 1500, fx: { stress: -12, energy: 6 }, text: 'An umbrella, a lounger and the Atlantic breeze.' },
        jetski: { name: 'Jet ski dock', icon: '🌊', cost: 15000, fx: { fun: 30, stress: -6, energy: -8 }, text: 'Fifteen minutes flat out over the waves.' },
        bonfire: { name: 'Bonfire', icon: '🔥', cost: 0, fx: { social: 14, fun: 10 }, text: 'Guitars and gist round the fire.' }
      } },
    tidewater: { name: 'Tidewater House', place: 'club_tidewater', where: 'Ademola Street, Ikoyi', fee: 0, club: 'tidewater', mins: 180, from: 16, to: 24, fx: { social: 15, fun: 15 },
      spots: {
        dj: { name: 'DJ booth', icon: '🎧', cost: 0, fx: { fun: 20, social: 12, energy: -10 }, text: 'Deep house as the sun goes down.' },
        oven: { name: 'Pizza oven', icon: '🍕', cost: 12000, fx: { hunger: 40, fun: 6 }, text: 'Suya pizza out of the wood-fired oven.' },
        jetty: { name: 'Jetty', icon: '🛥️', cost: 0, fx: { fun: 10, stress: -8 }, text: 'Boats tie up and members climb aboard.' },
        lounge: { name: 'Lounge', icon: '🛋️', cost: 0, fx: { social: 14, stress: -8 }, text: 'Low sofas and the pregame before the clubs.' },
        bar: { name: 'Bar', icon: '🥂', cost: 9000, fx: { fun: 12, social: 8 }, text: 'A long drink with a lagoon view.' }
      } },
    club: { name: 'The VI club strip', place: 'vi_strip', where: 'Victoria Island', fee: 10000, mins: 180, from: 22, to: 28, fx: { fun: 20, social: 15, energy: -10 },
      spots: {
        floor: { name: 'Dance floor', icon: '🪩', cost: 0, fx: { fun: 25, social: 12, energy: -14 }, text: 'Amapiano drop. The whole floor bounces.' },
        dj: { name: 'DJ booth', icon: '🎧', cost: 0, fx: { fun: 12, social: 6 }, text: 'The DJ shouts out your name. Small celebrity.' },
        bar: { name: 'Bar', icon: '🍸', cost: 6000, fx: { fun: 10, social: 8 }, text: 'Two shots and a chaser.' },
        vip: { name: 'VIP booth', icon: '🍾', cost: 80000, fx: { fun: 30, social: 25, stress: -8 }, text: 'Sparklers on the bottle. Everyone looks over.' },
        spray: { name: 'Spray money', icon: '💸', cost: 20000, fx: { fun: 20, social: 18 }, text: 'Crisp naira notes rain on the dance floor.' }
      } },
    market: { name: 'Balogun market', place: 'balogun', where: 'Lagos Island', fee: 0, mins: 120, from: 8, to: 18, fx: { energy: -6 },
      spots: {
        fabric: { name: 'Fabric lane', icon: '🧵', cost: 0, fx: { fun: 6 }, xp: { craft: 1 }, text: 'Ankara, lace and aso-oke stacked to the roof.' },
        phones: { name: 'Phone stalls', icon: '📱', cost: 0, fx: { fun: 5 }, xp: { tech: 1 }, text: 'Screen guards, chargers and big talk.' },
        buka: { name: 'Buka', icon: '🍛', cost: 1500, fx: { hunger: 40 }, text: 'Amala, ewedu and gbegiri, eaten standing.' },
        shoes: { name: 'Shoe sellers', icon: '👟', cost: 0, fx: { fun: 4 }, xp: { hustle: 1, charisma: 1 }, text: 'You haggle the price down by half. Respect.' },
        gate: { name: 'Market gate', icon: '🚪', cost: 0, fx: { social: 6 }, text: 'Alaaru with loads on their heads push past.' }
      } },
    park: { name: 'Freedom Park', place: 'freedom', where: 'Lagos Island', fee: 1000, mins: 150, from: 16, to: 23, fx: { fun: 15, stress: -6 },
      spots: {
        stage: { name: 'Main stage', icon: '🎤', cost: 0, fx: { fun: 25, social: 10 }, text: 'Live highlife and afrobeat under the lights.' },
        seats: { name: 'Amphitheatre', icon: '🪑', cost: 0, fx: { stress: -10, fun: 8 }, text: 'You find a seat on the stone steps.' },
        food: { name: 'Food court', icon: '🍢', cost: 2500, fx: { hunger: 35, fun: 4 }, text: 'Suya, asun and a cold drink.' },
        art: { name: 'Art stalls', icon: '🎨', cost: 0, fx: { fun: 10 }, xp: { craft: 1 }, text: 'Paintings and beadwork by young artists.' },
        trees: { name: 'Under the trees', icon: '🌳', cost: 0, fx: { stress: -12, social: 6 }, text: 'Old prison walls, new conversations.' }
      } },
    // Abuja and Port Harcourt rooms reuse the club, market and park layouts (same spot ids) with local names.
    wuse2: { name: 'Wuse 2 nights', place: 'abj_wuse2', layout: 'club', sign: 'WUSE 2', where: 'Wuse, Abuja', fee: 8000, mins: 180, from: 22, to: 28, fx: { fun: 18, social: 14, energy: -10 },
      spots: {
        floor: { name: 'Dance floor', icon: '🪩', cost: 0, fx: { fun: 22, social: 12, energy: -14 }, text: 'Afrobeats and a few civil servants letting loose.' },
        dj: { name: 'DJ booth', icon: '🎧', cost: 0, fx: { fun: 12, social: 6 }, text: 'The DJ plays your request. Nobody else likes it.' },
        bar: { name: 'Bar', icon: '🍸', cost: 5000, fx: { fun: 10, social: 8 }, text: 'Chilled stout and a plate of peppered gizzard.' },
        vip: { name: 'VIP booth', icon: '🍾', cost: 70000, fx: { fun: 28, social: 24, stress: -8 }, text: 'A table full of contractors. You nod like you belong.' },
        spray: { name: 'Spray money', icon: '💸', cost: 20000, fx: { fun: 20, social: 18 }, text: 'New notes fly. The hype man shouts your name.' }
      } },
    wuse_mkt: { name: 'Wuse Market', place: 'abj_wuse_market', layout: 'market', sign: 'WUSE MARKET', where: 'Wuse, Abuja', fee: 0, mins: 120, from: 8, to: 18, fx: { energy: -6 },
      spots: {
        fabric: { name: 'Cloth section', icon: '🧵', cost: 0, fx: { fun: 6 }, xp: { craft: 1 }, text: 'Atampa, ankara and northern embroidery.' },
        phones: { name: 'Phone plaza', icon: '📱', cost: 0, fx: { fun: 5 }, xp: { tech: 1 }, text: 'UK-used phones and a man who fixes anything.' },
        buka: { name: 'Mama Put', icon: '🍛', cost: 1500, fx: { hunger: 40 }, text: 'Tuwo shinkafa and miyan kuka.' },
        shoes: { name: 'Shoe line', icon: '👟', cost: 0, fx: { fun: 4 }, xp: { hustle: 1, charisma: 1 }, text: 'You talk the price down. The seller laughs.' },
        gate: { name: 'Market gate', icon: '🚪', cost: 0, fx: { social: 6 }, text: 'Wheelbarrow boys shout for loads to carry.' }
      } },
    millennium: { name: 'Millennium Park', place: 'abj_millennium', layout: 'park', sign: 'MILLENNIUM PARK', where: 'Maitama, Abuja', fee: 0, mins: 150, from: 7, to: 19, fx: { fun: 12, stress: -8 },
      spots: {
        stage: { name: 'Park stage', icon: '🎤', cost: 0, fx: { fun: 18, social: 10 }, text: 'A church choir rehearses for Sunday.' },
        seats: { name: 'Steps', icon: '🪑', cost: 0, fx: { stress: -10, fun: 6 }, text: 'You sit by the river and watch the joggers.' },
        food: { name: 'Picnic stand', icon: '🍢', cost: 2000, fx: { hunger: 30, fun: 4 }, text: 'Suya, kilishi and a cold zobo.' },
        art: { name: 'Photo corner', icon: '📸', cost: 0, fx: { fun: 10, social: 4 }, text: 'Wedding couples queue for the same fountain shot.' },
        trees: { name: 'Under the trees', icon: '🌳', cost: 0, fx: { stress: -14, social: 6 }, text: 'Cool shade and the hum of the capital.' }
      } },
    garden_city: { name: 'Garden City nights', place: 'ph_garden', layout: 'club', sign: 'GARDEN CITY', where: 'GRA, Port Harcourt', fee: 8000, mins: 180, from: 22, to: 28, fx: { fun: 20, social: 14, energy: -10 },
      spots: {
        floor: { name: 'Dance floor', icon: '🪩', cost: 0, fx: { fun: 24, social: 12, energy: -14 }, text: 'Owerri bongo into amapiano. PH does not sleep.' },
        dj: { name: 'DJ booth', icon: '🎧', cost: 0, fx: { fun: 12, social: 6 }, text: 'The DJ greets everyone from Rumuola.' },
        bar: { name: 'Bar', icon: '🍸', cost: 5000, fx: { fun: 10, social: 8 }, text: 'Palm wine cocktails. Strong.' },
        vip: { name: 'VIP booth', icon: '🍾', cost: 75000, fx: { fun: 28, social: 24, stress: -8 }, text: 'Oil-service men order bottles by the crate.' },
        spray: { name: 'Spray money', icon: '💸', cost: 20000, fx: { fun: 20, social: 18 }, text: 'Notes rain down. The hype man calls you chairman.' }
      } },
    mile1: { name: 'Mile 1 market', place: 'ph_mile1', layout: 'market', sign: 'MILE 1 MARKET', where: 'D-Line, Port Harcourt', fee: 0, mins: 120, from: 7, to: 18, fx: { energy: -6 },
      spots: {
        fabric: { name: 'Wrapper lane', icon: '🧵', cost: 0, fx: { fun: 6 }, xp: { craft: 1 }, text: 'George wrappers and Kalabari prints.' },
        phones: { name: 'Phone stalls', icon: '📱', cost: 0, fx: { fun: 5 }, xp: { tech: 1 }, text: 'Chargers, cases and arguments about football.' },
        buka: { name: 'Fish and bole', icon: '🐟', cost: 2000, fx: { hunger: 40 }, text: 'Roast plantain, catfish and pepper sauce.' },
        shoes: { name: 'Fish sellers', icon: '🦐', cost: 0, fx: { fun: 4 }, xp: { hustle: 1, charisma: 1 }, text: 'Periwinkle, crayfish and loud bargaining.' },
        gate: { name: 'Market gate', icon: '🚪', cost: 0, fx: { social: 6 }, text: 'Keke riders call out for Rumuokoro.' }
      } },
    isaac_boro: { name: 'Isaac Boro Park', place: 'ph_isaac', layout: 'park', sign: 'ISAAC BORO PARK', where: 'Old GRA, Port Harcourt', fee: 0, mins: 150, from: 7, to: 19, fx: { fun: 12, stress: -8 },
      spots: {
        stage: { name: 'Bandstand', icon: '🎤', cost: 0, fx: { fun: 18, social: 10 }, text: 'An ogene band warms up for the weekend.' },
        seats: { name: 'Steps', icon: '🪑', cost: 0, fx: { stress: -10, fun: 6 }, text: 'Old men argue politics on the steps.' },
        food: { name: 'Corn and ube', icon: '🌽', cost: 1000, fx: { hunger: 25, fun: 4 }, text: 'Roast corn and ube from the woman by the gate.' },
        art: { name: 'Memorial', icon: '🗿', cost: 0, fx: { fun: 6 }, xp: { craft: 1 }, text: 'You read the plaques under the old statue.' },
        trees: { name: 'Under the trees', icon: '🌳', cost: 0, fx: { stress: -14, social: 6 }, text: 'Old trees, quiet paths, a cool breeze from the creek.' }
      } }
  };
  // Friends who hang out in a live room (NPC id -> spot). Lagos people stay in Lagos rooms.
  var ROOM_NPCS = {
    market: { bisi: 'buka' }, park: { femi: 'stage' }, tidewater: { kunle: 'lounge' },
    beach: { zainab: 'volley' }, club: { chiamaka: 'floor' }
  };
  // Local friends in Abuja and Port Harcourt rooms. Kept apart from NPCS (and its random pool) so old lives replay unchanged.
  // perk at friendship 40+ (rules 15): free entry, or one free plate a day at a spot.
  var LOCALS = {
    hauwa:  { name: 'Hauwa',  role: 'civil servant',          room: 'wuse_mkt',    spot: 'buka',  perk: { spot: 'buka' },  text: 'She buys lunch for the whole office here.' },
    musa:   { name: 'Musa',   role: 'mai shayi (tea seller)',  room: 'millennium',  spot: 'food',  perk: { spot: 'food' },  text: 'Sweet tea and gist by the river.' },
    kachi:  { name: 'Kachi',  role: 'party promoter',          room: 'wuse2',       spot: 'bar',   perk: { entry: true },   text: 'Knows every bouncer on the strip.' },
    ibiere: { name: 'Ibiere', role: 'fish trader',             room: 'mile1',       spot: 'shoes', perk: { spot: 'buka' },  text: 'Her boats come in from the creeks before dawn.' },
    tamuno: { name: 'Tamuno', role: 'oil-service engineer',    room: 'garden_city', spot: 'vip',   perk: { entry: true },   text: 'Two weeks offshore, two weeks in GRA.' },
    ebiere: { name: 'Ebiere', role: 'teacher',                 room: 'isaac_boro',  spot: 'seats', perk: { spot: 'food' },  text: 'Marks homework on the park steps.' }
  };
  // Weekly room nights: one event per venue on a fixed weekday (0 Mon … 6 Sun), joined once inside the room.
  var ROOM_NIGHTS = {
    beach:       { spot: 'bonfire', dow: 6, from: 12, to: 18, name: 'Sunday beach jam', icon: '🥁', fee: 3000, fx: { fun: 25, social: 20, stress: -10 }, crew: 'Drummers', text: 'Talking drums, sand dancing and suya by the waves.' },
    tidewater:   { spot: 'dj', dow: 6, from: 16, to: 22, name: 'Sunday day party', icon: '🌅', fee: 15000, fx: { fun: 25, social: 25, stress: -8 }, crew: 'Guest DJ', text: 'The deck fills up and the DJ plays into the sunset.' },
    club:        { spot: 'dj', dow: 5, from: 23, to: 27, name: 'Amapiano Saturday', icon: '🎹', fee: 15000, fx: { fun: 30, social: 22, energy: -15 }, crew: 'Log drummer', text: 'The log drum hits and the whole strip moves as one.' },
    market:      { spot: 'gate', dow: 3, from: 9, to: 15, name: 'Thursday fabric day', icon: '🧵', fee: 0, fx: { fun: 8, social: 10 }, xp: { craft: 1, hustle: 1 }, crew: 'Lace trader', text: 'New lace arrives from the warehouse. You learn which bales are real.' },
    park:        { spot: 'stage', dow: 4, from: 18, to: 23, name: 'Friday poetry and highlife', icon: '📜', fee: 2000, fx: { fun: 22, social: 15, stress: -10 }, xp: { charisma: 1 }, crew: 'Poet', text: 'Spoken word, then a highlife band until late.' },
    wuse2:       { spot: 'spray', dow: 4, from: 22, to: 27, name: 'Friday jollof and afrobeats', icon: '🍛', fee: 10000, fx: { fun: 25, social: 20, hunger: 25 }, crew: 'Hype man', text: 'Party jollof at midnight and the DJ never stops.' },
    wuse_mkt:    { spot: 'gate', dow: 1, from: 9, to: 15, name: 'Tuesday grain day', icon: '🌾', fee: 0, fx: { social: 10 }, xp: { hustle: 1 }, crew: 'Grain trader', text: 'Lorries from the north unload. Prices move by the hour.' },
    millennium:  { spot: 'stage', dow: 6, from: 10, to: 17, name: 'Picnic Sunday', icon: '🧺', fee: 2000, fx: { fun: 20, social: 15, stress: -12 }, crew: 'Choir', text: 'Families, picnic mats and a choir by the river.' },
    garden_city: { spot: 'dj', dow: 5, from: 23, to: 27, name: 'Garden City Saturday', icon: '🎷', fee: 12000, fx: { fun: 28, social: 22, energy: -15 }, crew: 'Saxophonist', text: 'Live sax over the beats. PH shows Lagos how it is done.' },
    mile1:       { spot: 'gate', dow: 2, from: 7, to: 13, name: 'Wednesday fish market', icon: '🐟', fee: 0, fx: { social: 10, hunger: 10 }, xp: { hustle: 1 }, crew: 'Boat woman', text: 'The boats come in from the creeks before the sun is high.' },
    isaac_boro:  { spot: 'stage', dow: 5, from: 15, to: 19, name: 'Saturday ogene evening', icon: '🔔', fee: 1000, fx: { fun: 20, social: 14, stress: -10 }, crew: 'Ogene band', text: 'Ogene bells and masquerade dancers under the old trees.' }
  };
  // Lagoon Boat Cruise: board at the Ikoyi jetty, then move between spots on deck (a shared scene).
  var CRUISE = {
    place: 'lagoon_cruise', district: 'ikoyi', fare: 8000, decFare: 20000, mins: 120, fx: { fun: 30, social: 20, stress: -12 },
    spots: {
      helm: { name: "Captain's helm", icon: '☸️', cost: 0, fx: { fun: 10 }, text: 'The captain lets you hold the wheel for a minute.' },
      sun: { name: 'Sun deck', icon: '☀️', cost: 0, fx: { stress: -8, energy: 5 }, text: 'You stretch out on a lounger in the breeze.' },
      bar: { name: 'Deck bar', icon: '🍹', cost: 2500, fx: { hunger: 15, fun: 8 }, text: 'Chapman with plenty of ice.' },
      party: { name: 'Party deck', icon: '🪩', cost: 0, fx: { fun: 18, social: 12, energy: -10 }, text: 'Afrobeats on the speakers, everyone dancing.' },
      rail: { name: 'The rail', icon: '🌊', cost: 0, fx: { stress: -5, fun: 5 }, text: 'The skyline slides past over the water.' }
    },
    sights: ['A superyacht just sailed past', 'Fishermen wave from a canoe', 'The Third Mainland Bridge glows in the distance', 'A jet ski races the boat', 'Banana Island mansions line the shore']
  };
  // A Lagos white wedding: plan it (book a Saturday at least four weeks out, pay 30%), then hold it on the day.
  var WHITE_WEDDING = {
    leadDays: 28, deposit: 0.3,
    venues: {
      yaba_hall: { name: 'Community hall, Yaba', district: 'yaba', cost: 1200000, guests: 200 },
      ikeja_centre: { name: 'Events centre, Ikeja', district: 'ikeja', cost: 3500000, guests: 400 },
      lekki_marquee: { name: 'Lagoon marquee, Lekki', district: 'lekki', cost: 8000000, guests: 500 },
      vi_ballroom: { name: 'Hotel ballroom, Victoria Island', district: 'vi', cost: 18000000, guests: 800 },
      eko_hall: { name: 'Grand hall, Eko Atlantic', district: 'vi', cost: 40000000, guests: 1500 }
    },
    planners: { none: { name: 'Plan it yourselves', cost: 0, q: 0, stress: 25 }, standard: { name: 'Wedding planner', cost: 800000, q: 1, stress: 8 }, premium: { name: 'Celebrity-grade planner', cost: 3000000, q: 2, stress: 0 } },
    asoebi: { none: { name: 'No aso-ebi', cost: 0, q: 0 }, family: { name: 'Aso-ebi for both families', cost: 400000, q: 1 }, full: { name: 'Aso-ebi for family and friends', cost: 1500000, q: 2 } },
    // Vendors are priced per guest: catering (jollof, small chops, cake), photo and video, DJ or band, MC, makeup and gele.
    vendors: { basic: { name: 'Basic vendors', perGuest: 6000, q: 0 }, classic: { name: 'Classic vendors', perGuest: 12000, q: 1 }, luxury: { name: 'Luxury vendors', perGuest: 25000, q: 2 } },
    themes: {
      gold_white: { name: 'Gold and white', a: '#d4af37', b: '#ffffff' }, blush: { name: 'Blush and champagne', a: '#f4c2c2', b: '#f7e7ce' },
      emerald: { name: 'Emerald and gold', a: '#1f6f4a', b: '#d4af37' }, royal: { name: 'Royal blue and silver', a: '#1f3a8a', b: '#c0c6cc' },
      burgundy: { name: 'Burgundy and gold', a: '#7a1f2b', b: '#d4af37' }, lilac: { name: 'Lilac and silver', a: '#b49ad8', b: '#dfe3e8' }
    },
    decor: { simple: { name: 'Simple', cost: 600000, q: 0, text: 'Chair covers, table flowers and a ribbon entrance.' }, elegant: { name: 'Elegant', cost: 2500000, q: 1, text: 'Ceiling drapes with fairy lights, a flower-wall stage and tall centrepieces.' }, grand: { name: 'Grand', cost: 8000000, q: 2, text: 'Crystal chandeliers, a mirrored aisle, a floral arch entrance and a raised stage.' } },
    extras: { arch: { name: 'Floral entrance arch', cost: 400000 }, sparks: { name: 'Cold sparks for the first dance', cost: 300000 }, booth: { name: 'Photo booth', cost: 250000 }, drone: { name: 'Drone video', cost: 350000 }, band: { name: 'Live highlife band', cost: 900000 }, fireworks: { name: 'Fireworks at the send-off', cost: 600000 } },
    afterparty: { none: { name: 'No after-party', cost: 0, fun: 0 }, lounge: { name: 'Lounge after-party', cost: 1000000, fun: 15 }, beach: { name: 'Beach after-party', cost: 2500000, fun: 25 }, yacht: { name: 'Yacht after-party', cost: 6000000, fun: 35 } }
  };
  // New-player setup: pick exactly two traits (a small head start), and a first home your origin can afford.
  var TRAITS = {
    streetwise: { name: 'Street-smart', icon: '🧠', text: 'You know which bus stop has wahala and which one has deals.', xp: { hustle: 12 } },
    techie: { name: 'Tech-head', icon: '💻', text: 'You fix everyone\'s phone and you can code a little.', xp: { tech: 12 } },
    smooth: { name: 'Smooth talker', icon: '😎', text: 'You can talk your way into most rooms and out of most trouble.', xp: { charisma: 12 } },
    chef: { name: 'Kitchen magic', icon: '🍲', text: 'Your jollof has settled family arguments.', xp: { cooking: 12 } },
    performer: { name: 'Born performer', icon: '🎤', text: 'Music, skits, the dance floor: you light it up.', xp: { music: 12 } },
    gymrat: { name: 'Gym rat', icon: '💪', text: 'Up before the sun for a run on the bridge.', xp: { fitness: 12 } },
    maker: { name: 'Good with hands', icon: '🛠️', text: 'Tailoring, carpentry, wiring: you can make it or mend it.', xp: { craft: 12 } },
    cool: { name: 'Cool head', icon: '🧊', text: 'Go-slow, NEPA, landlord: nothing shakes you.', needs: { stress: -15 } },
    social: { name: 'Life of the party', icon: '🎉', text: 'You know somebody at every owambe.', needs: { social: 20, fun: 10 } },
    earlybird: { name: 'Early bird', icon: '🌅', text: 'Awake at 5am without an alarm, full of energy.', needs: { energy: 10, hunger: 5 } }
  };
  // Rules 42: study paths. Degrees at the universities, apprenticeships at workshops, short certificates in the evenings.
  // fee: paid once to enrol (naira before inflation); classes: sessions to finish; xp per class in the path's skill;
  // stipend: a small pay per apprenticeship day. Finishing gives a qualification on your CV and a head start in careers
  // that use the same skill (you start one rank up). Degrees also count as a university degree. resident: only for
  // people who live in that (visit-only) city.
  var WKD = [0, 1, 2, 3, 4], MSA = [0, 1, 2, 3, 4, 5];
  var STUDY = {
    unilag_cs:   { kind: 'degree', name: 'BSc Computer Science', where: 'University of Lagos', district: 'yaba', skill: 'tech', fee: 180000, classes: 24, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    unilag_bus:  { kind: 'degree', name: 'BSc Business Administration', where: 'University of Lagos', district: 'yaba', skill: 'charisma', fee: 160000, classes: 24, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    lasu_music:  { kind: 'degree', name: 'BA Creative Arts (Music)', where: 'LASU, Ojo', district: 'festac', skill: 'music', fee: 120000, classes: 24, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    yabatech_hm: { kind: 'degree', name: 'HND Hospitality and Catering', where: 'Yaba College of Technology', district: 'yaba', skill: 'cooking', fee: 90000, classes: 20, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    uniabuja_law:{ kind: 'degree', name: 'LLB Law', where: 'University of Abuja', district: 'abj_airport', skill: 'charisma', fee: 200000, classes: 28, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    uniport_eng: { kind: 'degree', name: 'BEng Petroleum Engineering', where: 'University of Port Harcourt', district: 'ph_choba', skill: 'craft', fee: 220000, classes: 28, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    legon_econ:  { kind: 'degree', name: 'BSc Economics', where: 'University of Ghana, Legon', district: 'acc_legon', skill: 'charisma', fee: 200000, classes: 24, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    knust_eng:   { kind: 'degree', name: 'BSc Computer Engineering', where: 'KNUST, Kumasi', district: 'kum_knust', skill: 'tech', fee: 190000, classes: 24, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 } },
    ldn_msc:     { kind: 'degree', name: 'MSc Finance', where: 'a London university, Westminster', district: 'ldn_westminster', skill: 'tech', fee: 3000000, classes: 20, xp: 5, mins: 180, when: { days: WKD, from: 9, to: 17 }, resident: true },
    ctn_film:    { kind: 'degree', name: 'BA Film and Media', where: 'a Cape Town university, Observatory', district: 'ctn_obs', skill: 'craft', fee: 600000, classes: 22, xp: 4, mins: 180, when: { days: WKD, from: 8, to: 16 }, resident: true },
    tailor:      { kind: 'apprentice', name: 'Tailoring apprenticeship', where: "the tailor's shop, Festac", district: 'festac', skill: 'craft', fee: 15000, classes: 16, xp: 4, stipend: 1500, mins: 240, when: { days: MSA, from: 8, to: 14 } },
    mechanic:    { kind: 'apprentice', name: 'Auto mechanic apprenticeship', where: 'a Ladipo workshop, Mushin', district: 'mushin', skill: 'craft', fee: 20000, classes: 18, xp: 4, stipend: 1500, mins: 240, when: { days: MSA, from: 8, to: 14 } },
    phonefix:    { kind: 'apprentice', name: 'Phone repair apprenticeship', where: 'Computer Village, Ikeja', district: 'ikeja', skill: 'tech', fee: 20000, classes: 16, xp: 4, stipend: 1500, mins: 240, when: { days: MSA, from: 9, to: 15 } },
    chef:        { kind: 'apprentice', name: 'Kitchen apprenticeship', where: 'a buka kitchen on Lagos Island', district: 'island', skill: 'cooking', fee: 10000, classes: 16, xp: 4, stipend: 1500, mins: 240, when: { days: MSA, from: 7, to: 13 } },
    kente:       { kind: 'apprentice', name: 'Kente weaving apprenticeship', where: 'Bonwire Kente Village', district: 'kum_manhyia', skill: 'craft', fee: 12000, classes: 16, xp: 4, stipend: 1500, mins: 240, when: { days: MSA, from: 8, to: 14 } },
    bootcamp:    { kind: 'cert', name: 'Coding bootcamp certificate', where: 'the Yaba tech hub', district: 'yaba', skill: 'tech', fee: 60000, classes: 8, xp: 5, mins: 120, when: { days: WKD, from: 17, to: 21 } },
    marketing:   { kind: 'cert', name: 'Digital marketing certificate', where: 'Computer Village, Ikeja', district: 'ikeja', skill: 'hustle', fee: 40000, classes: 8, xp: 5, mins: 120, when: { days: WKD, from: 17, to: 21 } },
    production:  { kind: 'cert', name: 'Music production certificate', where: 'the recording studio, Surulere', district: 'surulere', skill: 'music', fee: 50000, classes: 8, xp: 5, mins: 120, when: { days: WKD, from: 17, to: 21 } },
    trainer:     { kind: 'cert', name: 'Personal trainer certificate', where: 'Surulere', district: 'surulere', skill: 'fitness', fee: 35000, classes: 8, xp: 5, mins: 120, when: { days: MSA, from: 6, to: 9 } }
  };
  // Rules 43: Eko Lagoon Lights, a floating ring stage on the Lagos Lagoon off Ikoyi. Shows on Friday and Saturday
  // nights; a different made-up headline act each week. Watch free from the Ikoyi shore or pay for a front-row boat.
  var LAGOON_SHOW = { name: 'Eko Lagoon Lights', district: 'ikoyi', x: 20.5, y: 17.5, days: [4, 5], from: 20, to: 23,
    acts: ['TIDE & THUNDER', 'SISI MARINA', 'DJ KOKORO', 'IRAWO LIVE', 'THE DANFO BRASS', 'OMO LAGOS', 'AYO NIGHTS', 'KOLA & THE WAVES', 'NEON OWAMBE', 'LADY AJE'],
    boat: 15000 };
  // Rules 44: the promotion exam for the top two ranks: three questions in the career's field ([question, options, right]).
  var PROMO_EXAM = {
    hustle: [['A customer haggles hard. What keeps the sale and your margin?', ['Offer a small extra instead of a big discount', 'Drop the price to cost', 'Refuse to talk'], 0], ['Stock is running low before a busy weekend. You…', ['Restock early with what sells fastest', 'Wait and see', 'Buy a bit of everything'], 0], ['A new rival opens next door. Best first move?', ['Look after your regulars and stand out', 'Copy all their prices', 'Close for a week'], 0], ['How do you know a product is worth stocking?', ['It sells again and leaves a profit', 'It looks fancy', 'A friend likes it'], 0]],
    tech: [['A mistake reaches customers. What first?', ['Stop the damage, then find the cause', 'Blame someone else', 'Ignore it till Monday'], 0], ['Two big jobs, one week. You…', ['Do the one people need most, well', 'Rush both half done', 'Start a third'], 0], ['A teammate\'s work is hard to follow. You…', ['Ask questions and suggest a clearer way', 'Redo it secretly', 'Say nothing'], 0], ['Why check your work before it goes out?', ['To catch problems before others do', 'Because the boss says so', 'It is not needed'], 0]],
    charisma: [['An angry customer shouts at you. You…', ['Stay calm, listen, then fix what you can', 'Shout back', 'Walk away'], 0], ['Your team is tired before a big deadline. You…', ['Share the load and plan breaks', 'Threaten them', 'Do nothing'], 0], ['A client asks for something you cannot promise. You…', ['Say what you can do and when', 'Promise anyway', 'Ignore the email'], 0], ['Good feedback is…', ['Specific, kind and about the work', 'Only praise', 'Only blame'], 0]],
    cooking: [['Raw chicken and salad on the same board?', ['Never: separate boards or wash well', 'Fine if quick', 'Only on Sundays'], 0], ['The pass is backing up at dinner rush. You…', ['Call the orders clearly and work in order', 'Cook whatever you like', 'Take a break'], 0], ['Food costs are too high. You…', ['Cut waste and plan portions', 'Use worse ingredients secretly', 'Raise prices by half'], 0], ['A guest has a nut allergy. You…', ['Tell the kitchen and keep their plate clean of nuts', 'Pick the nuts off', 'Hope for the best'], 0]],
    craft: [['Before using a power tool you…', ['Check it and wear the safety gear', 'Just start', 'Ask a stranger'], 0], ['Measure twice, cut…', ['Once', 'Twice', 'Never'], 0], ['A client wants it faster than is safe. You…', ['Explain the safe time and options', 'Skip the safety checks', 'Walk off the job'], 0], ['Your apprentice makes a mistake. You…', ['Show them how to do it right', 'Shout at them', 'Hide it'], 0]],
    music: [['The sound is feeding back on stage. You…', ['Turn down and move the mic from the speaker', 'Turn it up', 'Keep singing'], 0], ['Before a big show you…', ['Rehearse the set and check the sound', 'Party all night', 'Change every song'], 0], ['Someone samples your song without asking. You…', ['Talk to them and agree credit and pay', 'Insult them online', 'Do nothing ever'], 0], ['A good set list…', ['Builds energy and ends strong', 'Is random', 'Is all slow songs'], 0]],
    fitness: [['Someone feels a sharp pain mid-task. You…', ['Stop and check them', 'Push through', 'Add more load'], 0], ['To build fitness safely…', ['Increase step by step and rest', 'Do everything on day one', 'Never rest'], 0], ['Before heavy work or training you…', ['Warm up', 'Eat a big meal', 'Skip it'], 0], ['Water during hard work?', ['Small sips often', 'None at all', 'Two litres at once'], 0]]
  };
  // Rules 44: campus life while you study for a degree: a week of events that come round by the calendar.
  var CAMPUS_EVENTS = {
    strike: { name: 'Lecturers\' strike', icon: '✊', text: 'The lecturers\' union has gone on strike. No classes this week.', nigeria: true },
    exams: { name: 'Exam week', icon: '📝', text: 'It is exam week: every class you attend this week counts double.' },
    party: { name: 'Campus send-forth party', icon: '🎉', text: 'The final-year students are throwing a send-forth party on campus.' },
    election: { name: 'Student union election', icon: '🗳️', text: 'Student union elections: posters everywhere and a big debate night.' }
  };
  var STUDY_KINDS = { degree: { name: 'University degree', icon: '🎓' }, apprentice: { name: 'Apprenticeship', icon: '🧰' }, cert: { name: 'Short certificate', icon: '📜' } };
  var START_ABROAD = {
    accra: { homes: { lapo: 'acc_jt_room', mid: 'acc_osu_flat', nepo: 'acc_el_house' }, cash: 1.2 },
    ldn: { homes: { lapo: 'ldn_pk_room', mid: 'ldn_wb_flat', nepo: 'ldn_nh_house' }, cash: 5 },
    dxb: { homes: { lapo: 'dxb_dr_room', mid: 'dxb_mr_studio', nepo: 'dxb_pl_villa' }, cash: 4 },
    ctn: { homes: { lapo: 'ctn_ob_room', mid: 'ctn_cb_flat', nepo: 'ctn_cb_villa' }, cash: 1.6 }
  };
  // Rules 49: the birth lottery pays in the money of the city you start in. A LAPO Baby lands with 1,000 of the local
  // money abroad (£1,000 in London, ₵1,000 in Accra, R1,000 in Cape Town, AED 1,000 in Dubai) or ₦500,000 in Lagos.
  // An Ajepako gets 2.5 times that and a Nepo Baby 10 times.
  var START_LOCAL = { lagos: 500000, accra: 1000, ldn: 1000, dxb: 1000, ctn: 1000 };
  var START_MULT = { lapo: 1, mid: 2.5, nepo: 10 };
  var START_HOMES = { lapo: ['mushin_room', 'ikorodu_room', 'festac_room'], mid: ['yaba_selfcon', 'suru_selfcon', 'yaba_share', 'ikeja_selfcon'], nepo: ['lekki_studio', 'yaba_2bed', 'ajah_2bed'] };
  var ORIGINS = {
    lapo: { name: 'LAPO Baby', cash: 8000, home: 'mushin_room', text: 'You start with ₦8,000 and a room in Mushin. A microfinance officer has your number.' },
    mid:  { name: 'Ajepako', cash: 60000, home: 'yaba_selfcon', text: 'Your parents scraped together ₦60,000 and paid for a self-con in Yaba.' },
    // Not in the birth lottery: chosen when a life with children ends (the next generation).
    heir: { name: 'Heir', cash: 0, home: 'yaba_selfcon', text: 'The family meeting is over and the estate is shared. Your parent\'s story is done; yours starts now.' },
    nepo: { name: 'Nepo Baby', cash: 800000, home: 'lekki_studio', allowance: 25000, allowanceWeeks: 8, text: 'Daddy paid for a Lekki studio, put ₦800,000 in your account and sends ₦25,000 a week. For now.' }
  };

  // Pulse Fitness & Pilates (fictional): seven branches around Lagos. Same rooms everywhere, but the Island
  // costs more and Eko Atlantic the most. Their acts come in with rules 18 (BRANCH_ACTS, keyed by place).
  var PULSE_BRANCHES = [
    ['pulse_ikoyi', 'ikoyi', 20.7, 20.3, 1.8, 'Ikoyi'], ['pulse_vi', 'vi', 19.9, 25.9, 1.8, 'Victoria Island'], ['pulse_eko', 'vi', 17.7, 29.4, 2.5, 'Eko Atlantic'],
    ['pulse_lekki', 'lekki', 27.5, 23.2, 1.8, 'Lekki'], ['pulse_ikeja', 'ikeja', 10.8, 4.7, 1, 'Ikeja'], ['pulse_yaba', 'yaba', 15.7, 14.4, 1, 'Yaba'], ['pulse_surulere', 'surulere', 10.7, 18.8, 1, 'Surulere']
  ];
  var BRANCH_ACTS = {};
  function pulseActs(b) {
    var id = b[0], f = b[4], c = function (v) { return Math.round(v * f / 100) * 100; };
    return [
      { id: id + '_weights', label: 'Weights session', mins: 60, cost: c(2500), fx: { energy: -12, stress: -6, hygiene: -10 }, xp: { fitness: 1 }, when: { from: 5, to: 23 } },
      { id: id + '_tread', label: 'Run on the treadmills', mins: 45, cost: c(2000), fx: { energy: -10, stress: -5, hygiene: -8 }, xp: { fitness: 1 }, when: { from: 5, to: 23 } },
      { id: id + '_pilates', label: 'Pilates class', mins: 60, cost: c(4000), fx: { energy: -8, stress: -10, hygiene: -6 }, xp: { fitness: 1 }, when: { from: 7, to: 20 } },
      { id: id + '_yoga', label: 'Yoga studio session', mins: 60, cost: c(3500), fx: { stress: -12, energy: -4 }, when: { from: 6, to: 21 } },
      { id: id + '_smoothie', label: 'Smoothie bar', mins: 15, cost: c(2500), fx: { hunger: 12, fun: 2 }, when: { from: 6, to: 22 } },
      { id: id + '_shower', label: 'Showers and changing room', mins: 15, cost: c(500), fx: { hygiene: 28 }, when: { from: 5, to: 23 } },
      { id: id + '_desk', label: 'Front-desk shift (sign members in)', mins: 240, earn: 2600, fx: { energy: -10 }, xp: { charisma: 1 }, gig: true, fest: true, when: { from: 6, to: 20 } }
    ];
  }
  var PULSE_PLACES = PULSE_BRANCHES.map(function (b) { BRANCH_ACTS[b[0]] = pulseActs(b); return { id: b[0], icon: '🧘', name: 'Pulse Fitness & Pilates, ' + b[5], type: 'outdoors', glyph: 'dumbbell', district: b[1], x: b[2], y: b[3], acts: [], chain: 'pulse', tier: b[4], text: 'One of seven Pulse branches: weights, treadmills, a Pilates and yoga studio, a smoothie bar and showers.' + (b[4] > 2 ? ' Eko Atlantic prices.' : b[4] > 1 ? ' Island prices.' : ' Mainland prices.') }; });

  // Letter hunts: a fictional headliner's new single, its letters hidden around Lagos. Solve a riddle, go there,
  // catch the glowing letter in the walk-in. One hunt a real week, in turn. A badge only: no money, no game state.
  PULSE_PLACES.forEach(function (p) { p.nogem = true; PLACES.push(p); });

  // Rules 19: police divisions, polling units and hospital rooms (CIVIC_ACTS, keyed by place, like BRANCH_ACTS).
  // Cases, the cell and the hospital doctor are engine specials; the live boards and the ballot itself are drawing and
  // the shared election (gov.js), so nothing here pays well: the only gigs are small, once a day.
  var CIVIC_ACTS = {};
  var POLICE_DIVS = [['police_ikeja', 'ikeja', 9.3, 4.9, 'Ikeja'], ['police_oshodi', 'oshodi', 10.9, 9.6, 'Oshodi'], ['police_surulere', 'surulere', 9.4, 18.5, 'Surulere'],
    ['police_yaba', 'yaba', 14.4, 15.6, 'Yaba'], ['police_island', 'island', 16.7, 21.4, 'Lagos Island'], ['police_lekki', 'lekki', 27.0, 24.6, 'Lekki'],
    ['police_garki', 'abj_garki', 16.6, 15.4, 'Garki'], ['police_phgra', 'ph_gra', 12.6, 11.4, 'GRA Port Harcourt']];
  var CIVIC_PLACES = POLICE_DIVS.map(function (b) {
    var id = b[0];
    CIVIC_ACTS[id] = [
      { id: id + '_report', label: 'Report a case at the front desk', mins: 45, fx: { stress: 4 }, special: 'report', fest: true, when: { from: 0, to: 24 } },
      { id: id + '_check', label: 'Ask the IPO about your case', mins: 30, fx: { stress: 3 }, special: 'casecheck', when: { from: 8, to: 18 } },
      { id: id + '_mobilise', label: 'Give the IPO "mobilisation" (fuel for the investigation)', mins: 15, cost: 3000, special: 'mobilise', when: { from: 8, to: 18 } },
      { id: id + '_bench', label: 'Sit on the waiting bench and watch', mins: 30, fx: { stress: 2, fun: 2 } },
      { id: id + '_food', label: 'Bring food to someone in the cell', mins: 30, cost: 1500, fx: { social: 8, stress: -2 }, when: { from: 9, to: 18 } },
      { id: id + '_watch', label: 'Neighbourhood watch patrol (night)', mins: 180, earn: 2000, fx: { energy: -12, stress: 4 }, xp: { fitness: 1 }, gig: true, fest: true, when: { from: 19, to: 24 } }
    ];
    return { id: id, icon: '🚓', name: b[4] + ' Police Division', type: 'services', glyph: 'badge', district: b[1], x: b[2], y: b[3], acts: [], civic: 'police',
      text: 'Front desk, the IPOs\' office, the cell and a long bench. Report a case, follow it up, or wait for someone. Bail is free, says the sign.' };
  });
  var POLL_AT = { ikeja: [10.7, 3.4], ikorodu: [28.8, 3.6], oshodi: [9.4, 9.4], mushin: [11.8, 12.4], festac: [2.9, 17.4], surulere: [10.6, 17.2],
    yaba: [15.9, 15.9], island: [15.2, 21.6], ikoyi: [20.0, 21.8], vi: [18.4, 25.5], lekki: [28.9, 24.8], ajah: [38.6, 24.4] };
  Object.keys(POLL_AT).forEach(function (d, i) {
    var id = 'poll_' + d;
    CIVIC_ACTS[id] = [
      { id: id + '_accredit', label: 'Queue and get accredited', mins: 45, fx: { stress: 4, social: 3 }, special: 'accredit', fest: true },
      { id: id + '_board', label: 'Watch the count at the results board', mins: 30, fx: { fun: 4, social: 3 } },
      { id: id + '_educate', label: 'Help at the voter education stand', mins: 60, fx: { social: 6, energy: -4 }, xp: { charisma: 1 } },
      { id: id + '_water', label: 'Sell pure water to the queue', mins: 120, earn: 1800, fx: { energy: -8, hygiene: -4 }, gig: true, fest: true, when: { from: 8, to: 18 } }
    ];
    CIVIC_PLACES.push({ id: id, icon: '🗳️', name: 'Polling Unit ' + String(i * 7 + 3).padStart(3, '0') + ', ' + DISTRICTS[d].name, type: 'services', glyph: 'ballot', district: d, x: POLL_AT[d][0], y: POLL_AT[d][1], acts: [], civic: 'polling',
      text: 'Voting cubicles, the accreditation desk, the ballot box and the live results board. On election weekend this is where your district votes.' });
  });
  // Every hospital gets the same rooms: reception, the doctor, the pharmacy, a ward bed, the waiting area and a zobo kiosk.
  PLACES.filter(function (p) { return p.glyph === 'cross'; }).forEach(function (p) {
    var id = 'hosp_' + p.id;
    CIVIC_ACTS[p.id] = [
      { id: id + '_card', label: 'Open a hospital card at reception', mins: 30, cost: 1000, fx: { stress: 3 } },
      { id: id + '_doctor', label: 'See the doctor', mins: 90, cost: 6000, fx: { stress: -4 }, special: 'doctor', when: { from: 8, to: 20 } },
      { id: id + '_ward', label: 'Rest on a ward bed (drip and fan)', mins: 180, cost: 4000, fx: { energy: 22, stress: -8, hygiene: -4 } },
      { id: id + '_wait', label: 'Wait in the waiting area', mins: 45, fx: { stress: 5, energy: -2 } },
      { id: id + '_zobo', label: 'Zobo and chin-chin at the kiosk', mins: 15, cost: 600, fx: { hunger: 8, fun: 2 } },
      { id: id + '_porter', label: 'Porter shift (push trolleys, run errands)', mins: 240, earn: 2400, fx: { energy: -12, hygiene: -6 }, xp: { fitness: 1 }, gig: true, fest: true, when: { from: 7, to: 19 } }
    ];
  });
  // Rules 19: the High Court, a city library, a grand hotel, a casino (the house always wins over time) and an office tower.
  CIVIC_PLACES.push(
    { id: 'high_court', icon: '⚖️', name: 'Lagos High Court, Island', type: 'services', glyph: 'gavel', district: 'island', x: 16.3, y: 22.3, acts: [], civic: 'court', text: 'The judge\'s bench, the dock, the witness box, lawyers in wigs and a public gallery. Court is in session from 9.' },
    { id: 'city_library', icon: '📚', name: 'Lagos City Library, Yaba', type: 'learn', glyph: 'book', district: 'yaba', x: 15.0, y: 15.3, acts: [], civic: 'library', text: 'Rows of shelves, reading tables, a computer room and a strict librarian.' },
    { id: 'grand_hotel', icon: '🏨', name: 'Marina Grand Hotel, Victoria Island', type: 'nightlife', glyph: 'hotel', district: 'vi', x: 19.5, y: 25.4, acts: [], civic: 'hotel', text: 'A marble lobby, a chandelier, the pool atrium, the spa and the buffet. Rooms by the night.' },
    { id: 'lagoon_casino', icon: '🎰', name: 'Lagoon Casino, Victoria Island', type: 'nightlife', glyph: 'dice', district: 'vi', x: 18.5, y: 24.9, acts: [], civic: 'casino', text: 'Slots, roulette and blackjack under a gold dome. 18 and over. The house always wins in the end.' },
    { id: 'office_tower', icon: '🏢', name: 'Marina Towers', type: 'services', glyph: 'tower', district: 'island', x: 15.5, y: 23.4, acts: [], civic: 'office', text: 'Glass towers on the Marina: a lobby with reception, a co-working floor, meeting rooms and the building\'s canteen.' }
  );
  CIVIC_ACTS.high_court = [
    { id: 'court_gallery', label: 'Watch a case from the public gallery', mins: 90, fx: { fun: 6, stress: 2 }, when: { days: [0, 1, 2, 3, 4], from: 9, to: 16 } },
    { id: 'court_affidavit', label: 'Swear an affidavit at the registry', mins: 45, cost: 1500, fx: { stress: 3 }, when: { days: [0, 1, 2, 3, 4], from: 8, to: 15 } },
    { id: 'court_lawyer', label: 'Pay a lawyer for an hour of advice', mins: 60, cost: 25000, fx: { stress: -8 }, xp: { charisma: 1 }, when: { days: [0, 1, 2, 3, 4], from: 9, to: 17 } },
    { id: 'court_bench', label: 'Sit on the corridor bench and wait for your matter', mins: 120, fx: { stress: 6, energy: -4 }, when: { days: [0, 1, 2, 3, 4], from: 8, to: 16 } },
    { id: 'court_errands', label: 'Run errands for the court clerks', mins: 180, earn: 1800, fx: { energy: -8 }, gig: true, fest: true, when: { days: [0, 1, 2, 3, 4], from: 8, to: 16 } }
  ];
  CIVIC_ACTS.city_library = [
    { id: 'lib_read', label: 'Read at a quiet table', mins: 90, fx: { stress: -5, energy: -4 }, xp: { tech: 1 }, when: { from: 8, to: 20 } },
    { id: 'lib_borrow', label: 'Borrow two books (library card)', mins: 15, cost: 300, fx: { fun: 3 }, when: { from: 8, to: 20 } },
    { id: 'lib_pc', label: 'An hour in the computer room', mins: 60, cost: 500, fx: { energy: -3 }, xp: { tech: 1 }, when: { from: 8, to: 20 } },
    { id: 'lib_exam', label: 'Study for an exam in the reading room', mins: 180, fx: { energy: -12, stress: 4 }, xp: { tech: 1 }, when: { from: 8, to: 20 } },
    { id: 'lib_story', label: 'Read stories to the children (Saturday)', mins: 120, earn: 1500, fx: { social: 8, energy: -5 }, xp: { charisma: 1 }, gig: true, fest: true, when: { days: [5], from: 10, to: 14 } }
  ];
  CIVIC_ACTS.grand_hotel = [
    { id: 'hotel_coffee', label: 'Coffee and croissant in the lobby', mins: 30, cost: 6000, fx: { hunger: 10, fun: 4 }, when: { from: 6, to: 23 } },
    { id: 'hotel_buffet', label: 'The Sunday buffet', mins: 90, cost: 28000, fx: { hunger: 60, fun: 15, social: 8 }, when: { days: [6], from: 11, to: 16 } },
    { id: 'hotel_pool', label: 'Pool day pass in the atrium', mins: 180, cost: 15000, fx: { fun: 18, stress: -14, hygiene: 6 }, when: { from: 8, to: 19 } },
    { id: 'hotel_spa', label: 'Massage at the spa', mins: 90, cost: 45000, fx: { stress: -30, energy: 10 }, when: { from: 9, to: 21 } },
    { id: 'hotel_night', label: 'Book a room for the night (sleep in luxury)', mins: 480, cost: 130000, fx: { energy: 70, hygiene: 40, stress: -25 }, when: { from: 20, to: 24 } },
    { id: 'hotel_bell', label: 'Bellhop shift (bags, doors, smiles)', mins: 240, earn: 2600, fx: { energy: -12 }, xp: { charisma: 1 }, gig: true, fest: true, when: { from: 7, to: 22 } }
  ];
  CIVIC_ACTS.lagoon_casino = [
    { id: 'casino_slots', label: 'Slot machines (₦5,000 a pull)', mins: 15, cost: 5000, fx: { fun: 6, stress: 2 }, special: 'slots', fest: true, when: { from: 12, to: 24 } },
    { id: 'casino_roulette', label: 'Roulette: ₦20,000 on red', mins: 15, cost: 20000, fx: { fun: 8, stress: 4 }, special: 'roulette', fest: true, when: { from: 18, to: 24 } },
    { id: 'casino_blackjack', label: 'Blackjack: a ₦20,000 hand', mins: 15, cost: 20000, fx: { fun: 8, stress: 4 }, special: 'blackjack', fest: true, when: { from: 18, to: 24 } },
    { id: 'casino_highroller', label: 'The high-roller table: ₦2m on one spin', mins: 30, cost: 2000000, fx: { fun: 20, stress: 15 }, special: 'highroller', fest: true, when: { from: 21, to: 24 } },
    { id: 'casino_bar', label: 'Cocktail at the casino bar', mins: 15, cost: 8000, fx: { fun: 6 }, when: { from: 12, to: 24 } }
  ];
  CIVIC_ACTS.office_tower = [
    { id: 'office_cowork', label: 'Co-working day pass', mins: 240, cost: 8000, fx: { energy: -10, stress: 3 }, xp: { tech: 1 }, when: { days: [0, 1, 2, 3, 4], from: 8, to: 18 } },
    { id: 'office_network', label: 'After-work networking drinks', mins: 120, cost: 6000, fx: { social: 15, fun: 6 }, xp: { charisma: 1 }, when: { days: [3], from: 17, to: 21 } },
    { id: 'office_canteen', label: 'Lunch at the building canteen', mins: 30, cost: 2500, fx: { hunger: 30 }, when: { from: 11, to: 15 } },
    { id: 'office_view', label: 'Take the lift to the sky lobby view', mins: 30, fx: { fun: 6, stress: -3 }, when: { from: 8, to: 19 } },
    { id: 'office_clean', label: 'Evening cleaning shift', mins: 240, earn: 2400, fx: { energy: -14, hygiene: -8 }, gig: true, fest: true, when: { from: 17, to: 23 } }
  ];
  // Rules 19 in Abuja and Port Harcourt: a hospital, a hotel, a casino and a court in each city, with the same rooms and
  // acts as Lagos under their own ids (the Lagos tables are copied, never changed). Polling units stay in Lagos, where the election is.
  function cloneActs(list, from, to) { return list.map(function (a) { var b = JSON.parse(JSON.stringify(a)); b.id = to + a.id.slice(from.length); return b; }); }
  [
    ['abj_hospital', '🏥', 'Abuja City Hospital, Garki', 'services', 'cross', 'abj_garki', 15.4, 15.6, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['ph_hospital', '🏥', 'Garden City Hospital, Old GRA', 'services', 'cross', 'ph_oldgra', 14.6, 15.4, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['abj_hotel', '🏨', 'Maitama Grand Hotel', 'nightlife', 'hotel', 'abj_maitama', 14.6, 7.4, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['ph_hotel', '🏨', 'Garden City Grand Hotel, GRA', 'nightlife', 'hotel', 'ph_gra', 11.4, 11.6, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['abj_casino', '🎰', 'Wuse Casino', 'nightlife', 'dice', 'abj_wuse', 11.6, 11.4, 'casino', 'Slots, roulette and blackjack. 18 and over. The house always wins in the end.'],
    ['ph_casino', '🎰', 'Trans-Amadi Casino', 'nightlife', 'dice', 'ph_transamadi', 21.6, 11.4, 'casino', 'Slots, roulette and blackjack. 18 and over. The house always wins in the end.'],
    ['abj_court', '⚖️', 'FCT High Court, Garki', 'services', 'gavel', 'abj_garki', 16.4, 14.6, 'court', 'The bench, the dock, the witness box and a public gallery.'],
    ['ph_court', '⚖️', 'Rivers High Court, Old GRA', 'services', 'gavel', 'ph_oldgra', 13.6, 14.6, 'court', 'The bench, the dock, the witness box and a public gallery.'],
    ['abj_library', '📚', 'Wuse Public Library', 'learn', 'book', 'abj_wuse', 12.8, 11.0, 'library', 'Rows of shelves, reading tables, a computer room and a strict librarian.'],
    ['ph_library', '📚', 'Garden City Library, GRA', 'learn', 'book', 'ph_gra', 12.2, 10.6, 'library', 'Rows of shelves, reading tables, a computer room and a strict librarian.'],
    ['abj_office', '🏢', 'Garki Office Towers', 'services', 'tower', 'abj_garki', 14.2, 16.8, 'office', 'Glass towers by the business district: a co-working floor, meeting rooms and the canteen.'],
    ['acc_hospital', '🏥', 'Korle Bu Teaching Hospital', 'services', 'cross', 'acc_korlebu', 4.6, 16.4, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['cb_hospital', '🏥', 'University of Calabar Teaching Hospital', 'services', 'cross', 'cb_unical', 22.4, 14.0, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['ib_uch', '🏥', 'University College Hospital (UCH)', 'services', 'cross', 'ib_agodi', 20.4, 11.0, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['en_hospital', '🏥', 'Teaching Hospital, Park Lane', 'services', 'cross', 'en_gra', 14.2, 11.2, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['acc_hotel', '🏨', 'Osu Grand Hotel', 'nightlife', 'hotel', 'acc_osu', 19.2, 17.0, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['acc_casino', '🎰', 'Labadi Casino', 'nightlife', 'dice', 'acc_labadi', 23.0, 19.2, 'casino', 'Slots, roulette and blackjack. 18 and over. The house always wins in the end.'],
    ['acc_court', '⚖️', 'High Court, Accra', 'services', 'gavel', 'acc_central', 12.2, 18.2, 'court', 'The bench, the dock, the witness box and a public gallery.'],
    ['acc_library', '📚', 'George Padmore Library', 'learn', 'book', 'acc_central', 10.0, 18.0, 'library', 'Rows of shelves, reading tables, a computer room and a strict librarian.'],
    ['kum_komfo', '🏥', 'Komfo Anokye Teaching Hospital', 'services', 'cross', 'kum_bantama', 4.6, 9.4, 'hospital', 'Reception, the nurses\' station, the doctor, a ward and the pharmacy.'],
    ['cc_hotel', '🏨', 'Castle View Hotel', 'nightlife', 'hotel', 'cc_town', 17.0, 17.6, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['ib_hotel', '🏨', 'Seven Hills Grand Hotel', 'nightlife', 'hotel', 'ib_agodi', 21.2, 13.0, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['en_hotel', '🏨', 'Coal City Grand Hotel', 'nightlife', 'hotel', 'en_independence', 21.4, 8.4, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['cb_hotel', '🏨', 'Riverside Grand Hotel, Calabar', 'nightlife', 'hotel', 'cb_marina', 7.6, 22.2, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['kum_hotel', '🏨', 'Garden City Hotel', 'nightlife', 'hotel', 'kum_ahodwo', 8.0, 19.0, 'hotel', 'Marble lobby, chandelier, a pool atrium, the spa and the buffet.'],
    ['ph_office', '🏢', 'Trans-Amadi Business Tower', 'services', 'tower', 'ph_transamadi', 22.6, 12.6, 'office', 'Glass towers on the industrial layout: a co-working floor, meeting rooms and the canteen.']
  ].forEach(function (q) {
    var pfx = q[0].split('_')[0];
    CIVIC_PLACES.push({ id: q[0], icon: q[1], name: q[2], type: q[3], glyph: q[4], district: q[5], x: q[6], y: q[7], acts: [], civic: q[8], text: q[9] });
    CIVIC_ACTS[q[0]] = q[8] === 'hospital' ? cloneActs(CIVIC_ACTS.gen_hosp, 'hosp_gen_hosp_', 'hosp_' + q[0] + '_')
      : q[8] === 'hotel' ? cloneActs(CIVIC_ACTS.grand_hotel, 'hotel_', 'hotel_' + pfx + '_')
      : q[8] === 'casino' ? cloneActs(CIVIC_ACTS.lagoon_casino, 'casino_', 'casino_' + pfx + '_')
      : q[8] === 'library' ? cloneActs(CIVIC_ACTS.city_library, 'lib_', 'lib_' + pfx + '_')
      : q[8] === 'office' ? cloneActs(CIVIC_ACTS.office_tower, 'office_', 'office_' + pfx + '_')
      : cloneActs(CIVIC_ACTS.high_court, 'court_', 'court_' + pfx + '_');
  });
  // Wallet top-ups sold by the self-hosted shop (rules 19): the naira here is what a verified purchase credits.
  // Taking one marks the life Boosted: it can never go on the Hall of Fame or the weekly board.
  var TOPUP_PACKS = { topup_jollof: { name: 'Jollof pack', naira: 50000 }, topup_owambe: { name: 'Owambe pack', naira: 300000 }, topup_bigboy: { name: 'Big boy pack', naira: 700000 }, topup_odogwu: { name: 'Odogwu pack', naira: 1600000 } };
  // Rules 19: more of the capital, each with an inside and its own acts. Public landmarks keep their names; the businesses are made up.
  function act(id, label, mins, cost, earn, fx, xp, when) { var a = { id: id, label: label, mins: mins, fx: fx }; if (cost) a.cost = cost; if (earn) { a.earn = earn; a.gig = true; a.fest = true; } if (xp) a.xp = xp; if (when) a.when = when; return a; }
  var WK = [0, 1, 2, 3, 4], CAMPUS_CLONES = [];
  [
    ['abj_jabi_park', '🚌', 'Jabi Motor Park', 'transport', 'bus', 'abj_jabi', 6.2, 9.0, null, 'Ticket office, the loading shed, a tea and bread stall, the drivers\' bench, and coaches to Lagos, PH and the north.', [
      act('jpark_tea', 'Tea and bread at the mai shayi stall', 15, 700, 0, { hunger: 18, fun: 2 }, null, { from: 5, to: 23 }),
      act('jpark_bench', 'Gist with the drivers on the bench', 30, 0, 0, { social: 8, fun: 4 }, null, { from: 6, to: 21 }),
      act('jpark_load', 'Load bags onto the coaches (park boy shift)', 180, 0, 2000, { energy: -14, hygiene: -8 }, { fitness: 1 }, { from: 5, to: 20 }),
      act('jpark_tout', 'Call passengers for a driver', 120, 0, 1400, { energy: -8, social: 4 }, { charisma: 1 }, { from: 6, to: 20 }),
      act('jpark_board', 'Read the timetable board and price the routes', 15, 0, 0, { stress: -1 }, null, null)
    ]],
    ['abj_garki_mkt', '🧺', 'Garki Market', 'food', 'basket', 'abj_garki', 18.8, 15.8, null, 'Fabric lanes, foodstuff, phone stalls and the meat section, all under zinc.', [
      act('gmkt_food', 'Buy the week\'s foodstuff', 45, 6000, 0, { hunger: 30 }, null, { from: 7, to: 18 }),
      act('gmkt_fabric', 'Bargain for ankara in the fabric lane', 60, 9000, 0, { fun: 10, social: 4 }, { charisma: 1 }, { from: 8, to: 18 }),
      act('gmkt_suya', 'Suya and zobo by the gate', 15, 1500, 0, { hunger: 18, fun: 4 }, null, { from: 16, to: 22 }),
      act('gmkt_porter', 'Carry loads for traders (truck pusher)', 180, 0, 1800, { energy: -16, hygiene: -8 }, { fitness: 1 }, { from: 7, to: 17 })
    ]],
    ['abj_assembly', '🏛️', 'National Assembly', 'outdoors', 'dome', 'abj_asokoro', 19.4, 11.4, null, 'The green dome, the two chambers and the public gallery. Bring ID.', [
      act('nass_tour', 'Join the guided tour of the chambers', 90, 0, 0, { fun: 8 }, { charisma: 1 }, { days: WK, from: 10, to: 15 }),
      act('nass_plenary', 'Watch a plenary from the public gallery', 120, 0, 0, { fun: 6, stress: 3 }, null, { days: [1, 2, 3], from: 10, to: 14 }),
      act('nass_photo', 'Photo by the dome', 15, 0, 0, { fun: 5 }, null, { from: 8, to: 18 }),
      act('nass_lobby', 'Wait in the lobby to see your rep', 120, 0, 0, { stress: 8, social: 4 }, null, { days: WK, from: 9, to: 16 })
    ]],
    ['abj_secretariat', '🏢', 'Federal Secretariat', 'services', 'tower', 'abj_garki', 14.6, 13.6, null, 'The ministries\' blocks: long corridors, file rooms and the canteen.', [
      act('fsec_file', 'Chase your file from desk to desk', 120, 0, 0, { stress: 12, energy: -6 }, null, { days: WK, from: 8, to: 16 }),
      act('fsec_canteen', 'Rice and moi moi at the staff canteen', 30, 1500, 0, { hunger: 28 }, null, { days: WK, from: 11, to: 15 }),
      act('fsec_messenger', 'Messenger shift (files and tea)', 240, 0, 2200, { energy: -10 }, null, { days: WK, from: 8, to: 16 }),
      act('fsec_typing', 'Type letters at the business centre', 120, 0, 1600, { energy: -6 }, { tech: 1 }, { days: WK, from: 8, to: 17 })
    ]],
    ['abj_conference', '🎤', 'International Conference Centre', 'services', 'tower', 'abj_garki', 13.2, 16.0, 'conference', 'The big hall: tiered seats, the stage and podium, flags and the screens.', [
      act('icc_summit', 'Sit in on a summit session', 120, 0, 0, { fun: 6, stress: 2 }, { charisma: 1 }, { days: WK, from: 9, to: 17 }),
      act('icc_expo', 'Walk the trade expo stands', 60, 2000, 0, { fun: 8, social: 6 }, null, { days: [3, 4, 5], from: 10, to: 18 }),
      act('icc_usher', 'Usher at the conference', 240, 0, 2600, { energy: -12, social: 6 }, { charisma: 1 }, { days: WK, from: 8, to: 18 }),
      act('icc_network', 'Network at the coffee break', 30, 0, 0, { social: 10 }, { charisma: 1 }, { days: WK, from: 10, to: 16 })
    ]],
    ['abj_zoo', '🦒', 'Children\'s Park and Zoo, Asokoro', 'outdoors', 'tree', 'abj_asokoro', 22.6, 11.0, null, 'Animal pens under the trees, a play area and picnic lawns.', [
      act('zoo_visit', 'See the animals', 60, 1000, 0, { fun: 12, stress: -6 }, null, { from: 9, to: 18 }),
      act('zoo_feed', 'Feeding time at the monkey pen', 30, 500, 0, { fun: 8 }, null, { from: 10, to: 16 }),
      act('zoo_picnic', 'Picnic on the lawn', 60, 3000, 0, { hunger: 24, social: 6, fun: 6 }, null, { from: 10, to: 17 }),
      act('zoo_keeper', 'Help the keepers clean the pens', 180, 0, 1600, { energy: -12, hygiene: -12 }, null, { from: 7, to: 15 })
    ]],
    ['abj_uni', '🎓', 'University of Abuja', 'learn', 'cap', 'abj_airport', 6.4, 20.6, null, 'The Senate building, lecture theatre, library, a buka and the halls.', 'uniabj_'],
    ['abj_chu', '🎓', 'Capital Heights University, Kubwa', 'learn', 'cap', 'abj_kubwa', 6.4, 4.2, null, 'A private campus: neat lawns, a glass library and a strict dress code.', 'chu_'],
    ['abj_funpark', '🎡', 'Capital Fun Park, Jabi', 'outdoors', 'tree', 'abj_jabi', 8.4, 11.6, 'funpark', 'A Ferris wheel, a carousel, bumper cars and candy floss.', [
      act('fun_wheel', 'Ride the Ferris wheel', 15, 2000, 0, { fun: 14 }, null, { from: 11, to: 22 }),
      act('fun_bumper', 'Bumper cars', 15, 1500, 0, { fun: 12, stress: -4 }, null, { from: 11, to: 22 }),
      act('fun_carousel', 'Carousel with the kids', 15, 1000, 0, { fun: 8, social: 6 }, null, { from: 11, to: 20 }),
      act('fun_candy', 'Candy floss and popcorn', 15, 1200, 0, { hunger: 10, fun: 4 }, null, { from: 11, to: 22 }),
      act('fun_ops', 'Run a ride for the evening', 240, 0, 2200, { energy: -10 }, null, { from: 15, to: 22 })
    ]],
    ['abj_sky_lounge', '🍸', 'Skyline Rooftop Lounge, Wuse 2', 'nightlife', 'glass', 'abj_wuse', 9.0, 11.2, null, 'A rooftop over Wuse 2: city lights, a DJ, mocktails and cocktails.', [
      act('sky_sunset', 'Sundowner on the roof', 60, 9000, 0, { fun: 14, social: 8, stress: -6 }, null, { from: 17, to: 20 }),
      act('sky_dj', 'Friday DJ night', 180, 15000, 0, { fun: 30, social: 18, energy: -12 }, null, { days: [4, 5], from: 21, to: 24 }),
      act('sky_mock', 'Mocktail at the bar', 15, 4000, 0, { fun: 5 }, null, { from: 16, to: 24 }),
      act('sky_wait', 'Waiter shift on the roof', 240, 0, 2600, { energy: -12 }, null, { from: 17, to: 24 })
    ]],
    ['abj_motors', '🚗', 'Capital Motors, Wuse', 'services', 'car', 'abj_wuse', 10.4, 13.0, null, 'A glass showroom of saloons and SUVs, and a finance desk.', [
      act('cmot_browse', 'Browse the showroom', 30, 0, 0, { fun: 5 }, null, { from: 9, to: 18 }),
      act('cmot_test', 'Test drive a new SUV', 45, 0, 0, { fun: 14 }, null, { days: WK, from: 10, to: 17 }),
      act('cmot_wash', 'Wash and polish the showroom cars', 180, 0, 1800, { energy: -10, hygiene: -6 }, null, { from: 8, to: 17 })
    ]],
    ['abj_idu_rail', '🚆', 'Idu Rail Station', 'transport', 'bus', 'abj_jabi', 4.4, 9.6, 'rail', 'The light rail terminus: platforms under a long canopy, the ticket gate and trains to the airport line.', [
      act('idu_card', 'Buy a rail card and top it up', 15, 1000, 0, { stress: -2 }, null, { from: 6, to: 21 }),
      act('idu_ride', 'Ride the train out to the airport and back', 90, 1500, 0, { fun: 12, stress: -6 }, null, { from: 6, to: 20 }),
      act('idu_watch', 'Watch the trains come in', 15, 0, 0, { fun: 5 }, null, { from: 6, to: 21 }),
      act('idu_recharge', 'Sell recharge cards on the concourse', 180, 0, 1600, { energy: -6, social: 4 }, null, { from: 7, to: 20 }),
      act('idu_clean', 'Platform cleaning shift', 240, 0, 2200, { energy: -12, hygiene: -6 }, null, { from: 5, to: 21 })
    ]],
    ['abj_polo', '🐎', 'Capital Polo Grounds, Maitama', 'outdoors', 'tree', 'abj_maitama', 16.4, 6.4, 'polo', 'A green polo field, the stand, the members\' pavilion and ponies in the lines.', [
      act('polo_chukka', 'Watch a chukka from the stand', 60, 2000, 0, { fun: 14, social: 6 }, null, { days: [4, 5, 6], from: 15, to: 18 }),
      act('polo_pavilion', 'Mocktail on the pavilion lawn', 30, 6000, 0, { fun: 8, social: 8 }, null, { from: 12, to: 20 }),
      act('polo_lesson', 'Riding lesson on a club pony', 60, 40000, 0, { fun: 16, energy: -10 }, { fitness: 1 }, { from: 7, to: 11 }),
      act('polo_groom', 'Groom and water the ponies', 180, 0, 1800, { energy: -12, hygiene: -10 }, { fitness: 1 }, { from: 6, to: 12 })
    ]],
    // Port Harcourt, the same way.
    ['ph_mile3_park', '🚌', 'Mile 3 Motor Park', 'transport', 'bus', 'ph_dline', 8.2, 12.6, null, 'Ticket office, the loading shed, a tea and bread stall, the drivers\' bench, and coaches to Lagos, Aba and Abuja.', [
      act('m3park_tea', 'Tea and bread at the stall', 15, 700, 0, { hunger: 18, fun: 2 }, null, { from: 5, to: 23 }),
      act('m3park_bench', 'Gist with the drivers on the bench', 30, 0, 0, { social: 8, fun: 4 }, null, { from: 6, to: 21 }),
      act('m3park_load', 'Load bags onto the buses (park boy shift)', 180, 0, 2000, { energy: -14, hygiene: -8 }, { fitness: 1 }, { from: 5, to: 20 }),
      act('m3park_tout', 'Call passengers for a driver', 120, 0, 1400, { energy: -8, social: 4 }, { charisma: 1 }, { from: 6, to: 20 })
    ]],
    ['ph_creek_mkt', '🧺', 'Creek Road Market', 'food', 'basket', 'ph_borokiri', 15.4, 18.0, null, 'Fresh and smoked fish, periwinkle, crayfish and foodstuff by the creek.', [
      act('creek_fish', 'Buy fresh fish and periwinkle', 30, 5000, 0, { hunger: 26 }, null, { from: 6, to: 18 }),
      act('creek_barter', 'Haggle for crayfish and stockfish', 45, 7000, 0, { hunger: 20, fun: 6 }, { charisma: 1 }, { from: 7, to: 18 }),
      act('creek_soup', 'Native soup and starch at a mama put', 30, 2000, 0, { hunger: 34 }, null, { from: 11, to: 20 }),
      act('creek_porter', 'Carry fish baskets from the boats', 180, 0, 1800, { energy: -16, hygiene: -12 }, { fitness: 1 }, { from: 5, to: 15 })
    ]],
    ['ph_assembly', '🏛️', 'Rivers State House of Assembly', 'outdoors', 'dome', 'ph_oldgra', 11.6, 14.4, null, 'The state assembly: the chamber, the public gallery and the lawns.', [
      act('rsha_tour', 'Join the guided tour of the chamber', 60, 0, 0, { fun: 6 }, { charisma: 1 }, { days: WK, from: 10, to: 15 }),
      act('rsha_sitting', 'Watch a sitting from the gallery', 120, 0, 0, { fun: 5, stress: 3 }, null, { days: [1, 2, 3], from: 10, to: 14 }),
      act('rsha_photo', 'Photo by the assembly gate', 15, 0, 0, { fun: 4 }, null, { from: 8, to: 18 })
    ]],
    ['ph_secretariat', '🏢', 'Rivers State Secretariat', 'services', 'tower', 'ph_oldgra', 15.6, 13.2, null, 'The state ministries: long corridors, file rooms and the canteen.', [
      act('rss_file', 'Chase your file from desk to desk', 120, 0, 0, { stress: 12, energy: -6 }, null, { days: WK, from: 8, to: 16 }),
      act('rss_canteen', 'Rice and plantain at the staff canteen', 30, 1500, 0, { hunger: 28 }, null, { days: WK, from: 11, to: 15 }),
      act('rss_messenger', 'Messenger shift (files and tea)', 240, 0, 2200, { energy: -10 }, null, { days: WK, from: 8, to: 16 })
    ]],
    ['ph_conference', '🎤', 'Garden City Conference Hall, GRA', 'services', 'tower', 'ph_gra', 10.4, 11.0, 'conference', 'The big hall: tiered seats, the stage and podium, flags and the screens.', [
      act('gcc_summit', 'Sit in on an oil and gas summit', 120, 0, 0, { fun: 5, stress: 2 }, { charisma: 1 }, { days: WK, from: 9, to: 17 }),
      act('gcc_expo', 'Walk the trade expo stands', 60, 2000, 0, { fun: 8, social: 6 }, null, { days: [3, 4, 5], from: 10, to: 18 }),
      act('gcc_usher', 'Usher at the conference', 240, 0, 2600, { energy: -12, social: 6 }, { charisma: 1 }, { days: WK, from: 8, to: 18 })
    ]],
    ['ph_funpark', '🎡', 'Riverside Fun Park, Rumuokoro', 'outdoors', 'tree', 'ph_rumuokoro', 14.8, 6.2, 'funpark', 'A Ferris wheel, a carousel, bumper cars and candy floss.', [
      act('rfun_wheel', 'Ride the Ferris wheel', 15, 2000, 0, { fun: 14 }, null, { from: 11, to: 22 }),
      act('rfun_bumper', 'Bumper cars', 15, 1500, 0, { fun: 12, stress: -4 }, null, { from: 11, to: 22 }),
      act('rfun_carousel', 'Carousel with the kids', 15, 1000, 0, { fun: 8, social: 6 }, null, { from: 11, to: 20 }),
      act('rfun_ops', 'Run a ride for the evening', 240, 0, 2200, { energy: -10 }, null, { from: 15, to: 22 })
    ]],
    ['ph_sky_lounge', '🍸', 'Rooftop Lounge, GRA Phase 2', 'nightlife', 'glass', 'ph_gra', 13.2, 10.8, null, 'A rooftop over GRA: city lights, a DJ, mocktails and cocktails.', [
      act('phsky_sunset', 'Sundowner on the roof', 60, 9000, 0, { fun: 14, social: 8, stress: -6 }, null, { from: 17, to: 20 }),
      act('phsky_dj', 'Friday DJ night', 180, 15000, 0, { fun: 30, social: 18, energy: -12 }, null, { days: [4, 5], from: 21, to: 24 }),
      act('phsky_wait', 'Waiter shift on the roof', 240, 0, 2600, { energy: -12 }, null, { from: 17, to: 24 })
    ]],
    ['ph_motors', '🚗', 'Garden City Motors, Trans-Amadi', 'services', 'car', 'ph_transamadi', 20.4, 12.8, null, 'A glass showroom of saloons, SUVs and pickups for the oil field.', [
      act('gcm_browse', 'Browse the showroom', 30, 0, 0, { fun: 5 }, null, { from: 9, to: 18 }),
      act('gcm_test', 'Test drive a new pickup', 45, 0, 0, { fun: 14 }, null, { days: WK, from: 10, to: 17 }),
      act('gcm_wash', 'Wash and polish the showroom cars', 180, 0, 1800, { energy: -10, hygiene: -6 }, null, { from: 8, to: 17 })
    ]],
    ['ph_rsu', '🎓', 'Rivers State University', 'learn', 'cap', 'ph_rumuokoro', 11.0, 7.0, null, 'The Senate building, lecture theatre, library, a buka and the halls.', 'rsu_'],
    // London (rules 23): visit only. Fun costs pounds; nothing here pays.
    ['ldn_lhr', '✈️', 'Heathrow Airport', 'transport', 'plane', 'ldn_heathrow', 2.6, 11.6, null, 'Terminal 5: flights home, duty free and a very long queue at the border.', [
      act('lhr_dutyfree', 'Browse duty free', 30, 0, 0, { fun: 6 }, null, null),
      act('lhr_meal', 'An airport meal deal', 15, gbp(6), 0, { hunger: 20 }, null, null),
      Object.assign(act('lhr_watch', 'Watch the planes from the terminal windows', 30, 0, 0, { fun: 8 }, null, { from: 6, to: 22 }), { minRules: 63 })
    ]],
    ['ldn_wembley_st', '🏟️', 'Wembley Stadium', 'outdoors', 'stadium', 'ldn_wembley', 8.6, 4.6, null, 'The arch over 90,000 seats.', [
      act('wem_match', 'Watch a match (Saturday)', 180, gbp(85), 0, { fun: 45, social: 20, energy: -10 }, null, { days: [5], from: 12, to: 20 }),
      act('wem_tour', 'Stadium tour and the dressing room', 90, gbp(28), 0, { fun: 18 }, null, { from: 10, to: 17 }),
      Object.assign(act('wem_arch', 'Photo under the Wembley arch', 15, 0, 0, { fun: 6, social: 4 }, null, { from: 8, to: 20 }), { minRules: 63 })
    ]],
    ['ldn_carnival', '🎉', 'Notting Hill Carnival', 'outdoors', 'tree', 'ldn_notting', 10.6, 9.6, null, 'In August: steel bands, sound systems, jerk chicken and a million people.', [
      act('nhc_parade', 'Dance with the carnival parade (August)', 180, 0, 0, { fun: 50, social: 30, energy: -20 }, null, { months: [7], from: 11, to: 20 }),
      act('nhc_jerk', 'Jerk chicken and rice and peas', 30, gbp(12), 0, { hunger: 40, fun: 6 }, null, { from: 11, to: 21 }),
      act('nhc_houses', 'Walk past the painted houses', 45, 0, 0, { fun: 8, stress: -4 }, null, { from: 8, to: 19 })
    ]],
    ['ldn_portobello', '🧺', 'Portobello Road Market', 'food', 'basket', 'ldn_notting', 12.2, 8.6, null, 'Antiques, vintage coats and street food on a Saturday.', [
      act('ptb_vintage', 'Buy a vintage coat for the cold', 45, gbp(40), 0, { fun: 10, stress: -4 }, null, { days: [5], from: 9, to: 17 }),
      act('ptb_food', 'Street food at the market', 30, gbp(9), 0, { hunger: 30 }, null, { from: 9, to: 18 }),
      Object.assign(act('ptb_antiques', 'Browse the antique stalls and the record shops', 45, 0, 0, { fun: 10 }, null, { days: [5], from: 9, to: 17 }), { minRules: 63 })
    ]],
    ['ldn_oxford_st', '🛍️', 'Oxford Street shops', 'culture', 'film', 'ldn_oxford', 15.6, 8.4, null, 'Flagship stores, crowds and sales that are still expensive.', [
      act('oxs_shop', 'A shopping spree (bags for everyone at home)', 120, gbp(450), 0, { fun: 30, social: 10 }, null, { from: 10, to: 21 }),
      act('oxs_window', 'Window-shop and people-watch', 60, 0, 0, { fun: 8 }, null, { from: 10, to: 21 }),
      act('oxs_theatre', 'A West End show', 180, gbp(95), 0, { fun: 40, social: 10 }, null, { from: 19, to: 23 })
    ]],
    ['ldn_bigben', '🕰️', 'Big Ben and Westminster', 'outdoors', 'dome', 'ldn_westminster', 17.4, 12.6, 'bigben', 'The clock tower, Parliament and Westminster Bridge.', [
      act('bbn_photo', 'Photo with Big Ben', 15, 0, 0, { fun: 8 }, null, { from: 7, to: 21 }),
      act('bbn_bridge', 'Walk over Westminster Bridge', 30, 0, 0, { fun: 8, stress: -4 }, null, null),
      act('bbn_tour', 'Tour the Houses of Parliament', 90, gbp(33), 0, { fun: 14 }, { charisma: 1 }, { days: [5], from: 9, to: 16 })
    ]],
    ['ldn_palace', '👑', 'Buckingham Palace', 'outdoors', 'dome', 'ldn_westminster', 19.2, 11.2, null, 'From outside the railings: the guards, the balcony and St James\'s Park.', [
      act('bkp_guard', 'Watch the Changing of the Guard', 60, 0, 0, { fun: 14 }, null, { days: [0, 2, 4, 6], from: 10, to: 12 }),
      act('bkp_park', 'Feed the ducks in St James\'s Park', 45, 0, 0, { fun: 8, stress: -8 }, null, { from: 7, to: 19 }),
      Object.assign(act('bkp_rooms', 'Tour the State Rooms (summer opening)', 120, gbp(32), 0, { fun: 20 }, null, { months: [6, 7, 8], from: 9, to: 17 }), { minRules: 41, sight: true })
    ]],
    ['ldn_eye', '🎡', 'The London Eye', 'outdoors', 'tree', 'ldn_southbank', 17.0, 16.6, 'londoneye', 'A slow turn in a glass capsule over the Thames.', [
      act('eye_ride', 'Ride the London Eye', 45, gbp(36), 0, { fun: 24, stress: -6 }, null, { from: 10, to: 20 }),
      act('eye_walk', 'Walk the South Bank', 60, 0, 0, { fun: 10, stress: -6 }, null, null),
      act('eye_busker', 'Watch the buskers by the river', 30, 0, 0, { fun: 8, social: 4 }, null, { from: 11, to: 21 })
    ]],
    ['ldn_towerbridge', '🌉', 'Tower Bridge', 'outdoors', 'dome', 'ldn_tower', 24.6, 12.6, 'towerbridge', 'The bridge with two towers, and the Tower of London beside it.', [
      act('twb_walk', 'Walk the glass walkway on top', 60, gbp(13), 0, { fun: 14 }, null, { from: 9, to: 18 }),
      act('twb_jewels', 'See the Crown Jewels at the Tower', 120, gbp(34), 0, { fun: 18 }, null, { from: 9, to: 17 }),
      act('twb_lift', 'Wait for the bridge to lift for a tall ship', 45, 0, 0, { fun: 10 }, null, { from: 9, to: 18 })
    ]],
    ['ldn_ryelane', '🍛', 'Rye Lane, Peckham', 'food', 'bowl', 'ldn_peckham', 21.4, 21.4, null, 'Naija shops, jollof spots, hair salons and aunties who know your mother.', [
      act('rye_jollof', 'Jollof, plantain and chicken (it tastes like home)', 30, gbp(11), 0, { hunger: 42, fun: 8 }, null, { from: 11, to: 22 }),
      act('rye_hair', 'Braids at a Rye Lane salon', 180, gbp(70), 0, { hygiene: 10, fun: 8, social: 8 }, null, { from: 9, to: 19 }),
      act('rye_family', 'Visit your cousin in Peckham', 120, 0, 0, { social: 30, fun: 10, stress: -10 }, null, { from: 12, to: 21 })
    ]],
    // More London (rules 26 for the small paid work, which a visitor may do: a speaker's fee, a steward's day rate).
    ['ldn_camden', '🧺', 'Camden Market', 'food', 'basket', 'ldn_oxford', 14.6, 5.6, null, 'Canal-side stalls: street food from everywhere, vintage jackets and loud music.', [
      act('cam_food', 'Street food by the canal', 30, gbp(11), 0, { hunger: 32, fun: 6 }, null, { from: 10, to: 21 }),
      act('cam_vintage', 'Dig through the vintage stalls', 60, gbp(25), 0, { fun: 14 }, null, { from: 10, to: 19 }),
      act('cam_lock', 'Watch the boats through Camden Lock', 30, 0, 0, { fun: 6, stress: -6 }, null, { from: 8, to: 20 })
    ]],
    ['ldn_brixton', '🍲', 'Brixton Market', 'food', 'basket', 'ldn_peckham', 20.2, 21.0, null, 'Arcades of Caribbean and African food: jerk, suya, plantain and a lot of aunties.', [
      act('brx_jerk', 'Jerk chicken, rice and peas', 30, gbp(12), 0, { hunger: 38, fun: 6 }, null, { from: 11, to: 22 }),
      act('brx_shop', 'Buy egusi, palm oil and yam to take back', 30, gbp(18), 0, { fun: 6, social: 4 }, null, { from: 9, to: 19 }),
      Object.assign(act('brx_steward', 'Steward at a diaspora food festival (a day rate)', 240, 0, 3000, { energy: -14, social: 8 }, null, { days: [5], from: 10, to: 20 }), { minRules: 26, permitted: true })
    ]],
    ['ldn_museum', '🏛️', 'The British Museum', 'culture', 'frame', 'ldn_oxford', 17.6, 6.6, null, 'Free to enter: the Rosetta Stone, the Egyptian rooms and the Benin Bronzes.', [
      act('bm_tour', 'Walk the great court and the Egyptian rooms', 120, 0, 0, { fun: 16 }, { charisma: 1 }, { from: 10, to: 17 }),
      act('bm_benin', 'See the Benin Bronzes, and wonder when they go home', 45, 0, 0, { fun: 8, stress: 4 }, null, { from: 10, to: 17 }),
      Object.assign(act('bm_treasures', 'The Rosetta Stone, the mummies and the Parthenon sculptures', 90, 0, 0, { fun: 16 }, { charisma: 1 }, { from: 10, to: 17 }), { minRules: 41, sight: true })
    ]],
    ['ldn_hydepark', '🌳', 'Hyde Park', 'outdoors', 'tree', 'ldn_notting', 13.4, 10.4, null, 'Lawns, the Serpentine lake and Speakers\' Corner on a Sunday.', [
      act('hp_walk', 'Walk round the Serpentine', 60, 0, 0, { fun: 10, stress: -10 }, null, { from: 6, to: 21 }),
      act('hp_boat', 'Hire a pedalo on the lake', 30, gbp(15), 0, { fun: 14, energy: -6 }, null, { from: 10, to: 18 }),
      act('hp_speak', 'Listen at Speakers\' Corner', 45, 0, 0, { fun: 10, social: 6 }, null, { days: [6], from: 10, to: 17 })
    ]],
    ['ldn_canary', '🏙️', 'Canary Wharf', 'services', 'tower', 'ldn_tower', 27.4, 13.6, 'canary', 'Glass towers on the old docks: One Canada Square, the banks, the roof garden, the DLR, a Naija professionals\' breakfast club and the river bus.', [
      act('cw_walk', 'Walk the docks between the towers', 45, 0, 0, { fun: 6 }, null, { from: 7, to: 21 }),
      act('cw_coffee', 'A flat white with the bankers', 15, gbp(4), 0, { fun: 4, energy: 6 }, null, { from: 7, to: 18 }),
      act('cw_garden', 'The roof garden at Crossrail Place', 30, 0, 0, { fun: 8, stress: -8 }, null, { from: 9, to: 21 }),
      act('cw_lunch', 'Lunch at the food court under the towers', 30, gbp(14), 0, { hunger: 36 }, null, { from: 11, to: 16 }),
      act('cw_rink', 'Ice skating in Canada Square', 60, gbp(18), 0, { fun: 22, energy: -6 }, null, { months: [10, 11, 0, 1], from: 10, to: 21 }),
      act('cw_boat', 'The river bus to Westminster at sunset', 45, gbp(9), 0, { fun: 14, stress: -6 }, null, { from: 17, to: 21 }),
      act('cw_network', 'Network at an after-work finance drinks', 120, gbp(30), 0, { social: 20, stress: 4 }, { charisma: 1 }, { days: [3], from: 18, to: 22 }),
      Object.assign(act('cw_talk', 'Speak at a diaspora business breakfast (a small fee)', 120, 0, 3000, { social: 12, stress: 6 }, { charisma: 1 }, { days: [1, 3], from: 7, to: 11 }), { minRules: 26, permitted: true })
    ]],
    ['ldn_church', '⛪', 'Grace Assembly, Peckham', 'services', 'dome', 'ldn_peckham', 22.8, 22.8, null, 'A Naija church in an old cinema: the choir, the pastor and jollof after.', [
      act('gap_service', 'Sunday service with the choir', 180, 0, 0, { social: 20, stress: -15, fun: 6 }, null, { days: [6], from: 9, to: 14 }),
      act('gap_offering', 'Give an offering', 15, gbp(20), 0, { social: 6, stress: -4 }, null, { days: [6], from: 9, to: 14 }),
      Object.assign(act('gap_fellow', 'Stay for fellowship: tea, puff-puff and gist after church', 45, 0, 0, { social: 12, hunger: 8, stress: -4 }, null, { days: [6], from: 12, to: 15 }), { minRules: 63 })
    ]],
    // Accra (rules 22).
    ['acc_makola', '🧺', 'Makola Market', 'food', 'basket', 'acc_central', 10.4, 19.6, null, 'Cloth, beads, tomatoes and dried fish in lanes so tight you walk sideways.', [
      act('mak_cloth', 'Buy wax-print cloth from a market queen', 45, 9000, 0, { fun: 10 }, { charisma: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 7, to: 18 }),
      act('mak_food', 'Buy tomatoes, pepper and fish for the week', 30, 5000, 0, { hunger: 26 }, null, { from: 6, to: 18 }),
      act('mak_beads', 'Haggle for beads', 30, 4000, 0, { fun: 8, social: 4 }, null, { from: 8, to: 18 })
    ]],
    ['acc_labadi_beach', '🏖️', 'Labadi Beach', 'outdoors', 'wave', 'acc_labadi', 24.6, 21.2, null, 'La beach: drummers, horses on the sand, coconut sellers and Sunday crowds.', [
      act('lab_swim', 'Swim and sunbathe', 120, 1300, 0, { fun: 24, stress: -14, hygiene: -6 }, null, { from: 8, to: 18 }),
      act('lab_drums', 'Join the drummers at sunset', 60, 0, 0, { fun: 16, social: 10 }, null, { from: 16, to: 20 }),
      act('lab_coconut', 'Fresh coconut on the sand', 15, 900, 0, { hunger: 8, fun: 4 }, null, { from: 8, to: 18 })
    ]],
    ['acc_nkrumah', '🏛️', 'Kwame Nkrumah Memorial Park', 'outdoors', 'dome', 'acc_central', 12.6, 20.4, null, 'The mausoleum, the statue, fountains and a small museum.', [
      act('nkm_tour', 'Tour the mausoleum and the museum', 60, 1300, 0, { fun: 10 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('nkm_photo', 'Photo by the statue', 15, 0, 0, { fun: 5 }, null, { from: 9, to: 17 }),
      Object.assign(act('nkm_garden', 'Sit by the fountains in the memorial garden', 30, 0, 0, { stress: -6, fun: 4 }, null, { from: 9, to: 17 }), { minRules: 63 })
    ]],
    ['acc_blackstar', '⭐', 'Independence Square and the Black Star Gate', 'outdoors', 'dome', 'acc_central', 13.6, 21.6, 'blackstar', 'The great square by the sea and the arch with the black star.', [
      act('bsg_walk', 'Walk the square to the Black Star Gate', 45, 0, 0, { fun: 10, stress: -4 }, null, { from: 7, to: 19 }),
      act('bsg_parade', 'Watch a parade rehearsal', 60, 0, 0, { fun: 8 }, null, { days: [4, 5], from: 7, to: 11 }),
      act('bsg_vendor', 'Sell water and Fan Ice at the square', 180, 0, 1800, { energy: -12 }, null, { from: 9, to: 18 })
    ]],
    ['acc_lighthouse', '🗼', 'Jamestown Lighthouse', 'outdoors', 'tree', 'acc_jamestown', 6.4, 22.8, null, 'Climb the red and white tower for the view over the canoes and the old fort.', [
      act('jtl_climb', 'Climb the lighthouse for the view', 30, 1300, 0, { fun: 12, energy: -4 }, null, { from: 9, to: 17 }),
      act('jtl_walk', 'Walk the old Jamestown streets', 60, 0, 0, { fun: 8, social: 4 }, null, { from: 8, to: 18 }),
      Object.assign(act('jtl_boxing', 'Watch the young boxers train in a Jamestown gym', 30, 0, 0, { fun: 8 }, null, { from: 16, to: 19 }), { minRules: 63 })
    ]],
    ['acc_boxing', '🥊', 'Bukom Boxing Gym, Jamestown', 'services', 'dumbbell', 'acc_jamestown', 8.2, 21.2, null, 'A ring under a tin roof, heavy bags and young champions in training.', [
      act('box_train', 'Train with the boxers', 90, 1300, 0, { energy: -18, stress: -10, hygiene: -10 }, { fitness: 2 }, { from: 6, to: 19 }),
      act('box_watch', 'Watch a sparring session', 45, 0, 0, { fun: 10 }, null, { from: 15, to: 19 }),
      act('box_sweep', 'Clean the gym and wrap hands', 120, 0, 1400, { energy: -8 }, null, { from: 6, to: 18 })
    ]],
    ['acc_oxford', '🍸', 'Oxford Street lounges, Osu', 'nightlife', 'glass', 'acc_osu', 17.4, 18.6, null, 'Lounges, a DJ, kelewele outside and the late-night crowd.', [
      act('oxf_drinks', 'Drinks and highlife at a lounge', 120, 12000, 0, { fun: 26, social: 18, energy: -8 }, null, { from: 19, to: 24 }),
      act('oxf_wait', 'Waiter shift at a lounge', 240, 0, 2600, { energy: -12 }, null, { from: 17, to: 24 }),
      Object.assign(act('oxf_kelewele', 'Kelewele from a street stall', 15, 800, 0, { hunger: 12, fun: 4 }, null, { from: 17, to: 23 }), { minRules: 63 })
    ]],
    ['acc_ug', '🎓', 'University of Ghana, Legon', 'learn', 'cap', 'acc_legon', 21.4, 2.6, null, 'The Balme Library tower, lecture halls, a canteen and the halls of residence.', 'ug_'],
    ['acc_kotoka', '✈️', 'Kotoka International Airport', 'transport', 'plane', 'acc_airport', 16.4, 6.8, null, 'Terminal 3: flights to Lagos, Abuja and PH.', [
      act('kia_lounge', 'Wait in the departures lounge', 60, 6500, 0, { stress: -6, fun: 4 }, null, { from: 5, to: 24 }),
      Object.assign(act('kia_snack', 'Meat pie and a malt at the terminal', 15, 1500, 0, { hunger: 14 }, null, { from: 6, to: 22 }), { minRules: 63 }),
      Object.assign(act('kia_watch', 'Watch the planes from the viewing area', 30, 0, 0, { fun: 8 }, null, { from: 7, to: 19 }), { minRules: 63 })
    ]],
    ['acc_circle_station', '🚌', 'Circle Trotro Station', 'transport', 'bus', 'acc_circle', 11.6, 12.6, null, 'Trotros to every corner of the city, and coaches to Lomé, Cotonou and Lagos.', [
      act('crc_tea', 'Tea and bread at the station', 15, 700, 0, { hunger: 16 }, null, { from: 5, to: 22 }),
      act('crc_mate', 'Work as a trotro mate for the morning', 180, 0, 2000, { energy: -12, social: 4 }, { hustle: 1 }, { from: 5, to: 13 }),
      Object.assign(act('crc_shade', 'Wait in the shade for the trotro to fill', 30, 0, 0, { stress: -2, fun: 2 }, null, { from: 6, to: 20 }), { minRules: 63 })
    ]],
    ['acc_chopbar', '🍲', 'Auntie Esi\'s Chop Bar, Osu', 'food', 'bowl', 'acc_osu', 18.8, 19.0, null, 'Banku and tilapia, fufu with light soup, waakye in the morning.', [
      act('chop_banku', 'Banku and grilled tilapia', 30, 3900, 0, { hunger: 42, fun: 6 }, null, { from: 11, to: 22 }),
      act('chop_waakye', 'Waakye with shito and gari', 30, 1600, 0, { hunger: 36 }, null, { from: 6, to: 12 }),
      act('chop_fufu', 'Fufu and light soup', 30, 2600, 0, { hunger: 40 }, null, { from: 11, to: 21 })
    ]],
    ['acc_mall', '🎞️', 'Ring Road Mall', 'culture', 'film', 'acc_airport', 14.2, 9.0, null, 'Shops, a cinema and a food court off the Ring Road.', [
      act('rrm_film', 'Catch a film', 150, 6000, 0, { fun: 30, social: 8 }, null, { from: 11, to: 23 }),
      act('rrm_food', 'Food court lunch', 30, 3200, 0, { hunger: 30 }, null, { from: 11, to: 21 }),
      Object.assign(act('rrm_window', 'Window-shop and enjoy the air conditioning', 45, 0, 0, { fun: 6, stress: -6 }, null, { from: 10, to: 21 }), { minRules: 63 })
    ]],
    ['acc_harbour', '🛶', 'Jamestown Fishing Harbour', 'outdoors', 'boat', 'acc_jamestown', 5.6, 23.6, null, 'Painted canoes, nets, fish-smoking ovens and the shouting of the auction.', [
      act('jth_canoes', 'Watch the canoes land the catch', 30, 0, 0, { fun: 8, stress: -4 }, null, { from: 6, to: 12 }),
      act('jth_smoked', 'Buy smoked herring off the ovens', 15, 1300, 0, { hunger: 14 }, null, { from: 7, to: 17 }),
      Object.assign(act('jth_nets', 'Watch the fishermen mend their nets', 30, 0, 0, { fun: 6, stress: -4 }, null, { from: 8, to: 16 }), { minRules: 63 })
    ]],
    // Dubai (rules 26): a visit; nothing here pays. Real landmarks keep their names; businesses are made up.
    ['dxb_burj', '🗼', 'Burj Khalifa and the Fountain', 'outdoors', 'tower', 'dxb_downtown', 17.6, 15.4, 'burj', 'The tallest building in the world, and the fountain that dances in front of it at night.', [
      act('bk_top', 'Go up to the observation deck', 90, aed(170), 0, { fun: 26, stress: -4 }, null, { from: 9, to: 23 }),
      act('bk_fountain', 'Watch the fountain show', 30, 0, 0, { fun: 14, social: 4 }, null, { from: 18, to: 23 }),
      act('bk_photo', 'Photo with the tower behind you', 15, 0, 0, { fun: 6 }, null, { from: 8, to: 23 })
    ]],
    ['dxb_mall', '🛍️', 'Downtown Grand Mall', 'culture', 'film', 'dxb_downtown', 16.2, 16.8, null, 'Twelve hundred shops, an aquarium wall, an ice rink and a cinema.', [
      act('dgm_window', 'Window-shop the designer floor', 90, 0, 0, { fun: 10, stress: 4 }, null, { from: 10, to: 24 }),
      act('dgm_film', 'Catch a film in the big cinema', 150, aed(55), 0, { fun: 28, social: 6 }, null, { from: 11, to: 24 }),
      act('dgm_skate', 'Ice skating in the desert', 60, aed(90), 0, { fun: 20, energy: -8 }, { fitness: 1 }, { from: 10, to: 22 }),
      act('dgm_food', 'Food court lunch', 30, aed(45), 0, { hunger: 32 }, null, { from: 10, to: 23 }),
      Object.assign(act('dgm_aqua', 'Walk through the aquarium tunnel (sharks overhead)', 60, aed(150), 0, { fun: 22 }, null, { from: 10, to: 23 }), { minRules: 41, sight: true })
    ]],
    ['dxb_gold', '💍', 'Deira Gold Souk', 'food', 'basket', 'dxb_deira', 25.4, 3.4, null, 'Lanes of windows full of gold: chains, bangles and wedding sets, sold by the gram.', [
      act('gs_window', 'Window-shop the gold lanes', 45, 0, 0, { fun: 10 }, null, { from: 10, to: 22 }),
      act('gs_chain', 'Haggle for a thin gold chain', 30, aed(700), 0, { fun: 14 }, { charisma: 1 }, { from: 10, to: 22 }),
      Object.assign(act('gs_karak', 'Karak tea from a corner café', 15, aed(3), 0, { hunger: 4, fun: 4 }, null, { from: 9, to: 23 }), { minRules: 63 })
    ]],
    ['dxb_spice', '🌶️', 'Spice Souk', 'food', 'basket', 'dxb_deira', 25.4, 6.2, null, 'Sacks of saffron, dried lemons, frankincense and dates.', [
      act('ss_buy', 'Buy saffron and dates to carry home', 30, aed(60), 0, { fun: 8, social: 4 }, null, { from: 9, to: 22 }),
      act('ss_smell', 'Walk the spice lanes', 30, 0, 0, { fun: 6 }, null, { from: 9, to: 22 }),
      Object.assign(act('ss_oud', 'Try oud and perfume oils at a stall', 30, aed(40), 0, { fun: 8 }, null, { from: 10, to: 22 }), { minRules: 63 })
    ]],
    ['dxb_abra', '🛶', 'Abra station, Dubai Creek', 'outdoors', 'boat', 'dxb_creek', 21.6, 5.6, null, 'Wooden water taxis across the Creek for one dirham, as they have for a hundred years.', [
      act('ab_cross', 'Cross the Creek by abra', 15, aed(1), 0, { fun: 8 }, null, { from: 5, to: 24 }),
      act('ab_dhow', 'Dinner cruise on a dhow', 120, aed(150), 0, { fun: 24, hunger: 34, social: 8 }, null, { from: 19, to: 23 }),
      Object.assign(act('ab_bench', 'Sit on the Creek wall and watch the dhows unload', 30, 0, 0, { fun: 6, stress: -6 }, null, { from: 7, to: 21 }), { minRules: 63 })
    ]],
    ['dxb_jbr', '🏖️', 'JBR Beach', 'outdoors', 'wave', 'dxb_marina', 2.4, 20.6, null, 'Soft sand under the Marina towers, warm water and a long beach walk.', [
      act('jbr_swim', 'Swim and sunbathe', 120, 0, 0, { fun: 22, stress: -12, hygiene: -4 }, null, { from: 7, to: 19 }),
      act('jbr_walk', 'Evening walk along the beach front', 45, 0, 0, { fun: 8, stress: -6 }, null, { from: 17, to: 23 }),
      Object.assign(act('jbr_icecream', 'Ice cream on the beach front', 15, aed(15), 0, { fun: 6, hunger: 4 }, null, { from: 10, to: 23 }), { minRules: 63 })
    ]],
    ['dxb_marina_yacht', '🛥️', 'Dubai Marina walk', 'outdoors', 'yacht', 'dxb_marina', 4.2, 21.6, null, 'Yachts tied up under the towers, cafés along the water.', [
      act('mw_cruise', 'An hour on a shared yacht trip', 60, aed(120), 0, { fun: 22, social: 8 }, null, { from: 10, to: 22 }),
      act('mw_shisha', 'Mint tea by the water', 45, aed(30), 0, { fun: 8, stress: -6 }, null, { from: 16, to: 24 }),
      Object.assign(act('mw_lights', 'Watch the towers light up at dusk', 30, 0, 0, { fun: 8, stress: -4 }, null, { from: 18, to: 21 }), { minRules: 63 })
    ]],
    ['dxb_kite', '🏄', 'Kite Beach, Jumeirah', 'outdoors', 'umbrella', 'dxb_jumeirah', 11.4, 12.8, null, 'Kite surfers, a running track and the sail-shaped hotel out on the water.', [
      act('kb_kite', 'A kite-surfing taster lesson', 90, aed(250), 0, { fun: 26, energy: -14 }, { fitness: 1 }, { from: 9, to: 17 }),
      act('kb_run', 'Run the beach track at sunrise', 45, 0, 0, { energy: -10, stress: -8 }, { fitness: 1 }, { from: 5, to: 8 }),
      Object.assign(act('kb_swim', 'Swim in the warm Gulf water', 45, 0, 0, { fun: 10, hygiene: -6, energy: -6 }, null, { from: 7, to: 19 }), { minRules: 63 })
    ]],
    ['dxb_palm_walk', '🌴', 'Palm boardwalk', 'outdoors', 'wave', 'dxb_palm', 5.6, 11.0, null, 'A boardwalk round the crescent, with the whole city skyline across the water.', [
      act('pb_walk', 'Walk the boardwalk at sunset', 60, 0, 0, { fun: 12, stress: -8 }, null, { from: 16, to: 21 }),
      act('pb_view', 'Look back at the skyline', 15, 0, 0, { fun: 6 }, null, { from: 6, to: 23 }),
      Object.assign(act('pb_photo', 'Selfie with the Burj on the horizon', 15, 0, 0, { fun: 6, social: 4 }, null, { from: 8, to: 21 }), { minRules: 63 })
    ]],
    ['dxb_safari', '🐪', 'Al Sahra Dunes Camp', 'outdoors', 'tree', 'dxb_desert', 24.6, 22.4, 'desert', 'Dune bashing in a 4x4, camel rides, sandboarding and dinner in a camp under the stars.', [
      act('ds_dunes', 'Dune bashing in a 4x4', 60, aed(150), 0, { fun: 30, stress: 6 }, null, { from: 14, to: 19 }),
      act('ds_camel', 'A camel ride over the dunes', 30, aed(60), 0, { fun: 14 }, null, { from: 8, to: 19 }),
      act('ds_board', 'Sandboard down a dune', 45, aed(50), 0, { fun: 18, energy: -12 }, { fitness: 1 }, { from: 8, to: 18 }),
      act('ds_dinner', 'Camp dinner and a show under the stars', 120, aed(120), 0, { hunger: 40, fun: 20, social: 10 }, null, { from: 19, to: 23 })
    ]],
    ['dxb_kitchen', '🍲', 'Mama Ngozi\'s Kitchen, Deira', 'food', 'bowl', 'dxb_deira', 26.6, 5.4, null, 'Jollof, egusi and pepper soup for the traders and the homesick. Nollywood on the TV.', [
      act('mnk_jollof', 'Jollof rice and chicken', 30, aed(35), 0, { hunger: 40, fun: 6 }, null, { from: 11, to: 23 }),
      act('mnk_gist', 'Gist with the traders about home', 45, 0, 0, { social: 16, fun: 6 }, null, { from: 12, to: 22 }),
      Object.assign(act('mnk_pepper', 'Goat meat pepper soup', 30, aed(30), 0, { hunger: 30, fun: 4 }, null, { from: 12, to: 23 }), { minRules: 63 })
    ]],
    ['dxb_dxb', '✈️', 'Dubai International Airport', 'transport', 'plane', 'dxb_airport', 28.4, 9.4, null, 'Duty free the size of a mall, open all night. Flights home to Lagos.', [
      act('dxb_duty', 'Browse duty free', 60, 0, 0, { fun: 8 }, null, { from: 0, to: 24 }),
      Object.assign(act('dxb_food', 'Shawarma and juice at the food court', 30, aed(30), 0, { hunger: 30 }, null, null), { minRules: 63 }),
      Object.assign(act('dxb_watch', 'Watch the planes from the terminal windows', 30, 0, 0, { fun: 8 }, null, null), { minRules: 63 })
    ]],
    // Cape Coast (rules 28). The castles are told as what they were: places where enslaved Africans were held and shipped.
    ['cc_castle', '🏰', 'Cape Coast Castle', 'culture', 'frame', 'cc_town', 15.6, 18.6, 'castle', 'The white castle on the rocks: the male and female dungeons, the governor\'s rooms and the Door of No Return.', [
      act('ccc_tour', 'Guided tour of the castle and its dungeons', 90, 6500, 0, { stress: 10, social: 6 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('ccc_door', 'Stand at the Door of No Return in silence', 30, 0, 0, { stress: 6, social: 4 }, null, { from: 9, to: 17 }),
      act('ccc_museum', 'Read the museum of the slave trade, room by room', 60, 0, 0, { fun: 4 }, { charisma: 1 }, { from: 9, to: 17 })
    ]],
    ['cc_elmina_castle', '🏰', 'Elmina Castle', 'culture', 'frame', 'cc_elmina', 6.2, 18.8, 'castle', 'São Jorge da Mina, built in 1482: the courtyard, the cells, the church and the harbour below.', [
      act('elc_tour', 'Guided tour of Elmina Castle', 90, 6500, 0, { stress: 10, social: 6 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('elc_fort', 'Climb up to Fort St Jago for the view back', 45, 1300, 0, { fun: 8, energy: -6 }, null, { from: 9, to: 17 }),
      act('elc_plaque', 'Read the memorial plaque in the courtyard', 15, 0, 0, { stress: 4, social: 2 }, null, { from: 9, to: 17 })
    ]],
    ['cc_kakum_park', '🌳', 'Kakum National Park', 'outdoors', 'tree', 'cc_kakum', 16.6, 2.4, null, 'Seven rope bridges hung between the treetops, and a rainforest full of birds and butterflies.', [
      act('kak_canopy', 'Cross the canopy walkway, forty metres up', 60, 7800, 0, { fun: 28, stress: 6, energy: -8 }, null, { from: 8, to: 16 }),
      act('kak_trail', 'Walk the forest trail with a ranger', 90, 2600, 0, { fun: 14, stress: -10, energy: -10 }, { fitness: 1 }, { from: 8, to: 16 }),
      Object.assign(act('kak_butterflies', 'Look for butterflies at the forest edge', 30, 0, 0, { fun: 8, stress: -6 }, null, { from: 8, to: 16 }), { minRules: 63 })
    ]],
    ['cc_market', '🧺', 'Kotokuraba Market', 'food', 'basket', 'cc_town', 14.0, 15.0, null, 'A new market hall: smoked fish, cassava, kenkey, cloth and phone accessories.', [
      act('kot_food', 'Buy smoked fish, gari and pepper for the week', 30, 4200, 0, { hunger: 24 }, null, { from: 6, to: 18 }),
      act('kot_cloth', 'Buy wax-print cloth for a dress', 30, 7800, 0, { fun: 8 }, null, { from: 8, to: 18 }),
      Object.assign(act('kot_kenkey', 'Kenkey and shito from a market seller', 15, 1200, 0, { hunger: 26 }, null, { from: 7, to: 18 }), { minRules: 63 })
    ]],
    ['cc_ucc_uni', '🎓', 'University of Cape Coast', 'learn', 'cap', 'cc_ucc', 25.4, 10.4, null, 'Lecture halls on the hill, the Sam Jonah Library, a canteen and the halls by the sea.', 'ucc_'],
    ['cc_harbour', '🛶', 'Elmina fishing harbour', 'outdoors', 'boat', 'cc_elmina', 4.4, 18.2, null, 'Hundreds of painted canoes on the Benya lagoon, nets everywhere and the fish auction.', [
      act('elh_auction', 'Watch the fish auction', 30, 0, 0, { fun: 8, social: 4 }, null, { from: 6, to: 12 }),
      act('elh_fish', 'Buy fresh red snapper off a canoe', 15, 3900, 0, { hunger: 16 }, null, { from: 6, to: 13 }),
      Object.assign(act('elh_paint', 'Look at the painted canoes and their slogans', 30, 0, 0, { fun: 8 }, null, { from: 7, to: 17 }), { minRules: 63 })
    ]],
    ['cc_beach', '🏖️', 'Cape Coast beach front', 'outdoors', 'wave', 'cc_town', 18.4, 19.2, null, 'Fishing canoes on the sand, drummers on Sundays and a long walk to the Oguaa lagoon.', [
      act('ccb_walk', 'Walk the beach at sunset', 45, 0, 0, { fun: 10, stress: -8 }, null, { from: 16, to: 19 }),
      act('ccb_drums', 'Join the Sunday drumming on the sand', 60, 0, 0, { fun: 16, social: 10 }, null, { days: [6], from: 14, to: 19 }),
      Object.assign(act('ccb_coconut', 'Fresh coconut from a beach seller', 15, 500, 0, { hunger: 6, fun: 4 }, null, { from: 9, to: 18 }), { minRules: 63 })
    ]],
    ['cc_chopbar', '🍲', 'Auntie Efua\'s Chop Bar', 'food', 'bowl', 'cc_town', 16.2, 15.6, null, 'Fante fante: fish light soup, banku with okro stew and kenkey with shito.', [
      act('aef_soup', 'Fante fante fish soup with banku', 30, 2600, 0, { hunger: 42, fun: 6 }, null, { from: 11, to: 21 }),
      act('aef_okro', 'Banku and okro stew', 30, 2000, 0, { hunger: 38 }, null, { from: 11, to: 21 }),
      Object.assign(act('aef_fufu', 'Fufu and light soup with goat', 30, 2400, 0, { hunger: 42 }, null, { from: 11, to: 21 }), { minRules: 63 })
    ]],
    ['cc_station', '🚌', 'Kotokuraba Lorry Station', 'transport', 'bus', 'cc_town', 13.2, 16.6, null, 'Tro-tros to Elmina, Kakum and Takoradi, and coaches to Accra, Kumasi and Lagos.', [
      act('ccs_tea', 'Tea and bread at the station', 15, 700, 0, { hunger: 16 }, null, { from: 5, to: 22 }),
      Object.assign(act('ccs_shade', 'Wait in the shade for the tro-tro to fill', 30, 0, 0, { stress: -2, fun: 2 }, null, { from: 6, to: 20 }), { minRules: 63 }),
      Object.assign(act('ccs_eggs', 'Boiled eggs and groundnuts for the road', 15, 600, 0, { hunger: 10 }, null, { from: 6, to: 20 }), { minRules: 63 })
    ]],
    // Calabar (rules 61): real landmarks keep their names; the businesses are made up.
    ['cb_residency', '🏛️', 'Old Residency Museum', 'culture', 'frame', 'cb_diamond', 8.4, 15.2, 'landmark', 'The prefabricated colonial residency of 1884, shipped from Britain, now a museum of Calabar history.', [
      act('ors_tour', 'Tour the Old Residency rooms', 60, 1000, 0, { fun: 10 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('ors_veranda', 'Look out from the veranda over the river', 30, 0, 0, { fun: 8, stress: -6 }, null, { from: 9, to: 17 }),
      act('ors_trade', 'Read about the palm oil trade and the Efik kings', 30, 0, 0, { fun: 4 }, { charisma: 1 }, { from: 9, to: 17 })
    ]],
    ['cb_slave_museum', '🏚️', 'Slave History Museum', 'culture', 'frame', 'cb_marina', 5.2, 23.6, null, 'On the old trading beach: the story of the slave trade through Calabar, told room by room.', [
      act('shm_tour', 'Walk through the museum, room by room', 60, 1000, 0, { stress: 8, social: 4 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('shm_silence', 'Stand on the old trading beach in silence', 30, 0, 0, { stress: 6, social: 4 }, null, { from: 9, to: 17 }),
      act('shm_guide', 'Hear a guide tell the history', 30, 500, 0, { social: 6 }, { charisma: 1 }, { from: 10, to: 16 })
    ]],
    ['cb_marina_front', '🌊', 'Calabar Marina', 'outdoors', 'wave', 'cb_marina', 6.8, 24.4, null, 'The riverfront promenade with boats, a jetty and food stalls at sunset.', [
      act('cmf_walk', 'Walk the riverfront at sunset', 45, 0, 0, { fun: 10, stress: -8 }, null, { from: 16, to: 20 }),
      act('cmf_boat', 'A boat ride on the Calabar River', 60, 3000, 0, { fun: 16, stress: -6 }, null, { from: 9, to: 18 }),
      act('cmf_fish', 'Grilled fish and plantain at the stalls', 30, 2200, 0, { hunger: 34, fun: 4 }, null, { from: 16, to: 22 })
    ]],
    ['cb_slessor', '🕊️', "Mary Slessor's grave", 'culture', 'frame', 'cb_marina', 8.2, 21.8, null, 'The missionary who fought to save twins, buried in the old Duke Town cemetery.', [
      act('msg_visit', 'Visit the grave and read the stone', 30, 0, 0, { stress: -4, social: 2 }, null, { from: 8, to: 18 }),
      act('msg_church', 'Look inside the old Duke Town church', 30, 0, 0, { stress: -6 }, null, { from: 8, to: 17 }),
      act('msg_story', 'Read the story of the twins she saved', 15, 0, 0, { fun: 4 }, { charisma: 1 }, { from: 8, to: 18 })
    ]],
    ['cb_drill', '🐒', 'Drill Monkey Sanctuary', 'outdoors', 'tree', 'cb_diamond', 10.8, 17.2, null, 'Rescued drill monkeys and chimpanzees, cared for in a leafy yard in town.', [
      act('dms_visit', 'Meet the rescued drill monkeys', 45, 1500, 0, { fun: 14, stress: -6 }, null, { from: 9, to: 16 }),
      act('dms_talk', 'Hear the keepers talk about the forest', 30, 0, 0, { fun: 6, social: 4 }, null, { from: 10, to: 15 }),
      act('dms_volunteer', 'Volunteer an hour cleaning the yards', 60, 0, 0, { energy: -10, social: 6, stress: -4 }, { fitness: 1 }, { from: 8, to: 12 })
    ]],
    ['cb_watt_mkt', '🧺', 'Watt Market', 'food', 'basket', 'cb_watt', 15.4, 19.6, null, 'Calabar\'s big market: periwinkles, afang leaves, crayfish, cloth and everything else.', [
      act('wtm_cloth', 'Buy wrapper cloth for an outfit', 30, 8000, 0, { fun: 8 }, null, { from: 8, to: 18 }),
      act('wtm_snack', 'Roasted plantain and groundnuts while you shop', 15, 600, 0, { hunger: 12 }, null, { from: 8, to: 18 }),
      act('wtm_phone', 'Buy a phone case and a charger', 30, 3000, 0, { fun: 4 }, null, { from: 8, to: 18 })
    ]],
    ['cb_kitchen', '🍲', "Mma Affiong's Kitchen", 'food', 'bowl', 'cb_watt', 17.2, 21.0, null, 'Edikang ikong, afang soup and ekpang nkukwo, cooked the Calabar way.', [
      act('maf_edikang', 'Edikang ikong with fufu', 30, 2600, 0, { hunger: 44, fun: 6 }, null, { from: 11, to: 21 }),
      act('maf_afang', 'Afang soup with pounded yam', 30, 2400, 0, { hunger: 42 }, null, { from: 11, to: 21 }),
      act('maf_ekpang', 'Ekpang nkukwo (cocoyam and periwinkle pottage)', 30, 2000, 0, { hunger: 38 }, null, { from: 11, to: 20 })
    ]],
    ['cb_park', '🚌', 'Calabar South Motor Park', 'transport', 'bus', 'cb_watt', 16.8, 18.6, null, 'Buses to Uyo, Port Harcourt, Enugu, Abuja and Lagos.', [
      act('csp_snack', 'Moi moi and a cold drink at the park', 15, 800, 0, { hunger: 18 }, null, { from: 5, to: 21 }),
      act('csp_eggs', 'Boiled eggs and groundnuts for the road', 15, 600, 0, { hunger: 10 }, null, { from: 6, to: 20 }),
      act('csp_shade', 'Wait in the shade for the bus to fill', 30, 0, 0, { stress: -2, fun: 2 }, null, { from: 6, to: 20 })
    ]],
    ['cb_unical_uni', '🎓', 'University of Calabar', 'learn', 'cap', 'cb_unical', 20.4, 12.4, null, 'Lecture halls under the trees, the library, the hostels and the busy campus gate.', 'ucb_'],
    ['cb_stadium', '🏟️', 'U.J. Esuene Stadium', 'outdoors', 'stadium', 'cb_akim', 13.0, 11.4, null, 'The city stadium, busy on match days and with joggers at dawn.', [
      act('ujs_match', 'Watch the home side play on Sunday', 120, 1500, 0, { fun: 24, social: 10 }, null, { days: [6], from: 15, to: 19 }),
      act('ujs_jog', 'Jog round the track in the morning', 45, 0, 0, { energy: -10, stress: -8 }, { fitness: 1 }, { from: 6, to: 9 }),
      act('ujs_train', 'Watch the team train', 30, 0, 0, { fun: 6 }, null, { from: 16, to: 18 })
    ]],
    ['cb_airport_pl', '✈️', 'Margaret Ekpo International Airport', 'transport', 'plane', 'cb_airport', 18.8, 5.2, null, 'Flights to Lagos and Abuja from a calm terminal.', [
      act('mea_snack', 'Meat pie and a soft drink at the terminal', 15, 1500, 0, { hunger: 14 }, null, { from: 6, to: 21 }),
      act('mea_watch', 'Watch the planes from the terminal windows', 30, 0, 0, { fun: 8 }, null, { from: 7, to: 19 }),
      act('mea_lounge', 'Charge your phone in the lounge', 30, 1000, 0, { stress: -6 }, null, { from: 6, to: 21 })
    ]],
    ['cb_tinapa_pl', '🎬', 'Tinapa', 'outdoors', 'tree', 'cb_tinapa', 6.2, 2.6, null, 'A big resort of empty shopfronts, lakes and a film studio: quiet, strange and good for a walk.', [
      act('tnp_walk', 'Walk round the lakes and the empty arcades', 60, 0, 0, { fun: 10, stress: -8 }, null, { from: 8, to: 18 }),
      act('tnp_studio', 'Peek into the film studio lot', 30, 1000, 0, { fun: 10 }, null, { from: 10, to: 16 }),
      act('tnp_water', 'Splash in the water park pool', 60, 2500, 0, { fun: 16, energy: -8 }, null, { days: [5, 6], from: 10, to: 17 })
    ]],
    // Rules 64: the Lagos end of the standard-gauge line (the place shows in every life; its acts only from rules 64).
    ['lag_sgr', '🚆', 'Mobolaji Johnson Station, Ebute-Metta', 'transport', 'bus', 'yaba', 14.2, 14.2, 'landmark', 'The big new station for the train to Ibadan: a marble hall, ticket gates and long platforms.', [
      Object.assign(act('sgr_trolley', 'Push the snack trolley through the morning train (back by noon)', 240, 0, 2600, { energy: -14, social: 6 }, { hustle: 1 }, { from: 7, to: 8 }), { minRules: 64 }),
      Object.assign(act('sgr_desk', 'Help at the ticket desk in the rush', 120, 0, 1600, { energy: -8, social: 4 }, { charisma: 1 }, { from: 6, to: 16 }), { minRules: 64 }),
      Object.assign(act('sgr_watch', 'Watch the train pull in', 15, 0, 0, { fun: 6 }, null, { from: 7, to: 19 }), { minRules: 64 })
    ]],
    // Ibadan and Enugu (rules 59): real landmarks keep their names; the businesses are made up.
    ['ib_ui_uni', '🎓', 'University of Ibadan', 'learn', 'cap', 'ib_ui', 6.4, 3.4, null, "Nigeria's first university: Trenchard Hall, the Kenneth Dike Library and halls named after heroes.", 'uib_'],
    ['ib_zoo', '🦁', 'University of Ibadan Zoo', 'outdoors', 'tree', 'ib_ui', 8.6, 2.6, null, 'Lions, crocodiles, ostriches and a snake house under the campus trees.', [
      act('ibz_visit', 'Walk round the zoo', 60, 1500, 0, { fun: 16, stress: -6 }, null, { from: 9, to: 17 }),
      act('ibz_feed', 'Watch the lions at feeding time', 30, 0, 0, { fun: 10 }, null, { from: 10, to: 12 }),
      act('ibz_nuts', 'Groundnuts on a bench by the zoo lake', 30, 300, 0, { hunger: 6, fun: 4, stress: -4 }, null, { from: 9, to: 17 })
    ]],
    ['ib_station', '🚆', 'Obafemi Awolowo Station (Moniya)', 'transport', 'bus', 'ib_ui', 4.6, 1.0, 'landmark', 'The station for the standard-gauge train to Lagos: a big hall, ticket gates and a long platform.', [
      act('ibs_snack', 'Puff-puff and a cold drink at the station', 15, 700, 0, { hunger: 14 }, null, { from: 6, to: 20 }),
      act('ibs_watch', 'Watch the train pull in', 15, 0, 0, { fun: 6 }, null, { from: 7, to: 19 }),
      act('ibs_wait', 'Read the paper in the cool station hall', 30, 500, 0, { fun: 4, stress: -4 }, null, { from: 6, to: 20 }),
      Object.assign(act('ibs_trolley', 'Push the snack trolley through the afternoon train (back by evening)', 240, 0, 2600, { energy: -14, social: 6 }, { hustle: 1 }, { from: 15, to: 16 }), { minRules: 64 })
    ]],
    ['ib_mapo_hall', '🏛️', 'Mapo Hall', 'culture', 'frame', 'ib_mapo', 13.6, 14.2, 'landmark', 'The colonial town hall on Mapo hill, white columns above the old city.', [
      act('mph_view', 'Look out over the old city from the steps', 30, 0, 0, { fun: 8, stress: -6 }, null, { from: 8, to: 18 }),
      act('mph_photos', 'Look at the old photographs of Ibadan in the hall', 30, 0, 0, { fun: 6 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('mph_pic', 'Take a picture by the white columns', 15, 0, 0, { fun: 6, social: 4 }, null, { from: 8, to: 18 })
    ]],
    ['ib_bowers', '🗼', "Bower's Tower", 'culture', 'frame', 'ib_mapo', 15.4, 16.2, 'landmark', 'The 1936 tower on Oke Are, the highest point in Ibadan.', [
      act('bwt_climb', 'Climb the tower and see all seven hills', 45, 500, 0, { fun: 14, energy: -6 }, { fitness: 1 }, { from: 9, to: 17 }),
      act('bwt_plaque', 'Read the plaque about Captain Bower', 15, 0, 0, { fun: 4 }, null, { from: 9, to: 17 }),
      act('bwt_picnic', 'A picnic on Oke Are hill', 60, 1500, 0, { hunger: 20, fun: 10, social: 6 }, null, { from: 10, to: 17 })
    ]],
    ['ib_cocoa_house', '🏢', 'Cocoa House', 'culture', 'frame', 'ib_dugbe', 6.6, 17.4, 'landmark', 'Built with cocoa money in 1965, once the tallest building in tropical Africa.', [
      act('cch_look', 'Stand under Cocoa House and look up', 15, 0, 0, { fun: 6 }, null, { from: 7, to: 19 }),
      act('cch_gallery', 'Visit the heritage gallery on the ground floor', 45, 1000, 0, { fun: 10 }, { charisma: 1 }, { from: 9, to: 17 }),
      act('cch_lift', 'Ride the lift up for the view over Dugbe', 30, 500, 0, { fun: 10 }, null, { from: 9, to: 17 })
    ]],
    ['ib_agodi_gardens', '🌳', 'Agodi Gardens', 'outdoors', 'tree', 'ib_agodi', 22.6, 11.4, null, 'Gardens with a lake, swings, a small zoo and a pool.', [
      act('agd_walk', 'Walk round the lake', 45, 500, 0, { fun: 10, stress: -8 }, null, { from: 8, to: 18 }),
      act('agd_picnic', 'A family picnic on the lawns', 120, 3000, 0, { fun: 16, social: 14, hunger: 20 }, null, { days: [5, 6], from: 10, to: 17 }),
      act('agd_swim', 'Swim in the Agodi pool', 60, 2000, 0, { fun: 14, energy: -8 }, { fitness: 1 }, { from: 9, to: 17 })
    ]],
    ['ib_stadium', '🏟️', 'Obafemi Awolowo Stadium', 'outdoors', 'stadium', 'ib_ringroad', 14.8, 24.2, null, "Nigeria's first stadium, opened in 1960, at Oke-Ado.", [
      act('ibst_match', 'Watch the home side play on Sunday', 120, 1500, 0, { fun: 24, social: 10 }, null, { days: [6], from: 15, to: 19 }),
      act('ibst_jog', 'Jog round the track in the morning', 45, 0, 0, { energy: -10, stress: -8 }, { fitness: 1 }, { from: 6, to: 9 }),
      act('ibst_train', 'Watch the athletes train', 30, 0, 0, { fun: 6 }, null, { from: 16, to: 18 })
    ]],
    ['ib_buka', '🍲', "Iya Basira's Amala Spot", 'food', 'bowl', 'ib_bodija', 15.6, 8.0, null, 'Hot amala, gbegiri and ewedu, with goat meat and ponmo, served on the bench.', [
      act('iyb_amala', 'Amala, gbegiri and ewedu with goat meat', 30, 2200, 0, { hunger: 44, fun: 6 }, null, { from: 10, to: 20 }),
      act('iyb_ofada', 'Ofada rice with ayamase stew', 30, 2400, 0, { hunger: 42 }, null, { from: 11, to: 20 }),
      act('iyb_agoyin', 'Ewa agoyin and bread', 30, 1200, 0, { hunger: 34 }, null, { from: 7, to: 12 })
    ]],
    ['ib_iwo_park', '🚌', 'Iwo Road Motor Park', 'transport', 'bus', 'ib_iwo', 26.4, 18.4, null, 'Buses to Lagos, Abuja, Enugu and the north, and hawkers at every window.', [
      act('iwp_bread', 'Bread and akara at the park', 15, 800, 0, { hunger: 18 }, null, { from: 5, to: 21 }),
      act('iwp_road', 'Buy biscuits and a cold drink for the road', 15, 600, 0, { hunger: 10 }, null, { from: 5, to: 21 }),
      act('iwp_shade', 'Sit in the shade and watch the buses load', 30, 0, 0, { stress: -4, fun: 4 }, null, { from: 6, to: 20 })
    ]],
    ['en_unn', '🎓', 'University of Nigeria, Nsukka', 'learn', 'cap', 'en_nsukka', 15.6, -0.4, null, 'The Lion of Nsukka: the gate, the Nnamdi Azikiwe Library and the hill campus.', 'unn_'],
    ['en_airport_pl', '✈️', 'Akanu Ibiam International Airport', 'transport', 'plane', 'en_emene', 28.4, 8.2, null, 'Flights to Lagos and Abuja, and pilgrims flying out in season.', [
      act('enap_snack', 'Meat pie and a soft drink at the terminal', 15, 1500, 0, { hunger: 14 }, null, { from: 6, to: 21 }),
      act('enap_watch', 'Watch the planes from the terminal windows', 30, 0, 0, { fun: 8 }, null, { from: 7, to: 19 }),
      act('enap_lounge', 'Charge your phone in the lounge', 30, 1000, 0, { stress: -6 }, null, { from: 6, to: 21 })
    ]],
    ['en_ogbete_mkt', '🧺', 'Ogbete Main Market', 'food', 'basket', 'en_ogbete', 9.6, 15.4, null, 'One of the biggest markets in the east: cloth, spare parts, foodstuff and electronics.', [
      act('ogm_cloth', 'Buy george wrapper and isiagu cloth', 30, 9000, 0, { fun: 8 }, null, { from: 8, to: 18 }),
      act('ogm_phone', 'Buy a phone case and screen guard', 30, 2500, 0, { fun: 4 }, null, { from: 8, to: 18 }),
      act('ogm_shoes', 'Haggle for shoes in the shoe line', 45, 6000, 0, { fun: 8, social: 4 }, null, { from: 8, to: 18 })
    ]],
    ['en_milliken', '⛰️', 'Milliken Hill', 'outdoors', 'tree', 'en_ngwo', 5.6, 11.6, null, 'The winding road up the escarpment, with the whole Coal City below.', [
      act('mkh_view', 'Watch the sunset over the city from the hill', 45, 0, 0, { fun: 12, stress: -8 }, null, { from: 16, to: 19 }),
      act('mkh_walk', 'Walk up the old Milliken road', 60, 0, 0, { energy: -10, stress: -6 }, { fitness: 1 }, { from: 7, to: 17 }),
      act('mkh_corn', 'Roasted corn and ube by the roadside', 15, 600, 0, { hunger: 12 }, null, { from: 10, to: 19 })
    ]],
    ['en_ngwo_forest', '🌲', 'Ngwo Pine Forest', 'outdoors', 'tree', 'en_ngwo', 3.4, 8.8, null, 'Tall pines, a stream and a cave with a waterfall running through it.', [
      act('ngf_cave', 'Climb down to the waterfall cave', 90, 1500, 0, { fun: 22, energy: -12 }, { fitness: 1 }, { from: 9, to: 16 }),
      act('ngf_picnic', 'A picnic under the pines', 90, 2500, 0, { hunger: 24, fun: 12, social: 10 }, null, { from: 10, to: 17 }),
      act('ngf_photo', 'Take photos among the pines', 30, 0, 0, { fun: 8 }, null, { from: 8, to: 17 })
    ]],
    ['en_nike_lake', '🏞️', 'Nike Lake', 'outdoors', 'wave', 'en_independence', 23.6, 5.2, null, 'A quiet lake on the edge of town, with boats and a lakeside resort.', [
      act('nkl_boat', 'Take a boat out on the lake', 60, 4000, 0, { fun: 16, stress: -8 }, null, { from: 9, to: 18 }),
      act('nkl_walk', 'Walk round the lake shore', 45, 0, 0, { fun: 8, stress: -8 }, null, { from: 7, to: 18 }),
      act('nkl_soup', 'Catfish pepper soup by the water', 30, 2500, 0, { hunger: 30, fun: 4 }, null, { from: 12, to: 21 })
    ]],
    ['en_okpara', '🏛️', 'Michael Okpara Square', 'culture', 'frame', 'en_independence', 19.4, 7.8, 'landmark', 'The big parade ground for rallies, carnivals and the Mmanwu festival.', [
      act('oks_walk', 'Evening walk round the square', 30, 0, 0, { fun: 6, stress: -6 }, null, { from: 16, to: 20 }),
      act('oks_fit', 'Join the evening keep-fit group on the square', 45, 0, 0, { energy: -10, social: 8, stress: -6 }, { fitness: 1 }, { from: 17, to: 19 }),
      act('oks_suya', 'Suya from the stand at the edge of the square', 15, 1000, 0, { hunger: 14 }, null, { from: 17, to: 22 })
    ]],
    ['en_stadium', '🏟️', 'Nnamdi Azikiwe Stadium', 'outdoors', 'stadium', 'en_newhaven', 18.6, 17.4, null, 'The home of football in the Coal City, loud on match days.', [
      act('enst_match', 'Watch the home side play on Sunday', 120, 1500, 0, { fun: 24, social: 10 }, null, { days: [6], from: 15, to: 19 }),
      act('enst_jog', 'Jog round the track in the morning', 45, 0, 0, { energy: -10, stress: -8 }, { fitness: 1 }, { from: 6, to: 9 }),
      act('enst_train', 'Watch the team train', 30, 0, 0, { fun: 6 }, null, { from: 16, to: 18 })
    ]],
    ['en_coal_camp', '⛏️', 'Coal Camp and Iva Valley', 'culture', 'frame', 'en_ogbete', 7.4, 18.2, null, "Where the Coal City began: the old miners' quarters and the memorial to the Iva Valley miners shot in 1949.", [
      act('cvc_memorial', 'Read the Iva Valley memorial', 30, 0, 0, { stress: 4, social: 2 }, { charisma: 1 }, { from: 8, to: 18 }),
      act('cvc_walk', 'Walk the old miners\' streets', 45, 0, 0, { fun: 6 }, null, { from: 8, to: 18 }),
      act('cvc_talk', 'Hear an old miner talk about the pits', 30, 0, 0, { social: 8 }, { charisma: 1 }, { from: 10, to: 17 })
    ]],
    ['en_chopbar', '🍲', "Nne Ada's Kitchen", 'food', 'bowl', 'en_uwani', 12.6, 21.4, null, 'Bitter leaf soup, ofe nsala and abacha, with fufu or pounded yam.', [
      act('nad_onugbu', 'Bitter leaf soup (ofe onugbu) with fufu', 30, 2200, 0, { hunger: 42, fun: 6 }, null, { from: 11, to: 21 }),
      act('nad_abacha', 'Abacha and ugba with fried fish', 30, 1600, 0, { hunger: 34 }, null, { from: 10, to: 21 }),
      act('nad_okpa', 'Okpa and a cold drink', 15, 800, 0, { hunger: 20 }, null, { from: 7, to: 12 })
    ]],
    ['en_park', '🚌', 'Holy Ghost Motor Park', 'transport', 'bus', 'en_ogbete', 11.4, 14.4, null, 'Buses to Lagos, Abuja, Port Harcourt and Onitsha, and hawkers with okpa and boiled eggs.', [
      act('hgp_okpa', 'Hot okpa wrapped in leaves', 15, 800, 0, { hunger: 22 }, null, { from: 6, to: 20 }),
      act('hgp_eggs', 'Boiled eggs and groundnuts for the road', 15, 600, 0, { hunger: 10 }, null, { from: 6, to: 20 }),
      act('hgp_shade', 'Wait in the shade for the bus to fill', 30, 0, 0, { stress: -2, fun: 2 }, null, { from: 6, to: 20 })
    ]],
    // Kumasi (rules 25): real landmarks keep their names; the businesses are made up.
    ['kum_kejetia_mkt', '🧺', 'Kejetia Market', 'food', 'basket', 'kum_kejetia', 12.4, 11.6, null, 'Thousands of stalls under new roofs: kente, beads, shea butter, tomatoes and car parts.', [
      act('kej_kente', 'Price kente cloth from a trader', 45, 0, 0, { fun: 8 }, { charisma: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 7, to: 18 }),
      act('kej_food', 'Buy plantain, garden eggs and fish for the week', 30, 4500, 0, { hunger: 24 }, null, { from: 6, to: 18 }),
      act('kej_shea', 'Buy shea butter and black soap', 15, 2600, 0, { hygiene: 10, fun: 4 }, null, { from: 7, to: 18 })
    ]],
    ['kum_manhyia_pal', '👑', 'Manhyia Palace Museum', 'culture', 'mask', 'kum_manhyia', 14.6, 4.6, null, 'The old palace of the Asantehene: wax figures of past kings, the royal regalia and a guide with stories.', [
      act('mhp_tour', 'Guided tour of the palace museum', 60, 2600, 0, { fun: 12 }, { charisma: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 17 }),
      act('mhp_photo', 'Photo by the palace gates', 15, 0, 0, { fun: 5 }, null, { from: 9, to: 17 }),
      Object.assign(act('mhp_kings', 'See the lifelike figures of the Asante kings', 30, 0, 0, { fun: 8 }, { charisma: 1 }, { from: 9, to: 17 }), { minRules: 63 })
    ]],
    ['kum_babayara', '🏟️', 'Baba Yara Sports Stadium', 'outdoors', 'stadium', 'kum_asokwa', 17.4, 18.0, null, 'Home of Asante Kotoko: drums, flags and the porcupine on every shirt.', [
      act('bys_match', 'Watch Kotoko play at home', 150, 3900, 0, { fun: 34, social: 18, stress: -6 }, null, { days: [6], from: 15, to: 19 }),
      act('bys_run', 'Run laps round the outside track', 45, 0, 0, { energy: -12, stress: -8 }, { fitness: 1 }, { from: 6, to: 9 }),
      act('bys_sell', 'Sell water and plantain chips on match day', 180, 0, 2200, { energy: -12 }, null, { days: [6], from: 13, to: 19 })
    ]],
    ['kum_knust_uni', '🎓', 'KNUST campus', 'learn', 'cap', 'kum_knust', 24.4, 12.4, null, 'The great hall, engineering blocks, the library, a canteen and the halls of residence.', 'knust_'],
    ['kum_culture', '🥁', 'Centre for National Culture', 'culture', 'mask', 'kum_adum', 14.2, 15.8, null, 'Craft shops, a kente loom, drummers in the courtyard and the Prempeh II museum.', [
      act('cnc_drums', 'Watch the drummers and dancers', 60, 0, 0, { fun: 14, social: 6 }, null, { days: [4, 5, 6], from: 15, to: 19 }),
      act('cnc_craft', 'Buy an adinkra print and a carving', 30, 5200, 0, { fun: 8 }, null, { from: 9, to: 17 }),
      act('cnc_museum', 'Visit the Prempeh II Jubilee Museum', 45, 1300, 0, { fun: 10 }, { charisma: 1 }, { from: 9, to: 17 })
    ]],
    ['kum_sword', '🗡️', 'Okomfo Anokye Sword Site', 'culture', 'frame', 'kum_bantama', 6.2, 11.4, null, 'The sword stuck in the ground for three hundred years. Nobody can pull it out.', [
      act('sws_see', 'See the sword and hear its story', 30, 1300, 0, { fun: 8 }, null, { from: 8, to: 17 }),
      Object.assign(act('sws_museum', 'Read the story of the Golden Stool', 30, 0, 0, { fun: 6 }, { charisma: 1 }, { from: 9, to: 17 }), { minRules: 63 }),
      Object.assign(act('sws_pull', 'Join the crowd guessing who could pull the sword out', 15, 0, 0, { fun: 6, social: 4 }, null, { from: 9, to: 17 }), { minRules: 63 })
    ]],
    ['kum_rattray', '🌳', 'Rattray Park', 'outdoors', 'tree', 'kum_adum', 11.6, 14.2, null, 'Lawns, fountains and a children\'s play area in the middle of town.', [
      act('rat_walk', 'Walk round the fountains', 45, 600, 0, { fun: 8, stress: -8 }, null, { from: 8, to: 19 }),
      act('rat_picnic', 'Picnic on the lawn', 60, 3000, 0, { hunger: 26, social: 8, fun: 6 }, null, { from: 10, to: 18 }),
      Object.assign(act('rat_jog', 'Jog round the park in the morning', 45, 0, 0, { energy: -10, stress: -8 }, { fitness: 1 }, { from: 6, to: 9 }), { minRules: 63 })
    ]],
    ['kum_chopbar', '🍲', 'Maame Afia\'s Chop Bar, Adum', 'food', 'bowl', 'kum_adum', 12.6, 16.2, null, 'Fufu pounded to order, palm nut soup, kontomire stew and ampesi.', [
      act('maf_fufu', 'Fufu and palm nut soup', 30, 2600, 0, { hunger: 42, fun: 6 }, null, { from: 11, to: 21 }),
      act('maf_ampesi', 'Ampesi with kontomire stew', 30, 2000, 0, { hunger: 36 }, null, { from: 8, to: 15 }),
      act('maf_pound', 'Pound fufu for the kitchen', 120, 0, 1600, { energy: -14 }, { fitness: 1 }, { from: 10, to: 20 })
    ]],
    ['kum_lounge', '🍸', 'Ahodwo Garden Lounge', 'nightlife', 'glass', 'kum_ahodwo', 10.2, 19.4, null, 'A garden bar under fairy lights: highlife, grilled tilapia and a late crowd.', [
      act('agl_night', 'Drinks and highlife under the lights', 120, 10000, 0, { fun: 24, social: 16, energy: -8 }, null, { from: 19, to: 24 }),
      act('agl_wait', 'Waiter shift at the lounge', 240, 0, 2400, { energy: -12 }, null, { from: 17, to: 24 }),
      Object.assign(act('agl_kebab', 'Chichinga kebabs by the bar', 15, 1000, 0, { hunger: 14, fun: 4 }, null, { from: 17, to: 23 }), { minRules: 63 })
    ]],
    ['kum_airport_pl', '✈️', 'Kumasi Airport', 'transport', 'plane', 'kum_airport', 22.6, 4.4, null, 'A new terminal: flights to Accra, Lagos and Abuja.', [
      act('kap_lounge', 'Wait in the departures lounge', 60, 5200, 0, { stress: -6, fun: 4 }, null, { from: 5, to: 22 }),
      Object.assign(act('kap_snack', 'Meat pie and a malt at the terminal', 15, 1500, 0, { hunger: 14 }, null, { from: 6, to: 21 }), { minRules: 63 }),
      Object.assign(act('kap_watch', 'Watch the planes from the terminal windows', 30, 0, 0, { fun: 8 }, null, { from: 7, to: 19 }), { minRules: 63 })
    ]],
    ['kum_lorrypark', '🚌', 'Kejetia Lorry Park', 'transport', 'bus', 'kum_kejetia', 11.2, 12.4, null, 'Tro-tros and coaches to Accra, Tamale, Lomé and Lagos. Everyone shouting a town name.', [
      act('klp_tea', 'Tea and bread at the station', 15, 700, 0, { hunger: 16 }, null, { from: 5, to: 22 }),
      act('klp_mate', 'Work as a tro-tro mate for the morning', 180, 0, 2000, { energy: -12, social: 4 }, { hustle: 1 }, { from: 5, to: 13 }),
      Object.assign(act('klp_shade', 'Wait in the shade for the tro-tro to fill', 30, 0, 0, { stress: -2, fun: 2 }, null, { from: 6, to: 20 }), { minRules: 63 })
    ]],
    ['kum_lake', '🛶', 'Lake Bosomtwe landing', 'outdoors', 'boat', 'kum_bosomtwe', 26.4, 23.6, null, 'A sacred crater lake: fishermen paddle on wooden planks, not canoes.', [
      act('bos_plank', 'Paddle out on a fisherman\'s plank', 45, 2600, 0, { fun: 16, energy: -8 }, { fitness: 1 }, { from: 7, to: 17 }),
      act('bos_swim', 'Swim off the beach at the lodge', 60, 1300, 0, { fun: 14, stress: -10, hygiene: -4 }, null, { from: 8, to: 17 }),
      act('bos_tilapia', 'Grilled lake tilapia at a lodge', 30, 3600, 0, { hunger: 38, fun: 4 }, null, { from: 11, to: 20 })
    ]],
    ['kum_bonwire', '🧵', 'Bonwire Kente Village', 'learn', 'tool', 'kum_manhyia', 16.6, 3.4, null, 'A short trip out of town: rows of looms and weavers who learned from their grandfathers.', [
      act('bon_watch', 'Watch the weavers at the looms', 45, 0, 0, { fun: 10 }, null, { days: [0, 1, 2, 3, 4, 5], from: 8, to: 17 }),
      act('bon_learn', 'Weaving lesson on a loom', 120, 5200, 0, { fun: 12, stress: -4 }, { craft: 2 }, { days: [0, 1, 2, 3, 4, 5], from: 8, to: 16 }),
      act('bon_strip', 'Buy a strip of kente', 15, 9000, 0, { fun: 8 }, null, { from: 8, to: 17 })
    ]],
    // Lagos, more of it.
    ['lag_alaba', '🧺', 'Alaba International Market', 'food', 'basket', 'festac', 1.4, 16.4, null, 'Lanes and lanes of electronics: TVs, sound systems, generators and spare parts.', [
      act('alaba_browse', 'Price TVs and sound systems down the lanes', 60, 0, 0, { fun: 6, stress: 3 }, null, { days: [0, 1, 2, 3, 4, 5], from: 8, to: 18 }),
      act('alaba_haggle', 'Haggle for a cheap Bluetooth speaker', 30, 9000, 0, { fun: 10 }, { charisma: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 8, to: 18 }),
      act('alaba_rice', 'Ofada rice at a lane buka', 30, 1800, 0, { hunger: 32 }, null, { from: 10, to: 18 }),
      act('alaba_carry', 'Carry cartons for a trader', 180, 0, 1800, { energy: -16, hygiene: -8 }, { fitness: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 8, to: 17 })
    ]],
    ['lag_night_mkt', '🌙', 'Lekki Night Market', 'food', 'basket', 'lekki', 26.0, 25.2, null, 'Food stalls, thrift racks, a DJ and fairy lights after dark.', [
      act('nmkt_food', 'Asun, suya and boli from the stalls', 30, 4000, 0, { hunger: 30, fun: 6 }, null, { from: 18, to: 24 }),
      act('nmkt_thrift', 'Dig through the thrift racks', 45, 6000, 0, { fun: 10 }, null, { from: 18, to: 24 }),
      act('nmkt_dj', 'Dance by the DJ booth', 60, 0, 0, { fun: 14, social: 10, energy: -8 }, null, { days: [4, 5], from: 20, to: 24 }),
      act('nmkt_stall', 'Help run a food stall for the night', 240, 0, 2600, { energy: -12, hygiene: -8 }, null, { from: 17, to: 24 })
    ]],
    ['lag_waterpark', '🌊', 'Lekki Leisure Waterpark', 'outdoors', 'tree', 'lekki', 29.4, 25.6, 'waterpark', 'Slides, a wave pool, a lazy river and loungers under umbrellas.', [
      act('wpk_slides', 'Day pass: the slides and the wave pool', 180, 12000, 0, { fun: 30, stress: -12, energy: -12, hygiene: -4 }, { fitness: 1 }, { from: 10, to: 18 }),
      act('wpk_kids', 'Splash pad with the kids', 60, 5000, 0, { fun: 12, social: 8 }, null, { from: 10, to: 18 }),
      act('wpk_lounger', 'Rent a lounger and an umbrella', 60, 4000, 0, { stress: -10, fun: 4 }, null, { from: 10, to: 18 }),
      act('wpk_guard', 'Pool attendant shift', 240, 0, 2600, { energy: -10 }, { fitness: 1 }, { from: 9, to: 18 })
    ]],
    ['lag_bowling', '🎳', 'Strike Zone Bowling, VI', 'nightlife', 'tower', 'vi', 18.2, 24.2, 'bowling', 'Ten lanes, glow-in-the-dark nights, a snack bar and arcade machines.', [
      act('bowl_game', 'Bowl two games', 60, 7000, 0, { fun: 16, social: 8 }, null, { from: 12, to: 24 }),
      act('bowl_glow', 'Glow bowling night', 90, 10000, 0, { fun: 22, social: 12 }, null, { days: [4, 5], from: 20, to: 24 }),
      act('bowl_snack', 'Hot dog and a milkshake at the snack bar', 15, 4500, 0, { hunger: 18, fun: 3 }, null, { from: 12, to: 24 }),
      act('bowl_shoes', 'Shoe desk and lane cleaning shift', 240, 0, 2400, { energy: -10 }, null, { from: 12, to: 24 })
    ]],
    ['lag_assembly', '🏛️', 'Lagos State House of Assembly, Alausa', 'outdoors', 'dome', 'ikeja', 11.0, 5.4, null, 'The state assembly at Alausa: the chamber, the public gallery and the lawns.', [
      act('lsha_tour', 'Join the guided tour of the chamber', 60, 0, 0, { fun: 6 }, { charisma: 1 }, { days: WK, from: 10, to: 15 }),
      act('lsha_sitting', 'Watch a sitting from the gallery', 120, 0, 0, { fun: 5, stress: 3 }, null, { days: [1, 2, 3], from: 10, to: 14 }),
      act('lsha_photo', 'Photo by the assembly gate', 15, 0, 0, { fun: 4 }, null, { from: 8, to: 18 })
    ]],
    ['lag_secretariat', '🏢', 'Alausa Secretariat', 'services', 'tower', 'ikeja', 9.0, 5.2, null, 'The state ministries at Alausa: long corridors, file rooms and the canteen.', [
      act('lsec_file', 'Chase your file from desk to desk', 120, 0, 0, { stress: 12, energy: -6 }, null, { days: WK, from: 8, to: 16 }),
      act('lsec_canteen', 'Amala and ewedu at the staff canteen', 30, 1500, 0, { hunger: 28 }, null, { days: WK, from: 11, to: 15 }),
      act('lsec_messenger', 'Messenger shift (files and tea)', 240, 0, 2200, { energy: -10 }, null, { days: WK, from: 8, to: 16 })
    ]],
    ['lag_lasu', '🎓', 'Lagos State University (LASU), Ojo', 'learn', 'cap', 'festac', 1.0, 18.2, null, 'The Senate building, lecture theatre, library, a buka and the halls.', 'lasu_'],
    ['lag_yabatech', '🎓', 'Yaba College of Technology', 'learn', 'cap', 'yaba', 16.2, 15.0, null, 'Workshops, lecture halls, the library, a buka and the hostels.', 'ytech_'],
    ['lag_sky_lounge', '🍸', 'Skyfall Rooftop Lounge, Ikoyi', 'nightlife', 'glass', 'ikoyi', 21.6, 21.4, null, 'A rooftop over Ikoyi: the lagoon lights, a DJ, mocktails and cocktails.', [
      act('lsky_sunset', 'Sundowner over the lagoon', 60, 12000, 0, { fun: 14, social: 8, stress: -6 }, null, { from: 17, to: 20 }),
      act('lsky_dj', 'Friday DJ night', 180, 20000, 0, { fun: 30, social: 18, energy: -12 }, null, { days: [4, 5], from: 21, to: 24 }),
      act('lsky_wait', 'Waiter shift on the roof', 240, 0, 2600, { energy: -12 }, null, { from: 17, to: 24 })
    ]],
    ['lag_epe_fish', '🐟', 'Epe Fish Market', 'food', 'basket', 'ajah', 46.2, 23.0, null, 'Fresh catch from the lagoon: tilapia, catfish, croaker and smoked fish.', [
      act('epe_fish', 'Buy fresh catfish and croaker', 30, 6000, 0, { hunger: 28 }, null, { from: 6, to: 16 }),
      act('epe_smoked', 'Smoked fish for the soup pot', 15, 3500, 0, { hunger: 16 }, null, { from: 6, to: 17 }),
      act('epe_pepper', 'Point-and-kill pepper soup', 45, 4000, 0, { hunger: 34, fun: 6 }, null, { from: 11, to: 20 }),
      act('epe_clean', 'Clean and gut fish for the sellers', 180, 0, 1800, { energy: -12, hygiene: -14 }, null, { from: 6, to: 15 })
    ]],
    ['ph_jetty_fish', '🛶', 'Borokiri Fishing Jetty', 'outdoors', 'boat', 'ph_borokiri', 17.6, 20.6, null, 'Wooden boats, nets drying on the rails and fish smoking in drums.', [
      act('bfj_watch', 'Watch the boats come in', 30, 0, 0, { fun: 6, stress: -4 }, null, { from: 6, to: 18 }),
      act('bfj_smoked', 'Buy smoked fish off the drums', 15, 3000, 0, { hunger: 20 }, null, { from: 7, to: 18 }),
      act('bfj_nets', 'Mend nets with the fishermen', 180, 0, 1800, { energy: -10, hygiene: -6 }, null, { from: 6, to: 16 }),
      act('bfj_canoe', 'Paddle a canoe round the creek', 45, 1500, 0, { fun: 12, energy: -6 }, { fitness: 1 }, { from: 7, to: 17 })
    ]],
    // Rules 41: more sights in London and Dubai (real landmarks keep their names; the resort is made up).
    ['ldn_toweroflondon', '🏰', 'Tower of London', 'culture', 'dome', 'ldn_tower', 24.0, 11.6, null, 'A fortress more than 900 years old: the Crown Jewels, the White Tower and the Yeoman Warders (Beefeaters).', [
      Object.assign(act('tol_jewels', 'See the Crown Jewels', 90, gbp(34), 0, { fun: 20 }, null, { from: 9, to: 17 }), { minRules: 41, sight: true }),
      Object.assign(act('tol_beefeater', 'Join a Beefeater tour of the Tower', 60, 0, 0, { fun: 16, social: 4 }, { charisma: 1 }, { from: 10, to: 16 }), { minRules: 41 }),
      Object.assign(act('tol_ravens', 'Look for the Tower ravens', 15, 0, 0, { fun: 6 }, null, { from: 9, to: 17 }), { minRules: 41 })
    ]],
    ['ldn_abbey', '⛪', 'Westminster Abbey', 'culture', 'dome', 'ldn_westminster', 17.0, 13.4, null, 'The Gothic church where kings and queens are crowned, next to Big Ben and Parliament.', [
      Object.assign(act('wa_tour', 'Tour the Abbey and Poets\' Corner', 90, gbp(30), 0, { fun: 16, stress: -6 }, null, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 15 }), { minRules: 41, sight: true }),
      Object.assign(act('wa_evensong', 'Sit in for evensong', 60, 0, 0, { fun: 8, stress: -12 }, null, { from: 17, to: 18 }), { minRules: 41 }),
      Object.assign(act('wa_cloister', 'Walk the cloisters and the college garden', 30, 0, 0, { stress: -8, fun: 4 }, null, { from: 9, to: 16 }), { minRules: 63 })
    ]],
    ['ctn_table', '⛰️', 'Table Mountain Cableway', 'outdoors', 'tower', 'ctn_citybowl', 14.6, 11.6, null, 'A rotating cable car up the flat-topped mountain over the city, with the whole Cape below.', [
      Object.assign(act('tm_cable', 'Ride the cable car to the top', 120, zar(420), 0, { fun: 28, stress: -8 }, null, { from: 8, to: 19 }), { minRules: 42, sight: true }),
      Object.assign(act('tm_hike', 'Hike up Platteklip Gorge', 180, 0, 0, { fun: 18, energy: -24, stress: -10 }, { fitness: 2 }, { from: 6, to: 15 }), { minRules: 42 }),
      Object.assign(act('tm_sunset', 'Sunset from the top with the whole Cape below', 60, 0, 0, { fun: 12, stress: -6 }, null, { from: 16, to: 20 }), { minRules: 42 })
    ]],
    ['ctn_vawf', '⛵', 'V&A Waterfront', 'culture', 'film', 'ctn_waterfront', 14.6, 3.6, null, 'The working harbour turned into shops, markets, an aquarium and restaurants on the water.', [
      Object.assign(act('vw_market', 'Eat your way round the food market', 60, zar(180), 0, { hunger: 36, fun: 8 }, null, { from: 10, to: 20 }), { minRules: 42 }),
      Object.assign(act('vw_wheel', 'Ride the Cape Wheel', 30, zar(160), 0, { fun: 14 }, null, { from: 10, to: 22 }), { minRules: 42, sight: true }),
      Object.assign(act('vw_aqua', 'Two Oceans Aquarium', 90, zar(250), 0, { fun: 16 }, null, { from: 9, to: 18 }), { minRules: 42 })
    ]],
    ['ctn_robben', '🏝️', 'Robben Island ferry', 'outdoors', 'boat', 'ctn_waterfront', 13.0, 2.4, null, 'The ferry to the island prison where Nelson Mandela was held for 18 years. Former prisoners guide the tours.', [
      Object.assign(act('rb_tour', 'Take the ferry and the prison tour', 240, zar(600), 0, { fun: 14, stress: -2, social: 6 }, { charisma: 1 }, { from: 9, to: 15 }), { minRules: 42, sight: true }),
      Object.assign(act('rb_cell', 'Stand in front of Mandela\'s cell', 15, 0, 0, { stress: -2, social: 2 }, null, { from: 9, to: 17 }), { minRules: 42 }),
      Object.assign(act('rb_view', 'Look back at Table Mountain from the island', 15, 0, 0, { fun: 6 }, null, { from: 9, to: 17 }), { minRules: 42 })
    ]],
    ['ctn_bokaap_st', '🏘️', 'Bo-Kaap streets', 'culture', 'house', 'ctn_bokaap', 12.0, 7.4, null, 'Cobbled lanes of pink, lime and blue houses, a museum and a Cape Malay cooking class.', [
      Object.assign(act('bo_photo', 'Photos on the painted streets', 30, 0, 0, { fun: 8 }, null, { from: 8, to: 18 }), { minRules: 42, sight: true }),
      Object.assign(act('bo_cook', 'Cape Malay cooking class', 150, zar(450), 0, { hunger: 40, fun: 12 }, { cooking: 2 }, { from: 10, to: 17 }), { minRules: 42 }),
      Object.assign(act('bo_koesister', 'Koesisters from a corner shop', 15, zar(30), 0, { hunger: 14, fun: 3 }, null, { from: 7, to: 18 }), { minRules: 42 })
    ]],
    ['ctn_campsbay_beach', '🏖️', 'Camps Bay Beach', 'outdoors', 'wave', 'ctn_campsbay', 4.6, 13.8, null, 'White sand under the Twelve Apostles, and the coldest swimming water you will ever love.', [
      Object.assign(act('cb_swim', 'A very cold swim', 45, 0, 0, { fun: 14, hygiene: 6, stress: -6, energy: -6 }, { fitness: 1 }, { from: 7, to: 19 }), { minRules: 42 }),
      Object.assign(act('cb_sunset', 'Watch the sun drop into the Atlantic', 45, 0, 0, { fun: 10, stress: -6 }, null, { from: 17, to: 21 }), { minRules: 42 }),
      Object.assign(act('cb_volley', 'Beach volleyball with strangers', 60, 0, 0, { fun: 12, social: 8, energy: -8 }, { fitness: 1 }, { from: 9, to: 18 }), { minRules: 42 })
    ]],
    ['ctn_kirsten', '🌿', 'Kirstenbosch Garden', 'outdoors', 'tree', 'ctn_newlands', 16.4, 16.4, null, 'A botanical garden on the mountain\'s eastern slope, with a treetop walkway and summer concerts.', [
      Object.assign(act('kb_boom', 'Walk the treetop boomslang walkway', 90, zar(220), 0, { fun: 16, stress: -10 }, null, { from: 8, to: 18 }), { minRules: 42, sight: true }),
      Object.assign(act('kb_picnic', 'Picnic on the lawns', 90, zar(150), 0, { hunger: 24, fun: 10, social: 6 }, null, { from: 9, to: 18 }), { minRules: 42 }),
      Object.assign(act('kb_concert', 'A summer sunset concert', 150, zar(280), 0, { fun: 24, social: 10 }, null, { from: 17, to: 21, months: [11, 0, 1, 2] }), { minRules: 42 })
    ]],
    ['ctn_boulders', '🐧', 'Boulders Beach penguins', 'outdoors', 'wave', 'ctn_simonstown', 22.6, 23.4, null, 'A colony of African penguins waddling between granite boulders.', [
      Object.assign(act('bp_penguins', 'Watch the penguins from the boardwalk', 60, zar(190), 0, { fun: 18, stress: -6 }, null, { from: 8, to: 18 }), { minRules: 42, sight: true }),
      Object.assign(act('bp_swim', 'Swim in the sheltered cove', 45, 0, 0, { fun: 10, hygiene: 4, energy: -6 }, { fitness: 1 }, { from: 8, to: 18 }), { minRules: 42 }),
      Object.assign(act('bp_fish', 'Fish and chips by the harbour', 30, zar(140), 0, { hunger: 34 }, null, { from: 11, to: 21 }), { minRules: 42 })
    ]],
    ['ctn_kitchen', '🍲', 'Mama Bisi\'s Kitchen, Observatory', 'food', 'bowl', 'ctn_obs', 22.8, 8.0, null, 'Jollof, pounded yam and egusi for the Naija students and anyone homesick.', [
      Object.assign(act('mb_jollof', 'Jollof and chicken', 30, zar(110), 0, { hunger: 40, fun: 4, social: 4 }, null, { from: 10, to: 22 }), { minRules: 42 }),
      Object.assign(act('mb_egusi', 'Pounded yam and egusi', 45, zar(140), 0, { hunger: 46, social: 4 }, null, { from: 11, to: 22 }), { minRules: 42 }),
      Object.assign(act('mb_gist', 'Naija gist with the students', 45, 0, 0, { social: 14, fun: 6 }, null, { from: 12, to: 22 }), { minRules: 42 })
    ]],
    ['ctn_cpt', '✈️', 'Cape Town International Airport', 'transport', 'plane', 'ctn_airport', 28.4, 11.6, null, 'Flights home to Lagos through Johannesburg or straight up the coast.', [
      Object.assign(act('cpt_coffee', 'Coffee at the gate', 30, zar(45), 0, { fun: 2, energy: 4 }, null, { from: 0, to: 24 }), { minRules: 42 }),
      Object.assign(act('cpt_duty', 'Browse the curio and wine shops', 45, 0, 0, { fun: 6 }, null, { from: 5, to: 23 }), { minRules: 42 }),
      Object.assign(act('cpt_lounge', 'Rest in the waiting lounge', 60, 0, 0, { energy: 8, stress: -3 }, null, { from: 0, to: 24 }), { minRules: 42 })
    ]],
    ['dxb_frame', '🖼️', 'Dubai Frame', 'outdoors', 'frame', 'dxb_creek', 18.6, 9.4, null, 'A giant golden picture frame: old Dubai on one side, the new towers on the other, and a glass skybridge on top.', [
      Object.assign(act('df2_sky', 'Cross the glass skybridge', 60, aed(50), 0, { fun: 20, stress: 4 }, null, { from: 9, to: 21 }), { minRules: 41, sight: true }),
      Object.assign(act('df2_park', 'Walk in Zabeel Park below', 45, 0, 0, { fun: 8, stress: -8 }, null, { from: 7, to: 22 }), { minRules: 41 }),
      Object.assign(act('df2_gallery', 'The old-and-new Dubai gallery inside the frame', 30, 0, 0, { fun: 8 }, null, { from: 9, to: 20 }), { minRules: 63 })
    ]],
    ['dxb_palm_resort', '🐬', 'Crescent Grand Resort, the Palm', 'outdoors', 'wave', 'dxb_palm', 6.4, 9.8, null, 'A pink palace of a hotel at the tip of the Palm, with a huge waterpark and an aquarium.', [
      Object.assign(act('pr_water', 'A day at the resort waterpark', 240, aed(330), 0, { fun: 40, energy: -18, stress: -10 }, { fitness: 1 }, { from: 10, to: 18 }), { minRules: 41, sight: true }),
      Object.assign(act('pr_aqua', 'The lost-chambers aquarium', 60, aed(140), 0, { fun: 18 }, null, { from: 10, to: 22 }), { minRules: 41 }),
      Object.assign(act('pr_beach', 'Beach club with the skyline across the water', 180, aed(250), 0, { fun: 26, social: 10, stress: -12 }, null, { from: 10, to: 19 }), { minRules: 41 })
    ]],
    // Rules 53: more of Lagos (activities open in new lives).
    ['nike_gallery', '🖼️', 'Adire Art Gallery', 'culture', 'frame', 'lekki', 29.4, 23.2, null, 'Five floors of Nigerian art: adire, batik, beads and paintings, in one of West Africa\'s biggest galleries.', [
      Object.assign(act('nike_walk', 'Walk the five floors of art', 90, 0, 0, { fun: 16, stress: -6 }, { charisma: 1 }, { from: 10, to: 18 }), { minRules: 53 }),
      Object.assign(act('nike_adire', 'Take an adire (tie-dye) workshop', 180, 15000, 0, { fun: 18 }, { craft: 2 }, { days: [5], from: 10, to: 16 }), { minRules: 53 }),
      Object.assign(act('nike_buy', 'Buy a small painting for your wall', 30, 45000, 0, { fun: 14, social: 4 }, null, { from: 10, to: 18 }), { minRules: 53 })
    ]],
    ['terra_kulture', '🎭', 'Kulture House arts centre', 'culture', 'frame', 'vi', 20.2, 24.2, null, 'An arts centre: a theatre for Nigerian plays, a bookshop, an art gallery and a restaurant.', [
      Object.assign(act('tk_play', 'See a Nigerian play at the theatre', 150, 10000, 0, { fun: 24, social: 8 }, null, { days: [4, 5, 6], from: 16, to: 22 }), { minRules: 53 }),
      Object.assign(act('tk_lang', 'A Yoruba language class', 90, 5000, 0, { social: 6 }, { charisma: 1 }, { days: [5], from: 10, to: 14 }), { minRules: 53 }),
      Object.assign(act('tk_books', 'Browse the bookshop and read in the café', 60, 2500, 0, { fun: 8, stress: -8 }, null, { from: 9, to: 20 }), { minRules: 53 })
    ]],
    ['third_mainland', '🌉', 'Third Mainland Bridge lookout', 'outdoors', 'tree', 'yaba', 15.6, 16.6, null, 'Where the long bridge leaves the mainland: the lagoon, Makoko\'s stilt houses and the Island skyline.', [
      Object.assign(act('tmb_sunset', 'Watch the sunset over the lagoon and the bridge', 45, 0, 0, { fun: 12, stress: -10 }, null, { from: 17, to: 20 }), { minRules: 53 }),
      Object.assign(act('tmb_jog', 'Sunday morning jog on the bridge (cars kept off)', 60, 0, 0, { energy: -12, stress: -8 }, { fitness: 2 }, { days: [6], from: 6, to: 9 }), { minRules: 53 }),
      Object.assign(act('tmb_fish', 'Buy fresh fish from the canoes below', 30, 3000, 0, { hunger: 20, social: 4 }, null, { from: 6, to: 11 }), { minRules: 53 })
    ]],
    ['lufasi', '🌳', 'Lufasi Nature Park', 'outdoors', 'tree', 'ajah', 37.2, 24.4, null, 'A green park on the Lekki–Epe road: trails through the trees, a lake with paddle boats and picnic spots.', [
      Object.assign(act('luf_trail', 'Walk the forest trail', 90, 2000, 0, { fun: 12, stress: -14 }, { fitness: 1 }, { from: 8, to: 18 }), { minRules: 53 }),
      Object.assign(act('luf_boat', 'Paddle a boat on the lake', 45, 3000, 0, { fun: 16, energy: -6 }, null, { from: 9, to: 17 }), { minRules: 53 }),
      Object.assign(act('luf_picnic', 'A picnic with friends under the trees', 120, 6000, 0, { hunger: 30, social: 20, fun: 10 }, null, { days: [5, 6], from: 11, to: 17 }), { minRules: 53 })
    ]],
    ['jhalobia', '🎡', 'Jhalobia Recreation Park', 'outdoors', 'tree', 'ikeja', 9.0, 5.0, null, 'A garden park in Ikeja GRA: lawns, a small lake, gazebos, and photographers busy every weekend.', [
      Object.assign(act('jha_photo', 'A photoshoot in the gardens', 60, 8000, 0, { fun: 12, social: 6 }, { charisma: 1 }, { days: [5, 6], from: 9, to: 18 }), { minRules: 53 }),
      Object.assign(act('jha_relax', 'Relax by the lake', 60, 1500, 0, { stress: -12, fun: 6 }, null, { from: 8, to: 19 }), { minRules: 53 }),
      Object.assign(act('jha_party', 'Go to a garden birthday party', 180, 5000, 0, { fun: 22, social: 18, hunger: 20 }, null, { days: [5], from: 14, to: 21 }), { minRules: 53 })
    ]],
    // More London: the big shops of the West End and Knightsbridge, Oxford Circus, Shoreditch and Liverpool Street.
    ['ldn_oxcircus', '🚇', 'Oxford Circus', 'outdoors', 'dome', 'ldn_oxford', 16.4, 7.2, 'oxcircus', 'The busiest crossing in London: the diagonal zebra, the Tube entrances, red buses and shoppers everywhere.', [
      act('oxc_cross', 'Cross the famous diagonal crossing', 15, 0, 0, { fun: 6 }, null, { from: 7, to: 23 }),
      act('oxc_lights', 'See the Christmas lights on Regent Street', 45, 0, 0, { fun: 16, stress: -4 }, null, { months: [10, 11], from: 16, to: 23 }),
      act('oxc_regent', 'Window-shop down Regent Street', 60, 0, 0, { fun: 10 }, null, { from: 10, to: 21 }),
      Object.assign(act('oxc_flyers', 'Hand out flyers for a West End show (a day rate)', 240, 0, 2800, { energy: -12, social: 6 }, null, { from: 11, to: 19 }), { minRules: 26, permitted: true })
    ]],
    ['ldn_selfridges', '🛍️', 'Selfridges', 'outdoors', 'dome', 'ldn_oxford', 15.0, 7.8, 'selfridges', 'The great department store on Oxford Street: stone columns, the clock over the door and the yellow bags.', [
      act('sfr_beauty', 'Try perfumes in the beauty hall', 30, 0, 0, { fun: 8, hygiene: 6 }, null, { from: 10, to: 22 }),
      act('sfr_food', 'Lunch in the food hall', 45, gbp(28), 0, { hunger: 40, fun: 8 }, null, { from: 10, to: 21 }),
      act('sfr_bag', 'Buy something just for the yellow bag', 60, gbp(120), 0, { fun: 22, social: 6 }, null, { from: 10, to: 22 }),
      act('sfr_windows', 'See the window displays', 15, 0, 0, { fun: 8 }, null, { from: 7, to: 23 })
    ]],
    ['ldn_harrods', '👜', 'Harrods', 'outdoors', 'dome', 'ldn_westminster', 15.4, 12.2, 'harrods', 'Knightsbridge: the terracotta store lit up at night, green awnings, doormen and the food halls.', [
      act('hrd_food', 'Walk the food halls (and buy one cake)', 45, gbp(18), 0, { hunger: 20, fun: 12 }, null, { from: 10, to: 21 }),
      act('hrd_tea', 'Afternoon tea upstairs', 90, gbp(75), 0, { hunger: 30, fun: 20, social: 8 }, null, { from: 12, to: 18 }),
      act('hrd_bag', 'Buy a designer handbag', 30, gbp(1800), 0, { fun: 30, social: 10 }, null, { from: 10, to: 21 }),
      act('hrd_lights', 'See the store lit up at night', 15, 0, 0, { fun: 10 }, null, { from: 18, to: 24 })
    ]],
    ['ldn_shoreditch', '🎨', 'Shoreditch', 'outdoors', 'dome', 'ldn_tower', 24.2, 8.6, 'shoreditch', 'Street art on every wall, Brick Lane curry and bagels, shipping-container shops and the tech crowd.', [
      act('shd_art', 'Street-art walk round Brick Lane', 90, 0, 0, { fun: 18, stress: -6 }, { charisma: 1 }, { from: 9, to: 20 }),
      act('shd_bagel', 'A salt-beef bagel on Brick Lane (open all night)', 15, gbp(8), 0, { hunger: 30 }, null, { from: 0, to: 24 }),
      act('shd_curry', 'Curry on Brick Lane', 60, gbp(20), 0, { hunger: 44, social: 6 }, null, { from: 12, to: 24 }),
      act('shd_box', 'Drinks and music at the container market', 120, gbp(25), 0, { fun: 24, social: 14 }, null, { from: 17, to: 24 }),
      Object.assign(act('shd_cowork', 'A freelance coding day in a co-working space', 360, gbp(25), 3000, { energy: -14 }, { tech: 2 }, { days: [0, 1, 2, 3, 4], from: 9, to: 19 }), { minRules: 26, permitted: true })
    ]],
    ['ldn_livst', '🚉', 'Liverpool Street station', 'outdoors', 'dome', 'ldn_tower', 23.4, 10.2, 'livst', 'The big Victorian station: iron and glass roof, the departure board, the Elizabeth line and the City office crowds.', [
      act('lvs_board', 'Watch the departure board and the rush hour', 15, 0, 0, { fun: 4 }, null, { from: 6, to: 23 }),
      act('lvs_coffee', 'Coffee and a croissant on the concourse', 15, gbp(6), 0, { hunger: 12, energy: 6 }, null, { from: 5, to: 23 }),
      act('lvs_city', 'Walk through the City: the Gherkin and the towers', 60, 0, 0, { fun: 12 }, null, { from: 7, to: 21 }),
      Object.assign(act('lvs_shift', 'A shift at a station coffee kiosk', 240, 0, 2600, { energy: -12 }, null, { from: 6, to: 20 }), { minRules: 26, permitted: true })
    ]],
    // Rules 54: more London and Accra.
    ['ldn_trafalgar', '🦁', 'Trafalgar Square', 'outdoors', 'dome', 'ldn_westminster', 18.6, 10.6, 'trafalgar', 'Nelson\'s Column, the four bronze lions, the fountains and the National Gallery steps.', [
      Object.assign(act('trf_lions', 'Sit by the bronze lions and watch London go by', 30, 0, 0, { fun: 8, stress: -6 }, null, { from: 7, to: 23 }), { minRules: 54 }),
      Object.assign(act('trf_gallery', 'See the paintings in the National Gallery (free)', 120, 0, 0, { fun: 14, stress: -8 }, { charisma: 1 }, { from: 10, to: 18 }), { minRules: 54 }),
      Object.assign(act('trf_tree', 'See the Christmas tree and the carol singers', 45, 0, 0, { fun: 16, social: 6 }, null, { months: [11], from: 16, to: 22 }), { minRules: 54 }),
      Object.assign(act('trf_busker', 'Watch the street performers on the steps', 30, gbp(2), 0, { fun: 10 }, null, { from: 11, to: 21 }), { minRules: 54 })
    ]],
    ['ldn_stpauls', '⛪', 'St Paul\'s Cathedral', 'outdoors', 'dome', 'ldn_tower', 22.4, 12.4, 'stpauls', 'The great dome over the City: the Whispering Gallery, the Golden Gallery high above, and evensong at five.', [
      Object.assign(act('stp_climb', 'Climb to the Golden Gallery (528 steps)', 90, gbp(25), 0, { fun: 18, energy: -12 }, { fitness: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 16 }), { minRules: 54 }),
      Object.assign(act('stp_whisper', 'Try the Whispering Gallery with a friend', 30, gbp(25), 0, { fun: 14, social: 8 }, null, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 16 }), { minRules: 54 }),
      Object.assign(act('stp_evensong', 'Sit in for evensong (free)', 60, 0, 0, { stress: -16, fun: 6 }, null, { from: 17, to: 18 }), { minRules: 54 })
    ]],
    ['ldn_borough', '🧀', 'Borough Market', 'food', 'basket', 'ldn_southbank', 20.0, 17.4, null, 'London\'s old food market under the railway arches: cheese, bread, oysters and steaming paella pans.', [
      Object.assign(act('bor_lunch', 'Graze the stalls for lunch', 60, gbp(15), 0, { hunger: 42, fun: 10 }, null, { days: [1, 2, 3, 4, 5, 6], from: 10, to: 17 }), { minRules: 54 }),
      Object.assign(act('bor_shop', 'Buy bread, cheese and fruit for the week', 45, gbp(30), 0, { hunger: 30 }, { cooking: 1 }, { days: [1, 2, 3, 4, 5, 6], from: 10, to: 17 }), { minRules: 54 }),
      Object.assign(act('bor_coffee', 'A flat white under the arches', 15, gbp(4), 0, { energy: 8, fun: 4 }, null, { from: 8, to: 17 }), { minRules: 54 })
    ]],
    ['acc_osucastle', '🏰', 'Osu Castle (Christiansborg)', 'culture', 'frame', 'acc_osu', 16.6, 19.6, 'castle', 'The white castle on the shore at Osu: built for the slave trade, later the seat of government, now a museum.', [
      Object.assign(act('osc_tour', 'A guided tour of the castle and its history', 90, 3000, 0, { fun: 6, stress: 4 }, { charisma: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 16 }), { minRules: 54 }),
      Object.assign(act('osc_shore', 'Walk the shore below the castle walls', 30, 0, 0, { stress: -8, fun: 6 }, null, { from: 7, to: 18 }), { minRules: 54 }),
      Object.assign(act('osc_drums', 'Watch the drummers and dancers on the Osu shore', 45, 0, 0, { fun: 12, social: 6 }, null, { days: [5, 6], from: 15, to: 19 }), { minRules: 54 })
    ]],
    ['acc_artscentre', '🪘', 'Arts Centre crafts market', 'food', 'basket', 'acc_jamestown', 8.8, 20.4, null, 'Kente, carved stools, drums and paintings in a maze of stalls behind the high street. Haggle with a smile.', [
      Object.assign(act('art_kente', 'Buy a strip of kente from a weaver', 45, 12000, 0, { fun: 14 }, { craft: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 18 }), { minRules: 54 }),
      Object.assign(act('art_drum', 'Try a djembe lesson at a drum stall', 60, 3000, 0, { fun: 18, social: 8 }, { music: 1 }, { days: [0, 1, 2, 3, 4, 5], from: 10, to: 17 }), { minRules: 54 }),
      Object.assign(act('art_browse', 'Browse the carvings and paintings', 45, 0, 0, { fun: 10 }, null, { days: [0, 1, 2, 3, 4, 5], from: 9, to: 18 }), { minRules: 54 })
    ]],
    ['acc_botanic', '🌿', 'Legon Botanical Gardens', 'outdoors', 'frame', 'acc_legon', 22.6, 3.6, null, 'Shady trails under huge trees by the university: a canopy walk, a stream and picnic lawns.', [
      Object.assign(act('bot_canopy', 'Do the canopy walk in the trees', 60, 4000, 0, { fun: 18, stress: -8 }, { fitness: 1 }, { from: 8, to: 17 }), { minRules: 54 }),
      Object.assign(act('bot_walk', 'Walk the shady trails', 60, 1000, 0, { stress: -14, fun: 6 }, null, { from: 7, to: 18 }), { minRules: 54 }),
      Object.assign(act('bot_picnic', 'A picnic on the lawns', 120, 5000, 0, { hunger: 26, social: 16, fun: 10 }, null, { days: [5, 6], from: 11, to: 17 }), { minRules: 54 })
    ]],
    // Rules 55: more Dubai and Cape Town.
    ['dxb_motf', '⭕', 'Museum of the Future', 'outdoors', 'dome', 'dxb_downtown', 18.6, 14.6, 'motf', 'A silver ring of a building wrapped in Arabic calligraphy, with the future of cities, space and health inside.', [
      Object.assign(act('mof_visit', 'Tour the museum\'s floors of the future', 120, aed(149), 0, { fun: 24, stress: -4 }, { tech: 1 }, { from: 10, to: 21 }), { minRules: 55 }),
      Object.assign(act('mof_photo', 'Photograph the calligraphy on the ring at night', 30, 0, 0, { fun: 10 }, null, { from: 18, to: 24 }), { minRules: 55 }),
      Object.assign(act('mof_garden', 'Walk the green hill round the base', 30, 0, 0, { stress: -6, fun: 4 }, null, { from: 7, to: 23 }), { minRules: 55 })
    ]],
    ['dxb_fahidi', '🕌', 'Al Fahidi old quarter', 'outdoors', 'dome', 'dxb_creek', 21.2, 6.2, 'fahidi', 'Old Dubai by the creek: sand-coloured houses, wind towers, quiet lanes, small museums and cafés.', [
      Object.assign(act('fah_walk', 'Wander the lanes under the wind towers', 60, 0, 0, { fun: 12, stress: -10 }, null, { from: 8, to: 22 }), { minRules: 55 }),
      Object.assign(act('fah_coffee', 'Arabic coffee and dates in a courtyard café', 30, aed(25), 0, { hunger: 12, fun: 8 }, null, { from: 9, to: 22 }), { minRules: 55 }),
      Object.assign(act('fah_museum', 'Visit the old fort museum', 60, aed(3), 0, { fun: 10 }, { charisma: 1 }, { days: [0, 1, 2, 3, 5, 6], from: 9, to: 20 }), { minRules: 55 })
    ]],
    ['ctn_goodhope', '🏰', 'Castle of Good Hope', 'culture', 'frame', 'ctn_citybowl', 18.2, 6.6, 'castle', 'The old five-pointed stone fort in the city centre, the oldest building in South Africa. Its museum tells the hard history too.', [
      Object.assign(act('cgh_tour', 'A guided tour of the castle and its museum', 90, zar(50), 0, { fun: 8, stress: 4 }, { charisma: 1 }, { from: 9, to: 16 }), { minRules: 55 }),
      Object.assign(act('cgh_guard', 'Watch the changing of the guard and the key ceremony', 30, 0, 0, { fun: 12 }, null, { days: [0, 1, 2, 3, 4], from: 10, to: 12 }), { minRules: 55 }),
      Object.assign(act('cgh_walls', 'Walk the walls and the bastions', 45, zar(50), 0, { fun: 8, stress: -6 }, null, { from: 9, to: 16 }), { minRules: 55 })
    ]],
    ['ctn_signal', '🌅', 'Signal Hill lookout', 'outdoors', 'frame', 'ctn_bokaap', 10.8, 6.2, null, 'The low hill above the city: sunset over the sea, picnics on the grass and the noon gun.', [
      Object.assign(act('sig_sunset', 'Watch the sunset over the Atlantic', 60, 0, 0, { fun: 16, stress: -12 }, null, { from: 17, to: 21 }), { minRules: 55 }),
      Object.assign(act('sig_gun', 'Hear the noon gun fire', 30, 0, 0, { fun: 8 }, null, { days: [0, 1, 2, 3, 4, 5], from: 11, to: 13 }), { minRules: 55 }),
      Object.assign(act('sig_picnic', 'A picnic on the hill with friends', 120, zar(120), 0, { hunger: 24, social: 16, fun: 10 }, null, { from: 15, to: 21 }), { minRules: 55 })
    ]],
    ['ctn_greenpoint', '🏟️', 'Green Point Park', 'outdoors', 'frame', 'ctn_waterfront', 12.8, 3.8, null, 'A big urban park beside the stadium: a lake, a biodiversity garden, outdoor gyms and kids\' play areas.', [
      Object.assign(act('gpp_run', 'Run round the lake and the stadium', 45, 0, 0, { energy: -10, stress: -10 }, { fitness: 1 }, { from: 6, to: 20 }), { minRules: 55 }),
      Object.assign(act('gpp_garden', 'Walk the biodiversity garden', 45, 0, 0, { fun: 8, stress: -8 }, null, { from: 7, to: 19 }), { minRules: 55 }),
      Object.assign(act('gpp_braai', 'A weekend braai with friends on the lawns', 150, zar(200), 0, { hunger: 36, social: 20, fun: 12 }, null, { days: [5, 6], from: 11, to: 19 }), { minRules: 55 })
    ]]
  ].forEach(function (q) {
    var p = { id: q[0], icon: q[1], name: q[2], type: q[3], glyph: q[4], district: q[5], x: q[6], y: q[7], acts: [], civic: q[8] || (/^ph_/.test(q[5]) ? 'ph' : /^abj_/.test(q[5]) ? 'abuja' : /^acc_/.test(q[5]) ? 'accra' : /^kum_/.test(q[5]) ? 'kumasi' : /^cc_/.test(q[5]) ? 'capecoast' : /^ldn_/.test(q[5]) ? 'london' : /^dxb_/.test(q[5]) ? 'dubai' : /^ctn_/.test(q[5]) ? 'capetown' : 'lagos'), text: q[9] };
    if (q[8]) p.inside = q[8];
    CIVIC_PLACES.push(p);
    if (typeof q[10] === 'string') CAMPUS_CLONES.push([q[0], q[10]]); else CIVIC_ACTS[q[0]] = q[10];
  });
  // Rules 30: what a grown child does at 18, and a chief's duties (cost in naira before inflation; mins on the 15-minute grid).
  var KID_FUTURES = { uni: { fee: 120000 }, trade: { fee: 150000 } };
  var CHIEF_DUTIES = {
    dispute: { name: 'Settling a land dispute', text: 'Two families are fighting over a plot. The elders want you to sit with them and settle it.', yes: 'Sit with the elders', sub: 'Half a day; respect and calm', cost: 0, mins: 240, fx: { social: 15, stress: 6, energy: -10 }, done: 'You listened for hours, split the plot fairly and shared kola. Both families went home quiet.' },
    donate: { name: 'Community project donation', text: 'The community is building a borehole and a new classroom block. They hope their chief will lead the giving.', yes: 'Lead the giving', sub: 'Respect; a small chance of a street named after you', cost: 60000, mins: 60, fx: { social: 12, fun: 6 }, done: 'Your name went at the top of the donors\' board.' },
    festival: { name: 'Opening the town festival', text: 'The town festival needs a chief to open it: a speech, the first dance and a lot of hands to shake.', yes: 'Open the festival', sub: 'A long day of dancing and greetings', cost: 0, mins: 360, fx: { fun: 18, social: 20, energy: -20 }, done: 'You danced in with the drummers and the whole town followed.' }
  };
  // Rules 21: the daily goals (three a day; the first is always 'do 3 activities') and the reward for all three.
  var DAILY_GOALS = [
    { k: 'acts', n: 3, icon: '✅', label: 'Do 3 activities' },
    { k: 'eat', n: 1, icon: '🍲', label: 'Eat out somewhere' },
    { k: 'gig', n: 1, icon: '💼', label: 'Do one small gig' },
    { k: 'social', n: 1, icon: '🗣️', label: 'Do something social' },
    { k: 'travel', n: 1, icon: '🚌', label: 'Take a ride across town' },
    { k: 'sight', n: 1, icon: '📸', label: 'See a sight' },
    { k: 'newplace', n: 1, icon: '📍', label: 'Do an activity at one of the new places' },
    { k: 'shop', n: 1, icon: '🏪', label: 'Check in on your shops' }
  ], GOAL_REWARD = 5000;
  // Rules 35: festivals through the year, each with a countdown, a programme day by day, tickets and a volunteer gig.
  // month: 0 = January; start: the day of that month (a month is 4 weeks); days: how many days it runs.
  // All names, troupes and acts are made up for the game.
  var YEAR_FESTS = [
    { id: 'carnival', name: 'Eko Carnival', icon: '🎭', place: 'tbs', district: 'island', month: 3, start: 7, days: 4, countdown: 10, from: 10, to: 18, color: '#e84393',
      blurb: 'Easter on the Island: costume troupes, brass bands and dancers parade round Tafawa Balewa Square.',
      programme: [
        { theme: 'Opening parade', head: 'The Marina Masquerade Troupe', support: ['Ebute Brass Band'] },
        { theme: 'Heritage day', head: 'The Old Lagos Costume Guild', support: ['Isale Eko drummers', 'Brazilian Quarter dancers'] },
        { theme: 'Carnival of colours', head: 'Feathers of Eko', support: ['Lagoon Samba Collective'] },
        { theme: 'Grand finale: the troupes compete', head: 'All twelve troupes', support: ['the judges picking the champion troupe'] }
      ],
      tickets: [
        { key: 'seat', label: 'Grandstand seat', cost: 4000, fx: { fun: 40, social: 20, stress: -8 } },
        { key: 'troupe', label: 'March with a troupe in costume', cost: 12000, fx: { fun: 55, social: 30, energy: -20 }, xp: { fitness: 1, charisma: 1 } }
      ],
      gig: { label: 'Volunteer as a carnival marshal', earn: 2500, mins: 240, fx: { energy: -16, social: 6 }, xp: { charisma: 1 } } },
    { id: 'foodfest', name: 'Chop Life Food Festival', icon: '🍲', place: 'freedom', district: 'island', month: 6, start: 14, days: 7, countdown: 10, from: 12, to: 21, color: '#e67e22',
      blurb: 'A week of Nigerian food at Freedom Park: a different dish every day, cooks from every state, and long tables in the courtyard.',
      programme: [
        { theme: 'Jollof wars', head: 'Twelve pots, one winner', support: ['Mama Titi\'s party jollof', 'Chef Kunle\'s smoky pot'] },
        { theme: 'Suya night', head: 'Mallam Garba\'s grill', support: ['kilishi and yaji tasting'] },
        { theme: 'Soups of the nation', head: 'Egusi, banga, afang and edikang ikong', support: ['Aunty Ekaette\'s kitchen'] },
        { theme: 'Amala and ewedu day', head: 'The Abule Egba amala queens', support: ['gbegiri on the side'] },
        { theme: 'Seafood by the lagoon', head: 'Fisherman\'s pepper soup', support: ['grilled croaker and prawns'] },
        { theme: 'Small chops and desserts', head: 'Puff-puff, chin chin and zobo', support: ['the cake ladies of Surulere'] },
        { theme: 'Final day: cook-off champions', head: 'The best cooks of the week', support: ['the people\'s vote'] }
      ],
      tickets: [
        { key: 'pass', label: 'Day pass with tasting plates', cost: 6000, mins: 120, fx: { hunger: 70, fun: 30, social: 18 } }
      ],
      gig: { label: 'Help in the festival kitchens', earn: 2500, mins: 240, fx: { energy: -16, hygiene: -6, social: 4 }, xp: { craft: 1 } } },
    { id: 'indep', name: 'Eko Independence Jam', icon: '🇳🇬', place: 'tbs', district: 'island', month: 9, start: 4, days: 3, countdown: 10, from: 18, to: 24, color: '#008751',
      blurb: 'Independence weekend at Tafawa Balewa Square: three nights of music under the flags, ending with fireworks.',
      programme: [
        { theme: 'Highlife and juju night', head: 'The Independence Highlife Orchestra', support: ['Chief Bayo and his Juju Band'] },
        { theme: 'Afrobeats night', head: 'Tobi Lagos', support: ['Lola Eko', 'DJ Tunde Wave'] },
        { theme: 'Unity night: every region on one stage', head: 'Kofi Highlife, Zara Ife and Saheed Fuji Fire', support: ['fireworks over the square at 23:00'] }
      ],
      tickets: [
        { key: 'reg', label: 'Concert ticket', cost: 15000, fx: { fun: 65, social: 40, energy: -30, hygiene: -10 } },
        { key: 'vip', label: 'VIP stand', cost: 60000, fx: { fun: 80, social: 50, energy: -30 }, xp: { charisma: 1 } }
      ],
      gig: { label: 'Usher at the Independence Jam gates', earn: 2500, mins: 240, fx: { energy: -16, social: 6 }, xp: { charisma: 1 }, from: 12, to: 18 } },
    // Rules 37: one festival in each of the other cities.
    { id: 'abjculture', rules: 37, name: 'Capital Culture Week', icon: '🪘', place: 'abj_millennium', district: 'abj_maitama', month: 10, start: 7, days: 5, countdown: 10, from: 15, to: 22, color: '#1f7a4d',
      blurb: 'Five evenings in Millennium Park: dance troupes from every zone, a craft market under the trees and a closing concert.',
      programme: [
        { theme: 'Opening: the zones arrive', head: 'Troupes from the six zones', support: ['the Capital Brass Band'] },
        { theme: 'Northern night', head: 'The Sahel Horsemen and kalangu drummers', support: ['a durbar-style parade on the lawn'] },
        { theme: 'Southern night', head: 'The Delta Ekpe Dancers', support: ['Atilogwu acrobats from the East'] },
        { theme: 'Craft and fashion evening', head: 'Weavers, beaders and tailors of the craft village', support: ['an aso-oke runway at sunset'] },
        { theme: 'Closing concert', head: 'The Capital All-Stars', support: ['fireworks over the park'] }
      ],
      tickets: [
        { key: 'eve', label: 'Evening pass', cost: 5000, fx: { fun: 45, social: 25, stress: -8 } },
        { key: 'vip', label: 'Front lawn seat with dinner', cost: 25000, mins: 240, fx: { fun: 55, social: 30, hunger: 50 }, xp: { charisma: 1 } }
      ],
      gig: { label: 'Steward at Capital Culture Week', earn: 2500, mins: 240, fx: { energy: -16, social: 6 }, xp: { charisma: 1 }, from: 11, to: 16 } },
    { id: 'phregatta', rules: 37, name: 'Garden City Boat Regatta', icon: '🛶', place: 'ph_waterfront', district: 'ph_borokiri', month: 1, start: 14, days: 3, countdown: 10, from: 10, to: 18, color: '#0e6b8a',
      blurb: 'Three days on the water at the Port Harcourt waterfront: decorated war canoes, paddle races and masquerades dancing on boats.',
      programme: [
        { theme: 'Canoe parade', head: 'Forty decorated war canoes', support: ['the Bonny Brass Band'] },
        { theme: 'Paddle races', head: 'The creek communities race for the cup', support: ['owu masquerades on the boats'] },
        { theme: 'Final day: the champions\' sail-past', head: 'The winning crews', support: ['fish pepper soup on the quay'] }
      ],
      tickets: [
        { key: 'quay', label: 'A spot on the quay', cost: 3000, fx: { fun: 40, social: 20, stress: -8 } },
        { key: 'boat', label: 'Ride along in a support boat', cost: 15000, fx: { fun: 60, social: 25, energy: -10 }, xp: { fitness: 1 } }
      ],
      gig: { label: 'Help the race marshals on the quay', earn: 2500, mins: 240, fx: { energy: -16, social: 4 }, xp: { fitness: 1 } } },
    { id: 'accart', rules: 37, name: 'Jamestown Wall Art Week', icon: '🎨', place: 'acc_lighthouse', district: 'acc_jamestown', month: 7, start: 7, days: 4, countdown: 10, from: 12, to: 22, color: '#d35400',
      blurb: 'Four days in old Jamestown: murals on every wall, painters at work, street theatre, and highlife and hiplife at night.',
      programme: [
        { theme: 'Walls day', head: 'Thirty painters start their murals', support: ['the Lighthouse Street Band'] },
        { theme: 'Street theatre', head: 'The Jamestown Players', support: ['stilt walkers and puppets'] },
        { theme: 'Fashion on the street', head: 'Young designers of Accra', support: ['a catwalk down the high street'] },
        { theme: 'Closing night: highlife and hiplife', head: 'Kwesi Bright and the Harbour Highlife Band', support: ['Ama Gold'] }
      ],
      tickets: [
        { key: 'walk', label: 'Walk the art streets', cost: 2000, fx: { fun: 35, social: 20, stress: -10 } },
        { key: 'paint', label: 'Paint a panel of a mural', cost: 8000, fx: { fun: 45, social: 15 }, xp: { craft: 1 } }
      ],
      gig: { label: 'Help the painters with scaffolds and paint', earn: 2500, mins: 240, fx: { energy: -16, hygiene: -8 }, xp: { craft: 1 } } },
    { id: 'kumkente', rules: 37, name: 'Kente and Craft Fair', icon: '🧵', place: 'kum_culture', district: 'kum_adum', month: 4, start: 7, days: 3, countdown: 10, from: 9, to: 18, color: '#b8860b',
      blurb: 'Three days at the Centre for National Culture: kente weavers from Bonwire, wood carvers, adinkra stampers and drummers.',
      programme: [
        { theme: 'Weavers\' day', head: 'The master weavers of Bonwire', support: ['looms set up in the courtyard'] },
        { theme: 'Carvers and stampers', head: 'Wood carvers and adinkra printers', support: ['a make-your-own adinkra cloth table'] },
        { theme: 'Drumming finale', head: 'The Ashanti talking drum ensemble', support: ['a kente fashion parade'] }
      ],
      tickets: [
        { key: 'fair', label: 'Fair day ticket', cost: 2500, fx: { fun: 35, social: 18, stress: -8 } },
        { key: 'class', label: 'A weaving class with a master', cost: 10000, fx: { fun: 40, stress: -10 }, xp: { craft: 2 } }
      ],
      gig: { label: 'Help on the craft stalls', earn: 2500, mins: 240, fx: { energy: -14, social: 6 }, xp: { craft: 1 } } }
  ];
  // Rules 32: Eko Detty Fest, 21 nights at Harbour Live in December, with a countdown and daily news.
  // The festival, its acts and its prices are made up for the game.
  var DETTY_FEST = { name: 'Eko Detty Fest', place: 'harbour_live', district: 'island', start: 7, nights: 21, gates: 18,
    tickets: { df_regular: { label: 'Regular ticket', cost: 20000, fx: { fun: 70, social: 45, energy: -35, hygiene: -15 } }, df_vip: { label: 'VIP ticket (front of stage, open bar)', cost: 80000, fx: { fun: 85, social: 55, energy: -35, hygiene: -10 }, xp: { charisma: 1 } }, df_table: { label: 'A table for the night (bottles and a host)', cost: 400000, fx: { fun: 95, social: 70, energy: -35, hygiene: -10 }, xp: { charisma: 3 } } } };
  var FEST_NIGHTS = [
    { theme: 'Opening night: Afrobeats', head: 'Kwesi Bright', support: ['Lola Eko', 'DJ Tunde Wave'] },
    { theme: 'Amapiano night', head: 'Log Drum Republic', support: ['Zara Ife', 'DJ Kemi'] },
    { theme: 'Street pop', head: 'Larry Street', support: ['Mushin Mafia', 'Seyi Vibes'] },
    { theme: 'Highlife and fuji', head: 'Alhaji Kola and the Fuji Band', support: ['Broad Street Highlife Band'] },
    { theme: 'Alté night', head: 'Odera Sky', support: ['Yaba Moon', 'Fola Soft'] },
    { theme: 'Gospel Sunday', head: 'The Victory Mass Choir', support: ['Pastor Nifemi', 'Praise Team Eko'] },
    { theme: 'Comedy and music', head: 'Mr Wahala', support: ['Aunty Ronke', 'The Danfo Crew'] },
    { theme: 'Ghana–Naija link-up', head: 'Kofi Highlife', support: ['Ama Gold', 'Lagoon Twins'] },
    { theme: 'R&B and slow jams', head: 'Dayo Smooth', support: ['Sade Ray', 'Adekunle Soft'] },
    { theme: 'Old school night', head: 'The Lagos Legends Reunion', support: ['DJ Baba Oldies'] },
    { theme: 'Amapiano and afro-house', head: 'Third Mainland Groove', support: ['DJ Tolu', 'Midnight Log'] },
    { theme: 'Rap night', head: 'Bars of Lagos', support: ['MC Ikorodu', 'Lady Flows'] },
    { theme: 'Afrobeats headliner', head: 'Eko Royale', support: ['Yemi Heat', 'DJ Wheelz'] },
    { theme: 'Gospel Sunday', head: 'The Island Praise Collective', support: ['Choir of 100 Voices'] },
    { theme: 'Comedy and music', head: 'Uncle Gbenga Jokes', support: ['Laugh Wahala crew'] },
    { theme: 'Women in music', head: 'Queen Adaeze', support: ['Bisola Joy', 'Nkem Gold'] },
    { theme: 'Street pop', head: 'Agege Pete', support: ['Okada Boys', 'DJ Agege'] },
    { theme: 'Afrobeats night', head: 'Tobi Lagos', support: ['Rae Rae', 'Kele Cee'] },
    { theme: 'Fuji and juju', head: 'King Juju Royale', support: ['Saheed Fuji Fire'] },
    { theme: 'The big one: all-star night', head: 'All-Star Eko Lineup', support: ['every headliner, one stage'] },
    { theme: 'Countdown to the New Year', head: 'The Countdown Show', support: ['fireworks over the lagoon at midnight'] }
  ];
  var FEST_ACTS = [
    { id: 'df_food', label: 'Eko Detty Fest food village: jollof, suya, asun and small chops', mins: 90, cost: 7000, fx: { hunger: 60, fun: 20, social: 12 }, event: true, dec: true, once: true, onceRules: 34, minRules: 32, when: { from: 12, to: 18 } },
    { id: 'df_volunteer', label: 'Volunteer at the Eko Detty Fest gates', mins: 240, earn: 2500, fx: { energy: -16, social: 6 }, xp: { charisma: 1 }, gig: true, once: true, minRules: 32, when: { from: 12, to: 18 } }
  ];
  // Rules 31: the National Theatre's programme. One show a week on a fixed rotation, the same for everyone that week.
  // All titles and companies are made up for the game.
  var THEATRE_SHOWS = [
    { id: 'palmwine_court', title: 'The Palm-Wine Court', kind: 'play', by: 'Iganmu Repertory Company', color: '#8e2b2b', blurb: 'A village elder holds court over one stolen keg of palm wine. Everybody is guilty of something.' },
    { id: 'horns_cap', title: 'Horns Under the Cap', kind: 'concert', by: 'The Surulere Horns', color: '#d4a017', blurb: 'Twelve-piece afrobeat: horns, talking drum and a two-hour groove.' },
    { id: 'bata_bodies', title: 'Bata Bodies', kind: 'dance', by: 'Iganmu Dance Troupe', color: '#2f6fd0', blurb: 'Bata drums and thirty dancers telling the story of a river.' },
    { id: 'laugh_wahala', title: 'Laugh Wahala Live', kind: 'comedy', by: 'Five stand-up comedians', color: '#e67e22', blurb: 'Danfo drivers, landlords, in-laws: nobody is safe.' },
    { id: 'ajegunle_dreams', title: 'Ajegunle Dreams', kind: 'musical', by: 'Eko Stage Musicals', color: '#8e44ad', blurb: 'Three friends, one talent show and a song for every street.' },
    { id: 'oba_market', title: 'The Oba\'s Last Market Day', kind: 'play', by: 'Lagos Theatre Guild', color: '#6b3a1f', blurb: 'An old king walks his market one last time, in disguise.' },
    { id: 'highlife_social', title: 'Highlife Sunday Social', kind: 'concert', by: 'The Broad Street Band', color: '#16a35a', blurb: 'Guitar highlife the way your grandparents danced it.' },
    { id: 'tailor_idumota', title: 'The Tailor of Idumota', kind: 'play', by: 'Yaba Players', color: '#1f5fa0', blurb: 'A tailor sews a wedding dress for the woman he loves, for another man\'s wedding.' },
    { id: 'egungun_rising', title: 'Masquerade Rising', kind: 'dance', by: 'Iganmu Heritage Company', color: '#c0392b', blurb: 'Masks, raffia and acrobats in a whirl of colour.' },
    { id: 'fuji_fire', title: 'Fuji Fire Night', kind: 'concert', by: 'Alhaji Kola and the Iganmu Fuji Band', color: '#f2b600', blurb: 'Fuji till your legs give up.' },
    { id: 'danfo_diaries', title: 'Danfo Diaries', kind: 'comedy', by: 'The Conductor Crew', color: '#f2c200', blurb: 'One bus, one route, fourteen passengers and no change.' },
    { id: 'rain_broad', title: 'Rain on Broad Street', kind: 'play', by: 'Iganmu Repertory Company', color: '#34495e', blurb: 'A banker, a hawker and a flood. One long night in the city.' },
    { id: 'wedding_year', title: 'Wedding of the Year', kind: 'musical', by: 'Eko Stage Musicals', color: '#e84393', blurb: 'Two families, one hall, too many aso-ebi colours.' },
    { id: 'lagoon_strings', title: 'Lagoon Strings', kind: 'concert', by: 'The Lagos City Orchestra', color: '#2c3e50', blurb: 'An orchestra playing Nigerian folk songs, with a choir of sixty.' },
    { id: 'atilogwu_night', title: 'Night of the Acrobats', kind: 'dance', by: 'Eastern Heritage Dancers', color: '#27ae60', blurb: 'High jumps and flips to the ogene and the flute.' },
    { id: 'third_mainland', title: 'Third Mainland Love Letters', kind: 'play', by: 'Lagos Theatre Guild', color: '#7b5cff', blurb: 'Two strangers stuck in traffic on the bridge, every morning for a year.' }
  ];
  // What a night of each kind is like: the nights it plays (0 = Monday), the hours, ticket, effects.
  var TH_KIND = {
    play:    { name: 'Play',     icon: '🎭', days: [3, 4, 5, 6], from: 18, to: 22, mins: 150, cost: 4000, fx: { fun: 35, social: 10, stress: -8 }, xp: { charisma: 1 } },
    concert: { name: 'Concert',  icon: '🎷', days: [4, 5],       from: 19, to: 23, mins: 180, cost: 8000, fx: { fun: 45, social: 14, energy: -10 } },
    dance:   { name: 'Dance',    icon: '💃', days: [5, 6],       from: 16, to: 21, mins: 120, cost: 3500, fx: { fun: 30, social: 8, stress: -10 } },
    comedy:  { name: 'Comedy',   icon: '😂', days: [4, 5],       from: 19, to: 23, mins: 120, cost: 5000, fx: { fun: 40, stress: -14 } },
    musical: { name: 'Musical',  icon: '🎶', days: [4, 5, 6],    from: 17, to: 22, mins: 180, cost: 6000, fx: { fun: 42, social: 12, stress: -6 } }
  };
  // Backstage work: once a day, small pay.
  var THEATRE_CREW = { id: 'th_crew', label: 'Work as stage crew at the National Theatre', mins: 240, earn: 2500, fx: { energy: -16, social: 4 }, xp: { craft: 1 }, gig: true, once: true, minRules: 31, when: { days: [2, 3, 4, 5, 6], from: 12, to: 20 } };
  // Rules 21: weekend events on a four-week rotation (when.wk is the week of the month), at their places.
  var EVENT_ACTS = {
    cb_marina_front: [
      { id: 'ev_cbcarnival', label: 'Christmas street carnival: the bands parade along the Marina', mins: 240, cost: 1000, fx: { fun: 32, social: 18, energy: -10 }, event: true, fest: true, minRules: 61, when: { months: [11], wk: [3], days: [4, 5, 6], from: 12, to: 20 } },
      { id: 'ev_cbcarnival_sell', label: 'Christmas street carnival: sell chilled drinks to the crowd', mins: 240, earn: 2600, fx: { energy: -14, social: 6 }, gig: true, fest: true, minRules: 61, when: { months: [11], wk: [3], days: [4, 5, 6], from: 12, to: 20 } }
    ],
    ib_mapo_hall: [
      { id: 'ev_okebadan', label: "Oke'badan festival: the procession to the hill and the drums in the streets", mins: 180, fx: { fun: 28, social: 18 }, event: true, fest: true, minRules: 59, when: { months: [2], wk: [1], days: [5], from: 10, to: 17 } },
      { id: 'ev_okebadan_sell', label: "Oke'badan festival: sell zobo and water to the crowds", mins: 180, earn: 2200, fx: { energy: -12, social: 6 }, gig: true, fest: true, minRules: 59, when: { months: [2], wk: [1], days: [5], from: 10, to: 18 } }
    ],
    en_okpara: [
      { id: 'ev_mmanwu', label: 'Mmanwu festival: the masquerades dance into Okpara Square', mins: 180, cost: 1000, fx: { fun: 30, social: 16 }, event: true, fest: true, minRules: 59, when: { months: [10], wk: [3], days: [5], from: 11, to: 18 } },
      { id: 'ev_mmanwu_sell', label: 'Mmanwu festival: sell roasted corn and ube to the crowd', mins: 180, earn: 2400, fx: { energy: -12, social: 6 }, gig: true, fest: true, minRules: 59, when: { months: [10], wk: [3], days: [5], from: 11, to: 19 } }
    ],
    cc_castle: [
      { id: 'ev_fetu', label: 'Fetu Afahye: the chiefs\' procession through town (first Saturday of September)', mins: 180, fx: { fun: 30, social: 20 }, when: { months: [8], wk: [0], days: [5], from: 9, to: 17 } },
      { id: 'ev_fetu_sell', label: 'Fetu Afahye: sell water to the crowds', mins: 180, earn: 2200, fx: { energy: -12, social: 6 }, gig: true, fest: true, when: { months: [8], wk: [0], days: [5], from: 8, to: 17 } }
    ],
    kum_manhyia_pal: [
      { id: 'ev_akwasidae', label: 'Akwasidae: the Asantehene sits in state (Sunday, week 3)', mins: 180, fx: { fun: 30, social: 20, stress: -6 }, when: { wk: [2], days: [6], from: 9, to: 15 } },
      { id: 'ev_akwasidae_drum', label: 'Akwasidae: carry water for the drummers', mins: 180, earn: 2200, fx: { energy: -12, social: 6 }, gig: true, fest: true, when: { wk: [2], days: [6], from: 8, to: 15 } }
    ],
    abj_polo: [
      { id: 'ev_polo_final', label: 'Polo final: watch from the stand (Saturday, week 1)', mins: 180, cost: 8000, fx: { fun: 30, social: 18 }, when: { wk: [0], days: [5], from: 14, to: 19 } },
      { id: 'ev_polo_usher', label: 'Polo final: usher in the stand', mins: 240, earn: 2600, fx: { energy: -12, social: 6 }, gig: true, fest: true, when: { wk: [0], days: [5], from: 12, to: 20 } }
    ],
    ph_jetty_fish: [
      { id: 'ev_regatta_watch', label: 'River regatta: watch the canoe races (Saturday, week 2)', mins: 120, cost: 2000, fx: { fun: 26, social: 14 }, when: { wk: [1], days: [5], from: 10, to: 17 } },
      { id: 'ev_regatta_paddle', label: 'River regatta: paddle in the open race', mins: 120, cost: 5000, fx: { fun: 30, energy: -18 }, xp: { fitness: 1 }, when: { wk: [1], days: [5], from: 10, to: 15 } }
    ],
    lag_night_mkt: [
      { id: 'ev_nmkt_fest', label: 'Night market special: the street-food festival (Fri–Sat, week 3)', mins: 120, cost: 7000, fx: { hunger: 40, fun: 24, social: 14 }, when: { wk: [2], days: [4, 5], from: 18, to: 24 } },
      { id: 'ev_nmkt_stall', label: 'Night market special: work a festival stall', mins: 240, earn: 2800, fx: { energy: -14, hygiene: -8 }, gig: true, fest: true, when: { wk: [2], days: [4, 5], from: 17, to: 24 } }
    ]
  };
  // Places added after the gem hunt began stay out of its pool, so old lives' gems (and their seals) replay.
  CIVIC_PLACES.forEach(function (p) { p.nogem = true; PLACES.push(p); });
  // Rules 19: the Lagoon party boat moored at the island jetties.
  ['cms', 'lagoon_cruise', 'lagoon_jetty', 'ph_bonny_pl'].forEach(function (pid) {
    var id = 'boat_' + pid;
    CIVIC_ACTS[pid] = [
      { id: id + '_party', label: 'Party cruise on the deck (two hours round the ' + (pid === 'ph_bonny_pl' ? 'river' : 'lagoon') + ')', mins: 120, cost: 15000, fx: { fun: 30, social: 20, energy: -10 }, when: { from: 16, to: 24 } },
      { id: id + '_deckbar', label: 'Chapman at the deck bar', mins: 15, cost: 3500, fx: { fun: 4, hunger: 3 }, when: { from: 12, to: 24 } },
      { id: id + '_sundeck', label: 'Lie on the sun deck', mins: 60, cost: 5000, fx: { stress: -12, fun: 5 }, when: { from: 9, to: 18 } },
      { id: id + '_helm', label: 'Stand with the captain at the helm', mins: 30, fx: { fun: 8 }, when: { from: 9, to: 20 } },
      { id: id + '_deckhand', label: 'Deckhand shift (tie up, sweep, serve)', mins: 240, earn: 2600, fx: { energy: -12, hygiene: -6 }, gig: true, fest: true, when: { from: 10, to: 22 } }
    ];
  });
  // Rules 19: UNILAG, the whole campus. Small student hustles only (once a day each), cheap food at Mama B's.
  (function () {
    var U = [
      ['tutorial', 'Evening tutorial class', 90, 2000, 0, { energy: -6 }, { tech: 1 }, { from: 17, to: 21 }],
      ['portal', 'Check results on the portal', 15, 0, 0, { stress: 4 }, null, null],
      ['tdb', 'Night reading (TDB)', 120, 0, 0, { energy: -12, stress: 3 }, { tech: 1 }, { from: 21, to: 24 }],
      ['pastq', 'Photocopy past questions', 15, 500, 0, { stress: -3 }, null, { from: 8, to: 19 }],
      ['typing', 'Type coursemates\' assignments', 120, 0, 1500, { energy: -8 }, { tech: 1 }, { from: 9, to: 22 }],
      ['tutor', 'Tutor 100L students', 120, 0, 2500, { energy: -8, social: 4 }, { charisma: 1 }, { from: 15, to: 21 }],
      ['fiveside', 'Five-a-side at the Sports Centre', 60, 0, 0, { fun: 12, energy: -14, hygiene: -10 }, { fitness: 1 }, { from: 16, to: 20 }],
      ['track', 'Jog round the track', 45, 0, 0, { energy: -10, stress: -6, hygiene: -8 }, { fitness: 1 }, { from: 6, to: 19 }],
      ['interhall', 'Inter-hall games', 180, 0, 0, { fun: 25, social: 15, energy: -15 }, null, { days: [5], from: 10, to: 18 }],
      ['yarn', 'Yarn with coursemates', 30, 0, 0, { social: 8, fun: 4 }, null, null],
      ['groupstudy', 'Group study under the tree', 90, 0, 0, { social: 5, energy: -5 }, { tech: 1 }, { from: 9, to: 19 }],
      ['sug', 'SUG campaign rally', 60, 0, 0, { fun: 8, social: 8 }, { charisma: 1 }, { from: 12, to: 19 }],
      ['whot', 'Play Whot', 30, 0, 0, { fun: 8, social: 4 }, null, null],
      ['ricebeans', 'Rice, beans and dodo at Mama B\'s', 30, 1200, 0, { hunger: 32 }, null, { from: 7, to: 13 }],
      ['spag', 'Jollof spaghetti and egg', 15, 900, 0, { hunger: 24 }, null, { from: 11, to: 21 }],
      ['akara', 'Bread and akara', 15, 500, 0, { hunger: 16 }, null, { from: 6, to: 11 }],
      ['gala', 'Pure water and gala', 15, 250, 0, { hunger: 8 }, null, null],
      ['mamab', 'Help Mama B serve the lunch rush', 180, 0, 1500, { energy: -10, hunger: 15 }, null, { from: 11, to: 15 }],
      ['nap', 'Nap on your bunk', 60, 0, 0, { energy: 18 }, null, null],
      ['hallgist', 'Late-night hall gist', 60, 0, 0, { social: 10, fun: 8, energy: -6 }, null, { from: 21, to: 24 }],
      ['bucket', 'Bucket bath in the hall', 15, 0, 0, { hygiene: 25 }, null, null],
      ['braid', 'Barb and braid in the hall', 60, 1500, 0, { hygiene: 6, fun: 4 }, null, { from: 9, to: 21 }],
      ['recharge', 'Sell recharge cards and data', 180, 0, 1800, { energy: -6, social: 4 }, null, { from: 8, to: 20 }],
      ['puffpuff', 'Fry puff-puff to sell', 150, 1500, 2800, { energy: -10, hygiene: -6 }, null, { from: 7, to: 18 }],
      ['sunset', 'Watch the lagoon at sunset', 30, 0, 0, { stress: -8, fun: 4 }, null, { from: 17, to: 20 }],
      ['date', 'Lagoon front date', 60, 2000, 0, { fun: 10, social: 10, stress: -5 }, null, { from: 16, to: 21 }],
      ['shoot', 'Lagoon front photoshoot', 45, 3000, 0, { fun: 8, social: 4 }, null, { from: 9, to: 18 }]
    ];
    CIVIC_ACTS.unilag = U.map(function (u) { var a = { id: 'uni_' + u[0], label: u[1], mins: u[2], fx: u[5] }; if (u[3]) a.cost = u[3]; if (u[4]) { a.earn = u[4]; a.gig = true; a.fest = true; } if (u[6]) a.xp = u[6]; if (u[7]) a.when = u[7]; return a; });
    // and the University of Port Harcourt, the same campus life under its own ids (Mama Ngozi runs the buka there).
    CIVIC_ACTS.ph_uniport = cloneActs(CIVIC_ACTS.unilag, 'uni_', 'uniport_').map(function (a) { a.label = a.label.replace(/Mama B/g, 'Mama Ngozi').replace(/Lagoon front/g, 'Riverside').replace(/lagoon/g, 'river'); return a; });
    // and the Abuja campuses (Mama Hauwa's buka; lawns and hills where Lagos has the lagoon).
    CAMPUS_CLONES.forEach(function (c) { var ph = /^ph_/.test(c[0]), acc = /^acc_/.test(c[0]), kum = /^kum_/.test(c[0]), cc = /^cc_/.test(c[0]), ib = /^ib_/.test(c[0]), en = /^en_/.test(c[0]), cbq = /^cb_/.test(c[0]), lag = /^lag_/.test(c[0]), mama = c[0] === 'lag_lasu' ? 'Mama Toyin' : 'Mama Kemi'; CIVIC_ACTS[c[0]] = cloneActs(CIVIC_ACTS.unilag, 'uni_', c[1]).map(function (a) { a.label = cbq ? a.label.replace(/Mama B's/g, 'Mma Affiong\'s kitchen').replace(/Mama B/g, 'Mma Affiong').replace(/Lagoon front/g, 'Campus gate').replace(/the lagoon/g, 'the river').replace(/lagoon/g, 'river') : ib ? a.label.replace(/Mama B's/g, 'Iya Basira\'s buka').replace(/Mama B/g, 'Iya Basira').replace(/Lagoon front/g, 'Zoo gate').replace(/the lagoon/g, 'the Awba dam').replace(/lagoon/g, 'dam') : en ? a.label.replace(/Mama B's/g, 'Nne Ada\'s kitchen').replace(/Mama B/g, 'Nne Ada').replace(/Lagoon front/g, 'Lion statue lawn').replace(/the lagoon/g, 'the hills').replace(/lagoon/g, 'lawn') : cc ? a.label.replace(/Mama B's/g, 'Auntie Efua\'s chop bar').replace(/Mama B/g, 'Auntie Efua').replace(/Lagoon front/g, 'Beach front').replace(/the lagoon/g, 'the sea').replace(/lagoon/g, 'sea') : kum ? a.label.replace(/Mama B's/g, 'Auntie Abena\'s chop bar').replace(/Mama B/g, 'Auntie Abena').replace(/Lagoon front/g, 'Great Hall lawn').replace(/the lagoon/g, 'the lawns').replace(/lagoon/g, 'lawn') : acc ? a.label.replace(/Mama B's/g, 'Auntie Akos\'s chop bar').replace(/Mama B/g, 'Auntie Akos').replace(/Lagoon front/g, 'Legon hill').replace(/the lagoon/g, 'the hill').replace(/lagoon/g, 'hill') : lag ? a.label.replace(/Mama B/g, mama).replace(/Lagoon front/g, 'Campus field').replace(/the lagoon/g, 'the campus').replace(/lagoon/g, 'campus') : ph ? a.label.replace(/Mama B/g, 'Mama Ibiere').replace(/Lagoon front/g, 'Riverside').replace(/lagoon/g, 'river') : a.label.replace(/Mama B/g, 'Mama Hauwa').replace(/Lagoon front/g, 'Campus lawn').replace(/the lagoon/g, 'the hills').replace(/lagoon/g, 'lawn'); return a; }); });
  })();
  // Rules 19: Lekki Conservation Centre, close up.
  CIVIC_ACTS.lcc = [
    { id: 'lcc_trail', label: 'Walk the nature trail through the mangroves', mins: 60, cost: 1000, fx: { stress: -10, energy: -6, fun: 6 }, xp: { fitness: 1 }, when: { from: 8, to: 17 } },
    { id: 'lcc_treehouse', label: 'Climb up to the tree house', mins: 30, fx: { fun: 8, energy: -4 }, when: { from: 8, to: 17 } },
    { id: 'lcc_monkeys', label: 'Watch the monkeys in the canopy', mins: 30, fx: { fun: 7, stress: -5 }, when: { from: 7, to: 18 } },
    { id: 'lcc_picnic', label: 'Picnic on the lawn (jollof in a cooler)', mins: 60, cost: 4500, fx: { hunger: 30, social: 8, fun: 6 }, when: { from: 9, to: 17 } },
    { id: 'lcc_guide', label: 'Guide a school group round the trail', mins: 180, earn: 2200, fx: { energy: -10, social: 5 }, xp: { charisma: 1 }, gig: true, fest: true, when: { from: 9, to: 15 } }
  ];
  // Rules 19, inside the clubs: the bar, bottle service, a VIP booth, raining money, and shutting the club down
  // (the whole night on you, once a week). All spending: none of it pays, and the bills are Island bills.
  ['clubs', 'quilox', 'vi_strip', 'lekki_lounges', 'club_tidewater', 'lounge', 'abj_wuse2', 'ph_garden'].forEach(function (pid) {
    var id = 'club_' + pid;
    CIVIC_ACTS[pid] = [
      { id: id + '_cocktail', label: 'Cocktail at the bar', mins: 15, cost: 7000, fx: { fun: 6, hunger: 2 }, when: { from: 18, to: 24 } },
      { id: id + '_bottle', label: 'Order a bottle of champagne (sparklers and the parade)', mins: 60, cost: 180000, fx: { fun: 25, social: 20 }, special: 'bottle', when: { from: 21, to: 24 } },
      { id: id + '_vip', label: 'Book a VIP booth for the night', mins: 180, cost: 450000, fx: { fun: 35, social: 30, energy: -20 }, special: 'vip', when: { from: 21, to: 24 } },
      { id: id + '_rain', label: 'Make it rain on the dance floor (₦50k in new notes)', mins: 30, cost: 50000, fx: { fun: 20, social: 15 }, special: 'rain', when: { from: 21, to: 24 } },
      { id: id + '_shutdown', label: 'Shut down the club: the whole night on you', mins: 240, cost: 25000000, fx: { fun: 80, social: 80, energy: -40, hygiene: -15 }, xp: { charisma: 3 }, special: 'shutdown', when: { from: 22, to: 24 } }
    ];
  });
  var HUNTS = [
    { id: 'blaze', title: 'BLAZE!', artist: 'Kayode Blaze', color: '#d0453a', style: 'afro', pieces: [
      { ch: 'B', place: 'balogun', riddle: 'Where the whole Island haggles over every yard of ankara and lace. The first letter is folded in the fabric.' },
      { ch: 'L', place: 'link_bridge', riddle: 'A bridge that links two rich shores across the lagoon. Walk out to the middle when the sun goes down.' },
      { ch: 'A', place: 'theatre', riddle: 'A concrete general\'s cap in Iganmu, where plays and dancers have met since the festival of \'77.' },
      { ch: 'Z', place: 'ojuelegba_park', riddle: 'The park where conductors shout the loudest and every danfo is full in a minute. Zigzag in.' },
      { ch: 'E', place: 'eko_atlantic_city', riddle: 'A new city standing on sand taken back from the sea. The last letter waits on the boulevard.' }
    ] },
    { id: 'solar', title: 'SOLAR', artist: 'Amara Sol', color: '#f2a516', style: 'highlife', pieces: [
      { ch: 'S', place: 'stadium', riddle: 'The old national arena in Surulere, where the whole country once held its breath for a penalty.' },
      { ch: 'O', place: 'owambe_hall', riddle: 'Saturday jollof, aso-ebi and naira raining on the dance floor. The O is spinning in the spray.' },
      { ch: 'L', place: 'freedom', riddle: 'Once a colonial prison, now a garden of music and poetry on the Island.' },
      { ch: 'A', place: 'crafts', riddle: 'Carvings, beads and paintings piled high in Lekki. Look among the masks.' },
      { ch: 'R', place: 'tbs', riddle: 'The square where the flag went up in 1960 and the parades still march.' }
    ] },
    { id: 'tides', title: 'TIDES', artist: 'DJ Tidewave', color: '#2f8fd0', style: 'afro', pieces: [
      { ch: 'T', place: 'tejuosho', riddle: 'Yaba\'s market that was rebuilt in the sky: shoes, fabrics and phone cases on many floors.' },
      { ch: 'I', place: 'ikoyi_park', riddle: 'A green, quiet corner where Ikoyi takes a slow walk under the trees.' },
      { ch: 'D', place: 'palms', riddle: 'The big Lekki mall where December shopping starts and the cinema never sleeps.' },
      { ch: 'E', place: 'eleko', riddle: 'A beach far east past Ajah, where the road ends and the Atlantic begins.' },
      { ch: 'S', place: 'worship', riddle: 'A cathedral and a central mosque standing side by side on the Island.' }
    ] }
  ];
  // Festivals and big days (rules 18), keyed by place: they show at that place, and only in their month.
  // when.wk is the week of the (4-week) month, 0–3. Paid work here is small, once a day, and the prizes are capped.
  var FESTIVALS = {
    worship: [
      { id: 'fest_xmas_carols', label: 'Christmas carol night at the cathedral', mins: 120, fx: { fun: 12, social: 10, stress: -8 }, event: true, dec: true, fest: true, when: { months: [11], wk: [3], from: 18, to: 22 } },
      { id: 'fest_eid_prayer', label: 'Eid prayers at the praying ground (Sallah)', mins: 120, fx: { social: 12, stress: -10, fun: 4 }, event: true, fest: true, when: { months: [3], wk: [1], days: [5, 6], from: 7, to: 11 } }
    ],
    ikeja_mall: [
      { id: 'fest_xmas_santa', label: 'Play Father Christmas at the mall grotto', mins: 240, earn: 3000, fx: { energy: -14, fun: 4 }, xp: { charisma: 1 }, req: { charisma: 1 }, gig: true, fest: true, when: { months: [11], wk: [2, 3], from: 10, to: 18 } }
    ],
    palms: [
      { id: 'fest_xmas_shop', label: 'Christmas shopping for the family', mins: 90, cost: 15000, fx: { social: 15, fun: 6, stress: 3 }, dec: true, fest: true, when: { months: [11], from: 10, to: 21 } }
    ],
    oshodi_market: [
      { id: 'fest_xmas_rice', label: 'Buy a live chicken and the Christmas rice things', mins: 120, cost: 12000, fx: { hunger: 40, social: 20, fun: 10 }, dec: true, fest: true, when: { months: [11], wk: [3], from: 7, to: 19 } },
      { id: 'fest_eid_ram', label: 'Help at the Sallah ram market', mins: 240, earn: 2500, fx: { energy: -20, hygiene: -10 }, xp: { hustle: 2 }, gig: true, fest: true, when: { months: [3], wk: [0, 1], from: 7, to: 18 } }
    ],
    mushin_market: [
      { id: 'fest_eid_meat', label: 'Share Sallah meat with the neighbours', mins: 90, cost: 4000, fx: { social: 18, fun: 6, hunger: 10 }, fest: true, when: { months: [3], wk: [1], from: 9, to: 19 } }
    ],
    theatre: [
      { id: 'fest_yam_festival', label: 'Iri Ji: the New Yam festival', mins: 180, cost: 2000, fx: { fun: 14, social: 12, hunger: 15 }, event: true, fest: true, when: { months: [7], days: [5], from: 10, to: 18 } },
      { id: 'fest_yam_dance', label: 'Dance to the ogene drums', mins: 60, fx: { fun: 10, energy: -8 }, xp: { fitness: 1 }, fest: true, when: { months: [7], days: [5], from: 10, to: 18 } }
    ],
    tbs: [
      { id: 'eyo_watch', label: 'Eyo Festival: watch the white-robed masquerades (no shoes, no sandals)', mins: 180, fx: { fun: 26, social: 12 }, event: true, fest: true, minRules: 53, when: { months: [4], wk: [3], days: [5], from: 8, to: 17 } },
      { id: 'eyo_cap', label: 'Eyo Festival: buy an Eyo hat and white cloth', mins: 30, cost: 6000, fx: { fun: 10, social: 6 }, dec: true, fest: true, minRules: 53, when: { months: [4], wk: [3], days: [4, 5], from: 9, to: 18 } },
      { id: 'fest_marathon_run', label: 'Run the Eko City Marathon', mins: 300, cost: 5000, fx: { energy: -45, stress: -10, fun: 10, hygiene: -20 }, xp: { fitness: 3 }, special: 'marathon', event: true, sport: 'marathon', fest: true, when: { months: [1], wk: [1], days: [5], from: 6, to: 9 } }
    ],
    link_bridge: [
      { id: 'fest_marathon_water', label: 'Hand out water at a marathon station', mins: 240, fx: { social: 12, energy: -10 }, xp: { charisma: 1 }, fest: true, when: { months: [1], wk: [1], days: [5], from: 6, to: 12 } },
      { id: 'fest_marathon_cheer', label: 'Cheer the runners on the bridge', mins: 60, fx: { fun: 6, social: 4 }, fest: true, when: { months: [1], wk: [1], days: [5], from: 6, to: 12 } }
    ],
    // Rules 55: festival days in Dubai, Cape Town, Kumasi and Cape Coast (traditional festivals keep their names; others are generic).
    dxb_burj: [
      { id: 'nye_burj', label: 'New Year\'s Eve: fireworks off the tower and the fountain show', mins: 180, fx: { fun: 34, social: 14, stress: -8 }, event: true, fest: true, minRules: 55, when: { months: [11], wk: [3], days: [2, 3, 4, 5, 6], from: 20, to: 24 } }
    ],
    dxb_gold: [
      { id: 'dws_deals', label: 'Winter shopping festival: hunt for gold deals and raffle tickets', mins: 90, cost: aed(60), fx: { fun: 16, social: 6 }, event: true, fest: true, minRules: 55, when: { months: [0], wk: [0, 1, 2], from: 10, to: 23 } },
      { id: 'dws_fireworks', label: 'Winter shopping festival: fireworks over the creek', mins: 45, fx: { fun: 18, social: 6 }, event: true, fest: true, minRules: 55, when: { months: [0], wk: [0, 1, 2], days: [3, 4, 5], from: 20, to: 23 } }
    ],
    ctn_bokaap_st: [
      { id: 'mnp_watch', label: 'New Year minstrel parade: troupes in satin and sequins dance through the city', mins: 180, fx: { fun: 30, social: 16 }, event: true, fest: true, minRules: 55, when: { months: [0], wk: [0], from: 10, to: 19 } },
      { id: 'mnp_join', label: 'New Year minstrel parade: march and dance with a troupe', mins: 180, cost: zar(150), fx: { fun: 32, social: 20, energy: -16 }, fest: true, minRules: 55, when: { months: [0], wk: [0], days: [5, 6], from: 11, to: 18 } }
    ],
    ctn_vawf: [
      { id: 'cjz_night', label: 'Cape jazz weekend: two nights of jazz on the waterfront', mins: 210, cost: zar(450), fx: { fun: 34, social: 14, energy: -8 }, event: true, fest: true, minRules: 55, when: { months: [2], wk: [3], days: [4, 5], from: 19, to: 24 } },
      { id: 'cjz_free', label: 'Cape jazz weekend: the free concert in the square', mins: 120, fx: { fun: 22, social: 10 }, event: true, fest: true, minRules: 55, when: { months: [2], wk: [3], days: [3], from: 17, to: 21 } }
    ],
    kum_culture: [
      { id: 'kcf_fair', label: 'Kente and crafts fair: weavers, carvers and adinkra printers', mins: 90, cost: 3000, fx: { fun: 18, social: 8 }, xp: { craft: 1 }, event: true, fest: true, minRules: 55, when: { months: [7], wk: [1], from: 9, to: 18 } },
      { id: 'kcf_stall', label: 'Kente and crafts fair: help on a weaver\'s stall', mins: 300, earn: 2400, fx: { energy: -14, social: 8 }, xp: { craft: 1 }, gig: true, fest: true, minRules: 55, when: { months: [7], wk: [1], days: [4, 5], from: 9, to: 18 } }
    ],
    cc_elmina_castle: [
      { id: 'bkt_regatta', label: 'Bakatue: the chiefs\' procession and the canoe regatta on the lagoon', mins: 180, fx: { fun: 30, social: 18 }, event: true, fest: true, minRules: 55, when: { months: [6], wk: [0], days: [1], from: 9, to: 17 } },
      { id: 'bkt_sell', label: 'Bakatue: sell kenkey and fried fish to the crowds', mins: 240, earn: 2400, fx: { energy: -14, social: 8 }, gig: true, fest: true, minRules: 55, when: { months: [6], wk: [0], days: [1], from: 8, to: 17 } }
    ],
    // Rules 54: festival weeks in Abuja and Port Harcourt (names made up or generic).
    abj_eagle: [
      { id: 'capc_durbar', label: 'Capital Carnival: watch the durbar horsemen ride into Eagle Square', mins: 120, fx: { fun: 24, social: 10 }, event: true, fest: true, minRules: 54, when: { months: [10], wk: [3], days: [4, 5, 6], from: 10, to: 16 } },
      { id: 'capc_parade', label: 'Capital Carnival: the masquerade and dance troupe parade', mins: 180, cost: 2000, fx: { fun: 26, social: 14, energy: -10 }, event: true, fest: true, minRules: 54, when: { months: [10], wk: [3], days: [5, 6], from: 14, to: 21 } },
      { id: 'capc_stall', label: 'Capital Carnival: sell cold drinks at a carnival stall', mins: 300, earn: 2500, fx: { energy: -16, social: 6 }, gig: true, fest: true, minRules: 54, when: { months: [10], wk: [3], days: [4, 5, 6], from: 10, to: 20 } }
    ],
    abj_jabi_lake: [
      { id: 'jlf_food', label: 'Jabi Lake food fair: suya, kilishi and fura by the water', mins: 90, cost: 4000, fx: { hunger: 40, fun: 14, social: 8 }, event: true, fest: true, minRules: 54, when: { months: [3], wk: [2], days: [5, 6], from: 11, to: 21 } },
      { id: 'jlf_boats', label: 'Jabi Lake food fair: watch the paddle-boat races', mins: 60, fx: { fun: 14, stress: -6 }, event: true, fest: true, minRules: 54, when: { months: [3], wk: [2], days: [5, 6], from: 13, to: 18 } }
    ],
    abj_millennium: [
      { id: 'mpx_lights', label: 'Christmas lights in Millennium Park', mins: 90, fx: { fun: 16, stress: -10, social: 6 }, event: true, dec: true, fest: true, minRules: 54, when: { months: [11], wk: [2, 3], from: 18, to: 23 } }
    ],
    ph_waterfront: [
      { id: 'sfd_eat', label: 'Waterfront seafood festival: grilled fish, periwinkle and live highlife', mins: 120, cost: 4000, fx: { hunger: 40, fun: 20, social: 12 }, event: true, fest: true, minRules: 54, when: { months: [7], wk: [1], days: [5, 6], from: 11, to: 18 } },
      { id: 'sfd_grill', label: 'Waterfront seafood festival: work a grill stall', mins: 240, earn: 2800, fx: { energy: -16, hygiene: -8, social: 8 }, xp: { craft: 1 }, gig: true, fest: true, minRules: 54, when: { months: [7], wk: [1], days: [5, 6], from: 9, to: 17 } }
    ],
    ph_obiwali_pl: [
      { id: 'gcb_talks', label: 'Garden City book week: writers\' talks and signings', mins: 120, fx: { fun: 10, stress: -6 }, xp: { charisma: 1 }, event: true, fest: true, minRules: 54, when: { months: [8], wk: [2], from: 10, to: 18 } },
      { id: 'gcb_mic', label: 'Garden City book week: read at the open mic', mins: 60, fx: { fun: 12, social: 10, stress: 4 }, xp: { charisma: 1 }, fest: true, minRules: 54, when: { months: [8], wk: [2], days: [4, 5], from: 17, to: 21 } }
    ],
    ph_isaac: [
      { id: 'rvc_parade', label: 'Garden City carnival: the street parade and floats', mins: 180, fx: { fun: 26, social: 14, energy: -12 }, event: true, fest: true, minRules: 54, when: { months: [11], wk: [3], days: [3, 4, 5], from: 12, to: 20 } },
      { id: 'rvc_band', label: 'Garden City carnival: dance with a carnival band', mins: 120, cost: 3000, fx: { fun: 22, social: 16, energy: -14 }, fest: true, minRules: 54, when: { months: [11], wk: [3], days: [4, 5], from: 15, to: 22 } }
    ],
    shrine: [
      { id: 'felab_night', label: 'Felabration: Afrobeat all night at the Shrine', mins: 240, cost: 5000, fx: { fun: 30, social: 18, energy: -16 }, event: true, fest: true, minRules: 53, when: { months: [9], wk: [2], from: 20, to: 24 } },
      { id: 'felab_talk', label: 'Felabration: a debate on music and politics', mins: 120, fx: { fun: 8, social: 10 }, xp: { charisma: 1 }, fest: true, minRules: 53, when: { months: [9], wk: [2], from: 12, to: 17 } },
      { id: 'felab_art', label: 'Felabration: the art and costume show', mins: 60, cost: 1000, fx: { fun: 12 }, fest: true, minRules: 53, when: { months: [9], wk: [2], from: 10, to: 19 } }
    ],
    eko_convention: [
      { id: 'fest_style_watch', label: 'Watch the Eko Style Week runway', mins: 180, cost: 8000, fx: { fun: 14, social: 8 }, event: true, fest: true, when: { months: [10], days: [0, 1, 2, 3, 4], from: 18, to: 23 } },
      { id: 'fest_style_dresser', label: 'Work backstage as a dresser', mins: 300, earn: 3500, fx: { energy: -16 }, xp: { craft: 1 }, req: { craft: 1 }, gig: true, fest: true, when: { months: [10], days: [0, 1, 2, 3, 4], from: 14, to: 20 } },
      { id: 'fest_style_casting', label: 'Go to the runway model casting', mins: 120, fx: { stress: 6, energy: -6 }, xp: { charisma: 1 }, req: { charisma: 2 }, special: 'casting', fest: true, when: { months: [10], days: [0, 2], from: 10, to: 16 } },
      // Rules 51: Eko Fashion Weekend (made-up, after Lagos's big free fashion weekend): the second weekend of November,
      // free to enter: runway shows, masterclasses with designers, a market of small labels, a beauty village, and a
      // closing concert on Sunday night.
      { id: 'fw_runway', label: 'Eko Fashion Weekend: watch the runway shows (free entry)', mins: 180, fx: { fun: 18, social: 10 }, event: true, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 14, to: 22 } },
      { id: 'fw_master', label: 'Eko Fashion Weekend: a masterclass with a top designer', mins: 120, fx: { stress: -2, fun: 6 }, xp: { craft: 2, charisma: 1 }, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 10, to: 15 } },
      { id: 'fw_market', label: 'Eko Fashion Weekend: shop the market of 100 small labels', mins: 60, cost: 12000, fx: { fun: 14, social: 6 }, dec: true, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 10, to: 21 } },
      { id: 'fw_stall', label: 'Eko Fashion Weekend: sell your own designs at a market stall', mins: 360, earn: 3000, fx: { energy: -14, social: 8 }, xp: { craft: 1, hustle: 1 }, req: { craft: 2 }, gig: true, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 10, to: 20 } },
      { id: 'fw_beauty', label: 'Eko Fashion Weekend: a free makeover at the beauty village', mins: 45, fx: { hygiene: 20, fun: 8 }, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 10, to: 19 } },
      { id: 'fw_street', label: 'Eko Fashion Weekend: street-style photos outside', mins: 30, fx: { fun: 8, social: 6 }, xp: { charisma: 1 }, fest: true, fw: true, when: { months: [10], wk: [1], days: [5, 6], from: 11, to: 19 } },
      { id: 'fw_concert', label: 'Eko Fashion Weekend: the closing night concert', mins: 180, fx: { fun: 26, social: 12, energy: -10 }, event: true, fest: true, fw: true, when: { months: [10], wk: [1], days: [6], from: 19, to: 24 } }
    ]
  };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // INSIDE (rules 17): everyday things to do once you walk into a place, by the kind of place. They cost a little
  // or nothing and pay nothing out, so they make the city fuller without making money easier.
  var INSIDE = {
    eatery:    [{ label: 'Order a plate of rice and stew', mins: 30, cost: 2500, fx: { hunger: 35, fun: 2 } }, { label: 'Buy a cold zobo to go', mins: 15, cost: 500, fx: { hunger: 5, stress: -2 } }, { label: 'Gist with the cook', mins: 15, fx: { social: 5, fun: 2 } }],
    market:    [{ label: 'Haggle for foodstuff', mins: 45, cost: 3000, fx: { hunger: 20, stress: 2 }, xp: { hustle: 1 } }, { label: 'Look through the ankara stalls', mins: 30, fx: { fun: 4, energy: -3 } }, { label: 'Eat at the buka inside', mins: 30, cost: 1800, fx: { hunger: 30 } }, { label: 'Help a trader pack up', mins: 30, fx: { social: 6, energy: -5 } }],
    cinema:    [{ label: 'Buy popcorn and a drink', mins: 15, cost: 2500, fx: { hunger: 8, fun: 3 } }, { label: 'Watch the trailers in the lobby', mins: 15, fx: { fun: 3 } }, { label: 'Play the arcade machines', mins: 30, cost: 1500, fx: { fun: 8, stress: -3 } }],
    culture:   [{ label: 'Walk the gallery rooms', mins: 45, fx: { fun: 6, stress: -4 } }, { label: 'Join a guided talk', mins: 60, cost: 1000, fx: { fun: 5, social: 4 } }, { label: 'Buy a print at the gift shop', mins: 15, cost: 3000, fx: { fun: 3 } }],
    music:     [{ label: 'Catch the soundcheck', mins: 30, fx: { fun: 6, stress: -3 } }, { label: 'Dance at the front', mins: 60, fx: { fun: 10, energy: -8 }, xp: { fitness: 1 }, when: { from: 18, to: 24 } }, { label: 'Buy a drink at the bar', mins: 15, cost: 2000, fx: { fun: 3, social: 2 } }],
    park:      [{ label: 'Take a slow walk round', mins: 30, fx: { stress: -6, energy: -3 } }, { label: 'Sit in the shade and people-watch', mins: 30, fx: { stress: -5, fun: 2 } }, { label: 'Picnic with a meat pie', mins: 30, cost: 1200, fx: { hunger: 12, fun: 4 } }],
    campus:    [{ label: 'Read in the library', mins: 60, fx: { stress: -2, energy: -4 }, xp: { tech: 1 } }, { label: 'Sit in on a lecture', mins: 90, fx: { energy: -6 }, xp: { charisma: 1 } }, { label: 'Eat at the cafeteria', mins: 30, cost: 1200, fx: { hunger: 28 } }],
    tech:      [{ label: 'Work from the hot desks', mins: 60, cost: 1500, fx: { energy: -4 }, xp: { tech: 1 } }, { label: 'Join a meetup talk', mins: 60, fx: { social: 6, fun: 3 }, xp: { tech: 1 } }, { label: 'Free coffee at the pantry', mins: 15, fx: { energy: 4 } }],
    workshop:  [{ label: 'Watch the artisans at work', mins: 30, fx: { fun: 3 }, xp: { craft: 1 } }, { label: 'Get your phone screen fixed', mins: 45, cost: 4000, fx: { stress: -4 } }, { label: 'Lend a hand for an hour', mins: 60, fx: { energy: -6, social: 4 }, xp: { craft: 1 } }],
    dealer:    [{ label: 'Test-sit the new arrivals', mins: 30, fx: { fun: 5 } }, { label: 'Talk prices with a salesman', mins: 30, fx: { social: 3 }, xp: { hustle: 1 } }, { label: 'Free water and AC in the lounge', mins: 15, fx: { stress: -3 } }],
    airport:   [{ label: 'Watch the planes from the gallery', mins: 30, fx: { fun: 5, stress: -2 } }, { label: 'Coffee at the terminal café', mins: 15, cost: 2500, fx: { energy: 4 } }, { label: 'Browse duty-free', mins: 30, fx: { fun: 3 } }],
    jetty:     [{ label: 'Watch the boats come in', mins: 30, fx: { stress: -5 } }, { label: 'Buy fresh fish off a canoe', mins: 30, cost: 3500, fx: { hunger: 10 } }, { label: 'Chat with the boatmen', mins: 15, fx: { social: 5 } }],
    motorpark: [{ label: 'Buy gala and a sachet of water', mins: 15, cost: 400, fx: { hunger: 10 } }, { label: 'Listen to the touts and preachers', mins: 15, fx: { fun: 3, stress: 2 } }, { label: 'Ask about the next bus out', mins: 15, fx: { social: 2 } }],
    salon:     [{ label: 'Wash and blow-dry', mins: 60, cost: 3500, fx: { hygiene: 25, stress: -4 } }, { label: 'Get a quick shape-up', mins: 30, cost: 1500, fx: { hygiene: 10, fun: 2 } }, { label: 'Catch up on the gist under the dryer', mins: 30, fx: { social: 6 } }],
    stadium:   [{ label: 'Jog the track', mins: 30, fx: { energy: -8, stress: -5 }, xp: { fitness: 1 } }, { label: 'Play five-a-side with the boys', mins: 60, fx: { energy: -12, fun: 8, social: 5 }, xp: { fitness: 1 } }, { label: 'Buy a jersey from the stand', mins: 15, cost: 6000, fx: { fun: 4 } }],
    hospital:  [{ label: 'Free blood pressure check', mins: 30, fx: { stress: -2 } }, { label: 'Buy vitamins at the pharmacy', mins: 15, cost: 2500, fx: { energy: 3 } }, { label: 'Visit the sick ward', mins: 30, fx: { social: 5, stress: 2 } }],
    church:    [{ label: 'Pray quietly', mins: 30, fx: { stress: -8 } }, { label: 'Give an offering', mins: 15, cost: 1000, fx: { stress: -3, social: 2 } }, { label: 'Sit in on choir practice', mins: 60, fx: { fun: 4, social: 5 }, xp: { music: 1 } }],
    mosque:    [{ label: 'Pray in the hall', mins: 30, fx: { stress: -8 } }, { label: 'Give sadaqah at the gate', mins: 15, cost: 1000, fx: { stress: -3, social: 2 } }, { label: 'Join the study circle', mins: 60, fx: { social: 5 }, xp: { charisma: 1 } }],
    govt:      [{ label: 'Queue to renew your documents', mins: 90, cost: 2000, fx: { stress: 6, energy: -5 } }, { label: 'Read the notice boards', mins: 15, fx: { fun: 1 } }, { label: 'Tour the old building', mins: 45, fx: { fun: 5 } }],
    bank:      [{ label: 'Update your account details', mins: 45, fx: { stress: 3 } }, { label: 'Ask about savings plans', mins: 30, fx: { stress: -1 }, xp: { hustle: 1 } }, { label: 'Cool off in the banking hall AC', mins: 15, fx: { stress: -2 } }],
    gym:       [{ label: 'Do a full workout', mins: 60, cost: 2000, fx: { energy: -12, stress: -6, hygiene: -10 }, xp: { fitness: 1 } }, { label: 'Use the sauna', mins: 30, cost: 1500, fx: { stress: -6, hygiene: 5 } }, { label: 'Buy a protein shake', mins: 15, cost: 2500, fx: { hunger: 12 } }],
    lounge:    [{ label: 'Order small chops', mins: 30, cost: 6000, fx: { hunger: 18, fun: 3 } }, { label: 'Take a table with a view', mins: 60, cost: 8000, fx: { fun: 8, social: 6 }, when: { from: 17, to: 24 } }, { label: 'Dance by the DJ', mins: 60, fx: { fun: 10, energy: -8 }, when: { from: 20, to: 24 } }],
    beach:     [{ label: 'Walk barefoot on the sand', mins: 30, fx: { stress: -7, energy: -3 } }, { label: 'Hire a chair and umbrella', mins: 60, cost: 3000, fx: { stress: -8, fun: 4 } }, { label: 'Eat roasted corn and coconut', mins: 15, cost: 1000, fx: { hunger: 12 } }, { label: 'Paddle in the shallows', mins: 30, fx: { fun: 6, hygiene: -4 } }],
    estate:    [{ label: 'Stroll the boulevard', mins: 30, fx: { stress: -5 } }, { label: 'Look round the show home', mins: 45, fx: { fun: 5 } }, { label: 'Sit by the lagoon', mins: 30, fx: { stress: -6 } }],
    refinery:  [{ label: 'Take the visitors\' tour', mins: 60, fx: { fun: 5, energy: -4 }, xp: { craft: 1 } }, { label: 'Eat at the canteen', mins: 30, cost: 1500, fx: { hunger: 28 } }, { label: 'Read the safety boards', mins: 15, fx: { stress: 1 } }]
  };
  var INSIDE_BY_GLYPH = { bowl: 'eatery', basket: 'market', film: 'cinema', mask: 'culture', frame: 'culture', note: 'music', tree: 'park', cap: 'campus', phone: 'tech', laptop: 'tech', tool: 'workshop', car: 'dealer', plane: 'airport', boat: 'jetty', yacht: 'jetty', bus: 'motorpark', scissors: 'salon', ball: 'stadium', stadium: 'stadium', cross: 'hospital', mosque: 'mosque', hall: 'church', naira: 'bank', dumbbell: 'gym', badge: 'police', ballot: 'polling', gavel: 'court', book: 'library', hotel: 'hotel', dice: 'casino', tower: 'office', glass: 'lounge', club: 'lounge', wave: 'beach', umbrella: 'beach', estate: 'estate' };
  function insideKind(pl) {
    if (pl.inside) return pl.inside; // a few rules-19 places name their own inside
    if (/refinery|yards|docks|ph_port/.test(pl.id)) return 'refinery';
    if (pl.glyph === 'dome') return pl.type === 'services' ? 'church' : 'govt';
    if (pl.glyph === 'club' && pl.type === 'outdoors') return 'jetty';
    if (pl.glyph === 'hall' && pl.type === 'learn') return 'campus';
    if (pl.glyph === 'frame' && pl.type === 'outdoors') return 'park';
    return INSIDE_BY_GLYPH[pl.glyph] || 'park';
  }
  Object.keys(INSIDE).forEach(function (k) { INSIDE[k].forEach(function (a, i) { a.id = 'in_' + k + '_' + (i + 1); a.inside = k; }); });
  // Rules 48: Short Courses at UNILAG. Five lessons each (one a day), a certificate on your CV, and +15% work
  // performance in careers that use the same skill.
  var SHORT_COURSES = {
    musician:  { name: 'Musician / Artiste', icon: '🎤', skill: 'music', blurb: 'Your craft and your sound, recording, getting heard, and the money side: royalties and contracts.', lessons: ['The music business: who does what', 'Your craft and your sound', 'Recording your music', 'Getting heard', 'Money, rights and contracts'] },
    developer: { name: 'Software Developer', icon: '💻', skill: 'tech', blurb: 'From your first line of code to shipping an app people pay for.', lessons: ['How software is made', 'Your first program', 'Building for the web', 'Working in a team with Git', 'Shipping and getting hired'] },
    banker:    { name: 'Banker', icon: '🏦', skill: 'charisma', blurb: 'Accounts, targets, credit and the customer who walks in angry.', lessons: ['How a bank makes money', 'Opening accounts and hitting targets', 'Credit and loans', 'Customer service under pressure', 'Climbing to branch manager'] },
    chef:      { name: 'Chef', icon: '👩🏾‍🍳', skill: 'cooking', blurb: 'From mama put to a restaurant kitchen: knife skills, stocks and service.', lessons: ['Kitchen safety and hygiene', 'Knife skills and prep', 'Soups, stews and stocks', 'Plating and service', 'Costing a menu'] },
    fashion:   { name: 'Fashion Designer', icon: '🧵', skill: 'craft', blurb: 'Sketch, cut, sew and sell: aso-ebi season is your harvest.', lessons: ['Sketching your ideas', 'Fabrics: ankara, lace, adire', 'Pattern cutting', 'Sewing a full outfit', 'Selling your line'] },
    trainer:   { name: 'Fitness Coach', icon: '🏋🏾', skill: 'fitness', blurb: 'Train yourself, then train clients who pay.', lessons: ['How the body works', 'Strength and cardio plans', 'Coaching a client', 'Food and recovery', 'Building your client list'] },
    trader:    { name: 'Entrepreneur', icon: '🛒', skill: 'hustle', blurb: 'Buy low, sell right, keep books and grow a stall into a business.', lessons: ['Finding a gap in the market', 'Buying stock and pricing', 'Keeping your books', 'Marketing on a budget', 'Growing and hiring'] },
    journalist: { name: 'Journalist / Broadcaster', icon: '🎙️', skill: 'charisma', blurb: 'Find the story, check the facts, and tell it on air.', lessons: ['What makes news', 'Interviews and checking facts', 'Writing for print and web', 'On air: radio and TV', 'Ethics and the law'] },
    realestate: { name: 'Real Estate Pro', icon: '🏘️', skill: 'hustle', blurb: 'Agents, landlords, C of O and how deals really close in Lagos.', lessons: ['How property works in Lagos', 'Titles: C of O and survey plans', 'Finding buyers and tenants', 'Negotiating the deal', 'Managing properties'] },
    lawyer:    { name: 'Lawyer', icon: '⚖️', skill: 'charisma', blurb: 'The basics of Nigerian law, contracts and arguing a case.', lessons: ['How the courts work', 'Contracts and agreements', 'Land and tenancy law', 'Arguing a case', 'Your rights with the police'] }
  };
  // Rules 48: workplace moments after a shift. The risky call leans on the job's skill; the safe bet changes nothing.
  var WORK_DILEMMAS = {
    charisma: [{ icon: '👑', title: '"Do you know who I am?"', text: 'A big man wants to skip the line and be served first, in front of everyone.', risky: 'Explain, kindly, why not', safe: 'Do the small thing to keep the peace' }, { icon: '😤', title: 'An angry customer at the counter', text: 'They have been on the queue for an hour and want the manager.', risky: 'Calm them down yourself', safe: 'Call the manager' }],
    tech: [{ icon: '🐞', title: 'The system is down', text: 'The computers crashed at 4 PM and everybody is looking at you.', risky: 'Fix it yourself, live', safe: 'Log it and call support' }, { icon: '🧑🏾‍💻', title: 'The new hire made a big mistake', text: 'Your boss wants someone to own it.', risky: 'Pair with them and fix it', safe: 'Leave it to the lead' }],
    music: [{ icon: '🎤', title: 'The headliner is late', text: 'The crowd is restless and the MC looks at you.', risky: 'Freestyle a new song', safe: 'Play the usual set' }, { icon: '🎛️', title: 'The sound man is drunk', text: 'The mix is terrible and the show starts in ten minutes.', risky: 'Mix it yourself', safe: 'Go on as it is' }],
    cooking: [{ icon: '🍲', title: 'The owner brings VIP guests', text: 'They want to be impressed, today.', risky: 'Show off your best work', safe: 'Do the usual, well' }, { icon: '🔥', title: 'Gas finished mid-service', text: 'Orders are piling up.', risky: 'Switch to firewood out back', safe: 'Tell them food will delay' }],
    fitness: [{ icon: '🏋🏾', title: 'Two people called in sick', text: 'The heavy work still has to finish today.', risky: 'Push hard and carry extra', safe: 'Keep a safe pace' }, { icon: '🤕', title: 'Someone strained a muscle', text: 'Mid-shift, in front of everybody.', risky: 'Handle the first aid', safe: 'Send them to the clinic' }],
    craft: [{ icon: '🧵', title: 'A rush job', text: 'Twice the usual work, due Saturday, and it is Wednesday.', risky: 'Take it and work late', safe: 'Take on only half' }, { icon: '🔧', title: 'The machine broke down', text: 'The job is due tomorrow.', risky: 'Fix it yourself', safe: 'Wait for the mechanic' }],
    hustle: [{ icon: '📦', title: 'A big buyer wants credit', text: 'They promise to pay next week.', risky: 'Give them the goods', safe: 'Cash only' }, { icon: '🚚', title: 'Your supplier raised prices', text: 'Overnight, by 20%.', risky: 'Negotiate hard', safe: 'Pay and move on' }]
  };
  // FM stations (all made up): what is on air at each hour, and the music style the in-game player uses for it.
  var FM = [
    { id: 'gbedu', name: 'Eko Gbedu FM', freq: '99.1', style: 'afro', blurb: 'Afrobeats, amapiano and street pop.', shows: [[0, 6, 'Night Shift Jams', 'DJ Ope'], [6, 10, 'Wake Up Lagos', 'Toks & Femi'], [10, 14, 'Midday Gbedu', 'Ada Bee'], [14, 18, 'Traffic Banger Hour', 'DJ Kayode'], [18, 22, 'Owambe Countdown', 'MC Lolo'], [22, 24, 'Late Vibes', 'Smooth Seun']] },
    { id: 'talk', name: 'Naija Talk Radio', freq: '102.5', style: 'pad', blurb: 'News, politics and phone-ins about the city.', shows: [[0, 6, 'Overnight News', 'Bisi Ade'], [6, 9, 'The Morning Paper', 'Chuka Obi'], [9, 13, 'Your Voice, Your Lagos', 'Halima Musa'], [13, 17, 'The Economy Desk', 'Dr Kunle'], [17, 20, 'Drive Time Debate', 'Ngozi & Wale'], [20, 24, 'Nightline', 'Tunde Akin']] },
    { id: 'pidgin', name: 'Wazobia Wave', freq: '95.1', style: 'afro', blurb: 'Gist, comedy and music in pidgin.', shows: [[0, 6, 'Una Still Wake?', 'Oga Mike'], [6, 10, 'Morning Yarns', 'Mama Kpako'], [10, 15, 'Gist Corner', 'Baba Sule'], [15, 19, 'Laugh Wella', 'Okon Lagos'], [19, 24, 'Na So We See Am', 'Sisi Ronke']] },
    { id: 'classics', name: 'Owambe Classics', freq: '96.9', style: 'fuji', blurb: 'Fuji, juju and highlife from the masters.', shows: [[0, 8, 'Juju Till Dawn', 'Pa Adeyemi'], [8, 13, 'Highlife Morning', 'Chief Okafor'], [13, 18, 'Fuji Garage', 'Alhaji Taiwo'], [18, 24, 'Saturday Night Owambe', 'Iya Basira']] },
    { id: 'gospel', name: 'Light of Life FM', freq: '104.1', style: 'highlife', blurb: 'Gospel music, sermons and praise.', shows: [[0, 5, 'Night Vigil', 'Pastor Emeka'], [5, 9, 'Morning Devotion', 'Sister Grace'], [9, 15, 'Praise Hours', 'Bro. Dayo'], [15, 20, 'Family Matters', 'Mrs Adeola'], [20, 24, 'Quiet Worship', 'Pastor Femi']] },
    { id: 'sports', name: 'Arena Sports Radio', freq: '97.7', style: 'pad', blurb: 'Football, boxing and the NPFL, live.', shows: [[0, 7, 'Highlights Replay', 'Coach Sola'], [7, 11, 'Sports Breakfast', 'Emeka & Yinka'], [11, 16, 'Transfer Talk', 'Aisha Bello'], [16, 21, 'Match Day Live', 'Commentator Jide'], [21, 24, 'Final Whistle', 'Kola Brown']] },
    { id: 'traffic', name: 'Lagos Traffic Radio', freq: '96.1', style: 'pad', blurb: 'Where the go-slow is, all day.', shows: [[0, 6, 'Night Roads', 'Officer Bayo'], [6, 10, 'Morning Rush Report', 'Kemi on the Bridge'], [10, 16, 'Midday Roads', 'Danladi'], [16, 21, 'Evening Rush Report', 'Kemi on the Bridge'], [21, 24, 'Late Roads', 'Officer Bayo']] }
  ];

  // ---- Rules 57: everyday life ----
  // Moodlets: short feelings that lift or drag your mood for a few hours (mood is the average of your needs, plus these).
  var MOODLETS = {
    belle_full:  { name: 'Belle full', icon: '😋', mood: 6, hrs: 4, text: 'A proper meal. Life is sweet.' },
    go_slow:     { name: 'Go-slow wahala', icon: '🚗', mood: -6, hrs: 3, text: 'An hour or more in traffic.' },
    well_rested: { name: 'Well rested', icon: '😴', mood: 5, hrs: 8, text: 'A full night with light and a fan.' },
    bad_night:   { name: 'Bad night', icon: '🦟', mood: -6, hrs: 6, text: 'No light, heat and mosquitoes.' },
    alert:       { name: 'Bank alert!', icon: '💸', mood: 8, hrs: 6, text: 'Money entered. You are smiling.' },
    owambe:      { name: 'Owambe high', icon: '💃🏾', mood: 8, hrs: 6, text: 'You danced, you ate, you were sprayed.' },
    workout:     { name: 'Endorphins', icon: '💪🏾', mood: 4, hrs: 4, text: 'A good sweat clears the head.' },
    home_cooked: { name: 'Mama\'s recipe', icon: '🍲', mood: 5, hrs: 6, text: 'You cooked it yourself, and it slapped.' },
    wishes_met:  { name: 'All wishes met', icon: '✨', mood: 8, hrs: 12, text: 'Today went exactly how you wanted.' },
    rent_worry:  { name: 'Rent worry', icon: '😟', mood: -8, hrs: 0, text: 'The rent is late. The landlord knows your face.' },
    no_light:    { name: 'NEPA took light', icon: '🕯️', mood: -3, hrs: 0, text: 'The house is dark and hot.' }
  };
  // Groceries: foodstuff in packs of portions (a portion feeds one meal's share). Markets sell for less than supermarkets.
  var GROCERIES = {
    rice:     { name: 'Rice', icon: '🍚', pack: '5 kg bag', portions: 10, price: 9000 },
    beans:    { name: 'Beans (oloyin)', icon: '🫘', pack: 'Paint bucket', portions: 8, price: 6000 },
    garri:    { name: 'Garri', icon: '🥣', pack: 'Paint bucket', portions: 10, price: 4000 },
    yam:      { name: 'Yam', icon: '🍠', pack: '2 tubers', portions: 6, price: 6000 },
    noodles:  { name: 'Instant noodles', icon: '🍜', pack: 'Carton of 40', portions: 40, price: 14000 },
    plantain: { name: 'Plantain', icon: '🍌', pack: 'Bunch', portions: 6, price: 3000 },
    eggs:     { name: 'Eggs', icon: '🥚', pack: 'Crate of 30', portions: 15, price: 5500 },
    tomato:   { name: 'Tomato and pepper', icon: '🍅', pack: 'Basket', portions: 8, price: 5000 },
    oil:      { name: 'Palm or groundnut oil', icon: '🫙', pack: '2 litres', portions: 12, price: 4500 },
    egusi:    { name: 'Egusi and leaves', icon: '🥬', pack: 'Bag', portions: 6, price: 4500 },
    fish:     { name: 'Dried fish and stockfish', icon: '🐟', pack: 'Wrap', portions: 6, price: 6000 },
    chicken:  { name: 'Chicken', icon: '🍗', pack: 'Whole bird', portions: 6, price: 8500 },
    bread:    { name: 'Bread', icon: '🍞', pack: 'Agege loaf', portions: 4, price: 1500 },
    spice:    { name: 'Seasoning and spices', icon: '🧂', pack: 'Pack', portions: 20, price: 2000 }
  };
  // Recipes cooked at home from the pantry: what goes in, how long it takes and how it feeds you.
  var RECIPES = {
    jollof:   { name: 'Party jollof', icon: '🍛', mins: 90, needs: { rice: 2, tomato: 1, oil: 1, spice: 1 }, fx: { hunger: 70, fun: 8 }, xp: { cooking: 3 } },
    beans:    { name: 'Beans and dodo', icon: '🫘', mins: 75, needs: { beans: 2, plantain: 1, oil: 1 }, fx: { hunger: 70, fun: 4 }, xp: { cooking: 2 } },
    eba:      { name: 'Eba and egusi soup', icon: '🥣', mins: 90, needs: { garri: 1, egusi: 1, fish: 1, oil: 1, tomato: 1 }, fx: { hunger: 80, fun: 6 }, xp: { cooking: 3 } },
    yam_egg:  { name: 'Yam and egg sauce', icon: '🍳', mins: 45, needs: { yam: 1, eggs: 2, tomato: 1, oil: 1 }, fx: { hunger: 60, fun: 3 }, xp: { cooking: 2 } },
    noodles:  { name: 'Noodles and egg', icon: '🍜', mins: 15, needs: { noodles: 2, eggs: 1 }, fx: { hunger: 40 }, xp: { cooking: 1 } },
    pepsoup:  { name: 'Chicken pepper soup', icon: '🍲', mins: 60, needs: { chicken: 1, spice: 1, tomato: 1 }, fx: { hunger: 55, stress: -8 }, xp: { cooking: 2 } },
    breakfast:{ name: 'Bread and fried egg', icon: '🍞', mins: 15, needs: { bread: 1, eggs: 1, oil: 1 }, fx: { hunger: 35 }, xp: { cooking: 1 } }
  };
  // Walls and floors for your home (the price grows with the size of the place); a small daily calm.
  var WALLS = {
    plain:   { name: 'Plain white paint', price: 0, color: '#eceae4', calm: 0 },
    cream:   { name: 'Warm cream emulsion', price: 25000, color: '#efe2c6', calm: 1 },
    sky:     { name: 'Sky blue emulsion', price: 25000, color: '#cfe0ea', calm: 1 },
    sage:    { name: 'Sage green', price: 30000, color: '#c9d8c2', calm: 1 },
    ankara:  { name: 'Ankara print wallpaper', price: 90000, color: '#e3a03a', calm: 2, pattern: 'ankara', status: 1 },
    adire:   { name: 'Adire indigo wallpaper', price: 95000, color: '#3a5a8f', calm: 2, pattern: 'adire', status: 1 },
    marble:  { name: 'Marble-effect panels', price: 240000, color: '#e9e6e0', calm: 2, status: 3 },
    wood:    { name: 'Wood panelling', price: 300000, color: '#8a5a32', calm: 3, status: 3 }
  };
  var FLOORS = {
    cement:   { name: 'Bare cement', price: 0, color: '#9a958c', calm: 0 },
    rug:      { name: 'Rug over cement', price: 18000, color: '#a8584a', calm: 1 },
    tiles:    { name: 'Ceramic tiles', price: 80000, color: '#d8d2c4', calm: 1 },
    terrazzo: { name: 'Terrazzo', price: 140000, color: '#c9c1b2', calm: 2, status: 1 },
    marble:   { name: 'Marble floor', price: 420000, color: '#ece9e2', calm: 3, status: 3 },
    oak:      { name: 'Oak wood floor', price: 360000, color: '#a8784a', calm: 3, status: 2 }
  };
  // Daily wishes: three a day, picked from these by the date (the same for everyone on the same game day). Each has a
  // pattern matched against what you do, and points you spend on perks.
  var WISHES = [
    { id: 'suya', text: 'Eat suya', icon: '🍢', match: 'suya', pts: 10 },
    { id: 'cook', text: 'Cook at home', icon: '🍲', match: 'cook', pts: 15 },
    { id: 'film', text: 'Watch a film', icon: '🎬', match: 'film|cinema|movie|nollywood|naijaflix', pts: 10 },
    { id: 'pray', text: 'Go to church or the mosque', icon: '🙏🏾', match: 'church|mosque|service|jumat|worship|pray', pts: 10 },
    { id: 'ball', text: 'Play or watch football', icon: '⚽', match: 'football|match|5-a-side|pitch', pts: 15 },
    { id: 'market', text: 'Go to the market', icon: '🧺', match: 'market|foodstuff|grocer', pts: 10 },
    { id: 'study', text: 'Learn something', icon: '📚', match: 'library|read|study|lesson|class|course|coding', pts: 15 },
    { id: 'gym', text: 'Work out', icon: '🏋🏾', match: 'gym|jog|run |workout|fitness|swim', pts: 15 },
    { id: 'dance', text: 'Go out dancing', icon: '💃🏾', match: 'dance|club|owambe|party|rave', pts: 15 },
    { id: 'beach', text: 'Go to the beach', icon: '🏖️', match: 'beach|elegushi|tarkwa|coconut', pts: 15 },
    { id: 'work', text: 'Do a full shift at work', icon: '💼', match: '__shift', pts: 20 },
    { id: 'friends', text: 'Hang out with friends', icon: '🫂', match: 'friend|hang out|gist|chat with|visit', pts: 10 },
    { id: 'save', text: 'Put money in the bank', icon: '🏦', match: '__deposit', pts: 10 },
    { id: 'rest', text: 'Take a nap or a good sleep', icon: '😴', match: '__sleep', pts: 5 }
  ];
  // Perks bought with wish points.
  var PERKS = {
    fastride: { name: 'Shortcut king', icon: '🛣️', pts: 60, days: 7, text: 'Every ride in town is 20% quicker for 7 days.' },
    rentcut:  { name: 'Landlord\'s favourite', icon: '🏠', pts: 90, text: 'Your next rent is 15% off.' },
    sharp:    { name: 'On top of your game', icon: '🎯', pts: 70, days: 7, text: 'Work goes 10% better for 7 days.' },
    calm:     { name: 'Peace of mind', icon: '🧘🏾', pts: 40, days: 3, text: 'Stress builds half as fast for 3 days.' }
  };

  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  var DATA = {
    FM: FM, MOODLETS: MOODLETS, GROCERIES: GROCERIES, RECIPES: RECIPES, WALLS: WALLS, FLOORS: FLOORS, WISHES: WISHES, PERKS: PERKS,
    SHORT_COURSES: SHORT_COURSES, WORK_DILEMMAS: WORK_DILEMMAS, DISTRICTS: DISTRICTS, ROADS: ROADS, FERRY_STOPS: FERRY_STOPS, BRT_STOPS: BRT_STOPS, RAIL_LINES: RAIL_LINES,
    OKADA_BAN: OKADA_BAN, MODES: MODES, HOMES: HOMES, HOME_TYPES: HOME_TYPES, SKILLS: SKILLS, SKILL_XP: SKILL_XP,
    CAREERS: CAREERS, PLACE_ACTIONS: PLACE_ACTIONS, HOME_ACTIONS: HOME_ACTIONS, NPCS: NPCS,
    ROOM_SIZES: ROOM_SIZES, FURNITURE: FURNITURE, VEHICLES: VEHICLES, VEHICLE_TIERS: VEHICLE_TIERS, LOOKS: LOOKS, CLOTHES: CLOTHES,
    ESTATE: ESTATE, SEA: SEA, ROAD_NAMES: ROAD_NAMES, MAJOR_ROADS: MAJOR_ROADS, STREETS: STREETS, AREA_LABELS: AREA_LABELS,
    NYSC_PPAS: NYSC_PPAS, NYSC: NYSC, NYSC_RETAIN: NYSC_RETAIN, SKIT_THEMES: SKIT_THEMES, SPORTS: SPORTS, SLANG: SLANG, INTERVIEWS: INTERVIEWS, KID_NAMES: KID_NAMES, LODGING: LODGING, PLACES: PLACES, PLACE_TYPES: PLACE_TYPES, BILLBOARDS: BILLBOARDS, AD_EMOJI: AD_EMOJI, AD_SLOGANS: AD_SLOGANS, AD_COLORS: AD_COLORS, PSAS: PSAS, BILLBOARD_RENT: BILLBOARD_RENT, AD_PLANS: AD_PLANS, BUSINESSES: BUSINESSES, BUSINESS_TIERS: BUSINESS_TIERS, BUSINESS_SITES: BUSINESS_SITES, BUSINESS_GROWTH: BUSINESS_GROWTH, BUSINESS_LEVEL: BUSINESS_LEVEL, TRAITS: TRAITS, START_HOMES: START_HOMES, START_ABROAD: START_ABROAD, START_LOCAL: START_LOCAL, START_MULT: START_MULT, STUDY: STUDY, STUDY_KINDS: STUDY_KINDS, PROMO_EXAM: PROMO_EXAM, CAMPUS_EVENTS: CAMPUS_EVENTS, LAGOON_SHOW: LAGOON_SHOW, WHITE_WEDDING: WHITE_WEDDING, CRUISE: CRUISE, FISHING: FISHING, ROOMS: ROOMS, ROOM_NIGHTS: ROOM_NIGHTS, ROOM_NPCS: ROOM_NPCS, LOCALS: LOCALS, PROPERTIES: PROPERTIES, BUILD: BUILD, HYDE_PARK: HYDE_PARK, CAR: CAR, POLICIES: POLICIES, CBN: CBN, CITIES: CITIES, LOCAL: LOCAL, USD_RATE: USD_RATE, INTERCITY: INTERCITY, CLUBS: CLUBS, CABINS: CABINS, CITY_CODES: CITY_CODES, AIR: AIR, GIFTS: GIFTS, QUESTS: QUESTS, STORY: STORY, STORY_CAST: STORY_CAST, STORY_END: STORY_END, STOCKS: STOCKS, PARTIES: PARTIES, PARTY_ACTS: PARTY_ACTS, PLANNER_FACTOR: PLANNER_FACTOR, STAFF: STAFF, STAFF_ROOM: STAFF_ROOM, PETS: PETS, YARD_HOMES: YARD_HOMES, HMO: HMO, SHOP_NICHES: SHOP_NICHES, SHOP_ADS: SHOP_ADS, PHONES: PHONES, TITLES: TITLES, JAPA_DESTS: JAPA_DESTS, TOWNHALL: TOWNHALL, GOV_MOTTOS: GOV_MOTTOS, GOV_MIN_STATUS: GOV_MIN_STATUS, WEATHER_MONTHS: WEATHER_MONTHS, HARMATTAN_MONTHS: HARMATTAN_MONTHS,
    GOALS: GOALS, ORIGINS: ORIGINS, MONTHS: MONTHS, DAYS: DAYS, INSIDE: INSIDE, FESTIVALS: FESTIVALS, HUNTS: HUNTS, BRANCH_ACTS: BRANCH_ACTS, CIVIC_ACTS: CIVIC_ACTS, TOPUP_PACKS: TOPUP_PACKS, UK_VISA: UK_VISA, UAE_VISA: UAE_VISA, VISAS: VISAS, KID_FUTURES: KID_FUTURES, CHIEF_DUTIES: CHIEF_DUTIES, DAILY_GOALS: DAILY_GOALS, GOAL_REWARD: GOAL_REWARD, EVENT_ACTS: EVENT_ACTS, THEATRE_SHOWS: THEATRE_SHOWS, TH_KIND: TH_KIND, THEATRE_CREW: THEATRE_CREW, YEAR_FESTS: YEAR_FESTS, BIZ_LICENCES: BIZ_LICENCES, DETTY_FEST: DETTY_FEST, FEST_NIGHTS: FEST_NIGHTS, FEST_ACTS: FEST_ACTS, insideKind: insideKind
  };

  // Keyed tables have no prototype, so an id like 'constructor' or '__proto__' from a save, a replay or another player's
  // doc never finds an entry (Object.keys, for-in, JSON and lookups behave exactly as before).
  Object.keys(DATA).forEach(function (k) { var v = DATA[k]; if (v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype) Object.setPrototypeOf(v, null); });
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.LASGIDI_DATA = DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
