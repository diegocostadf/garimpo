# Changelog

## [0.6.1] - 2026-12-05

### Melhorias
- Janela pequena: a fila de downloads se recolhe sozinha abaixo de 1280px, o menu se ajusta à altura e nada fica cortado.
- Um só caminho para links: cole o link na busca, na tela inicial ou em qualquer lugar do app. O Analisador de links saiu, porque fazia o mesmo.
- Links do Deezer, TIM Music e Qobuz colados na busca abrem direto a página certa.
- Cabeçalhos de álbum, artista e playlist no mesmo padrão. Data e tipo do disco em português, número de fãs no formato local.
- Gêneros abre no Deezer. A aba Qobuz só aparece com a conta conectada, e erros aparecem em linguagem simples.
- Faixas explícitas não ficam mais vermelhas (vermelho é só para o que está tocando).
- Nomes alinhados: Paradas, Corrigir tags, Com falha, do Deezer. Termos técnicos trocados em Ajustes (código de acesso, Qualidade, Baixar com pausas, Substituir).
- Primeiro acesso em dois passos (Deezer e Qobuz), com numeração certa.
- A página de Downloads deixou de repetir os números da fila.
- Acessibilidade: link para pular ao conteúdo, foco visível pelo teclado, rótulos em todos os campos, alvos de toque de 44px e caixas de seleção maiores.
- Visual: sem espaçamento largo nas letras, texto mínimo de 10px, botões da atualização na mesma linha, tema "Spotify" renomeado para "Green".

### Correções
- A sincronização de playlists do Spotify agora lê a página pública, sem depender da API bloqueada.
- Paradas sem dados não mostram mais "Top 0".

## [0.6.0] - 2026-12-05

### Novidades
- Links do Spotify, Apple Music, YouTube, Tidal e Beatport colados na busca viram o mesmo item no Deezer antes do download: música aparece pronta para baixar, álbum e artista abrem a página do Deezer, playlist vai direto para o conversor.
- Spotify sem login: playlists públicas, inclusive as do próprio Spotify, são lidas pela página pública. Links com /intl-pt/ e links curtos (spotify.link) agora funcionam.
- Conversor em três passos: escolha a origem (Spotify, Apple Music, YouTube Music, YouTube, Tidal, Beatport, Qobuz, Deezer, TIM Music ou lista colada), revise e marque as músicas, e escolha o destino: baixar, salvar como playlist no seu Deezer ou exportar CSV.
- Novas origens: Tidal (com chave gratuita de desenvolvedor), Beatport (charts, lançamentos e faixas) e Qobuz (conta conectada).
- Filtros e ordenação nas playlists e no conversor: busca dentro da lista, ordem original, título, artista, álbum, duração, data de inclusão e popularidade, crescente ou decrescente; filtros de não baixadas, já baixadas, explícitas, encontradas, conferir e faltando. A ordem escolhida fica salva.

## [0.5.0] - 2026-11-05

### Added
- Assistente de primeiro acesso: depois de entrar na conta Garimpo, o app pede o Deezer (obrigatório) e oferece Qobuz e Spotify (opcionais) antes de liberar o uso.
- Atualização direto no app, no Mac e no Windows (32 e 64 bits, instalador e portátil): o app baixa a nova versão pela sua conta, confere o arquivo e instala sozinho, sem abrir navegador.

### Changed
- Os instaladores passam a ser entregues só pelo site e pelo app, para quem tem cadastro. Nenhum link externo aparece para o usuário.

## [0.4.0] - 2026-11-05

### Added
- Conta Garimpo obrigatória: para usar o app é preciso entrar com e-mail e senha. Cadastro direto no app ou no site, sem confirmação por e-mail.
- O app usa o mesmo backend do site: acessos, versão e sistema de cada usuário aparecem na área administrativa.
- Selo "Atualizar" no topo do app quando há versão nova, que continua visível depois de "Depois" até a atualização ser instalada.

## [0.3.0] - 2026-11-05

### Added
- Conta Garimpo: login com e-mail e senha, recuperação de senha, sessão criptografada, planos e módulos (Downloads, Converter, Estúdio DJ, Qobuz) com cadeado no menu, registro de acessos e modo desenvolvimento quando o login não está configurado.
- Aviso de nova versão ao abrir e a cada 6 horas, pedindo o download.
- Instaladores para Mac Intel e Apple Silicon e Windows 10/11 32 e 64 bits, com publicação automática por tag e assinatura ad hoc ou Developer ID.

### Fixed
- A qualidade de download respeita o plano do Deezer (Free: MP3 128) no download, no selo e no menu; opções acima do plano ficam desabilitadas.
- Conta Deezer conectada mostra o status e não pede para conectar de novo; o mesmo para o Spotify.
- Baixar sem Deezer conectado abre o assistente de login.
- Contraste AA em todas as telas, nos temas claro e escuro, e paleta preto, branco e vermelho em todo o app.

## [0.2.0] - 2026-11-05

### Added
- Player de prévia flutuante: arrastável para qualquer canto, barra de posição para avançar e voltar, volume, anterior e próxima, e VU meter estéreo que reage ao áudio.
- Converter: traz playlists do Spotify, Apple Music, YouTube Music, TIM Music e Deezer, ou uma lista colada (texto ou CSV), encontra cada música no catálogo e baixa tudo.
- Estúdio DJ: análise local de BPM, tom (Camelot) e energia de 1 a 10, gravados nos arquivos MP3 e FLAC.
- Playlists DJ com ordenação por harmonia e por BPM, curva de energia e aviso de tom que não combina.
- Envio para o Serato (crates) e para o Rekordbox (rekordbox xml), M3U para Engine DJ e djay Pro, e conversão Serato ↔ Rekordbox.

## [0.1.0] - 2026-11-04

### Added
- Nova identidade Garimpo: nome, símbolo da bateia com pepita, ícone do app e paleta dourada.
- Tema claro e escuro que segue o sistema, com contraste revisado em todas as telas.
- Tela inicial com busca e um campo para colar link direto.
- Barra lateral mais simples, com contador de downloads e status das contas.
- Seleção de várias faixas na busca com uma barra para baixar tudo de uma vez.

### Changed
- Tipografia Geist e textos mais diretos em português.
- A fila de downloads fica só na página Downloads, sem painel lateral fixo.
- Idioma padrão português do Brasil e pasta padrão Música/Garimpo.
