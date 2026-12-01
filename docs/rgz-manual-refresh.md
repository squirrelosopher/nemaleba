# Ručno osvežavanje RGZ spiska ulica

Spisak osvežavamo ručno jednom mesečno sa mreže koja ima pristup GeoSrbiji. GitHub Actions dobija timeout pri povezivanju sa GeoSrbijom. Pouzdan mirror za automatski uvoz još nije pronađen, pa je PR za tu opciju zatvoren. [Zvanični izvor RGZ podataka](https://data.gov.rs/sr/datasets/adresni-registar/) · [PR #5](https://github.com/squirrelosopher/nemaleba/pull/5)

1. Otvori granu od svežeg `main` i pokreni `npm ci`, pa `npm run rgz`. Ako je zvanični ZIP već preuzet, raspakuj ga i pokreni `npm run rgz -- /putanja/do/ulica.csv`.
2. Proveri broj ulica, naselja i opština koji uvoz ispiše. Pokreni `git diff --stat -- data/rgz` i `npm test`. Ako uvoz ne uspe ili broj zapisa neočekivano padne, proveri izvoz pre objave. Ako nema izmena, preskoči PR.
3. U PR uključi samo izmenjene JSON fajlove iz `data/rgz/`. U opisu zabeleži datum RGZ izvoza i broj uvezenih ulica. Nakon spajanja proveri da je prošao **Refresh outages** i da se na GitHub Pages vidi očekivana promena u pretrazi ulica.
