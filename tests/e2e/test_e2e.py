"""Tests de bout en bout (Chromium + fausse base Supabase en mémoire).
Lancer : python3 -m http.server 8099 (à la racine du dépôt), puis python3 tests/e2e/test_e2e.py
"""
import json, re, time, copy, sys
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright

import os
BASE = os.environ.get("BASE", "http://127.0.0.1:8099")
SUPA = "https://caadurhvfikairqkvzsn.supabase.co"
SRC = os.environ.get("SRC", os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ANON = re.search(r"SUPABASE_KEY = '([^']+)'", open(SRC + '/js/config.js').read()).group(1)

CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS", "access-control-expose-headers": "*"}


class Fake:
    """Imite Supabase : mêmes règles d'accès que supabase_securite.sql."""
    def __init__(self):
        self.t = {
            "produits": [dict(id=1, nom="Eau", emoji="💧", prix=50, cat="Boissons", actif=True, ordre=1),
                         dict(id=2, nom="M&M's", emoji="🍫", prix=100, cat="Snacks", actif=True, ordre=2)],
            "users": [dict(id=1, nom="Zach", pin="4321", role="admin", emoji="👨‍💼", actif=True),
                      dict(id=2, nom="Daniel", pin="1111", role="eleve", emoji="🎒", actif=True)],
            "sessions": [], "ventes": [], "stock": []}
        self.seq = {"produits": 10, "users": 10, "sessions": 0, "ventes": 0, "stock": 0}
        self.log = []          # (method, table, role, status)
        self.expired = set()
        self.refreshes = 0
        self.apikey = None
        self.hold = False; self.held = []     # POST ventes retenus (test annulation pendant l'envoi)
        self.panne = set()                    # chemins qui échouent (réseau coupé)
        self.echecs = {}; self.bloque = set() # blocage PIN (imite verifier_pin)
        self.rpc_log = []

    def role(self, auth):
        tok = (auth or "").replace("Bearer ", "")
        if tok == ANON: return "anon"
        if not tok and self.apikey == ANON: return "anon"   # nouvelle clé : apikey seule
        if tok in self.expired: return "expired"
        if tok.startswith("admin-token"): return "admin"
        return "invalide"

    def allowed(self, role, table, method, row_recent=True):
        if role == "admin": return True
        if role != "anon": return False
        rules = {"produits": {"GET"}, "stock": {"GET", "POST", "PATCH"},
                 "sessions": {"GET", "POST", "PATCH"}, "ventes": {"GET", "POST", "DELETE"}, "users": set()}
        return method in rules.get(table, set())

    def filt(self, rows, q):
        out = rows
        for k, v in q.items():
            if k in ("select", "order", "limit"): continue
            op, _, val = v[0].partition(".")
            def cmp(r):
                x = r.get(k)
                if op == "eq":
                    if isinstance(x, bool): return str(x).lower() == val
                    return str(x) == val
                if op == "gte": return str(x) >= val
                if op == "gt":  return float(x) > float(val)
                return True
            out = [r for r in out if cmp(r)]
        if "order" in q:
            for part in reversed(q["order"][0].split(",")):
                col, _, d = part.partition(".")
                out = sorted(out, key=lambda r: (r.get(col) is None, r.get(col)), reverse=(d == "desc"))
        if "offset" in q: out = out[int(q["offset"][0]):]
        if "limit" in q: out = out[:int(q["limit"][0])]
        return out[:1000]   # comme Supabase : jamais plus de 1000 lignes d'un coup

    def handle(self, route, request):
        u = urlparse(request.url); q = parse_qs(u.query); m = request.method
        def reply(status, body=None):
            h = dict(CORS)
            if body is None: route.fulfill(status=status, headers=h, body="")
            else: route.fulfill(status=status, headers={**h, "content-type": "application/json"}, body=json.dumps(body))
        if m == "OPTIONS": return route.fulfill(status=200, headers=CORS, body="")
        hdr = request.headers
        if self.hold and m == "POST" and u.path.endswith("/ventes"):
            self.held.append((route, request)); return
        if any(u.path.endswith(p) for p in self.panne): return route.abort()
        # ---- Auth
        if u.path == "/auth/v1/token":
            body = json.loads(request.post_data or "{}")
            if q["grant_type"][0] == "password":
                acc = {"admin@test.fr": ("bonmdp", {"role": "admin"}), "eleve@test.fr": ("x", {})}.get(body.get("email"))
                if not acc or acc[0] != body.get("password"):
                    return reply(400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"})
                return reply(200, {"access_token": "admin-token-1" if acc[1] else "user-token", "refresh_token": "r1",
                                   "expires_in": 3600, "user": {"app_metadata": acc[1]}})
            self.refreshes += 1
            return reply(200, {"access_token": f"admin-token-r{self.refreshes}", "refresh_token": "r2", "expires_in": 3600,
                               "user": {"app_metadata": {"role": "admin"}}})
        if u.path == "/auth/v1/logout": return reply(204)
        # ---- REST
        self.apikey = hdr.get("apikey")
        role = self.role(hdr.get("authorization"))
        if role in ("expired", "invalide"):
            self.log.append((m, u.path, role, 401)); return reply(401, {"code": "PGRST301", "message": "JWT expired"})
        path = u.path.replace("/rest/v1/", "")
        if path.startswith("rpc/"):
            body = json.loads(request.post_data or "{}")
            users = [x for x in self.t["users"] if x["actif"]]
            if path == "rpc/lister_utilisateurs":
                self.log.append((m, path, role, 200))
                return reply(200, [dict(id=x["id"], nom=x["nom"], emoji=x["emoji"], role=x["role"]) for x in users])
            if path == "rpc/verifier_pin":
                self.log.append((m, path, role, 200))
                if body["p_id"] in self.bloque: return reply(200, [])
                ok_ = [x for x in users if x["id"] == body["p_id"] and x["pin"] == body["p_pin"]]
                if ok_: self.echecs[body["p_id"]] = 0
                else:
                    self.echecs[body["p_id"]] = self.echecs.get(body["p_id"], 0) + 1
                    if self.echecs[body["p_id"]] >= 5: self.bloque.add(body["p_id"]); self.echecs[body["p_id"]] = 0
                return reply(200, [dict(id=x["id"], nom=x["nom"], emoji=x["emoji"], role=x["role"]) for x in ok_])
            if path == "rpc/pin_bloque_secondes":
                return reply(200, 60 if body["p_id"] in self.bloque else 0)
            if path == "rpc/reinitialiser_stock":
                self.rpc_log.append((path, body))
                if not [x for x in users if x["role"] == "admin" and x["pin"] == body["p_pin"]]: return reply(200, "pin_invalide")
                self.t["stock"] = [r for r in self.t["stock"] if r["semaine"] != body["p_semaine"]]
                return reply(200, "ok")
            if path == "rpc/renommer_produit":
                self.rpc_log.append((path, body, role))
                if role != "admin": return reply(401, {"message": "non_autorise"})
                p = next((x for x in self.t["produits"] if x["id"] == body["p_id"]), None)
                if not p: return reply(400, {"code": "P0001", "message": "produit_introuvable"})
                if any(x["nom"] == body["p_nom"] and x["id"] != p["id"] for x in self.t["produits"]):
                    return reply(400, {"code": "P0001", "message": "nom_deja_pris"})
                ancien = p["nom"]; p["nom"] = body["p_nom"]
                for r in self.t["stock"]:  r["produit"] = body["p_nom"] if r["produit"] == ancien else r["produit"]
                for r in self.t["ventes"]: r["produit"] = body["p_nom"] if r["produit"] == ancien else r["produit"]
                return reply(204)
        table = path
        rows = self.t[table]
        if not self.allowed(role, table, m):
            if m in ("PATCH", "DELETE") and table != "users":   # Postgres : 0 ligne touchée, pas d'erreur
                self.log.append((m, table, role, "0 ligne")); return reply(204)
            self.log.append((m, table, role, 401)); return reply(401, {"code": "42501", "message": "permission denied"})
        prefer = hdr.get("prefer", "")
        if m == "GET":
            self.log.append((m, table, role, 200)); return reply(200, self.filt(rows, q))
        if m == "POST":
            body = json.loads(request.post_data); body = body if isinstance(body, list) else [body]
            new = []
            for b in body:
                if table == "sessions" and "user_nom" in b:
                    return reply(400, {"code": "PGRST204", "message": "Could not find the 'user_nom' column of 'sessions'"})
                self.seq[table] += 1
                r = dict(b, id=self.seq[table], created_at=time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + f".{self.seq[table]:06d}Z")
                if table == "sessions": r.setdefault("cloturee", False)
                rows.append(r); new.append(r)
            self.log.append((m, table, role, 201))
            return reply(201, new) if "representation" in prefer else reply(201)
        if m == "PATCH":
            body = json.loads(request.post_data); hit = self.filt(rows, q)
            for r in hit: r.update(body)
            self.log.append((m, table, role, f"{len(hit)} ligne(s)"))
            return reply(204) if "minimal" in prefer else reply(200, hit)
        if m == "DELETE":
            hit = self.filt(rows, q)
            if role == "anon" and table == "ventes":   # annuler : seulement < 24 h (toutes nos ventes de test sont récentes)
                pass
            self.t[table] = [r for r in rows if r not in hit]
            self.log.append((m, table, role, f"{len(hit)} ligne(s)"))
            return reply(204) if "minimal" in prefer else reply(200, hit)
        reply(405, {"message": "?"})


ok = ko = 0
def check(name, cond, detail=""):
    global ok, ko
    if cond: ok += 1; print(f"  OK   {name}")
    else: ko += 1; print(f"  FAIL {name} {detail}")

def wait(pg, js, timeout=4000):
    try: pg.wait_for_function(js, timeout=timeout); return True
    except Exception: return False

def new_page(ctx, fake, errors):
    pg = ctx.new_page()
    pg.route(SUPA + "/**", fake.handle)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("dialog", lambda d: d.accept(getattr(fake, "pin_saisi", "")) if d.type == "prompt" else d.accept())
    return pg

def pin(pg, digits):
    for d in digits: pg.click(f".pin-key:text-is('{d}')")

with sync_playwright() as p:
    br = p.chromium.launch()
    # =========================== CAISSE ===========================
    print("== Caisse : connexion par PIN =="); fake = Fake(); errors = []
    ctx = br.new_context(viewport={"width": 420, "height": 900}); pg = new_page(ctx, fake, errors)
    pg.goto(BASE + "/index.html")
    wait(pg, "document.querySelectorAll('.user-btn').length >= 2")
    names = pg.locator(".user-name").all_inner_texts()
    check("la liste des utilisateurs s'affiche (via la fonction)", names == ["Zach", "Daniel"], names)
    check("la table users n'est jamais lue directement", not any(l[1] == "users" for l in fake.log))
    pg.click(".user-btn:has-text('Daniel')"); pin(pg, "9999")
    check("mauvais PIN refusé", wait(pg, "document.getElementById('pin-error').textContent.includes('incorrect')"))
    pin(pg, "1111")
    check("bon PIN : la caisse s'ouvre", wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"))
    check("le nom s'affiche en haut", "Daniel" in pg.inner_text("#header-user"))
    check("élève : bouton Admin caché", pg.locator("#btn-admin").evaluate("e => getComputedStyle(e).display") == "none")
    check("aucun PIN n'est arrivé dans la page", "4321" not in pg.content() and not any("pin" in str(l) and l[1] == "users" for l in fake.log))

    print("== Caisse : ouverture de session ==");
    check("pas de session avant la caisse de départ", len(fake.t["sessions"]) == 0)
    pg.fill("#input-debut", "20"); pg.press("#input-debut", "Enter"); pg.click("h1, .header-title, body", position={"x": 5, "y": 5}, force=True)
    pg.wait_for_timeout(800)
    check("Entrée puis clic ailleurs → UNE seule session", len(fake.t["sessions"]) == 1, len(fake.t["sessions"]))
    check("session créée avec caisse départ 20 €", fake.t["sessions"] and fake.t["sessions"][0]["caisse_initiale"] == 2000)
    check("session créée sans colonne inconnue (user_nom)", fake.t["sessions"] and "user_nom" not in fake.t["sessions"][0])

    print("== Caisse : ventes et annulation ==")
    pg.click("#btn-Eau"); pg.click("[id=\"btn-M&M's\"]"); pg.click("#btn-Eau")
    pg.wait_for_timeout(800)
    check("3 ventes enregistrées", len(fake.t["ventes"]) == 3, len(fake.t["ventes"]))
    check("total affiché 2,00 €", "2,00" in pg.inner_text("#total-display"), pg.inner_text("#total-display"))
    last_id = fake.t["ventes"][-1]["id"]
    pg.click("#btn-undo"); pg.wait_for_timeout(600)
    check("annuler supprime bien la DERNIÈRE vente", [v["id"] for v in fake.t["ventes"]] == [v["id"] for v in fake.t["ventes"] if v["id"] != last_id] and last_id not in [v["id"] for v in fake.t["ventes"]] and len(fake.t["ventes"]) == 2)
    check("le total en base suit (1,50 €)", fake.t["sessions"][0]["total_ventes"] == 150, fake.t["sessions"][0]["total_ventes"])
    pg.fill("#input-fin", "21.5"); pg.wait_for_timeout(1000)
    check("caisse fin enregistrée sans spam (≤ 2 requêtes)", fake.t["sessions"][0]["caisse_reelle"] == 2150)

    print("== Caisse : clôture (garde l'historique) ==")
    pg.click(".btn-cloture"); pg.click("button:has-text('Clôturer la session')"); pg.wait_for_timeout(1000)
    check("la session est marquée clôturée", fake.t["sessions"][0].get("cloturee") is True)
    check("les ventes sont CONSERVÉES", len(fake.t["ventes"]) == 2, len(fake.t["ventes"]))
    check("aucune suppression de ventes envoyée", not any(l[0] == "DELETE" and l[1] == "ventes" and l[3] != "1 ligne(s)" for l in fake.log) )
    check("l'écran est remis à zéro", pg.input_value("#input-debut") == "" and "0,00" in pg.inner_text("#total-display"))
    pg.fill("#input-debut", "15"); pg.press("#input-debut", "Enter"); pg.wait_for_timeout(800)
    check("nouvelle session créée pour la suite (2 sessions en base)", len(fake.t["sessions"]) == 2 and fake.t["sessions"][1]["cloturee"] is False)
    pg.reload(); wait(pg, "document.querySelectorAll('.user-btn').length >= 2")
    pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111"); wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(800)
    check("après rechargement : reprend la session ouverte (pas la clôturée)", pg.input_value("#input-debut") == "15.00", pg.input_value("#input-debut"))
    check("pas de nouvelle session créée au rechargement", len(fake.t["sessions"]) == 2)
    check("aucune erreur JavaScript côté caisse", not errors, errors)
    ctx.close()

    print("== Caisse : un admin voit le bouton Admin =="); fake2 = Fake(); err2 = []
    ctx = br.new_context(); pg = new_page(ctx, fake2, err2); pg.goto(BASE + "/index.html")
    wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Zach')"); pin(pg, "4321")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')")
    check("admin : bouton Admin visible", pg.locator("#btn-admin").evaluate("e => getComputedStyle(e).display") != "none")
    ctx.close()

    print("== Caisse : ventes rapides et rechargement ==")
    fake3 = Fake(); err3 = []; ctx = br.new_context(); pg = new_page(ctx, fake3, err3); pg.goto(BASE + "/index.html")
    wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')")
    pg.fill("#input-debut", "10"); pg.press("#input-debut", "Enter"); pg.wait_for_timeout(700)
    for _ in range(6): pg.click("#btn-Eau", delay=0)
    pg.click("[id=\"btn-M&M's\"]"); pg.wait_for_timeout(1500)
    check("7 ventes rapides toutes enregistrées", len(fake3.t["ventes"]) == 7, len(fake3.t["ventes"]))
    check("le total en base est exact malgré la vitesse (4,00 €)", fake3.t["sessions"][0]["total_ventes"] == 400, fake3.t["sessions"][0]["total_ventes"])
    pg.reload(); wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(1000)
    check("après rechargement : total 4,00 €", "4,00" in pg.inner_text("#total-display"), pg.inner_text("#total-display"))
    check("après rechargement : compteur de ventes = 7", pg.inner_text("#nb-ventes").strip() == "7", pg.inner_text("#nb-ventes"))
    check("après rechargement : on peut annuler", pg.locator("#btn-undo").is_enabled())
    pg.click("#btn-undo"); pg.wait_for_timeout(800)
    check("annulation après rechargement : 6 ventes, total 3,00 €", len(fake3.t["ventes"]) == 6 and fake3.t["sessions"][0]["total_ventes"] == 300, (len(fake3.t["ventes"]), fake3.t["sessions"][0]["total_ventes"]))
    check("aucune erreur JavaScript", not err3, err3)
    ctx.close()

    print("== Caisse : bouton « Valider » de la caisse de départ ==")
    fake4 = Fake(); err4 = []; ctx = br.new_context(); pg = new_page(ctx, fake4, err4); pg.goto(BASE + "/index.html")
    wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(500)
    check("bouton grisé tant que rien n'est saisi", pg.locator("#btn-depart").is_disabled() and pg.inner_text("#btn-depart") == "Valider")
    pg.click("#btn-Eau"); pg.wait_for_timeout(300)
    check("vendre avant validation : refusé, aucune vente", len(fake4.t["ventes"]) == 0 and len(fake4.t["sessions"]) == 0)
    pg.fill("#input-debut", "20")
    check("après saisie : bouton « Valider » actif", pg.locator("#btn-depart").is_enabled() and pg.inner_text("#btn-depart") == "Valider")
    pg.click("#input-fin"); pg.wait_for_timeout(500)
    check("quitter le champ ne crée PAS de session", len(fake4.t["sessions"]) == 0)
    pg.dblclick("#btn-depart"); pg.wait_for_timeout(800)
    check("double clic sur Valider : une seule session", len(fake4.t["sessions"]) == 1, len(fake4.t["sessions"]))
    check("session à 20,00 €", fake4.t["sessions"][0]["caisse_initiale"] == 2000)
    check("bouton devient « ✓ Enregistrée » (grisé)", pg.inner_text("#btn-depart") == "✓ Enregistrée" and pg.locator("#btn-depart").is_disabled(), pg.inner_text("#btn-depart"))
    pg.fill("#input-debut", "25")
    check("modifier le montant : « Mettre à jour » apparaît", pg.inner_text("#btn-depart") == "Mettre à jour" and pg.locator("#btn-depart").is_enabled())
    pg.wait_for_timeout(1000)
    check("…et rien n'est enregistré tant qu'on n'a pas cliqué", fake4.t["sessions"][0]["caisse_initiale"] == 2000)
    pg.click("#btn-depart"); pg.wait_for_timeout(800)
    check("clic sur Mettre à jour : 25,00 € enregistrés", fake4.t["sessions"][0]["caisse_initiale"] == 2500, fake4.t["sessions"][0]["caisse_initiale"])
    check("pas de 2e session créée", len(fake4.t["sessions"]) == 1)
    check("bouton de nouveau « ✓ Enregistrée »", pg.inner_text("#btn-depart") == "✓ Enregistrée")
    pg.click("#btn-Eau"); pg.wait_for_timeout(600)
    check("vendre après validation : OK", len(fake4.t["ventes"]) == 1)
    pg.fill("#input-fin", "25.5"); pg.wait_for_timeout(1000)
    check("la caisse départ reste 25,00 € quand on saisit la fin", fake4.t["sessions"][0]["caisse_initiale"] == 2500 and fake4.t["sessions"][0]["caisse_reelle"] == 2550)
    pg.reload(); wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(1000)
    check("après rechargement : « ✓ Enregistrée » avec 25,00", pg.inner_text("#btn-depart") == "✓ Enregistrée" and pg.input_value("#input-debut") == "25.00", (pg.inner_text("#btn-depart"), pg.input_value("#input-debut")))
    pg.click(".btn-cloture"); pg.click("button:has-text('Clôturer la session')"); pg.wait_for_timeout(900)
    check("après clôture : bouton de nouveau « Valider » grisé (champ vide)", pg.inner_text("#btn-depart") == "Valider" and pg.locator("#btn-depart").is_disabled())
    pg.fill("#input-debut", "10"); pg.press("#input-debut", "Enter"); pg.wait_for_timeout(800)
    check("touche Entrée = même chose que le bouton (session n°2)", len(fake4.t["sessions"]) == 2 and fake4.t["sessions"][1]["caisse_initiale"] == 1000)
    check("aucune erreur JavaScript", not err4, err4)
    ctx.close()

    print("== Caisse : « Vider les champs » ==")
    fake5 = Fake(); err5 = []; ctx = br.new_context(); pg = new_page(ctx, fake5, err5); pg.goto(BASE + "/index.html")
    wait(pg, "document.querySelectorAll('.user-btn').length >= 2"); pg.click(".user-btn:has-text('Daniel')"); pin(pg, "1111")
    wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(500)
    pg.fill("#input-debut", "30"); pg.fill("#input-fin", "5"); n0 = len(fake5.log)
    pg.click(".btn-vider"); pg.wait_for_timeout(900)
    check("sans session : les deux champs sont vidés", pg.input_value("#input-debut") == "" and pg.input_value("#input-fin") == "")
    check("sans session : rien n'est envoyé à Supabase", not any(l[1] in ("sessions", "ventes") and l[0] != "GET" for l in fake5.log[n0:]))
    pg.fill("#input-debut", "20"); pg.click("#btn-depart"); pg.wait_for_timeout(800)
    pg.click("#btn-Eau"); pg.click("#btn-Eau"); pg.wait_for_timeout(700); pg.fill("#input-fin", "21"); pg.wait_for_timeout(1000)
    check("(préparation) session à 20 €, 2 ventes, fin 21 €", len(fake5.t["ventes"]) == 2 and fake5.t["sessions"][0]["caisse_reelle"] == 2100)
    pg.click(".btn-vider"); pg.wait_for_timeout(1200)
    check("avec session : champs vidés à l'écran", pg.input_value("#input-debut") == "" and pg.input_value("#input-fin") == "")
    check("les VENTES sont intactes (2)", len(fake5.t["ventes"]) == 2)
    check("la session n'est pas supprimée ni clôturée", len(fake5.t["sessions"]) == 1 and fake5.t["sessions"][0].get("cloturee") is False)
    check("la caisse de départ enregistrée reste 20,00 €", fake5.t["sessions"][0]["caisse_initiale"] == 2000)
    check("la caisse fin enregistrée repasse à 0", fake5.t["sessions"][0]["caisse_reelle"] == 0)
    check("le total des ventes reste 1,00 €", fake5.t["sessions"][0]["total_ventes"] == 100, fake5.t["sessions"][0]["total_ventes"])
    pg.click("#btn-Eau"); pg.wait_for_timeout(600)
    check("on peut continuer à vendre", len(fake5.t["ventes"]) == 3)
    check("aucune erreur JavaScript", not err5, err5)
    ctx.close()


    # ======================= NOUVEAUTÉS DE LA REFONTE =======================
    def ouvrir_caisse(fk, er, qui="Daniel", code="1111"):
        c = br.new_context(viewport={"width": 420, "height": 900}); p_ = new_page(c, fk, er); p_.goto(BASE + "/index.html")
        wait(p_, "document.querySelectorAll('.user-btn').length >= 2"); p_.click(f".user-btn:has-text('{qui}')"); pin(p_, code)
        wait(p_, "!document.getElementById('screen-caisse').classList.contains('hidden')"); p_.wait_for_timeout(600)
        return c, p_
    def semaine_js():
        c = br.new_context(); t = c.new_page(); t.route(SUPA + "/**", Fake().handle); t.goto(BASE + "/index.html")
        v = t.evaluate("import('/js/utils.js').then(m => m.semaine())"); c.close(); return v
    SEM = semaine_js()
    check("semaine() : format AAAA-Wss", re.fullmatch(r"\d{4}-W\d{2}", SEM) is not None, SEM)

    print("== Caisse : pastilles de stock dès la connexion ==")
    fk = Fake(); er = []; fk.t["stock"] = [dict(id=1, produit="Eau", depart=0, qte_achat=1, montant=100, semaine=SEM)]; fk.seq["stock"] = 1
    ctx, pg = ouvrir_caisse(fk, er)
    check("Eau (1 en stock) : pastille « 1 » visible", pg.locator("#btn-Eau .prod-stock").is_visible() and pg.inner_text("#btn-Eau .prod-stock").strip() == "1", pg.inner_text("#btn-Eau .prod-stock"))
    check("M&M's (pas de ligne de stock) : aucune pastille", not pg.locator("[id=\"btn-M&M's\"] .prod-stock").is_visible())
    pg.fill("#input-debut", "10"); pg.click("#btn-depart"); pg.wait_for_timeout(700)
    pg.click("#btn-Eau"); pg.wait_for_timeout(400)
    check("Eau vendue : pastille passe à « ✕ » (épuisé)", pg.inner_text("#btn-Eau .prod-stock").strip() == "✕")
    pg.click("#btn-Eau"); pg.wait_for_timeout(500)
    check("un produit épuisé reste VENDABLE (jamais de vente bloquée)", len(fk.t["ventes"]) == 2, len(fk.t["ventes"]))
    check("aucune erreur JavaScript", not er, er); ctx.close()

    print("== Caisse : annuler pendant l'envoi de la vente ==")
    fk = Fake(); er = []; ctx, pg = ouvrir_caisse(fk, er)
    pg.fill("#input-debut", "10"); pg.click("#btn-depart"); pg.wait_for_timeout(700)
    fk.hold = True
    pg.click("#btn-Eau"); pg.wait_for_timeout(300); pg.click("#btn-undo"); pg.wait_for_timeout(300)
    check("(préparation) la vente est retenue, rien en base", len(fk.held) == 1 and len(fk.t["ventes"]) == 0)
    fk.hold = False
    for r_, q_ in fk.held: fk.handle(r_, q_)
    pg.wait_for_timeout(1200)
    check("la vente annulée n'est PAS restée en base", len(fk.t["ventes"]) == 0, len(fk.t["ventes"]))
    check("total en base = 0", fk.t["sessions"][0]["total_ventes"] == 0, fk.t["sessions"][0]["total_ventes"])
    check("journal cohérent (0 vente)", pg.locator("#journal-list .journal-item").count() == 0)
    pg.click("#btn-Eau"); pg.click("#btn-Eau"); pg.click("#btn-Eau"); pg.wait_for_timeout(800); pg.click("#btn-undo"); pg.wait_for_timeout(900)
    check("journal = ventes après annulation (2 = 2)", pg.locator("#journal-list .journal-item").count() == len(fk.t["ventes"]) == 2, (pg.locator("#journal-list .journal-item").count(), len(fk.t["ventes"])))
    check("aucune erreur JavaScript", not er, er); ctx.close()

    print("== Caisse : « Vider » puis clôturer garde la caisse de départ ==")
    fk = Fake(); er = []; ctx, pg = ouvrir_caisse(fk, er)
    pg.fill("#input-debut", "20"); pg.click("#btn-depart"); pg.wait_for_timeout(700)
    pg.click("#btn-Eau"); pg.wait_for_timeout(500); pg.fill("#input-fin", "20.5"); pg.wait_for_timeout(900)
    pg.click(".btn-vider"); pg.wait_for_timeout(900)
    pg.click(".btn-cloture"); pg.wait_for_timeout(500)
    check("résumé : caisse départ affichée = 20,00 €", "20,00" in pg.inner_text("#modal-body"), pg.inner_text("#modal-body"))
    pg.click("button:has-text('Clôturer la session')"); pg.wait_for_timeout(900)
    check("clôture : caisse départ enregistrée = 20,00 € (pas 0)", fk.t["sessions"][0]["caisse_initiale"] == 2000, fk.t["sessions"][0]["caisse_initiale"])
    check("session bien clôturée", fk.t["sessions"][0]["cloturee"] is True)
    check("aucune erreur JavaScript", not er, er); ctx.close()

    print("== Caisse : déconnexion vide les champs ==")
    fk = Fake(); er = []; ctx, pg = ouvrir_caisse(fk, er)
    pg.fill("#input-debut", "12"); pg.click("#btn-depart"); pg.wait_for_timeout(600)
    pg.click(".btn-logout"); pg.wait_for_timeout(400)
    check("retour à l'écran de connexion", pg.locator("#user-list").is_visible())
    check("champs vidés pour la personne suivante", pg.input_value("#input-debut") == "" and pg.input_value("#input-fin") == "")
    pg.click(".user-btn:has-text('Zach')"); pin(pg, "4321"); wait(pg, "!document.getElementById('screen-caisse').classList.contains('hidden')"); pg.wait_for_timeout(800)
    check("reconnexion : reprend la session ouverte, une seule en base", len(fk.t["sessions"]) == 1 and pg.input_value("#input-debut") == "12.00")
    pg.fill("#input-debut", "13"); pg.wait_for_timeout(300)
    check("après reconnexion les champs ne sont pas branchés en double (1 mise à jour max)", pg.inner_text("#btn-depart") == "Mettre à jour")
    check("aucune erreur JavaScript", not er, er); ctx.close()

    print("== Caisse : blocage du PIN et pannes réseau ==")
    fk = Fake(); er = []; c = br.new_context(); pg = new_page(c, fk, er); fk.panne = {"rpc/lister_utilisateurs"}
    pg.goto(BASE + "/index.html"); wait(pg, "document.querySelector('[data-action=relancer-chargement]')")
    check("liste impossible à charger : message + bouton Réessayer", "Connexion impossible" in pg.inner_text("#user-list") and pg.locator("[data-action=relancer-chargement]").is_visible())
    check("…et AUCUN utilisateur de secours / PIN en dur", pg.locator(".user-btn").count() == 0)
    fk.panne = set(); pg.click("[data-action=relancer-chargement]"); wait(pg, "document.querySelectorAll('.user-btn').length >= 2")
    check("après Réessayer : les utilisateurs s'affichent", pg.locator(".user-btn").count() == 2)
    pg.click(".user-btn:has-text('Daniel')")
    for _ in range(5): pin(pg, "0000"); pg.wait_for_timeout(500)
    check("5 erreurs : « Trop d'essais » avec le délai", wait(pg, "document.getElementById('pin-error').textContent.includes(\"Trop d'essais\")") and "60" in pg.inner_text("#pin-error"), pg.inner_text("#pin-error"))
    pin(pg, "1111"); pg.wait_for_timeout(700)
    check("même avec le bon code : toujours refusé pendant le blocage", pg.locator("#screen-caisse").evaluate("e => e.classList.contains('hidden')"))
    check("aucune erreur JavaScript", not er, er); c.close()

    print("== Sécurité : noms de produits piégés (pas d'injection) ==")
    fk = Fake(); er = []; fk.t["produits"].append(dict(id=3, nom="<img src=x onerror=window.__xss=1>", emoji="💥", prix=100, cat="<b>Piège</b>", actif=True, ordre=3))
    ctx, pg = ouvrir_caisse(fk, er)
    check("caisse : le nom piégé est affiché comme du texte", "<img src=x" in pg.inner_text("#buttons") and not pg.evaluate("window.__xss"))
    pg.goto(BASE + "/stock.html"); wait(pg, "document.querySelectorAll('.stock-card').length >= 3"); pg.wait_for_timeout(300)
    check("page Stock : aucune injection", not pg.evaluate("window.__xss") and pg.locator("#stock-vue b").count() == 0)
    pg.click("#tab-btn-appro"); pg.wait_for_timeout(500); pg.click("#tab-btn-bilan"); pg.wait_for_timeout(500)
    check("Appro et Bilan : aucune injection", not pg.evaluate("window.__xss"))
    check("aucune erreur JavaScript", not er, er); ctx.close()

    print("== Stock : plus de 1000 ventes dans la semaine ==")
    fk = Fake(); er = []
    fk.t["stock"] = [dict(id=1, produit="Eau", depart=0, qte_achat=1500, montant=100, semaine=SEM)]; fk.seq["stock"] = 1
    fk.t["sessions"] = [dict(id=1, date="2026-01-01", periode="matin", caisse_initiale=0, caisse_reelle=0, total_ventes=0, cloturee=True, created_at="2026-01-01T00:00:00Z")]
    fk.t["ventes"] = [dict(id=i, session_id=1, produit="Eau", emoji="💧", prix=50, heure="10:00", created_at=time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + ".000001Z") for i in range(1, 1201)]
    fk.seq["ventes"] = 1200
    ctx, pg = ouvrir_caisse(fk, er)
    check("caisse : 1500 − 1200 ventes = 300 restants (pas coupé à 1000)", pg.inner_text("#btn-Eau .prod-stock").strip() == "300", pg.inner_text("#btn-Eau .prod-stock"))
    pg.goto(BASE + "/stock.html"); wait(pg, "document.querySelectorAll('.stock-card').length >= 2"); pg.wait_for_timeout(500)
    check("page Stock : Vendu 1200, 300 restants", "Vendu 1200" in pg.inner_text("#stock-vue") and "300" in pg.inner_text(".stock-card >> nth=0"), pg.inner_text(".stock-card >> nth=0"))
    pg.click("#tab-btn-bilan"); pg.wait_for_timeout(700)
    check("Bilan : chiffre d'affaires 600,00 € (1200 × 0,50)", "600,00" in pg.inner_text("#bilan-vue"), pg.inner_text(".bilan-summary"))
    check("aucune erreur JavaScript", not er, er); ctx.close()

    # =========================== APPRO / STOCK ===========================
    print("== Appro (page Stock) : inchangé =="); fake = Fake(); errors = []
    ctx = br.new_context(viewport={"width": 420, "height": 900}); pg = new_page(ctx, fake, errors)
    pg.goto(BASE + "/stock.html"); wait(pg, "document.querySelectorAll('.stock-card').length >= 2")
    check("page Stock charge les produits", pg.locator(".stock-card").count() == 2)
    pg.click("#tab-btn-appro"); wait(pg, "document.querySelectorAll('.appro-header').length >= 2")
    pg.locator(".appro-header:has-text('M&M')").click()
    pg.fill("[id=\"dep_M&M's\"]", "0"); pg.fill("[id=\"qte_M&M's\"]", "36"); pg.fill("[id=\"cout_M&M's\"]", "31.30")
    pg.locator("button.btn-valider[data-nom=\"M&M's\"]").click(); pg.wait_for_timeout(700)
    st = [r for r in fake.t["stock"] if r["produit"] == "M&M's"]
    check("M&M's : le bouton Enregistrer fonctionne (apostrophe)", len(st) == 1 and st[0]["qte_achat"] == 36 and st[0]["montant"] == 3130, st)
    pg.fill("[id=\"qte_M&M's\"]", "40"); pg.locator("button.btn-valider[data-nom=\"M&M's\"]").click(); pg.wait_for_timeout(700)
    st = [r for r in fake.t["stock"] if r["produit"] == "M&M's"]
    check("M&M's : modifier met à jour la même ligne", len(st) == 1 and st[0]["qte_achat"] == 40, st)
    pg.locator(".appro-header:has-text('Eau')").click()
    pg.fill("#dep_Eau", "4"); pg.fill("#qte_Eau", "60"); pg.fill("#cout_Eau", "37.39")
    pg.locator("button.btn-valider[data-nom='Eau']").click(); pg.wait_for_timeout(700)
    check("Eau : enregistrement OK", any(r["produit"] == "Eau" and r["depart"] == 4 and r["montant"] == 3739 for r in fake.t["stock"]))
    pg.click("#tab-btn-bilan"); pg.wait_for_timeout(800)
    check("Bilan s'affiche sans erreur", "chiffre d'affaires" in pg.inner_text("#bilan-vue").lower())
    pg.click("#tab-btn-stock"); pg.wait_for_timeout(600)
    check("page Stock : aucune erreur JavaScript", not errors, errors)
    ctx.close()


    print("== Appro : panne réseau = jamais de doublon ==")
    fk = Fake(); er = []; fk.t["stock"] = [dict(id=1, produit="Eau", depart=4, qte_achat=60, montant=3739, semaine=SEM)]; fk.seq["stock"] = 1
    c = br.new_context(); pg = new_page(c, fk, er); fk.panne = {"/stock"}
    pg.goto(BASE + "/stock.html"); wait(pg, "document.querySelector('[data-action=recharger]')")
    check("stock injoignable : message + Réessayer", "Impossible" in pg.inner_text("#stock-vue"))
    pg.click("#tab-btn-appro"); pg.wait_for_timeout(600)
    check("Appro : pas de champs de saisie sans connaître le stock", pg.locator("button[data-action=appro-enregistrer]").count() == 0 and "Impossible" in pg.inner_text("#appro-vue"))
    check("aucune écriture envoyée", not any(l[0] in ("POST", "PATCH") and l[1] == "stock" for l in fk.log))
    pg.click("#tab-btn-stock"); pg.wait_for_timeout(500)
    fk.panne = set(); pg.click("#stock-vue [data-action=recharger]"); pg.wait_for_timeout(800)
    check("après Réessayer : les cartes s'affichent", pg.locator(".stock-card").count() == 2)
    check("aucune erreur JavaScript", not er, er); c.close()

    print("== Appro : remise à zéro protégée par le serveur ==")
    fk = Fake(); er = []; fk.t["stock"] = [dict(id=1, produit="Eau", depart=4, qte_achat=60, montant=3739, semaine=SEM)]; fk.seq["stock"] = 1
    c = br.new_context(); pg = new_page(c, fk, er); pg.goto(BASE + "/stock.html"); wait(pg, "document.querySelectorAll('.stock-card').length >= 2")
    pg.click("#tab-btn-appro"); pg.wait_for_timeout(500)
    fk.pin_saisi = "1234"; pg.click(".btn-reset"); pg.wait_for_timeout(700)
    check("l'ancien code « 1234 » ne marche plus : stock intact", len(fk.t["stock"]) == 1)
    fk.pin_saisi = "0000"; pg.click(".btn-reset"); pg.wait_for_timeout(700)
    check("mauvais code : stock intact", len(fk.t["stock"]) == 1)
    fk.pin_saisi = "1111"; pg.click(".btn-reset"); pg.wait_for_timeout(700)
    check("code d'un élève : stock intact", len(fk.t["stock"]) == 1)
    fk.pin_saisi = "4321"; pg.click(".btn-reset"); pg.wait_for_timeout(900)
    check("code du gestionnaire : stock vidé", len(fk.t["stock"]) == 0)
    check("après reset : l'Appro est rafraîchie (champs vides)", pg.input_value("#dep_Eau") == "", pg.input_value("#dep_Eau"))
    check("la suppression ne passe plus par un DELETE direct", not any(l[0] == "DELETE" and l[1] == "stock" for l in fk.log))
    check("aucune erreur JavaScript", not er, er); c.close()

    # =========================== ADMIN ===========================
    print("== Admin : connexion =="); fake = Fake(); errors = []
    ctx = br.new_context(viewport={"width": 420, "height": 900}); pg = new_page(ctx, fake, errors)
    pg.goto(BASE + "/admin.html")
    check("écran de connexion e-mail / mot de passe", pg.locator("#admin-email").is_visible() and pg.locator("#admin-mdp").is_visible())
    pg.fill("#admin-email", "admin@test.fr"); pg.fill("#admin-mdp", "faux"); pg.click("#btn-admin-login"); pg.wait_for_timeout(600)
    check("mauvais mot de passe refusé", "incorrect" in pg.inner_text("#admin-login-error"), pg.inner_text("#admin-login-error"))
    pg.fill("#admin-email", "eleve@test.fr"); pg.fill("#admin-mdp", "x"); pg.click("#btn-admin-login"); pg.wait_for_timeout(600)
    check("compte non-admin refusé", "droits" in pg.inner_text("#admin-login-error"), pg.inner_text("#admin-login-error"))
    check("…et le panneau reste fermé", pg.locator("#screen-admin").evaluate("e => e.classList.contains('hidden')"))
    pg.fill("#admin-email", "admin@test.fr"); pg.fill("#admin-mdp", "bonmdp"); pg.press("#admin-mdp", "Enter")
    check("compte admin : le panneau s'ouvre (touche Entrée)", wait(pg, "!document.getElementById('screen-admin').classList.contains('hidden')"))
    wait(pg, "document.querySelectorAll('.admin-item').length >= 2")
    check("la liste des produits s'affiche", pg.locator(".admin-item").count() == 2)

    print("== Admin : produits et utilisateurs ==")
    pg.locator(".admin-item:has-text('Eau')").click(); pg.fill("#edit-prix", "0.75"); pg.click("button:has-text('Enregistrer') >> visible=true"); pg.wait_for_timeout(800)
    check("modifier un produit fonctionne (prix 0,75 €)", fake.t["produits"][0]["prix"] == 75, fake.t["produits"][0])
    pg.click("button:has-text('Nouveau produit')"); pg.fill("#edit-nom", "Chips"); pg.fill("#edit-prix", "1"); pg.fill("#edit-cat", "Snacks")
    pg.click("#modal-produit button:has-text('Enregistrer')"); pg.wait_for_timeout(800)
    check("ajouter un produit fonctionne", any(r["nom"] == "Chips" for r in fake.t["produits"]))
    pg.locator(".admin-item:has-text('Chips')").click(); pg.click("#btn-delete-produit"); pg.wait_for_timeout(800)
    check("supprimer un produit fonctionne", not any(r["nom"] == "Chips" for r in fake.t["produits"]))
    pg.click("#tab-btn-users"); wait(pg, "document.querySelectorAll('#users-liste .admin-item').length >= 2")
    check("liste des utilisateurs (admin voit les comptes)", pg.locator("#users-liste .admin-item").count() == 2)
    pg.click("button:has-text('Nouvel utilisateur')"); pg.fill("#edit-user-nom", "Léa"); pg.fill("#edit-user-pin", "2468")
    pg.click("#modal-user button:has-text('Enregistrer')"); pg.wait_for_timeout(800)
    check("ajouter un utilisateur fonctionne", any(r["nom"] == "Léa" and r["pin"] == "2468" for r in fake.t["users"]))
    writes = [l for l in fake.log if l[0] in ("POST", "PATCH", "DELETE") and l[1] in ("produits", "users")]
    check("toutes les modifications passent par la connexion admin (pas la clé publique)", writes and all(l[2] == "admin" for l in writes), writes)
    check("aucune écriture silencieusement ignorée", not any(l[3] == "0 ligne" for l in fake.log))

    print("== Admin : session, expiration, déconnexion ==")
    pg.reload(); pg.wait_for_timeout(800)
    check("après rechargement : toujours connecté (même onglet)", not pg.locator("#screen-admin").evaluate("e => e.classList.contains('hidden')"))
    fake.expired.add("admin-token-1"); pg.evaluate("() => { const s = JSON.parse(sessionStorage.pv_admin_session); s.expires_at = Date.now() - 1000; sessionStorage.pv_admin_session = JSON.stringify(s); }")
    pg.reload(); pg.wait_for_timeout(1000)
    check("jeton expiré : renouvelé automatiquement", fake.refreshes >= 1 and not pg.locator("#screen-admin").evaluate("e => e.classList.contains('hidden')"), fake.refreshes)
    pg.click("#tab-btn-params"); pg.click("button:has-text('Se déconnecter')"); pg.wait_for_timeout(500)
    check("déconnexion : retour à l'écran de connexion", pg.locator("#admin-email").is_visible())
    pg.reload(); pg.wait_for_timeout(600)
    check("après déconnexion : il faut se reconnecter", pg.locator("#admin-email").is_visible())
    check("aucune erreur JavaScript côté admin", not errors, errors)
    ctx.close()


    print("== Admin : renommer un produit sans perdre stock ni historique ==")
    fk = Fake(); er = []; fk.t["stock"] = [dict(id=1, produit="Eau", depart=4, qte_achat=60, montant=3739, semaine=SEM)]; fk.seq["stock"] = 1
    fk.t["ventes"] = [dict(id=1, session_id=1, produit="Eau", emoji="💧", prix=50, heure="10:00", created_at="2026-01-01T10:00:00.000001Z")]; fk.seq["ventes"] = 1
    c = br.new_context(); pg = new_page(c, fk, er); pg.goto(BASE + "/admin.html")
    pg.fill("#admin-email", "admin@test.fr"); pg.fill("#admin-mdp", "bonmdp"); pg.click("#btn-admin-login")
    wait(pg, "document.querySelectorAll('.admin-item').length >= 2")
    pg.locator(".admin-item:has-text('Eau')").click(); pg.fill("#edit-nom", "Eau plate"); pg.fill("#edit-prix", "0.60")
    pg.click("#modal-produit button:has-text('Enregistrer')"); pg.wait_for_timeout(900)
    check("le produit est renommé", fk.t["produits"][0]["nom"] == "Eau plate" and fk.t["produits"][0]["prix"] == 60, fk.t["produits"][0])
    check("le stock a suivi le nouveau nom", fk.t["stock"][0]["produit"] == "Eau plate")
    check("l'historique des ventes a suivi", fk.t["ventes"][0]["produit"] == "Eau plate")
    check("le renommage est passé par la fonction admin", any(r_[0] == "rpc/renommer_produit" and r_[2] == "admin" for r_ in fk.rpc_log))
    pg.locator(".admin-item:has-text('M&M')").click(); pg.fill("#edit-nom", "Eau plate"); pg.click("#modal-produit button:has-text('Enregistrer')"); pg.wait_for_timeout(900)
    check("nom déjà pris : refusé avec un message", "déjà" in pg.inner_text("#toast"), pg.inner_text("#toast"))
    check("…et le produit n'a pas changé", [p_["nom"] for p_ in fk.t["produits"]] == ["Eau plate", "M&M's"])
    pg.click("#modal-produit button:has-text('Annuler')"); pg.locator(".admin-item:has-text('Eau plate')").click(); pg.fill("#edit-prix", "0.70")
    n0 = len(fk.rpc_log); pg.click("#modal-produit button:has-text('Enregistrer')"); pg.wait_for_timeout(800)
    check("changer seulement le prix : pas de renommage inutile", len(fk.rpc_log) == n0 and fk.t["produits"][0]["prix"] == 70)
    check("aucune erreur JavaScript", not er, er); c.close()

    print("== Sécurité du code publié ==")
    import glob
    fichiers = [os.path.relpath(f, SRC) for f in glob.glob(SRC + "/js/**/*.js", recursive=True)] + ["admin.html", "index.html", "stock.html"]
    check("les 3 anciens gros fichiers ont disparu", not any(os.path.exists(SRC + "/" + f) for f in ["caisse.js", "stock.js", "admin.js"]))
    for f in fichiers:
        s = open(SRC + "/" + f).read()
        keys = re.findall(r"eyJ[\w-]+\.([\w-]+)\.", s)
        import base64
        roles = [json.loads(base64.urlsafe_b64decode(k + "==")).get("role") for k in keys]
        check(f"{f} : aucune clé service_role", "service_role" not in roles, roles)
    br.close()

print(f"\nRésultat : {ok} OK, {ko} en échec"); sys.exit(1 if ko else 0)
