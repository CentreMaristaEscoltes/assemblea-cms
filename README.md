# Assemblea CMS · vot ponderat

Aquest prototip ja cobreix un flux força més complet:

- 7 categories configurables amb pes total del `100%`;
- cens amb `nom i cognoms`, `correu`, `categoria`, `token` i `link`;
- altes públiques amb aprovació des del panell d'admin;
- votacions creades en directe;
- cens congelat quan una votació s'obre, per mantenir la ponderació estable;
- recompte per opció, per categoria i per votant;
- historial individual del votant amb descàrrega en PDF;
- exportacions en `CSV` i `JSON`.

## Obrir

Obre [index.html](./index.html) al navegador.

## Important

Aquesta segueix sent una demo local. Es sincronitza entre pestanyes del mateix navegador, però **no** és encara una urna online multiusuari real.

## Per fer-la realment online

Caldrà:

1. Allotjar-la a Vercel, Netlify o similar.
2. Posar una base de dades compartida, per exemple Supabase.
3. Afegir autenticació d'administrador.
4. Guardar a taules separades:
   - categories
   - votants
   - sol·licituds d'alta
   - votacions
   - cens congelat per votació
   - vots
   - registre d'auditoria
5. Opcional però recomanable: correus automàtics amb enllaç personal de vot.
