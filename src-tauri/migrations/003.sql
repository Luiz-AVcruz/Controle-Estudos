-- O conteúdo não muda. A versão impede que um Horas anterior abra os dados e descarte os campos que não conhece.
BEGIN IMMEDIATE;
PRAGMA user_version = 3;
COMMIT;
