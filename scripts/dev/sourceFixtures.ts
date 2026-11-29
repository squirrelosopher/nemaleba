const WORDPRESS_FIELDS = 'link,date,title,content';

export interface Capture {
  name: string;
  url: string;
}

function wordPress(endpoint: string, category: number, perPage: number): string {
  return `${endpoint}?categories=${category}&per_page=${perPage}&_fields=${WORDPRESS_FIELDS}`;
}

// Keep these URLs independent of the adapters. A changed request must be matched to
// a sample from the new endpoint before the integration test can exercise it.
export const CAPTURES: Capture[] = [
  {
    name: 'eps-beograd.html',
    url: 'https://elektrodistribucija.rs/planirana-iskljucenja-beograd/Dan_1_Iskljucenja.htm'
  },
  {
    name: 'eps-nis.html',
    url: 'https://elektrodistribucija.rs/planirana-iskljucenja-srbija/Nis_Dan_1_Iskljucenja.htm'
  },
  { name: 'bvk-faults.html', url: 'https://www.bvk.rs/kvarovi-na-mrezi/' },
  { name: 'bvk-planned.html', url: 'https://www.bvk.rs/planirani-radovi/' },
  {
    name: 'leskovac.html',
    url: 'https://www.vodovodle.rs/servisne-informacije.php'
  },
  {
    name: 'pozarevac.html',
    url: 'https://vodovod012.rs/vesti'
  },

  { name: 'naissus-nis.json', url: wordPress('https://jkpnaissus.co.rs/wp-json/wp/v2/posts', 42, 15) },
  {
    name: 'gornji-milanovac.json',
    url: wordPress('https://jkpgm.rs/wp-json/wp/v2/posts', 23, 10)
  },
  { name: 'novi-sad.json', url: wordPress('https://www.vikns.rs/wp-json/wp/v2/posts', 43, 20) },
  { name: 'kladovo.json', url: wordPress('https://jedinstvojp.rs/wp-json/wp/v2/posts', 14, 12) },
  { name: 'zrenjanin.json', url: wordPress('https://vikzr.rs/wp-json/wp/v2/posts', 113, 12) },
  { name: 'cacak.json', url: wordPress('https://vodovodca.rs/wp-json/wp/v2/posts', 3, 12) },
  {
    name: 'kragujevac-planned.json',
    url: wordPress('https://jkpvik-kg.com/wp-json/wp/v2/posts', 1, 20)
  },
  {
    name: 'kragujevac-emergency.json',
    url: wordPress('https://jkpvik-kg.com/wp-json/wp/v2/posts', 3, 20)
  },
  {
    name: 'indjija-faults.json',
    url: wordPress('https://vodovodindjija.co.rs/wp-json/wp/v2/posts', 1, 12)
  },
  {
    name: 'indjija-works.json',
    url: wordPress('https://vodovodindjija.co.rs/wp-json/wp/v2/posts', 52, 12)
  },
  { name: 'ruma.json', url: wordPress('https://vodovod-ruma.co.rs/wp-json/wp/v2/posts', 1, 20) },
  {
    name: 'sremska-mitrovica.json',
    url: wordPress('https://www.vodovodsm.rs/wp-json/wp/v2/posts', 17, 15)
  },
  {
    name: 'vranje.json',
    url: wordPress('https://vodovodvranje.rs/wp-json/wp/v2/posts', 8, 15)
  },
  {
    name: 'pancevo.json',
    url: wordPress('https://www.vodovodpa.rs/wp-json/wp/v2/posts', 7, 15)
  },
  {
    name: 'valjevo.json',
    url: wordPress('https://vodovodva.co.rs/wp-json/wp/v2/posts', 1, 15)
  },

  {
    name: 'bor.json',
    url: wordPress('https://vodovodbor.com/wp-json/wp/v2/posts', 22, 6)
  }
];
