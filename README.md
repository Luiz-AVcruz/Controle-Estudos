# Horas

App desktop para organizar a rotina de estudo e registrar o tempo por matéria e por exercício. As metas são opcionais. Dá para só iniciar o cronômetro e estudar.

![Aba Estudo com o cronômetro em andamento, três matérias com o tempo do dia e a lista de exercícios](media/estudo.png)

- **Estudo:** inicie o cronômetro pela matéria ou pelo exercício e troque entre eles pela lista. A sessão continua visível nas outras abas. Ao finalizar, você pode anotar o que estudou. Matérias que não estão em uso podem ser arquivadas sem perder o histórico. Também dá para adiantar ou compensar o estudo de outra data.
- **Metas:** defina os minutos do dia inteiro ou de uma matéria. A meta pode valer para uma data, seguir um padrão semanal ou mudar durante um mês.
- **Afazeres:** crie tarefas pontuais ou repetidas, com categorias, etapas, horário e aviso. As metas de estudo do dia aparecem na mesma lista.
- **Calendário:** veja o que foi planejado e estudado em cada data, com filtros para estudos e afazeres.
- **Revisão do dia:** guarde uma nota, um áudio e o próximo passo. O dia pode ser exportado em Markdown.
- **Histórico:** edite anotações, registre uma sessão esquecida ou corrija uma duração.
- **Acompanhamento:** veja o total da semana ou do mês, compare com o período anterior e saiba quanto falta de cada meta até hoje.

![Aba Afazeres com a semana, as metas de estudo e tarefas separadas por categoria](media/afazeres.png)

No Linux, os lembretes de estudo e os avisos dos afazeres chegam como notificação enquanto o Horas está aberto ou na bandeja.

### Depois da versão 1.0.0

Estas opções já estão no código, mas ainda não fazem parte dos instaladores:

- **Estudo e Trabalho:** alterne no topo da janela entre dois espaços com dados separados. Em Trabalho, as matérias viram projetos e os exercícios viram tarefas. Só um cronômetro conta por vez, e os avisos dos dois espaços chegam com qualquer um aberto.
- **Despertador, no Linux:** cada aviso pode tocar um som até você desligar ou pelo tempo escolhido em **Configurações → Despertador**.
- **Aulas e Finanças:** o calendário pode mostrar aulas e serviços registrados no [Finanças](https://github.com/Luiz-AVcruz/Controle-Financas). Em Estudo, marque se teve aula, remarque ou ajuste os dias. A mudança vale nos dois aplicativos, e a aula realizada soma no tempo da matéria. A integração é local e começa desligada. Ative em **Configurações → Integrações**.

## Baixar

Os instaladores para Linux, Windows e macOS ficam em [Releases](https://github.com/Luiz-AVcruz/Controle-Estudos/releases/latest). Baixe o arquivo da sua plataforma e arquitetura.

- Linux x64: AppImage ou pacote `.deb`.
- Windows x64: instalador `.exe`.
- macOS com Apple Silicon ou Intel: imagem universal `.dmg`.

O instalador do Windows não tem assinatura de distribuição. O app para macOS tem assinatura ad hoc, sem notarização da Apple, e pode exigir autorização em Privacidade e Segurança.

## Desenvolver no Linux

Você precisa de Node.js 22.22.1 ou superior na série 22, ou Node.js 24+, de Rust e das [dependências do Tauri para Linux](https://v2.tauri.app/start/prerequisites/#linux). O SQLite usado pelo app já vem incluído.

```sh
npm ci
npm run tauri -- dev
```

Para compilar o app e gerar um pacote `.deb`, rode `npm run tauri -- build`. O executável fica em `src-tauri/target/release/horas`. Para gerar também o AppImage, rode `npm run tauri -- build --bundles deb,appimage`. Os pacotes ficam em `src-tauri/target/release/bundle/`.

## Dados locais

O app funciona offline e guarda os registros em SQLite, normalmente em `~/.local/share/dev.luizavcruz.horas/`. Em **Configurações → Dados e backup**, você pode criar um backup em `~/Misc/Backups/Horas/` ou restaurar um arquivo. O backup inclui os dois espaços, com as revisões e os áudios. Pause a sessão antes de restaurar.

## Desenvolvimento

```sh
npm run lint
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

O `npm ci` instala o hook de pré-commit, que roda ESLint e Prettier nos arquivos preparados para o commit. Para ajustar a formatação de um arquivo, rode `npm exec -- prettier --write src/main.tsx`, trocando o caminho pelo arquivo que você editou.
