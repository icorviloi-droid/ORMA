# ORMA

Zajednički ormar za prijateljice: katalog komada, posudbe, kalendar, outfiti, lista želja.

- `index.html` – cijela stranica
- `backend.js` – prijava (email + lozinka) i spajanje na Supabase bazu
- `config.js` – adresa i javni ključ Supabase projekta
- `schema.sql` – tablice i pravila pristupa (pokreće se jednom u Supabase SQL Editoru)

Objava: Vercel automatski objavljuje svaku promjenu na grani `main`.

Nije u ovoj verziji: prepoznavanje sa slike i iz linka (zahtijeva Anthropic API ključ na poslužitelju).
