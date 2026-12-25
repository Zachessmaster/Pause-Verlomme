# Usage : servir l'ancienne version sur 8097 et la nouvelle sur 8099, puis lancer ce script.
# Compare l'Appro / Stock / Bilan de l'ANCIENNE version (main) et de la NOUVELLE (refonte) :
# mêmes actions, mêmes données de départ → mêmes requêtes d'écriture, mêmes lignes en base, mêmes textes à l'écran.
import sys, json, re
import os
src = open('os.path.join(os.path.dirname(os.path.abspath(__file__)), 'test_e2e.py')').read().split("with sync_playwright() as p:")[0]
exec(src)
def scenario(base):
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={"width": 420, "height": 900}); fake = Fake(); err = []
        ecritures = []
        pg = new_page(ctx, fake, err)
        pg.on("request", lambda r: ecritures.append((r.method, r.url.split("/rest/v1/")[-1], r.post_data)) if r.method in ("POST", "PATCH", "DELETE") and "/rest/v1/" in r.url else None)
        # des ventes de la semaine pour que le bilan ait des chiffres
        now = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
        fake.t["ventes"] = [dict(id=i+1, session_id=1, produit=("Eau" if i % 3 else "M&M's"), emoji="x", prix=(50 if i % 3 else 100), heure="10:00", created_at=now + f".{i:06d}Z") for i in range(9)]
        pg.goto(base + "/stock.html"); wait(pg, "document.querySelectorAll('.stock-card').length >= 2")
        out = {"stock_initial": pg.inner_text("#stock-vue")}
        pg.click("#tab-btn-appro"); wait(pg, "document.querySelectorAll('.appro-header').length >= 2")
        out["appro_initial"] = pg.inner_text("#appro-vue")
        pg.locator(".appro-header:has-text('M&M')").click()
        pg.fill("[id=\"dep_M&M's\"]", "0"); pg.fill("[id=\"qte_M&M's\"]", "36"); pg.fill("[id=\"cout_M&M's\"]", "31.30")
        pg.locator("button.btn-valider[data-nom=\"M&M's\"]").click(); pg.wait_for_timeout(700)
        out["toast1"] = pg.inner_text("#toast")
        pg.fill("[id=\"qte_M&M's\"]", "40"); pg.locator("button.btn-valider[data-nom=\"M&M's\"]").click(); pg.wait_for_timeout(700)
        pg.locator(".appro-header:has-text('Eau')").click()
        pg.fill("#dep_Eau", "4"); pg.fill("#qte_Eau", "60"); pg.fill("#cout_Eau", "37.39")
        pg.locator("button.btn-valider[data-nom='Eau']").click(); pg.wait_for_timeout(700)
        pg.fill("#dep_Eau", "7"); pg.locator("button.btn-valider[data-nom='Eau']").click(); pg.wait_for_timeout(700)
        out["appro_champs"] = pg.evaluate("[...document.querySelectorAll('.appro-fields input')].map(i => i.id + '=' + i.value)")
        pg.click("#tab-btn-stock"); pg.wait_for_timeout(800); out["stock_final"] = pg.inner_text("#stock-vue")
        pg.click("#tab-btn-bilan"); pg.wait_for_timeout(800); out["bilan"] = pg.inner_text("#bilan-vue")
        out["lignes_stock"] = [{k: v for k, v in r.items() if k not in ("id", "created_at")} for r in fake.t["stock"]]
        out["ecritures"] = [(m, re.sub(r"id=eq\.\d+", "id=eq.N", u), b) for m, u, b in ecritures]
        out["erreurs_js"] = err
        br.close(); return out
a = scenario("http://127.0.0.1:8097"); b = scenario("http://127.0.0.1:8099")
bad = 0
for k in a:
    same = a[k] == b[k]
    print(("  IDENTIQUE " if same else "  DIFFÉRENT  ") + k)
    if not same:
        bad += 1; print("    avant:", json.dumps(a[k], ensure_ascii=False)[:400]); print("    après:", json.dumps(b[k], ensure_ascii=False)[:400])
sys.exit(1 if bad else 0)
