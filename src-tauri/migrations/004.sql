-- As sessões passam a guardar o vínculo com a aula. O conteúdo existente não muda.
BEGIN IMMEDIATE;
PRAGMA user_version = 4;
COMMIT;
