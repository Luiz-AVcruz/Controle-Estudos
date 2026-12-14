# Horas

App de estudo para acompanhar o tempo por matéria e por exercício. Dá para definir uma meta em minutos ou só estudar e registrar o tempo.

![Aba Estudo com um cronômetro, três matérias, exercícios e afazeres de exemplo](media/estudo.png)

Em **Estudo**, inicie o cronômetro pela matéria e troque de exercício durante a sessão. Ao finalizar, você pode anotar o que estudou. O **Calendário** dá uma prévia do que foi planejado e estudado em cada data. No **Histórico**, você pode editar uma anotação, registrar uma sessão esquecida ou corrigir uma duração. O **Acompanhamento** compara as matérias por semana ou mês.

## Baixar

Os instaladores para Linux, Windows e macOS ficam em [Releases](https://github.com/Luiz-AVcruz/Controle-Estudos/releases/latest). Baixe o arquivo da sua plataforma e arquitetura.

- Linux x64: AppImage ou pacote `.deb`.
- Windows x64: instalador `.exe`.
- macOS com Apple Silicon ou Intel: imagem universal `.dmg`.

O instalador do Windows não tem assinatura de distribuição. O app para macOS tem assinatura ad hoc, sem notarização da Apple, e pode exigir autorização em Privacidade e Segurança. Os lembretes de estudo estão disponíveis no Linux.

## Desenvolver no Linux

Você precisa de Node.js 22.22.1 ou superior na série 22, ou Node.js 24+, de Rust e das [dependências do Tauri para Linux](https://v2.tauri.app/start/prerequisites/#linux). O SQLite usado pelo app já vem incluído.

```sh
npm ci
npm run tauri -- dev
```

Para compilar o app e gerar um pacote `.deb`, rode `npm run tauri -- build`. O executável fica em `src-tauri/target/release/horas`. Para gerar também o AppImage, rode `npm run tauri -- build --bundles deb,appimage`. Os pacotes ficam em `src-tauri/target/release/bundle/`.

## Dados locais

O app funciona offline e guarda os registros em SQLite, normalmente em `~/.local/share/dev.luizavcruz.horas/`. Em **Configurações → Dados e backup**, você pode criar um backup em `~/Misc/Backups/Horas/` ou restaurar um arquivo. Pause a sessão antes de restaurar.

## Desenvolvimento

```sh
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

O `npm ci` instala o hook de pré-commit, que roda ESLint e Prettier nos arquivos preparados para o commit. Para ajustar a formatação de um arquivo, rode `npm exec -- prettier --write src/main.tsx`, trocando o caminho pelo arquivo que você editou.
