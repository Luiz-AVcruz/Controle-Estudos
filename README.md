# Horas

App de estudo para Linux. O cronômetro registra o tempo por matéria e por exercício. Dá para definir uma meta em minutos ou só estudar e registrar o tempo.

![Aba Estudo com um cronômetro, três matérias, exercícios e afazeres de exemplo](media/estudo.png)

Em **Estudo**, inicie o cronômetro pela matéria e troque de exercício durante a sessão. O **Calendário** dá uma prévia do que foi planejado e estudado em cada data. No **Histórico**, você pode registrar uma sessão esquecida ou corrigir uma duração. O **Acompanhamento** compara as matérias por semana ou mês.

## Rodar no Linux

Você precisa de Node.js 22.22.1 ou superior na série 22, ou Node.js 24+, além de Rust, SQLite (`sqlite3` no PATH) e das [dependências do Tauri para Linux](https://v2.tauri.app/start/prerequisites/#linux).

```sh
npm ci
npm run tauri -- dev
```

Para compilar o app, rode `npm run tauri -- build`. O executável fica em `src-tauri/target/release/horas` e o pacote Debian em `src-tauri/target/release/bundle/deb/`.

## Dados locais

O app funciona offline e guarda os registros em SQLite, normalmente em `~/.local/share/dev.luizavcruz.horas/`. Em **Configurações → Dados**, você pode criar um backup em `~/Misc/Backups/Horas/` ou restaurar um arquivo. Pause a sessão antes de restaurar.

## Desenvolvimento

```sh
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

O `npm ci` instala o hook de pré-commit, que roda ESLint e Prettier nos arquivos preparados para o commit. Para ajustar a formatação de um arquivo, rode `npm exec -- prettier --write src/main.tsx`, trocando o caminho pelo arquivo que você editou.
