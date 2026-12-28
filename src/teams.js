// Team names and badges for the matches that come from OpenLigaDB.
// Badges for all other teams arrive with the matches from football-data.org.

// OpenLigaDB writes names in German, or very short. These are the names we show instead.
export const NAMES = {
  'TSG 1899 Hoffenheim II': 'Hoffenheim II', 'Hamburger SV Frauen': 'Hamburger SV', 'SG Sonnenhof Großaspach': 'Großaspach',
  // Europa League and Conference League
  'AC Mailand': 'Milan', 'Atalanta Bergamo': 'Atalanta', 'AS Monaco': 'Monaco', 'AZ Alkmaar': 'AZ Alkmaar', 'NEC Nijmegen': 'NEC Nijmegen',
  'Olympiakos Piräus': 'Olympiacos', 'Union Saint-Gilloise': 'Union SG', 'FC Ararat-Armenia': 'Ararat-Armenia', 'NK Celje': 'Celje',
  'Ferencváros Budapest': 'Ferencváros', 'Jagiellonia Bialystok': 'Jagiellonia', 'Viktoria Pilsen': 'Viktoria Plzeň', 'SK Puntigamer Sturm Graz': 'Sturm Graz',
  'OFI Kreta': 'OFI Crete', 'Dinamo Zagreb': 'Dinamo Zagreb', 'Sparta Prag': 'Sparta Prague', 'Hapoel Beer Scheva': 'Hapoel Be’er Sheva',
  'Lech Poznan': 'Lech Poznań', 'Omonia Nikosia': 'Omonia Nicosia', 'Besiktas Istanbul': 'Beşiktaş', 'Brighton & Hove Albion F.C.': 'Brighton',
  'FC Lugano': 'Lugano', 'Roter Stern Belgrad': 'Red Star Belgrade', 'KAA Gent': 'Gent', 'FC Kopenhagen': 'Copenhagen', 'FC Nordsjaelland': 'Nordsjælland',
  'FC Thun': 'Thun', 'ZSKA Sofia': 'CSKA Sofia', 'FK Kairat': 'Kairat', 'Universitatea Craiova': 'Universitatea Craiova', 'Borac Banja Luka': 'Borac Banja Luka',
  'Panathinaikos FC': 'Panathinaikos', 'Lincoln Red Imps': 'Lincoln Red Imps', 'FK Jablonec': 'Jablonec', 'FC Getafe': 'Getafe',
  // Countries
  Spanien: 'Spain', Frankreich: 'France', Belgien: 'Belgium', Deutschland: 'Germany', Norwegen: 'Norway', Niederlande: 'Netherlands', Portugal: 'Portugal',
  England: 'England', Wales: 'Wales', Dänemark: 'Denmark', Italien: 'Italy', Türkei: 'Turkey', Tschechien: 'Czechia', Kroatien: 'Croatia', Serbien: 'Serbia', Griechenland: 'Greece',
  Österreich: 'Austria', Schweiz: 'Switzerland', Polen: 'Poland', Schweden: 'Sweden', Schottland: 'Scotland', Ungarn: 'Hungary', Irland: 'Ireland', Ukraine: 'Ukraine',
};

