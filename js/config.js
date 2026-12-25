/* =====================================================
   Pause Verlomme — configuration Supabase
   =====================================================
   Je mets l'adresse du projet et la clé publique à UN seul endroit :
   les trois pages (caisse, stock, admin) l'importent d'ici.

   La clé « sb_publishable_… » est faite pour être visible dans le navigateur.
   Ce qui protège les données, ce sont les règles RLS de Supabase
   (voir supabase_securite.sql), pas le secret de cette clé.
   Je ne mets JAMAIS ici la clé « secret » ni l'ancienne « service_role ».
   ===================================================== */

export const SUPABASE_URL = 'https://caadurhvfikairqkvzsn.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_WitQGM86QgMCiFRzoPLx4w_oRRUFE1S';
