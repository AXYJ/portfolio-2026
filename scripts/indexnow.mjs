// Signale à IndexNow (Bing, Yandex, Seznam…) les URLs du site à (re)crawler.
// Usage : node scripts/indexnow.mjs            → toutes les URLs du sitemap en ligne
//         node scripts/indexnow.mjs <url> ...  → seulement les URLs données
// La clé est publique par conception : Bing la vérifie via public/<clé>.txt.

const HOST = "xiao-web.com";
const SITE = `https://${HOST}`;
const KEY = "86e62c7d316f19a663064a71321c7fd6";
const KEY_LOCATION = `${SITE}/${KEY}.txt`;

// Une coupure réseau passagère (site en cours de redéploiement, API lente) ne doit
// pas faire échouer le workflow : on réessaie 3 fois en attendant un peu plus à chaque fois.
async function fetchWithRetry(url, options = {}, attempts = 3) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
    } catch (err) {
      const reason = err.cause?.code ?? err.cause?.message ?? err.message;
      if (i >= attempts) throw new Error(`${url} injoignable : ${reason}`);
      console.warn(`${url} : ${reason}, nouvel essai dans ${i * 15} s`);
      await new Promise((r) => setTimeout(r, i * 15_000));
    }
  }
}

async function urlsFromSitemap() {
  const res = await fetchWithRetry(`${SITE}/sitemap.xml`);
  if (!res.ok) throw new Error(`sitemap.xml : HTTP ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
}

async function main() {
  const urlList = process.argv.length > 2 ? process.argv.slice(2) : await urlsFromSitemap();
  if (urlList.length === 0) throw new Error("Aucune URL à envoyer");

  const keyRes = await fetchWithRetry(KEY_LOCATION);
  const keyText = keyRes.ok ? (await keyRes.text()).trim() : "";
  if (keyText !== KEY) throw new Error(`Fichier clé introuvable ou invalide : ${KEY_LOCATION}`);

  const res = await fetchWithRetry("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: HOST, key: KEY, keyLocation: KEY_LOCATION, urlList }),
  });

  // 200 = reçu, 202 = reçu (clé en cours de validation). Le reste est une erreur.
  console.log(`IndexNow : HTTP ${res.status} pour ${urlList.length} URL(s)`);
  urlList.forEach((u) => console.log(`  - ${u}`));
  if (res.status !== 200 && res.status !== 202) {
    console.error(await res.text());
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