// A number is the team's number at football-data.org (countries have a file name). A longer path is a picture at Wikimedia.
const WIKI = 'https://upload.wikimedia.org/wikipedia/', CRESTS = 'https://crests.football-data.org/';
const BADGES = {
  // Germany
  Bochum: 36, Hertha: 9, Heidenheim: 44, Darmstadt: 55, Kiel: 720, Karlsruhe: 32, Bielefeld: 38, Magdeburg: 1054, Braunschweig: 33, Wolfsburg: 11,
  Kaiserslautern: 13, 'St. Pauli': 20, Fürth: 21, Nürnberg: 14, Dresden: 35, Cottbus: 23, Hannover: 8, Düsseldorf: 24, Ingolstadt: 31, Würzburg: 1055,
  Duisburg: 25, Wiesbaden: 39, 'Viktoria Köln': 1097, Regensburg: 43, 'Stuttgart II': 10, Großaspach: 'de/1/1d/SG_Sonnenhof.svg', 'Fortuna Köln': 204, 'Hoffenheim II': 2,
  Rostock: 34, Saarbrücken: 41, '1.FC Saarbrücken': 41, 'Rot-Weiss Essen': 2002, Aachen: 27, 'Union Berlin': 28, Bayern: 5, Frankfurt: 19, Köln: 1,
  Hoffenheim: 2, Stuttgart: 10, Leipzig: 721, Leverkusen: 3, 'Hamburger SV': 7, HSV: 7, Freiburg: 17, Mainz: 15, Bremen: 12, Augsburg: 16, Aue: 22, Elversberg: 719,
  '1860 München': 26, Gladbach: 18, Jena: 49, Paderborn: 29, Halle: 554, 'FC Schalke 04': 6, S04: 6, Dortmund: 4,
  Osnabrück: 'commons/thumb/4/4e/VfL_Osnabrueck_Logo_2021%E2%80%93.svg/960px-VfL_Osnabrueck_Logo_2021%E2%80%93.svg.png',
  Mannheim: 'commons/thumb/1/17/Svwaldhof.svg/960px-Svwaldhof.svg.png',
  Meppen: 'commons/thumb/f/f0/SV_Meppen_Logo_2022.svg/250px-SV_Meppen_Logo_2022.svg.png',
  Münster: 'de/7/7e/SC_Preussen_Muenster_Logo_2018.svg',
  'TSV Havelse': 'commons/thumb/8/89/TSV_Havelse_logo.svg/120px-TSV_Havelse_logo.svg.png',
  Verl: 'commons/thumb/c/ce/SC_Verl_Logo.svg/960px-SC_Verl_Logo.svg.png',
  // Europa League and Conference League
  Milan: 98, Atalanta: 102, Monaco: 548, Brighton: 397, Getafe: 82, Juventus: 109, Lyon: 523, Marseille: 516, Rennes: 529, 'Real Sociedad': 92, 'Celta Vigo': 558,
  Bournemouth: 1044, 'Crystal Palace': 354, Sunderland: 71, Celtic: 732, Benfica: 1903, Olympiacos: 654, Beşiktaş: 600, Trabzonspor: 602, Panathinaikos: 646,
  'Union SG': 3929, Anderlecht: 726, Gent: 1057, 'Sint-Truiden': 1860, Ajax: 678, Twente: 666, 'AZ Alkmaar': 682, 'NEC Nijmegen': 1915, Salzburg: 1877,
  'Sturm Graz': 2021, 'Dinamo Zagreb': 755, 'Sparta Prague': 907, 'Viktoria Plzeň': 1881, 'Hapoel Be’er Sheva': 1891, 'Levski Sofia': 928, 'Omonia Nicosia': 910, Thun: 1003,
  'Ararat-Armenia': 'commons/7/73/FC_Ararat-Armenia_logo.svg', Celje: 'en/7/75/NK_Celje_logo.svg',
  Jagiellonia: 'en/9/90/Jagiellonia_Bia%C5%82ystok_logo.svg', 'OFI Crete': 'en/f/f8/OFI_Crete_F.C._logo.svg', 'Lech Poznań': 'de/4/46/Lech_Poznan.svg',
  Ferencváros: 'commons/3/37/Ferencvarosi_TC.svg', Lillestrøm: 'commons/d/df/Lillestr%C3%B8m_SK_logo.svg', Torreense: 'en/d/dc/S.C.U._Torreense_logo.svg',
  // Countries
  Netherlands: 756, Spain: '760.svg', France: '773.svg', Belgium: '805.svg', Germany: '759.svg', Norway: '813.svg', Portugal: '765.svg', England: '770.svg',
  Wales: '833.svg', Denmark: '782.svg', Italy: '784.svg', Turkey: '803.svg', Czechia: '798.svg', Croatia: '799.svg', Serbia: '780.svg', Greece: '775.svg',
};
export const badges = Object.fromEntries(Object.entries(BADGES).map(([name, at]) => [name, typeof at === 'number' ? `${CRESTS}${at}.png` : (at.includes('/') ? WIKI : CRESTS) + at]));
export const isBadge = (url) => typeof url === 'string' && url.startsWith(CRESTS);
